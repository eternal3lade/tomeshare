import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bundleLabel,
  bundleListing,
  selectDefaultBundle,
} from "../apps/foundry-module/src/bundles.js";

describe("bundle listing", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("limits discovery to distinct run directories under the bundle root", async () => {
    const root = "modules/tomeshare-import/bundles";
    const browse = vi.fn(async (_: string, path: string) => ({
      files: [],
      dirs:
        path === root
          ? [root + "/run", root + "/run", "other"]
          : path === root + "/run"
            ? [path + "/chunks"]
            : [],
    }));
    vi.stubGlobal("FilePicker", { browse });
    await bundleListing();
    expect(browse.mock.calls.map((c) => c[1])).toEqual([root, root + "/run"]);
  });
  it("lists root bundles and nested manifests while hiding chunks", async () => {
    const calls: string[] = [];
    vi.stubGlobal("FilePicker", {
      browse: async (_source: string, path: string) => {
        calls.push(path);
        return path === "modules/tomeshare-import/bundles"
          ? {
              files: [
                { path: path + "/old.json", size: 9 },
                { path: path + "/manifest.json", size: 1 },
              ],
              dirs: [path + "/p16"],
            }
          : path.endsWith("/p16")
            ? {
                files: [
                  { path: path + "/manifest.json", size: 2 },
                  { path: path + "/chunks/c.json", size: 3 },
                ],
                dirs: [],
              }
            : { files: [], dirs: [] };
      },
    });
    const found = await bundleListing();
    expect(calls).toContain("modules/tomeshare-import/bundles/p16");
    expect(calls).not.toContain("modules/tomeshare-import/bundles/p16/chunks");
    expect(found.map((x) => x.path)).toEqual([
      "modules/tomeshare-import/bundles/old.json",
      "modules/tomeshare-import/bundles/p16/manifest.json",
    ]);
  });
});

describe("bundle picker defaults", () => {
  const bundles = [
    { path: "bundles/audit04.json", size: 800 },
    { path: "bundles/lotr-core/manifest.json", size: 1_900_000 },
  ];

  it("hides an unknown size instead of showing 0 KB", () => {
    expect(bundleLabel({ path: "bundles/x.json", size: undefined })).toBe(
      "bundles/x.json",
    );
    expect(bundleLabel({ path: "bundles/x.json", size: 1900 })).toBe(
      "bundles/x.json (2 KB)",
    );
  });

  it("preselects the last imported bundle, else the largest", async () => {
    expect(
      selectDefaultBundle(bundles, "bundles/lotr-core/manifest.json"),
    ).toBe("bundles/lotr-core/manifest.json");
    expect(selectDefaultBundle(bundles, "bundles/gone.json")).toBe(
      "bundles/lotr-core/manifest.json",
    );
    expect(selectDefaultBundle([], "anything")).toBe("");
  });
});
