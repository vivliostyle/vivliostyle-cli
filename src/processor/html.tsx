import type { RootContent } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { h } from 'hastscript';
import upath from 'upath';

import type { ManuscriptEntry } from '../config/resolve.js';
import type {
  StructuredDocument,
  StructuredDocumentSection,
  TocCompose,
} from '../config/schema.js';
import { Logger } from '../logger.js';
import { decodePublicationManifest } from '../output/webbook.js';
import type { PublicationManifest } from '../schema/publication.schema.js';
import { DetailError, assertPubManifestSchema, toError } from '../util.js';
import * as dom from './dom.js';
import type { HtmlDocument, HtmlElement } from './dom.js';
import { loadDocument, type ResourceLoader } from './resource-loader.js';
import { sanitizeHtml } from './sanitize.js';

export async function getStructuredSectionFromHtml(
  htmlPath: string,
  href?: string,
): Promise<StructuredDocumentSection[]> {
  const document = await loadDocument(htmlPath);
  const allHeadings = dom.findAllElements(
    document,
    (el) =>
      /^h[1-6]$/v.test(el.tagName) &&
      // Exclude headings contained by blockquote
      // TODO: Make customizable
      !dom.hasAncestor(el, 'blockquote'),
  );

  function traverse(headers: HtmlElement[]): StructuredDocumentSection[] {
    if (headers.length === 0) {
      return [];
    }
    const [head, ...tail] = headers;
    const section = dom.getParentElement(head);
    /* v8 ignore next 3 */
    if (!section) {
      throw new Error('Heading element is not contained in any parent element');
    }
    const id = dom.getAttribute(head, 'id') || dom.getAttribute(section, 'id');
    const level = Number(head.tagName.slice(1));
    let i = tail.findIndex((s) => Number(s.tagName.slice(1)) <= level);
    i = i === -1 ? tail.length : i;
    return [
      {
        headingHtml: sanitizeHtml(dom.getInnerHtml(head)),
        headingText: dom.getTextContent(head).trim().replaceAll(/\s+/gv, ' '),
        level,
        ...(href && id && { href: `${href}#${encodeURIComponent(id)}` }),
        ...(id && { id }),
        children: traverse(tail.slice(0, i)),
      },
      ...traverse(tail.slice(i)),
    ];
  }
  return traverse(allHeadings);
}

const getTocHtmlStyle = ({
  pageBreakBefore,
  pageCounterReset,
}: {
  pageBreakBefore?: 'recto' | 'verso' | 'left' | 'right';
  pageCounterReset?: number;
}) => {
  if (!pageBreakBefore && typeof pageCounterReset !== 'number') {
    return null;
  }
  return `
${
  pageBreakBefore
    ? `:root {
  break-before: ${pageBreakBefore};
}`
    : ''
}
${
  // Note: `--vs-document-first-page-counter-reset` is reserved variable name in Vivliostyle base themes
  typeof pageCounterReset === 'number'
    ? `@page :nth(1) {
  --vs-document-first-page-counter-reset: page ${Math.floor(pageCounterReset - 1)};
  counter-reset: var(--vs-document-first-page-counter-reset);
}`
    : ''
}
`;
};

type HastElement = import('hast').ElementContent | import('hast').Root;

export const defaultTocTransform = {
  transformDocumentList:
    (nodeList: StructuredDocument[]) =>
    (propsList: { children: HastElement | HastElement[] }[]): HastElement => {
      return (
        <ol>
          {nodeList
            .map((a, i) => [a, propsList[i]] as const)
            .flatMap(
              ([{ href, title, sections }, { children, ...otherProps }]) => {
                // don't display the document title if it has only one top-level H1 heading
                if (sections?.length === 1 && sections[0].level === 1) {
                  return [children].flat().flatMap((e) => {
                    if (e.type === 'element' && e.tagName === 'ol') {
                      return e.children;
                    }
                    return e;
                  });
                }
                return (
                  <li {...otherProps}>
                    <a {...{ href }}>{title}</a>
                    {children}
                  </li>
                );
              },
            )}
        </ol>
      );
    },
  transformSectionList:
    (nodeList: StructuredDocumentSection[]) =>
    (propsList: { children: HastElement | HastElement[] }[]): HastElement => {
      return (
        <ol>
          {nodeList
            .map((a, i) => [a, propsList[i]] as const)
            .map(
              ([{ headingHtml, href, level }, { children, ...otherProps }]) => {
                const headingContent = {
                  type: 'raw',
                  value: headingHtml,
                };
                return (
                  <li {...otherProps} data-section-level={level}>
                    {href ? (
                      <a {...{ href }}>{headingContent}</a>
                    ) : (
                      <span>{headingContent}</span>
                    )}
                    {children}
                  </li>
                );
              },
            )}
        </ol>
      );
    },
};

export const defaultTocCompose: TocCompose =
  () =>
  ({ heading, content }) => [heading, content];

export function generateDefaultTocHtml({
  language,
  title,
}: {
  language?: string;
  title?: string;
}): string {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const toc = (
    <html lang={language}>
      <head>
        <meta charset="utf-8" />
        <title>{title || ''}</title>
        <style data-vv-style></style>
      </head>
      <body>
        <h1>{title || ''}</h1>
        <nav id="toc" role="doc-toc" />
      </body>
    </html>
  ) as RootContent;
  return toHtml([{ type: 'doctype' }, toc], { upperDoctype: true });
}

export async function generateTocListElement({
  entries,
  distDir,
  sectionDepth,
  transform = {},
}: {
  entries: Pick<ManuscriptEntry, 'target' | 'title'>[];
  distDir: string;
  sectionDepth: number;
  transform?: Partial<typeof defaultTocTransform>;
}): Promise<import('hast').Element> {
  const {
    transformDocumentList = defaultTocTransform.transformDocumentList,
    transformSectionList = defaultTocTransform.transformSectionList,
  } = transform;

  const structure = await Promise.all(
    entries.map(async (entry) => {
      const href = encodeURI(upath.relative(distDir, entry.target));
      const sections =
        sectionDepth >= 1
          ? await getStructuredSectionFromHtml(entry.target, href)
          : [];
      return {
        title: entry.title || upath.basename(entry.target, '.html'),
        href: encodeURI(upath.relative(distDir, entry.target)),
        sections,
        // TODO
        children: [],
      };
    }),
  );
  const docToc = transformDocumentList(structure)(
    structure.map((doc) => {
      function renderSectionList(
        sections: StructuredDocumentSection[],
      ): HastElement | HastElement[] {
        const nodeList = sections.flatMap((section) => {
          if (section.level > sectionDepth) {
            return [];
          }
          return section;
        });
        if (nodeList.length === 0) {
          return [];
        }
        return transformSectionList(nodeList)(
          nodeList.map((node) => ({
            children: [renderSectionList(node.children || [])].flat(),
          })),
        );
      }
      return {
        children: [renderSectionList(doc.sections || [])].flat(),
      };
    }),
  );

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return docToc as import('hast').Element;
}

export async function processTocHtml(
  document: HtmlDocument,
  {
    manifestPath,
    tocTitle,
    styleOptions = {},
    entries,
    distDir,
    sectionDepth,
    transform,
    compose = defaultTocCompose,
  }: Parameters<typeof generateTocListElement>[0] & {
    manifestPath: string;
    tocTitle: string;
    compose?: TocCompose;
    styleOptions?: Parameters<typeof getTocHtmlStyle>[0];
  },
): Promise<HtmlDocument> {
  if (
    !dom.findElement(
      document,
      (el) =>
        el.tagName === 'link' &&
        dom.hasAttributeKeyword(el, 'rel', 'publication') &&
        dom.hasAttributeKeyword(el, 'type', 'application/ld+json'),
    )
  ) {
    dom.appendChild(
      dom.getHead(document),
      dom.createElement('link', {
        rel: 'publication',
        type: 'application/ld+json',
        href: encodeURI(upath.relative(distDir, manifestPath)),
      }),
    );
  }

  const style = dom.findElement(
    document,
    (el) => el.tagName === 'style' && dom.hasAttribute(el, 'data-vv-style'),
  );
  if (style) {
    const textContent = getTocHtmlStyle(styleOptions);
    if (textContent) {
      dom.setTextContent(style, textContent);
    } else {
      dom.removeElement(style);
    }
  }

  const nav = dom.findElement(
    document,
    (el) => el.tagName === 'nav' || dom.getAttribute(el, 'role') === 'doc-toc',
  );
  if (nav && nav.childNodes.length === 0) {
    const composed = compose({ h })({
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      heading: h('h2', tocTitle) as Parameters<
        ReturnType<TocCompose>
      >[0]['heading'],
      content: await generateTocListElement({
        entries,
        distDir,
        sectionDepth,
        transform,
      }),
    });
    dom.setInnerHtml(nav, toHtml(composed, { allowDangerousHtml: true }));
  }
  return document;
}

const getCoverHtmlStyle = ({
  pageBreakBefore,
}: {
  pageBreakBefore?: 'recto' | 'verso' | 'left' | 'right';
}) => `
${
  pageBreakBefore
    ? `:root {
  break-before: ${pageBreakBefore};
}`
    : ''
}
body {
  margin: 0;
}
[role="doc-cover"] {
  display: block;
  width: 100vw;
  height: 100vh;
  object-fit: contain;
}
@page {
  margin: 0;
}
`;

export function generateDefaultCoverHtml({
  language,
  title,
}: {
  language?: string;
  title?: string;
}): string {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const toc = (
    <html lang={language}>
      <head>
        <meta charset="utf-8" />
        <title>{title || ''}</title>
        <style data-vv-style></style>
      </head>
      <body>
        <section role="region" aria-label="Cover">
          <img role="doc-cover" />
        </section>
      </body>
    </html>
  ) as RootContent;
  return toHtml([{ type: 'doctype' }, toc], { upperDoctype: true });
}

// oxlint-disable-next-line require-await -- Keep the Promise return type for the await-based call sites
export async function processCoverHtml(
  document: HtmlDocument,
  {
    imageSrc,
    imageAlt,
    themeCss,
    styleOptions = {},
  }: {
    imageSrc: string;
    imageAlt: string;
    /** Declarations extracted from the themes, which precede the cover style */
    themeCss?: string;
    styleOptions?: Parameters<typeof getCoverHtmlStyle>[0];
  },
): Promise<HtmlDocument> {
  const style = dom.findElement(
    document,
    (el) => el.tagName === 'style' && dom.hasAttribute(el, 'data-vv-style'),
  );
  if (style) {
    const coverStyle = getCoverHtmlStyle(styleOptions);
    const textContent = themeCss ? `\n${themeCss}${coverStyle}` : coverStyle;
    if (textContent) {
      dom.setTextContent(style, textContent);
    } else {
      dom.removeElement(style);
    }
  }

  const cover = dom.findElement(
    document,
    (el) =>
      el.tagName === 'img' && dom.getAttribute(el, 'role') === 'doc-cover',
  );
  if (cover && !dom.hasAttribute(cover, 'src')) {
    dom.setAttribute(cover, 'src', encodeURI(imageSrc));
  }
  if (cover && !dom.hasAttribute(cover, 'alt')) {
    dom.setAttribute(cover, 'alt', imageAlt);
  }
  return document;
}

// oxlint-disable-next-line require-await -- Keep the Promise return type for the await-based call sites
export async function processManuscriptHtml(
  document: HtmlDocument,
  {
    title,
    style,
    contentType,
    language,
  }: {
    title?: string;
    style?: string[];
    contentType?: 'text/html' | 'application/xhtml+xml';
    language?: string | null;
  },
): Promise<HtmlDocument> {
  if (title) {
    dom.setTitle(document, title);
  }
  for (const s of style ?? []) {
    dom.appendChild(
      dom.getHead(document),
      dom.createElement('link', {
        rel: 'stylesheet',
        type: 'text/css',
        href: encodeURI(s),
      }),
    );
  }
  if (language) {
    const root = dom.getDocumentElement(document);
    if (contentType === 'application/xhtml+xml') {
      if (!dom.getAttribute(root, 'xml:lang')) {
        dom.setAttribute(root, 'lang', language);
        dom.setAttribute(root, 'xml:lang', language);
      }
    } else if (!dom.getAttribute(root, 'lang')) {
      dom.setAttribute(root, 'lang', language);
    }
  }
  return document;
}

export function findPublicationLinkElement(
  document: HtmlDocument,
): HtmlElement | undefined {
  return dom.findElement(
    document,
    (el) =>
      el.tagName === 'link' &&
      dom.hasAttribute(el, 'href') &&
      dom.hasAttributeKeyword(el, 'rel', 'publication'),
  );
}

export async function fetchLinkedPublicationManifest({
  document,
  resourceLoader,
  baseUrl,
}: {
  document: HtmlDocument;
  resourceLoader: ResourceLoader;
  baseUrl: string;
}): Promise<{ manifest: PublicationManifest; manifestUrl: string } | null> {
  const linkEl = findPublicationLinkElement(document);
  if (!linkEl) {
    return null;
  }
  const href = (dom.getAttribute(linkEl, 'href') ?? '').trim();
  let manifest: PublicationManifest;
  let manifestUrl = baseUrl;
  if (href.startsWith('#')) {
    const scriptEl = dom.getElementById(document, href.slice(1));
    if (
      !scriptEl ||
      !dom.hasAttributeKeyword(scriptEl, 'type', 'application/ld+json')
    ) {
      return null;
    }
    Logger.debug(`Found embedded publication manifest: ${href}`);
    try {
      // oxlint-disable-next-line typescript/no-unsafe-assignment -- validated by assertPubManifestSchema below
      manifest = JSON.parse(dom.getTextContent(scriptEl));
    } catch (error) {
      const thrownError = toError(error);
      throw new DetailError(
        'Failed to parse manifest data',
        typeof thrownError.stack,
      );
    }
  } else {
    Logger.debug(`Found linked publication manifest: ${href}`);
    const url = new URL(href, baseUrl);
    manifestUrl = url.href;
    const { body } = await resourceLoader.fetch(url.href, document.url);
    const manifestJson = body.toString('utf8');
    try {
      // oxlint-disable-next-line typescript/no-unsafe-assignment -- validated by assertPubManifestSchema below
      manifest = JSON.parse(manifestJson);
    } catch (error) {
      const thrownError = toError(error);
      throw new DetailError(
        'Failed to parse manifest data',
        typeof thrownError.stack,
      );
    }
  }

  try {
    assertPubManifestSchema(manifest);
  } catch (error) {
    Logger.logWarn(
      `Publication manifest validation failed. Processing continues, but some problems may occur.\n${String(error)}`,
    );
  }
  return {
    manifest: decodePublicationManifest(manifest),
    manifestUrl,
  };
}

export type TocResourceTreeItem = {
  element: HtmlElement;
  label: HtmlElement;
  children?: TocResourceTreeItem[];
};
export type TocResourceTreeRoot = {
  element: HtmlElement;
  heading?: HtmlElement;
  children: TocResourceTreeItem[];
};

export function parseTocDocument(
  document: HtmlDocument,
): TocResourceTreeRoot | null {
  const tocRoot = dom.findElement(
    document,
    (el) => dom.getAttribute(el, 'role') === 'doc-toc',
  );
  if (!tocRoot) {
    return null;
  }

  const parseTocItem = (element: HtmlElement): TocResourceTreeItem | null => {
    if (element.tagName !== 'li') {
      return null;
    }
    const [label, ol] = dom.childElements(element);
    if (!label || (label.tagName !== 'a' && label.tagName !== 'span')) {
      return null;
    }
    if (!ol || ol.tagName !== 'ol') {
      return { element, label };
    }
    const children = dom
      .childElements(ol)
      .reduce<TocResourceTreeItem[] | null>((acc, val) => {
        if (!acc) {
          return acc;
        }
        const res = parseTocItem(val);
        if (!res) {
          return null;
        }
        acc.push(res);
        return acc;
      }, []);
    return (
      children && {
        element,
        label,
        children,
      }
    );
  };

  let heading: HtmlElement | undefined;
  for (const child of dom.childElements(tocRoot)) {
    if (child.tagName === 'ol') {
      const children = dom
        .childElements(child)
        .reduce<TocResourceTreeItem[] | null>((acc, val) => {
          if (!acc) {
            return acc;
          }
          const res = parseTocItem(val);
          if (!res) {
            return null;
          }
          acc.push(res);
          return acc;
        }, []);
      return children && { element: tocRoot, heading, children };
    } else if (
      ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hgroup'].includes(child.tagName)
    ) {
      heading = child;
    } else {
      return null;
    }
  }
  return null;
}

export type PageListResourceTreeItem = {
  element: HtmlElement;
};
export type PageListResourceTreeRoot = {
  element: HtmlElement;
  heading?: HtmlElement;
  children: PageListResourceTreeItem[];
};

export function parsePageListDocument(
  document: HtmlDocument,
): PageListResourceTreeRoot | null {
  const pageListRoot = dom.findElement(
    document,
    (el) => dom.getAttribute(el, 'role') === 'doc-pagelist',
  );
  if (!pageListRoot) {
    return null;
  }

  let heading: HtmlElement | undefined;
  for (const child of dom.childElements(pageListRoot)) {
    if (child.tagName === 'ol') {
      const children = dom
        .childElements(child)
        .reduce<PageListResourceTreeItem[] | null>((acc, element) => {
          if (!acc) {
            return acc;
          }
          if (element.tagName !== 'li') {
            return null;
          }
          acc.push({ element });
          return acc;
        }, []);
      return children && { element: pageListRoot, heading, children };
    } else if (
      ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hgroup'].includes(child.tagName)
    ) {
      heading = child;
    } else {
      return null;
    }
  }
  return null;
}
