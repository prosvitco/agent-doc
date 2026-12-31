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

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { priorities, projectFields } from "./docs-taxonomy.mjs";
import { DATA, ROOT } from "./docs-id.mjs";

export const CURRENT_FILE = join(DATA, "current.jsonl");

/** More current mains than this and the list has stopped being a focus. Reported, never refused. */
export const MAX_CURRENT = 3;

/** A task in one of these needs nothing more done. */
export const FINISHED = new Set(["landed", "parked", "cancelled", "superseded"]);

/** In the order they are worth looking at: what is under way first, what is over last. */
const STATUS_ORDER = { "in-progress": 0, open: 1, landed: 2, parked: 3, cancelled: 4, superseded: 5 };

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

/** Hard problems: a row the model cannot stand behind. */
export function currentProblems(rows, byId) {
  const problems = [];
  const seen = new Set();
  for (const r of rows) {
    const doc = byId.get(r.task);
    if (!doc) problems.push(`current.jsonl: '${r.task}' does not exist`);
    else if (doc.type !== "task") problems.push(`current.jsonl: '${r.task}' is a ${doc.type}; only a task can be current`);
    if (seen.has(r.task)) problems.push(`current.jsonl: '${r.task}' is listed twice`);
    seen.add(r.task);
  }
  return problems;
}

/** Whole UTC days from a YYYY-MM-DD to today (UTC, matching `today()`). */
export function ageDays(at, now = new Date()) {
  const t = Date.parse(`${at}T00:00:00Z`);
  return Number.isNaN(t) ? undefined : Math.max(0, Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - t) / 86400000));
}

/** Short human age for a last-worked record: `today`, `2d ago`, or the YYYY-MM-DD date when older than a month. */
export function formatAge(activity, now = new Date()) {
  if (!activity?.at) return "";
  const days = ageDays(activity.at, now);
  if (days === undefined) return activity.at;
  if (days === 0) return "today";
  if (days <= 30) return `${days}d ago`;
  return activity.at;
}

const SOURCE_RANK = { commit: 2, note: 1, filed: 0 };
const COMMIT_ID_RE = /(?<![a-zA-Z0-9_-])([a-z]+-[0-9a-z][0-9a-z-]*)(?![a-zA-Z0-9_-])/g;
const parseDay = (at) => (at ? Date.parse(`${at}T00:00:00Z`) : NaN);

/** Positive when `a` is newer than `b`; same-timestamp ties prefer commit > note > filed. */
export function compareActivity(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  return a.ms - b.ms || (SOURCE_RANK[a.source] ?? 0) - (SOURCE_RANK[b.source] ?? 0);
}

/**
 * Newest commit time per document id, from one `git log` pass over the project's repository.
 * Only commits whose message names the whole id (word-boundary) count; ids that are not
 * documents are ignored. Returns an empty map with no git repository or no commits.
 */
export function commitTimes(byId, cwd = ROOT) {
  let out;
  try {
    out = execFileSync("git", ["log", "--format=%cI%x01%B%x02"], {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return new Map();
  }
  const latest = new Map();
  for (const record of out.split("\x02")) {
    const sep = record.indexOf("\x01");
    if (sep < 0) continue;
    const iso = record.slice(0, sep).trim();
    const msg = record.slice(sep + 1);
    if (!iso || !msg) continue;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) continue;
    const at = new Date(ms).toISOString().slice(0, 10);
    COMMIT_ID_RE.lastIndex = 0;
    let m;
    while ((m = COMMIT_ID_RE.exec(msg)) !== null) {
      const id = m[1];
      if (!byId.has(id)) continue;
      const prev = latest.get(id);
      if (!prev || ms > prev.ms) latest.set(id, { ms, at });
    }
  }
  return latest;
}

/**
 * Computed "last worked" time for every document and every subtree — nothing is stored.
 *
 * For a single document, the newest of:
 *   (a) a commit whose message names its id,
 *   (b) the `at` of a note that annotates it,
 *   (c) its own `at` (the day it was filed).
 * A tree's value is the newest over the document and all its descendants, remembering which
 * document and which source (`commit`, `note`, `filed`) gave it.
 */
export function lastWorked(byId, links, { cwd = ROOT } = {}) {
  const commits = commitTimes(byId, cwd);
  const noteLatest = new Map();
  for (const l of links) {
    if (l.rel !== "annotates") continue;
    const note = byId.get(l.from);
    if (!note?.at) continue;
    const ms = parseDay(note.at);
    if (Number.isNaN(ms)) continue;
    const prev = noteLatest.get(l.to);
    if (!prev || ms > prev.ms) noteLatest.set(l.to, { ms, at: note.at });
  }

  const byDoc = new Map();
  for (const doc of byId.values()) {
    let best;
    const tryBetter = (cand) => {
      if (cand && !Number.isNaN(cand.ms) && compareActivity(cand, best) > 0) best = cand;
    };
    const filedMs = parseDay(doc.at);
    if (!Number.isNaN(filedMs)) tryBetter({ ms: filedMs, at: doc.at, source: "filed", doc: doc.id });
    const note = noteLatest.get(doc.id);
    if (note) tryBetter({ ms: note.ms, at: note.at, source: "note", doc: doc.id });
    const commit = commits.get(doc.id);
    if (commit) tryBetter({ ms: commit.ms, at: commit.at, source: "commit", doc: doc.id });
    if (best) byDoc.set(doc.id, best);
  }

  const children = new Map();
  for (const doc of [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!doc.parent_id) continue;
    if (!children.has(doc.parent_id)) children.set(doc.parent_id, []);
    children.get(doc.parent_id).push(doc.id);
  }

  const subtree = new Map();
  const compute = (id, visiting) => {
    if (subtree.has(id)) return subtree.get(id);
    let best = byDoc.get(id);
    for (const cid of children.get(id) ?? []) {
      if (visiting.has(cid)) continue;
      visiting.add(cid);
      const childBest = compute(cid, visiting);
      visiting.delete(cid);
      if (compareActivity(childBest, best) > 0) best = childBest;
    }
    if (best) subtree.set(id, best);
    return best;
  };
  for (const id of byId.keys()) compute(id, new Set([id]));

  return { byDoc, subtree };
}

const prank = (d) => priorities[d.priority]?.rank ?? 99;

/** The field a project marks with `orders: true` (agent-doc.json), or undefined. */
export const ORDER_FIELD = Object.keys(projectFields).find((name) => projectFields[name].orders);

/** By the order field, numbers as numbers; a document without it after every one with it. */
function byOrder(a, b) {
  const [x, y] = [a[ORDER_FIELD], b[ORDER_FIELD]];
  if (x === undefined || y === undefined) return (x === undefined) - (y === undefined);
  return String(x).localeCompare(String(y), undefined, { numeric: true });
}

/** parent id → its children, ordered: by the order field first, then by subtree last-worked newest first when provided. */
export function childIndex(byId, subtreeWorked) {
  const index = new Map();
  for (const d of byId.values()) {
    if (!d.parent_id) continue;
    if (!index.has(d.parent_id)) index.set(d.parent_id, []);
    index.get(d.parent_id).push(d);
  }
  const order = subtreeWorked
    ? (a, b) =>
        byOrder(a, b) ||
        compareActivity(subtreeWorked.get(b.id), subtreeWorked.get(a.id)) ||
        (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) ||
        prank(a) - prank(b) ||
        String(b.at).localeCompare(String(a.at)) ||
        a.id.localeCompare(b.id)
    : (a, b) =>
        byOrder(a, b) ||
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
