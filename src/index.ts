import * as v from 'valibot';
import type { ViteDevServer } from 'vite';

import { VivliostyleInlineConfig } from './config/schema.js';
import { build as _build } from './core/build.js';
import { create as _create } from './core/create.js';
import { preview as _preview } from './core/preview.js';
import { createTheme as _createTheme } from './core/theme-create.js';
import {
  type ThemeValidationResult,
  validateTheme as _validateTheme,
} from './core/theme-validate.js';
import type { PublicationManifest as _PublicationManifest } from './schema/publication.schema.js';

export {
  readMetadata,
  VFM,
  type Metadata,
  type StringifyMarkdownOptions,
} from '@vivliostyle/vfm';
export type { CMYKValue } from './global-viewer.js';
export { defineConfig } from './config/define.js';
export type {
  CmykConversion,
  CmykConvertFunction,
  FunctionBasedShadingFunction,
  ImageConversionReplacement,
  PaintedShading,
  ReplaceFunction,
  ReplaceFunctionContext,
  Shading,
  ShadingFunction,
  ShadingReplacementPair,
  StructuredDocument,
  StructuredDocumentSection,
  TocCompose,
  VivliostyleConfigSchema,
  VivliostylePackageMetadata,
  VivliostyleTemplateManifest,
} from './config/schema.js';
export type { ThemeTemplateVariable } from './core/theme-create.js';
export type { ThemeValidationResult } from './core/theme-validate.js';
export type { TemplateVariable } from './create-template.js';
export {
  createBuiltinCmykConversion,
  createBuiltinGrayConversion,
  createBuiltinCmykConversionReplacement,
  createBuiltinGrayConversionReplacement,
  createBuiltinRgbConversionReplacement,
  createIccConversion,
  createIccConversionReplacement,
} from './image-replacement.js';
export type {
  ColorConversionOptions,
  IccConversionOptions,
} from './image-replacement.js';
export { createVitePlugin } from './vite-adapter.js';
/** @hidden */
export type PublicationManifest = _PublicationManifest;

/**
 * Build publication file(s) from the given configuration.
 *
 * ```ts
 * import { build } from '@vivliostyle/cli';
 * build({
 *   configPath: './vivliostyle.config.js',
 *   logLevel: 'silent',
 * });
 * ```
 *
 * @param options
 * @returns
 */
export function build(options: VivliostyleInlineConfig): Promise<void> {
  const parsed = v.parse(VivliostyleInlineConfig, options);
  return _build(parsed);
}

/**
 * Open a browser for previewing the publication.
 *
 * @param options
 * @returns
 */
export function preview(
  options: VivliostyleInlineConfig,
): Promise<ViteDevServer> {
  const parsed = v.parse(VivliostyleInlineConfig, options);
  return _preview(parsed);
}

/**
 * Scaffold a new Vivliostyle project.
 *
 * @param options
 * @returns
 */
export function create(options: VivliostyleInlineConfig): Promise<void> {
  const parsed = v.parse(VivliostyleInlineConfig, options);
  return _create(parsed);
}

/**
 * Scaffold a new Vivliostyle theme package.
 *
 * @param options
 * @returns
 */
export function createTheme(options: VivliostyleInlineConfig): Promise<void> {
  const parsed = v.parse(VivliostyleInlineConfig, options);
  return _createTheme(parsed);
}

/**
 * Validate a Vivliostyle theme package.
 *
 * @param options
 * @returns Validation results. The package is valid if no result has the type `error`.
 */
export function validateTheme(
  options: VivliostyleInlineConfig,
): Promise<ThemeValidationResult[]> {
  const parsed = v.parse(VivliostyleInlineConfig, options);
  return _validateTheme(parsed);
}
