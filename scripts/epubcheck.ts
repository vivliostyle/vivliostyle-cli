import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { x } from 'tinyexec';
import * as v from 'valibot';

const rootDir = path.join(import.meta.dirname, '..');
const fixturesDir = path.join(rootDir, 'tests/fixtures/epubcheck');
const cliPath = path.join(rootDir, 'dist/cli.js');

const INVALID_ITEM_ID = [
  // https://github.com/vivliostyle/vivliostyle-cli/issues/998
  'ERROR(RSC-005) EPUB/content.opf: Error while parsing file: value of attribute "id" is invalid; must be an XML name without colons',
  'ERROR(RSC-005) EPUB/content.opf: Error while parsing file: value of attribute "idref" is invalid; must be an XML name without colons',
];

/**
 * Issues that EPUBCheck is expected to report, keyed by fixture name. They are
 * compared exactly, so an entry must be removed once its issue is fixed.
 */
const EXPECTED_ISSUES: Record<string, string[]> = {
  'filename-leading-digit': INVALID_ITEM_ID,
  'filename-special-chars': [
    ...INVALID_ITEM_ID,
    // The href of the theme stylesheet is not percent-encoded
    ...['%E6%97%A5%E6%9C%AC%E8%AA%9E', '-hyphen', 'with%20space%25'].map(
      (name) =>
        `ERROR(RSC-020) EPUB/${name}.xhtml: "my theme%.css" is not a valid URL (Illegal character in path segment: space is not allowed)`,
    ),
    // Not a defect of the CLI: the names come from the fixture
    ...[
      'generated files%/目次.xhtml',
      'generated files%/表紙.xhtml',
      'my theme%.css',
      'with space%.xhtml',
      '表紙 image%.png',
    ].map(
      (name) =>
        `WARNING(PKG-010) output.epub: The file name "EPUB/${name}" contains spaces, which may create interoperability issues with older reading systems.`,
    ),
  ],
  'html-embedded-content': [
    // Remote audio is allowed in EPUB but must be listed in the manifest
    'ERROR(RSC-008) EPUB/manuscript.xhtml: Referenced resource "https://example.com/audio.mp3" is not declared in the OPF manifest.',
  ],
  'markdown-syntax': [
    // Column alignment of tables
    'ERROR(RSC-005) EPUB/manuscript.xhtml: Error while parsing file: attribute "align" not allowed here',
    // Math
    'ERROR(RSC-006) EPUB/manuscript.xhtml: Remote resource reference is not allowed in this context; resource "https://cdnjs.cloudflare.com/ajax/libs/mathjax/2.7.9/MathJax.js?config=TeX-MML-AM_CHTML" must be located in the EPUB container.',
    // Footnotes
    'WARNING(RSC-017) EPUB/manuscript.xhtml: Warning while parsing file: The "doc-endnote" role is deprecated and should not be used.',
  ],
};

const FAILING_SEVERITIES = new Set(['FATAL', 'ERROR', 'WARNING']);

const EpubcheckReport = v.object({
  messages: v.array(
    v.object({
      ID: v.string(),
      severity: v.string(),
      message: v.string(),
      locations: v.array(v.object({ path: v.string() })),
    }),
  ),
});

async function run(command: string, args: string[], cwd: string) {
  const { exitCode, stdout, stderr } = await x(command, args, {
    nodeOptions: { cwd, env: { NO_COLOR: 'true' } },
  });
  return { exitCode, output: `${stdout}\n${stderr}`.trim() };
}

async function checkFixture(name: string, jarPath: string, workDir: string) {
  const projectDir = path.join(workDir, name);
  const outDir = path.join(workDir, `${name}.out`);
  const epubPath = path.join(outDir, 'output.epub');
  const reportPath = path.join(outDir, 'report.json');
  // Building in place would leave generated files in the fixtures
  fs.cpSync(path.join(fixturesDir, name), projectDir, { recursive: true });
  fs.mkdirSync(outDir);

  const input = fs.existsSync(path.join(projectDir, 'publication.json'))
    ? ['publication.json']
    : [];
  const build = await run(
    process.execPath,
    [cliPath, 'build', ...input, '-o', epubPath],
    projectDir,
  );
  if (build.exitCode !== 0 || !fs.existsSync(epubPath)) {
    throw new Error(`Failed to build the EPUB\n${build.output}`);
  }

  const epubcheck = await run(
    'java',
    [
      // EPUBCheck reports valid images as corrupted (PKG-021) when the default
      // temporary directory is not writable
      `-Djava.io.tmpdir=${outDir}`,
      '-jar',
      jarPath,
      '--locale',
      'en',
      '--json',
      reportPath,
      epubPath,
    ],
    projectDir,
  );
  // The exit code is also non-zero when the EPUB has errors, so only a missing
  // report tells that EPUBCheck itself failed
  if (!fs.existsSync(reportPath)) {
    throw new Error(`Failed to run EPUBCheck\n${epubcheck.output}`);
  }
  const { messages } = v.parse(
    EpubcheckReport,
    JSON.parse(fs.readFileSync(reportPath, 'utf8')),
  );
  const issues = messages
    .filter(({ severity }) => FAILING_SEVERITIES.has(severity))
    .flatMap(({ ID, severity, message, locations }) =>
      (locations.length > 0 ? locations : [{ path: '' }]).map((location) => {
        // Issues of the whole package have the absolute path of the EPUB
        const target =
          path.basename(location.path) === path.basename(epubPath)
            ? path.basename(epubPath)
            : location.path;
        // Schema errors enumerate every allowed attribute or element
        const summary = message.replace(/; expected .*$/sv, '');
        return `${severity}(${ID}) ${target}: ${summary}`;
      }),
    );
  return new Set(issues);
}

async function reportFixture(name: string, jarPath: string, workDir: string) {
  try {
    const actual = await checkFixture(name, jarPath, workDir);
    const expected = new Set(EXPECTED_ISSUES[name]);
    const problems = [
      ...[...actual.difference(expected)].map(
        (issue) => `unexpected: ${issue}`,
      ),
      ...[...expected.difference(actual)].map(
        (issue) => `no longer reported, remove from EXPECTED_ISSUES: ${issue}`,
      ),
    ];
    const suffix =
      expected.size > 0 ? ` (${expected.size} expected issues)` : '';
    console.log(
      [
        `${problems.length > 0 ? 'FAIL' : 'PASS'} ${name}${suffix}`,
        ...problems.map((problem) => `  ${problem}`),
      ].join('\n'),
    );
    return problems.length === 0;
  } catch (error) {
    console.log(`FAIL ${name}\n${String(error)}`);
    return false;
  }
}

async function main() {
  const jarPath =
    process.env.EPUBCHECK_JAR && path.resolve(process.env.EPUBCHECK_JAR);
  if (!jarPath || !fs.existsSync(jarPath)) {
    throw new Error(
      'Set EPUBCHECK_JAR to the path of epubcheck.jar. It is available at https://github.com/w3c/epubcheck/releases',
    );
  }
  if (!fs.existsSync(cliPath)) {
    throw new Error('Run `pnpm build:cli` first.');
  }

  const fixtures = fs
    .readdirSync(fixturesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const unknownFixtures = Object.keys(EXPECTED_ISSUES).filter(
    (name) => !fixtures.includes(name),
  );
  if (fixtures.length === 0 || unknownFixtures.length > 0) {
    throw new Error(
      `Fixtures not found in ${fixturesDir}: ${unknownFixtures.join(', ')}`,
    );
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-epubcheck-'));
  try {
    const queue = fixtures.values();
    const results: boolean[] = [];
    const worker = async () => {
      for (const name of queue) {
        results.push(await reportFixture(name, jarPath, workDir));
      }
    };
    // Each JVM uses multiple cores by itself
    const concurrency = Math.max(
      1,
      Math.min(4, Math.floor(os.availableParallelism() / 2)),
    );
    await Promise.all(Array.from({ length: concurrency }, worker));

    const failed = results.filter((passed) => !passed).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

await main();
