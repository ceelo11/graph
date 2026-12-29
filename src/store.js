import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export function openStore(file) {
  let queue = Promise.resolve();
  const read = async () => {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  };
  // Changes run one at a time and replace the file whole.
  const change = (fn) => {
    const run = queue.then(async () => {
      const next = fn(await read());
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file + '.tmp', JSON.stringify(next, null, 2));
      await rename(file + '.tmp', file);
    });
    queue = run.catch(() => {});
    return run;
  };
  const key = (p) => p.name.toLowerCase();
  return {
    all: () => queue.then(read),
    add: async (items) => {
      let added = 0;
      await change((list) => {
        const seen = new Set(list.map(key));
        const fresh = items.filter((p) => !seen.has(key(p)) && seen.add(key(p)));
        added = fresh.length;
        return [...list, ...fresh.map((p) => ({ ...p, id: randomUUID() }))];
      });
      return added;
    },
    update: (id, patch) => change((l) => l.map((p) => (p.id === id ? { ...p, ...patch, id } : p))),
    remove: (id) => change((l) => l.filter((p) => p.id !== id)),
  };
}
