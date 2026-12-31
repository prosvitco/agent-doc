// scripts/docs-now.mjs
//
// The current main tasks and everything under them — what is being worked on,
// without a search of every open task. The idea and the data are in docs-current.mjs.
//
//   npm run docs:now                      the current tasks, each with its tree
//   npm run docs:now -- --all             …including what is landed or parked
//   npm run docs:now -- --related         …and the tasks only `relates_to` them
//   npm run docs:now -- add k3f           make a task current (any unambiguous prefix)
//   npm run docs:now -- rm k3f            take it off the list
//   npm run docs:now -- --prune           take off every complete one, without asking
//
// Main tasks are ordered newest-first by computed "last worked" time (commits naming
// an id, annotating notes, or filed date; ties keep registry order), and siblings
// inside each tree are ordered by their own subtree's last-worked time. A project
// that marks a field `orders: true` has siblings listed by that field first, with
// its value shown; those without it follow.
//
// A main task whose whole tree is landed or parked is COMPLETE, and the listing
// asks whether to take it off (a terminal asks; an agent is shown the question and
// the command, and relays it). `docs:set --status` asks the same when a status
// change is what completed it.

import { FINISHED, MAX_CURRENT, ORDER_FIELD, childIndex, clip, compareActivity, formatAge, lastNote, lastWorked, linkedTo, offerRemoval, readCurrent, tally, treeOf, writeCurrent } from "./docs-current.mjs";
import { load, resolveOrExit, today } from "./docs-lib.mjs";
import { priorities } from "./docs-taxonomy.mjs";

const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const words = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const VERBS = ["add", "rm"];
const [verb, ...targets] = VERBS.includes(words[0]) ? words : [undefined, ...words];

const { byId, links, problems } = load();
if (problems.length) {
  console.error(`docs — ${problems.length} problem(s); run \`npm run docs:check\`\n`);
  for (const p of problems.slice(0, 5)) console.error(`  ${p}`);
  process.exit(1);
}
let rows = readCurrent();
const known = new Set(["--all", "--related", "--prune"]);
for (const f of flags) if (!known.has(f)) { console.error(`unknown option ${f} — ${[...known].join(" ")}`); process.exit(1); }

// ---- add / rm ---------------------------------------------------------------

if (verb) {
  if (!targets.length) {
    console.error(`usage: npm run docs:now -- ${verb} <task> [<task>…]`);
    process.exit(1);
  }
  for (const raw of targets) {
    const id = resolveOrExit(raw, byId);
    const doc = byId.get(id);
    if (verb === "rm") {
      if (!rows.some((r) => r.task === id)) { console.error(`${id} is not current`); process.exit(1); }
      rows = rows.filter((r) => r.task !== id);
      console.log(`  off the current list: ${id} — ${doc.title}`);
      continue;
    }
    if (doc.type !== "task") { console.error(`${id} is a ${doc.type}; only a task can be current`); process.exit(1); }
    if (FINISHED.has(doc.status)) { console.error(`${id} is ${doc.status}; there is nothing left to work on`); process.exit(1); }
    if (rows.some((r) => r.task === id)) { console.error(`${id} is already current`); process.exit(1); }
    // A task under a current one is already listed there, and a current one under it
    // would be listed twice: keep one level of main task.
    for (const r of rows) {
      if (treeOf(r.task, byId).some((t) => t.doc.id === id)) { console.error(`${id} is already under current ${r.task}; it is listed there`); process.exit(1); }
      if (treeOf(id, byId).some((t) => t.doc.id === r.task)) { console.error(`${r.task} is current and under ${id}; take it off first (docs:now -- rm ${r.task}), then add ${id}`); process.exit(1); }
    }
    rows.push({ task: id, at: today() });
    console.log(`  now current: ${id} — ${doc.title}`);
    if (rows.length > MAX_CURRENT) console.log(`  ${rows.length} current tasks — more than ${MAX_CURRENT} is not a focus.`);
  }
  writeCurrent(rows);
  console.log(`\n  npm run docs:now`);
  process.exit(0);
}

// ---- the listing ------------------------------------------------------------

const width = Math.max(60, (process.stdout.columns || 120) - 2);
const all = flags.has("--all");
const rels = flags.has("--related") ? ["implements", "blocked_on", "relates_to"] : undefined;
const worked = lastWorked(byId, links);
const index = childIndex(byId, worked.subtree);
const ageOf = (doc) => formatAge(worked.subtree.get(doc.id)).padEnd(10);
const line = (indent, doc, extra = "", step = "") =>
  clip(`${" ".repeat(indent)}${step}${doc.id}  ${doc.status.padEnd(11)} ${(doc.priority ?? "").padEnd(6)} ${ageOf(doc)} ${doc.title}${extra}`, width);
const noteLine = (indent, note, on) =>
  clip(`${" ".repeat(indent)}· ${note.at} ${note.kind ?? "note"}${on ? ` (${on.id})` : ""}: ${note.title}`, width);

if (!rows.length) {
  console.log("Nothing is current.\n");
  const underway = [...byId.values()].filter((d) => d.type === "task" && d.status === "in-progress")
    .sort((a, b) => compareActivity(worked.subtree.get(b.id), worked.subtree.get(a.id)) || (priorities[a.priority]?.rank ?? 99) - (priorities[b.priority]?.rank ?? 99) || String(b.at).localeCompare(String(a.at)));
  if (underway.length) {
    console.log("In progress, newest first — candidates:\n");
    for (const d of underway.slice(0, 8)) console.log(line(2, d));
    if (underway.length > 8) console.log(`  … and ${underway.length - 8} more (docs:show -- --type task --status in-progress)`);
    console.log("");
  }
  console.log("  npm run docs:now -- add <task>");
  process.exit(0);
}

const ordered = rows
  .map((row, pos) => ({ row, pos, lw: worked.subtree.get(row.task) }))
  .sort((a, b) => compareActivity(b.lw, a.lw) || a.pos - b.pos);

ordered.forEach(({ row, lw }, i) => {
  const main = byId.get(row.task);
  const tree = treeOf(main.id, byId, index);
  const t = tally(main, tree);
  const parts = ["in-progress", "open", "landed", "parked", "cancelled", "superseded"].filter((s) => t.by[s]).map((s) => `${t.by[s]} ${s}`);
  const lastWorkedPart = lw ? ` · Last worked: ${lw.doc} on ${lw.at} (${lw.source})` : "";
  console.log(`${i + 1}. ${line(0, main)}`);
  console.log(`   ${t.total} task(s): ${parts.join(" · ")} · current since ${row.at ?? "?"}${lastWorkedPart}`);
  if (!FINISHED.has(main.status) && t.total > 1 && t.finished === t.total - 1) {
    console.log(`   all ${t.total - 1} subtask(s) are ${t.by.parked || t.by.cancelled || t.by.superseded ? "landed or closed" : "landed"} and this one is still ${main.status} — is it done?  npm run docs:set -- ${main.id} --status landed`);
  }

  // A task inside the tree whose own subtasks are all landed or parked while it is not: the same
  // question as for the main task, one level down, where it is easiest to lose.
  const kids = new Map();
  for (const { doc } of tree) if (doc.type === "task" && doc.parent_id) kids.set(doc.parent_id, [...(kids.get(doc.parent_id) ?? []), doc]);
  // A step column only in a tree where some task has one, so other listings read as before.
  const stepped = tree.some(({ doc }) => doc[ORDER_FIELD] !== undefined);
  const stepOf = (doc) => (stepped ? (doc[ORDER_FIELD] === undefined ? "" : `#${doc[ORDER_FIELD]}`).padEnd(5) : "");
  let hidden = 0;
  for (const { doc, depth } of tree) {
    if (!all && FINISHED.has(doc.status)) { hidden++; continue; }
    console.log(line(3 * depth, doc, "", stepOf(doc)));
    const sub = kids.get(doc.id) ?? [];
    if (doc.type === "task" && !FINISHED.has(doc.status) && sub.length && sub.every((k) => FINISHED.has(k.status))) {
      console.log(clip(`${" ".repeat(3 * depth + 2)}↳ all ${sub.length} subtask(s) are done and this one is still ${doc.status} — is it done?  docs:set -- ${doc.id} --status landed`, width));
    }
    if (doc.status === "in-progress") {
      const n = lastNote(doc.id, byId, links);
      if (n) console.log(noteLine(3 * depth + 2, n));
    }
  }
  if (hidden) console.log(`   (${hidden} finished hidden — --all shows them)`);

  const linked = linkedTo(main.id, tree, byId, links, rels).filter((x) => all || !FINISHED.has(x.doc.status));
  if (linked.length) {
    console.log("   linked:");
    for (const { doc, link } of linked) console.log(line(5, doc, `   [${link.from} ${link.rel} ${link.to}]`));
  }
  console.log("");
});

if (rows.length > MAX_CURRENT) console.log(`${rows.length} current tasks — more than ${MAX_CURRENT} is not a focus.\n`);

// A complete main task is a question, not a decision made for you.
const removed = await offerRemoval(rows, byId, { yes: flags.has("--prune") });
if (removed.length) process.exit(0);
