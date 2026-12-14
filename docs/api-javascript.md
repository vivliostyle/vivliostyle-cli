# JavaScript API

<!-- START JavaScript API -->
## Exported members

### Functions

- [`build`](#build)
- [`create`](#create)
- [`createBuiltinCmykConversion`](#createbuiltincmykconversion)
- [`createBuiltinCmykConversionReplacement`](#createbuiltincmykconversionreplacement)
- [`createBuiltinGrayConversion`](#createbuiltingrayconversion)
- [`createBuiltinGrayConversionReplacement`](#createbuiltingrayconversionreplacement)
- [`createBuiltinRgbConversionReplacement`](#createbuiltinrgbconversionreplacement)
- [`createIccConversion`](#createiccconversion)
- [`createIccConversionReplacement`](#createiccconversionreplacement)
- [`createTheme`](#createtheme)
- [`createVitePlugin`](#createviteplugin)
- [`defineConfig`](#defineconfig)
- [`preview`](#preview)
- [`validateTheme`](#validatetheme)
- [`VFM`](#vfm)

### Interfaces

- [`CMYKValue`](#cmykvalue)
- [`ColorConversionOptions`](#colorconversionoptions)
- [`IccConversionOptions`](#iccconversionoptions)
- [`ReplaceFunctionContext`](#replacefunctioncontext)
- [`ShadingReplacementPair`](#shadingreplacementpair)
- [`StringifyMarkdownOptions`](#stringifymarkdownoptions)
- [`TemplateVariable`](#templatevariable)
- [`ThemeTemplateVariable`](#themetemplatevariable)
- [`ThemeValidationResult`](#themevalidationresult)

### Type Aliases

- [`CmykConversion`](#cmykconversion)
- [`CmykConvertFunction`](#cmykconvertfunction)
- [`FunctionBasedShadingFunction`](#functionbasedshadingfunction)
- [`ImageConversionReplacement`](#imageconversionreplacement)
- [`Metadata`](#metadata)
- [`PaintedShading`](#paintedshading)
- [`ReplaceFunction`](#replacefunction)
- [`Shading`](#shading)
- [`ShadingFunction`](#shadingfunction)
- [`StructuredDocument`](#structureddocument)
- [`StructuredDocumentSection`](#structureddocumentsection)
- [`TocCompose`](#toccompose)
- [`VivliostyleConfigSchema`](#vivliostyleconfigschema)
- [`VivliostylePackageMetadata`](#vivliostylepackagemetadata)
- [`VivliostylePackageMetadata`](#vivliostylepackagemetadata)
- [`VivliostyleTemplateManifest`](#vivliostyletemplatemanifest)
- [`VivliostyleTemplateManifest`](#vivliostyletemplatemanifest)

### Variables

- [`readMetadata`](#readmetadata)

## Functions

### build()

> **build**(`options`): `Promise`\<`void`\>

Build publication file(s) from the given configuration.

```ts
import { build } from '@vivliostyle/cli';
build({
  configPath: './vivliostyle.config.js',
  logLevel: 'silent',
});
```

#### Parameters

##### options

###### author?

`string` = `...`

###### bleed?

`string` = `...`

###### browser?

`string` = `...`

###### browserUrl?

`string` = `...`

###### category?

`"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` = `...`

###### cmyk?

`boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} = `CmykSchema`

###### config?

`string` = `...`

###### configData?

[`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` = `...`

###### createConfigFileOnly?

`boolean` = `...`

###### cropMarks?

`boolean` = `...`

###### cropOffset?

`string` = `...`

###### css?

`string` = `...`

###### cwd?

`string` = `...`

###### description?

`string` = `...`

###### disableServerStartup?

`boolean` = `...`

###### enableStaticServe?

`boolean` = `...`

###### enableViewerStartPage?

`boolean` = `...`

###### executableBrowser?

`string` = `...`

###### host?

`string` \| `boolean` = `...`

###### ignoreHttpsErrors?

`boolean` = `...`

###### image?

`string` = `...`

###### input?

`string` = `...`

###### installDependencies?

`boolean` = `...`

###### language?

`string` = `...`

###### license?

`string` = `...`

###### logger?

`LoggerInterface` = `...`

###### logLevel?

`"silent"` \| `"info"` \| `"verbose"` \| `"debug"` = `...`

###### name?

`string` = `...`

###### openViewer?

`boolean` = `...`

###### output?

`string` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### port?

`number` = `...`

###### preflight?

`"press-ready"` \| `"press-ready-local"` = `...`

###### preflightOption?

`string` \| `string`[] = `...`

###### pressReady?

`boolean` = `...`

###### projectPath?

`string` = `...`

###### proxyBypass?

`string` = `...`

###### proxyPass?

`string` = `...`

###### proxyServer?

`string` = `...`

###### proxyUser?

`string` = `...`

###### quick?

`boolean` = `...`

###### readingProgression?

`"ltr"` \| `"rtl"` = `...`

###### renderMode?

`"local"` \| `"docker"` = `...`

###### sandbox?

`boolean` = `...`

###### signal?

`AbortSignal` = `...`

###### singleDoc?

`boolean` = `...`

###### size?

`string` = `...`

###### stderr?

`Writable` = `...`

###### stdin?

`Readable` = `...`

###### stdout?

`Writable` = `...`

###### style?

`string` = `...`

###### template?

`string` = `...`

###### theme?

`string` \| `false` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### themePath?

`string` = `...`

###### timeout?

`number` = `...`

###### title?

`string` = `...`

###### userStyle?

`string` = `...`

###### viewer?

`string` = `...`

###### viewerParam?

`string` = `...`

###### vite?

`UserConfig` = `...`

###### viteConfigFile?

`string` \| `boolean` = `...`

#### Returns

`Promise`\<`void`\>

***

### create()

> **create**(`options`): `Promise`\<`void`\>

Scaffold a new Vivliostyle project.

#### Parameters

##### options

###### author?

`string` = `...`

###### bleed?

`string` = `...`

###### browser?

`string` = `...`

###### browserUrl?

`string` = `...`

###### category?

`"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` = `...`

###### cmyk?

`boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} = `CmykSchema`

###### config?

`string` = `...`

###### configData?

[`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` = `...`

###### createConfigFileOnly?

`boolean` = `...`

###### cropMarks?

`boolean` = `...`

###### cropOffset?

`string` = `...`

###### css?

`string` = `...`

###### cwd?

`string` = `...`

###### description?

`string` = `...`

###### disableServerStartup?

`boolean` = `...`

###### enableStaticServe?

`boolean` = `...`

###### enableViewerStartPage?

`boolean` = `...`

###### executableBrowser?

`string` = `...`

###### host?

`string` \| `boolean` = `...`

###### ignoreHttpsErrors?

`boolean` = `...`

###### image?

`string` = `...`

###### input?

`string` = `...`

###### installDependencies?

`boolean` = `...`

###### language?

`string` = `...`

###### license?

`string` = `...`

###### logger?

`LoggerInterface` = `...`

###### logLevel?

`"silent"` \| `"info"` \| `"verbose"` \| `"debug"` = `...`

###### name?

`string` = `...`

###### openViewer?

`boolean` = `...`

###### output?

`string` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### port?

`number` = `...`

###### preflight?

`"press-ready"` \| `"press-ready-local"` = `...`

###### preflightOption?

`string` \| `string`[] = `...`

###### pressReady?

`boolean` = `...`

###### projectPath?

`string` = `...`

###### proxyBypass?

`string` = `...`

###### proxyPass?

`string` = `...`

###### proxyServer?

`string` = `...`

###### proxyUser?

`string` = `...`

###### quick?

`boolean` = `...`

###### readingProgression?

`"ltr"` \| `"rtl"` = `...`

###### renderMode?

`"local"` \| `"docker"` = `...`

###### sandbox?

`boolean` = `...`

###### signal?

`AbortSignal` = `...`

###### singleDoc?

`boolean` = `...`

###### size?

`string` = `...`

###### stderr?

`Writable` = `...`

###### stdin?

`Readable` = `...`

###### stdout?

`Writable` = `...`

###### style?

`string` = `...`

###### template?

`string` = `...`

###### theme?

`string` \| `false` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### themePath?

`string` = `...`

###### timeout?

`number` = `...`

###### title?

`string` = `...`

###### userStyle?

`string` = `...`

###### viewer?

`string` = `...`

###### viewerParam?

`string` = `...`

###### vite?

`UserConfig` = `...`

###### viteConfigFile?

`string` \| `boolean` = `...`

#### Returns

`Promise`\<`void`\>

***

### createBuiltinCmykConversion()

> **createBuiltinCmykConversion**(`options?`): [`CmykConversion`](#cmykconversion)

Creates a conversion for cmyk.fallback that converts RGB colors to CMYK using
MuPDF's DeviceCMYK color space.

#### Parameters

##### options?

[`ColorConversionOptions`](#colorconversionoptions) = `{}`

#### Returns

[`CmykConversion`](#cmykconversion)

***

### createBuiltinCmykConversionReplacement()

> **createBuiltinCmykConversionReplacement**(`options?`): [`ImageConversionReplacement`](#imageconversionreplacement)

Creates a replacement that converts images to DeviceCMYK.

#### Parameters

##### options?

[`ColorConversionOptions`](#colorconversionoptions) = `{}`

#### Returns

[`ImageConversionReplacement`](#imageconversionreplacement)

***

### createBuiltinGrayConversion()

> **createBuiltinGrayConversion**(`options?`): [`CmykConversion`](#cmykconversion)

Creates a conversion for cmyk.fallback that converts RGB colors to grayscale
and maps the result to the K channel.

#### Parameters

##### options?

[`ColorConversionOptions`](#colorconversionoptions) = `{}`

#### Returns

[`CmykConversion`](#cmykconversion)

***

### createBuiltinGrayConversionReplacement()

> **createBuiltinGrayConversionReplacement**(`options?`): [`ImageConversionReplacement`](#imageconversionreplacement)

Creates a replacement that converts images to DeviceGray.

#### Parameters

##### options?

[`ColorConversionOptions`](#colorconversionoptions) = `{}`

#### Returns

[`ImageConversionReplacement`](#imageconversionreplacement)

***

### createBuiltinRgbConversionReplacement()

> **createBuiltinRgbConversionReplacement**(`options?`): [`ImageConversionReplacement`](#imageconversionreplacement)

Creates a replacement that converts images to DeviceRGB.

#### Parameters

##### options?

[`ColorConversionOptions`](#colorconversionoptions) = `{}`

#### Returns

[`ImageConversionReplacement`](#imageconversionreplacement)

***

### createIccConversion()

> **createIccConversion**(`options`): [`CmykConversion`](#cmykconversion)

Creates a conversion for cmyk.fallback that converts RGB colors through an ICC
profile. CMYK profiles return all four channels; grayscale profiles map to
the K channel.

#### Parameters

##### options

[`IccConversionOptions`](#iccconversionoptions)

#### Returns

[`CmykConversion`](#cmykconversion)

***

### createIccConversionReplacement()

> **createIccConversionReplacement**(`options`): [`ImageConversionReplacement`](#imageconversionreplacement)

Creates a replacement that converts images using a destination ICC
profile and returns an image in the corresponding Device color space.

#### Parameters

##### options

[`IccConversionOptions`](#iccconversionoptions)

#### Returns

[`ImageConversionReplacement`](#imageconversionreplacement)

***

### createTheme()

> **createTheme**(`options`): `Promise`\<`void`\>

Scaffold a new Vivliostyle theme package.

#### Parameters

##### options

###### author?

`string` = `...`

###### bleed?

`string` = `...`

###### browser?

`string` = `...`

###### browserUrl?

`string` = `...`

###### category?

`"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` = `...`

###### cmyk?

`boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} = `CmykSchema`

###### config?

`string` = `...`

###### configData?

[`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` = `...`

###### createConfigFileOnly?

`boolean` = `...`

###### cropMarks?

`boolean` = `...`

###### cropOffset?

`string` = `...`

###### css?

`string` = `...`

###### cwd?

`string` = `...`

###### description?

`string` = `...`

###### disableServerStartup?

`boolean` = `...`

###### enableStaticServe?

`boolean` = `...`

###### enableViewerStartPage?

`boolean` = `...`

###### executableBrowser?

`string` = `...`

###### host?

`string` \| `boolean` = `...`

###### ignoreHttpsErrors?

`boolean` = `...`

###### image?

`string` = `...`

###### input?

`string` = `...`

###### installDependencies?

`boolean` = `...`

###### language?

`string` = `...`

###### license?

`string` = `...`

###### logger?

`LoggerInterface` = `...`

###### logLevel?

`"silent"` \| `"info"` \| `"verbose"` \| `"debug"` = `...`

###### name?

`string` = `...`

###### openViewer?

`boolean` = `...`

###### output?

`string` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### port?

`number` = `...`

###### preflight?

`"press-ready"` \| `"press-ready-local"` = `...`

###### preflightOption?

`string` \| `string`[] = `...`

###### pressReady?

`boolean` = `...`

###### projectPath?

`string` = `...`

###### proxyBypass?

`string` = `...`

###### proxyPass?

`string` = `...`

###### proxyServer?

`string` = `...`

###### proxyUser?

`string` = `...`

###### quick?

`boolean` = `...`

###### readingProgression?

`"ltr"` \| `"rtl"` = `...`

###### renderMode?

`"local"` \| `"docker"` = `...`

###### sandbox?

`boolean` = `...`

###### signal?

`AbortSignal` = `...`

###### singleDoc?

`boolean` = `...`

###### size?

`string` = `...`

###### stderr?

`Writable` = `...`

###### stdin?

`Readable` = `...`

###### stdout?

`Writable` = `...`

###### style?

`string` = `...`

###### template?

`string` = `...`

###### theme?

`string` \| `false` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### themePath?

`string` = `...`

###### timeout?

`number` = `...`

###### title?

`string` = `...`

###### userStyle?

`string` = `...`

###### viewer?

`string` = `...`

###### viewerParam?

`string` = `...`

###### vite?

`UserConfig` = `...`

###### viteConfigFile?

`string` \| `boolean` = `...`

#### Returns

`Promise`\<`void`\>

***

### createVitePlugin()

> **createVitePlugin**(`inlineConfig?`): `Promise`\<`Plugin`\<`any`\>[]\>

#### Parameters

##### inlineConfig?

###### author?

`string` = `...`

###### bleed?

`string` = `...`

###### browser?

`string` = `...`

###### browserUrl?

`string` = `...`

###### category?

`"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` = `...`

###### cmyk?

`boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} = `CmykSchema`

###### config?

`string` = `...`

###### configData?

[`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` = `...`

###### createConfigFileOnly?

`boolean` = `...`

###### cropMarks?

`boolean` = `...`

###### cropOffset?

`string` = `...`

###### css?

`string` = `...`

###### cwd?

`string` = `...`

###### description?

`string` = `...`

###### disableServerStartup?

`boolean` = `...`

###### enableStaticServe?

`boolean` = `...`

###### enableViewerStartPage?

`boolean` = `...`

###### executableBrowser?

`string` = `...`

###### host?

`string` \| `boolean` = `...`

###### ignoreHttpsErrors?

`boolean` = `...`

###### image?

`string` = `...`

###### input?

`string` = `...`

###### installDependencies?

`boolean` = `...`

###### language?

`string` = `...`

###### license?

`string` = `...`

###### logger?

`LoggerInterface` = `...`

###### logLevel?

`"silent"` \| `"info"` \| `"verbose"` \| `"debug"` = `...`

###### name?

`string` = `...`

###### openViewer?

`boolean` = `...`

###### output?

`string` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### port?

`number` = `...`

###### preflight?

`"press-ready"` \| `"press-ready-local"` = `...`

###### preflightOption?

`string` \| `string`[] = `...`

###### pressReady?

`boolean` = `...`

###### projectPath?

`string` = `...`

###### proxyBypass?

`string` = `...`

###### proxyPass?

`string` = `...`

###### proxyServer?

`string` = `...`

###### proxyUser?

`string` = `...`

###### quick?

`boolean` = `...`

###### readingProgression?

`"ltr"` \| `"rtl"` = `...`

###### renderMode?

`"local"` \| `"docker"` = `...`

###### sandbox?

`boolean` = `...`

###### signal?

`AbortSignal` = `...`

###### singleDoc?

`boolean` = `...`

###### size?

`string` = `...`

###### stderr?

`Writable` = `...`

###### stdin?

`Readable` = `...`

###### stdout?

`Writable` = `...`

###### style?

`string` = `...`

###### template?

`string` = `...`

###### theme?

`string` \| `false` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### themePath?

`string` = `...`

###### timeout?

`number` = `...`

###### title?

`string` = `...`

###### userStyle?

`string` = `...`

###### viewer?

`string` = `...`

###### viewerParam?

`string` = `...`

###### vite?

`UserConfig` = `...`

###### viteConfigFile?

`string` \| `boolean` = `...`

#### Returns

`Promise`\<`Plugin`\<`any`\>[]\>

***

### defineConfig()

> **defineConfig**(`config`): [`VivliostyleConfigSchema`](#vivliostyleconfigschema)

Define the configuration for Vivliostyle CLI.

#### Parameters

##### config

[`VivliostyleConfigSchema`](#vivliostyleconfigschema)

#### Returns

[`VivliostyleConfigSchema`](#vivliostyleconfigschema)

***

### preview()

> **preview**(`options`): `Promise`\<`ViteDevServer`\>

Open a browser for previewing the publication.

#### Parameters

##### options

###### author?

`string` = `...`

###### bleed?

`string` = `...`

###### browser?

`string` = `...`

###### browserUrl?

`string` = `...`

###### category?

`"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` = `...`

###### cmyk?

`boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} = `CmykSchema`

###### config?

`string` = `...`

###### configData?

[`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` = `...`

###### createConfigFileOnly?

`boolean` = `...`

###### cropMarks?

`boolean` = `...`

###### cropOffset?

`string` = `...`

###### css?

`string` = `...`

###### cwd?

`string` = `...`

###### description?

`string` = `...`

###### disableServerStartup?

`boolean` = `...`

###### enableStaticServe?

`boolean` = `...`

###### enableViewerStartPage?

`boolean` = `...`

###### executableBrowser?

`string` = `...`

###### host?

`string` \| `boolean` = `...`

###### ignoreHttpsErrors?

`boolean` = `...`

###### image?

`string` = `...`

###### input?

`string` = `...`

###### installDependencies?

`boolean` = `...`

###### language?

`string` = `...`

###### license?

`string` = `...`

###### logger?

`LoggerInterface` = `...`

###### logLevel?

`"silent"` \| `"info"` \| `"verbose"` \| `"debug"` = `...`

###### name?

`string` = `...`

###### openViewer?

`boolean` = `...`

###### output?

`string` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### port?

`number` = `...`

###### preflight?

`"press-ready"` \| `"press-ready-local"` = `...`

###### preflightOption?

`string` \| `string`[] = `...`

###### pressReady?

`boolean` = `...`

###### projectPath?

`string` = `...`

###### proxyBypass?

`string` = `...`

###### proxyPass?

`string` = `...`

###### proxyServer?

`string` = `...`

###### proxyUser?

`string` = `...`

###### quick?

`boolean` = `...`

###### readingProgression?

`"ltr"` \| `"rtl"` = `...`

###### renderMode?

`"local"` \| `"docker"` = `...`

###### sandbox?

`boolean` = `...`

###### signal?

`AbortSignal` = `...`

###### singleDoc?

`boolean` = `...`

###### size?

`string` = `...`

###### stderr?

`Writable` = `...`

###### stdin?

`Readable` = `...`

###### stdout?

`Writable` = `...`

###### style?

`string` = `...`

###### template?

`string` = `...`

###### theme?

`string` \| `false` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### themePath?

`string` = `...`

###### timeout?

`number` = `...`

###### title?

`string` = `...`

###### userStyle?

`string` = `...`

###### viewer?

`string` = `...`

###### viewerParam?

`string` = `...`

###### vite?

`UserConfig` = `...`

###### viteConfigFile?

`string` \| `boolean` = `...`

#### Returns

`Promise`\<`ViteDevServer`\>

***

### validateTheme()

> **validateTheme**(`options`): `Promise`\<[`ThemeValidationResult`](#themevalidationresult)[]\>

Validate a Vivliostyle theme package.

#### Parameters

##### options

###### author?

`string` = `...`

###### bleed?

`string` = `...`

###### browser?

`string` = `...`

###### browserUrl?

`string` = `...`

###### category?

`"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` = `...`

###### cmyk?

`boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} = `CmykSchema`

###### config?

`string` = `...`

###### configData?

[`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` = `...`

###### createConfigFileOnly?

`boolean` = `...`

###### cropMarks?

`boolean` = `...`

###### cropOffset?

`string` = `...`

###### css?

`string` = `...`

###### cwd?

`string` = `...`

###### description?

`string` = `...`

###### disableServerStartup?

`boolean` = `...`

###### enableStaticServe?

`boolean` = `...`

###### enableViewerStartPage?

`boolean` = `...`

###### executableBrowser?

`string` = `...`

###### host?

`string` \| `boolean` = `...`

###### ignoreHttpsErrors?

`boolean` = `...`

###### image?

`string` = `...`

###### input?

`string` = `...`

###### installDependencies?

`boolean` = `...`

###### language?

`string` = `...`

###### license?

`string` = `...`

###### logger?

`LoggerInterface` = `...`

###### logLevel?

`"silent"` \| `"info"` \| `"verbose"` \| `"debug"` = `...`

###### name?

`string` = `...`

###### openViewer?

`boolean` = `...`

###### output?

`string` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### port?

`number` = `...`

###### preflight?

`"press-ready"` \| `"press-ready-local"` = `...`

###### preflightOption?

`string` \| `string`[] = `...`

###### pressReady?

`boolean` = `...`

###### projectPath?

`string` = `...`

###### proxyBypass?

`string` = `...`

###### proxyPass?

`string` = `...`

###### proxyServer?

`string` = `...`

###### proxyUser?

`string` = `...`

###### quick?

`boolean` = `...`

###### readingProgression?

`"ltr"` \| `"rtl"` = `...`

###### renderMode?

`"local"` \| `"docker"` = `...`

###### sandbox?

`boolean` = `...`

###### signal?

`AbortSignal` = `...`

###### singleDoc?

`boolean` = `...`

###### size?

`string` = `...`

###### stderr?

`Writable` = `...`

###### stdin?

`Readable` = `...`

###### stdout?

`Writable` = `...`

###### style?

`string` = `...`

###### template?

`string` = `...`

###### theme?

`string` \| `false` \| `object` & `object` \| (`string` \| `object` & `object`)[] = `...`

###### themePath?

`string` = `...`

###### timeout?

`number` = `...`

###### title?

`string` = `...`

###### userStyle?

`string` = `...`

###### viewer?

`string` = `...`

###### viewerParam?

`string` = `...`

###### vite?

`UserConfig` = `...`

###### viteConfigFile?

`string` \| `boolean` = `...`

#### Returns

`Promise`\<[`ThemeValidationResult`](#themevalidationresult)[]\>

Validation results. The package is valid if no result has the type `error`.

***

### VFM()

> **VFM**(`options?`, `metadata?`): `Processor`

Create Unified processor for Markdown AST and Hypertext AST.

#### Parameters

##### options?

[`StringifyMarkdownOptions`](#stringifymarkdownoptions)

Options.

##### metadata?

[`Metadata`](#metadata)

#### Returns

`Processor`

Unified processor.

## Interfaces

### CMYKValue

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="property-c"></a> `c` | `number` |
| <a id="property-k"></a> `k` | `number` |
| <a id="property-m"></a> `m` | `number` |
| <a id="property-y"></a> `y` | `number` |

***

### ColorConversionOptions

Options shared by color conversions and image conversion replacements.

#### Extended by

- [`IccConversionOptions`](#iccconversionoptions)

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="property-inputprofile"></a> `inputProfile?` | `string` | Path to an ICC profile used to interpret an unprofiled DeviceGray, DeviceRGB, or DeviceCMYK input. It must use the same color space as the input. For cmyk.fallback, the input is always RGB. Relative paths use the same entry context as `replaceImage` source and replacement paths. |

***

### IccConversionOptions

Options for conversion using a caller-provided destination ICC profile.

#### Extends

- [`ColorConversionOptions`](#colorconversionoptions)

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="property-inputprofile-1"></a> `inputProfile?` | `string` | Path to an ICC profile used to interpret an unprofiled DeviceGray, DeviceRGB, or DeviceCMYK input. It must use the same color space as the input. For cmyk.fallback, the input is always RGB. Relative paths use the same entry context as `replaceImage` source and replacement paths. |
| <a id="property-outputprofile"></a> `outputProfile` | `string` | Path to the destination ICC profile. Relative paths use the same entry context as `replaceImage` source and replacement paths. The converted image uses the corresponding Device color space; the profile itself is not embedded in the image. For cmyk.fallback, the profile must use CMYK or Gray; Gray is mapped to the K channel. |

***

### ReplaceFunctionContext

Values available while a replacement function is running.

#### Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="property-image"></a> `image` | `Image` | The current PDF image as an owned reference scoped to this invocation. Its ownership is moved into the replacement function and Vivliostyle CLI destroys it when the function settles unless it is returned as the replacement. It must not be destroyed manually or retained after the function settles. Native objects returned by its methods are owned by the replacement function and must be destroyed before it settles unless that object is an image returned as the replacement. |
| <a id="property-mupdf"></a> `mupdf` | `__module` | The MuPDF module that owns the current image. |

***

### ShadingReplacementPair

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="property-replacement"></a> `replacement` | [`PaintedShading`](#paintedshading) |
| <a id="property-source"></a> `source` | [`PaintedShading`](#paintedshading) |

***

### StringifyMarkdownOptions

Option for convert Markdown to a stringify (HTML).

Declared as `interface` so that downstream consumers (e.g.
vivliostyle-cli) see a stable nominal name instead of
`v.InferInput<typeof StringifyMarkdownOptionsSchema>`. The latter form
causes TypeScript to expand the schema's structural shape during
declaration emit and pulls non-portable `.pnpm/...` paths through pnpm
isolated installs (TS2742). The compile-time check below pins this
interface to the schema, so a drift in either direction is rejected.

#### Extends

- `InferInput`\<*typeof* `_stringifyMarkdownOptionsSchema`\>

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="property-assignidtofigcaption"></a> `assignIdToFigcaption?` | `boolean` |
| <a id="property-captionlessimagepolicy"></a> `captionlessImagePolicy?` | `"paragraph"` \| `"figure"` \| `"figure-with-figcaption"` |
| <a id="property-disableformathtml"></a> `disableFormatHtml?` | `boolean` |
| <a id="property-editplugins"></a> `editPlugins?` | `EditPlugins` |
| <a id="property-footnote"></a> `footnote?` | `"pandoc"` \| `"dpub"` \| `"gcpm"` \| \{ `mode`: `"pandoc"`; \} \| \{ `body?`: `Properties` \| `DpubBodyFactory`; `call?`: `Properties` \| `DpubCallFactory`; `mode`: `"dpub"`; \} \| \{ `body?`: `Properties` \| `GcpmBodyFactory`; `duplicatedCall?`: `Properties` \| `GcpmDuplicatedCallFactory`; `mode`: `"gcpm"`; \} |
| <a id="property-hardlinebreaks"></a> `hardLineBreaks?` | `boolean` |
| <a id="property-imgfigcaptionorder"></a> `imgFigcaptionOrder?` | `"img-figcaption"` \| `"figcaption-img"` |
| <a id="property-language"></a> `language?` | `string` |
| <a id="property-math"></a> `math?` | `boolean` |
| <a id="property-mathrenderer"></a> `mathRenderer?` | `"mathjax"` \| `"mathml"` |
| <a id="property-parsefigcaptionasinline"></a> `parseFigcaptionAsInline?` | `boolean` |
| <a id="property-partial"></a> `partial?` | `boolean` |
| <a id="property-replace"></a> `replace?` | `ReplaceRule`[] |
| <a id="property-rewriterelativehrefextensions"></a> `rewriteRelativeHrefExtensions?` | `boolean` \| readonly `string`[] |
| <a id="property-style"></a> `style?` | `string` \| `string`[] |
| <a id="property-table"></a> `table?` | `object` |
| `table.cell?` | `"align-attribute"` \| `"align-class"` \| `"align-style"` \| `TableCellHook` |
| <a id="property-title"></a> `title?` | `string` |

***

### TemplateVariable

#### Extends

- `Omit`\<`ParsedVivliostyleInlineConfig`, `"theme"`\>

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="property-author"></a> `author` | `string` |
| <a id="property-bleed"></a> `bleed?` | `string` |
| <a id="property-browser"></a> `browser?` | `object` |
| `browser.tag?` | `string` |
| `browser.type` | `"chrome"` \| `"chromium"` \| `"firefox"` |
| <a id="property-browserurl"></a> `browserUrl?` | `string` |
| <a id="property-category"></a> `category?` | `"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` |
| <a id="property-cliversion"></a> `cliVersion` | `string` |
| <a id="property-cmyk"></a> `cmyk?` | `boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} |
| <a id="property-config"></a> `config?` | `string` |
| <a id="property-configdata"></a> `configData?` | [`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` |
| <a id="property-coreversion"></a> `coreVersion` | `string` |
| <a id="property-createconfigfileonly"></a> `createConfigFileOnly?` | `boolean` |
| <a id="property-cropmarks"></a> `cropMarks?` | `boolean` |
| <a id="property-cropoffset"></a> `cropOffset?` | `string` |
| <a id="property-css"></a> `css?` | `string` |
| <a id="property-cwd"></a> `cwd?` | `string` |
| <a id="property-description"></a> `description?` | `string` |
| <a id="property-disableserverstartup"></a> `disableServerStartup?` | `boolean` |
| <a id="property-enablestaticserve"></a> `enableStaticServe?` | `boolean` |
| <a id="property-enableviewerstartpage"></a> `enableViewerStartPage?` | `boolean` |
| <a id="property-executablebrowser"></a> `executableBrowser?` | `string` |
| <a id="property-host"></a> `host?` | `string` \| `boolean` |
| <a id="property-ignorehttpserrors"></a> `ignoreHttpsErrors?` | `boolean` |
| <a id="property-image-1"></a> `image?` | `string` |
| <a id="property-input"></a> `input?` | `object` |
| `input.entry` | `string` |
| `input.format` | `InputFormat` |
| <a id="property-installdependencies"></a> `installDependencies?` | `boolean` |
| <a id="property-language-1"></a> `language` | `string` |
| <a id="property-license"></a> `license?` | `string` |
| <a id="property-logger"></a> `logger?` | `LoggerInterface` |
| <a id="property-loglevel"></a> `logLevel?` | `"silent"` \| `"info"` \| `"verbose"` \| `"debug"` |
| <a id="property-name"></a> `name?` | `string` |
| <a id="property-openviewer"></a> `openViewer?` | `boolean` |
| <a id="property-output"></a> `output?` | `object` & `object` & `object`[] |
| <a id="property-port"></a> `port?` | `number` |
| <a id="property-preflight"></a> `preflight?` | `"press-ready"` \| `"press-ready-local"` |
| <a id="property-preflightoption"></a> `preflightOption?` | `string`[] |
| <a id="property-pressready"></a> `pressReady?` | `boolean` |
| <a id="property-projectpath"></a> `projectPath` | `string` |
| <a id="property-proxybypass"></a> `proxyBypass?` | `string` |
| <a id="property-proxypass"></a> `proxyPass?` | `string` |
| <a id="property-proxyserver"></a> `proxyServer?` | `string` |
| <a id="property-proxyuser"></a> `proxyUser?` | `string` |
| <a id="property-quick"></a> `quick?` | `boolean` |
| <a id="property-readingprogression"></a> `readingProgression?` | `"ltr"` \| `"rtl"` |
| <a id="property-rendermode"></a> `renderMode?` | `"local"` \| `"docker"` |
| <a id="property-sandbox"></a> `sandbox?` | `boolean` |
| <a id="property-signal"></a> `signal?` | `AbortSignal` |
| <a id="property-singledoc"></a> `singleDoc?` | `boolean` |
| <a id="property-size"></a> `size?` | `string` |
| <a id="property-stderr"></a> `stderr?` | `Writable` |
| <a id="property-stdin"></a> `stdin?` | `Readable` |
| <a id="property-stdout"></a> `stdout?` | `Writable` |
| <a id="property-style-1"></a> `style?` | `string` |
| <a id="property-template"></a> `template?` | `string` |
| <a id="property-theme"></a> `theme?` | `string` \| `object` & `object` \| (`string` \| `object` & `object`)[] |
| <a id="property-themepackage"></a> `themePackage?` | `VivliostylePackageJson` |
| <a id="property-themepath"></a> `themePath?` | `string` |
| <a id="property-timeout"></a> `timeout?` | `number` |
| <a id="property-title-1"></a> `title` | `string` |
| <a id="property-userstyle"></a> `userStyle?` | `string` |
| <a id="property-viewer"></a> `viewer?` | `string` |
| <a id="property-viewerparam"></a> `viewerParam?` | `string` |
| <a id="property-vite"></a> `vite?` | `UserConfig` |
| <a id="property-viteconfigfile"></a> `viteConfigFile?` | `string` \| `boolean` |

***

### ThemeTemplateVariable

#### Extends

- `ParsedVivliostyleInlineConfig`

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="property-author-1"></a> `author` | `string` |
| <a id="property-bleed-1"></a> `bleed?` | `string` |
| <a id="property-browser-1"></a> `browser?` | `object` |
| `browser.tag?` | `string` |
| `browser.type` | `"chrome"` \| `"chromium"` \| `"firefox"` |
| <a id="property-browserurl-1"></a> `browserUrl?` | `string` |
| <a id="property-category-1"></a> `category` | `"novel"` \| `"magazine"` \| `"journal"` \| `"report"` \| `"misc"` |
| <a id="property-cliversion-1"></a> `cliVersion` | `string` |
| <a id="property-cmyk-1"></a> `cmyk?` | `boolean` \| \{ `experimentalIfIncompatibleShadingsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `fallback?`: [`CmykConversion`](#cmykconversion) \| [`CmykConvertFunction`](#cmykconvertfunction); `ifIncompatibleImagesFound?`: `"warn"` \| `"error"` \| `"ignore"`; `ifUnmappedColorsFound?`: `"warn"` \| `"error"` \| `"ignore"`; `mapOutput?`: `string`; `overrideMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `reserveMap?`: \[`string` \| \{ `b`: `number`; `g`: `number`; `r`: `number`; \}, \{ `c`: `number`; `k`: `number`; `m`: `number`; `y`: `number`; \}\][]; `warnUnmapped?`: `boolean`; \} |
| <a id="property-config-1"></a> `config?` | `string` |
| <a id="property-configdata-1"></a> `configData?` | [`VivliostyleConfigSchema`](#vivliostyleconfigschema) \| `null` |
| <a id="property-coreversion-1"></a> `coreVersion` | `string` |
| <a id="property-createconfigfileonly-1"></a> `createConfigFileOnly?` | `boolean` |
| <a id="property-cropmarks-1"></a> `cropMarks?` | `boolean` |
| <a id="property-cropoffset-1"></a> `cropOffset?` | `string` |
| <a id="property-css-1"></a> `css?` | `string` |
| <a id="property-cwd-1"></a> `cwd?` | `string` |
| <a id="property-description-1"></a> `description` | `string` |
| <a id="property-disableserverstartup-1"></a> `disableServerStartup?` | `boolean` |
| <a id="property-enablestaticserve-1"></a> `enableStaticServe?` | `boolean` |
| <a id="property-enableviewerstartpage-1"></a> `enableViewerStartPage?` | `boolean` |
| <a id="property-executablebrowser-1"></a> `executableBrowser?` | `string` |
| <a id="property-host-1"></a> `host?` | `string` \| `boolean` |
| <a id="property-ignorehttpserrors-1"></a> `ignoreHttpsErrors?` | `boolean` |
| <a id="property-image-2"></a> `image?` | `string` |
| <a id="property-input-1"></a> `input?` | `object` |
| `input.entry` | `string` |
| `input.format` | `InputFormat` |
| <a id="property-installdependencies-1"></a> `installDependencies` | `boolean` |
| <a id="property-language-2"></a> `language?` | `string` |
| <a id="property-license-1"></a> `license` | `string` |
| <a id="property-logger-1"></a> `logger?` | `LoggerInterface` |
| <a id="property-loglevel-1"></a> `logLevel?` | `"silent"` \| `"info"` \| `"verbose"` \| `"debug"` |
| <a id="property-name-1"></a> `name` | `string` |
| <a id="property-openviewer-1"></a> `openViewer?` | `boolean` |
| <a id="property-output-1"></a> `output?` | `object` & `object` & `object`[] |
| <a id="property-port-1"></a> `port?` | `number` |
| <a id="property-preflight-1"></a> `preflight?` | `"press-ready"` \| `"press-ready-local"` |
| <a id="property-preflightoption-1"></a> `preflightOption?` | `string`[] |
| <a id="property-pressready-1"></a> `pressReady?` | `boolean` |
| <a id="property-projectpath-1"></a> `projectPath` | `string` |
| <a id="property-proxybypass-1"></a> `proxyBypass?` | `string` |
| <a id="property-proxypass-1"></a> `proxyPass?` | `string` |
| <a id="property-proxyserver-1"></a> `proxyServer?` | `string` |
| <a id="property-proxyuser-1"></a> `proxyUser?` | `string` |
| <a id="property-quick-1"></a> `quick?` | `boolean` |
| <a id="property-readingprogression-1"></a> `readingProgression?` | `"ltr"` \| `"rtl"` |
| <a id="property-rendermode-1"></a> `renderMode?` | `"local"` \| `"docker"` |
| <a id="property-sandbox-1"></a> `sandbox?` | `boolean` |
| <a id="property-signal-1"></a> `signal?` | `AbortSignal` |
| <a id="property-singledoc-1"></a> `singleDoc?` | `boolean` |
| <a id="property-size-1"></a> `size?` | `string` |
| <a id="property-stderr-1"></a> `stderr?` | `Writable` |
| <a id="property-stdin-1"></a> `stdin?` | `Readable` |
| <a id="property-stdout-1"></a> `stdout?` | `Writable` |
| <a id="property-style-2"></a> `style?` | `string` |
| <a id="property-template-1"></a> `template` | `string` |
| <a id="property-theme-1"></a> `theme?` | `false` \| `object` & `object`[] |
| <a id="property-themename"></a> `themeName` | `string` |
| <a id="property-themepath-1"></a> `themePath?` | `string` |
| <a id="property-timeout-1"></a> `timeout?` | `number` |
| <a id="property-title-2"></a> `title?` | `string` |
| <a id="property-userstyle-1"></a> `userStyle?` | `string` |
| <a id="property-viewer-1"></a> `viewer?` | `string` |
| <a id="property-viewerparam-1"></a> `viewerParam?` | `string` |
| <a id="property-vite-1"></a> `vite?` | `UserConfig` |
| <a id="property-viteconfigfile-1"></a> `viteConfigFile?` | `string` \| `boolean` |

***

### ThemeValidationResult

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="property-message"></a> `message` | `string` |
| <a id="property-type"></a> `type` | `"error"` \| `"warning"` |

## Type Aliases

### CmykConversion

> **CmykConversion** = `Readonly`\<`v.InferInput`\<*typeof* `CmykConversionSchema`\>\>

***

### CmykConvertFunction

> **CmykConvertFunction** = (`rgb`) => [`CMYKValue`](#cmykvalue) \| `null` \| `Promise`\<[`CMYKValue`](#cmykvalue) \| `null`\>

Converts an unmapped RGB color on a 0-10000 scale to CMYK, or returns `null`
to leave it unmapped.

#### Parameters

##### rgb

###### b

`number`

###### g

`number`

###### r

`number`

#### Returns

[`CMYKValue`](#cmykvalue) \| `null` \| `Promise`\<[`CMYKValue`](#cmykvalue) \| `null`\>

***

### FunctionBasedShadingFunction

> **FunctionBasedShadingFunction** = `object`

The PostScript calculator function of a function-based shading. Its
`Domain` tells where the shading is displayed, so it is not described: it
takes no part in the comparison and is kept when the shading is replaced.

#### Properties

##### functionType

> **functionType**: `"4"`

##### range

> **range**: `string`[]

##### stream

> **stream**: `string`

***

### ImageConversionReplacement

> **ImageConversionReplacement** = `Readonly`\<`v.InferInput`\<*typeof* `ImageConversionReplacementSchema`\>\>

***

### Metadata

> **Metadata** = `object`

Metadata from Frontmatter.

#### Properties

##### base?

> `optional` **base?**: `Attribute`[]

Attributes of `<base>`.

##### body?

> `optional` **body?**: `Attribute`[]

Attributes of `<body>`.

##### class?

> `optional` **class?**: `string`

Value of `<html class="...">`.

##### custom?

> `optional` **custom?**: `object`

A set of key-value pairs that are specified in `readMetadata` not to be processed as `<meta>`.
The data types converted from Frontmatter's YAML are retained.
Use this if want to add custom metadata with a third party tool.

###### Index Signature

\[`key`: `string`\]: `any`

##### dir?

> `optional` **dir?**: `string`

Value of `<html dir="...">`. e.g. `ltr`, `rtl`, `auto`.

##### head?

> `optional` **head?**: `string`

`<head>...</head>`, reserved for future use.

##### html?

> `optional` **html?**: `Attribute`[]

Attributes of `<html>`.
The `id`,` lang`, `dir`, and` class` specified in the root take precedence over the value of this property.

##### id?

> `optional` **id?**: `string`

Value of `<html id="...">`.

##### lang?

> `optional` **lang?**: `string`

Value of `<html lang="...">`.

##### link?

> `optional` **link?**: `Attribute`[][]

Attribute collection of `<link>`.

##### meta?

> `optional` **meta?**: `Attribute`[][]

Attribute collection of `<meta>`.

##### script?

> `optional` **script?**: `Attribute`[][]

Attribute collection of `<script>`.

##### style?

> `optional` **style?**: `string`

`<style>...</style>`, reserved for future use.

##### title?

> `optional` **title?**: `string`

Value of `<title>...</title>`.

##### vfm?

> `optional` **vfm?**: `VFMSettings`

VFM settings.

***

### PaintedShading

> **PaintedShading** = `object`

A shading as it is painted: on its own, or, for a gradient with opacity,
through a soft mask. Chromium/Skia writes the latter as a tiling pattern
that sets the soft mask and paints the shading. The matrices, bounding
boxes, steps, resource names and content streams of the patterns and of the
transparency group tell where the gradient is displayed, so they are not
described: they take no part in the comparison and are kept when the
gradient is replaced.

#### Properties

##### shading

> **shading**: [`Shading`](#shading-1)

The shading that gives the colors.

##### softMask?

> `optional` **softMask?**: `ShadingSoftMask`

Chromium: only for a gradient with opacity

***

### ReplaceFunction

> **ReplaceFunction** = (`context`) => `mupdfType.Image` \| `null` \| `Promise`\<`mupdfType.Image` \| `null`\>

Returns an owned replacement image, transferring its ownership to
Vivliostyle CLI, or `null` to decline the current match and continue to the
next replacement candidate. The returned image must be created with the
supplied `mupdf` module and must not be used or destroyed after it is
returned. The current `image` may be returned directly to use it as the
replacement.

#### Parameters

##### context

[`ReplaceFunctionContext`](#replacefunctioncontext)

#### Returns

`mupdfType.Image` \| `null` \| `Promise`\<`mupdfType.Image` \| `null`\>

***

### Shading

> **Shading** = `ShadingType1` \| `ShadingType2` \| `ShadingType3`

***

### ShadingFunction

> **ShadingFunction** = `ShadingFunctionType2` \| `ShadingFunctionType3` \| `ShadingFunctionType4`

***

### StructuredDocument

> **StructuredDocument** = `object`

#### See

https://github.com/vivliostyle/vivliostyle-cli/blob/main/docs/config.md

#### Properties

##### children

> **children**: [`StructuredDocument`](#structureddocument)[]

##### href

> **href**: `string`

##### sections?

> `optional` **sections?**: [`StructuredDocumentSection`](#structureddocumentsection)[]

##### title

> **title**: `string`

***

### StructuredDocumentSection

> **StructuredDocumentSection** = `object`

#### See

https://github.com/vivliostyle/vivliostyle-cli/blob/main/docs/config.md

#### Properties

##### children

> **children**: [`StructuredDocumentSection`](#structureddocumentsection)[]

##### headingHtml

> **headingHtml**: `string`

##### headingText

> **headingText**: `string`

##### href?

> `optional` **href?**: `string`

##### id?

> `optional` **id?**: `string`

##### level

> **level**: `number`

***

### TocCompose

> **TocCompose** = (`{ h }`) => (`{
  heading,
  content,
}`) => `ElementContent`[]

#### Parameters

##### \{ h \}

###### h

`h`

#### Returns

(`{
  heading,
  content,
}`) => `ElementContent`[]

***

### VivliostyleConfigSchema

> **VivliostyleConfigSchema** = `BuildTask`[] \| `BuildTask`

#### See

https://github.com/vivliostyle/vivliostyle-cli/blob/main/docs/config.md

***

### VivliostylePackageMetadata

> **VivliostylePackageMetadata** = `SchemaWithPipe`\<readonly \[`Omit`\<`ObjectSchema`\<\{ `template`: `SchemaWithPipe`\<readonly \[`RecordSchema`\<`SchemaWithPipe`\<readonly \[..., ..., ...\]\>, `ObjectSchema`\<\{ `description`: ...; `name`: ...; `prompt`: ...; `source`: ...; \}, `undefined`\>, `undefined`\>, `TitleAction`\<\{\[`key`: `string`\]: `object`; \}, `"VivliostyleTemplateMetadata"`\>\]\>; `theme`: `SchemaWithPipe`\<readonly \[`ObjectSchema`\<\{ `author`: `SchemaWithPipe`\<...\>; `category`: `SchemaWithPipe`\<...\>; `i18n`: `SchemaWithPipe`\<...\>; `name`: `SchemaWithPipe`\<...\>; `style`: `SchemaWithPipe`\<...\>; `topics`: `SchemaWithPipe`\<...\>; \}, `undefined`\>, `TitleAction`\<\{ `author?`: ... \| ...; `category?`: ... \| ...; `i18n?`: ... \| ...; `name?`: ... \| ...; `style?`: ... \| ...; `topics?`: ... \| ...; \}, `"VivliostyleThemeMetadata"`\>\]\>; \}, `undefined`\>, `"entries"` \| `"~types"` \| `"~run"` \| `"~standard"`\> & `object`, `TitleAction`\<\{ `template?`: \{\[`key`: `string`\]: `object`; \}; `theme?`: \{ `author?`: `string`; `category?`: `string`; `i18n?`: \{\[`key`: `string`\]: `object`; \}; `name?`: `string`; `style?`: `string`; `topics?`: `string`[]; \}; \}, `"VivliostylePackageMetadata"`\>\]\>

***

### VivliostylePackageMetadata

> **VivliostylePackageMetadata** = `v.InferInput`\<*typeof* [`VivliostylePackageMetadata`](#vivliostylepackagemetadata)\>

***

### VivliostyleTemplateManifest

> **VivliostyleTemplateManifest** = `SchemaWithPipe`\<readonly \[`ObjectSchema`\<\{ `engines`: `SchemaWithPipe`\<readonly \[`OptionalSchema`\<`RecordSchema`\<`SchemaWithPipe`\<readonly \[`StringSchema`\<...\>, `TrimAction`, `MinLengthAction`\<..., ..., ...\>\]\>, `SchemaWithPipe`\<readonly \[`SchemaWithPipe`\<...\>, `CheckAction`\<..., ...\>\]\>, `undefined`\>, `undefined`\>, `DescriptionAction`\<\{\[`key`: `string`\]: `string`; \} \| `undefined`, `string`\>\]\>; \}, `undefined`\>, `TitleAction`\<\{ `engines?`: \{\[`key`: `string`\]: `string`; \}; \}, `"VivliostyleTemplateManifest"`\>\]\>

***

### VivliostyleTemplateManifest

> **VivliostyleTemplateManifest** = `v.InferOutput`\<*typeof* [`VivliostyleTemplateManifest`](#vivliostyletemplatemanifest)\>

## Variables

### readMetadata

> `const` **readMetadata**: (`md`, `customKeys?`) => [`Metadata`](#metadata)

Read metadata from Markdown frontmatter.

Keys that are not defined as VFM are treated as `meta`. If you specify a key name in `customKeys`, the key and its data type will be preserved and stored in `custom` instead of `meta`.

#### Parameters

##### md

`string`

Markdown.

##### customKeys?

`string`[]

A collection of key names to be ignored by meta processing.

#### Returns

[`Metadata`](#metadata)

Metadata.

<!-- END JavaScript API -->
