// scripts/docs-seed.mjs
//
// Copies this documentation model into another project.
//
//   node <kit>/agent-doc/scripts/docs-seed.mjs <project-root>
//   node <kit>/agent-doc/scripts/docs-seed.mjs <project-root> --force
//
// WHAT TRAVELS AND WHAT DOES NOT
//
// The scripts do NOT travel: a project runs the kit's, from where the kit is checked
// out (a git submodule, say), and names its own data and vocabulary in `agent-doc.json`
// at its root (docs-config.mjs). What the seed writes is that file, the project's
// `agent-doc/` folder (a package.json running the kit's scripts, an empty model, the
// skill that explains it). The DATA does
// not — a new project starts with an empty model and one document, the skill
// that explains it, so `docs:show` answers something on the first run rather
// than printing an empty table.
//
// `areas` is the one part of the taxonomy that is project-specific: it is that
// project's own layers, not a general vocabulary. The seed rewrites it to a
// placeholder and says so loudly, because a stale area list inherited from
// another codebase is worse than no area list — it validates, so nothing ever
// prompts anyone to fix it.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { scriptEntries } from "./docs-entries.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

/** Seed assets live OUTSIDE docs/, so clearing the model cannot delete them. */
const SKILL = join(ROOT, "seed", "docs-model-skill.md");
const AGENTS_EXAMPLE = join(ROOT, "AGENTS.md.example");

/** areas is the project's own layers — never inherited from another codebase. */
const PLACEHOLDER_AREAS = {
  core: "replace me: one of this project's layers. The list is closed, and every document carries at least one",
  workflow: "tooling, docs, entry points",
};

const target = process.argv[2];
const force = process.argv.includes("--force");

if (!target || target.startsWith("--")) {
  console.error(`usage: node <kit>/agent-doc/scripts/docs-seed.mjs <project-root> [--force]

Starts the docs model in a project: agent-doc.json at its root, an agent-doc/ folder
with an empty model and the skill that explains it, and docs:* scripts that run THIS
kit's. Run it from the kit where it will stay (a submodule's checkout): the scripts'
path is written relative to it.`);
  process.exit(1);
}

if (!existsSync(SKILL)) {
  console.error(`missing seed asset: ${SKILL}

This file is the explanation a new project starts with, and it is NOT part of
the docs model — \`docs:rm\` cannot reach it and clearing the model does not
remove it. If it is gone, someone deleted seed/ by hand; restore it from git
rather than seeding a project with no explanation in it.`);
  process.exit(1);
}

const dest = resolve(process.cwd(), target);
if (!existsSync(dest)) {
  console.error(`no such directory: ${dest}`);
  process.exit(1);
}

const folder = join(dest, "agent-doc");
const destDocs = join(folder, "docs");
if ((existsSync(join(destDocs, "data", "docs")) || existsSync(join(dest, "agent-doc.json"))) && !force) {
  console.error(`${dest} already has a model or an agent-doc.json — pass --force to overwrite them (this EMPTIES the model)`);
  process.exit(1);
}

const wrote = [];
const write = (rel, body) => {
  const p = join(dest, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, body);
  wrote.push(rel);
};

write("agent-doc.json", JSON.stringify({ data: "agent-doc/docs", areas: PLACEHOLDER_AREAS }, null, 2) + "\n");
write("agent-doc/package.json", JSON.stringify({
  name: "agent-doc", private: true, type: "module", scripts: scriptEntries(relative(folder, HERE)),
}, null, 2) + "\n");

// A template for the TARGET project's root AGENTS.md: points agents at the
// model and tells providers to symlink (CLAUDE.md → AGENTS.md), never copy.
if (existsSync(AGENTS_EXAMPLE)) {
  copyFileSync(AGENTS_EXAMPLE, join(folder, "AGENTS.md.example"));
  wrote.push("agent-doc/AGENTS.md.example");
}

// ---- an empty model, plus the one document that explains it --------------
//
// THE ONE HAND-PICKED ID IN THE MODEL: `skill-docs-model`.
//
// Everywhere else the id is minted and never typed, for the reasons in
// `docs-id.mjs`. This document is the exception because it is the ENTRY POINT —
// AGENTS.md, INSTALL.md and this file's own closing instructions all tell a
// reader to run `docs:show -- --id skill-docs-model`, and they are written
// before the database they refer to exists. A minted id would make that line
// different in every install, which means it could not be written down at all.
// It is identical in every seeded project, which is the property that matters.
const SEED_ID = "skill-docs-model";
const seedAt = new Date().toISOString().slice(0, 10);

mkdirSync(join(destDocs, "data", "docs"), { recursive: true });
write("agent-doc/docs/data/links.jsonl", "");
write("agent-doc/docs/data/tags.jsonl", JSON.stringify({ doc: SEED_ID, axis: "area", value: "workflow" }) + "\n");
// The ledger starts with the one id in use. An empty ledger plus a live document
// is a model `docs:check` refuses, exactly as it should: an id nothing recorded
// is an id `mintId` could hand out twice.
write("agent-doc/docs/data/ids.jsonl", JSON.stringify({ id: SEED_ID, at: seedAt }) + "\n");
// The skill text is an ASSET OF THE SEED, not a live document. Read from a live
// document it would couple the boilerplate to one document id — deleting that
// document silently breaks seeding for every future project. It lives in seed/,
// outside docs/ entirely, so clearing the model cannot reach it.
write(`agent-doc/docs/reports/skill/${SEED_ID}/index.md`, readFileSync(SKILL, "utf8"));
write(`agent-doc/docs/data/docs/${SEED_ID}.json`, JSON.stringify({
  id: SEED_ID,
  type: "skill",
  title: "Read and file documentation",
  status: "current",
  at: seedAt,
  entries: [{ type: "prose", note: "How this model works", file: `reports/skill/${SEED_ID}/index.md` }],
}, null, 2) + "\n");

const gi = join(folder, ".gitignore");
const giBody = existsSync(gi) ? readFileSync(gi, "utf8") : "";
if (!giBody.includes(".docs.db")) {
  writeFileSync(gi, `${giBody}${giBody.endsWith("\n") || !giBody ? "" : "\n"}docs/data/.docs.db*\n`);
  wrote.push("agent-doc/.gitignore — the derived DB");
}

console.log(`seeded ${dest}\n`);
for (const w of wrote) console.log(`  ${w}`);
console.log(`
NEXT, in order:

  1. edit agent-doc.json — replace \`areas\` with this project's layers
  2. npm --prefix agent-doc run docs:check          # should pass with 1 resource
  3. npm --prefix agent-doc run docs:show -- --id ${SEED_ID}   # the skill explains the rest
  4. copy agent-doc/AGENTS.md.example to the project root as AGENTS.md, then symlink
     every provider file to it:  ln -s AGENTS.md CLAUDE.md

Nothing else needs installing: plain ESM, node:sqlite, no dependencies.`);
