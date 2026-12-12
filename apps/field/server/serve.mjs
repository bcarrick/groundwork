import { createServer as httpServer } from 'node:http';
import { createServer as httpsServer } from 'node:https';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fieldInbox } from './field-inbox.mjs';

const root = resolve(process.env.GW_DIST ?? 'dist');
const field = fieldInbox({ directory: resolve(process.env.GW_FIELD_DATA ?? 'field-data'), key: process.env.GW_FIELD_KEY });
const types = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.webmanifest', 'application/manifest+json'],
  ['.wasm', 'application/wasm'], ['.woff2', 'font/woff2'], ['.gz', 'application/gzip'],
]);

async function handle(request, response) {
  try {
    const route = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (await field(request, response, route)) return;
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
    if (route === '/field') { response.writeHead(308, { Location: '/field/' + new URL(request.url, 'http://localhost').search }).end(); return; }
    const entry = route === '/' ? 'index.html' : ['/field/', '/field/inbox'].includes(route) ? 'field.html' : route.replace(/^\/+/, '');
    const file = resolve(root, entry);
    if (!file.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) { response.writeHead(404).end(); return; }
    response.writeHead(200, {
      'Content-Type': types.get(extname(file)) ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': entry.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    if (request.method === 'HEAD') { response.end(); return; }
    const content = createReadStream(file);
    content.on('error', (e) => response.destroy(e));
    response.once('close', () => content.destroy());
    content.pipe(response);
  } catch {
    if (!response.headersSent) response.writeHead(400).end();
    else response.destroy();
  }
}

const { GW_TLS_CERT, GW_TLS_KEY, GW_HOST = '127.0.0.1', GW_PORT = '5180' } = process.env;
if (Boolean(GW_TLS_CERT) !== Boolean(GW_TLS_KEY)) throw new Error('Set both GW_TLS_CERT and GW_TLS_KEY to use HTTPS.');
const tls = GW_TLS_CERT && GW_TLS_KEY;
const server = tls ? httpsServer({ cert: await readFile(GW_TLS_CERT), key: await readFile(GW_TLS_KEY) }, handle) : httpServer(handle);
server.listen(Number(GW_PORT), GW_HOST, () => {
  console.log(`Landscape Logics Field is running at ${tls ? 'https' : 'http'}://${GW_HOST}:${server.address().port}/field/`);
});
