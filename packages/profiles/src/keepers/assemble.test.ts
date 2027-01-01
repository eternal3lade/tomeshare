import { expect, it } from "vitest";
import * as profiles from "../index.js";

it("rejects a foreign flow before creating a Keepers bundle", () => {
  expect(() =>
    profiles.assembleKeepers(
      { flow: [] },
      {
        fingerprint: "a".repeat(64),
        bookTitle: "Keepers of the Elven Rings",
        edition: "one",
      },
    ),
  ).toThrow(/not a supported Keepers/i);
});
