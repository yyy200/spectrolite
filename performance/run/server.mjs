// Serves the production build under /sonogram/, with the probe added to the page.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, normalize } from 'node:path';
import { DIST } from './paths.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
};

export async function serve() {
  const probe = await readFile(new URL('probe.js', import.meta.url));
  const server = createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      let body;
      let type = 'text/javascript';
      if (pathname === '/probe.js') body = probe;
      else if (pathname.startsWith('/sonogram/')) {
        const name = normalize(pathname.slice('/sonogram'.length)).replace(/\/$/, '/index.html');
        type = TYPES[extname(name)] ?? 'application/octet-stream';
        body = await readFile(DIST + name);
        if (name === '/index.html') {
          body = body.toString().replace('<head>', '<head><script src="/probe.js"></script>');
        }
      } else throw new Error('not found');
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/sonogram/`,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
