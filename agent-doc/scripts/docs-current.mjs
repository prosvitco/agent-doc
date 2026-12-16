// scripts/docs-current.mjs
//
// The registry of CURRENT main tasks: the two or three pieces of work being done
// now, kept apart from the hundreds of open tasks that bury them.
//
// WHY A REGISTRY AND NOT A STATUS
//
// `in-progress` cannot say "this is what I am on today". Umbrella tasks sit in it
// for months, and a subtask filed with `--on` instead of `--parent` is attached to
// nothing, so a walk down from the task never meets it. The questions this answers
// — what am I working on, and what hangs off it — need a short list that a person
// chose, and a tree under each entry that a program can read without searching
// every open task.
//
// WHERE IT LIVES
//
// `docs/data/current.jsonl` IN THE PROJECT, one row per main task, in the order
// they were added: {"task": "task-k3f9x2", "at": "2026-12-15"}. The kit holds this
// code and no data. JSONL, like every other relation in the model, so two branches
// that each add a row merge cleanly; an array in one JSON file would conflict.
//
// A SECOND, SMALLER LIST: WORKING NOW
//
// `docs/data/working.jsonl` flags the tasks being worked on RIGHT NOW — usually one,
// inside a current main task's tree: {"task": "task-k3f9x2", "at": "2026-12-16"}.
// `in-progress` cannot say this: it means "partially built", and umbrella tasks sit
// in it for months. The flag is set by `docs:now -- start`, cleared by `stop`, and
// cleared by itself when the task leaves `in-progress` (landed, parked, or back to
// open): a flag that outlives the work is the same lie `in-progress` told.
//
// WHAT "UNDER" A MAIN TASK MEANS
//
//   the tree     every document reached from it by `parent_id`, however deep
//   linked       tasks joined to it or to anything in its tree by `implements` or
//                `blocked_on`, either direction — work that belongs to it without
//                having been filed as a child
//   related      `relates_to` tasks, only on request: 448 of them in one project,
//                most of them incidental
//
// A main task is COMPLETE when it and every task in its tree are landed or parked.
// Linked tasks do not count: they can belong to several mains at once.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { priorities } from "./docs-taxonomy.mjs";
import { DATA } from "./docs-id.mjs";

export const CURRENT_FILE = join(DATA, "current.jsonl");
export const WORKING_FILE = join(DATA, "working.jsonl");

/** A flag older than this many days is probably left over; said by docs:now and docs:check, never acted on. */
export const STALE_DAYS = 7


/** More current mains than this and the list has stopped being a focus. Reported, never refused. */
export const MAX_CURRENT = 3;

/** A task in one of these needs nothing more done. */
export const FINISHED = new Set(["landed", "parked"]);

/** In the order they are worth looking at: what is under way first, what is over last. */
const STATUS_ORDER = { "in-progress": 0, open: 1, landed: 2, parked: 3 };

/** The rows of a one-task-per-line list, in file order; `fail` is told about each bad line. */
function readRows(file, name, fail) {
  if (!existsSync(file)) return [];
  const rows = [];
  readFileSync(file, "utf8").split("\n").forEach((line, n) => {
    if (!line.trim()) return;
    let row;
    try { row = JSON.parse(line); } catch { return fail(`${name}:${n + 1}: invalid JSON`); }
    if (typeof row.task !== "string") return fail(`${name}:${n + 1}: no 'task'`);
    rows.push(row);
  });
  return rows;
}
const writeRows = (file, rows) => writeFileSync(file, rows.length ? `${rows.map((r) => JSON.stringify(r)).join("\n")}\n` : "");

/** The rows of current.jsonl, in file order; `fail` is told about each bad line. */
export const readCurrent = (fail = () => {}) => readRows(CURRENT_FILE, "current.jsonl", fail);
export const writeCurrent = (rows) => writeRows(CURRENT_FILE, rows);

/** The rows of working.jsonl: the tasks flagged as being worked on now. */
export const readWorking = (fail = () => {}) => readRows(WORKING_FILE, "working.jsonl", fail);
export const writeWorking = (rows) => writeRows(WORKING_FILE, rows);

/** Hard problems: a row the model cannot stand behind. */
export function currentProblems(rows, byId, name = "current.jsonl", what = "current") {
  const problems = [];
  const seen = new Set();
  for (const r of rows) {
    const doc = byId.get(r.task);
    if (!doc) problems.push(`${name}: '${r.task}' does not exist`);
    else if (doc.type !== "task") problems.push(`${name}: '${r.task}' is a ${doc.type}; only a task can be ${what}`);
    if (seen.has(r.task)) problems.push(`${name}: '${r.task}' is listed twice`);
    seen.add(r.task);
  }
  return problems;
}

/** Whole days from a YYYY-MM-DD to today. */
export function ageDays(at, now = new Date()) {
  const t = Date.parse(`${at}T00:00:00Z`);
  return Number.isNaN(t) ? undefined : Math.max(0, Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - t) / 86400000));
}

/** The flagged tasks that are not (or no longer) in progress; used to say it, and by docs:set to clear. */
export function workingWarnings(working, byId, { now = new Date(), stale = true } = {}) {
  const out = [];
  if (working.length > MAX_CURRENT) out.push(`${working.length} tasks flagged as working — more than ${MAX_CURRENT} is not one thing at a time; docs:now -- stop <id>`);
  for (const w of working) {
    const doc = byId.get(w.task);
    if (!doc || doc.type !== "task") continue;
    if (doc.status !== "in-progress") out.push(`${doc.id} is flagged as working but is ${doc.status} — docs:now -- stop ${doc.id}`);
    const age = ageDays(w.at, now);
    if (stale && age !== undefined && age > STALE_DAYS) out.push(`${doc.id} has been flagged as working for ${age} days — still on it? (docs:now -- stop ${doc.id})`);
  }
  return out;
}

const prank = (d) => priorities[d.priority]?.rank ?? 99;

/** parent id → its children, ordered. */
function childIndex(byId) {
  const index = new Map();
  for (const d of byId.values()) {
    if (!d.parent_id) continue;
    if (!index.has(d.parent_id)) index.set(d.parent_id, []);
    index.get(d.parent_id).push(d);
  }
  const order = (a, b) =>
    (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
    prank(a) - prank(b) ||
    String(a.at).localeCompare(String(b.at)) ||
    a.id.localeCompare(b.id);
  for (const list of index.values()) list.sort(order);
  return index;
}

/** Every document under `id` by parent_id, depth-first in display order: [{doc, depth}]. */
export function treeOf(id, byId, index = childIndex(byId)) {
  const out = [];
  const seen = new Set([id]);
  const walk = (parent, depth) => {
    for (const doc of index.get(parent) ?? []) {
      if (seen.has(doc.id)) continue; // load() rejects a cycle; this keeps a bad model from looping
      seen.add(doc.id);
      out.push({ doc, depth });
      walk(doc.id, depth + 1);
    }
  };
  walk(id, 1);
  return out;
}

/**
 * Tasks outside the tree that are joined to the main task or anything in its tree.
 * `rels` is what counts as joined; each result says by which row.
 */
export function linkedTo(id, tree, byId, links, rels = ["implements", "blocked_on"]) {
  const members = new Set([id, ...tree.map((t) => t.doc.id)]);
  const found = new Map();
  for (const l of links) {
    if (!rels.includes(l.rel)) continue;
    const inFrom = members.has(l.from);
    const inTo = members.has(l.to);
    if (inFrom === inTo) continue;
    const other = byId.get(inFrom ? l.to : l.from);
    if (other?.type !== "task" || found.has(other.id)) continue;
    found.set(other.id, { doc: other, link: l });
  }
  return [...found.values()].sort((a, b) => (STATUS_ORDER[a.doc.status] ?? 9) - (STATUS_ORDER[b.doc.status] ?? 9) || String(a.doc.at).localeCompare(String(b.doc.at)));
}

/** Counts of the TASKS in a tree, by status. */
export function tally(main, tree) {
  const tasks = [main, ...tree.map((t) => t.doc)].filter((d) => d.type === "task");
  const by = {};
  for (const t of tasks) by[t.status] = (by[t.status] ?? 0) + 1;
  const finished = tasks.filter((t) => FINISHED.has(t.status)).length;
  return { by, total: tasks.length, finished, complete: finished === tasks.length };
}

/** The newest note annotating `id`: latest date, and among equals the one appended last. */
export function lastNote(id, byId, links) {
  let best;
  links.forEach((l, i) => {
    if (l.rel !== "annotates" || l.to !== id) return;
    const note = byId.get(l.from);
    if (!note) return;
    if (!best || String(note.at) >= String(best.note.at)) best = { note, row: i };
  });
  return best?.note;
}

/** The newest note anywhere in a main task's tree (itself included), with the document it is on. */
export function lastActivity(main, tree, byId, links) {
  let best;
  for (const doc of [main, ...tree.map((t) => t.doc)]) {
    const note = lastNote(doc.id, byId, links);
    if (note && (!best || String(note.at) > String(best.note.at))) best = { note, on: doc };
  }
  return best;
}

/** The current mains that are COMPLETE: the main task and everything under it landed or parked. */
export function completeMains(rows, byId) {
  const index = childIndex(byId);
  return rows
    .map((r) => byId.get(r.task))
    .filter(Boolean)
    .filter((main) => tally(main, treeOf(main.id, byId, index)).complete);
}

/**
 * Current mains whose subtasks are ALL landed or parked while the task itself is still open or
 * in progress: the work under it is done and only the decision to land it is left. Said, not asked —
 * landing a task is a judgement about the task, not about its list.
 */
export function readyMains(rows, byId) {
  const index = childIndex(byId);
  const ready = [];
  for (const r of rows) {
    const main = byId.get(r.task);
    if (!main || FINISHED.has(main.status)) continue;
    const tree = treeOf(main.id, byId, index);
    const t = tally(main, tree);
    if (t.total > 1 && t.finished === t.total - 1) ready.push({ main, subtasks: t.total - 1 });
  }
  return ready;
}

/** What `docs:check` says without failing: true statements a person would want to act on. */
export function currentWarnings(rows, byId) {
  const warnings = [];
  const index = childIndex(byId);
  if (rows.length > MAX_CURRENT) {
    warnings.push(`${rows.length} current tasks — more than ${MAX_CURRENT} is not a focus; finish one or take one off with docs:now -- rm <id>`);
  }
  const ids = new Set(rows.map((r) => r.task));
  for (const r of rows) {
    const main = byId.get(r.task);
    if (!main || main.type !== "task") continue;
    const tree = treeOf(main.id, byId, index);
    const t = tally(main, tree);
    if (!FINISHED.has(main.status) && t.total > 1 && t.finished === t.total - 1) warnings.push(`${main.id} is current, still ${main.status}, and all ${t.total - 1} subtask(s) are landed or parked — land it (docs:set -- ${main.id} --status landed) or file what is left`);
    if (t.complete) warnings.push(`${main.id} is current and complete (${t.total === 1 ? `it is ${main.status}` : `it and its ${t.total - 1} subtask(s) are landed or parked`}) — docs:now -- rm ${main.id}`);
    else if (FINISHED.has(main.status)) warnings.push(`${main.id} is ${main.status} but ${t.total - t.finished} subtask(s) are still open — finish or park them, or take it off current`);
    for (const { doc } of tree) if (ids.has(doc.id)) warnings.push(`${doc.id} is current and also under current ${main.id} — keep one of them`);
  }
  return warnings;
}

/** Cut a line to the width, with an ellipsis. */
export const clip = (text, width) => (text.length <= width ? text : `${text.slice(0, Math.max(0, width - 1))}…`);

/**
 * Ask whether each COMPLETE main task should come off the current list, and do it where the answer is yes.
 *
 * Landing the last task of a main task is the moment the list goes stale, and nothing else
 * notices: so whoever finishes the work is asked, once, there. The answer is theirs:
 *   a terminal asks `y/N`;
 *   `yes` (the `--prune` flag) answers yes for everything;
 *   anything else — an agent, a pipe, CI — has nobody to ask, so the question is PRINTED with the
 *   command that answers it, and nothing is removed. An agent relays the question; it does not decide.
 *
 * Returns the ids taken off.
 */
export async function offerRemoval(rows, byId, { yes = false } = {}) {
  const complete = completeMains(rows, byId);
  if (!complete.length) return [];
  const interactive = !yes && process.stdin.isTTY && process.stdout.isTTY;
  const index = childIndex(byId);
  const removed = [];

  let rl;
  if (interactive) {
    const { createInterface } = await import("node:readline/promises");
    rl = createInterface({ input: process.stdin, output: process.stdout });
  }
  for (const main of complete) {
    const t = tally(main, treeOf(main.id, byId, index));
    const what = `${main.id} — ${main.title}\n  ${t.total === 1 ? "it is" : `it and its ${t.total - 1} subtask(s) are all`} ${t.total === 1 ? main.status : "landed or parked"}.`;
    if (yes) {
      removed.push(main.id);
      console.log(`\n${what}\n  taken off the current list.`);
    } else if (rl) {
      const answer = (await rl.question(`\n${what}\n  Take it off the current list? [y/N] `)).trim().toLowerCase();
      if (answer === "y" || answer === "yes") removed.push(main.id);
    } else {
      console.log(`\n${what}\n  Take it off the current list?  npm run docs:now -- rm ${main.id}`);
    }
  }
  rl?.close();

  if (removed.length) {
    writeCurrent(rows.filter((r) => !removed.includes(r.task)));
    console.log(`\n  ${removed.length} taken off the current list: ${removed.join(" ")}`);
  }
  return removed;
}
