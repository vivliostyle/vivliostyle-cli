import path from 'node:path';

import { fs as memfs } from 'memfs';
import { lookup as mime } from 'mime-types';
import { vi } from 'vitest';

// Serves the in-memory filesystem for every origin
vi.stubGlobal('fetch', async (input: string) => {
  const { pathname } = new URL(input);
  const filePath = decodeURIComponent(
    path.posix.extname(pathname)
      ? pathname
      : path.posix.join(pathname, 'index.html'),
  );
  if (!memfs.existsSync(filePath)) {
    return new Response('Not Found', { status: 404 });
  }
  const body = await memfs.promises.readFile(filePath);
  return new Response(new Uint8Array(body as Buffer), {
    headers: { 'content-type': mime(filePath) || 'text/html' },
  });
});
