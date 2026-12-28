import process from 'node:process';

import { build } from '../core/build.js';
import { runCliCommand } from '../entry-util.js';
import { cliVersion, isInContainer } from '../util.js';
import { parseBuildCommand } from './build.parser.js';

export async function runBuildCli(argv: string[]): Promise<void> {
  await runCliCommand(async (cliSignal) => {
    // CLI v11 and earlier forward a PDF build to the container through this
    // variable. Ignoring it would build the outputs of the mounted project
    // instead, and the caller would report success for a PDF never written.
    if (isInContainer() && process.env.VS_CLI_BUILD_PDF_OPTIONS) {
      throw new Error(
        `The container image of Vivliostyle CLI v${cliVersion} does not support the 'renderMode: docker' option of v11 or earlier. Set the 'image' option to the same version as the CLI on the host, instead of a tag such as 'latest'.`,
      );
    }
    const inlineConfig = parseBuildCommand(argv);
    await build({ ...inlineConfig, signal: cliSignal });
  });
}
