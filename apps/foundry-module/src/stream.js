import {
  checkAccess,
  organize,
  linked,
  verify,
  verifyTable,
} from "./references.js";
import { visit } from "./advancement-links.js";
import { digest, snapshot, stamp, bindChildren } from "./revisions.js";
import {
  mapEntries,
  planImport,
  MAPPER_VERSION,
} from "@tomeshare/foundry-adapter";
import { openCheckpoint } from "./checkpoint.js";

const flags = (d) => d?.flags?.tomeshare;
// Link projection only. Preserve existing baseline semantics on replay.
function linkProjection(raw) {
  const obj = structuredClone(raw);
  const stats = obj.pages[0]._stats;
  if (stats) {
    delete stats.modifiedTime;
    if (!Object.keys(stats).length) delete obj.pages[0]._stats;
  }
  return snapshot({ toObject: () => obj });
}
const counts = () => ({
  create: 0,
  update: 0,
  unchanged: 0,
  protected: 0,
  removed: 0,
});
async function indexPack(pack, type) {
  const ids = new Map(),
    all = [];
  if (!pack) return { ids, all };
  const rows = await pack.getIndex({
    fields: ["flags.tomeshare.entryId", "flags.tomeshare.bundleId", "type"],
  });
  for (const row of rows.values()) {
    const key = flags(row)?.entryId;
    if (!key) continue;
    const meta = {
      _id: row._id,
      entryId: key,
      bundleId: flags(row).bundleId,
      type: row.type,
    };
    all.push(meta);
    // Two documents may share an entryId when a remapping changed the
    // document type (gear: JournalEntry → Item): the old page keeps the
    // flag until it is pruned below. The plan follows the document whose
    // type matches this pack; only same-type siblings are a real ambiguity.
    const prior = ids.get(key);
    if (!prior) ids.set(key, meta);
    else if (type && prior.type !== type && meta.type === type)
      ids.set(key, meta);
    else if (prior.type === meta.type)
      throw Error("Ambiguous pack identity " + key);
  }
  return { ids, all };
}
function skillFingerprint(mapOptions) {
  const keys = Object.entries(mapOptions?.skillKeys ?? {})
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
  return digest([keys]);
}
async function original(entry, libraryKey, mapOptions) {
  const wrapper =
    entry.kind === "equipment" &&
    mapEntries(entry, libraryKey, mapOptions)[0]?.documentType === "Item"
      ? { equipmentMapping: 4, entry }
      : entry;
  const hash = await digest(
    entry.kind === "feature"
      ? { skillKeys: await skillFingerprint(mapOptions), wrapper }
      : wrapper,
  );
  return {
    bundleId: libraryKey,
    entries: [entry],
    hashes: new Map([[entry.id, hash]]),
  };
}
// Retain only identities, hashes and edges between passes, never source bodies.
export async function streamImport(
  input,
  slug,
  opts,
  { notify, getDocumentClass, createPack },
) {
  const { libraryKey, manifestDigest, chunks, entries } = input;
  const dryRun = Boolean(opts.dryRun);
  const checkpoint = dryRun
    ? null
    : openCheckpoint({
        world: game.world?.id ?? "test",
        library: libraryKey,
        destination: slug,
        manifestDigest,
        mapper: MAPPER_VERSION,
      });
  const jobs = new Map(),
    records = new Map(),
    byKind = {},
    actions = counts();
  const packs = game.packs.filter((p) => p.metadata.packageType === "world");
  const phases = new Map();
  // Validation counts source entries. Writes count mapped documents plus link passes.
  let completed = 0,
    validated = 0,
    units = 0,
    done = 0;
  function progress(phase, chunk) {
    const percent =
      phase === "validate"
        ? Math.floor((25 * validated) / Math.max(1, entries))
        : phase === "verify"
          ? 99
          : 25 + Math.floor((73 * done) / Math.max(1, units));
    opts.onProgress?.({ phase, chunk, completed, entries, chunks, percent });
    opts.signal?.throwIfAborted();
  }
  async function destination(type, entry) {
    if (!jobs.has(type)) {
      const name = type === "Item" ? slug : `${slug}-${type.toLowerCase()}`,
        collection = `world.${name}`;
      const pack = packs.find((p) => p.collection === collection);
      if (pack && (pack.documentName !== type || pack.locked))
        throw Error(`${collection} is locked or has the wrong document type`);
      const indexed = await indexPack(pack, type);
      jobs.set(type, {
        name,
        collection,
        type,
        pack,
        ids: indexed.ids,
        DocumentClass: await getDocumentClass(type),
        totals: counts(),
        restricted: ["JournalEntry", "RollTable"].includes(type),
      });
    }
    const job = jobs.get(type);
    job.restricted ||= entry.tags.includes("gm-only");
    if (job.pack && job.restricted) checkAccess(job.pack);
    return job;
  }
  for (let i = 0; i < chunks; i++) {
    progress("validate", i);
    const chunk = await input.read(i);
    for (const entry of chunk.entries) {
      progress("validate", i);
      validated++;
      byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
      const source = await original(entry, libraryKey, opts.mapOptions);
      const payloads = planImport(source, [], {
        mapOptions: opts.mapOptions,
      }).create;
      if (!payloads.length) throw Error("unsupported entry kind");
      for (const { documentType: type, data } of payloads) {
        const job = await destination(type, entry),
          key = flags(data).entryId,
          id = job.ids.get(key)?._id;
        if (records.has(key)) throw Error("duplicate entry id");
        const doc = id ? await job.pack.getDocument(id) : null;
        if (id) verify(flags(doc)?.entryId === key);
        const live = doc ? await snapshot(doc) : null;
        const prior = doc
          ? [{ _id: id, flags: doc.flags, liveHash: live }]
          : [];
        const plan = planImport(source, prior, {
          documentType: type,
          mapOptions: opts.mapOptions,
        });
        const skip = plan.skip.find((s) => s.entryId === key);
        const state = checkpoint?.get(key);
        const rec = {
          key,
          job,
          i,
          id,
          live,
          feat: type === "Item" && data.type === "feat",
          refs: flags(data).references,
          targets: [],
          grants: [],
          action: id ? "update" : "create",
        };
        if (skip?.reason === "unchanged") rec.action = "unchanged";
        else if (skip) {
          if (
            skip.reason === "no_baseline" &&
            state?.id === id &&
            ((state?.hash === live &&
              ["written", "linked", "linking"].includes(state.phase)) ||
              (rec.refs &&
                state?.phase === "linking" &&
                state.expectedHash ===
                  (await linkProjection(doc.toObject())))) &&
            flags(doc).contentHash === flags(data).contentHash
          ) {
            rec.resume = state.phase;
          } else rec.reason = skip.reason;
        }
        if (doc && rec.action === "update" && !bindChildren(doc, data))
          rec.reason = "embedded_change";
        if (rec.reason) rec.action = "protected";
        if (rec.action === "create")
          new job.DocumentClass(structuredClone(data));
        if (rec.refs && rec.action === "unchanged") {
          const saved = doc.toObject().pages[0].text.content,
            base = linked(data, []);
          rec.suffix = saved.startsWith(base)
            ? await digest(saved.slice(base.length))
            : null;
        }
        visit(data, (k) => {
          rec.grants.push(k);
        });
        records.set(key, rec);
      }
    }
  }
  for (const r of records.values()) {
    if (!r.reason) {
      for (const key of r.grants) {
        const target = records.get(key);
        if (!target?.feat || target.reason || target.job !== r.job)
          throw Error("Unresolved advancement target: " + key);
        if (!target.id && r.action === "unchanged") r.action = "update";
      }
      for (const ref of r.refs ?? []) {
        const target = records.get(ref.target);
        if (target && !target.reason) r.targets.push(target);
        else if (ref.role === "optional")
          notify("TomeShare: missing optional reference from " + r.key, "warn");
        else throw Error("Missing required reference from " + r.key);
      }
      if (
        r.refs &&
        r.action === "unchanged" &&
        (r.targets.some((t) => !t.id) ||
          r.suffix !==
            (await digest(
              linked({ pages: [{ text: { content: "" } }] }, r.targets),
            )))
      )
        r.action = "update";
    }
    actions[r.action]++;
    r.job.totals[r.action]++;
    if (r.reason && !dryRun)
      notify(
        `TomeShare: ${r.job.collection} preserved ${r.key} (${r.reason})`,
        "warn",
      );
    if (["unchanged", "protected"].includes(r.action)) continue;
    for (const phase of [
      r.feat ? "features" : "write",
      ...(r.refs ? ["link"] : []),
    ]) {
      units++;
      if (!phases.has(phase)) phases.set(phase, new Set());
      phases.get(phase).add(r.i);
    }
  }
  const result = {
    ok: true,
    dryRun,
    source: input.kind,
    title: String(input.title || libraryKey),
    chunks,
    libraryKey,
    entries,
    byKind,
    targets: [...jobs.values()].map((j) => j.collection),
    actions,
  };
  if (dryRun) {
    const count = (job) => {
      // An entry this bundle still plans keeps its document (indexed by
      // entryId); everything else this bundle wrote is stale output —
      // including old documents whose entry was remapped to another
      // pack, which share the entryId flag but not this job.
      const keep = new Set(
        [...records.values()].filter((r) => r.job === job).map((r) => r.key),
      );
      return [...job.ids.entries()].filter(
        ([key, meta]) => !keep.has(key) && meta.bundleId === libraryKey,
      ).length;
    };
    for (const job of jobs.values()) job.totals.removed += count(job);
    actions.removed += [...jobs.values()].reduce((n, j) => n + count(j), 0);
    return result;
  }
  async function persist(r, data, phase) {
    const { job, key } = r;
    job.pack ??= await createPack(job.name, job.type, job.restricted);
    const pack = job.pack;
    if (job.restricted) checkAccess(pack);
    let doc = r.id ? await pack.getDocument(r.id) : null;
    if (r.id)
      verify(flags(doc)?.entryId === key && (await snapshot(doc)) === r.live);
    function mark(phase) {
      checkpoint.set(key, { phase, id: r.id, hash: r.live });
    }
    if (phase !== "link" && !r.resume) {
      if (doc) verify(bindChildren(doc, data));
      visit(data, (k) => {
        const target = records.get(k);
        verify(target.id);
        return `Compendium.${job.collection}.Item.${target.id}`;
      });
      mark("planned");
      await organize(pack, {
        type: job.type,
        collection: job.collection,
        plan: { create: [{ data }], update: [] },
      });
      const saved = doc
        ? await doc.update(structuredClone(data))
        : await pack.importDocument(
            new job.DocumentClass(structuredClone(data)),
            { clearSort: false, clearFolder: false },
          );
      verify(
        saved?.id &&
          (!r.id || r.id === saved.id) &&
          flags(saved)?.entryId === key,
      );
      r.id = saved.id;
      doc = await pack.getDocument(r.id);
      verify(
        flags(doc)?.entryId === key &&
          flags(doc).contentHash === flags(data).contentHash &&
          flags(doc).baselineHash == null &&
          (await snapshot(doc)) === (await snapshot(saved)),
      );
      r.live = await snapshot(doc);
      mark("written");
      if (r.refs) {
        const saved = doc.toObject();
        verify(
          saved.sort === data.sort &&
            (!data.folder || saved.folder === data.folder),
        );
      }
    }
    if (r.refs && phase !== "link") return;
    if (data.results) {
      verify(bindChildren(doc, data));
      verifyTable(doc, data);
    }
    if (r.refs) {
      const saved = structuredClone(doc.toObject()),
        page = saved.pages[0];
      verify(page._id && r.targets.every((t) => t.id));
      const expected = linked(data, r.targets);
      if (r.resume !== "linked" && page.text.content !== expected) {
        verify(page.text.content === linked(data, []));
        page.text.content = expected;
        const expectedHash = await linkProjection(saved);
        checkpoint.set(key, {
          phase: "linking",
          id: r.id,
          hash: r.live,
          expectedHash,
        });
        await doc.update({ pages: saved.pages });
        doc = await pack.getDocument(r.id);
        verify((await linkProjection(doc.toObject())) === expectedHash);
      }
      const after = doc.toObject();
      verify(
        after.pages[0]._id === page._id &&
          after.pages[0].text.content === expected &&
          (await digest(flags(after).references)) ===
            (await digest(flags(data).references)),
      );
    }
    r.live = await snapshot(doc);
    mark("linked");
    await stamp(doc, flags(data));
    mark("baseline-stamped");
    const final = await pack.getDocument(r.id);
    verify(
      flags(final)?.baselineHash === r.live &&
        (await snapshot(final)) === r.live,
    );
    mark("verified");
    completed++;
  }
  for (const phase of ["features", "write", "link"])
    for (const i of phases.get(phase) ?? []) {
      progress(phase, i);
      const chunk = await input.read(i);
      for (const entry of chunk.entries) {
        const source = await original(entry, libraryKey, opts.mapOptions);
        for (const { data } of planImport(source, [], {
          mapOptions: opts.mapOptions,
        }).create) {
          const r = records.get(flags(data).entryId);
          if (
            r.reason ||
            r.action === "unchanged" ||
            (phase === "link" ? !r.refs : r.feat !== (phase === "features"))
          )
            continue;
          progress(phase, i);
          await persist(r, data, phase);
          done++;
        }
      }
    }
  progress("verify", chunks - 1);
  for (const job of jobs.values()) {
    const indexed = await indexPack(job.pack, job.type);
    for (const r of records.values())
      if (r.job === job && !r.reason)
        verify(r.id && indexed.ids.get(r.key)?._id === r.id);
    // Prune stale output: documents this bundle wrote in an earlier mapping
    // version that the current plan no longer produces — e.g. gear remapped
    // from a JournalEntry page to an Item keeps its entryId flag on the old
    // page, so protection keys on the planned entryId (any pack), not on
    // document _id. Foreign bundles are never touched. Protected entries
    // keep their existing document untouched as well.
    const keep = new Set([...records.values()].map((r) => r.key));
    const stale = indexed.all
      .filter((meta) => meta.bundleId === libraryKey && !keep.has(meta.entryId))
      .map((meta) => meta._id);
    if (stale.length) {
      await job.pack.deleteAll({ _id: { $in: stale } });
      actions.removed += stale.length;
      job.totals.removed += stale.length;
      notify(
        `TomeShare: removed ${stale.length} stale ${job.collection} document(s) no longer produced by the bundle`,
        "warn",
      );
    }
    // Orphan packs: a pack this bundle created for a document type an
    // earlier mapping used (gear: journal page → Item) is not part of the
    // current plan, so it is only reachable by name. Same identity rule.
    const planned = new Set([...jobs.values()].map((j) => j.collection));
    const ownName = (collection) => {
      const name = collection.replace(/^world\./, "");
      return (
        name === slug ||
        ["Actor", "JournalEntry", "RollTable"].some(
          (t) => name === `${slug}-${t.toLowerCase()}`,
        )
      );
    };
    for (const pack of packs) {
      if (planned.has(pack.collection) || !ownName(pack.collection)) continue;
      const indexed = await indexPack(pack, pack.documentName);
      const stale = indexed.all
        .filter((meta) => meta.bundleId === libraryKey)
        .map((meta) => meta._id);
      if (stale.length) {
        await pack.deleteAll({ _id: { $in: stale } });
        actions.removed += stale.length;
        notify(
          `TomeShare: removed ${stale.length} stale ${pack.collection} document(s) from a pack no longer used by the bundle`,
          "warn",
        );
      }
    }
  }
  checkpoint.finish();
  opts.onProgress?.({
    phase: "done",
    chunk: chunks - 1,
    completed,
    entries,
    chunks,
    percent: 100,
  });
  for (const { collection, totals: n } of jobs.values())
    notify(
      `TomeShare: ${collection} → created ${n.create}, updated ${n.update}, skipped ${n.unchanged + n.protected} (protected ${n.protected})${n.removed ? `, removed ${n.removed}` : ""}`,
    );
  return result;
}
