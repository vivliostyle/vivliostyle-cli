import { disposable } from '../disposable.js';
import type { PdfEditHook } from './pdf-visitor.js';

/**
 * Creates a hook that removes Link annotations (which Chromium writes for `<a>`
 * elements) from each page's Annots array and deletes them.
 *
 * Intentional limitation: the logical structure is left as it is. The more the
 * hook edits, the more it must guarantee across the PDF specification and
 * across Chromium versions, including future ones. Acrobat's PDF/X preflight
 * reports the annotations but not the references left in the structure tree,
 * so the hook removes only the annotations. An object reference to a removed
 * annotation stays in its structure element, and the annotation's entry stays
 * in the parent tree. The remaining object reference points to an undefined
 * object and is treated as a reference to the null object.
 * ISO 32000-1:2008, 7.3.10:
 * https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf
 */
export function createRemoveLinksHook(): PdfEditHook {
  return {
    afterVisit({ document }) {
      const pageCount = document.countPages();
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        using page = disposable(document.findPage(pageIndex));
        using annotations = disposable(page.get('Annots'));
        if (!annotations.isArray()) {
          continue;
        }
        // Blink reports each outline rectangle of a link element, and
        // SkPDFDocument::getAnnotations() writes each as an indirect Link
        // annotation dictionary. SkPDFDocument::onEndPage() adds them to the
        // page's Annots array, omitting Annots on pages without links.
        // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/blink/renderer/core/paint/object_painter.cc;l=51-97
        // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFDocument.cpp;l=309-317
        // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFDocument.cpp;l=337-373
        // https://source.chromium.org/chromium/chromium/src/+/refs/tags/160.0.8195.19:third_party/skia/src/pdf/SkPDFDocument.cpp;l=390-393
        for (let i = annotations.length - 1; i >= 0; i--) {
          using annotation = disposable(annotations.get(i));
          using subtype = disposable(annotation.get('Subtype'));
          if (!subtype.isName() || subtype.asName() !== 'Link') {
            continue;
          }
          annotations.delete(i);
          if (annotation.isIndirect()) {
            document.deleteObject(annotation.asIndirect());
          }
        }
        if (annotations.length === 0) {
          page.delete('Annots');
        }
      }
    },
  };
}
