/**
 * P10 exit-condition tests for the `tomeshare` command.
 *
 * Everything here is synthetic (CI carries no proprietary files): a
 * hand-built flow drives the real extractors; extraction is deterministic,
 * so the only nondeterminism is generated timestamps — proven away by
 * diffing two runs after stripping `generatedAt`.
 */
import { libraryKey } from "@tomeshare/core";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { syntheticTables } from "@tomeshare/profiles";
import { vi, afterAll, beforeAll, describe, expect, it } from "vitest";

const CLI = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "dist",
  "main.js",
);
const FINGERPRINT = "f".repeat(64);

function block(text: string, kind = "text", size = 10) {
  return {
    kind,
    text,
    bbox: [72, 100, 540, 690],
    size,
    font: "Serif",
    lines: [],
  };
}

function page(n: number, texts: string[]) {
  return {
    page: n,
    half: 1,
    width: 612,
    height: 792,
    bodySize: 10,
    blocks: texts.map((t) => (typeof t === "string" ? block(t) : t)),
  };
}

/** Synthetic adversary and a cultural virtue without a common section. */
function syntheticFlow() {
  return [
    page(8, [
      block("virtues of the elves", "subhead", 12),
      block("MOON DANCER You glow. ♦ Shine.", "body", 11),
    ]),
    page(10, [
      "CHAPTER 9: ADVERSARIES",
      block("TOMEshare Synthetic Brute", "heading", 13),
      block(
        "ARMOUR CLASS11 HIT POINTS22 (5d8) SPEED30 ft. CHALLENGE1 STR14 DEX8 CON16 INT3 WIS9 CHA6",
      ),
      block("ACTIONS"),
      block(
        "Slam. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d6).",
      ),
      block("This synthetic adversary exists only for tests."),
    ]),
  ];
}

/** Normalize the ISO timestamp field; the rest must be byte-identical. */
function stable(text: string, normDigest = false): string {
  let t = text.replace(/"generatedAt":\s*"[^"]*"/g, '"generatedAt":"-"');
  if (normDigest)
    // chunk digests cover the file's own generatedAt; content equality is
    // asserted directly on the (normalized) chunk files above
    t = t.replace(/"digest":\s*"[0-9a-f]{64}"/g, '"digest":"-"');
  return t;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function runCli(args: string[], allowFail = false): string {
  try {
    return execFileSync(process.execPath, [CLI, ...args], {
      encoding: "utf8",
      timeout: 60_000,
    });
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    if (!allowFail)
      throw new Error(
        `tomeshare ${args.join(" ")} failed (${err.status}): ${err.stderr?.slice(0, 400) ?? err}`,
      );
    return `${err.stdout ?? ""}${err.stderr ?? ""}`;
  }
}

describe("tomeshare CLI (P10)", () => {
  let root: string; // scratch root
  let pdf: string;
  let flowPath: string;
  let profileData: string;
  let out1: string;
  let out2: string;
  let run1: string;

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });
  beforeAll(() => {
    const base = process.env.TOMESHARE_TEST_TMP ?? tmpdir();
    mkdirSync(base, { recursive: true });
    root = mkdtempSync(join(base, "tomeshare-cli-"));
    pdf = join(root, "synthetic-book.pdf");
    mkdirSync(root, { recursive: true });
    writeFileSync(pdf, "%PDF-1.4 synthetic test book\n%%EOF\n");
    const flowDir = join(root, "flow");
    mkdirSync(flowDir, { recursive: true });
    flowPath = join(flowDir, "flow.json");
    writeFileSync(
      flowPath,
      JSON.stringify({
        fingerprint: createHash("sha256")
          .update(readFileSync(pdf))
          .digest("hex"),
        flow: syntheticFlow(),
      }),
    );
    const pdDir = join(root, "profile-data");
    mkdirSync(pdDir, { recursive: true });
    profileData = join(pdDir, "synthetic.json");
    writeFileSync(
      profileData,
      JSON.stringify({ bookTitle: "Synthetic Rulebook", cultures: [] }),
    );
    out1 = join(root, "out1");
    out2 = join(root, "out2");
    for (const d of [out1, out2]) mkdirSync(d, { recursive: true });
    runCli([
      "extract",
      "--book",
      "lotr-core",
      "--edition",
      "one",
      "--library-key",
      "aaaaaaaaaaaaaaaa",
      "--pdf",
      pdf,
      "--flow",
      flowPath,
      "--out",
      out1,
      "--profile-data",
      profileData,
      "--synthetic-tables",
      "1",
    ]);
    run1 = readdirSync(out1).find((d) => d.startsWith("lotr-core-one-"))!;
    expect(run1).toBeTruthy();
  });

  const runDir1 = () => join(out1, run1!);
  const manifest1 = () => readJson(join(runDir1(), "manifest.json"));
  it("checks absolute canonical destinations, even ignored folders", () => {
    const inspect = (out: string) =>
      runCli(
        [
          "inspect",
          flowPath,
          "--book",
          "lotr-core",
          "--edition",
          "one",
          "--out",
          out,
        ],
        true,
      );
    expect(inspect(".")).toContain("absolute directory");
    expect(inspect(join(import.meta.dirname, "../../.."))).toContain("OUTSIDE");
    expect(inspect(dirname(CLI))).toContain("OUTSIDE");
  });
  it("never mixes two exports in the same run", () => {
    expect(runCli([...args(), "--out", out1], true)).toContain(
      "already exists",
    );
  });
  it("rejects invalid numeric options before writing", () => {
    expect(runCli([...args(), "--chunk-size", "0"], true)).toContain(
      "--chunk-size",
    );
    expect(runCli([...args(), "--synthetic-tables", "1.5"], true)).toContain(
      "--synthetic-tables",
    );
  });
  it("checks the manifest book against the actual chunk", () => {
    const m = manifest1() as { book: { edition: string } };
    m.book.edition = "other";
    const file = join(runDir1(), "wrong-book.json");
    writeFileSync(file, JSON.stringify(m));
    expect(runCli(["validate", file], true)).toContain("book mismatch");
  });
  const args = () => [
    "extract",
    "--book",
    "lotr-core",
    "--edition",
    "one",
    "--pdf",
    pdf,
    "--flow",
    flowPath,
    "--profile-data",
    profileData,
    "--out",
    root,
  ];
  it("extracts Keepers without profile data and preserves assembled IDs", async () => {
    const book = "keepers-elven-rings";
    const edition = "one";
    const fingerprint = createHash("sha256")
      .update(readFileSync(pdf))
      .digest("hex");
    const title = "Keepers of the Elven Rings";
    const options = { fingerprint, bookTitle: title, edition };
    // Use synthetic entries at the profile boundary: the real assembler
    // requires book-specific landmarks and all content families.
    const entries = syntheticTables(options, 2);
    entries.forEach((entry, i) => {
      entry.id = String(i + 1).repeat(entry.id.length);
    });
    const assembleKeepers = vi.fn(() => structuredClone(entries));
    vi.doMock("@tomeshare/profiles", async (original) => ({
      ...(await original<typeof import("@tomeshare/profiles")>()),
      assembleKeepers,
    }));
    const argv = process.argv;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      process.argv = [
        process.execPath,
        CLI,
        "extract",
        "--book",
        book,
        "--edition",
        edition,
        "--pdf",
        pdf,
        "--flow",
        flowPath,
        "--out",
        root,
        "--chunk-size",
        "1",
      ];
      await import("./main.js");
      expect(assembleKeepers).toHaveBeenCalledWith(syntheticFlow(), options);
      const result = JSON.parse(log.mock.calls[0]![0]);
      expect(result).toMatchObject({
        book,
        edition,
        libraryKey: libraryKey(fingerprint, book, edition),
      });
      expect(result.profileVersion).toContain(book);
      expect(readJson(join(result.runDir, "manifest.json"))).toMatchObject({
        book: { fingerprint, title, edition },
        profileVersion: result.profileVersion,
        chunks: entries.map(({ id }) => ({ entries: [id] })),
      });
      expect(JSON.parse(runCli(["validate", result.runDir]))).toMatchObject({
        ok: true,
        entries: 2,
        chunks: 2,
      });
    } finally {
      process.argv = argv;
      log.mockRestore();
      vi.doUnmock("@tomeshare/profiles");
    }
  });
  it("limits Keepers to edition one", () => {
    expect(
      runCli(
        ["extract", "--book", "keepers-elven-rings", "--edition", "two"],
        true,
      ),
    ).toContain("not known");
  });
  it("rejects unrelated or unbound flows", () => {
    for (const fingerprint of [FINGERPRINT, undefined]) {
      const wrong = join(root, "wrong.json");
      writeFileSync(
        wrong,
        JSON.stringify({ flow: syntheticFlow(), fingerprint }),
      );
      expect(runCli([...args(), "--flow", wrong], true)).toContain(
        "flow fingerprint",
      );
    }
  });

  it("refuses an unknown edition, book, and missing profile-data", () => {
    expect(
      runCli(
        ["extract", "--book", "lotr-core", "--edition", "two", "--pdf", pdf],
        true,
      ),
    ).toContain("not known");
    expect(
      runCli(["extract", "--book", "other-book", "--edition", "one"], true),
    ).toContain("unknown --book");
    expect(
      runCli(
        [
          "extract",
          "--book",
          "lotr-core",
          "--edition",
          "one",
          "--pdf",
          pdf,
          "--flow",
          flowPath,
          "--out",
          out1,
        ],
        true,
      ),
    ).toContain("--profile-data");
  });

  it("refuses an output location inside the repository", () => {
    const inside = join(import.meta.dirname, "..", "out-inside");
    mkdirSync(inside, { recursive: true });
    try {
      expect(
        runCli(
          [
            "extract",
            "--book",
            "lotr-core",
            "--edition",
            "one",
            "--pdf",
            pdf,
            "--flow",
            flowPath,
            "--out",
            inside,
            "--profile-data",
            profileData,
          ],
          true,
        ),
      ).toContain("OUTSIDE the repository");
    } finally {
      // nothing was written by the refusal; leave the empty dir for GC
    }
  });

  it("inspect reports the fingerprint and block census without touching --out", () => {
    const out = runCli(["inspect", flowPath, "--pdf", pdf]);
    const doc = JSON.parse(out);
    expect(doc.fingerprint).toBe(
      createHash("sha256").update(readFileSync(pdf)).digest("hex"),
    );
    expect(doc.pages).toBe(2);
    expect(doc.blocksByKind.text).toBe(5);
  });

  it("produces manifest, chunks and a redacted (text-free) summary", () => {
    const m = manifest1() as Record<string, unknown>;
    expect(m.manifestVersion).toBe(1);
    expect(m.profileVersion).toBe("lotr-core-p10-1");
    expect(m.schemaVersion).toBe(1);
    expect(m.mapperVersion).toBe("dnd5e-p07-1");
    const dir = join(runDir1(), "chunks");
    const files = readdirSync(dir);
    expect(files.length).toBe((m.chunks as unknown[]).length);
    const summary = readJson(join(runDir1(), "summary.json")) as Record<
      string,
      unknown
    >;
    expect(summary.mode).toBe("redacted");
    const entries = files.flatMap(
      (file) =>
        (
          readJson(join(dir, file)) as {
            entries: import("@tomeshare/schema").ContentEntry[];
          }
        ).entries,
    );
    expect(entries).toContainEqual(
      expect.objectContaining({ kind: "feature", name: "Moon Dancer" }),
    );
    const pageEntry = entries.find(
      (e) => e.kind === "journal" && e.tags.includes("page"),
    );
    const actor = entries.find((e) => e.kind === "adversary")!;
    expect(pageEntry?.links).toContainEqual({
      role: "reference",
      name: actor.name,
      target: actor.id,
    });
    expect(m.edges).toContainEqual({ from: pageEntry?.id, to: actor.id });
    for (const link of pageEntry!.links.filter((l) => l.role === "optional"))
      expect(m.edges).not.toContainEqual({
        from: pageEntry!.id,
        to: link.target,
      });
    expect(summary.byKind).toMatchObject({ adversary: 1, table: 1 });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("Synthetic Brute");
    expect(serialized).not.toContain("This synthetic adversary exists");
    expect(summary.timing).toMatchObject({ totalMs: expect.any(Number) });
  });

  it("validate accepts the run; corrupted or missing chunks are rejected", () => {
    expect(JSON.parse(runCli(["validate", runDir1()])).ok).toBe(true);

    // corrupt a chunk after the fact -> digest mismatch, no writes anywhere
    const dir = join(runDir1(), "chunks");
    const victim = join(dir, readdirSync(dir)[0]!);
    const original = readFileSync(victim);
    writeFileSync(victim, Buffer.concat([original, Buffer.from(" ")]));
    const out = runCli(["validate", runDir1()], true);
    expect(out).toContain("digest mismatch");
    writeFileSync(victim, original); // restore
    expect(JSON.parse(runCli(["validate", runDir1()])).ok).toBe(true);

    // missing final chunk
    const ghost = join(out1, "ghost");
    mkdirSync(join(ghost, "chunks"), { recursive: true });
    const m = manifest1() as {
      counts: { chunks: number; entries: number };
      chunks: { chunkId: string; digest: string; bytes: number }[];
    };
    writeFileSync(
      join(ghost, "manifest.json"),
      JSON.stringify({
        ...m,
        counts: { chunks: m.chunks.length + 1, entries: m.counts.entries + 1 },
        chunks: [...m.chunks, fakeChunk()],
      }),
    );
    for (const c of m.chunks.slice(0, -1))
      writeFileSync(
        join(ghost, "chunks", `chunk-${c.chunkId}.json`),
        readFileSync(join(dir, `chunk-${c.chunkId}.json`)),
      );
    expect(runCli(["validate", ghost], true)).toContain("missing chunk file");
  });

  it("a legacy single bundle remains acceptable to validate (compat path)", () => {
    const dir = join(runDir1(), "chunks");
    const first = join(dir, readdirSync(dir)[0]!);
    const out = runCli(["validate", first]);
    expect(JSON.parse(out)).toMatchObject({
      ok: true,
      mode: "single-bundle (compatibility path)",
    });
  });

  it("identical replay: byte-identical output ignoring generatedAt", () => {
    runCli([
      "extract",
      "--book",
      "lotr-core",
      "--edition",
      "one",
      "--library-key",
      "aaaaaaaaaaaaaaaa",
      "--pdf",
      pdf,
      "--flow",
      flowPath,
      "--out",
      out2,
      "--profile-data",
      profileData,
      "--synthetic-tables",
      "1",
    ]);
    const run2 = readdirSync(out2).find((d) => d.startsWith("lotr-core-one-"))!;
    expect(run2).toBe(run1!);
    const d1 = join(out1, run1!);
    const d2 = join(out2, run2!);
    expect(readdirSync(join(d1, "chunks")).sort()).toEqual(
      readdirSync(join(d2, "chunks")).sort(),
    );
    for (const name of readdirSync(join(d1, "chunks")))
      expect(stable(readFileSync(join(d1, "chunks", name), "utf8"))).toBe(
        stable(readFileSync(join(d2, "chunks", name), "utf8")),
      );
    expect(stable(readFileSync(join(d1, "manifest.json"), "utf8"), true)).toBe(
      stable(readFileSync(join(d2, "manifest.json"), "utf8"), true),
    );
  });
});

function fakeChunk() {
  return {
    chunkId: "deadbeefdeadbeef",
    digest: "0".repeat(64),
    bytes: 1,
    entries: ["deadbeefdeadbeef"],
  };
}
