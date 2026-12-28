import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

import upath from 'upath';
import MIMEType from 'whatwg-mimetype';

import { Logger } from '../logger.js';
import {
  isValidUri,
  pathContains,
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

// Resources outside of this URL cannot be mapped to the output directory
export function getRootUrl(entryUrl: string): string {
  if (entryUrl.startsWith('data:')) {
    return DATA_URL_ORIGIN;
  }
  return new URL(/^https?:/iv.test(entryUrl) ? '/' : '.', entryUrl).href;
}

// Backslashes encoded in a URL become path separators once decoded, so a URL
// under the root can still point outside of the output directory
export function resolveOutputPath(
  outputDir: string,
  localPath: string,
): string {
  const outputPath = upath.join(outputDir, localPath);
  if (!pathContains(outputDir, outputPath)) {
    throw new Error(
      `Refused to access a path outside of the output directory: ${localPath}`,
    );
  }
  return outputPath;
}

function parseMimeType(contentType: string | undefined): MIMEType | undefined {
  try {
    return contentType ? new MIMEType(contentType) : undefined;
  } catch {
    return undefined;
  }
}

function decodeText(body: Buffer, charset: string | undefined): string {
  const head = body.subarray(0, 1024).toString('latin1');
  const label = head.startsWith('\u00FE\u00FF')
    ? 'utf-16be'
    : head.startsWith('\u00FF\u00FE')
      ? 'utf-16le'
      : (charset ??
        head.match(
          /<(?:meta\s[^>]*charset|\?xml\s[^>]*encoding)\s*=\s*["']?\s*(?<label>[^\s"'\/>;]+)/iv,
        )?.groups?.label ??
        'utf-8');
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    Logger.debug(`Unsupported character encoding: ${label}`);
    return new TextDecoder().decode(body);
  }
}

function resolveFetchableUrl(url: string, baseUrl: string): string | undefined {
  const resolved = URL.parse(url.trim(), baseUrl);
  return resolved && /^(?:https?|file):$/v.test(resolved.protocol)
    ? resolved.href
    : undefined;
}

async function requestResource(
  url: string,
  referrer: string | undefined,
): Promise<FetchedResource> {
  Logger.debug(`Fetching resource: ${url}`);
  if (url.startsWith('file:')) {
    return { url, body: await fs.promises.readFile(fileURLToPath(url)) };
  }
  const response = await fetch(url, referrer ? { referrer } : {});
  if (!response.ok) {
    throw new Error(
      `Resource was not loaded. Status: ${response.status} (${url})`,
    );
  }
  return {
    url: response.url || url,
    body: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') ?? undefined,
  };
}

export class ResourceLoader {
  #resources = new Map<string, Promise<FetchedResource>>();

  fetch(url: string, referrer?: string): Promise<FetchedResource> {
    const key = new URL(url);
    key.hash = '';
    const cached = this.#resources.get(key.href);
    if (cached) {
      return cached;
    }
    const resource = requestResource(
      key.href,
      referrer && /^https?:/v.test(referrer) ? referrer : undefined,
    );
    // Failures are reported when the resources are saved
    resource.catch(() => {});
    this.#resources.set(key.href, resource);
    return resource;
  }

  setResource(url: string, resource: FetchedResource): void {
    this.#resources.set(url, Promise.resolve(resource));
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

    const resource = await this.fetch(url.href);
    if (url.protocol === 'file:') {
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
      `The content is not an HTML document: ${src} (${mimeType.essence})`,
    );
  }

  async fetchSubresources(
    document: HtmlDocument,
    isTarget: (url: string) => boolean,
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
        case 'iframe':
        case 'frame':
          tasks.push(fetchFrom(getAttribute(element, 'src'), baseUrl));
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
