import {
  defaultTreeAdapter,
  type DefaultTreeAdapterTypes,
  html as parse5Html,
  parse,
  parseFragment,
  serialize,
} from 'parse5';
import { SaxesParser } from 'saxes';
import serializeToXml from 'w3c-xmlserializer';

import { XML_DECLARATION } from '../constants.js';
import { removeUrlCredentials } from '../util.js';

export type HtmlElement = DefaultTreeAdapterTypes.Element & {
  // Only elements parsed from XML have a namespace prefix
  prefix?: string;
};
export type HtmlNode = DefaultTreeAdapterTypes.Node;
export type HtmlParentNode = DefaultTreeAdapterTypes.ParentNode;
type HtmlChildNode = DefaultTreeAdapterTypes.ChildNode;
type HtmlTextNode = DefaultTreeAdapterTypes.TextNode & { cdata?: boolean };
type HtmlAttribute = HtmlElement['attrs'][number];

// parse5 has no node type for the processing instructions of XML documents
interface ProcessingInstruction {
  nodeName: '#processing-instruction';
  target: string;
  data: string;
  parentNode: HtmlParentNode | null;
}

export interface HtmlDocument {
  root: DefaultTreeAdapterTypes.Document;
  contentType: 'text/html' | 'application/xhtml+xml';
  url: string;
}

const HTML_NS = parse5Html.NS.HTML;

// The CLI never executes scripts, so the contents of <noscript> are elements
const parserOptions = { scriptingEnabled: false };

export function parseHtml(html: string, url = 'about:blank'): HtmlDocument {
  return { root: parse(html, parserOptions), contentType: 'text/html', url };
}

// Entities can be referred to any number of times, so a small document could
// otherwise expand to a huge one
const MAX_ENTITY_EXPANSION = 1_000_000;

// Reads the declaration in a single pass. Regular expressions that look for
// the end of each literal take quadratic time for literals left unclosed.
function parseDoctype(doctype: string) {
  let position = 0;
  const skipSpaces = () => {
    while (/\s/v.test(doctype[position] ?? '')) {
      position++;
    }
  };
  const readWord = () => {
    const start = position;
    while (position < doctype.length && !/[\s"'\[>]/v.test(doctype[position])) {
      position++;
    }
    return doctype.slice(start, position);
  };
  const readLiteral = () => {
    const quote = doctype[position];
    if (quote !== '"' && quote !== "'") {
      return null;
    }
    const end = doctype.indexOf(quote, position + 1);
    if (end === -1) {
      position = doctype.length;
      return null;
    }
    const value = doctype.slice(position + 1, end);
    position = end + 1;
    return value;
  };

  skipSpaces();
  const name = readWord() || 'html';
  skipSpaces();
  const keyword = readWord().toLowerCase();
  let publicId = '';
  let systemId = '';
  if (keyword === 'public') {
    skipSpaces();
    publicId = readLiteral() ?? '';
  }
  if (keyword === 'public' || keyword === 'system') {
    skipSpaces();
    systemId = readLiteral() ?? '';
  }

  const entities: [name: string, value: string][] = [];
  const skipPast = (terminator: string) => {
    const end = doctype.indexOf(terminator, position);
    position = end === -1 ? doctype.length : end + terminator.length;
  };
  skipPast('[');
  while (position < doctype.length) {
    skipPast('<');
    if (doctype.startsWith('!--', position)) {
      skipPast('-->');
      continue;
    }
    if (doctype.startsWith('?', position)) {
      skipPast('?>');
      continue;
    }
    if (/^!ENTITY\s/v.test(doctype.slice(position, position + 8))) {
      position += 7;
      skipSpaces();
      const entity = readWord();
      skipSpaces();
      const value = readLiteral();
      skipSpaces();
      // Parameter entities and external entities are not supported
      if (
        entity &&
        !entity.includes('%') &&
        value !== null &&
        doctype[position] === '>'
      ) {
        entities.push([entity, value]);
      }
    }
    // The literals of a declaration can include `>`
    while (position < doctype.length && doctype[position] !== '>') {
      if (readLiteral() === null && position < doctype.length) {
        position++;
      }
    }
  }
  return { name, publicId, systemId, entities };
}

export function parseXhtml(xml: string, url = 'about:blank'): HtmlDocument {
  const root = defaultTreeAdapter.createDocument();
  const stack: HtmlParentNode[] = [];
  const append = (node: HtmlChildNode) => {
    defaultTreeAdapter.appendChild(stack.at(-1) ?? root, node);
  };
  const appendText = (value: string, cdata: boolean) => {
    // Text is not allowed outside of the root element
    if (stack.length > 0) {
      const node: HtmlTextNode = {
        nodeName: '#text',
        value,
        parentNode: null,
        ...(cdata && { cdata }),
      };
      append(node);
    }
  };

  let expandedLength = 0;
  const defineEntity = (entity: string, value: string) => {
    Object.defineProperty(parser.ENTITIES, entity, {
      enumerable: true,
      get: () => {
        expandedLength += value.length;
        if (expandedLength > MAX_ENTITY_EXPANSION) {
          throw new Error(
            `The entities of the document expand to too much text: ${removeUrlCredentials(url)}`,
          );
        }
        return value;
      },
    });
  };
  const parser = new SaxesParser({
    xmlns: true,
    defaultXMLVersion: '1.0',
    forceXMLVersion: true,
    fileName: removeUrlCredentials(url),
  });
  parser.on('error', (error) => {
    throw error;
  });
  parser.on('doctype', (doctype) => {
    const { name, publicId, systemId, entities } = parseDoctype(doctype);
    defaultTreeAdapter.setDocumentType(root, name, publicId, systemId);
    for (const [entity, value] of entities) {
      if (!(entity in parser.ENTITIES)) {
        defineEntity(entity, value);
      }
    }
  });
  parser.on('text', (text) => appendText(text, false));
  parser.on('cdata', (text) => appendText(text, true));
  parser.on('comment', (data) =>
    append(defaultTreeAdapter.createCommentNode(data)),
  );
  parser.on('processinginstruction', ({ target, body }) => {
    const node: ProcessingInstruction = {
      nodeName: '#processing-instruction',
      target,
      data: body,
      parentNode: null,
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- parse5 only links the node to its parent
    append(node as unknown as HtmlChildNode);
  });
  parser.on('opentag', (tag) => {
    const element: HtmlElement = defaultTreeAdapter.createElement(
      tag.local,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- XML allows namespaces unknown to parse5
      tag.uri as HtmlElement['namespaceURI'],
      Object.values(tag.attributes).map(
        ({ name, local, prefix, uri, value }) => ({
          name: name === 'xmlns' ? name : local,
          value,
          namespace: uri || undefined,
          prefix: (name !== 'xmlns' && prefix) || undefined,
        }),
      ),
    );
    if (tag.prefix) {
      element.prefix = tag.prefix;
    }
    append(element);
    if (tag.local === 'template' && element.namespaceURI === HTML_NS) {
      const content = defaultTreeAdapter.createDocumentFragment();
      defaultTreeAdapter.setTemplateContent(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the element is a <template>
        element as DefaultTreeAdapterTypes.Template,
        content,
      );
      stack.push(content);
    } else {
      stack.push(element);
    }
  });
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(xml).close();

  return { root, contentType: 'application/xhtml+xml', url };
}

export function serializeHtml({ root }: HtmlDocument): string {
  return serialize(root, parserOptions);
}

// Exposes a parse5 node through the subset of the DOM interface that
// w3c-xmlserializer reads
function toDomNode(node: HtmlNode): object {
  if (isElement(node)) {
    const { childNodes: children }: HtmlParentNode =
      'content' in node
        ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only <template> has it
          (node as DefaultTreeAdapterTypes.Template).content
        : node;
    const childNodes = children.map((child) => toDomNode(child));
    return {
      nodeType: 1,
      namespaceURI: node.namespaceURI || null,
      prefix: node.prefix ?? null,
      localName: node.tagName,
      tagName: node.prefix ? `${node.prefix}:${node.tagName}` : node.tagName,
      attributes: node.attrs.map((attr) => ({
        namespaceURI: attr.namespace ?? null,
        prefix: attr.prefix || null,
        localName: attr.name,
        name: qualifiedName(attr),
        value: attr.value,
      })),
      childNodes,
      content: { nodeType: 11, childNodes },
    };
  }
  if (defaultTreeAdapter.isTextNode(node)) {
    const { value, cdata }: HtmlTextNode = node;
    return { nodeType: cdata ? 4 : 3, data: value };
  }
  if (defaultTreeAdapter.isCommentNode(node)) {
    return { nodeType: 8, data: node.data };
  }
  if (defaultTreeAdapter.isDocumentTypeNode(node)) {
    const { name, publicId, systemId } = node;
    // w3c-xmlserializer writes these as they are, between double quotes, so
    // they could close the declaration and be followed by any markup
    if (
      !/^[:A-Z_a-z\u{80}-\u{10FFFF}][\-.\w:\u{80}-\u{10FFFF}]*$/v.test(name) ||
      !/^[\n\r !#-%'-;=?-Z_a-z]*$/v.test(publicId) ||
      systemId.includes('"')
    ) {
      throw new Error(
        'The document type declaration cannot be serialized as XML',
      );
    }
    return { nodeType: 10, name, publicId, systemId };
  }
  if ('childNodes' in node) {
    return {
      nodeType: 9,
      documentElement: {},
      childNodes: node.childNodes.map((child) => toDomNode(child)),
    };
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the only node type left
  const { target, data } = node as unknown as ProcessingInstruction;
  return { nodeType: 7, target, data };
}

export function serializeXhtml({ root }: HtmlDocument): string {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return `${XML_DECLARATION}\n${serializeToXml(toDomNode(root) as Node)}`;
}

export function serializeDocument(document: HtmlDocument): string {
  return document.contentType === 'application/xhtml+xml'
    ? serializeXhtml(document)
    : serializeHtml(document);
}

export function isElement(node: HtmlNode): node is HtmlElement {
  return 'tagName' in node;
}

export function createElement(
  tagName: string,
  attributes: Record<string, string> = {},
  children: (HtmlChildNode | string)[] = [],
): HtmlElement {
  const element = defaultTreeAdapter.createElement(
    tagName,
    HTML_NS,
    Object.entries(attributes).map(([name, value]) => ({ name, value })),
  );
  for (const child of children) {
    if (typeof child === 'string') {
      defaultTreeAdapter.insertText(element, child);
    } else {
      defaultTreeAdapter.appendChild(element, child);
    }
  }
  return element;
}

// Visits elements in tree order. Like the DOM query methods, it does not enter
// the contents of <template>.
export function* walkElements(
  parent: HtmlParentNode,
): Generator<HtmlElement, void, undefined> {
  for (const node of parent.childNodes) {
    if (isElement(node)) {
      yield node;
      yield* walkElements(node);
    }
  }
}

export function findElement(
  { root }: HtmlDocument,
  predicate: (element: HtmlElement) => boolean,
): HtmlElement | undefined {
  for (const element of walkElements(root)) {
    if (predicate(element)) {
      return element;
    }
  }
  return undefined;
}

export function findAllElements(
  { root }: HtmlDocument,
  predicate: (element: HtmlElement) => boolean,
): HtmlElement[] {
  return [...walkElements(root)].filter((element) => predicate(element));
}

export function getElementById(
  document: HtmlDocument,
  id: string,
): HtmlElement | undefined {
  return findElement(document, (el) => getAttribute(el, 'id') === id);
}

export function childElements(parent: HtmlParentNode): HtmlElement[] {
  // oxlint-disable-next-line unicorn/no-array-callback-reference -- pass the type guard directly to narrow the filtered array
  return parent.childNodes.filter(isElement);
}

export function getParentElement(
  element: HtmlElement,
): HtmlElement | undefined {
  const { parentNode } = element;
  return parentNode && isElement(parentNode) ? parentNode : undefined;
}

export function hasAncestor(element: HtmlElement, tagName: string): boolean {
  let parent = getParentElement(element);
  while (parent) {
    if (parent.tagName === tagName) {
      return true;
    }
    parent = getParentElement(parent);
  }
  return false;
}

const qualifiedName = ({ name, prefix }: HtmlAttribute) =>
  prefix ? `${prefix}:${name}` : name;

export function getAttribute(
  element: HtmlElement,
  name: string,
): string | undefined {
  return element.attrs.find((attr) => qualifiedName(attr) === name)?.value;
}

export function hasAttribute(element: HtmlElement, name: string): boolean {
  return getAttribute(element, name) !== undefined;
}

// For attributes whose values are case-insensitive in HTML, such as `rel`
export function hasAttributeKeyword(
  element: HtmlElement,
  name: string,
  keyword: string,
): boolean {
  return getAttribute(element, name)?.toLowerCase() === keyword;
}

export function setAttribute(
  element: HtmlElement,
  name: string,
  value: string,
): void {
  const attr = element.attrs.find((v) => qualifiedName(v) === name);
  if (attr) {
    attr.value = value;
  } else {
    element.attrs.push({ name, value });
  }
}

export function removeAttribute(element: HtmlElement, name: string): void {
  element.attrs = element.attrs.filter((attr) => qualifiedName(attr) !== name);
}

export function getTextContent(parent: HtmlParentNode): string {
  return parent.childNodes
    .map((node) =>
      defaultTreeAdapter.isTextNode(node)
        ? node.value
        : isElement(node)
          ? getTextContent(node)
          : '',
    )
    .join('');
}

export function getInnerHtml(element: HtmlElement): string {
  return serialize(element, parserOptions);
}

function replaceChildren(
  element: HtmlElement,
  children: HtmlChildNode[],
): void {
  for (const node of element.childNodes) {
    node.parentNode = null;
  }
  element.childNodes = [];
  for (const node of children) {
    defaultTreeAdapter.detachNode(node);
    defaultTreeAdapter.appendChild(element, node);
  }
}

export function setTextContent(element: HtmlElement, text: string): void {
  replaceChildren(element, []);
  defaultTreeAdapter.insertText(element, text);
}

export function setInnerHtml(element: HtmlElement, html: string): void {
  const { childNodes } = parseFragment(element, html, parserOptions);
  replaceChildren(element, [...childNodes]);
}

export function appendChild(parent: HtmlParentNode, child: HtmlElement): void {
  defaultTreeAdapter.appendChild(parent, child);
}

export function removeElement(element: HtmlElement): void {
  defaultTreeAdapter.detachNode(element);
}

export function renameElement(
  element: HtmlElement,
  tagName: string,
): HtmlElement {
  const renamed = createElement(tagName);
  renamed.attrs = element.attrs;
  replaceChildren(renamed, [...element.childNodes]);
  if (element.parentNode) {
    defaultTreeAdapter.insertBefore(element.parentNode, renamed, element);
    defaultTreeAdapter.detachNode(element);
  }
  return renamed;
}

export function getDocumentElement({ root }: HtmlDocument): HtmlElement {
  const [element] = childElements(root);
  /* v8 ignore next 3 */
  if (!element) {
    throw new Error('The document has no root element');
  }
  return element;
}

function getRequiredChild(document: HtmlDocument, tagNames: string[]) {
  const element = childElements(getDocumentElement(document)).find((el) =>
    tagNames.includes(el.tagName),
  );
  if (!element) {
    throw new Error(`The document has no ${tagNames[0]} element`);
  }
  return element;
}

export function getHead(document: HtmlDocument): HtmlElement {
  return getRequiredChild(document, ['head']);
}

export function getBody(document: HtmlDocument): HtmlElement {
  return getRequiredChild(document, ['body', 'frameset']);
}

const isTitleElement = (element: HtmlElement) =>
  element.tagName === 'title' && element.namespaceURI === HTML_NS;

export function getTitle(document: HtmlDocument): string {
  const title = findElement(document, isTitleElement);
  return title
    ? getTextContent(title)
        .replaceAll(/[\t\n\f\r ]+/gv, ' ')
        .trim()
    : '';
}

export function setTitle(document: HtmlDocument, text: string): void {
  let title = findElement(document, isTitleElement);
  if (!title) {
    title = createElement('title');
    appendChild(getHead(document), title);
  }
  setTextContent(title, text);
}

// Documents are always written in UTF-8, whatever encoding they declared
export function normalizeCharsetDeclarations(document: HtmlDocument): void {
  for (const element of walkElements(document.root)) {
    if (element.tagName !== 'meta') {
      continue;
    }
    if (hasAttribute(element, 'charset')) {
      setAttribute(element, 'charset', 'utf-8');
    }
    const content = getAttribute(element, 'content');
    if (content && hasAttributeKeyword(element, 'http-equiv', 'content-type')) {
      setAttribute(
        element,
        'content',
        content.replace(
          /(?<prefix>charset\s*=\s*["']?\s*)[^\s"';]+/iv,
          '$<prefix>utf-8',
        ),
      );
    }
  }
}

export function getBaseUrl(document: HtmlDocument): string {
  const base = findElement(
    document,
    (el) => el.tagName === 'base' && hasAttribute(el, 'href'),
  );
  const href = base && getAttribute(base, 'href');
  return (href && URL.parse(href, document.url)?.href) || document.url;
}
