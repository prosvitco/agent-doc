// scripts/docs-entries.mjs
//
// The `docs:*` command names and the kit script each runs. One list, read by
// `docs:seed` and `docs:adopt`, which write a project's package.json from it.

export const COMMANDS = {
  "docs:show": "docs-show.mjs",
  "docs:new": "docs-new.mjs",
  "docs:set": "docs-set.mjs",
  "docs:link": "docs-link.mjs",
  "docs:check": "docs-check.mjs",
  "docs:db": "docs-db.mjs",
  "docs:query": "docs-query.mjs",
  "docs:now": "docs-now.mjs",
  "docs:rm": "docs-rm.mjs",
  "docs:migrate": "docs-migrate.mjs",
  "docs:vocab": "docs-vocab.mjs",
  "docs:import": "docs-import.mjs",
};

/** The project's `scripts`, running the kit's from `kitScripts` (a path from the project's agent-doc folder). */
export const scriptEntries = (kitScripts) =>
  Object.fromEntries(Object.entries(COMMANDS).map(([name, file]) => [name, `node ${kitScripts}/${file}`]));
