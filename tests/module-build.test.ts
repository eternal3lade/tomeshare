import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "apps", "foundry-module");

function build(args: string[]): void {
  execFileSync("node", ["build.mjs", ...args], {
    cwd: app,
    stdio: "pipe",
    timeout: 60_000,
  });
}

function bundle(path: string): string {
  return readFileSync(join(app, path), "utf8");
}

describe("distribution build configuration", () => {
  beforeAll(() => {
    build(["--free"]);
    build(["--release"]);
  });

  it("never bundles the development reader into a distribution build", () => {
    for (const path of ["build/free/main.js", "build/release/main.js"]) {
      expect(existsSync(join(app, path))).toBe(true);
      expect(bundle(path)).not.toMatch(/status:\s*"development"/);
    }
  });

  it("keeps the development build separate from distribution output", () => {
    build([]);
    expect(bundle("dist/main.js")).toMatch(/status:\s*"development"/);
  });

  it("ships free and paid bundles from the same membership boundary", () => {
    const free = bundle("build/free/main.js");
    const paid = bundle("build/release/main.js");
    for (const source of [free, paid]) {
      expect(source).toContain("/poll");
      expect(source).toContain("/check");
      expect(source).toContain("/unlink");
      expect(source).not.toContain("PATREON_CLIENT_SECRET");
    }
    expect(paid).toContain("applyChoice");
    expect(free).not.toContain("applyChoice");
  });
});
