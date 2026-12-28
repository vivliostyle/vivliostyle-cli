# Using the Container Image

The container image `ghcr.io/vivliostyle/cli` includes Vivliostyle CLI, Node.js, Chrome, and the Noto fonts. A smaller [slim image](#slim-image) without the fonts is also available. Building with it fixes the output environment, so that the result does not depend on the OS or the fonts of the host. You do not need to install Node.js or Vivliostyle CLI on the host.

This page uses Docker. [Install Docker](https://docs.docker.com/get-started/get-docker/) in advance.

If you used `renderMode: docker` in v11 or earlier, see also [Migrating from `renderMode: docker`](#migrating-from-rendermode-docker).

## Building a Publication

Run the following command in the directory that contains `vivliostyle.config.js`.

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build
```

- `--rm` removes the container after the build.
- `-v "$(pwd):/data"` mounts the current directory on `/data`, the working directory of the container. The output files are written to the current directory.
- The arguments after the image name are passed to the `vivliostyle` command. All options of the `build` command are available.

> [!IMPORTANT]
> The generated `vivliostyle.config.js` imports `@vivliostyle/cli`, which is loaded from `node_modules` if the project has it. Packages installed on macOS or Windows do not work in the container, and the build fails with an error such as `Cannot find native binding`. In this case, install the dependencies in the container as described in [Using the Dependencies of the Project](#using-the-dependencies-of-the-project).

You can also build without a configuration file.

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build manuscript.md -s A4 -o output.pdf
```

`$(pwd)` works in shells such as bash and zsh. On Windows, replace the `$(pwd)` part of the `-v` option: specify `-v "${PWD}:/data"` in PowerShell, or `-v "%cd%:/data"` in Command Prompt.

## Choosing an Image

### Tags

The tag of the image corresponds to the version of Vivliostyle CLI. The version of the bundled browser also depends on it. To always get the same result, specify the version explicitly, such as `12.0.0`.

| Tag | Version |
| --- | --- |
| `12.0.0` | Exactly 12.0.0 |
| `12.0` | The latest 12.0.x |
| `12` | The latest 12.x |
| `latest` | The latest release |

Docker does not check for updates of an image that it has already downloaded; run `docker pull` to update tags such as `latest`.

### Slim Image

Each tag has a slim variant with the `-slim` suffix, such as `12.0.0-slim` and `latest-slim`. It is much smaller than the standard image, which suits environments that download the image often, such as CI. The usage is the same, but it contains only what is necessary to build with the bundled browser.

| | Standard | Slim |
| --- | --- | --- |
| Noto fonts | Included | Not included |
| Browsers other than the bundled one | Downloaded when specified | Not supported |
| Adding packages with `apt-get install` | Possible | Not possible without repairing the package database |

Use the slim image if the project provides all the fonts it uses. Characters without a font are rendered as boxes, and the build does not fail, so check the output when you switch to it. See [Fonts](#fonts) for how to provide fonts. If you are unsure, use the standard image.

## Fonts

Fonts installed on the host are not available in the container. The standard image includes the Noto fonts, and the names of major Japanese fonts such as Hiragino Mincho ProN and Yu Gothic are replaced with Noto Serif CJK JP or Noto Sans CJK JP. To use other fonts, place the font files in the project and specify them with `@font-face`, or use web fonts.

```css
@font-face {
  font-family: 'My Font';
  src: url('./fonts/MyFont.woff2') format('woff2');
}
```

The slim image includes no fonts for text and does not replace font names, so provide every font that the publication uses, including the fonts for code blocks and symbols. Instead of `@font-face`, you can also mount a directory of font files on a directory under `/usr/share/fonts` and refer to the fonts by name.

```sh
docker run --rm -v "$(pwd):/data" -v "$(pwd)/fonts:/usr/share/fonts/mounted:ro" ghcr.io/vivliostyle/cli:latest-slim build
```

## Using the Dependencies of the Project

The commands above use Vivliostyle CLI in the image. If the project has `package.json` and you want to use the packages and the version of Vivliostyle CLI specified there, install the dependencies in the container and run the installed command.

```sh
docker run --rm -v "$(pwd):/data" --entrypoint npm ghcr.io/vivliostyle/cli:12.0.0 ci
docker run --rm -v "$(pwd):/data" --entrypoint /data/node_modules/.bin/vivliostyle ghcr.io/vivliostyle/cli:12.0.0 build
```

- `npm ci` requires `package-lock.json`. If the project does not have it, use `npm install` instead.
- Use the image of the same version as Vivliostyle CLI in `package.json`. If the versions differ, the browser that Vivliostyle CLI requires may not be in the image and is downloaded on each run. With the slim image, the build fails in this case.
- Some packages differ by OS. If `node_modules` was installed on the host, remove it before installing in the container, and vice versa.

## Fixing the Command with Docker Compose

With Docker Compose, you can keep the image and the mount settings in the project. The same command works regardless of the OS. Create `compose.yaml` as follows.

```yaml
services:
  vivliostyle:
    image: ghcr.io/vivliostyle/cli:12.0.0
    volumes:
      - .:/data
```

```sh
docker compose run --rm vivliostyle build
```

## Using in CI

The following is an example of GitHub Actions. If the project provides all the fonts it uses, you can shorten the download by using the [slim image](#slim-image), e.g. `12.0.0-slim`.

```yaml
name: Build
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: |
          docker run --rm --user "$(id -u):$(id -g)" \
            -v "$PWD:/data" ghcr.io/vivliostyle/cli:12.0.0 build -o output.pdf
      - uses: actions/upload-artifact@v4
        with:
          name: output
          path: output.pdf
```

## Notes

### Preview

The `preview` command does not work in the container as is. The browser for the preview also starts inside the container, and its window is not shown on the screen of the host. To preview a publication, install Vivliostyle CLI on the host and run the command there.

### File Permissions

The container runs as a user with UID 1000. On Linux, if your UID is different, the build may fail to write files, or the output files may be owned by another user. Specify your UID and GID with `--user`.

```sh
docker run --rm --user "$(id -u):$(id -g)" -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build
```

When you run `npm` with `--user`, also add `-e npm_config_cache=/tmp/.npm`, because the default cache directory is not writable.

### Browser Version

The image includes only the default version of Chrome. If you specify another browser with the `browser` option, the standard image downloads it on each run, because the container is removed after the build. The slim image supports only the bundled browser.

This also applies to a `vivliostyle.config.js` generated by `vivliostyle create`, which contains the version of Chrome at that time, such as `browser: "chrome@160.0.8195.19"`. If the project was created with a version of Vivliostyle CLI different from that of the image, remove the `browser` option to use the bundled browser.

### Memory and Speed

If the build of a large publication stops midway or is extremely slow, increase the memory allocated to Docker. On Windows, mounting a directory on the Windows file system is slow; placing the project on the WSL 2 file system improves it.

## Migrating from `renderMode: docker`

The `renderMode` and `image` options, which used Docker as a built-in feature of Vivliostyle CLI, were removed in v12. See [#823](https://github.com/vivliostyle/vivliostyle-cli/issues/823) for the background. Remove them from the configuration file and use `docker run` instead.

- If you specified `'docker'` for `renderMode`, change your build to use `docker run`. If you specified `'local'`, remove the option.
- Replace the `image` option with the image specified in the `docker run` command.
- If the project was generated by `vivliostyle create`, also check the `browser` option as described in [Browser Version](#browser-version).

For example, `vivliostyle build manuscript.md --render-mode docker -o output.pdf` becomes the following.

```sh
docker run --rm -v "$(pwd):/data" ghcr.io/vivliostyle/cli:latest build manuscript.md -o output.pdf
```

`renderMode: docker` rendered only the PDF in the container and did the rest on the host. With `docker run`, the whole build runs in the container, which makes the following differences.

- The configuration file, including functions such as `documentProcessor`, is also executed in the container. If it imports packages, install them as described in [Using the Dependencies of the Project](#using-the-dependencies-of-the-project).
- Files outside the mounted directory cannot be referenced. If the publication uses files in a parent directory, mount the parent directory and specify the working directory with `-w`, e.g. `-v "$(pwd)/..:/data" -w /data/book`.
- `localhost` refers to the container itself. To reference a server running on the host with Docker Desktop, use `host.docker.internal`.
- If you rendered some outputs in Docker and others locally in a single build, split it into two commands and specify the output of each with `-o`. Note that `-o` replaces the whole `output` setting, including `pdfPostprocess` of each output, and applies to every task in the configuration file. If you use per-output settings or multiple tasks, split the configuration file instead and specify each file with `-c`.

For the `preflight` and `pressReady` options, which also used Docker, see [Generating Print-Ready PDF](./special-output-settings.md#generating-print-ready-pdf).

## Using Other Container Runtimes

The image can also be used with other OCI-compatible runtimes. Vivliostyle CLI does not provide support for each runtime, but the following articles by a contributor are helpful (in Japanese).

- [WSL containers](https://qiita.com/u1f992/items/f1b473a4911131f75fb5) (Windows)
- [apple/container](https://qiita.com/u1f992/items/1e7271d08bc42593c462) (macOS)
