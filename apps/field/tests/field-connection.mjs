import { createServer, request } from 'node:http';
import { once } from 'node:events';

// Simulate losing the backend connection without disabling browser-internal traffic.
// Playwright WebKit's offline switch can fail navigations ahead of the service worker.
export async function connectionTo(server) {
  let connected = true;
  const upstream = new URL(server);
  if (upstream.protocol !== 'http:') throw new Error('Browser regression checks expect a local HTTP test server.');
  const hop = createServer((req, res) => {
    if (!connected) { res.destroy(); return; }
    const headers = { ...req.headers, host: upstream.host };
    const out = request(new URL(req.url, upstream), { method: req.method, headers }, (reply) => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    out.on('error', () => res.destroy());
    req.pipe(out);
  });
  hop.listen(0, '127.0.0.1');
  await once(hop, 'listening');
  const origin = `http://127.0.0.1:${hop.address().port}`;
  return {
    origin,
    async online(page, value) {
      connected = value;
      await page.evaluate((online) => {
        sessionStorage.setItem('field-test-online', String(online));
        dispatchEvent(new Event(online ? 'online' : 'offline'));
      }, value);
    },
    async install(context) {
      await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', {
        configurable: true,
        get: () => sessionStorage.getItem('field-test-online') !== 'false',
      }));
    },
    close() { hop.closeAllConnections(); hop.close(); },
  };
}
