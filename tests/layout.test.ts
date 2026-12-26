import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { Flow } from "../packages/profiles/src/flow";

// Single-page synthetic PDF. ASCII only so string offsets are byte offsets.
function analyze(lines: [number, number, string, number?][], width = 600) {
  const stream = lines
    .map(
      ([x, y, text, size = 10]) =>
        `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET\n`,
    )
    .join("");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((obj, i) => {
    xref += `${String(pdf.length).padStart(10, "0")} 00000 n \n`;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  pdf += `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  const dir = mkdtempSync(join(tmpdir(), "p01-"));
  try {
    const path = join(dir, "synthetic.pdf");
    writeFileSync(path, pdf);
    execFileSync(process.execPath, [
      "packages/pdf/layout.mjs",
      path,
      dir,
      "--flow",
    ]);
    const { fingerprint, flow }: Flow & { fingerprint: string } = JSON.parse(
      readFileSync(join(dir, "flow.json"), "utf8"),
    );
    expect(fingerprint).toBe(createHash("sha256").update(pdf).digest("hex"));
    const { pages } = JSON.parse(
      readFileSync(join(dir, "layout.json"), "utf8"),
    );
    return { flow, halves: pages[0].halves };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it("preserves letters and word boundaries across wrapped lines", () => {
  const { flow, halves } = analyze([
    [50, 700, "A lantern"],
    [50, 688, "glows."],
    [50, 620, "A fire-"],
    [50, 608, "fly."],
  ]);
  const expected = ["A lantern glows.", "A firefly."];
  expect(flow[0].blocks.map((b) => b.text)).toEqual(expected);
  expect(halves[0].paraChars).toBe(expected.join("").length);
});
it("uses adjacent baselines, preserves the first anchor and separates small print", () => {
  const { flow, halves } = analyze([
    [50, 700, "One"],
    [50, 688, "two"],
    [50, 676, "three"],
    [50, 664, "four"],
    [50, 652, "note", 8],
  ]);
  expect(flow[0].blocks).toMatchObject([
    { kind: "body", text: "One two three four", y: 700 },
    { kind: "small", text: "note", y: 652 },
  ]);
  expect(halves[0].paraCount).toBe(2);
});

it("assigns text starting on the spread seam to the right half only", () => {
  const { flow, halves } = analyze(
    [
      [50, 700, "Left"],
      [600, 640, "Right"],
    ],
    1200,
  );
  expect(flow.map((h) => h.blocks.map((b) => b.text))).toEqual([
    ["Left"],
    ["Right"],
  ]);
  expect(flow[1].blocks[0].x).toBe(0);
  expect(halves).toMatchObject([{ lineCount: 1 }, { lineCount: 1 }]);
});

// P20: run-in virtue headings are printed as separate ALL-CAPS text items
// inside a paragraph line. Line merging joins the text but must ALSO keep the
// isolated caps runs (capsRuns) so profile extractors can find run-in titles.
it("preserves isolated ALL-CAPS item runs as capsRuns on body blocks", () => {
  const { flow } = analyze([
    [50, 700, "The hill-folk are fond of"],
    [230, 700, "TOUGH AS OLD BOOTS"],
    [350, 700, "company."],
    // Control: ALL-CAPS words inside a longer item are emphasis, not runs.
    [50, 688, "Beware the NORTH wind, said the Warden."],
    // Control: spaced display-splash letters are not runs.
    [50, 676, "C H A P T E R"],
  ]);
  const blocks = flow[0].blocks;
  const body = blocks.find((b) => b.kind === "body");
  expect(body).toBeTruthy();
  expect(body.text).toContain("TOUGH AS OLD BOOTS");
  expect(body.capsRuns ?? []).toHaveLength(1);
  expect(body.capsRuns?.[0]).toMatchObject({
    text: "TOUGH AS OLD BOOTS",
    size: 10,
    x: 230,
  });
});

it("does not attach capsRuns to heading blocks", () => {
  const { flow } = analyze([
    [50, 750, "DOOM OF THE NORTH", 24],
    [50, 700, "plain body text under the heading."],
  ]);
  const heading = flow[0].blocks.find((b) => b.kind === "heading");
  expect(heading).toBeTruthy();
  expect(heading.text).toBe("DOOM OF THE NORTH");
  expect(heading.capsRuns).toBeUndefined();
});
