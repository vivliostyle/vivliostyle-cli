import fs from 'node:fs';
import path from 'node:path';

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFRef,
} from 'pdf-lib';
import { assert, expect, it, onTestFinished } from 'vitest';

import { postProcessPDF } from '../src/output/pdf-postprocess.js';
import { editPdf } from '../src/output/pdf-visitor.js';
import { createRemoveLinksHook } from '../src/output/remove-links.js';

const fixturesDir = path.join(import.meta.dirname, 'fixtures', 'remove-links');
const chromiumPdf = fs.readFileSync(path.join(fixturesDir, 'links.pdf'));
const chromiumShapesPdf = fs.readFileSync(path.join(fixturesDir, 'shapes.pdf'));

function load(pdf: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(pdf, { updateMetadata: false });
}

async function removeLinks(pdf: Uint8Array): Promise<PDFDocument> {
  return load(await editPdf(pdf, [createRemoveLinksHook()]));
}

function isNamed(dictionary: PDFDict, key: string, name: string): boolean {
  return dictionary.get(PDFName.of(key)) === PDFName.of(name);
}

function dictionaries(document: PDFDocument): PDFDict[] {
  return document.context
    .enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFDict => object instanceof PDFDict);
}

function linkAnnotationObjects(document: PDFDocument): PDFDict[] {
  return dictionaries(document).filter((dictionary) =>
    isNamed(dictionary, 'Subtype', 'Link'),
  );
}

function annotations(document: PDFDocument): PDFDict[] {
  return document.getPages().flatMap((page) => {
    const array = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    return array
      ? Array.from({ length: array.size() }, (_, i) => array.lookup(i, PDFDict))
      : [];
  });
}

function structureElements(document: PDFDocument): PDFDict[] {
  return dictionaries(document).filter((dictionary) =>
    isNamed(dictionary, 'Type', 'StructElem'),
  );
}

function objectReferenceTargets(document: PDFDocument): PDFRef[] {
  return structureElements(document)
    .flatMap((structureElement) => {
      const kids = structureElement.lookup(PDFName.of('K'));
      return kids instanceof PDFArray
        ? Array.from({ length: kids.size() }, (_, i) => kids.lookup(i))
        : [kids];
    })
    .filter(
      (kid): kid is PDFDict =>
        kid instanceof PDFDict && isNamed(kid, 'Type', 'OBJR'),
    )
    .map((objectReference) => {
      const target = objectReference.get(PDFName.of('Obj'));
      assert(target instanceof PDFRef);
      return target;
    });
}

function parentTreeKeys(document: PDFDocument): number[] {
  const numbers = document.catalog
    .lookup(PDFName.of('StructTreeRoot'), PDFDict)
    .lookup(PDFName.of('ParentTree'), PDFDict)
    .lookup(PDFName.of('Nums'), PDFArray);
  return Array.from({ length: numbers.size() / 2 }, (_, i) =>
    numbers.lookup(i * 2, PDFNumber).asNumber(),
  );
}

function destinationNames(document: PDFDocument): string[] {
  return (
    document.catalog
      .lookupMaybe(PDFName.of('Dests'), PDFDict)
      ?.keys()
      .map(String) ?? []
  );
}

async function annotatedPdf(
  annotationsOf: (document: PDFDocument) => PDFObject[],
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document
    .addPage()
    .node.set(
      PDFName.of('Annots'),
      document.context.obj(annotationsOf(document)),
    );
  return document.save({ useObjectStreams: false });
}

function annotation(document: PDFDocument, subtype: string): PDFDict {
  return document.context.obj({
    Type: 'Annot',
    Subtype: subtype,
    Rect: [0, 0, 10, 10],
  });
}

it.each([
  ['links.pdf', chromiumPdf, 8],
  ['shapes.pdf', chromiumShapesPdf, 11],
])(
  'removes link annotations from Chromium PDF %s and leaves the logical structure as it is',
  async (_, pdf, linkCount) => {
    const before = await load(pdf);
    expect(annotations(before)).toHaveLength(linkCount);
    expect(objectReferenceTargets(before)).toHaveLength(linkCount);

    const after = await removeLinks(pdf);

    expect(after.getPage(0).node.has(PDFName.of('Annots'))).toBe(false);
    expect(linkAnnotationObjects(after)).toEqual([]);
    expect(objectReferenceTargets(after)).toEqual(
      objectReferenceTargets(before),
    );
    expect(
      objectReferenceTargets(after).filter(
        (target) => after.context.lookup(target) !== undefined,
      ),
    ).toEqual([]);
    expect(parentTreeKeys(after)).toEqual(parentTreeKeys(before));
    expect(structureElements(after)).toHaveLength(
      structureElements(before).length,
    );
    expect(destinationNames(after)).toEqual(destinationNames(before));
  },
);

it('keeps annotations of other subtypes', async () => {
  const after = await removeLinks(
    await annotatedPdf((document) => [
      document.context.register(annotation(document, 'Text')),
      document.context.register(annotation(document, 'Link')),
    ]),
  );

  expect(
    annotations(after).map((kept) => kept.get(PDFName.of('Subtype'))),
  ).toEqual([PDFName.of('Text')]);
  expect(linkAnnotationObjects(after)).toEqual([]);
});

it('removes a link annotation written as a direct dictionary', async () => {
  const after = await removeLinks(
    await annotatedPdf((document) => [annotation(document, 'Link')]),
  );

  expect(after.getPage(0).node.has(PDFName.of('Annots'))).toBe(false);
});

it.each([
  [true, 0],
  [false, 8],
  [undefined, 8],
])(
  'postProcessPDF with removeLinks %j leaves %d link annotations',
  async (removeLinksOption, expected) => {
    const root = path.join(import.meta.dirname, '..', '.tmp');
    fs.mkdirSync(root, { recursive: true });
    const temporaryDir = fs.mkdtempSync(path.join(root, 'remove-links-'));
    onTestFinished(() =>
      fs.rmSync(temporaryDir, { recursive: true, force: true }),
    );
    const output = path.join(temporaryDir, 'output.pdf');

    await postProcessPDF({
      pdf: chromiumPdf,
      output,
      preflight: undefined,
      preflightOption: [],
      image: 'vivliostyle/cli',
      cmyk: false,
      cmykMap: {},
      replaceImage: [],
      removeLinks: removeLinksOption,
    });

    expect(annotations(await load(fs.readFileSync(output)))).toHaveLength(
      expected,
    );
  },
);
