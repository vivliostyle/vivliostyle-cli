import type * as mupdfType from 'mupdf';

import { disposable } from '../disposable.js';
import { importNodeModule } from '../node-modules.js';
import { setMinimumPdfVersion, type PdfVersion } from './pdf-version.js';

export type PdfNodeOrigin = 'page' | 'annotation-appearance';

interface PdfNodeBase {
  pageIndex: number;
  origin: PdfNodeOrigin;
  formDepth: number;
  objectNumber: number | undefined;
}

export interface PdfContentStreamNode extends PdfNodeBase {
  kind: 'content-stream';
  role: 'page-content' | 'form' | 'appearance';
  object: mupdfType.PDFObject;
  read(): string;
  write(content: string): void;
}

export interface PdfFormXObjectNode extends PdfNodeBase {
  kind: 'form-xobject';
  key: string | number;
  object: mupdfType.PDFObject;
}

export interface PdfImageXObjectNode extends PdfNodeBase {
  kind: 'image-xobject';
  resourceVisit: 'initial' | 'subsequent-page';
  key: string | number;
  object: mupdfType.PDFObject;
  resolved: mupdfType.PDFObject;
  replaceWith(replacement: mupdfType.PDFObject): void;
}

export interface PdfShadingNode extends PdfNodeBase {
  kind: 'shading';
  key: string | number;
  object: mupdfType.PDFObject;
}

export type PdfVisitNode =
  | PdfContentStreamNode
  | PdfFormXObjectNode
  | PdfImageXObjectNode
  | PdfShadingNode;

export interface PdfDocumentHookContext {
  readonly document: mupdfType.PDFDocument;
  readonly mupdf: typeof import('mupdf');
  readonly setMinimumPdfVersion: (minimumVersion: PdfVersion) => void;
}

export interface PdfVisitHookContext extends PdfDocumentHookContext {
  readonly node: PdfVisitNode;
}

export interface PdfEditHook {
  beforeVisit?(context: PdfDocumentHookContext): void | Promise<void>;
  visit?(context: PdfVisitHookContext): void | Promise<void>;
  afterVisit?(context: PdfDocumentHookContext): void | Promise<void>;
}

interface PdfVisitContext {
  readonly document: mupdfType.PDFDocument;
  readonly mupdf: typeof import('mupdf');
  readonly setMinimumPdfVersion: (minimumVersion: PdfVersion) => void;
  readonly signal?: AbortSignal;
  readonly processedForms: Set<number>;
  readonly processedXObjectDictionaries: Set<number>;
  readonly processedShadings: Set<number>;
  readonly visitedFormsOnPage: Set<number>;
  readonly visitedXObjectDictionariesOnPage: Set<number>;
  readonly visitedType3FontsOnPage: Set<number>;
}

async function visitNode(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  node: PdfVisitNode,
): Promise<void> {
  const hookContext: PdfVisitHookContext = {
    document: context.document,
    mupdf: context.mupdf,
    setMinimumPdfVersion: context.setMinimumPdfVersion,
    node,
  };
  for (const hook of hooks) {
    if (!hook.visit) {
      continue;
    }
    context.signal?.throwIfAborted();
    await hook.visit(hookContext);
  }
}

function visitContentStream(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  object: mupdfType.PDFObject,
  pageIndex: number,
  origin: PdfNodeOrigin,
  formDepth: number,
  role: PdfContentStreamNode['role'],
): Promise<void> {
  return visitNode(context, hooks, {
    kind: 'content-stream',
    pageIndex,
    origin,
    formDepth,
    role,
    object,
    objectNumber: object.asIndirect() || undefined,
    read: () => {
      using buffer = disposable(object.readStream());
      return buffer.asString();
    },
    write: (content) => {
      using buffer = disposable(new context.mupdf.Buffer(content));
      object.writeStream(buffer);
    },
  });
}

async function visitContents(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  contents: mupdfType.PDFObject,
  pageIndex: number,
): Promise<void> {
  if (contents.isArray()) {
    // Multiple content streams
    for (let i = 0; i < contents.length; i++) {
      const streamObj = contents.get(i);
      // Use original indirect reference for stream operations (see #735)
      if (streamObj && streamObj.isStream()) {
        await visitContentStream(
          context,
          hooks,
          streamObj,
          pageIndex,
          'page',
          0,
          'page-content',
        );
      }
    }
  } else if (contents.isStream()) {
    // Single content stream
    await visitContentStream(
      context,
      hooks,
      contents,
      pageIndex,
      'page',
      0,
      'page-content',
    );
  }
}

function createImageXObjectNode(
  context: PdfVisitContext,
  xobjects: mupdfType.PDFObject,
  key: string | number,
  object: mupdfType.PDFObject,
  pageIndex: number,
  formDepth: number,
  resourceVisit: PdfImageXObjectNode['resourceVisit'],
): PdfImageXObjectNode {
  const node: PdfImageXObjectNode = {
    kind: 'image-xobject',
    resourceVisit,
    pageIndex,
    origin: 'page',
    formDepth,
    key,
    objectNumber: object.asIndirect() || undefined,
    object,
    resolved: object.resolve(),
    replaceWith: (replacement) => {
      xobjects.put(key, replacement);
      node.objectNumber = replacement.asIndirect() || undefined;
      node.object = replacement;
      node.resolved = replacement.resolve();
    },
  };
  return node;
}

function collectLuminositySoftMaskGroups(
  resources: mupdfType.PDFObject,
): Set<number> {
  const luminositySoftMaskGroups = new Set<number>();
  const graphicsStates = resources.get('ExtGState');
  if (!graphicsStates?.isDictionary()) {
    return luminositySoftMaskGroups;
  }
  graphicsStates.forEach((graphicsState) => {
    const softMask = graphicsState.get('SMask');
    if (!softMask?.isDictionary()) {
      return;
    }
    if (softMask.get('S')?.toString() !== '/Luminosity') {
      return;
    }
    const group = softMask.get('G')?.asIndirect();
    if (group) {
      luminositySoftMaskGroups.add(group);
    }
  });
  return luminositySoftMaskGroups;
}

async function visitResources(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  resources: mupdfType.PDFObject,
  pageIndex: number,
  formDepth: number,
  ownerObjectNumber: number | undefined,
  excludedForms: ReadonlySet<number> = new Set(),
): Promise<void> {
  await visitXObjects(
    context,
    hooks,
    resources,
    pageIndex,
    formDepth,
    ownerObjectNumber,
    excludedForms,
  );
  await visitType3Fonts(context, hooks, resources, pageIndex, formDepth);
  await visitShadings(context, hooks, resources, pageIndex, formDepth);
}

async function visitShadings(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  resources: mupdfType.PDFObject,
  pageIndex: number,
  formDepth: number,
): Promise<void> {
  const shadings: {
    key: string | number;
    object: mupdfType.PDFObject;
    sharedObjectNumber: number | undefined;
  }[] = [];
  const namedShadings = resources.get('Shading');
  if (namedShadings?.isDictionary()) {
    namedShadings.forEach((shading, key) => {
      shadings.push({
        key,
        object: shading,
        sharedObjectNumber: shading.asIndirect() || undefined,
      });
    });
  }
  const patterns = resources.get('Pattern');
  if (patterns?.isDictionary()) {
    patterns.forEach((pattern, key) => {
      if (pattern.get('PatternType')?.asNumber() !== 2) {
        return;
      }
      // Skia writes the shading as a direct object in an indirect pattern, and
      // reuses the pattern when the same gradient is drawn with the same
      // transforms and bounding box.
      // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=905-912
      // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFGradientShader.cpp;l=1085-1100
      const shading = pattern.get('Shading');
      shadings.push({
        key,
        object: shading,
        sharedObjectNumber:
          shading.asIndirect() || pattern.asIndirect() || undefined,
      });
    });
  }

  for (const { key, object, sharedObjectNumber } of shadings) {
    if (!object.isDictionary()) {
      continue;
    }
    if (sharedObjectNumber) {
      if (context.processedShadings.has(sharedObjectNumber)) {
        continue;
      }
      context.processedShadings.add(sharedObjectNumber);
    }
    await visitNode(context, hooks, {
      kind: 'shading',
      pageIndex,
      origin: 'page',
      formDepth,
      objectNumber: object.asIndirect() || undefined,
      key,
      object,
    });
  }
}

async function visitType3Fonts(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  resources: mupdfType.PDFObject,
  pageIndex: number,
  formDepth: number,
): Promise<void> {
  const fonts = resources.get('Font');
  if (!fonts?.isDictionary()) {
    return;
  }
  const type3Fonts: mupdfType.PDFObject[] = [];
  fonts.forEach((font) => {
    if (font.get('Subtype')?.toString() === '/Type3') {
      type3Fonts.push(font);
    }
  });

  for (const font of type3Fonts) {
    const objectNumber = font.asIndirect() || undefined;
    if (objectNumber && context.visitedType3FontsOnPage.has(objectNumber)) {
      continue;
    }
    if (objectNumber) {
      context.visitedType3FontsOnPage.add(objectNumber);
    }
    // Chromium draws a color glyph through a form or image XObject that the
    // glyph description invokes from the font's resources.
    // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFFont.cpp;l=768-814
    const glyphResources = font.get('Resources');
    if (glyphResources?.isDictionary()) {
      // Chromium lists the luminosity soft mask of a glyph drawn from a
      // grayscale bitmap among the XObjects of its Type 3 font.
      // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFFont.cpp;l=857-879
      const glyphSoftMaskGroups =
        collectLuminositySoftMaskGroups(glyphResources);
      await visitResources(
        context,
        hooks,
        glyphResources,
        pageIndex,
        formDepth,
        objectNumber,
        glyphSoftMaskGroups,
      );
    }
  }
}

async function visitXObjects(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  resources: mupdfType.PDFObject,
  pageIndex: number,
  formDepth: number,
  ownerObjectNumber: number | undefined,
  excludedForms: ReadonlySet<number>,
): Promise<void> {
  const xobjects = resources.get('XObject');
  if (!xobjects || !xobjects.isDictionary()) {
    return;
  }
  const xobjectsObjectNumber = xobjects.asIndirect() || undefined;
  const resourcesObjectNumber = resources.asIndirect() || undefined;
  const dictionaryObjectNumber =
    xobjectsObjectNumber ?? resourcesObjectNumber ?? ownerObjectNumber;
  if (
    dictionaryObjectNumber &&
    context.visitedXObjectDictionariesOnPage.has(dictionaryObjectNumber)
  ) {
    return;
  }
  const resourceVisit =
    dictionaryObjectNumber &&
    context.processedXObjectDictionaries.has(dictionaryObjectNumber)
      ? 'subsequent-page'
      : 'initial';
  if (dictionaryObjectNumber) {
    context.processedXObjectDictionaries.add(dictionaryObjectNumber);
    context.visitedXObjectDictionariesOnPage.add(dictionaryObjectNumber);
  }

  // Collect keys first to avoid modification during iteration
  const entries: { key: string | number; value: mupdfType.PDFObject }[] = [];
  xobjects.forEach((value, key) => {
    entries.push({ key, value });
  });

  for (const { key, value } of entries) {
    const subtype = value.get('Subtype')?.toString();
    if (subtype === '/Form' && value.isStream()) {
      // Use original indirect reference for stream operations (see #735)
      const objectNumber = value.asIndirect() || undefined;
      if (objectNumber && excludedForms.has(objectNumber)) {
        continue;
      }
      if (objectNumber && context.visitedFormsOnPage.has(objectNumber)) {
        // Avoid circular references
        continue;
      }
      const processForm =
        !objectNumber || !context.processedForms.has(objectNumber);
      if (objectNumber) {
        context.processedForms.add(objectNumber);
        context.visitedFormsOnPage.add(objectNumber);
      }

      if (processForm) {
        await visitNode(context, hooks, {
          kind: 'form-xobject',
          pageIndex,
          origin: 'page',
          formDepth: formDepth + 1,
          objectNumber,
          key,
          object: value,
        });
        await visitContentStream(
          context,
          hooks,
          value,
          pageIndex,
          'page',
          formDepth + 1,
          'form',
        );
      }

      const nestedResources = value.get('Resources');
      if (nestedResources && nestedResources.isDictionary()) {
        await visitResources(
          context,
          hooks,
          nestedResources,
          pageIndex,
          formDepth + 1,
          objectNumber,
        );
      }
      continue;
    }

    if (subtype !== '/Image') {
      continue;
    }

    await visitNode(
      context,
      hooks,
      createImageXObjectNode(
        context,
        xobjects,
        key,
        value,
        pageIndex,
        formDepth,
        resourceVisit,
      ),
    );
  }
}

async function visitAnnotationAppearances(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
  pageObject: mupdfType.PDFObject,
  pageIndex: number,
): Promise<void> {
  // Annotations may have appearance streams with colors
  const annots = pageObject.get('Annots');
  if (!annots?.isArray()) {
    return;
  }

  for (let i = 0; i < annots.length; i++) {
    const annot = annots.get(i);
    if (!annot.isDictionary()) {
      continue;
    }
    const ap = annot.resolve().get('AP');
    if (!ap?.isDictionary()) {
      continue;
    }
    // Normal appearance
    const normalAppearance = ap.get('N');
    if (!normalAppearance) {
      continue;
    }
    if (normalAppearance.isStream()) {
      await visitContentStream(
        context,
        hooks,
        normalAppearance,
        pageIndex,
        'annotation-appearance',
        0,
        'appearance',
      );
    } else if (normalAppearance.isDictionary()) {
      // Multiple appearance states
      const appearances: mupdfType.PDFObject[] = [];
      normalAppearance.forEach((value) => {
        if (value?.isStream()) {
          appearances.push(value);
        }
      });
      for (const appearance of appearances) {
        await visitContentStream(
          context,
          hooks,
          appearance,
          pageIndex,
          'annotation-appearance',
          0,
          'appearance',
        );
      }
    }
  }
}

async function runBeforeVisitHooks(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
): Promise<void> {
  const hookContext: PdfDocumentHookContext = {
    document: context.document,
    mupdf: context.mupdf,
    setMinimumPdfVersion: context.setMinimumPdfVersion,
  };
  for (const hook of hooks) {
    if (!hook.beforeVisit) {
      continue;
    }
    context.signal?.throwIfAborted();
    await hook.beforeVisit(hookContext);
  }
}

async function visitDocument(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
): Promise<void> {
  await runBeforeVisitHooks(context, hooks);
  const pageCount = context.document.countPages();
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    context.signal?.throwIfAborted();
    context.visitedFormsOnPage.clear();
    context.visitedXObjectDictionariesOnPage.clear();
    context.visitedType3FontsOnPage.clear();
    using page = disposable(context.document.loadPage(pageIndex));
    const pageReference = page.getObject();
    const pageObject = pageReference.resolve();
    const contents = pageObject.get('Contents');
    if (contents) {
      await visitContents(context, hooks, contents, pageIndex);
    }
    const resources = pageObject.get('Resources');
    if (resources && resources.isDictionary()) {
      await visitResources(
        context,
        hooks,
        resources,
        pageIndex,
        0,
        pageReference.asIndirect() || undefined,
      );
    }
    // As of Chrome 151, no PDF generation path creates appearance resources, so they are intentionally not visited.
    // https://source.chromium.org/chromium/chromium/src/+/refs/tags/151.0.7922.173:third_party/skia/src/pdf/SkPDFDocument.cpp;l=337
    await visitAnnotationAppearances(context, hooks, pageObject, pageIndex);
  }
  await runAfterVisitHooks(context, hooks);
}

async function runAfterVisitHooks(
  context: PdfVisitContext,
  hooks: readonly PdfEditHook[],
): Promise<void> {
  const hookContext: PdfDocumentHookContext = {
    document: context.document,
    mupdf: context.mupdf,
    setMinimumPdfVersion: context.setMinimumPdfVersion,
  };
  for (const hook of hooks) {
    if (!hook.afterVisit) {
      continue;
    }
    context.signal?.throwIfAborted();
    await hook.afterVisit(hookContext);
  }
}

export async function editPdf(
  pdf: Uint8Array,
  hooks: readonly PdfEditHook[],
  { signal }: { signal?: AbortSignal } = {},
): Promise<Uint8Array> {
  signal?.throwIfAborted();
  if (
    hooks.every(
      (hook) =>
        hook.beforeVisit === undefined &&
        hook.visit === undefined &&
        hook.afterVisit === undefined,
    )
  ) {
    return pdf;
  }

  const mupdf = await importNodeModule('mupdf');
  using document = disposable(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- openDocument returns the Document base type; a PDF input yields a PDFDocument
    mupdf.PDFDocument.openDocument(
      pdf,
      'application/pdf',
    ) as mupdfType.PDFDocument,
  );
  await visitDocument(
    {
      document,
      mupdf,
      setMinimumPdfVersion: (minimumVersion) =>
        setMinimumPdfVersion(document, minimumVersion),
      signal,
      processedForms: new Set(),
      processedXObjectDictionaries: new Set(),
      processedShadings: new Set(),
      visitedFormsOnPage: new Set(),
      visitedXObjectDictionariesOnPage: new Set(),
      visitedType3FontsOnPage: new Set(),
    },
    hooks,
  );
  signal?.throwIfAborted();

  if (!document.hasUnsavedChanges()) {
    return pdf;
  }

  using outputBuffer = disposable(document.saveToBuffer('compress'));
  // Create a copy to ensure the data remains valid after the buffer is destroyed
  return new Uint8Array(outputBuffer.asUint8Array());
}
