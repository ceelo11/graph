import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { clean, parseCsv } from './product.js';
import { rank } from './score.js';
import { openStore } from './store.js';
import { ebayClient } from './ebay.js';

const PAGE = new URL('../public/index.html', import.meta.url);

async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('Expected JSON');
  let text = '';
  req.setEncoding('utf8');
  for await (const c of req) { text += c; if (text.length > 2e6) throw new Error('Too much data'); }
  return JSON.parse(text);
}

export function app({ store, ebay, connected }) {
  return createServer(async (req, res) => {
    const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    try {
      // Private to this computer: refuse other hostnames pointed at it.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'Local use only' });
      const { pathname } = new URL(req.url, 'http://localhost');
      const route = `${req.method} ${pathname}`;
      const id = pathname.match(/^\/api\/products\/([\w-]+)(\/check)?$/);

      if (route === 'GET /') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(await readFile(PAGE));
      }
      if (route === 'GET /api/products') return send(200, { connected, products: rank(await store.all()) });
      if (route === 'POST /api/products') return send(200, { added: await store.add([clean(await body(req))]) });
      if (route === 'POST /api/import') return send(200, { added: await store.add(parseCsv((await body(req)).csv ?? '')) });
      if (route === 'POST /api/discover') {
        const q = String((await body(req)).q ?? '').trim();
        if (!q) throw new Error('Type a niche or product to search for');
        return send(200, { added: await store.add((await ebay.discover(q)).map(clean)) });
      }
      if (id) {
        const found = (await store.all()).find((p) => p.id === id[1]);
        if (!found) return send(404, { error: 'Product not found' });
        if (id[2] && req.method === 'POST') {
          await body(req);
          const m = await ebay.market(found.name);
          await store.update(found.id, { active: m.active, price: found.price ?? m.medianPrice });
          return send(200, m);
        }
        if (!id[2] && req.method === 'PUT') { await store.update(found.id, clean(await body(req))); return send(200, {}); }
        if (!id[2] && req.method === 'DELETE') { await store.remove(found.id); return send(200, {}); }
      }
      send(404, { error: 'Not found' });
    } catch (e) { send(400, { error: e.message }); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { EBAY_CLIENT_ID: id, EBAY_CLIENT_SECRET: secret, PORT = 3000 } = process.env;
  const store = openStore(fileURLToPath(new URL('../data/products.json', import.meta.url)));
  app({ store, ebay: ebayClient({ id, secret }), connected: Boolean(id && secret) })
    .listen(PORT, '127.0.0.1', () => console.log(`Open http://localhost:${PORT}`));
}
