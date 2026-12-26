// The header commits a dense prefix of numbered slots. Under withWriter,
// appends publish the count last; replacements need only one atomic write.
export function openCheckpoint(
  { world, library, destination, manifestDigest, mapper },
  storage = globalThis.localStorage,
) {
  const key = `tomeshare:checkpoint:${JSON.stringify([world, destination])}`;
  const binding = JSON.stringify([library, manifestDigest, mapper]);
  const memory = new Map();
  const read = (k) => (storage ? storage.getItem(k) : memory.get(k));
  const write = (k, v) => (storage ? storage.setItem(k, v) : memory.set(k, v));
  const remove = (k) => (storage ? storage.removeItem(k) : memory.delete(k));
  const slot = (i) => `${key}:${i}`;
  let header;
  let index = new Map();
  let legacy;

  function entry(i) {
    const row = JSON.parse(read(slot(i)) ?? "null");
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string")
      throw new Error("Invalid checkpoint entry");
    return row;
  }

  function cleanup(count) {
    for (let i = 0; i < count; i++) remove(slot(i));
    remove(key);
  }

  function refresh() {
    const raw = read(key);
    if (raw === header) return;
    const next = new Map();
    const saved = raw == null ? undefined : JSON.parse(raw);
    if (raw != null) {
      if (saved?.binding !== binding)
        throw new Error("Stale checkpoint for this world and destination");
      if (saved.version === 2) {
        if (!Number.isSafeInteger(saved.count) || saved.count < 1)
          throw new Error("Invalid checkpoint count");
        if (saved.finished === true) {
          cleanup(saved.count);
          return refresh();
        }
        if (
          typeof saved.revision !== "string" ||
          Object.hasOwn(saved, "records")
        )
          throw new Error("Invalid checkpoint header");
        for (let i = 0; i < saved.count; i++) {
          const [id] = entry(i);
          if (next.has(id)) throw new Error("Duplicate checkpoint entry");
          next.set(id, i);
        }
      } else if (
        saved.version !== undefined ||
        !saved.records ||
        typeof saved.records !== "object" ||
        Array.isArray(saved.records)
      ) {
        throw new Error("Invalid checkpoint records");
      }
    }
    index = next;
    legacy = saved?.records;
    header = raw;
  }

  refresh();
  return {
    get(entryId) {
      refresh();
      const id = String(entryId);
      if (legacy && Object.hasOwn(legacy, id))
        return structuredClone(legacy[id]);
      if (!index.has(id)) return undefined;
      const [stored, record] = entry(index.get(id));
      if (stored !== id) throw new Error("Invalid checkpoint entry");
      return record;
    },
    set(entryId, record) {
      refresh();
      const id = String(entryId);
      if (index.has(id)) {
        const i = index.get(id);
        if (entry(i)[0] !== id) throw new Error("Invalid checkpoint entry");
        write(slot(i), JSON.stringify([id, record]));
        return;
      }

      // Stage legacy records only on the first mutation. Until publication
      // the original snapshot (or absence of a binding) remains authoritative.
      const rows = legacy
        ? Object.entries({ ...legacy, [id]: record })
        : [[id, record]];
      let count = index.size;
      try {
        for (const row of rows) {
          write(slot(count), JSON.stringify(row));
          count++;
        }
        // A restarted checkpoint may have the same count but different IDs.
        const revision = globalThis.crypto
          .getRandomValues(new Uint32Array(3))
          .join("-");
        const raw = JSON.stringify({ version: 2, binding, count, revision });
        write(key, raw);
        header = raw;
      } catch (error) {
        while (count > index.size) remove(slot(--count));
        throw error;
      }
      for (const [name] of rows) index.set(name, index.size);
      legacy = undefined;
    },
    finish() {
      refresh();
      if (header == null) return;
      // Commit completion before deleting slots so interrupted cleanup retries.
      if (index.size)
        write(
          key,
          JSON.stringify({
            version: 2,
            binding,
            count: index.size,
            finished: true,
          }),
        );
      cleanup(index.size);
    },
  };
}

// Web Locks coordinate same-origin tabs, not different browsers or machines.
const writers = new Set();

export async function withWriter(world, fn) {
  const name = `tomeshare:writer:${world}`;
  const busy = "An import writer is already active for this world";
  if (writers.has(name)) throw new Error(busy);
  writers.add(name);
  try {
    const locks = globalThis.navigator?.locks;
    if (!locks?.request) return await fn();
    return await locks.request(name, { ifAvailable: true }, (lock) => {
      if (!lock) throw new Error(busy);
      return fn();
    });
  } finally {
    writers.delete(name);
  }
}
