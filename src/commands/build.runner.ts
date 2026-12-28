import { build } from '../core/build.js';
import { runCliCommand } from '../entry-util.js';
import { parseBuildCommand } from './build.parser.js';

export async function runBuildCli(argv: string[]): Promise<void> {
  await runCliCommand(async (cliSignal) => {
    const inlineConfig = parseBuildCommand(argv);
    await build({ ...inlineConfig, signal: cliSignal });
  });
}
