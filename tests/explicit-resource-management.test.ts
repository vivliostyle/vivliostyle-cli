import { createRequire } from 'node:module';
import path from 'node:path';

import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');

const projectRoot = path.resolve(import.meta.dirname, '..');
const probeFile = path.join(
  projectRoot,
  'tests/explicit-resource-management.probe.ts',
);

function typecheck(source: string): readonly import('typescript').Diagnostic[] {
  const configPath = path.join(projectRoot, 'tsconfig.json');
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  if (configFile.error) {
    throw new Error(
      ts.flattenDiagnosticMessageText(configFile.error.messageText, '\n'),
    );
  }
  const parsed = ts.parseJsonConfigFileContent(
    configFile.config,
    ts.sys,
    projectRoot,
  );
  const host = ts.createCompilerHost(parsed.options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (path.resolve(fileName) === probeFile) {
      return ts.createSourceFile(
        fileName,
        source,
        languageVersion,
        true,
        ts.ScriptKind.TS,
      );
    }
    return getSourceFile(fileName, languageVersion, onError, shouldCreate);
  };
  const declarationFiles = parsed.fileNames.filter(
    (fileName) =>
      fileName.endsWith('.d.ts') &&
      !fileName.includes(`${path.sep}node_modules${path.sep}`),
  );
  const program = ts.createProgram({
    rootNames: [...declarationFiles, probeFile],
    options: parsed.options,
    host,
  });
  return ts
    .getPreEmitDiagnostics(program)
    .filter(
      (diagnostic) =>
        diagnostic.file !== undefined &&
        path.resolve(diagnostic.file.fileName) === probeFile,
    );
}

function diagnosticText(diagnostic: import('typescript').Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
}

it('rejects disposable globals that Node.js 22 does not provide', () => {
  const diagnostics = typecheck(`
    export function unavailable(): void {
      new DisposableStack();
      new AsyncDisposableStack();
      new SuppressedError(undefined, undefined);
    }
  `);

  expect(
    diagnostics.map((diagnostic) => ({
      code: diagnostic.code,
      text: diagnosticText(diagnostic),
    })),
  ).toEqual([
    { code: 2304, text: "Cannot find name 'DisposableStack'." },
    { code: 2304, text: "Cannot find name 'AsyncDisposableStack'." },
    { code: 2304, text: "Cannot find name 'SuppressedError'." },
  ]);
});

it('accepts using and Symbol.dispose on the supported Node.js versions', () => {
  const diagnostics = typecheck(`
    export async function supported(): Promise<void> {
      const resource = {
        [Symbol.dispose](): void {},
      };
      using held = resource;
      void held;

      const asyncResource: AsyncDisposable = {
        async [Symbol.asyncDispose](): Promise<void> {},
      };
      await using heldAsync = asyncResource;
      void heldAsync;
    }
  `);

  expect(diagnostics.map((diagnostic) => diagnosticText(diagnostic))).toEqual(
    [],
  );
});
