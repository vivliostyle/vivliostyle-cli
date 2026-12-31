import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as mupdf from 'mupdf';
import {
  GenericContainer,
  getContainerRuntimeClient,
  ImageName,
  type StartedTestContainer,
  Wait,
} from 'testcontainers';
import { describe, expect, inject, it, onTestFailed } from 'vitest';

const IMAGE = inject('dockerImage');

const IMAGE_INSPECT = await (
  await getContainerRuntimeClient()
).image.inspect(ImageName.fromString(IMAGE));

// Set VIVLIOSTYLE_CLI_IMAGE_SLIM (any non-empty value) when the image under
// test is built from Dockerfile.slim; it switches the suite to the slim
// image's contract.
const SLIM_ENV = 'VIVLIOSTYLE_CLI_IMAGE_SLIM';
const SLIM_IMAGE = Boolean(process.env[SLIM_ENV]);

// The slim image guarantees only the browser bundled at image build time (the
// BROWSER build arg, a Chrome for Testing build); browsers downloaded at run
// time are outside its contract.
const NON_BUNDLED_SKIP_REASON =
  'The slim image supports only the bundled browser.';

// Set VIVLIOSTYLE_CLI_ARTIFACT_DIR to keep test artifacts (preview screenshots
// and built PDFs) for human inspection.
const ARTIFACT_DIR_ENV = 'VIVLIOSTYLE_CLI_ARTIFACT_DIR';
const ARTIFACT_MOUNT = '/artifacts';
const KEEP_ARTIFACT_DIR = (() => {
  const dir = process.env[ARTIFACT_DIR_ENV];
  if (!dir) {
    return;
  }
  const resolved = path.resolve(dir);
  fs.mkdirSync(resolved, { recursive: true });
  // Arbitrary container uids (the uid:gid tests, the root sidecar) write here.
  fs.chmodSync(resolved, 0o777);
  return resolved;
})();

const DOCKER_FIXTURE_DIR = path.join(import.meta.dirname, '../fixtures/docker');

function sh(
  container: StartedTestContainer,
  script: string,
  opts?: Parameters<StartedTestContainer['exec']>[1],
): ReturnType<StartedTestContainer['exec']> {
  return container.exec(['sh', '-c', script], opts);
}

function startIdleContainer(
  opts: {
    user?: string;
    bindMounts?: Parameters<GenericContainer['withBindMounts']>[0];
  } = {},
): Promise<StartedTestContainer> {
  const READY = 'SHELL_READY';
  const container = new GenericContainer(IMAGE)
    .withEntrypoint(['sh', '-c', `echo ${READY}; exec sleep infinity`])
    .withWaitStrategy(Wait.forLogMessage(READY))
    .withStartupTimeout(15_000);
  if (opts.user) {
    container.withUser(opts.user);
  }
  // Every container gets the artifact mount, so any test can drop keepables.
  const bindMounts: Parameters<GenericContainer['withBindMounts']>[0] = [
    ...(opts.bindMounts ?? []),
  ];
  if (KEEP_ARTIFACT_DIR) {
    bindMounts.push({
      source: KEEP_ARTIFACT_DIR,
      target: ARTIFACT_MOUNT,
      mode: 'rw',
    });
  }
  if (bindMounts.length > 0) {
    container.withBindMounts(bindMounts);
  }
  return container.start();
}

async function runOneShot(
  script: string,
  opts?: Parameters<typeof sh>[2],
  containerUser?: string,
): ReturnType<typeof sh> {
  await using container = await startIdleContainer({ user: containerUser });
  return await sh(container, script, opts);
}

/**
 * Rough time budgets, sized by task weight. A test that starts no container
 * needs none of these and uses the default timeout.
 */
const Timeout = {
  LIGHT: 60_000,
  MEDIUM: 120_000,
  // A preview test can spend one MEDIUM budget on its sidecar and another on
  // the painted frame, so this has to stay above their sum.
  HEAVY: 300_000,
} as const;

function printOnFailure(output: string): void {
  onTestFailed(() => {
    console.error(output);
  });
}

const WRITE_MANUSCRIPT =
  "printf '%s\\n' '# Hello' '' 'Test document.' > manuscript.md";

// A trailing fragment for a build's && chain: copy the just-built out.pdf (in
// the working dir) into the artifact dir, best-effort so an unwritable mount
// never fails the build.
function keepPdf(name: string): string {
  return KEEP_ARTIFACT_DIR
    ? ` && { cp out.pdf ${ARTIFACT_MOUNT}/${name}.pdf || true; }`
    : '';
}

const EXPORT_MOUNT = '/export';

function createExportDir(): Disposable & { path: string } {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'vivliostyle-cli-docker-image-'),
  );
  // The image's non-root user writes here.
  fs.chmodSync(dir, 0o777);
  return {
    path: dir,
    [Symbol.dispose]: () => {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function openPdf(file: string): mupdf.PDFDocument {
  return mupdf.PDFDocument.openDocument(
    fs.readFileSync(file),
    'application/pdf',
  ) as mupdf.PDFDocument;
}

function listPageColors(page: mupdf.Page): string[] {
  const pixmap = page.toPixmap(
    mupdf.Matrix.identity,
    mupdf.ColorSpace.DeviceRGB,
    false,
  );
  const pixels = pixmap.getPixels();
  const colors = new Set<string>();
  for (let y = 0; y < pixmap.getHeight(); y++) {
    for (let x = 0; x < pixmap.getWidth(); x++) {
      const offset = y * pixmap.getStride() + x * 3;
      colors.add(pixels.slice(offset, offset + 3).join(' '));
    }
  }
  return [...colors];
}

function listFonts(
  doc: mupdf.PDFDocument,
): { name: string; embedded: boolean }[] {
  const fonts: { name: string; embedded: boolean }[] = [];
  for (let i = 1; i < doc.countObjects(); i++) {
    const object = doc.newIndirect(i).resolve();
    if (!object.isDictionary()) {
      continue;
    }
    const type = object.get('Type');
    if (type.isName() && type.asName() === 'FontDescriptor') {
      fonts.push({
        name: object.get('FontName').asName(),
        embedded: ['FontFile', 'FontFile2', 'FontFile3'].some((key) =>
          object.get(key).isStream(),
        ),
      });
    }
  }
  return fonts;
}

describe('container', () => {
  it('declares the expected entrypoint, workdir, user and locale', () => {
    const { Config } = IMAGE_INSPECT;
    expect(Config.Entrypoint).toEqual(['vivliostyle']);
    expect(Config.WorkingDir).toBe('/data');
    expect(Config.User).toBe('vivliostyle');
    expect(Config.Env).toContain('LANG=C.UTF-8');
  });

  it(
    'runs as a non-root user',
    async () => {
      const { exitCode, stdout } = await runOneShot('id --user');
      expect(exitCode).toBe(0);
      expect(stdout.trim()).not.toBe('0');
    },
    Timeout.LIGHT,
  );
  it(
    'ships the .vs-cli-version marker (isInContainer)',
    async () => {
      // src/util.ts isInContainer() reads this file.
      const { exitCode, stdout } = await runOneShot(
        'cat /opt/vivliostyle-cli/.vs-cli-version',
      );
      expect(exitCode).toBe(0);
      expect(stdout.trim()).not.toBe('');
    },
    Timeout.LIGHT,
  );
  it(
    'lets the runtime user write to /data',
    async () => {
      const { exitCode } = await runOneShot(
        'test -d /data && touch /data/.write-probe && rm /data/.write-probe',
      );
      expect(exitCode).toBe(0);
    },
    Timeout.LIGHT,
  );
  it(
    'ships working basic tools (cp, mv, rm)',
    async () => {
      const { exitCode, output } = await runOneShot(
        `set -e
        cd "$(mktemp -d)"
        echo probe > a.txt
        cp a.txt b.txt
        mv b.txt c.txt
        rm a.txt c.txt`,
      );
      printOnFailure(output);
      expect(exitCode).toBe(0);
    },
    Timeout.LIGHT,
  );
});

describe('Vivliostyle CLI && Node.js', () => {
  it(
    'vs reports the same non-empty --version as vivliostyle',
    async () => {
      await using container = await startIdleContainer();
      const vs = await sh(container, 'vs --version');
      const vivliostyle = await sh(container, 'vivliostyle --version');
      expect(vs.exitCode).toBe(0);
      expect(vs.stdout.trim()).not.toBe('');
      expect(vs.stdout).toBe(vivliostyle.stdout);
    },
    Timeout.LIGHT,
  );

  it(
    'runs node (--eval)',
    async () => {
      const { exitCode } = await runOneShot(
        'node --eval "process.exit(2 + 2 === 4 ? 0 : 1)"',
      );
      expect(exitCode).toBe(0);
    },
    Timeout.LIGHT,
  );

  it(
    'installs @vivliostyle/cli with npm and runs it',
    async () => {
      const { exitCode, output } = await runOneShot(
        `d=$(mktemp -d) \\
          && cd "$d" \\
          && npm init -y \\
          && npm install @vivliostyle/cli \\
          && ./node_modules/.bin/vivliostyle --version`,
      );
      printOnFailure(output);
      expect(exitCode).toBe(0);
    },
    Timeout.MEDIUM,
  );
  it(
    'installs @vivliostyle/cli with pnpm and runs it',
    async () => {
      const { exitCode, output } = await runOneShot(
        `d=$(mktemp -d) \\
          && cd "$d" \\
          && pnpm init \\
          && pnpm add @vivliostyle/cli \\
          && ./node_modules/.bin/vivliostyle --version`,
      );
      printOnFailure(output);
      expect(exitCode).toBe(0);
    },
    Timeout.MEDIUM,
  );
});

describe('document production', () => {
  // The CLI discards Chrome's stderr. This shim takes the place of the bundled
  // executable, so the CLI still decides every launch argument, and copies
  // stderr to a file.
  const CHROME_STDERR_LOG = '/tmp/chrome-stderr.log';
  const CHROME_SHIM = {
    content: `#!/bin/sh
fifo=$(mktemp --dry-run)
mkfifo "$fifo"
tee --append ${CHROME_STDERR_LOG} < "$fifo" >&2 &
exec "$0.real" "$@" 2> "$fifo"
`,
    target: '/tmp/chrome-shim',
    mode: 0o755,
  };
  const INSTALL_CHROME_SHIM = `for chrome in /opt/puppeteer/chrome/*/*/chrome; do
    mv "$chrome" "$chrome.real" && cp ${CHROME_SHIM.target} "$chrome" || exit 1
  done`;

  const IGNORED_CHROME_STDERR = [
    /^\s*$/v,
    /^DevTools listening on /v,
    // Chrome reaches for desktop services over D-Bus, and a container runs no
    // bus.
    /:ERROR:dbus\//v,
    // The container does not support GPU acceleration and ships no OpenGL stack,
    // so Chrome reports the missing libGL and every initialization step that
    // fails with it, then goes on without the GPU. The reasons:
    // - An OpenGL stack enlarges the image.
    // - An OpenGL stack has to match the host GPU: on an Intel GPU, Mesa 25 from
    //   Debian 13 crashes Chrome's GPU process, and Mesa 26 from backports is
    //   required.
    // - A build currently always renders WebGL with SwiftShader, whether or not
    //   a GPU is present. Additional Chrome options in the CLI could make
    //   builds use the GPU, but the result would depend on the host machine,
    //   which does not contribute to reproducibility.
    /Could not dlopen libGL\.so\.1/v,
    // ANGLE also reports the missing libGL through stdio, and glibc writes
    // unbuffered output in chunks of 128 bytes. The rest of the message ends up
    // on its own line when another Chrome process writes between the chunks. For
    // any other library, the first chunk is still reported.
    /^shared object file: No such file or directory$/v,
    /eglInitialize OpenGL(?:ES)? failed with error EGL_NOT_INITIALIZED/v,
    /Initialization of all \(2\) EGL display types failed/v,
    /GLDisplayEGL::Initialize failed/v,
    /Exiting GPU process due to errors during initialization/v,
    // While Chrome restarts the GPU process after those failures, a request
    // from a page can arrive with no process to receive it. The failure is
    // transient and does not affect what the preview finally shows.
    /ContextResult::kTransientFailure: Failed to send GpuControl\.CreateCommandBuffer/v,
    // A note from Chrome to its own developers.
    /Add _GTK_WORKAREAS to kAtomsToCache/v,
  ];

  function listUnexpectedChromeStderr(log: string): string[] {
    return log
      .split('\n')
      .filter(
        (line) => !IGNORED_CHROME_STDERR.some((pattern) => pattern.test(line)),
      );
  }

  function buildWithBrowser(
    browserArg: string,
    containerUser?: string,
  ): ReturnType<typeof runOneShot> {
    const name = ['build', browserArg, containerUser]
      .filter(Boolean)
      .join('-')
      .replaceAll(/[^a-z0-9]/gv, '-');
    return runOneShot(
      `d=$(mktemp -d) \\
        && cd "$d" \\
        && ${WRITE_MANUSCRIPT} \\
        && vivliostyle build manuscript.md --browser ${browserArg} -o out.pdf \\
        && test -s out.pdf${keepPdf(name)}`,
      undefined,
      containerUser,
    );
  }

  describe('build renders a PDF', () => {
    it(
      'with chrome',
      async () => {
        const { exitCode, output } = await buildWithBrowser('chrome');
        printOnFailure(output);
        expect(exitCode).toBe(0);
      },
      Timeout.MEDIUM,
    );
    it(
      'with chromium',
      async ({ skip }) => {
        skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
        skip(
          IMAGE_INSPECT.Architecture === 'arm64',
          'Chromium snapshots are not available for Linux ARM64.',
        );
        const { exitCode, output } = await buildWithBrowser('chromium');
        printOnFailure(output);
        expect(exitCode).toBe(0);
      },
      Timeout.MEDIUM,
    );
    it(
      'with firefox',
      async ({ skip }) => {
        skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
        const { exitCode, output } = await buildWithBrowser('firefox');
        printOnFailure(output);
        expect(exitCode).toBe(0);
      },
      Timeout.MEDIUM,
    );
    it(
      'with a pinned chrome (chrome@130)',
      async ({ skip }) => {
        skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
        skip(
          IMAGE_INSPECT.Architecture === 'arm64',
          'Chrome for Testing before 153 is not available for Linux ARM64.',
        );
        const { exitCode, output } = await buildWithBrowser('chrome@130');
        printOnFailure(output);
        expect(exitCode).toBe(0);
      },
      Timeout.MEDIUM,
    );
  });

  const WEBGL_MANUSCRIPT = path.join(DOCKER_FIXTURE_DIR, 'webgl.html');

  it(
    'renders canvas content drawn via WebGL into the PDF',
    async () => {
      using exportDir = createExportDir();
      await using container = await startIdleContainer({
        bindMounts: [
          {
            source: WEBGL_MANUSCRIPT,
            target: '/data/manuscript.html',
            mode: 'ro',
          },
          { source: exportDir.path, target: EXPORT_MOUNT, mode: 'rw' },
        ],
      });
      const { exitCode, output } = await sh(
        container,
        `set -e
          cd "$(mktemp -d)"
          vivliostyle build /data/manuscript.html --browser chrome -o out.pdf
          test -s out.pdf${keepPdf('webgl')}
          cp out.pdf ${EXPORT_MOUNT}/`,
      );
      printOnFailure(output);
      expect(exitCode).toBe(0);
      const doc = openPdf(path.join(exportDir.path, 'out.pdf'));
      expect(listPageColors(doc.loadPage(0))).toEqual(['255 0 0']);
    },
    Timeout.MEDIUM,
  );

  /**
   * Wait until the viewer window is on screen and the display's X root then
   * looks painted, or the deadline passes. Returns whether that happened.
   * Gives up as soon as `aborted` reports the preview process is gone.
   */
  async function waitForRenderedContent(
    container: StartedTestContainer,
    display: string,
    shot: string,
    minEdgeFraction: number,
    timeoutMs: number,
    aborted: () => boolean,
  ): Promise<boolean> {
    const pollInterval = 2000;
    // Under the C locale xwininfo cannot convert Firefox's UTF8_STRING title,
    // so force C.UTF-8 or the grep below never matches it.
    const capture =
      `LC_ALL=C.UTF-8 xwininfo -display ${display} -root -tree` +
      ` | grep -qi vivliostyle` +
      ` && import -display ${display} -window root ${shot}` +
      ` && convert ${shot} -scale 3% -colorspace Gray -edge 1` +
      ` -threshold 20% -format '%[fx:mean]' info:`;
    const deadline = Date.now() + timeoutMs;
    let lastCapture = '(none)';
    while (Date.now() < deadline && !aborted()) {
      const { stdout } = await sh(container, capture);
      lastCapture = stdout.trim();
      if ((Number(lastCapture) || 0) >= minEdgeFraction) {
        return true;
      }
      await new Promise((resolve) => {
        setTimeout(resolve, pollInterval);
      });
    }
    printOnFailure(
      `no painted frame within ${timeoutMs}ms; last edge fraction: ${lastCapture}`,
    );
    return false;
  }

  /**
   * `vivliostyle preview` can open a headful browser against the connected X
   * server.
   */
  async function preview(
    browserArg: string,
    {
      containerUser,
      tapChrome = false,
    }: { containerUser?: string; tapChrome?: boolean } = {},
  ): Promise<{ rendered: boolean; output: string; chromeStderr: string }> {
    const DISPLAY = ':99';
    const READY = 'SIDECAR_READY';
    const SHOTS_DIR = '/shots';
    // A structure measure that does not assume a light or dark page:
    // box-downscaling melts a flat colour or noise into a uniform field, while
    // text and page layout survive as edges. Measured on 1024x768 captures: a
    // painted viewer ~0.32, a blank display and synthetic noise ~0.
    const minEdgeFraction = 0.25;

    const sidecarOutput: string[] = [];
    onTestFailed(() => {
      console.error(`sidecar output:\n${sidecarOutput.join('')}`);
    });
    await using sidecar = await new GenericContainer('debian:13-slim')
      .withEntrypoint([
        'sh',
        '-c',
        `set -e
        mkdir -p ${SHOTS_DIR}
        apt-get update
        apt-get install --yes --no-install-recommends xvfb x11-utils imagemagick
        Xvfb ${DISPLAY} -screen 0 1024x768x24 -ac -nolisten tcp &
        i=0
        while [ $i -lt 60 ]; do
          if xdpyinfo -display ${DISPLAY}; then break; fi
          i=$((i + 1)); sleep 1
        done
        xdpyinfo -display ${DISPLAY} || { echo SIDECAR_XVFB_FAILED; exit 1; }
        echo ${READY}
        exec sleep infinity`,
      ])
      .withBindMounts(
        KEEP_ARTIFACT_DIR
          ? [{ source: KEEP_ARTIFACT_DIR, target: SHOTS_DIR, mode: 'rw' }]
          : [],
      )
      .withLogConsumer((stream) => {
        stream.on('data', (chunk) => {
          sidecarOutput.push(String(chunk));
        });
      })
      .withWaitStrategy(Wait.forLogMessage(READY))
      .withStartupTimeout(Timeout.MEDIUM)
      .start();
    const vivliostyle = new GenericContainer(IMAGE)
      .withNetworkMode(`container:${sidecar.getId()}`)
      .withEnvironment({ DISPLAY })
      .withCommand(['preview', '--browser', browserArg])
      .withWaitStrategy(Wait.forListeningPorts());
    if (containerUser) {
      vivliostyle
        .withUser(containerUser)
        .withTmpFs({ '/data': 'rw,mode=1777' });
    }
    if (tapChrome) {
      vivliostyle.withCopyContentToContainer([CHROME_SHIM]).withEntrypoint([
        'sh',
        '-c',
        `${INSTALL_CHROME_SHIM}
          exec vivliostyle "$@"`,
        'sh',
      ]);
    }
    await using started = await vivliostyle.start();
    // The screenshot check alone cannot tell a dead preview from a slow one;
    // track the process so the verdict and the failure output include it.
    let exited = false;
    const logs: string[] = [];
    (await started.logs())
      .on('data', (chunk) => {
        logs.push(String(chunk));
      })
      .on('end', () => {
        exited = true;
      });
    const suffix = [browserArg, containerUser]
      .filter(Boolean)
      .join('-')
      .replaceAll(/[^a-z0-9]/gv, '-');
    const painted = await waitForRenderedContent(
      sidecar,
      DISPLAY,
      `${SHOTS_DIR}/preview-${suffix}.png`,
      minEdgeFraction,
      Timeout.MEDIUM,
      () => exited,
    );
    printOnFailure(
      `vivliostyle preview ${exited ? 'exited during the test' : 'kept running'};` +
        ` its output:\n${logs.join('')}`,
    );
    return {
      rendered: painted && !exited,
      output: logs.join(''),
      chromeStderr:
        tapChrome && !exited
          ? (await sh(started, `cat ${CHROME_STDERR_LOG}`)).stdout
          : '',
    };
  }

  async function previewRendersContent(
    browserArg: string,
    containerUser?: string,
  ): Promise<boolean> {
    return (await preview(browserArg, { containerUser })).rendered;
  }

  describe('logs no errors', () => {
    const CLI_ERROR = /^ERROR /mv;

    it(
      'during a build',
      async () => {
        await using container = await startIdleContainer();
        await container.copyContentToContainer([CHROME_SHIM]);
        const { exitCode, output } = await sh(
          container,
          `${INSTALL_CHROME_SHIM}
          cd "$(mktemp -d)" \\
            && ${WRITE_MANUSCRIPT} \\
            && vivliostyle build manuscript.md --browser chrome -o out.pdf`,
        );
        printOnFailure(output);
        expect(exitCode).toBe(0);
        expect(output).not.toMatch(CLI_ERROR);
        const chromeStderr = await sh(container, `cat ${CHROME_STDERR_LOG}`);
        expect(chromeStderr.exitCode).toBe(0);
        expect(listUnexpectedChromeStderr(chromeStderr.stdout)).toEqual([]);
      },
      Timeout.MEDIUM,
    );
    it(
      'until a preview is painted',
      async () => {
        const { rendered, output, chromeStderr } = await preview('chrome', {
          tapChrome: true,
        });
        expect(rendered).toBe(true);
        expect(output).not.toMatch(CLI_ERROR);
        expect(chromeStderr).not.toBe('');
        expect(listUnexpectedChromeStderr(chromeStderr)).toEqual([]);
      },
      Timeout.HEAVY,
    );
  });

  describe('preview opens and paints a GUI window', () => {
    it(
      'with chrome',
      async () => {
        expect(await previewRendersContent('chrome')).toBe(true);
      },
      Timeout.HEAVY,
    );
    it(
      'with chromium',
      async ({ skip }) => {
        skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
        skip(
          IMAGE_INSPECT.Architecture === 'arm64',
          'Chromium snapshots are not available for Linux ARM64.',
        );
        expect(await previewRendersContent('chromium')).toBe(true);
      },
      Timeout.HEAVY,
    );
    it(
      'with firefox',
      async ({ skip }) => {
        skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
        expect(await previewRendersContent('firefox')).toBe(true);
      },
      Timeout.HEAVY,
    );
  });

  // This models the documented usage: the user runs with their own uid:gid
  // and bind-mounts a project directory they own (#835).
  describe('as a uid:gid missing from /etc/passwd', () => {
    const ARBITRARY_USER = '1234:5678';

    describe('build renders a PDF', () => {
      it(
        'with chrome',
        async () => {
          const { exitCode, output } = await buildWithBrowser(
            'chrome',
            ARBITRARY_USER,
          );
          printOnFailure(output);
          expect(exitCode).toBe(0);
        },
        Timeout.MEDIUM,
      );
      it(
        'with chromium',
        async ({ skip }) => {
          skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
          skip(
            IMAGE_INSPECT.Architecture === 'arm64',
            'Chromium snapshots are not available for Linux ARM64.',
          );
          const { exitCode, output } = await buildWithBrowser(
            'chromium',
            ARBITRARY_USER,
          );
          printOnFailure(output);
          expect(exitCode).toBe(0);
        },
        Timeout.MEDIUM,
      );
      it(
        'with firefox',
        async ({ skip }) => {
          skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
          const { exitCode, output } = await buildWithBrowser(
            'firefox',
            ARBITRARY_USER,
          );
          printOnFailure(output);
          expect(exitCode).toBe(0);
        },
        Timeout.MEDIUM,
      );
      it(
        'with a pinned chrome (chrome@130)',
        async ({ skip }) => {
          skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
          skip(
            IMAGE_INSPECT.Architecture === 'arm64',
            'Chrome for Testing before 153 is not available for Linux ARM64.',
          );
          const { exitCode, output } = await buildWithBrowser(
            'chrome@130',
            ARBITRARY_USER,
          );
          printOnFailure(output);
          expect(exitCode).toBe(0);
        },
        Timeout.MEDIUM,
      );
    });

    describe('preview opens and paints a GUI window', () => {
      it(
        'with chrome',
        async () => {
          expect(await previewRendersContent('chrome', ARBITRARY_USER)).toBe(
            true,
          );
        },
        Timeout.HEAVY,
      );
      it(
        'with chromium',
        async ({ skip }) => {
          skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
          skip(
            IMAGE_INSPECT.Architecture === 'arm64',
            'Chromium snapshots are not available for Linux ARM64.',
          );
          expect(await previewRendersContent('chromium', ARBITRARY_USER)).toBe(
            true,
          );
        },
        Timeout.HEAVY,
      );
      it(
        'with firefox',
        async ({ skip }) => {
          skip(SLIM_IMAGE, NON_BUNDLED_SKIP_REASON);
          expect(await previewRendersContent('firefox', ARBITRARY_USER)).toBe(
            true,
          );
        },
        Timeout.HEAVY,
      );
    });
  });
});

describe('mounted system fonts', () => {
  const FONT_FIXTURE_DIR = path.join(DOCKER_FIXTURE_DIR, 'system-font');
  const MANUSCRIPT = path.join(DOCKER_FIXTURE_DIR, 'system-font.html');
  const FONT_POSTSCRIPT = 'ZenOldMincho-Regular';

  const SYSTEM_FONT_DIRS = [
    '/usr/local/share/fonts',
    '/usr/share/fonts',
  ] as const;

  it.each(SYSTEM_FONT_DIRS)(
    'embeds a font mounted under %s, referenced by family name (no @font-face)',
    async (fontRoot) => {
      using exportDir = createExportDir();
      await using container = await startIdleContainer({
        bindMounts: [
          {
            source: FONT_FIXTURE_DIR,
            target: `${fontRoot}/mounted`,
            mode: 'ro',
          },
          {
            source: MANUSCRIPT,
            target: '/data/manuscript.html',
            mode: 'ro',
          },
          { source: exportDir.path, target: EXPORT_MOUNT, mode: 'rw' },
        ],
      });
      const slug = fontRoot.slice(1).replaceAll('/', '-');
      const { exitCode, output } = await sh(
        container,
        `set -e
        cd "$(mktemp -d)"
        vivliostyle build /data/manuscript.html --browser chrome -o out.pdf
        test -s out.pdf${keepPdf(`system-font-${slug}`)}
        cp out.pdf ${EXPORT_MOUNT}/`,
      );
      printOnFailure(output);
      expect(exitCode).toBe(0);
      // Referenced by name alone, the font must be embedded, not merely named.
      expect(listFonts(openPdf(path.join(exportDir.path, 'out.pdf')))).toEqual([
        {
          name: expect.stringMatching(
            new RegExp(String.raw`^[A-Z]{6}\+${FONT_POSTSCRIPT}$`, 'v'),
          ),
          embedded: true,
        },
      ]);
    },
    Timeout.MEDIUM,
  );
});

describe('extensibility', () => {
  // The slim image purges perl-base (Essential), so /usr/bin/perl is gone and
  // the package DB is left with unmet dependencies. Restoring it through apt is
  // circular: apt refuses a broken system, and the --fix-broken repair it would
  // run relies on perl (maintainer scripts, dpkg triggers), which is exactly
  // what is missing. dpkg breaks the cycle by unpacking perl-base directly
  // (--force-depends past the unmet deps), putting the interpreter back; only
  // then can apt --fix-broken repair the remaining purged deps so the target
  // package installs.
  const RESTORE_PERL_BASE = SLIM_IMAGE
    ? `apt-get download perl-base
        dpkg --install --force-depends perl-base_*.deb
        rm --force perl-base_*.deb
        apt-get install --fix-broken --yes --no-install-recommends`
    : ':';

  const INSTALL_RENAME = `set -e
        apt-get update
        ${RESTORE_PERL_BASE}
        apt-get install --yes --no-install-recommends rename
        rm --recursive --force /var/lib/apt/lists/*
        cd "$(mktemp -d)"
        : > probe.txt
        rename 's/probe/renamed/' probe.txt
        test -f renamed.txt`;

  it(
    'installs a package via apt and runs it',
    async () => {
      const { exitCode, output } = await runOneShot(INSTALL_RENAME, {
        user: 'root',
      });
      printOnFailure(output);
      expect(exitCode).toBe(0);
    },
    Timeout.MEDIUM,
  );

  // The slim image build strips node-gyp; reinstalling nodejs restores it.
  // openssl must return first or apt cannot verify the NodeSource TLS
  // certificate: Chrome does not depend on the OS certificates, but apt reads
  // them and cannot connect to NodeSource without them (the Debian repositories
  // are served over HTTP). node-gyp then needs python, which the slim image
  // also lacks.
  const RESTORE_NODE_GYP = SLIM_IMAGE
    ? `${RESTORE_PERL_BASE}
        apt-get install --yes --no-install-recommends openssl
        apt-get update
        apt-get install --yes --no-install-recommends --reinstall nodejs
        apt-get install --yes --no-install-recommends python3`
    : ':';

  const BUILD_BUFFERUTIL = `set -e
        apt-get update
        ${RESTORE_NODE_GYP}
        apt-get install --yes --no-install-recommends make g++
        rm --recursive --force /var/lib/apt/lists/*
        cd "$(mktemp -d)"
        npm init -y
        npm install --build-from-source bufferutil
        test -f node_modules/bufferutil/build/Release/bufferutil.node
        node --eval '
          const { mask } = require("bufferutil");
          const out = Buffer.alloc(4);
          mask(Buffer.from([1, 2, 3, 4]), Buffer.from([255, 255, 255, 255]), out, 0, 4);
          require("assert").deepStrictEqual([...out], [254, 253, 252, 251]);
        '`;

  it(
    'installs a native module with node-gyp and runs it',
    async () => {
      const { exitCode, output } = await runOneShot(BUILD_BUFFERUTIL, {
        user: 'root',
      });
      printOnFailure(output);
      expect(exitCode).toBe(0);
    },
    Timeout.HEAVY,
  );
});

describe('GitHub Actions job container', () => {
  const ARCHIVE = path.join(DOCKER_FIXTURE_DIR, 'empty.tar.gz');

  // This test keeps actions/checkout runnable when the image is used as a
  // GitHub Actions job container (`container:`) with `options: --user root`.
  // Without git in PATH, actions/checkout downloads the repository as a
  // .tar.gz and extracts it with `tar xz`.
  // see https://github.com/actions/checkout/blob/v7.0.1/src/git-source-provider.ts#L77-L103
  // see https://github.com/actions/checkout/blob/v7.0.1/src/github-api-helper.ts#L40-L57
  it(
    'extracts a .tar.gz the way actions/checkout does',
    async () => {
      await using container = await startIdleContainer({
        bindMounts: [
          { source: ARCHIVE, target: '/data/empty.tar.gz', mode: 'ro' },
        ],
      });
      const { exitCode, output } = await sh(
        container,
        'tar xz --warning=no-unknown-keyword --overwrite -C "$(mktemp -d)" -f /data/empty.tar.gz',
        { user: 'root' },
      );
      printOnFailure(output);
      expect(exitCode).toBe(0);
    },
    Timeout.LIGHT,
  );
});
