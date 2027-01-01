/**
 * Policy guard: every committed test fixture must be synthetic.
 * Each fixture file must contain a top-level `"synthetic": true` marker.
 * This enforces CONTENT_HANDLING_POLICY.md mechanically in CI.
 */
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FIXTURES = new URL("./fixtures/", import.meta.url).pathname.replace(
  /^\//,
  "",
);

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("fixture policy", () => {
  it("all fixtures are marked synthetic", () => {
    for (const file of walk(FIXTURES)) {
      if (file.endsWith(".json")) {
        const raw = readFileSync(file, "utf8");
        expect(raw, `${file} missing synthetic marker`).toContain(
          '"synthetic": true',
        );
      }
    }
  });
});

describe("workspace wiring", () => {
  it("core package loads", async () => {
    const core = await import("@tomeshare/core");
    expect(core.PACKAGE_NAME).toBe("@tomeshare/core");
  });
  it("schema package loads", async () => {
    const schema = await import("@tomeshare/schema");
    expect(schema.PACKAGE_NAME).toBe("@tomeshare/schema");
  });
});
