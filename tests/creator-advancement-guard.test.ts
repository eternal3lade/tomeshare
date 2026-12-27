import { expect, it, vi } from "vitest";
import { guardCreatorAdvancement } from "../apps/foundry-module/src/creator-advancement-guard.js";

class AdvancementError extends Error {
  constructor(
    message: string,
    readonly options: { selector: string },
  ) {
    super(message);
  }
}

interface Remaining {
  label: string;
  choices: { asOptions(): { value: string; disabled?: boolean }[] };
}

class Trait {
  static ERROR = AdvancementError;
  type = "Trait";
  availableChoices = vi.fn(async (): Promise<Remaining | null> => ({
    label: "Choose 1 tool proficiency",
    choices: { asOptions: () => [{ value: "tool:art:smith" }] },
  }));
}

it("blocks native Next and Complete while a tool choice remains, then delegates", async () => {
  const advancement = new Trait();
  const submit = vi.fn(async (event: object) => event);
  const flow = { advancement, submit };
  guardCreatorAdvancement({ step: { flow } });
  await expect(flow.submit({})).rejects.toBeInstanceOf(AdvancementError);
  await expect(flow.submit({})).rejects.toMatchObject({
    message: expect.stringContaining("Choose 1 tool proficiency"),
    options: { selector: 'select[name="added"]' },
  });
  expect(submit).not.toHaveBeenCalled();
  advancement.availableChoices.mockResolvedValue(null);
  const event = {};
  expect(await flow.submit(event)).toBe(event);
  expect(submit.mock.contexts).toEqual([flow]);
});

it("rechecks after removal without stacking guards on rerenders", async () => {
  const advancement = new Trait();
  const flow = { advancement, submit: vi.fn(async () => true) };
  const manager = { step: { flow } };
  guardCreatorAdvancement(manager);
  guardCreatorAdvancement(manager);
  advancement.availableChoices.mockResolvedValueOnce(null);
  expect(await flow.submit()).toBe(true);
  expect(advancement.availableChoices).toHaveBeenCalledTimes(1);
  await expect(flow.submit()).rejects.toBeInstanceOf(AdvancementError);
});

it("does not trap the player when no eligible replacement remains", async () => {
  const advancement = new Trait();
  advancement.availableChoices.mockResolvedValue({
    label: "Choose 1 skill",
    choices: { asOptions: () => [{ value: "skills:ath", disabled: true }] },
  });
  const flow = { advancement, submit: vi.fn(async () => true) };
  guardCreatorAdvancement({ step: { flow } });
  expect(await flow.submit()).toBe(true);
});

it("leaves automatic steps, other flow types and unrelated managers alone", () => {
  const submit = vi.fn();
  const unrelated = { advancement: new Trait(), submit };
  const hp = { advancement: { type: "HitPoints" }, submit };
  guardCreatorAdvancement({ step: { automatic: true } });
  guardCreatorAdvancement({ step: { flow: hp } });
  guardCreatorAdvancement({
    step: { flow: { advancement: new Trait(), submit } },
  });
  expect(hp.submit).toBe(submit);
  expect(unrelated.submit).toBe(submit);
});
