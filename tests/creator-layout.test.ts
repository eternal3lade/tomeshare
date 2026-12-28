// P22.3 — Creator workspace layout invariants (owner: creator-theme.js).
// These guard the layout behaviour reproduced in the browser (Edge + installed
// Foundry V14 CSS): the footer must not become a fourth flex column, the
// workspace must stay fully visible when the window is resized or narrow, long
// words must wrap, and text alignment must stay readable. The behavioural
// measurements are taken with the synthetic fixture + real CSS through Edge;
// these tests pin the theme-level guarantees so they cannot regress silently.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const rawSource = readFileSync(
  new URL("../apps/foundry-module/src/creator-theme.js", import.meta.url),
  "utf8",
);
const template = /export const theme = `([\s\S]*)`;/.exec(rawSource);
if (!template) throw Error("creator-theme.js no longer exports a theme string");
const css = template[1];
// Leaf rules only; at-rule wrappers are skipped by the parser so the bodies
// nested inside @container blocks are still found (their nesting is asserted
// against the raw text separately).
function rules(source: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of source.matchAll(re)) {
    const selector = (m[1] ?? "").replace(/\s+/g, " ").trim();
    if (!selector.startsWith("@"))
      out.push({ selector, body: m[1] !== undefined ? (m[2] ?? "") : "" });
  }
  return out;
}
const parsed = rules(css);

it("centers the Creator square and check in their circular buttons", () => {
  const pick = decls(".ts22 button.pick").join(" ");
  expect(pick).toMatch(/border-radius:\s*50%/);
  expect(pick).toMatch(/place-items:\s*center/);
  expect(pick).toMatch(/line-height:\s*1;/);
  expect(pick).toContain("Segoe UI Symbol");
});
function decls(selector: string): string[] {
  return parsed
    .filter((r) =>
      r.selector
        .split(",")
        .map((s) => s.replace(/\s+/g, " ").trim())
        .includes(selector),
    )
    .map((r) => r.body);
}

it("keeps the footer a full-width row instead of a fourth flex column", () => {
  // Reproduced in Edge with the live markup: with `.ts22` as a flex row the
  // footer renders beside the panels (x=933 vs main x=275) and steals ~262px.
  const root = decls(".ts22");
  expect(root.length).toBeGreaterThan(0);
  const joined = root.join(";");
  expect(joined).not.toMatch(/flex-direction:\s*row/);
  expect(joined).toMatch(/display:\s*grid/);
  // The footer must be placed as a spanning row of that grid.
  const footer = decls(".ts22 footer").join(";");
  expect(footer).toMatch(/grid-area|grid-column:/);
  const areas = joined.match(/grid-template-areas:\s*([^;]+)/);
  expect(
    areas,
    ".ts22 must define grid areas for nav/main/aside/footer",
  ).toBeTruthy();
  expect(areas![1]).toMatch(/foot/);
});

it("switches layout on the application width, not the monitor width", () => {
  // Reproduced in Edge: a 760px-wide workspace inside a 1366px monitor never
  // hit the @media breakpoints and kept three columns (main squeezed to 166px,
  // cards clipped 581>166). The breakpoints must follow the window size.
  const norm = css.replace(/\s+/g, " ");
  expect(norm).toContain("container-type: inline-size");
  // A container must be declared on the Foundry frame that hosts .ts22.
  expect(
    norm,
    "container must be declared under .application.tomeshare:has(.ts22)",
  ).toMatch(
    /\.application\.tomeshare:has\(\.ts22\)[^{]*\{[^}]*container-type:\s*inline-size/,
  );
  // Stacking lives inside a @container block, single column.
  expect(norm).toMatch(
    /@container[^{]*\{\s*\.ts22\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/,
  );
  // In the stacked step rail, buttons must size to their content: full-width
  // buttons made the rail eight screens wide, hiding every step from view.
  expect(norm).toMatch(/\.ts22 nav button\s*\{[^}]*width:\s*max-content/);
  // Viewport-sized WIDTH breakpoints cannot describe a resized window.
  // Height-only density tweaks stay allowed (they never reflow columns).
  expect(css).not.toMatch(/@media\s*\(\s*(max|min)-width/);
});

it("keeps long words, fields and score rows inside their panel", () => {
  // Reproduced in Edge: one unbreakable token forced 581px of horizontal
  // scroll inside a 538px-wide main, and the ability row template reserved an
  // empty 42px first column so the name and modifier misaligned while the
  // select absorbed the squeeze.
  const root = decls(".ts22").join(";");
  expect(root).toMatch(/overflow-wrap:\s*anywhere/);
  const ability = decls(".ts22 .ability").join(";");
  expect(
    ability,
    "first column must hold the name, not a fixed 42px spacer",
  ).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  expect(ability).not.toMatch(/grid-template-columns:\s*42px/);
  for (const field of [".ts22 input", ".ts22 select", ".ts22 textarea"])
    expect(decls(field).join(";")).toMatch(/max-width:\s*100%/);
});

it("keeps prose, labels and controls consistently aligned", () => {
  // Computed-style audit in Edge (1200×790 and 540×822) showed prose, labels,
  // summaries and nav left-aligned, key/value lines split, numbers centered.
  // This locks those invariants; centering prose is the reported regression.
  const containers = [
    ".ts22",
    ".ts22 main",
    ".ts22 p",
    ".ts22 label",
    ".ts22 summary",
    ".ts22 nav",
    ".ts22 .doc-body",
    ".ts22 .tomeshare-review",
    ".ts22 footer",
  ];
  for (const sel of containers)
    for (const body of decls(sel))
      expect(body, `${sel} must not center text`).not.toMatch(
        /text-align:\s*center/,
      );
  expect(decls(".ts22 .line").join(";")).toMatch(/text-align:\s*left/);
  expect(decls(".ts22 .line span").join(";")).toMatch(/text-align:\s*right/);
});
it("draws a large hollow square inside the circular unselected button", () => {
  const square = decls(".ts22 button.pick .pick-outline").join(";");
  expect(square).toMatch(/width:\s*15px/);
  expect(square).toMatch(/border:\s*2px solid currentColor/);
  expect(square).toMatch(/background:\s*transparent/);
});
