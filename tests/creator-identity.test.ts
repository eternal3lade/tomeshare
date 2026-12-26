import { expect, it, vi, afterEach } from "vitest";
import {
  identityHtml,
  identityPatch,
  chooseImage,
} from "../apps/foundry-module/src/creator-identity.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

type SampleActor = {
  name: string;
  img: string;
  prototypeToken: { texture: { src: string } };
  system: {
    details: {
      biography: { value: string };
      physical: string;
      narrative: string;
    };
  };
};

const sampleActor: SampleActor = {
  name: "Aragorn",
  img: "icons/svg/mystery-man.svg",
  prototypeToken: {
    texture: { src: "icons/svg/mystery-man.svg" },
  },
  system: {
    details: {
      biography: { value: "<p>Heir of Isildur</p>" },
      physical: "Tall and weather-beaten",
      narrative: "Strider in the wilds",
    },
  },
};

it("identityHtml renders escaped HTML with data-identity and data-image keys", () => {
  const html = identityHtml(sampleActor, {});
  expect(html).toContain('data-identity="name"');
  expect(html).toContain('data-identity="portrait"');
  expect(html).toContain('data-identity="token"');
  expect(html).toContain('data-identity="biography"');
  expect(html).toContain('data-identity="physical"');
  expect(html).toContain('data-identity="narrative"');
  expect(html).toContain('data-image="portrait"');
  expect(html).toContain('data-image="token"');
  expect(html).toContain("Aragorn");
  expect(html).toContain("Heir of Isildur");
});

it("identityHtml reflects sparse identity edits map", () => {
  const identity = { name: "Strider", biography: "Ranger of the North" };
  const html = identityHtml(sampleActor, identity);
  expect(html).toContain('value="Strider"');
  expect(html).toContain("Ranger of the North");
});

it("identityPatch returns safe allowlisted Foundry update object without mutation", () => {
  const identity = {
    name: "Thorongil",
    portrait: "worlds/test/portrait.png",
    token: "worlds/test/token.png",
    biography: "Captain of Gondor",
    physical: "Dark hair, grey eyes",
    narrative: "In disguise",
  };
  const patch = identityPatch(sampleActor, identity);
  expect(patch).toEqual({
    name: "Thorongil",
    img: "worlds/test/portrait.png",
    "prototypeToken.texture.src": "worlds/test/token.png",
    "system.details.biography.value": "Captain of Gondor",
    "system.details.physical": "Dark hair, grey eyes",
    "system.details.narrative": "In disguise",
  });
  // Ensure sampleActor was not mutated
  expect(sampleActor.name).toBe("Aragorn");
});

it("identityPatch avoids remote URLs and XSS in image paths", () => {
  const identity = {
    portrait: "https://evil.com/img.png",
    token: "javascript:alert(1)",
    biography: "<script>alert(1)</script>",
  };
  const patch = identityPatch(sampleActor, identity);
  // Remote/protocol paths should be rejected (omitted from patch)
  expect(patch.img).toBeUndefined();
  expect(patch["prototypeToken.texture.src"]).toBeUndefined();
  // Biography is allowed to contain text / HTML as specified in fields
  expect(patch["system.details.biography.value"]).toBe(
    "<script>alert(1)</script>",
  );
});

it("chooseImage invokes FilePicker and returns selected path or null", async () => {
  const render = vi.fn();
  let capturedCallback: (p: string) => void = () => {};
  vi.stubGlobal(
    "FilePicker",
    class {
      constructor({ callback }: { callback: (p: string) => void }) {
        capturedCallback = callback;
      }
      render = render;
    },
  );

  const promise = chooseImage("portrait", "icons/svg/mystery-man.svg");
  expect(render).toHaveBeenCalledWith(true);

  capturedCallback("worlds/test/new.png");
  const result = await promise;
  expect(result).toBe("worlds/test/new.png");
});

it("chooseImage returns null if FilePicker is absent", async () => {
  // FilePicker not stubbed
  const result = await chooseImage("portrait", "");
  expect(result).toBeNull();
});
