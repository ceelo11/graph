import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { profit, score, rank } from '../src/score.js';
import { clean, parseCsv } from '../src/product.js';
import { ebayClient, median, pace90 } from '../src/ebay.js';
import { openStore } from '../src/store.js';
import { app } from '../src/server.js';

const good = { name: 'Rack', price: 30, cost: 10, shipping: 4, shipDays: 4, sold90: 200, active: 150, supplierType: 'wholesale', branded: false, risky: false, fragile: false };

test('profit charges eBay fees on the tax-inclusive total', () => {
  const m = profit(good); // 32.40 * 13.6% + 0.40 = 4.81; returns 0.90
  assert.equal(m.fees, 4.81); assert.equal(m.returns, 0.9); assert.equal(m.net, 10.29);
  assert.equal(profit({ ...good, cost: null }), null);
});
test('a complete strong product is worth testing', () => assert.equal(score(good).verdict, 'test'));
test('hard rejects always skip', () => {
  for (const bad of [{ supplierType: 'retail' }, { branded: true }, { risky: true }, { fragile: true }, { cost: 22 }, { shipDays: 14 }])
    assert.equal(score({ ...good, ...bad }).verdict, 'skip', JSON.stringify(bad));
});
test('any unknown prevents a test verdict', () => {
  for (const k of Object.keys(good).filter((k) => k !== 'name')) {
    const r = score({ ...good, [k]: null });
    assert.equal(r.verdict, 'watch', k); assert.equal(r.unknowns.length, 1, k);
  }
  assert.equal(score({ name: 'x' }).score, null);
});
test('rank puts test before watch before skip', () => {
  const r = rank([{ ...good, branded: true }, { ...good, cost: null }, good]);
  assert.deepEqual(r.map((p) => p.result.verdict), ['test', 'watch', 'skip']);
});
test('clean handles money, blanks, zero and bad input', () => {
  const p = clean({ name: ' A ', price: '$1,299.50', cost: '', shipping: '0', branded: 'No' });
  assert.deepEqual([p.name, p.price, p.cost, p.shipping, p.branded, p.risky], ['A', 1299.5, null, 0, false, null]);
  for (const bad of [{ price: 'abc' }, { price: -1 }, { price: '12,50' }, { branded: 'maybe' }, { supplierUrl: 'javascript:alert(1)' }, { name: '' }])
    assert.throws(() => clean({ name: 'A', ...bad }), undefined, JSON.stringify(bad));
});
test('csv handles quotes, BOM and CRLF', () => {
  const r = parseCsv('\uFEFFname,price\r\n"Rack, ""large""",20\r\n\r\nHook,5');
  assert.deepEqual(r.map((p) => [p.name, p.price]), [['Rack, "large"', 20], ['Hook', 5]]);
  assert.throws(() => parseCsv('price\n3'), /name/);
});
test('pace and median', () => {
  const now = Date.parse('2026-12-29');
  assert.equal(pace90(400, '2025-12-29', now), 99);
  assert.equal(pace90(10, '2026-12-01', now), 10); // new listing is not inflated
  assert.equal(pace90(undefined, '2026-12-01', now), null);
  assert.equal(median([3, 1, 2, 10]), 2.5); assert.equal(median([]), null);
});

const reply = (j, ok = true, status = 200) => ({ ok, status, json: async () => j });
const fake = async (u) => {
  if (u.includes('oauth2')) return reply({ access_token: 't', expires_in: 7200 });
  if (u.includes('/item/')) return u.endsWith('slow') ? reply({ estimatedAvailabilities: [{ estimatedSoldQuantity: 5 }], itemCreationDate: new Date().toISOString() })
    : u.endsWith('gone') ? reply({}, false, 404) : reply({ estimatedAvailabilities: [{ estimatedSoldQuantity: 50 }], itemCreationDate: new Date().toISOString() });
  return reply({ total: 420, itemSummaries: ['slow', 'fast', 'gone'].map((itemId, i) => ({ itemId, title: itemId, price: { value: String(10 + i) }, itemWebUrl: 'https://www.ebay.com/itm/1' })) });
};
test('discover sorts by pace and survives an ended listing', async () => {
  const c = ebayClient({ id: 'a', secret: 'b', fetch: fake });
  assert.deepEqual((await c.discover('x')).map((p) => p.name), ['fast', 'slow']);
  await assert.rejects(ebayClient({}).discover('x'), /not connected/);
});
test('concurrent eBay requests share one token exchange', async () => {
  let authCalls = 0;
  const concurrentFetch = async (u) => {
    if (u.includes('oauth2')) {
      authCalls++;
      await new Promise((r) => setTimeout(r, 10));
      return reply({ access_token: 'shared', expires_in: 7200 });
    }
    if (u.includes('/item/')) return reply({ estimatedAvailabilities: [] });
    return reply({ itemSummaries: [{ itemId: '1', title: 'One', price: { value: '10' } }] });
  };
  const c = ebayClient({ id: 'a', secret: 'b', fetch: concurrentFetch });
  await Promise.all([c.discover('one'), c.discover('two')]);
  assert.equal(authCalls, 1);
});
test('server: add, search, check, edit, delete', async (t) => {
  const store = openStore(join(await mkdtemp(join(tmpdir(), 'finder-')), 'd', 'p.json'));
  const s = app({ store, ebay: ebayClient({ id: 'a', secret: 'b', fetch: fake }), connected: true });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  const call = async (method, path, data) => {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/api/${path}`, { method, headers: { 'content-type': 'application/json' }, body: data && JSON.stringify(data) });
    return { status: r.status, ...(await r.json()) };
  };
  assert.equal((await call('POST', 'discover', { q: 'x' })).added, 2);
  assert.equal((await call('POST', 'discover', { q: 'x' })).added, 0);
  assert.equal((await call('POST', 'products', { name: '' })).status, 400);
  await call('POST', 'products', { name: 'Rack' });
  let p = (await call('GET', 'products')).products.find((x) => x.name === 'Rack');
  await call('POST', `products/${p.id}/check`, {});
  p = (await call('GET', 'products')).products.find((x) => x.name === 'Rack');
  assert.deepEqual([p.active, p.price], [420, 11]);
  await call('PUT', `products/${p.id}`, good);
  assert.equal((await call('GET', 'products')).products[0].result.verdict, 'test');
  await call('DELETE', `products/${p.id}`);
  assert.equal((await call('GET', 'products')).products.length, 2);
});
