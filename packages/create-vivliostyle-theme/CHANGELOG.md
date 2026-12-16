# create-vivliostyle-theme

## 11.6.2

## 11.6.1

## 11.6.0

## 11.5.0

## 11.4.0

## 11.3.3

## 11.3.2

## 11.3.1

## 11.3.0

### Minor Changes

- Move `create-vivliostyle-theme` into this repository as a thin wrapper around the `vivliostyle theme create` command. `npm create vivliostyle-theme@latest` now scaffolds a theme package with the same prompts, template, and options as Vivliostyle CLI, and the package version follows `@vivliostyle/cli` from now on. ([#910](https://github.com/vivliostyle/vivliostyle-cli/pull/910))

## 1.0.2

### Patch Changes

- [#152](https://github.com/vivliostyle/themes/pull/152) [`60fe785`](https://github.com/vivliostyle/themes/commit/60fe785352f4e6424382d40f542ab271cbf58097) Thanks [@spring-raining](https://github.com/spring-raining)! - Modernize the internal code. The packages are now ESM, and `vivliostyle.config.js` is written with `defineConfig` from `@vivliostyle/cli`. The published styles and CLI behavior are unchanged.

## 1.0.1

### Patch Changes

- [#122](https://github.com/vivliostyle/themes/pull/122) [`f5563ff`](https://github.com/vivliostyle/themes/commit/f5563ff9930cc5184070e9fd2ccdb16c6dd19ae5) Thanks [@spring-raining](https://github.com/spring-raining)! - Add a `main` property for package.json.
  This is useful for use with third-party libraries that are expected to have a `main` field in package.json.

## [1.0.0](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@1.0.0-beta.1...create-vivliostyle-theme@1.0.0) (2023-08-10)

**Note:** Version bump only for package create-vivliostyle-theme

## [1.0.0-beta.1](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.4.1...create-vivliostyle-theme@1.0.0-beta.1) (2023-04-21)

### Feature

- Rewrite the template with theme-base@1.0.0-beta.1

## [0.4.1](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.4.0...create-vivliostyle-theme@0.4.1) (2022-04-20)

**Note:** Version bump only for package create-vivliostyle-theme

## [0.4.0](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.3.1...create-vivliostyle-theme@0.4.0) (2021-11-07)

### Features

- **create-vivliostle-theme:** include .gitignore in the default template ([2157e8c](https://github.com/vivliostyle/themes/commit/2157e8caf7b3679b9e55a4a6372314f10cb00a5f))
- **create-vivliostyle-theme:** build pdf and webpub by default ([03afcd9](https://github.com/vivliostyle/themes/commit/03afcd9035b0729a5b35685770e1626cbbc7724c))
- **create-vivliostyle-theme:** update default theme example based on VFM document ([efb6aae](https://github.com/vivliostyle/themes/commit/efb6aae6019eee618cfcfc15d709a86c18219959))
- use the latest version of cli when creating a new theme ([e4e40a0](https://github.com/vivliostyle/themes/commit/e4e40a0abb6064fe60689341d560a883cc519332))

## [0.3.1](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.3.0...create-vivliostyle-theme@0.3.1) (2021-06-19)

**Note:** Version bump only for package create-vivliostyle-theme

## [0.3.0](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.2.0...create-vivliostyle-theme@0.3.0) (2021-04-08)

### Features

- create-vivliostyle-theme: use scss by default ([37adfc3](https://github.com/vivliostyle/themes/commit/37adfc3a0ce5b7e6c392e710ca465cfab003c697))
- create-vivliostyle-theme: include vivliostyle.config.js to theme packages ([e560db6](https://github.com/vivliostyle/themes/commit/e560db6a045c8e0503f358cb46e56ffd2f8a65d8))
- create-vivliostyle-theme: set theme_print.css as a default style ([7eb3a49](https://github.com/vivliostyle/themes/commit/7eb3a49f21660c4dcc07e4e535d131e02399742c))

## [0.2.0](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.1.2...create-vivliostyle-theme@0.2.0) (2020-08-28)

### Features

- include scss and example files to packages ([d9694af](https://github.com/vivliostyle/themes/commit/d9694afea56d95569f707c19106b42ba56c28964))

## [0.1.2](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.1.1...create-vivliostyle-theme@0.1.2) (2020-07-02)

**Note:** Version bump only for package create-vivliostyle-theme

## [0.1.1](https://github.com/vivliostyle/themes/compare/create-vivliostyle-theme@0.1.0...create-vivliostyle-theme@0.1.1) (2020-07-01)

### Bug Fixes

- omit prefix ([a5fe184](https://github.com/vivliostyle/themes/commit/a5fe1849567eaf1b16f701679d6f15606ab552da))

## 0.1.0 (2020-07-01)

### Bug Fixes

- rename title to name ([6c8cc70](https://github.com/vivliostyle/themes/commit/6c8cc709e888e7f63119f0c4f44675ce774c9b5c))

### Features

- **create-vivliostyle-theme:** add example ([59d80ec](https://github.com/vivliostyle/themes/commit/59d80ec452c20cb75a8cdf1bfae6b6eb63719f0c))
- create-vivliostyle-theme ([612ff8c](https://github.com/vivliostyle/themes/commit/612ff8c5e59d94a04f4b9acd2bf37c68734df265))
- table of packages ([4f04a8e](https://github.com/vivliostyle/themes/commit/4f04a8e165d7b29fdedb52b330699ef32e6541cc))
- vivliostyle-theme-scripts ([4bd3dfd](https://github.com/vivliostyle/themes/commit/4bd3dfd66ec47029e8bdf1b73ac3b2eae147a851))
