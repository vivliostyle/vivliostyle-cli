import * as fs from 'node:fs';

import {
  Browser,
  BrowserPlatform,
  BrowserTag,
  resolveBuildId,
} from '@puppeteer/browsers';

const ROLLOUT_PLATFORMS = ['linux', 'mac', 'mac_arm64', 'win', 'win64'];
const MIN_ROLLOUT_FRACTION = 0.5;

type BrowserVersions = Record<string, string>;

async function main() {
  const START_MARKER = '// START DEFAULT_BROWSER_VERSIONS';
  const END_MARKER = '// END DEFAULT_BROWSER_VERSIONS';
  const fileContent = fs.readFileSync('src/constants.ts', 'utf-8');
  const startAt = fileContent.indexOf(START_MARKER);
  const endAt = fileContent.indexOf(END_MARKER);
  if (startAt === -1 || endAt === -1) {
    throw new Error('Markers not found in constants.ts');
  }

  const currentChrome = /^ {2}chrome: (\{.*\}),$/mv.exec(
    fileContent.slice(startAt, endAt),
  )?.[1];
  if (!currentChrome) {
    throw new Error('Chrome versions not found in constants.ts');
  }

  const content = `// prettier-ignore\nexport const DEFAULT_BROWSER_VERSIONS = ${await getDefaultBrowserVersions(JSON.parse(currentChrome) as BrowserVersions)} as const;`;
  fs.writeFileSync(
    'src/constants.ts',
    `${fileContent.slice(0, startAt + START_MARKER.length)}\n${content}\n${fileContent.slice(endAt)}`,
  );
}

function getNewestMajor(versions: BrowserVersions) {
  return Math.max(
    ...Object.values(versions).map((version) => Number.parseInt(version, 10)),
  );
}

async function isWidelyRolledOut(major: number) {
  const results = await Promise.all(
    ROLLOUT_PLATFORMS.map(async (platform) => {
      const url = new URL(
        `https://versionhistory.googleapis.com/v1/chrome/platforms/${platform}/channels/stable/versions/all/releases`,
      );
      url.searchParams.set(
        'filter',
        `endtime=none,version>=${major},version<${major + 1}`,
      );
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(
          `Failed to fetch Chrome releases for ${platform}: ${response.status}`,
        );
      }
      const { releases = [] } = (await response.json()) as {
        releases?: { fraction?: number }[];
      };
      return releases.some(
        ({ fraction = 0 }) => fraction >= MIN_ROLLOUT_FRACTION,
      );
    }),
  );
  return results.every(Boolean);
}

// Chrome for Testing may list an early stable release, which is served to only
// a small fraction of users, as Stable and withdraw it later. Downgrades are
// accepted so that such a version does not stay as the default.
async function selectChromeVersions(
  current: BrowserVersions,
  latest: BrowserVersions,
) {
  const latestMajor = getNewestMajor(latest);
  if (
    latestMajor <= getNewestMajor(current) ||
    (await isWidelyRolledOut(latestMajor))
  ) {
    return latest;
  }
  console.warn(
    `Chrome ${latestMajor} is not widely rolled out yet. Keeping the current versions.`,
  );
  return current;
}

async function getDefaultBrowserVersions(currentChrome: BrowserVersions) {
  const platforms = Object.values(BrowserPlatform);
  const getVersions = async (browser: Browser, tag: BrowserTag) =>
    Object.fromEntries(
      await Promise.all(
        platforms.map(async (platform) => [
          platform,
          await resolveBuildId(browser, platform, tag),
        ]),
      ),
    );
  return `{
  chrome: ${JSON.stringify(await selectChromeVersions(currentChrome, await getVersions(Browser.CHROME, BrowserTag.STABLE)))},
  chromium: ${JSON.stringify(await getVersions(Browser.CHROMIUM, BrowserTag.LATEST))},
  firefox: ${JSON.stringify(await getVersions(Browser.FIREFOX, BrowserTag.STABLE))},
}`;
}

await main();
