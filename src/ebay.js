const API = 'https://api.ebay.com';
const DAY = 86400000;

export function median(list) {
  if (!list.length) return null;
  const a = [...list].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// Average sales pace of one listing over its life, expressed per 90 days.
export function pace90(sold, created, now = Date.now()) {
  const t = Date.parse(created);
  if (!Number.isFinite(sold) || Number.isNaN(t)) return null;
  return Math.round((sold * 90) / Math.max((now - t) / DAY, 90));
}

export function ebayClient({ id, secret, fetch: f = globalThis.fetch }) {
  let token, expires = 0, authPromise;
  async function auth() {
    if (!id || !secret) throw new Error('eBay is not connected. Add EBAY_CLIENT_ID and EBAY_CLIENT_SECRET to .env');
    if (token && Date.now() < expires) return token;
    if (!authPromise) {
      authPromise = (async () => {
        const res = await f(`${API}/identity/v1/oauth2/token`, {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
          },
          body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
        });
        if (!res.ok) throw new Error(`eBay sign-in failed (${res.status}). Check your keys`);
        const j = await res.json();
        token = j.access_token;
        expires = Date.now() + (j.expires_in - 60) * 1000;
        return token;
      })().finally(() => { authPromise = null; });
    }
    return authPromise;
  }
  async function get(path) {
    const res = await f(API + path, {
      signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${await auth()}`, 'x-ebay-c-marketplace-id': 'EBAY_US' },
    });
    if (!res.ok) throw new Error(`eBay request failed (${res.status})`);
    return res.json();
  }
  const search = (q, limit) => get('/buy/browse/v1/item_summary/search?' + new URLSearchParams({
    q, limit, filter: 'conditions:{NEW},buyingOptions:{FIXED_PRICE}',
  }));

  return {
    // Listings for a keyword, fastest-selling first.
    async discover(q) {
      const items = (await search(q, 20)).itemSummaries ?? [];
      const found = await Promise.allSettled(items.map(async (i) => {
        const d = await get(`/buy/browse/v1/item/${encodeURIComponent(i.itemId)}`);
        const sold = d.estimatedAvailabilities?.[0]?.estimatedSoldQuantity;
        const sold90 = pace90(sold, d.itemCreationDate ?? i.itemCreationDate);
        return {
          name: i.title, price: i.price?.value, ebayUrl: i.itemWebUrl, sold90,
          notes: sold90 == null ? '' : `Units sold is an estimate from one eBay listing (${sold} sold over its life). Confirm with Product Research in Seller Hub.`,
        };
      }));
      const ok = found.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      if (items.length && !ok.length) throw found[0].reason;
      return ok.sort((a, b) => (b.sold90 ?? -1) - (a.sold90 ?? -1));
    },
    // Competition and typical price for one product.
    async market(q) {
      const r = await search(q, 50);
      const prices = (r.itemSummaries ?? []).map((i) => Number(i.price?.value)).filter(Number.isFinite);
      return { active: r.total ?? 0, medianPrice: median(prices) };
    },
  };
}
