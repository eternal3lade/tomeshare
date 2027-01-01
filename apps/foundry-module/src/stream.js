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
import { reconcileLanguages } from "./lotr-compat.js";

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
async function indexPack(pack) {
  const ids = new Map();
  if (!pack) return ids;
  const rows = await pack.getIndex({
    fields: ["flags.tomeshare.entryId", "flags.tomeshare.bundleId"],
  });
  for (const row of rows.values()) {
    const key = flags(row)?.entryId;
    if (!key) continue;
    // Pack boundaries distinguish remaps. Item subtypes within one pack do not.
    if (ids.has(key)) throw Error("Ambiguous pack identity " + key);
    ids.set(key, { _id: row._id, entryId: key, bundleId: flags(row).bundleId });
  }
  return ids;
}
function skillFingerprint(mapOptions) {
  const keys = Object.entries(mapOptions?.skillKeys ?? {})
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join(",");
  return digest([keys]);
}
import { enrichReview } from "./creator-review.js";
import { enrichBackgrounds } from "./enrich-background.js";
import { enrichFeatures } from "./enrich-features.js";
import { enrichGear } from "./enrich-gear.js";
import { enrichStyles } from "./creator-styles.js";
// Relations span chunks. Discard source bodies before planning and writing.
async function creatorIndex(input, signal, mapOptions) {
  const entries = [];
  for (let i = 0; i < input.chunks; i++) {
    signal?.throwIfAborted();
    const chunk = await input.read(i);
    for (const e of chunk.entries)
      if (
        [
          "feature",
          "class",
          "subclass",
          "background",
          "culture",
          "equipment",
          "journal",
        ].includes(e.kind)
      )
        entries.push(e);
  }
  const plans = {
    creatorReview: enrichReview(entries),
    creatorGear: enrichGear(entries),
    creatorFeatures: enrichFeatures(entries),
    creatorBackground: enrichBackgrounds(entries),
    creatorStyles: enrichStyles(entries),
  };
  const index = new Map();
  for (const e of entries) {
    const fields = {};
    // contentHash binds the source and mapper for replay. Compare printed
    // Item content separately, without the book-specific ID or citation.
    if (
      e.kind !== "journal" &&
      (e.kind !== "equipment" ||
        mapEntries(e, input.libraryKey, mapOptions)[0]?.documentType === "Item")
    ) {
      fields.comparisonHash = await digest({
        ...e,
        id: undefined,
        provenance: undefined,
        name: e.name.trim().toLowerCase(),
      });
    }
    if (e.tags?.includes("patron")) fields.patron = true;
    for (const [field, plan] of Object.entries(plans)) {
      const value =
        field === "creatorReview"
          ? (plan.get(e.id) ??
            plan.get(e.id + ":native") ??
            plan.get(e.id + ":culture") ??
            plan.get(e.id + ":background"))
          : plan.get(e.id);
      if (value != null) fields[field] = value;
    }
    if (Object.keys(fields).length)
      index.set(e.id, JSON.parse(JSON.stringify(fields)));
  }
  return index;
}
async function original(entry, libraryKey, mapOptions, creator) {
  const wrapper =
    entry.kind === "equipment" &&
    mapEntries(entry, libraryKey, mapOptions)[0]?.documentType === "Item"
      ? { equipmentMapping: 4, entry }
      : entry;
  const payload =
    entry.kind === "feature"
      ? { skillKeys: await skillFingerprint(mapOptions), wrapper }
      : wrapper;
  const hash = await digest(
    creator ? { payload, creator, creatorVersion: 1 } : payload,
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
  const creators = await creatorIndex(input, opts.signal, opts.mapOptions);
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
  // P27.2 follow-up: documents left untouched whose stored mapper stamp
  // differs from the running MAPPER_VERSION, surfaced in the result so a
  // stranded rendering can never hide behind a silent skip.
  const strandedDocs = [];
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
      const indexed = await indexPack(pack);
      jobs.set(type, {
        name,
        collection,
        type,
        pack,
        ids: indexed,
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
      const source = await original(
        entry,
        libraryKey,
        opts.mapOptions,
        creators.get(entry.id),
      );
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
        // P27.2 follow-up: a skipped document whose stored mapper stamp
        // differs from the running MAPPER_VERSION is stranded at an old
        // rendering. Surface it instead of reporting a silent skip.
        const stranded = plan.stale.find((s) => s.entryId === key);
        const state = checkpoint?.get(key);
        const rec = {
          key,
          job,
          i,
          id,
          live,
          baseline: flags(doc)?.baselineHash,
          feat: type === "Item" && data.type === "feat",
          refs: flags(data).references,
          targets: [],
          grants: [],
          action: id ? "update" : "create",
        };
        if (stranded && skip && skip.reason !== "unchanged")
          rec.stranded = stranded.liveMapperVersion ?? "(none)";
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
        // A protected target (live edits) is still a real, addressable
        // document: links must bind to it, not abort the import. Only a
        // target that can never yield a document is a missing reference.
        if (target && (!target.reason || target.id)) r.targets.push(target);
        else if (ref.role === "optional")
          notify("TomeShare: missing optional reference from " + r.key, "warn");
        else
          throw Error(
            "Missing required reference from " +
              r.key +
              " -> " +
              (target
                ? "present reason=" +
                  target.reason +
                  " action=" +
                  target.action +
                  " id=" +
                  (target.id ? "y" : "n")
                : "ABSENT"),
          );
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
    if (r.stranded && r.action === "protected")
      strandedDocs.push({
        entryId: r.key,
        reason: r.reason,
        collection: r.job.collection,
        liveMapperVersion: r.stranded,
      });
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
    // Stranded documents: skipped (protected) with a mapper stamp other
    // than the running MAPPER_VERSION. Live-updated through prune().
    stale: strandedDocs,
  };
  Object.defineProperty(result.actions, "stale", {
    get: () => strandedDocs.length,
    enumerable: true,
  });
  // Scope cleanup by destination AND identity. A manifest library key can
  // be shared by many selections; only explicit remaps prove retirement there.
  async function prune() {
    for (const pack of packs) {
      const type = pack.documentName;
      if (!["Item", "Actor", "JournalEntry", "RollTable"].includes(type))
        continue;
      const name = type === "Item" ? slug : `${slug}-${type.toLowerCase()}`;
      if (pack.collection !== `world.${name}`) continue;
      const job = jobs.get(type);
      const indexed = await indexPack(pack);
      for (const meta of indexed.values()) {
        const { entryId, _id } = meta;
        if (meta.bundleId !== libraryKey) continue;
        const replacement = records.get(entryId);
        if (replacement?.job.pack === pack) continue;
        if (
          !replacement &&
          (input.kind !== "bundle" || opts.partial || input.partial)
        )
          continue;
        opts.signal?.throwIfAborted();
        const doc = await pack.getDocument(_id);
        const prior = flags(doc);
        const safe =
          !pack.locked &&
          !replacement?.reason &&
          doc?.id === _id &&
          prior?.entryId === entryId &&
          prior.bundleId === libraryKey &&
          prior.baselineHash &&
          /^[a-f0-9]{64}$/.test(prior.contentHash) &&
          (await snapshot(doc)) === prior.baselineHash;
        if (!safe) {
          actions.protected++;
          if (job) job.totals.protected++;
          if (prior?.mapperVersion !== MAPPER_VERSION)
            strandedDocs.push({
              entryId,
              reason: "unsafe_to_prune",
              collection: pack.collection,
              liveMapperVersion: prior?.mapperVersion ?? "(none)",
            });
          if (!dryRun)
            notify(
              `TomeShare: ${pack.collection} preserved ${entryId} (unsafe to prune)`,
              "warn",
            );
          continue;
        }
        if (!dryRun) {
          if (replacement) {
            const current = await replacement.job.pack.getDocument(
              replacement.id,
            );
            verify(
              flags(current)?.baselineHash === replacement.live &&
                (await snapshot(current)) === replacement.live,
            );
          }
          opts.signal?.throwIfAborted();
          if (doc.delete) await doc.delete();
          else await pack.deleteAll({ _id: { $in: [_id] } });
          verify(!(await pack.getDocument(_id)));
        }
        actions.removed++;
        if (job) job.totals.removed++;
      }
    }
  }
  if (dryRun) {
    await prune();
    return result;
  }
  /* P34: pack-local folder chains (journal hierarchy). The mapper carries
     flags.tomeshare.folderPath; folders are Folder documents inside the pack
     itself (v14 compendium folders), found by name+parent, created once. */
  const folderChains = new Map();
  async function ensureFolderChain(pack, type, path) {
    const chainKey = [pack.collection, type, ...path].join("\u0000");
    const known = folderChains.get(chainKey);
    if (known) return known;
    let parent = null;
    for (const name of path) {
      const existing = [...pack.folders.values()].find(
        (f) =>
          f.name === name &&
          f.type === type &&
          (f.parent?.id ?? null) === parent,
      );
      if (existing) parent = existing.id;
      else {
        const created = await globalThis.Folder.create(
          { name, type, parent },
          { pack: pack.collection },
        );
        if (!created) throw Error(`folder chain failed at ${name}`);
        parent = created.id;
      }
    }
    folderChains.set(chainKey, parent);
    return parent;
  }

  async function persist(r, data, phase) {
    const { job, key } = r;
    job.pack ??= await createPack(
      job.name,
      job.type,
      job.restricted,
      input.title,
    );
    const pack = job.pack;
    if (job.restricted) checkAccess(pack);
    let doc = r.id ? await pack.getDocument(r.id) : null;
    if (r.id)
      verify(
        flags(doc)?.entryId === key &&
          flags(doc).baselineHash === r.baseline &&
          (await snapshot(doc)) === r.live,
      );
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
      const folderPath = flags(data).folderPath;
      if (folderPath?.length)
        data.folder = await ensureFolderChain(pack, job.type, folderPath);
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
      r.baseline = flags(doc).baselineHash;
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
        const source = await original(
          entry,
          libraryKey,
          opts.mapOptions,
          creators.get(entry.id),
        );
        for (const { data, documentType } of planImport(source, [], {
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
          if (documentType === "Item" && creators.has(entry.id))
            Object.assign(flags(data), structuredClone(creators.get(entry.id)));
          await persist(r, reconcileLanguages(data), phase);
          done++;
        }
      }
    }
  progress("verify", chunks - 1);
  for (const job of jobs.values()) {
    const indexed = await indexPack(job.pack);
    for (const r of records.values())
      if (r.job === job && !r.reason)
        verify(r.id && indexed.get(r.key)?._id === r.id);
  }
  await prune();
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
