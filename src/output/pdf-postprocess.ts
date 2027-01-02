import fs from 'node:fs';

import upath from 'upath';

import type { PdfOutput } from '../config/resolve.js';
import type { CMYKValue, CmykMap, Meta, TOCItem } from '../global-viewer.js';
import { Logger } from '../logger.js';
import { createCmykColorHook } from './cmyk.js';
import { createDefaultRgbHook } from './default-rgb.js';
import { createReplaceImageHook } from './image.js';
import {
  createPdfDocumentHook,
  type PageSizeData,
  type PDFMetadataOptions,
  resolvePdfMetadata,
} from './pdf-document.js';
import { editPdf } from './pdf-visitor.js';
import { createPdfxHook } from './pdfx.js';
import { createReplaceShadingHook } from './shading.js';

export type SaveOption = Pick<
  PdfOutput,
  | 'cmyk'
  | 'replaceImage'
  | 'defaultRgbProfile'
  | 'pdfx'
  | 'experimentalReplaceShading'
  | 'experimentalShadingListOutput'
> & {
  cmykMap: CmykMap;
  signal?: AbortSignal;
};

export type PostProcessOptions = SaveOption & {
  pdf: Uint8Array;
  output: string;
  metadata?: Meta;
  metadataOptions?: PDFMetadataOptions;
  tocItems?: TOCItem[];
  pageSizeData?: PageSizeData[];
};

export async function postProcessPDF({
  pdf: sourcePdf,
  output,
  metadata,
  metadataOptions,
  tocItems,
  pageSizeData,
  cmyk: cmykConfig,
  cmykMap,
  replaceImage: replaceImageConfig,
  defaultRgbProfile,
  pdfx,
  experimentalReplaceShading = [],
  experimentalShadingListOutput,
  signal,
}: PostProcessOptions): Promise<void> {
  let pdf = sourcePdf;
  signal?.throwIfAborted();

  const colorMap = new Map<string, CMYKValue>(Object.entries(cmykMap));
  if (cmykConfig && cmykConfig.mapOutput) {
    const mapOutputDir = upath.dirname(cmykConfig.mapOutput);
    await fs.promises.mkdir(mapOutputDir, { recursive: true });
    await fs.promises.writeFile(
      cmykConfig.mapOutput,
      JSON.stringify(Object.fromEntries(colorMap), null, 2),
    );
    Logger.logInfo(`CMYK color map saved to ${cmykConfig.mapOutput}`);
  }

  const replacesColors =
    cmykConfig && (colorMap.size > 0 || cmykConfig.fallback !== undefined);
  const replacesImages = replaceImageConfig.length > 0;
  if (replacesColors && replacesImages) {
    Logger.logInfo('Converting CMYK colors and replacing images');
  } else if (replacesColors) {
    Logger.logInfo('Converting CMYK colors');
  } else if (replacesImages) {
    Logger.logInfo('Replacing images');
  }
  if (pdfx !== undefined) {
    Logger.logInfo(
      `Labeling the output as PDF/${pdfx.version} without checking conformance. Verify the output with your print provider's preflight check.`,
    );
  }

  const failures: string[] = [];

  const cmykColorHook = cmykConfig
    ? createCmykColorHook(
        colorMap,
        cmykConfig.fallback,
        cmykConfig ? cmykConfig.ifUnmappedColorsFound : 'ignore',
        failures,
      )
    : {};

  const defaultRgbHook =
    defaultRgbProfile === undefined
      ? {}
      : createDefaultRgbHook(defaultRgbProfile);
  const pdfxHook = pdfx === undefined ? {} : createPdfxHook(pdfx);
  const documentHook = createPdfDocumentHook({
    metadata:
      metadata === undefined
        ? undefined
        : resolvePdfMetadata(metadata, metadataOptions),
    tocItems: tocItems && tocItems.length > 0 ? tocItems : undefined,
    pageSizeData,
  });

  const replaceImageHook = createReplaceImageHook(
    replaceImageConfig,
    cmykConfig ? cmykConfig.ifIncompatibleImagesFound : 'ignore',
    failures,
  );
  const replaceShadingHook = createReplaceShadingHook(
    experimentalReplaceShading,
    experimentalShadingListOutput,
    cmykConfig ? cmykConfig.experimentalIfIncompatibleShadingsFound : 'ignore',
    failures,
  );
  pdf = await editPdf(
    pdf,
    [
      documentHook,
      cmykColorHook,
      defaultRgbHook,
      replaceImageHook,
      replaceShadingHook,
      pdfxHook,
    ],
    { signal },
  );
  signal?.throwIfAborted();

  if (failures.length > 0) {
    throw new Error(failures.join('; '));
  }

  await fs.promises.writeFile(output, pdf);
}
