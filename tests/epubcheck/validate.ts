import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { x } from 'tinyexec';
import * as v from 'valibot';
import { inject } from 'vitest';

const rootDir = path.join(import.meta.dirname, '../..');
const fixturesDir = path.join(rootDir, 'tests/fixtures/epubcheck');
const cliPath = path.join(rootDir, 'dist/cli.js');

const CHECKED_SEVERITIES = new Set(['FATAL', 'ERROR', 'WARNING']);

const IGNORED_IDS = new Set([
  // Spaces in file names, which are up to the user
  'PKG-010',
]);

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

export interface Issue {
  id: string;
  path: string;
  message: string;
}

async function buildEpub(name: string, workDir: string) {
  // Building in place would leave generated files in the fixtures
  const projectDir = path.join(workDir, 'project');
  fs.cpSync(path.join(fixturesDir, name), projectDir, { recursive: true });

  const epubPath = path.join(workDir, 'output.epub');
  const input = fs.existsSync(path.join(projectDir, 'publication.json'))
    ? ['publication.json']
    : [];
  const { exitCode, stdout, stderr } = await x(
    process.execPath,
    [cliPath, 'build', ...input, '-o', epubPath],
    { nodeOptions: { cwd: projectDir, env: { NO_COLOR: 'true' } } },
  );
  if (exitCode !== 0) {
    throw new Error(`Failed to build the EPUB\n${stdout}\n${stderr}`);
  }
  return epubPath;
}

async function runEpubcheck(epubPath: string, workDir: string) {
  const reportPath = path.join(workDir, 'report.json');
  const { exitCode, stderr } = await x('java', [
    // EPUBCheck reports valid images as corrupted (PKG-021) when the default
    // temporary directory is not writable
    `-Djava.io.tmpdir=${workDir}`,
    '-jar',
    inject('epubcheckJarPath'),
    '--locale',
    'en',
    '--json',
    reportPath,
    epubPath,
  ]);
  const report = fs.existsSync(reportPath)
    ? v.parse(EpubcheckReport, JSON.parse(fs.readFileSync(reportPath, 'utf8')))
    : undefined;
  // The exit code is non-zero both when the EPUB has errors and when EPUBCheck
  // itself fails, and a report without errors can be written in the latter case
  const hasErrors = report?.messages.some(({ severity }) =>
    ['FATAL', 'ERROR'].includes(severity),
  );
  if (!report || (exitCode !== 0 && !hasErrors)) {
    throw new Error(`Failed to run EPUBCheck\n${stderr}`);
  }
  return report;
}

/** Builds a fixture and returns its issues, one per file and message. */
export async function validateFixture(name: string): Promise<Issue[]> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-epubcheck-'));
  try {
    const epubPath = await buildEpub(name, workDir);
    const { messages } = await runEpubcheck(epubPath, workDir);
    return messages
      .filter(
        ({ ID, severity }) =>
          CHECKED_SEVERITIES.has(severity) && !IGNORED_IDS.has(ID),
      )
      .flatMap(({ ID, message, locations }) =>
        [...new Set(locations.map((location) => location.path))].map(
          (file) => ({ id: ID, path: file, message }),
        ),
      );
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
