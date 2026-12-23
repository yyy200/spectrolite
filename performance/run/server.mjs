// Serves the production build under /spectrolite/, with the test scripts added to the page.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { extname, normalize } from 'node:path';
import { DIST, ROOT } from './paths.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
};

const SWAP = "export * from '/js/core.js'; export { default } from '/js/core.js';";

/**
 * `scripts` are files in this folder that run in the page before spectrolite does. `worker` is code to
 * run first in spectrolite's worker. `handle` gets every request, and returns true if it answered.
 * With `js`, spectrolite gets the JavaScript version in performance/js instead of its Wasm module. It can
 * be a function, which is asked for every request.
 * With `tls`, a key and certificate, it uses https. `dist` is the folder with the build.
 */
export async function serve({
  host = '127.0.0.1',
  port = 0,
  scripts = ['probe.js'],
  worker = '',
  handle,
  js = false,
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
        const swap = typeof js === 'function' ? js() : js;
        const folder = swap && pathname.startsWith('/js/') ? '/js' : '/spectrolite';
        if (!pathname.startsWith(`${folder}/`)) throw new Error('not found');
        const name = normalize(pathname.slice(folder.length)).replace(/\/$/, '/index.html');
        type = TYPES[extname(name)] ?? 'application/octet-stream';
        if (swap && /^\/assets\/spectrogram_core-.*\.js$/.test(name)) body = SWAP;
        else body = await readFile((folder === '/js' ? `${ROOT}performance/js` : dist) + name);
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
    url: `${tls ? 'https' : 'http'}://${host}:${server.address().port}/spectrolite/`,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
