import test from "node:test";
import assert from "node:assert/strict";
import { audit, normalize, hash } from "./p20-proof-lib.mjs";
const unit = {
  synthetic: true,
  key: "a",
  family: "virtue",
  kind: "feature",
  name: "Sky Spark",
};
const entry = {
  id: "a1",
  kind: "feature",
  tags: ["virtue"],
  name: "SKY SPARK",
};
test("one-to-one family match, no credit for unrelated features or journals", () => {
  assert.equal(audit([unit], [entry]).matched, 1);
  assert.equal(
    audit([unit], [{ ...entry, tags: ["craft"] }]).gaps[0].issue,
    "wrong-kind/tag",
  );
  assert.equal(audit([unit], [{ ...entry, kind: "journal" }]).matched, 0);
  assert.equal(
    audit([unit], [entry, { ...entry, id: "b" }]).gaps[0].issue,
    "duplicate",
  );
  assert.equal(audit([unit], []).gaps[0].issue, "missing");
});
test("only envelope time and verified dependent digest are volatile", () => {
  const encode = (x) => Buffer.from(JSON.stringify(x, null, 2));
  function run(t, n = 1) {
    const chunk = encode({ generatedAt: t, entries: [{ generatedAt: n }] });
    return normalize(
      new Map([
        ["chunks/chunk-a.json", chunk],
        [
          "manifest.json",
          encode({
            generatedAt: t,
            chunks: [
              { chunkId: "a", bytes: chunk.length, digest: hash(chunk) },
            ],
          }),
        ],
        [
          "summary.json",
          encode({ timing: { peakRssMb: n, totalMs: n, other: n } }),
        ],
        ["opaque", Buffer.from("a")],
      ]),
    );
  }
  const t = new Date(0).toISOString();
  assert.deepEqual(run(t), run(new Date(1000).toISOString()));
  for (const f of ["manifest.json", "chunks/chunk-a.json", "summary.json"])
    assert.notEqual(run(t).get(f), run(t, 2).get(f));
  assert.equal(run(t).get("opaque"), hash("a"));
});

test("declared alias resolves only to a unique expected-kind candidate", () => {
  const alias = { frozenKey: "a", actualName: "Sky Spark", justification: "t" };
  // Alias pointing at a non-existent name stays a gap.
  assert.equal(
    audit([unit], [{ ...entry, name: "Sky Spark Actual" }], [alias]).gaps[0]
      .issue,
    "missing",
  );
  // Exact unique match on the declared name resolves it, with provenance.
  const ok = audit(
    [unit],
    [{ ...entry, name: "Other Name" }],
    [{ ...alias, actualName: "Other Name" }],
  );
  assert.equal(ok.matched, 1);
  assert.equal(ok.rows[0].acceptedAlias.actualName, "Other Name");
  // Wrong kind behind the alias stays a gap.
  assert.equal(
    audit(
      [unit],
      [{ ...entry, name: "Other", kind: "journal" }],
      [{ ...alias, actualName: "Other" }],
    ).gaps[0].issue,
    "missing",
  );
  // Ambiguous alias target stays a gap.
  assert.equal(
    audit(
      [unit],
      [
        { ...entry, name: "Other" },
        { ...entry, id: "z", name: "Other" },
      ],
      [{ ...alias, actualName: "Other" }],
    ).gaps[0].issue,
    "missing",
  );
});
