import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import upath from 'upath';
import MIMEType from 'whatwg-mimetype';

import { Logger } from '../logger.js';
import {
  cliVersion,
  isValidUri,
  removeUrlCredentials,
  toError,
  writeFileIfChanged,
} from '../util.js';
import { collectCssImportSpecifiers } from './css.js';
import * as dom from './dom.js';
import type { HtmlDocument } from './dom.js';

export interface FetchedResource {
  url: string;
  body: Buffer;
  contentType?: string | undefined;
}

const DATA_URL_ORIGIN = 'http://localhost/';

const DOCUMENT_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

// Some servers reject or vary their responses for the default headers of
// fetch, which identify the client only as `node`
const REQUEST_HEADERS = {
  'User-Agent': `Mozilla/5.0 (${process.platform || 'unknown OS'}) AppleWebKit/537.36 (KHTML, like Gecko) vivliostyle-cli/${cliVersion}`,
  'Accept-Language': 'en',
};

// A server that is malicious or broken must not be able to keep the build
// running or to exhaust the memory and the disk
const MAX_RESOURCES = 10_000;
const MAX_TOTAL_BYTES = 1024 ** 3;
const MAX_NESTING_DEPTH = 16;
const MAX_REDIRECTS = 20;
const REQUEST_TIMEOUT = 120_000;

declare const outputPathBrand: unique symbol;
// A path known to be inside of the output directory. Fetched resources are
// written only to paths of this type.
export type OutputPath = string & { readonly [outputPathBrand]: true };

function toUrl(src: string): URL {
  return isValidUri(src) ? new URL(src) : pathToFileURL(src);
}

// Resources outside of this URL cannot be mapped to the output directory
function getRootUrl(entryUrl: URL): URL {
  if (entryUrl.protocol === 'data:') {
    return new URL(DATA_URL_ORIGIN);
  }
  return new URL(/^https?:$/v.test(entryUrl.protocol) ? '/' : '.', entryUrl);
}

// Servers commonly redirect HTTP to HTTPS on the same host. The opposite would
// send the requests of a secure entry in cleartext.
const isSameOrUpgradedScheme = (from: URL, to: URL) =>
  to.protocol === from.protocol ||
  (from.protocol === 'http:' && to.protocol === 'https:');

// File names can also start with dots, such as `...draft.html`
function isParentPath(relPath: string): boolean {
  return /^\.\.(?:\/|$)/v.test(relPath);
}

// Resolves the symbolic links of the part that exists
function resolveRealPath(target: string): string {
  const rest: string[] = [];
  let current = target;
  for (;;) {
    try {
      return upath.join(fs.realpathSync(current), ...rest);
    } catch (error) {
      // A link to a missing file also fails to be resolved, but writing to it
      // creates the file it points to
      if (fs.lstatSync(current, { throwIfNoEntry: false })) {
        throw new Error(
          `Refused to access a path that cannot be resolved: ${current}`,
          { cause: error },
        );
      }
      const parent = upath.dirname(current);
      if (parent === current) {
        return target;
      }
      rest.unshift(upath.basename(current));
      current = parent;
    }
  }
}

// Backslashes encoded in a URL become path separators once decoded, so a URL
// under the root can still point outside of the output directory. A symbolic
// link inside of the output directory can point outside of it as well.
export function resolveOutputPath(
  outputDir: string,
  localPath: string,
): OutputPath {
  const outputPath = upath.join(outputDir, localPath);
  const relPath = upath.relative(outputDir, outputPath);
  if (
    relPath === '' ||
    isParentPath(relPath) ||
    isParentPath(
      upath.relative(resolveRealPath(outputDir), resolveRealPath(outputPath)),
    )
  ) {
    throw new Error(
      `Refused to access a path outside of the output directory: ${localPath}`,
    );
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the only place that creates the branded type
  return outputPath as OutputPath;
}

function writeResource(outputPath: OutputPath, body: Buffer): void {
  writeFileIfChanged(outputPath, body);
}

export function parseMimeType(
  contentType: string | undefined,
): MIMEType | undefined {
  try {
    return contentType ? new MIMEType(contentType) : undefined;
  } catch {
    return undefined;
  }
}

// fetch joins duplicated headers with commas. Like browsers, use the last valid
// value, and take over the charset from the previous one of the same type.
// https://fetch.spec.whatwg.org/#concept-header-extract-mime-type
function extractContentType(header: string | null): string | undefined {
  let result: MIMEType | undefined;
  for (const value of header?.match(/(?:[^",]|"(?:[^"\\]|\\.)*"?)+/gsv) ?? []) {
    const mimeType = parseMimeType(value);
    if (!mimeType || mimeType.essence === '*/*') {
      continue;
    }
    const charset = result?.parameters.get('charset');
    if (
      charset &&
      result?.essence === mimeType.essence &&
      !mimeType.parameters.has('charset')
    ) {
      mimeType.parameters.set('charset', charset);
    }
    result = mimeType;
  }
  // oxlint-disable-next-line typescript/no-base-to-string -- MIMEType serializes itself, but its type does not declare it
  return result?.toString();
}

function getBomCharset(head: string): string | undefined {
  if (head.startsWith('\u00EF\u00BB\u00BF')) {
    return 'utf-8';
  }
  if (head.startsWith('\u00FE\u00FF')) {
    return 'utf-16be';
  }
  return head.startsWith('\u00FF\u00FE') ? 'utf-16le' : undefined;
}

function getDeclaredCharset(head: string): string | undefined {
  const xmlEncoding = head.match(
    /^\s*<\?xml\s[^>]*?encoding\s*=\s*["']\s*(?<label>[^\s"']+)/v,
  )?.groups?.label;
  if (xmlEncoding) {
    return xmlEncoding;
  }
  for (const element of dom.walkElements(dom.parseHtml(head).root)) {
    if (element.tagName !== 'meta') {
      continue;
    }
    const isContentType =
      dom.getAttribute(element, 'http-equiv')?.trim().toLowerCase() ===
      'content-type';
    const charset =
      dom.getAttribute(element, 'charset') ??
      (isContentType
        ? dom
            .getAttribute(element, 'content')
            ?.match(/charset\s*=\s*["']?\s*(?<label>[^\s"';]+)/iv)?.groups
            ?.label
        : undefined);
    if (charset) {
      return charset;
    }
  }
  return undefined;
}

function createTextDecoder(label: string | undefined): TextDecoder {
  try {
    return new TextDecoder(label);
  } catch {
    Logger.debug(`Unsupported character encoding: ${label}`);
    return new TextDecoder();
  }
}

function decodeText(body: Buffer, charset: string | undefined): string {
  const head = body.subarray(0, 1024).toString('latin1');
  const knownCharset = getBomCharset(head) ?? charset;
  let decoder = createTextDecoder(knownCharset ?? getDeclaredCharset(head));
  // A declaration that is readable as ASCII cannot be encoded in UTF-16
  if (!knownCharset && decoder.encoding.startsWith('utf-16')) {
    decoder = new TextDecoder();
  }
  return decoder.decode(body);
}

function resolveFetchableUrl(url: string, baseUrl: string): string | undefined {
  const resolved = URL.parse(url.trim(), baseUrl);
  return resolved && /^(?:https?|file):$/v.test(resolved.protocol)
    ? resolved.href
    : undefined;
}

// The error thrown by fetch only says "fetch failed" and keeps the reason in
// its cause
function getFetchErrorReason(error: unknown): string {
  const { message, cause } = toError(error);
  if (cause instanceof AggregateError) {
    return cause.errors.map((e) => toError(e).message).join(', ');
  }
  return (cause instanceof Error && cause.message) || message;
}

async function readBody(
  response: Response,
  consume: (size: number) => void,
): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  const reader = response.body?.getReader();
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- chunks are read in order
      const result = await reader?.read();
      if (!result || result.done) {
        break;
      }
      consume(result.value.byteLength);
      chunks.push(result.value);
    }
  } catch (error) {
    void reader?.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks);
}

interface RequestPolicy {
  isAllowed: (url: string) => boolean;
  consume: (size: number) => void;
}

async function requestResource(
  url: string,
  referrer: string | undefined,
  accept: string,
  { isAllowed, consume }: RequestPolicy,
): Promise<FetchedResource> {
  if (url.startsWith('file:')) {
    Logger.debug(`Fetching resource: ${url}`);
    return { url, body: await fs.promises.readFile(fileURLToPath(url)) };
  }
  // fetch rejects URLs that include credentials
  const requestUrl = removeUrlCredentials(url);
  Logger.debug(`Fetching resource: ${requestUrl}`);
  const rethrow = (error: unknown): never => {
    throw new Error(
      `Resource was not loaded. ${getFetchErrorReason(error)} (${requestUrl})`,
      { cause: error },
    );
  };
  // Redirects are followed here because fetch would follow them to any
  // destination, such as the hosts of the internal network
  let currentUrl = requestUrl;
  let response: Response;
  for (let redirects = 0; ; redirects++) {
    // oxlint-disable-next-line no-await-in-loop -- each request depends on the previous response
    response = await fetch(currentUrl, {
      headers: { ...REQUEST_HEADERS, Accept: accept },
      ...(referrer && { referrer }),
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    }).catch(rethrow);
    const location = [301, 302, 303, 307, 308].includes(response.status)
      ? URL.parse(response.headers.get('location') ?? '', currentUrl)
      : null;
    if (!location) {
      break;
    }
    void response.body?.cancel().catch(() => {});
    const nextUrl = removeUrlCredentials(location.href);
    if (
      redirects >= MAX_REDIRECTS ||
      !/^https?:$/v.test(location.protocol) ||
      !isSameOrUpgradedScheme(new URL(currentUrl), location) ||
      !isAllowed(nextUrl)
    ) {
      throw new Error(
        `Resource was not loaded. Refused to follow the redirect to ${nextUrl} (${requestUrl})`,
      );
    }
    currentUrl = nextUrl;
  }
  if (!response.ok) {
    throw new Error(
      `Resource was not loaded. Status: ${response.status} (${requestUrl})`,
    );
  }
  const responseUrl = new URL(currentUrl);
  // Relative URLs must keep matching the root URL, which has the credentials
  const { origin, username, password } = new URL(url);
  if (responseUrl.origin === origin) {
    responseUrl.username = username;
    responseUrl.password = password;
  }
  return {
    url: responseUrl.href,
    body: await readBody(response, consume).catch(rethrow),
    contentType: extractContentType(response.headers.get('content-type')),
  };
}

function parseDocument(resource: FetchedResource, src: string): HtmlDocument {
  if (resource.url.startsWith('file:')) {
    const text = decodeText(resource.body, 'utf-8');
    return src.endsWith('.xhtml') || src.endsWith('.xml')
      ? dom.parseXhtml(text, resource.url)
      : dom.parseHtml(text, resource.url);
  }
  const mimeType = parseMimeType(resource.contentType);
  const text = decodeText(
    resource.body,
    mimeType?.parameters.get('charset') ?? undefined,
  );
  if (!mimeType || mimeType.isHTML()) {
    return dom.parseHtml(text, resource.url);
  }
  if (mimeType.isXML()) {
    return dom.parseXhtml(text, resource.url);
  }
  throw new Error(
    `The content is not an HTML document: ${removeUrlCredentials(resource.url)} (${mimeType.essence})`,
  );
}

export class ResourceLoader {
  #resources = new Map<string, Promise<FetchedResource>>();
  #rootUrl: URL;
  #isFetchable: boolean;
  #requestCount = 0;
  #totalBytes = 0;
  #warned = false;

  // Every resource is loaded from and saved under the directory of the entry,
  // or under its host when the entry is a remote one
  constructor(entry: string) {
    const entryUrl = toUrl(entry);
    this.#rootUrl = getRootUrl(entryUrl);
    this.#isFetchable = entryUrl.protocol !== 'data:';
  }

  static #toKey(url: string): string {
    const key = new URL(url);
    key.hash = '';
    return key.href;
  }

  #isUnderRoot(url: string): boolean {
    const target = URL.parse(url);
    return (
      !!target &&
      isSameOrUpgradedScheme(this.#rootUrl, target) &&
      target.host === this.#rootUrl.host &&
      target.pathname.startsWith(this.#rootUrl.pathname)
    );
  }

  contains(url: string): boolean {
    return this.#isFetchable && this.#isUnderRoot(url);
  }

  #warnLimit(message: string): void {
    if (!this.#warned) {
      this.#warned = true;
      Logger.logWarn(`${message} The rest of the resources are skipped.`);
    }
  }

  #consume(size: number): void {
    this.#totalBytes += size;
    if (this.#totalBytes > MAX_TOTAL_BYTES) {
      this.#warnLimit('The resources are too large.');
      throw new Error('The size limit of the resources was exceeded');
    }
  }

  #request(
    key: string,
    referrer: string | undefined,
    accept: string,
  ): Promise<FetchedResource> {
    if (!this.contains(key)) {
      return Promise.reject(
        new Error(
          `Refused to load a resource outside of ${removeUrlCredentials(this.#rootUrl.href)}: ${removeUrlCredentials(key)}`,
        ),
      );
    }
    this.#requestCount++;
    return requestResource(key, referrer, accept, {
      isAllowed: (url) => this.contains(url),
      consume: (size) => {
        this.#consume(size);
      },
    });
  }

  fetch(
    url: string,
    referrer?: string,
    accept = '*/*',
  ): Promise<FetchedResource> {
    const key = ResourceLoader.#toKey(url);
    const cached = this.#resources.get(key);
    if (cached) {
      return cached;
    }
    if (this.#requestCount >= MAX_RESOURCES) {
      this.#warnLimit('There are too many resources.');
      // Not kept, so that the resources over the limit are not reported one
      // by one when the others are saved
      const rejected = Promise.reject<FetchedResource>(
        new Error('The number limit of the resources was exceeded'),
      );
      rejected.catch(() => {});
      return rejected;
    }
    const resource = this.#request(
      key,
      referrer && /^https?:/v.test(referrer) ? referrer : undefined,
      accept,
    );
    // Failures are reported when the resources are saved
    resource.catch(() => {});
    this.#resources.set(key, resource);
    return resource;
  }

  setResource(url: string, resource: FetchedResource): void {
    this.#resources.set(ResourceLoader.#toKey(url), Promise.resolve(resource));
  }

  async loadDocument(src: string): Promise<HtmlDocument> {
    const url = toUrl(src);
    if (url.protocol === 'data:') {
      const separator = url.href.indexOf(',');
      const body = Buffer.from(
        decodeURIComponent(url.href.slice(separator + 1)),
        /;base64$/iv.test(url.href.slice(0, separator)) ? 'base64' : 'utf8',
      );
      const dummyUrl = `${DATA_URL_ORIGIN}index.html`;
      this.setResource(dummyUrl, { url: dummyUrl, body });
      return dom.parseHtml(body.toString('utf8'), dummyUrl);
    }

    return parseDocument(
      await this.fetch(url.href, undefined, DOCUMENT_ACCEPT),
      src,
    );
  }

  async fetchSubresources(
    document: HtmlDocument,
    visitedDocuments = new Set([document.url]),
    depth = 0,
  ): Promise<void> {
    const baseUrl = dom.getBaseUrl(document);
    const isNestable = (nestingDepth: number) => {
      if (nestingDepth < MAX_NESTING_DEPTH) {
        return true;
      }
      this.#warnLimit('The resources are nested too deeply.');
      return false;
    };

    const fetchFrom = async (
      specifier: string | undefined,
      base: string,
    ): Promise<FetchedResource | undefined> => {
      const url = specifier && resolveFetchableUrl(specifier, base);
      if (!url || !this.contains(url)) {
        return undefined;
      }
      try {
        return await this.fetch(url, document.url);
      } catch {
        return undefined;
      }
    };

    const visitedStylesheets = new Set<string>();
    const fetchImports = async (
      code: string,
      base: string,
      importDepth: number,
    ): Promise<void> => {
      await Promise.all(
        collectCssImportSpecifiers(code).map((specifier) =>
          fetchStylesheet(specifier, base, importDepth),
        ),
      );
    };
    const fetchStylesheet = async (
      specifier: string | undefined,
      base: string,
      importDepth: number,
    ): Promise<void> => {
      if (!isNestable(importDepth)) {
        return;
      }
      const resource = await fetchFrom(specifier, base);
      if (resource && !visitedStylesheets.has(resource.url)) {
        visitedStylesheets.add(resource.url);
        await fetchImports(
          resource.body.toString('utf8'),
          resource.url,
          importDepth + 1,
        );
      }
    };

    const fetchFrame = async (specifier: string | undefined): Promise<void> => {
      if (!isNestable(depth + 1)) {
        return;
      }
      const resource = await fetchFrom(specifier, baseUrl);
      if (!resource || visitedDocuments.has(resource.url)) {
        return;
      }
      visitedDocuments.add(resource.url);
      let frameDocument: HtmlDocument;
      try {
        frameDocument = parseDocument(resource, resource.url);
      } catch (error) {
        // Frames can also embed other formats such as images and PDF
        Logger.debug('Skipped the subresources of a frame', error);
        return;
      }
      await this.fetchSubresources(frameDocument, visitedDocuments, depth + 1);
    };

    const tasks: Promise<unknown>[] = [];
    for (const element of dom.walkElements(document.root)) {
      switch (element.tagName) {
        case 'link':
          if (
            /(?:^|\s)stylesheet(?:\s|$)/iv.test(
              dom.getAttribute(element, 'rel') ?? '',
            )
          ) {
            tasks.push(
              fetchStylesheet(dom.getAttribute(element, 'href'), baseUrl, 0),
            );
          }
          break;
        case 'style':
          tasks.push(fetchImports(dom.getTextContent(element), baseUrl, 0));
          break;
        case 'img':
          tasks.push(fetchFrom(dom.getAttribute(element, 'src'), baseUrl));
          break;
        case 'iframe':
        case 'frame':
          tasks.push(fetchFrame(dom.getAttribute(element, 'src')));
          break;
        default:
          break;
      }
    }
    await Promise.all(tasks);
  }

  async save({
    outputDir,
    onError,
  }: {
    outputDir: string;
    onError: (error: Error) => void;
  }): Promise<{ url: string; encodingFormat?: string | undefined }[]> {
    const toLocalPath = (urlString: string, mimeType?: string) => {
      const url = new URL(urlString);
      if (mimeType === 'text/html' && !/\.html?$/v.test(url.pathname)) {
        url.pathname = `${url.pathname.replace(/\/$/v, '')}/index.html`;
      }
      // The query is a part of the file name, so it must not be taken as a path
      const query = decodeURI(url.search).replaceAll(
        /[\/\\]/gv,
        encodeURIComponent,
      );
      return (
        decodeURI(url.pathname.slice(this.#rootUrl.pathname.length)) + query
      );
    };

    const savedResources = await Promise.all(
      [...this.#resources].map(async ([url, promise]) => {
        if (!this.#isUnderRoot(url)) {
          return [];
        }
        try {
          const { body, contentType } = await promise;
          const encodingFormat = parseMimeType(contentType)?.essence;
          const localPath = toLocalPath(url, encodingFormat);
          writeResource(resolveOutputPath(outputDir, localPath), body);
          return [{ url: localPath, encodingFormat }];
        } catch (error) {
          onError(toError(error));
          return [];
        }
      }),
    );
    return savedResources.flat();
  }
}

export function loadDocument(src: string): Promise<HtmlDocument> {
  return new ResourceLoader(src).loadDocument(src);
}
