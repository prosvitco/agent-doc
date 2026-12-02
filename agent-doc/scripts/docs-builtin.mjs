// scripts/docs-builtin.mjs
//
// The one document the kit itself holds: `skill-docs-model`, the explanation of
// how to read and file documentation. It is the entry point every project's
// AGENTS.md quotes, so its id is the same everywhere and its text is the kit's,
// read from `seed/docs-model-skill.md`: a project keeps no copy, so a change to
// the explanation reaches every project that updates its kit checkout.
//
// It is a resource like any other to `docs:show`, `docs:query` and a link
// (`docs:new … --on skill-docs-model`), carries no area, and cannot be changed
// or removed through the project's data (`docs:set` and `docs:rm` refuse it).

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const KIT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const BUILTIN_ID = "skill-docs-model";

/** An entry's file begins `kit:` where it is the kit's, relative to the kit's folder; else relative to the project's docs. */
export const KIT_PREFIX = "kit:";

export const BUILTIN = {
  id: BUILTIN_ID,
  type: "skill",
  title: "Read and file documentation",
  status: "current",
  at: "2026-12-02",
  builtin: true,
  entries: [{ type: "prose", note: "How this model works", file: `${KIT_PREFIX}seed/docs-model-skill.md` }],
};

/** The path of a document entry's file, wherever it lives. */
export const entryPath = (docs, file) => (file.startsWith(KIT_PREFIX) ? join(KIT_ROOT, file.slice(KIT_PREFIX.length)) : join(docs, file));
