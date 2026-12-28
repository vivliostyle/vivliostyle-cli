import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import AdmZip from 'adm-zip';

const cacheDir = path.join(
  import.meta.dirname,
  '../node_modules/.cache/epubcheck',
);

// To update EPUBCheck:
// 1. Set EPUBCHECK_VERSION to a version listed in
//    https://github.com/w3c/epubcheck/releases
// 2. Set EPUBCHECK_SHA256 to the digest of its zip file, which is shown on the
//    release page and is also available with:
//    gh api repos/w3c/epubcheck/releases/tags/v<version> --jq '.assets[].digest'
// 3. Run `pnpm test:epubcheck` and update the issues listed in
//    tests/epubcheck/epubcheck.test.ts if needed, because the checks and the
//    wording of the messages can change between versions
const EPUBCHECK_VERSION = '5.4.0';
const EPUBCHECK_SHA256 =
  '33350c61038e71dfb3d45a76aed04bf5481e6d5500cb780f6e98db8bbd15a28c';
const EPUBCHECK_URL = `https://github.com/w3c/epubcheck/releases/download/v${EPUBCHECK_VERSION}/epubcheck-${EPUBCHECK_VERSION}.zip`;

async function downloadEpubcheck() {
  console.log(`Downloading ${EPUBCHECK_URL}`);
  const response = await fetch(EPUBCHECK_URL);
  if (!response.ok) {
    throw new Error(`Unexpected response: ${response.status}`);
  }
  const archive = Buffer.from(await response.arrayBuffer());
  const hash = crypto.createHash('sha256').update(archive).digest('hex');
  if (hash !== EPUBCHECK_SHA256) {
    throw new Error(
      `SHA-256 mismatch: expected ${EPUBCHECK_SHA256}, got ${hash}`,
    );
  }
  return archive;
}

/** Returns the path of epubcheck.jar, downloading it on the first call. */
export async function installEpubcheck(): Promise<string> {
  const installDir = path.join(cacheDir, EPUBCHECK_VERSION);
  const cachedJarPath = path.join(installDir, 'epubcheck.jar');
  if (fs.existsSync(cachedJarPath)) {
    return cachedJarPath;
  }

  let archive: Buffer;
  try {
    archive = await downloadEpubcheck();
  } catch (error) {
    throw new Error(
      'Failed to download EPUBCheck. You can also download it manually and set EPUBCHECK_JAR to the path of epubcheck.jar.',
      { cause: error },
    );
  }
  fs.mkdirSync(cacheDir, { recursive: true });
  // Rename after the extraction so that an interrupted run does not leave an
  // incomplete installation
  const extractDir = fs.mkdtempSync(path.join(cacheDir, 'tmp-'));
  try {
    new AdmZip(archive).extractAllTo(extractDir);
    fs.renameSync(
      path.join(extractDir, `epubcheck-${EPUBCHECK_VERSION}`),
      installDir,
    );
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
  return cachedJarPath;
}

if (process.argv[1] === import.meta.filename) {
  console.log(await installEpubcheck());
}
