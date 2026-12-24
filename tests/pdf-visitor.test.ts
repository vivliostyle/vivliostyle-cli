import fs from 'node:fs';
import path from 'node:path';

import {
  type PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  type PDFRef,
} from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';

import {
  editPdf,
  type PdfEditHook,
  type PdfImageXObjectNode,
  type PdfVisitNode,
} from '../src/output/pdf-visitor.js';

const signal = AbortSignal.any([]);

function visitImageXObject(
  node: PdfVisitNode,
  visit: (node: PdfImageXObjectNode) => void,
): void {
  if (node.kind === 'image-xobject') {
    visit(node);
  }
}

function describeNode(node: PdfVisitNode): string {
  if (node.kind === 'content-stream') {
    return `page ${node.pageIndex}: ${node.role} at depth ${node.formDepth}`;
  }
  if (node.kind === 'image-xobject') {
    return `page ${node.pageIndex}: ${node.kind} ${node.key} (${node.resourceVisit})`;
  }
  return `page ${node.pageIndex}: ${node.kind} ${node.key}`;
}

function addPageWithType3Font(
  document: PDFDocument,
  glyphResources: PDFDict,
): PDFRef {
  const font = document.context.register(
    document.context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, 0, 1000, 1000],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      FirstChar: 0,
      LastChar: 0,
      Widths: [1000],
      Encoding: { Type: 'Encoding', Differences: [0, PDFName.of('g1')] },
      CharProcs: {
        g1: document.context.register(
          document.context.stream('1000 0 d0 /Xg1 Do'),
        ),
      },
      Resources: glyphResources,
    }),
  );
  addPageWithFont(document, font);
  return font;
}

function addPageWithFont(document: PDFDocument, font: PDFRef): void {
  document
    .addPage([200, 200])
    .node.set(
      PDFName.of('Resources'),
      document.context.obj({ Font: { F1: font } }),
    );
}

describe('editPdf', () => {
  it('returns without opening the PDF when no hooks are registered', async () => {
    const pdf = new Uint8Array([1, 2, 3]);

    const result = await editPdf(pdf, []);

    expect(result).toBe(pdf);
  });

  it('returns without opening the PDF when hooks have no callbacks', async () => {
    const pdf = new Uint8Array([1, 2, 3]);

    const result = await editPdf(pdf, [{}, {}]);

    expect(result).toBe(pdf);
  });

  it('runs every registered afterVisit hook', async () => {
    const firstVisit = vi.fn<NonNullable<PdfEditHook['visit']>>();
    const secondVisit = vi.fn<NonNullable<PdfEditHook['visit']>>();
    const firstAfterVisit = vi.fn<NonNullable<PdfEditHook['afterVisit']>>();
    const secondAfterVisit = vi.fn<NonNullable<PdfEditHook['afterVisit']>>();
    const firstHook: PdfEditHook = {
      visit: firstVisit,
      afterVisit: firstAfterVisit,
    };
    const secondHook: PdfEditHook = {
      visit: secondVisit,
      afterVisit: secondAfterVisit,
    };
    const pdf = fs.readFileSync(
      path.join(import.meta.dirname, 'fixtures', 'cmyk', 'text.pdf'),
    );

    await editPdf(pdf, [firstHook, secondHook], { signal });

    expect(firstVisit).toHaveBeenCalled();
    expect(secondVisit).toHaveBeenCalledTimes(firstVisit.mock.calls.length);
    expect(firstAfterVisit).toHaveBeenCalledOnce();
    expect(secondAfterVisit).toHaveBeenCalledOnce();
  });

  it('runs hooks in array order during one traversal', async () => {
    const order: string[] = [];
    let firstVisits = 0;
    let secondVisits = 0;
    const firstHook: PdfEditHook = {
      visit: () => {
        order.push('first');
        firstVisits++;
      },
    };
    const secondHook: PdfEditHook = {
      visit: () => {
        order.push('second');
        secondVisits++;
      },
    };
    const pdf = fs.readFileSync(
      path.join(import.meta.dirname, 'fixtures', 'cmyk', 'text.pdf'),
    );

    await editPdf(pdf, [firstHook, secondHook], { signal });

    expect(firstVisits).toBeGreaterThan(0);
    expect(secondVisits).toBe(firstVisits);
    expect(order).toEqual(
      Array.from({ length: firstVisits }, () => ['first', 'second']).flat(),
    );
  });

  it('passes image replacements to subsequent hooks', async () => {
    let replacementObjectNumber: number | undefined;
    let firstVisits = 0;
    let secondVisits = 0;
    const firstHook: PdfEditHook = {
      visit: ({ document, node }) =>
        visitImageXObject(node, (imageNode) => {
          const image = document.loadImage(imageNode.object);
          try {
            const replacement = document.addImage(image);
            replacement
              .resolve()
              .put('VisitMarker', document.newName('Replaced'));
            replacementObjectNumber = replacement.asIndirect();
            imageNode.replaceWith(replacement);
            firstVisits++;
          } finally {
            image.destroy();
          }
        }),
    };
    const secondHook: PdfEditHook = {
      visit: ({ node }) =>
        visitImageXObject(node, (imageNode) => {
          expect(imageNode.object.asIndirect()).toBe(replacementObjectNumber);
          expect(imageNode.objectNumber).toBe(replacementObjectNumber);
          expect(imageNode.resolved.get('VisitMarker').toString()).toBe(
            '/Replaced',
          );
          secondVisits++;
        }),
    };
    const pdf = fs.readFileSync(
      path.join(import.meta.dirname, 'fixtures', 'cmyk', 'image.pdf'),
    );

    await editPdf(pdf, [firstHook, secondHook], { signal });

    expect(firstVisits).toBeGreaterThan(0);
    expect(secondVisits).toBe(firstVisits);
  });

  it('skips Annots entries that are not dictionaries', async () => {
    const input = await PDFDocument.create();
    const page = input.addPage([200, 200]);
    const appearance = input.context.register(
      input.context.stream('0 0 10 10 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 10, 10],
      }),
    );
    page.node.set(
      PDFName.of('Annots'),
      input.context.obj([
        PDFNull,
        7,
        {
          Type: 'Annot',
          Subtype: 'Square',
          Rect: [0, 0, 10, 10],
          AP: { N: appearance },
        },
      ]),
    );
    const visit = vi.fn<NonNullable<PdfEditHook['visit']>>();

    await editPdf(await input.save(), [{ visit }], { signal });

    expect(
      visit.mock.calls.filter(
        ([{ node }]) => node.origin === 'annotation-appearance',
      ),
    ).toHaveLength(1);
  });

  it('visits the XObjects of a Type 3 font on every page that uses the font', async () => {
    const input = await PDFDocument.create();
    const glyphForm = input.context.register(
      input.context.stream('0 1 1 rg 0 0 1 1 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 1, 1],
      }),
    );
    const glyphImage = input.context.register(
      input.context.stream(new Uint8Array(3), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 1,
        Height: 1,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
      }),
    );
    const font = addPageWithType3Font(
      input,
      input.context.obj({ XObject: { Xg1: glyphForm, Xg2: glyphImage } }),
    );
    addPageWithFont(input, font);
    const visited: string[] = [];

    await editPdf(
      await input.save(),
      [
        {
          visit: ({ node }) => {
            visited.push(describeNode(node));
          },
        },
      ],
      { signal },
    );

    expect(visited).toEqual([
      'page 0: form-xobject Xg1',
      'page 0: form at depth 1',
      'page 0: image-xobject Xg2 (initial)',
      'page 1: image-xobject Xg2 (subsequent-page)',
    ]);
  });

  it('skips the soft mask listed among the XObjects of a Type 3 font', async () => {
    const input = await PDFDocument.create();
    const softMaskGroup = input.context.register(
      input.context.stream('0 0 1 1 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 1, 1],
        Group: { Type: 'Group', S: 'Transparency', CS: 'DeviceGray' },
      }),
    );
    addPageWithType3Font(
      input,
      input.context.obj({
        XObject: { Xg1: softMaskGroup },
        ExtGState: {
          G1: input.context.register(
            input.context.obj({
              Type: 'ExtGState',
              SMask: { Type: 'Mask', S: 'Luminosity', G: softMaskGroup },
            }),
          ),
        },
      }),
    );
    const visit = vi.fn<NonNullable<PdfEditHook['visit']>>();

    await editPdf(await input.save(), [{ visit }], { signal });

    expect(visit).not.toHaveBeenCalled();
  });

  it('visits the shadings of shading patterns and of Shading resources', async () => {
    const input = await PDFDocument.create();
    const shading = {
      ShadingType: 2,
      ColorSpace: 'DeviceRGB',
      Coords: [0, 0, 1, 0],
      Function: { FunctionType: 2, Domain: [0, 1], N: 1 },
    };
    const form = input.context.register(
      input.context.stream('/Sh2 sh', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 1, 1],
        Resources: { Shading: { Sh2: shading } },
      }),
    );
    const tilingPattern = input.context.register(
      input.context.stream('0 0 1 1 re f', {
        Type: 'Pattern',
        PatternType: 1,
        PaintType: 1,
        TilingType: 1,
        BBox: [0, 0, 1, 1],
        XStep: 1,
        YStep: 1,
        Resources: {},
      }),
    );
    input.addPage([200, 200]).node.set(
      PDFName.of('Resources'),
      input.context.obj({
        XObject: { Fm1: form },
        Shading: { Sh1: shading },
        Pattern: {
          P1: { Type: 'Pattern', PatternType: 2, Shading: shading },
          P2: tilingPattern,
        },
      }),
    );
    const visited: string[] = [];

    await editPdf(
      await input.save(),
      [
        {
          visit: ({ node }) => {
            visited.push(describeNode(node));
          },
        },
      ],
      { signal },
    );

    expect(visited).toEqual([
      'page 0: form-xobject Fm1',
      'page 0: form at depth 1',
      'page 0: shading Sh2',
      'page 0: shading Sh1',
      'page 0: shading P1',
    ]);
  });

  it('visits a shading once when several pages use it', async () => {
    const input = await PDFDocument.create();
    const shading = input.context.register(
      input.context.obj({
        ShadingType: 2,
        ColorSpace: 'DeviceRGB',
        Coords: [0, 0, 1, 0],
        Function: { FunctionType: 2, Domain: [0, 1], N: 1 },
      }),
    );
    const pattern = input.context.register(
      input.context.obj({
        Type: 'Pattern',
        PatternType: 2,
        Shading: {
          ShadingType: 2,
          ColorSpace: 'DeviceRGB',
          Coords: [0, 0, 1, 0],
          Function: { FunctionType: 2, Domain: [0, 1], N: 1 },
        },
      }),
    );
    for (const name of ['first', 'second']) {
      input.addPage([200, 200]).node.set(
        PDFName.of('Resources'),
        input.context.obj({
          Shading: { [`${name}Shading`]: shading },
          Pattern: {
            [`${name}SharedShading`]: {
              Type: 'Pattern',
              PatternType: 2,
              Shading: shading,
            },
            [`${name}SharedPattern`]: pattern,
          },
        }),
      );
    }
    const visited: string[] = [];

    await editPdf(
      await input.save(),
      [
        {
          visit: ({ node }) => {
            visited.push(describeNode(node));
          },
        },
      ],
      { signal },
    );

    expect(visited).toEqual([
      'page 0: shading firstShading',
      'page 0: shading firstSharedPattern',
    ]);
  });

  it('stops visiting nodes after cancellation', async () => {
    const controller = new AbortController();
    const firstVisit = vi.fn<NonNullable<PdfEditHook['visit']>>(() => {
      controller.abort();
    });
    const secondVisit = vi.fn<NonNullable<PdfEditHook['visit']>>();
    const pdf = fs.readFileSync(
      path.join(import.meta.dirname, 'fixtures', 'cmyk', 'text.pdf'),
    );

    const firstHook: PdfEditHook = {
      visit: firstVisit,
    };
    const secondHook: PdfEditHook = {
      visit: secondVisit,
    };
    await expect(
      editPdf(pdf, [firstHook, secondHook], { signal: controller.signal }),
    ).rejects.toThrow('This operation was aborted');
    expect(firstVisit).toHaveBeenCalledOnce();
    expect(secondVisit).not.toHaveBeenCalled();
  });

  it('stops running afterVisit hooks after cancellation', async () => {
    const controller = new AbortController();
    const firstAfterVisit = vi.fn<NonNullable<PdfEditHook['afterVisit']>>(
      () => {
        controller.abort();
      },
    );
    const secondAfterVisit = vi.fn<NonNullable<PdfEditHook['afterVisit']>>();
    const firstHook: PdfEditHook = {
      afterVisit: firstAfterVisit,
    };
    const secondHook: PdfEditHook = {
      afterVisit: secondAfterVisit,
    };
    const pdf = fs.readFileSync(
      path.join(import.meta.dirname, 'fixtures', 'cmyk', 'text.pdf'),
    );

    await expect(
      editPdf(pdf, [firstHook, secondHook], { signal: controller.signal }),
    ).rejects.toThrow('This operation was aborted');
    expect(firstAfterVisit).toHaveBeenCalledOnce();
    expect(secondAfterVisit).not.toHaveBeenCalled();
  });
});
