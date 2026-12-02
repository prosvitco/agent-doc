// scripts/docs-adopt.mjs
//
// Moves a project that carries its own copy of the kit onto this one.
//
//   node <kit>/agent-doc/scripts/docs-adopt.mjs <project-root> [--write]
//
// The project's `agent-doc/` folder had the scripts, `docs/taxonomy.mjs` (the kit's
// vocabulary with the project's areas in it) and its data. After: the data stays
// where it is; the project's own vocabulary — its areas and any type the kit does
// not have — becomes `agent-doc.json` at the root; `package.json` runs the scripts
// from this kit's folder; and the copied scripts, taxonomy and seed are removed.
// Its data stays, but for the project's copy of `skill-docs-model`, which is the kit's own document.
//
// Without `--write` it only says what it would do. The kit must already be where
// it will stay (a submodule's checkout): the scripts' path is written relative to it.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as kit from "../docs/taxonomy.mjs";
import { scriptEntries } from "./docs-entries.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] && !process.argv[2].startsWith("--") ? resolve(process.argv[2]) : null;
const write = process.argv.includes("--write");

if (!root) {
  console.error("usage: node <kit>/agent-doc/scripts/docs-adopt.mjs <project-root> [--write]");
  process.exit(1);
}
const folder = join(root, "agent-doc");
const taxonomyFile = join(folder, "docs", "taxonomy.mjs");
if (!existsSync(taxonomyFile) || !existsSync(join(folder, "package.json"))) {
  console.error(`${folder} has no package.json and docs/taxonomy.mjs: nothing to adopt (a project already on the kit has an agent-doc.json)`);
  process.exit(1);
}
if (existsSync(join(root, "agent-doc.json"))) {
  console.error(`${join(root, "agent-doc.json")} exists: this project is adopted already`);
  process.exit(1);
}

const mine = await import(pathToFileURL(taxonomyFile).href);
const types = Object.fromEntries(Object.entries(mine.docTypes).filter(([name]) => !(name in kit.docTypes)));

// What the project changed in a type the kit has, or in the general vocabularies, is not carried: say so.
const differs = [];
for (const [name, spec] of Object.entries(mine.docTypes)) {
  if (name in kit.docTypes && JSON.stringify(spec) !== JSON.stringify(kit.docTypes[name])) differs.push(`type '${name}' is not the kit's`);
}
for (const v of ["noteTypes", "linkRels", "singularRels", "reportEntryTypes", "sourceSystems", "priorities"]) {
  if (JSON.stringify(mine[v]) !== JSON.stringify(kit[v])) differs.push(`${v} is not the kit's`);
}
if (differs.length) {
  console.error(`${taxonomyFile} differs from the kit's beyond areas and added types, which agent-doc.json cannot carry:\n  ${differs.join("\n  ")}\nPut it in the kit (it is general) or leave it out, then adopt.`);
  process.exit(1);
}

const config = { data: "agent-doc/docs", areas: mine.areas, ...(Object.keys(types).length ? { types } : {}) };
const kitScripts = relative(folder, HERE) || ".";
const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
const kept = Object.fromEntries(Object.entries(pkg.scripts ?? {}).filter(([k]) => !k.startsWith("docs:")));
pkg.scripts = { ...kept, ...scriptEntries(kitScripts) };

const removals = ["scripts", join("docs", "taxonomy.mjs"), "seed"].map((p) => join(folder, p)).filter(existsSync);
// The project's copy of the skill is the kit's own document now (docs-builtin.mjs): its files go, and its
// tag. The id stays in ids.jsonl, which is never pruned.
const SKILL = "skill-docs-model";
const skillFiles = [join(folder, "docs", "data", "docs", `${SKILL}.json`), join(folder, "docs", "reports", "skill", SKILL)].filter(existsSync);
console.log(`${write ? "adopting" : "would adopt"} ${root}\n`);
console.log(`  agent-doc.json   data agent-doc/docs, ${Object.keys(config.areas).length} area(s)${Object.keys(types).length ? `, type(s) ${Object.keys(types).join(", ")}` : ""}`);
console.log(`  agent-doc/package.json   docs:* run ${kitScripts}/…`);
for (const r of [...removals, ...skillFiles]) console.log(`  remove ${relative(root, r)}`);
if (skillFiles.length) console.log(`  (the project's copy of ${SKILL}, a document of the kit's now)`);
if (!write) { console.log("\nnothing written: pass --write"); process.exit(0); }

writeFileSync(join(root, "agent-doc.json"), JSON.stringify(config, null, 2) + "\n");
writeFileSync(join(folder, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
for (const r of [...removals, ...skillFiles]) rmSync(r, { recursive: true, force: true });
const tagsFile = join(folder, "docs", "data", "tags.jsonl");
if (skillFiles.length && existsSync(tagsFile)) {
  const rows = readFileSync(tagsFile, "utf8").split("\n").filter((l) => l.trim() && JSON.parse(l).doc !== SKILL);
  writeFileSync(tagsFile, rows.length ? rows.join("\n") + "\n" : "");
}
console.log(`\ndone. Next: npm --prefix agent-doc run docs:check`);
