# TomeShare Character Creator

The TomeShare character creator provides a guided, safe, wizard-style character creation flow inside Foundry VTT for `dnd5e` characters.

## Features

- **Guided Steps**: Walks players through Class, Background, Species (Race), Features, Spells, and Equipment.
- **Actor Owner Checks**: Restricts access and creation strictly to owners of character actors (`actor.type === 'character' && actor.isOwner === true`).
- **Revalidated World Packs**: Only accesses visible, local Foundry world compendiums (`world.*`) containing properly flagged TomeShare schema v1 items (`flags.tomeshare.schemaVersion === 1`).
- **Security & Anti-Spoofing**: Rechecks source documents upon selection and during native advancement completion. Blocks external UUIDs, unimported grants, nested or open-ended choice pickers, and forged compendium sources.
- **Native Advancement Integration**: Integrates directly with `dnd5e`'s `AdvancementManager` for classes and features with progressions, while intercepting and vetting completed creates to prevent unapproved items.
- **Duplicate Protection**: Prevents duplicate applications of the same entry or item type.
- **Synthetically Tested**: Fully verified via Vitest unit tests simulating Foundry collections, actors, and advancement managers.
