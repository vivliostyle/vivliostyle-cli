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
import {
  getAttribute,
  getBaseUrl,
  getTextContent,
  type HtmlDocument,
  parseHtml,
  parseXhtml,
  walkElements,
} from './dom.js';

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

// Resources outside of this URL cannot be mapped to the output directory
export function getRootUrl(entryUrl: string): string {
  if (entryUrl.startsWith('data:')) {
    return DATA_URL_ORIGIN;
  }
  return new URL(/^https?:/iv.test(entryUrl) ? '/' : '.', entryUrl).href;
}

// File names can also start with dots, such as `...draft.html`
export function isParentPath(relPath: string): boolean {
  return /^\.\.(?:\/|$)/v.test(relPath);
}

// Backslashes encoded in a URL become path separators once decoded, so a URL
// under the root can still point outside of the output directory
export function resolveOutputPath(
  outputDir: string,
  localPath: string,
): string {
  const outputPath = upath.join(outputDir, localPath);
  const relPath = upath.relative(outputDir, outputPath);
  if (relPath === '' || isParentPath(relPath)) {
    throw new Error(
      `Refused to access a path outside of the output directory: ${localPath}`,
    );
  }
  return outputPath;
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
  for (const element of walkElements(parseHtml(head).root)) {
    if (element.tagName !== 'meta') {
      continue;
    }
    const isContentType =
      getAttribute(element, 'http-equiv')?.trim().toLowerCase() ===
      'content-type';
    const charset =
      getAttribute(element, 'charset') ??
      (isContentType
        ? getAttribute(element, 'content')?.match(
            /charset\s*=\s*["']?\s*(?<label>[^\s"';]+)/iv,
          )?.groups?.label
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

async function requestResource(
  url: string,
  referrer: string | undefined,
  accept: string,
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
  const response = await fetch(requestUrl, {
    headers: { ...REQUEST_HEADERS, Accept: accept },
    ...(referrer && { referrer }),
  }).catch(rethrow);
  if (!response.ok) {
    throw new Error(
      `Resource was not loaded. Status: ${response.status} (${requestUrl})`,
    );
  }
  const responseUrl = new URL(response.url || requestUrl);
  // Relative URLs must keep matching the root URL, which has the credentials
  const { origin, username, password } = new URL(url);
  if (responseUrl.origin === origin) {
    responseUrl.username = username;
    responseUrl.password = password;
  }
  return {
    url: responseUrl.href,
    body: Buffer.from(await response.arrayBuffer().catch(rethrow)),
    contentType: extractContentType(response.headers.get('content-type')),
  };
}

function parseDocument(resource: FetchedResource, src: string): HtmlDocument {
  if (resource.url.startsWith('file:')) {
    const text = decodeText(resource.body, 'utf-8');
    return src.endsWith('.xhtml') || src.endsWith('.xml')
      ? parseXhtml(text, resource.url)
      : parseHtml(text, resource.url);
  }
  const mimeType = parseMimeType(resource.contentType);
  const text = decodeText(
    resource.body,
    mimeType?.parameters.get('charset') ?? undefined,
  );
  if (!mimeType || mimeType.isHTML()) {
    return parseHtml(text, resource.url);
  }
  if (mimeType.isXML()) {
    return parseXhtml(text, resource.url);
  }
  throw new Error(
    `The content is not an HTML document: ${removeUrlCredentials(resource.url)} (${mimeType.essence})`,
  );
}

export class ResourceLoader {
  #resources = new Map<string, Promise<FetchedResource>>();

  static #toKey(url: string): string {
    const key = new URL(url);
    key.hash = '';
    return key.href;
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
    const resource = requestResource(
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
    const url = isValidUri(src) ? new URL(src) : pathToFileURL(src);
    if (url.protocol === 'data:') {
      const separator = url.href.indexOf(',');
      const body = Buffer.from(
        decodeURIComponent(url.href.slice(separator + 1)),
        /;base64$/iv.test(url.href.slice(0, separator)) ? 'base64' : 'utf8',
      );
      const dummyUrl = `${DATA_URL_ORIGIN}index.html`;
      this.setResource(dummyUrl, { url: dummyUrl, body });
      return parseHtml(body.toString('utf8'), dummyUrl);
    }

    return parseDocument(
      await this.fetch(url.href, undefined, DOCUMENT_ACCEPT),
      src,
    );
  }

  async fetchSubresources(
    document: HtmlDocument,
    isTarget: (url: string) => boolean,
    visitedDocuments = new Set([document.url]),
  ): Promise<void> {
    const baseUrl = getBaseUrl(document);

    const fetchFrom = async (
      specifier: string | undefined,
      base: string,
    ): Promise<FetchedResource | undefined> => {
      const url = specifier && resolveFetchableUrl(specifier, base);
      if (!url || !isTarget(url)) {
        return undefined;
      }
      try {
        return await this.fetch(url, document.url);
      } catch {
        return undefined;
      }
    };

    const visitedStylesheets = new Set<string>();
    const fetchImports = async (code: string, base: string): Promise<void> => {
      await Promise.all(
        collectCssImportSpecifiers(code).map((specifier) =>
          fetchStylesheet(specifier, base),
        ),
      );
    };
    const fetchStylesheet = async (
      specifier: string | undefined,
      base: string,
    ): Promise<void> => {
      const resource = await fetchFrom(specifier, base);
      if (resource && !visitedStylesheets.has(resource.url)) {
        visitedStylesheets.add(resource.url);
        await fetchImports(resource.body.toString('utf8'), resource.url);
      }
    };

    const fetchFrame = async (specifier: string | undefined): Promise<void> => {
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
      await this.fetchSubresources(frameDocument, isTarget, visitedDocuments);
    };

    const tasks: Promise<unknown>[] = [];
    for (const element of walkElements(document.root)) {
      switch (element.tagName) {
        case 'link':
          if (
            /(?:^|\s)stylesheet(?:\s|$)/iv.test(
              getAttribute(element, 'rel') ?? '',
            )
          ) {
            tasks.push(fetchStylesheet(getAttribute(element, 'href'), baseUrl));
          }
          break;
        case 'style':
          tasks.push(fetchImports(getTextContent(element), baseUrl));
          break;
        case 'img':
          tasks.push(fetchFrom(getAttribute(element, 'src'), baseUrl));
          break;
        case 'iframe':
        case 'frame':
          tasks.push(fetchFrame(getAttribute(element, 'src')));
          break;
        default:
          break;
      }
    }
    await Promise.all(tasks);
  }

  async save({
    rootUrl,
    outputDir,
    onError,
  }: {
    rootUrl: string;
    outputDir: string;
    onError: (error: Error) => void;
  }): Promise<{ url: string; encodingFormat?: string | undefined }[]> {
    const toLocalPath = (urlString: string, mimeType?: string) => {
      const url = new URL(urlString);
      if (mimeType === 'text/html' && !/\.html?$/v.test(url.pathname)) {
        url.pathname = `${url.pathname.replace(/\/$/v, '')}/index.html`;
      }
      return decodeURI(upath.relative(rootUrl, url.href));
    };

    const savedResources = await Promise.all(
      [...this.#resources].map(async ([url, promise]) => {
        if (!url.startsWith(rootUrl)) {
          return [];
        }
        try {
          const { body, contentType } = await promise;
          const encodingFormat = parseMimeType(contentType)?.essence;
          const localPath = toLocalPath(url, encodingFormat);
          writeFileIfChanged(resolveOutputPath(outputDir, localPath), body);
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
  return new ResourceLoader().loadDocument(src);
}
