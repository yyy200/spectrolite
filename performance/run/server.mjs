// Serves the production build under /sonogram/, with the test scripts added to the page.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { extname, normalize } from 'node:path';
import { DIST } from './paths.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
};

/**
 * `scripts` are files in this folder that run in the page before sonogram does. `worker` is code to
 * run first in sonogram's worker. `handle` gets every request, and returns true if it answered.
 * With `tls`, a key and certificate, it uses https. `dist` is the folder with the build.
 */
export async function serve({
  host = '127.0.0.1',
  port = 0,
  scripts = ['probe.js'],
  worker = '',
  handle,
  tls,
  dist = DIST,
} = {}) {
  const added = new Map();
  for (const name of scripts) added.set(`/${name}`, await readFile(new URL(name, import.meta.url)));
  const tags = scripts.map((name) => `<script src="/${name}"></script>`).join('');
  const answer = async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (await handle?.(request, response, pathname)) return;
      let body = added.get(pathname);
      let type = 'text/javascript';
      if (!body) {
        if (!pathname.startsWith('/sonogram/')) throw new Error('not found');
        const name = normalize(pathname.slice('/sonogram'.length)).replace(/\/$/, '/index.html');
        type = TYPES[extname(name)] ?? 'application/octet-stream';
        body = await readFile(dist + name);
        if (name === '/index.html') body = body.toString().replace('<head>', `<head>${tags}`);
        else if (worker && name.startsWith('/assets/worker-')) body = `${worker}\n${body}`;
      }
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      response.end(body);
    } catch {
      if (!response.headersSent) response.writeHead(404);
      response.end();
    }
  };
  const server = tls ? createSecureServer(tls, answer) : createServer(answer);
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, host, resolve);
  });
  return {
    url: `${tls ? 'https' : 'http'}://${host}:${server.address().port}/sonogram/`,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
