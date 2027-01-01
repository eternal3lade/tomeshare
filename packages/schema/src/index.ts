/**
 * @tomeshare/schema — Versioned platform-independent content schema (zod).
 *
 * The bundle's `schemaVersion` field selects the validator. Migrations between
 * versions are explicit functions registered here; unknown versions are rejected.
 */
import { z } from "zod";
import * as v1 from "./v1.js";

export const PACKAGE_NAME = "@tomeshare/schema";
export const PHASE = "0";

export const CURRENT_SCHEMA_VERSION = 1 as const;

export type ValidationError = { path: string; message: string };

type Validator<T> = {
  parse(data: unknown): T;
  safeParse(data: unknown): z.ZodSafeParseResult<T>;
};

const BUNDLE_VALIDATORS: Record<number, Validator<unknown>> = {
  1: v1.BundleSchema,
};

const ENTRY_VALIDATORS: Record<number, Validator<unknown>> = {
  1: v1.ContentEntrySchema,
};

export type ValidateResult<T> =
  { ok: true; data: T } | { ok: false; errors: ValidationError[] };

function toErrors(error: z.ZodError): ValidationError[] {
  return error.issues.map((i) => ({
    path: i.path.map(String).join(".") || "(root)",
    message: i.message,
  }));
}

/** Validate against the validator registered for `data.schemaVersion`. */
export function validateBundle(data: unknown): ValidateResult<unknown> {
  const version =
    typeof data === "object" && data !== null && "schemaVersion" in data
      ? (data as { schemaVersion: unknown }).schemaVersion
      : undefined;
  if (typeof version !== "number" || !Number.isInteger(version)) {
    return {
      ok: false,
      errors: [{ path: "schemaVersion", message: "missing or not an integer" }],
    };
  }
  const validator = BUNDLE_VALIDATORS[version];
  if (!validator) {
    return {
      ok: false,
      errors: [
        {
          path: "schemaVersion",
          message: `unsupported schemaVersion ${version} (supported: ${Object.keys(BUNDLE_VALIDATORS).join(", ")})`,
        },
      ],
    };
  }
  const result = validator.safeParse(data);
  return result.success
    ? { ok: true, data: result.data }
    : { ok: false, errors: toErrors(result.error) };
}

/** Validate a single content entry against the current schema version. */
export function validateEntry(data: unknown): ValidateResult<unknown> {
  const result = ENTRY_VALIDATORS[CURRENT_SCHEMA_VERSION]!.safeParse(data);
  return result.success
    ? { ok: true, data: result.data }
    : { ok: false, errors: toErrors(result.error) };
}

/** JSON Schema export of the current bundle schema (for docs and external tooling). */
export function bundleJsonSchema(): unknown {
  return z.toJSONSchema(v1.BundleSchema, { target: "draft-2020-12" });
}

/* Re-export the current schema building blocks for adapter/profile authors. */
export const schemas = v1;
export type Bundle = v1.Bundle;
export type ContentEntryKind = v1.ContentEntryKind;
export type ContentEntry = v1.ContentEntry;
export const ContentEntrySchema = v1.ContentEntrySchema;
export type Provenance = v1.Provenance;
export type Warning = v1.Warning;
export type Block = v1.Block;
export type AdversaryEntry = v1.AdversaryEntry;
export type TableEntry = v1.TableEntry;
export type EquipmentEntry = v1.EquipmentEntry;
export type Link = v1.Link;
export type ChoiceSet = v1.ChoiceSet;

/* Transport manifest: versioned independently of the content schema. */
import * as transport from "./transport.js";
export const TransportManifestSchema = transport.TransportManifestSchema;
export type TransportManifest = transport.TransportManifest;
export type ManifestChunk = transport.ManifestChunk;
export type DependencyEdge = transport.DependencyEdge;

export function validateManifest(
  data: unknown,
): ValidateResult<transport.TransportManifest> {
  const result = transport.TransportManifestSchema.safeParse(data);
  return result.success
    ? { ok: true, data: result.data }
    : { ok: false, errors: toErrors(result.error) };
}
