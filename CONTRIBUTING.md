# Contribution Guide

## Development Guide

Please ensure pnpm:>=10 is installed on your machine.

```bash
git clone https://github.com/vivliostyle/vivliostyle-cli.git && cd vivliostyle-cli
pnpm install
```

After setup, run `pnpm dev` to watch files.

### Checking EPUB output with EPUBCheck

`pnpm test:epubcheck` builds every project in `tests/fixtures/epubcheck` and validates the output with [EPUBCheck](https://github.com/w3c/epubcheck). It is not part of `pnpm test` because it requires Java. CI runs it on every pull request.

```bash
pnpm build:cli
pnpm test:epubcheck
```

The first run downloads EPUBCheck to `node_modules/.cache/epubcheck`. To use another copy, set `EPUBCHECK_JAR` to the path of `epubcheck.jar`.

Issues that EPUBCheck is expected to report are listed in `tests/epubcheck/epubcheck.test.ts`.

### Testing the Docker image

`pnpm test:docker` runs the tests in `tests/docker` against a built Docker image. It is not part of `pnpm test` because it requires Docker and takes a long time. CI runs it on every pull request.

Set `VIVLIOSTYLE_CLI_IMAGE` to the name of the image to test. The image must already exist locally.

```bash
VIVLIOSTYLE_CLI_IMAGE=vivliostyle/cli:latest pnpm test:docker
```

To keep the built PDFs and preview screenshots, set `VIVLIOSTYLE_CLI_ARTIFACT_DIR` to the directory to save them in.
