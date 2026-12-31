import fs from 'node:fs';
import path from 'node:path';

import { x } from 'tinyexec';
import type { TestProject } from 'vitest/node';

import { installEpubcheck } from '../../scripts/install-epubcheck.js';

declare module 'vitest' {
  export interface ProvidedContext {
    epubcheckJarPath: string;
  }
}

const cliPath = path.join(import.meta.dirname, '../../dist/cli.js');

async function assertJavaAvailable() {
  try {
    // macOS has a `java` stub that only fails when no Java is installed
    const { exitCode } = await x('java', ['-version']);
    if (exitCode === 0) {
      return;
    }
  } catch {}
  throw new Error('Java is required to run EPUBCheck.');
}

async function resolveJarPath() {
  const jarPath = process.env.EPUBCHECK_JAR
    ? path.resolve(process.env.EPUBCHECK_JAR)
    : await installEpubcheck();
  if (!fs.existsSync(jarPath)) {
    throw new Error(`epubcheck.jar does not exist: ${jarPath}`);
  }
  return jarPath;
}

export default async function setup(project: TestProject): Promise<void> {
  if (!fs.existsSync(cliPath)) {
    throw new Error('Run `pnpm build:cli` first.');
  }
  await assertJavaAvailable();
  project.provide('epubcheckJarPath', await resolveJarPath());
}
