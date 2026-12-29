const NUMBERS = ['price', 'cost', 'shipping', 'shipDays', 'sold90', 'active'];
const FLAGS = ['branded', 'risky', 'fragile'];
const blank = (v) => v == null || String(v).trim() === '';

function url(v) {
  if (blank(v)) return null;
  let u;
  try { u = new URL(String(v).trim()); } catch { throw new Error(`Not a valid link: ${v}`); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error(`Not a web link: ${v}`);
  return u.href;
}

// Turns form, CSV or eBay input into a clean product. Throws on bad values.
export function clean(raw) {
  if (blank(raw?.name)) throw new Error('Every product needs a name');
  const p = { name: String(raw.name).trim().slice(0, 200) };
  for (const k of NUMBERS) {
    if (blank(raw[k])) { p[k] = null; continue; }
    const n = Number(String(raw[k]).trim().replace(/^\$/, '').replace(/,(?=\d{3}(\D|$))/g, ''));
    if (!Number.isFinite(n) || n < 0) throw new Error(`"${raw[k]}" is not a valid ${k} for ${p.name}`);
    p[k] = n;
  }
  for (const k of FLAGS) {
    if (blank(raw[k])) { p[k] = null; continue; }
    const v = String(raw[k]).trim().toLowerCase();
    if (['yes', 'true', '1'].includes(v)) p[k] = true;
    else if (['no', 'false', '0'].includes(v)) p[k] = false;
    else throw new Error(`"${raw[k]}" should be yes or no (${k}, ${p.name})`);
  }
  const type = blank(raw.supplierType) ? null : String(raw.supplierType).trim().toLowerCase();
  if (type && !['wholesale', 'retail'].includes(type)) throw new Error(`supplierType must be wholesale or retail (${p.name})`);
  p.supplierType = type;
  p.supplierUrl = url(raw.supplierUrl);
  p.ebayUrl = url(raw.ebayUrl);
  p.notes = blank(raw.notes) ? '' : String(raw.notes).trim().slice(0, 2000);
  return p;
}

export function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (quoted) throw new Error('The CSV has an unclosed quote');
  rows.at(-1).push(cell);
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) throw new Error('The CSV is empty');
  const keys = head.map((h) => h.trim());
  if (!keys.includes('name')) throw new Error('The CSV needs a "name" column');
  return body.map((r) => clean(Object.fromEntries(keys.map((k, i) => [k, r[i]]))));
}
