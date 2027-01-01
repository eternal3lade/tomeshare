/**
 * v1 of the intermediate content schema.
 *
 * Platform-independent: no Foundry concepts (actors, items, activities) appear here.
 * Every entry carries provenance and warnings; descriptive content is separated from
 * optional gameplay automation behind an explicit opt-in flag.
 */
import { z } from "zod";

/* ---------------------------------- identity --------------------------------- */

/** Deterministic content id: 16 hex chars (derived in @tomeshare/core). */
export const ContentIdSchema = z.string().regex(/^[0-9a-f]{16}$/, {
  message: "id must be 16 lowercase hex characters",
});

/** SHA-256 hex digest of the source PDF (book fingerprint). */
export const FingerprintSchema = z.string().regex(/^[0-9a-f]{64}$/, {
  message: "fingerprint must be a SHA-256 hex digest",
});

/* -------------------------------- provenance -------------------------------- */

export const PageRefSchema = z
  .object({
    start: z.number().int().positive(),
    end: z.number().int().positive().optional(),
  })
  .refine(({ start, end }) => end === undefined || end >= start, {
    path: ["end"],
    message: "end page must not precede start page",
  });

export const BookSourceSchema = z.object({
  fingerprint: FingerprintSchema,
  /** User-facing label of the source book (title is a fact, not expression). */
  title: z.string().min(1).optional(),
  edition: z.string().optional(),
});

export const WarningCodeSchema = z.string().regex(/^[a-z][a-z0-9_.-]*$/, {
  message: "warning code must be lowercase dotted slug",
});

export const ProvenanceSchema = z.object({
  book: BookSourceSchema,
  pages: z.array(PageRefSchema).min(1),
  /** Heading trail that located the content in the book (may include book headings). */
  sectionPath: z.array(z.string()).default([]),
  /**
   * Explicit, versioned stable source key (P09, DL-012). Required to resolve
   * same-kind normalized-name collisions between genuinely distinct records;
   * identity must never depend on encounter order or page position alone.
   */
  sourceKey: z
    .object({
      version: z.number().int().min(1),
      key: z.string().regex(/\S/),
    })
    .optional(),
});

export const WarningSchema = z.object({
  code: WarningCodeSchema,
  message: z.string().min(1),
  page: z.number().int().positive().optional(),
});

/* ------------------------------- rich text model ----------------------------- */
/* Text leaves are HTML strings from a restricted subset (b,i,em,strong,p,br,ul,
   ol,li,h2..h4,table,tbody,tr,td,th,blockquote). Sanitization is enforced at
   import time by the adapter, not by the schema, so the schema stays portable. */

const HtmlText = z.string().max(200_000);

export const BlockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    level: z.number().int().min(1).max(4),
    text: HtmlText,
  }),
  z.object({ type: z.literal("paragraph"), text: HtmlText }),
  z.object({
    type: z.literal("list"),
    ordered: z.boolean().default(false),
    items: z.array(z.object({ text: HtmlText })).min(1),
  }),
  z.object({
    type: z.literal("definition"),
    term: z.string().min(1),
    text: HtmlText,
  }),
  z.object({ type: z.literal("quote"), text: HtmlText }),
  z.object({
    /** Image reference into the source (P09, DL-012): page + normalized rect. */
    type: z.literal("image"),
    page: z.number().int().positive(),
    /** Normalized [x1, y1, x2, y2] in 0..1 page space; omit for full page. */
    rect: z.array(z.number().min(0).max(1)).length(4).optional(),
    alt: z.string().optional(),
    /**
     * P34 additive: self-contained data-URI image payload produced by the
     * extractor (embedded maps). Absent means "reference only" — the existing
     * placeholder behavior is unchanged.
     */
    dataUrl: z.string().startsWith("data:image/").optional(),
  }),
  z.object({
    type: z.literal("table"),
    header: z.array(z.string()).default([]),
    rows: z
      .array(
        z.array(
          z.object({
            text: HtmlText,
            colspan: z.number().int().positive().optional(),
          }),
        ),
      )
      .min(1),
  }),
]);

export type Block = z.infer<typeof BlockSchema>;

/** Ordered content blocks. Empty arrays are allowed where prose may legitimately be absent. */
export const RichTextSchema = z.array(BlockSchema);

/* ------------------------------- automation gate ------------------------------ */

/**
 * Optional gameplay automation (effects, activities, rolls). Opaque payloads owned
 * by the system adapter; presence requires the explicit opt-in flag. The schema
 * never requires automation to be present or correct.
 */
export const AutomationSchema = z.object({
  enabled: z.boolean().default(false),
  payload: z.array(z.unknown()).default([]),
});

/* --------------------------------- entries ---------------------------------- */

/** Cross-entry link (P09, DL-012): shared references, not duplicates. */
export const LinkSchema = z.object({
  /** Stable role in the relationship, e.g. "has-virtue", "mentions", "grants-feature". */
  role: z.string().regex(/^[a-z][a-z0-9_.-]*$/),
  name: z.string().min(1),
  /** Resolved target id when known; name-only links are resolved by the profile pass. */
  target: ContentIdSchema.optional(),
  note: z.string().optional(),
});

/** Constrained selection (P09, DL-012): "choose one virtue", starting options, … */
export const ChoiceSetSchema = z.object({
  min: z.number().int().min(0).default(0),
  max: z.number().int().min(1).default(1),
  options: z
    .array(
      z.object({
        name: z.string().min(1),
        target: ContentIdSchema.optional(),
        note: z.string().optional(),
      }),
    )
    .default([]),
  note: z.string().optional(),
});

const entryBase = {
  id: ContentIdSchema,
  name: z.string().min(1),
  summary: RichTextSchema.default([]),
  body: RichTextSchema.default([]),
  tags: z.array(z.string()).default([]),
  provenance: ProvenanceSchema,
  warnings: z.array(WarningSchema).default([]),
  automation: AutomationSchema.default({ enabled: false, payload: [] }),
  // P09 additive extensions (DL-010/DL-012): optional, default-empty.
  links: z.array(LinkSchema).default([]),
  choices: ChoiceSetSchema.optional(),
  // P34 additive (Trials of Saruman): pack-local journal hierarchy.
  // folderPath names a chain of compendium folders (type = the document
  // type); splitPages renders level-2 body headings as separate journal
  // pages instead of one page. Both default to the previous behavior.
  folderPath: z.array(z.string().min(1).max(120)).max(4).optional(),
  splitPages: z.boolean().optional(),
};

export const JournalEntrySchema = z.object({
  kind: z.literal("journal"),
  ...entryBase,
});

export const FeatureEntrySchema = z.object({
  kind: z.literal("feature"),
  ...entryBase,
  /** Free-form classification labels the adapter maps to system-specific choices. */
  featureOf: z
    .object({
      classRef: ContentIdSchema.optional(),
      subclassRef: ContentIdSchema.optional(),
      level: z.number().int().min(0).max(20).optional(),
    })
    .optional(),
});

export const SpeciesEntrySchema = z.object({
  kind: z.literal("species"),
  ...entryBase,
});

export const ClassEntrySchema = z.object({
  kind: z.literal("class"),
  ...entryBase,
  subclassOptions: z.array(ContentIdSchema).default([]),
  /** Level progression rows (P09, DL-012); free-form column labels — the
   * system adapter maps them, the schema never assumes a specific system. */
  progression: z
    .array(
      z.object({
        level: z.number().int().min(0).max(20),
        cells: z.record(z.string(), z.string()),
      }),
    )
    .default([]),
});

export const SubclassEntrySchema = z.object({
  kind: z.literal("subclass"),
  ...entryBase,
  classRef: ContentIdSchema,
});

export const BackgroundEntrySchema = z.object({
  kind: z.literal("background"),
  ...entryBase,
  // P06 additive extension (DL-010): heroic cultures are carried as
  // backgrounds; these optional fields make their feature and relationship
  // structure machine-readable instead of prose-only.
  skillProficiencies: z.array(z.string().min(1)).default([]),
  toolProficiencies: z.array(z.string().min(1)).default([]),
  features: z.array(ContentIdSchema).default([]),
  relationships: z
    .array(
      z.object({
        type: z.string().regex(/^[a-z][a-z0-9_.-]*$/),
        name: z.string().min(1),
        entryId: ContentIdSchema.optional(),
        note: z.string().optional(),
      }),
    )
    .default([]),
});

/** Use counter printed in a feature heading, e.g. "MIGHT OF THE FIRSTBORN
 * (1/day)" → {value: 1, per: "day"} ("3/day", "1/scene", "1/rest"…). */
export const ItemUsageSchema = z.object({
  value: z.number().int().positive(),
  per: z.enum(["day", "scene", "dawn", "short", "long", "recharge"]),
  /** Recharge range minimum ("Recharge 5–6" → "5"); becomes the dnd5e
   * recovery formula so a 5–6 recharges at 5, not at the 6 the engine
   * defaults to when the formula is omitted. */
  formula: z.string().optional(),
});

export const AdversaryEntrySchema = z.object({
  kind: z.literal("adversary"),
  ...entryBase,
  /** Free-form numeric scores (system adapter maps names like might/agility or str/dex). */
  scores: z.record(z.string(), z.number()).default({}),
  /** Free-form scalar stats rendered as label/value pairs (AC-equivalents, saves…). */
  stats: z.record(z.string(), z.string()).default({}),
  traits: z
    .array(
      z.object({
        name: z.string().min(1),
        body: RichTextSchema,
        usage: ItemUsageSchema.optional(),
        warnings: z.array(WarningSchema).default([]),
      }),
    )
    .default([]),
  attacks: z
    .array(
      z.object({
        name: z.string().min(1),
        toHit: z.string().optional(),
        damage: z.string().optional(),
        usage: ItemUsageSchema.optional(),
        body: RichTextSchema.default([]),
      }),
    )
    .default([]),
  /** Generalized activities (P09, DL-012): non-attack actions with the same shape. */
  activities: z
    .array(
      z.object({
        name: z.string().min(1),
        toHit: z.string().optional(),
        damage: z.string().optional(),
        usage: ItemUsageSchema.optional(),
        body: RichTextSchema.default([]),
      }),
    )
    .default([]),
  /** REACTIONS section items (P15): same shape as traits, kept separate. */
  reactions: z
    .array(
      z.object({
        name: z.string().min(1),
        body: RichTextSchema,
        usage: ItemUsageSchema.optional(),
        warnings: z.array(WarningSchema).default([]),
      }),
    )
    .default([]),
});

/** Equipment (P09, DL-012): item-like entries. Price/burden kept as source
 * formatted strings — the adapter parses system-specific numeric forms. */
export const EquipmentEntrySchema = z.object({
  kind: z.literal("equipment"),
  ...entryBase,
  price: z.string().optional(),
  burden: z.string().optional(),
  category: z.string().optional(),
  /** Free-form scalar columns (damage, hidden/detached, skill…) as strings. */
  columns: z.record(z.string(), z.string()).default({}),
});

export const TableEntrySchema = z.object({
  kind: z.literal("table"),
  ...entryBase,
  /** Only bounded, ordinary dice; no expressions or data references. */
  formula: z
    .string()
    .regex(/^[1-9][0-9]?d[1-9][0-9]{0,3}$/)
    .optional(),
  results: z
    .array(
      z.object({
        text: z.string().min(1),
        weight: z.number().int().positive().default(1),
        /** Die-range coverage (P09, DL-012) for tables like d100 treasure. */
        range: z
          .object({
            min: z.number().int(),
            max: z.number().int(),
          })
          .refine(({ min, max }) => max >= min, {
            message: "range max must be >= min",
          })
          .optional(),
      }),
    )
    .min(1),
});

export const ContentEntrySchema = z.discriminatedUnion("kind", [
  JournalEntrySchema,
  FeatureEntrySchema,
  SpeciesEntrySchema,
  ClassEntrySchema,
  SubclassEntrySchema,
  BackgroundEntrySchema,
  AdversaryEntrySchema,
  TableEntrySchema,
  EquipmentEntrySchema,
]);

export type ContentEntryKind = z.infer<typeof ContentEntrySchema>["kind"];
export type ContentEntry = z.infer<typeof ContentEntrySchema>;

/* --------------------------------- bundle ----------------------------------- */

export const BundleSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Deterministic bundle id: hash(book fingerprint + sorted entry ids). */
    bundleId: ContentIdSchema,
    generatedAt: z.iso.datetime(),
    book: BookSourceSchema,
    entries: z.array(ContentEntrySchema).min(1),
    warnings: z.array(WarningSchema).default([]),
  })
  .superRefine(({ entries, book }, ctx) => {
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      if (seen.has(entry.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", index, "id"],
          message: "duplicate entry id",
        });
      }
      seen.add(entry.id);
      if (entry.provenance.book.fingerprint !== book.fingerprint) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", index, "provenance", "book", "fingerprint"],
          message: "entry fingerprint must match bundle book",
        });
      }
    });
  });

export type Bundle = z.infer<typeof BundleSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type Warning = z.infer<typeof WarningSchema>;
export type EntryBase = z.infer<typeof JournalEntrySchema>;
export type AdversaryEntry = z.infer<typeof AdversaryEntrySchema>;
export type TableEntry = z.infer<typeof TableEntrySchema>;
export type EquipmentEntry = z.infer<typeof EquipmentEntrySchema>;
export type Link = z.infer<typeof LinkSchema>;
export type ChoiceSet = z.infer<typeof ChoiceSetSchema>;
