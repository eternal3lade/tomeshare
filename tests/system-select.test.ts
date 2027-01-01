import { afterEach, expect, it, vi } from "vitest";
import {
  BOOKS,
  SYSTEMS,
  booksForSystem,
  systemById,
} from "../apps/foundry-module/src/books.js";

afterEach(() => vi.unstubAllGlobals());

it("every book belongs to a declared system; only that system's books list", () => {
  for (const book of BOOKS) expect(systemById(book.system)).not.toBeNull();
  expect(booksForSystem("lotr5e").map((b) => b.id)).toEqual([
    "core",
    "keepers-elven-rings",
    "ruins-eriador",
    "trials-of-saruman",
  ]);
  expect(booksForSystem("daggerheart")).toEqual([]);
  expect(systemById("lotr5e")?.sheetMode).toBe("lotr");
  expect(SYSTEMS.map((s) => s.id)).toContain("lotr5e");
});

it("dialog option builders scope books to the selected system", async () => {
  vi.stubGlobal("Hooks", { on: vi.fn() });
  vi.stubGlobal("game", { user: { isGM: true } });
  const { bookOptions, onSystemSelectChange, systemOptions } =
    await import("../apps/foundry-module/src/main.js");
  expect(systemOptions("")).toContain(
    '<option value="" selected>— select a system —',
  );
  expect(systemOptions("lotr5e")).toContain(
    '<option value="lotr5e" selected>The Lord of the Rings 5e',
  );
  // An unscoped book select offers only the placeholder — never a book.
  const unscoped = bookOptions("", "");
  expect(unscoped).toContain("choose a system first");
  expect(unscoped).not.toContain("keepers-elven-rings");
  const scoped = bookOptions("Keepers of the Elven Rings", "lotr5e");
  expect(scoped).toContain('value="keepers-elven-rings" selected');
  expect(scoped).toContain('value="core"');

  // The change handler re-scopes a rendered form in place.
  const bookSel = { innerHTML: unscoped };
  const field = { hidden: true };
  const form = {
    querySelector: (selector: string) =>
      selector === "[data-ts-book-field]"
        ? field
        : selector === 'select[name="book"]'
          ? bookSel
          : null,
  };
  const select = {
    name: "ts-system",
    value: "lotr5e",
    closest: () => form,
  };
  expect(onSystemSelectChange(select)).toBe(true);
  expect(field.hidden).toBe(false);
  expect(bookSel.innerHTML).toContain('value="keepers-elven-rings"');
  select.value = "";
  expect(onSystemSelectChange(select)).toBe(true);
  expect(field.hidden).toBe(true);
  expect(bookSel.innerHTML).toContain("choose a system first");
  expect(onSystemSelectChange({ name: "book", closest: () => null })).toBe(
    false,
  );
});

it("the import panel leads with the system dropdown and preselects it", async () => {
  vi.stubGlobal("Hooks", { on: vi.fn() });
  vi.stubGlobal("game", {
    user: { isGM: true },
    settings: { get: async () => "" },
  });
  const { workspacePanels } =
    await import("../apps/foundry-module/src/main.js");
  const content = (await workspacePanels.import()).content;
  expect(content).toContain('name="ts-system"');
  expect(content).toContain("The Lord of the Rings 5e");
  // The single supported system comes preselected, so the book field is
  // visible and scoped to it.
  expect(content).toContain('value="lotr5e" selected');
  expect(content).toContain("data-ts-book-field>");
  expect(content).toContain('value="keepers-elven-rings"');
});
