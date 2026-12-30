// scripts/docs-import.mjs
//
// Copies documents, with their ids, from another project's docs folder into this one's.
//
//   npm --prefix agent-doc run docs:import -- --from <docs folder> --id <id>[,<id>…]
//        [--area-map core=build,workflow=workflow] [--dry-run]
//
// For a work record that has to be in two places: the documents named, and the notes and
// reports that point at them (a link from a note or a report to a named document, and from a
// report to such a note), each with
// its status, its date, its areas, its prose files and its place in the id ledger. The source
// is left as it is. Ids are kept, so a link between copied documents is kept, a link to a
// document that was not copied is dropped and counted, and a document this model already
// has is skipped when it is the same and refused when it is not.
//
// `--from` is a folder holding `data/` and `reports/` (a project's `agent-doc/docs`, or one
// taken out of a git ref: `git archive <ref> agent-doc/docs | tar -x -C <dir>`). The source's
// areas are its own: `--area-map from=to` names the area here each becomes, and an area it
// does not name must exist here already.

import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { areas, carriesEntries, docTypes, projectAxes } from "./docs-taxonomy.mjs";
import { DATA, DOCS, load, recordId } from "./docs-lib.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  return !v || v.startsWith("--") ? true : v;
};
const from = arg("from");
const wanted = typeof arg("id") === "string" ? arg("id").split(",").map((s) => s.trim()).filter(Boolean) : [];
const dryRun = process.argv.includes("--dry-run");
const areaMap = Object.fromEntries((typeof arg("area-map") === "string" ? arg("area-map").split(",") : []).map((p) => p.split("=")));

if (typeof from !== "string" || !wanted.length) {
  console.error(`usage: npm run docs:import -- --from <docs folder> --id <id>[,<id>…] [--area-map from=to,…] [--dry-run]`);
  process.exit(1);
}

const src = resolve(from);
const jsonl = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : []);
const docsDir = join(src, "data", "docs");
if (!existsSync(docsDir)) {
  console.error(`${docsDir} does not exist: --from names a folder holding data/ and reports/`);
  process.exit(1);
}
const source = new Map(readdirSync(docsDir).filter((f) => f.endsWith(".json")).map((f) => [f.replace(/\.json$/, ""), JSON.parse(readFileSync(join(docsDir, f), "utf8"))]));
const sourceLinks = jsonl(join(src, "data", "links.jsonl"));
const sourceTags = jsonl(join(src, "data", "tags.jsonl"));

const missing = wanted.filter((id) => !source.has(id));
if (missing.length) {
  console.error(`not in ${src}: ${missing.join(", ")}`);
  process.exit(1);
}

// The notes and reports that point at a chosen document come with it.
// (a report that documents a note that annotates a chosen document too, and so on).
const chosen = new Set(wanted);
for (let grew = true; grew; ) {
  grew = false;
  for (const l of sourceLinks) {
    const doc = source.get(l.from);
    if (chosen.has(l.to) && !chosen.has(l.from) && doc && (doc.type === "note" || doc.type === "report")) { chosen.add(l.from); grew = true; }
  }
}

const { byId: here } = load();
const problems = [];
const plan = [];
for (const id of chosen) {
  const doc = source.get(id);
  const spec = docTypes[doc.type];
  if (!spec) { problems.push(`${id}: type '${doc.type}' is not one of this model's types`); continue; }
  if (!(doc.status in spec.status)) { problems.push(`${id}: status '${doc.status}' is not valid for a ${doc.type} here`); continue; }
  const mine = here.get(id);
  if (mine) {
    const same = mine.type === doc.type && mine.title === doc.title && mine.status === doc.status;
    if (!same) problems.push(`${id} is already here and is not the same document (${mine.type}/${mine.status}: ${mine.title.slice(0, 60)})`);
    continue; // already here
  }
  const docAreas = [...new Set(sourceTags.filter((t) => t.doc === id && t.axis === "area").map((t) => areaMap[t.value] ?? t.value))];
  const bad = docAreas.filter((a) => !(a in areas));
  if (bad.length) { problems.push(`${id}: area ${bad.join(", ")} is not one of ${Object.keys(areas).join(", ")} (--area-map)`); continue; }
  const files = carriesEntries(doc.type) ? (doc.entries ?? []).map((e) => e.file).filter(Boolean) : [];
  for (const f of files) {
    if (!existsSync(join(src, f))) problems.push(`${id}: its file ${f} is not in ${src}`);
    if (existsSync(join(DOCS, f))) problems.push(`${id}: ${f} is already here`);
  }
  const axisTags = sourceTags.filter((t) => t.doc === id && t.axis in projectAxes);
  plan.push({ id, doc, areas: docAreas, axisTags, files });
}
if (problems.length) {
  console.error(`nothing copied: ${problems.length} problem(s)\n`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}

const incoming = new Set(plan.map((p) => p.id));
const known = (id) => incoming.has(id) || here.has(id);
const existingLinks = new Set(jsonl(join(DATA, "links.jsonl")).map((l) => `${l.from}\t${l.rel}\t${l.to}`));
const links = [];
const dropped = new Map();
for (const l of sourceLinks) {
  if (!incoming.has(l.from) && !incoming.has(l.to)) continue; // not about anything copied
  if (!known(l.from) || !known(l.to)) { dropped.set(l.rel, (dropped.get(l.rel) ?? 0) + 1); continue; }
  if (!existingLinks.has(`${l.from}\t${l.rel}\t${l.to}`)) links.push(l);
}
const orphans = plan.filter((p) => p.doc.parent_id && !known(p.doc.parent_id));

const count = (type) => plan.filter((p) => p.doc.type === type).length;
console.log(`${dryRun ? "would copy" : "copying"} ${plan.length} document(s) from ${src}: ${["task", "note", "report", "guide", "question", "design", "rule", "skill", "ticket"].filter(count).map((t) => `${count(t)} ${t}`).join(", ")}`);
console.log(`  ${chosen.size - plan.length} already here, ${links.length} link(s) kept, ${[...dropped.values()].reduce((a, b) => a + b, 0)} dropped${dropped.size ? ` (${[...dropped].map(([r, n]) => `${n} ${r}`).join(", ")}): the other end is not copied` : ""}`);
if (orphans.length) console.log(`  parent_id dropped on ${orphans.map((p) => p.id).join(", ")}: the parent is not copied`);
if (dryRun) { for (const p of plan) console.log(`  ${p.id.padEnd(14)} ${p.doc.status.padEnd(10)} ${p.areas.join("+").padEnd(18)} ${p.doc.title.slice(0, 80)}`); console.log("\n--dry-run: nothing written"); process.exit(0); }

mkdirSync(join(DATA, "docs"), { recursive: true });
for (const p of plan) {
  const doc = { ...p.doc };
  if (doc.parent_id && !known(doc.parent_id)) delete doc.parent_id;
  writeFileSync(join(DATA, "docs", `${p.id}.json`), JSON.stringify(doc, null, 2) + "\n");
  recordId(p.id, doc.at);
  for (const a of p.areas) appendFileSync(join(DATA, "tags.jsonl"), JSON.stringify({ doc: p.id, axis: "area", value: a }) + "\n");
  for (const t of p.axisTags) appendFileSync(join(DATA, "tags.jsonl"), JSON.stringify(t) + "\n");
  for (const f of p.files) {
    mkdirSync(dirname(join(DOCS, f)), { recursive: true });
    copyFileSync(join(src, f), join(DOCS, f));
  }
}
for (const l of links) appendFileSync(join(DATA, "links.jsonl"), JSON.stringify(l) + "\n");

const after = load();
if (after.problems.length) {
  console.error(`\ncopied, but the model has ${after.problems.length} problem(s):`);
  for (const p of after.problems.slice(0, 10)) console.error(`  ${p}`);
  process.exit(1);
}
console.log("\ndone. Next: docs:check");
