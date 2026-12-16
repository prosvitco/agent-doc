// The current-main-tasks registry, end to end: the real scripts, run against a
// throwaway project (its own agent-doc.json and data folder), never the kit's.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts");

function project() {
  const root = mkdtempSync(join(tmpdir(), "agent-doc-now-"));
  writeFileSync(join(root, "agent-doc.json"), JSON.stringify({ data: "docs", areas: { core: "everything" } }));
  mkdirSync(join(root, "docs", "data", "docs"), { recursive: true });
  const run = (script, ...args) => {
    const r = spawnSync(process.execPath, [join(SCRIPTS, `docs-${script}.mjs`), ...args], {
      cwd: root, encoding: "utf8", env: { ...process.env, AGENT_DOC_CONFIG: join(root, "agent-doc.json") },
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const file = (type, title, ...more) => {
    const r = run("new", type, title, "--area", "core", ...more);
    assert.equal(r.code, 0, r.out);
    return r.out.match(new RegExp(`${type}/(${type}-\\w+)`))[1];
  };
  const current = () => (existsSync(join(root, "docs/data/current.jsonl")) ? readFileSync(join(root, "docs/data/current.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).task) : []);
  return { root, run, file, current, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("lists a current task with its subtree, hiding what is finished", () => {
  const p = project();
  try {
    const main = p.file("task", "Main work");
    const child = p.file("task", "Child open", "--parent", main);
    const grand = p.file("task", "Grandchild", "--parent", child);
    const done = p.file("task", "Child landed", "--parent", main);
    assert.equal(p.run("set", done, "--status", "landed").code, 0);
    assert.equal(p.run("now", "add", main).code, 0);

    const r = p.run("now");
    assert.equal(r.code, 0, r.out);
    for (const id of [main, child, grand]) assert.match(r.out, new RegExp(id));
    assert.doesNotMatch(r.out, new RegExp(done));
    assert.match(r.out, /1 finished hidden/);
    assert.match(p.run("now", "--all").out, new RegExp(done));
  } finally { p.done(); }
});

test("a task joined by implements or blocked_on is listed as linked; relates_to only on request", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const impl = p.file("task", "Implements main");
    const rel = p.file("task", "Only related");
    assert.equal(p.run("link", impl, "implements", main).code, 0);
    assert.equal(p.run("link", rel, "relates_to", main).code, 0);
    p.run("now", "add", main);

    const r = p.run("now");
    assert.match(r.out, /linked:/);
    assert.match(r.out, new RegExp(impl));
    assert.doesNotMatch(r.out, new RegExp(rel));
    assert.match(p.run("now", "--related").out, new RegExp(rel));
  } finally { p.done(); }
});

test("add refuses what cannot be a main task", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const child = p.file("task", "Child", "--parent", main);
    const landed = p.file("task", "Landed", "--status", "landed");
    const note = p.file("note", "A note");
    assert.equal(p.run("now", "add", main).code, 0);
    assert.notEqual(p.run("now", "add", main).code, 0, "twice");
    assert.match(p.run("now", "add", child).out, /already under current/);
    assert.match(p.run("now", "add", landed).out, /nothing left to work on/);
    assert.match(p.run("now", "add", note).out, /only a task/);
    // the other way round: a parent of a current task
    p.run("now", "rm", main);
    p.run("now", "add", child);
    assert.match(p.run("now", "add", main).out, /is current and under/);
    assert.deepEqual(p.current(), [child]);
  } finally { p.done(); }
});

test("finishing the last task asks about removal and, with nobody to ask, removes nothing", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const child = p.file("task", "Child", "--parent", main);
    p.run("now", "add", main);

    assert.doesNotMatch(p.run("set", child, "--status", "landed").out, /Take it off the current list/, "main is still open");
    const r = p.run("set", main, "--status", "landed");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Take it off the current list\?/);
    assert.match(r.out, new RegExp(`docs:now -- rm ${main}`));
    assert.deepEqual(p.current(), [main], "asked, not decided");

    const check = p.run("check");
    assert.equal(check.code, 0, "a complete main task is a warning, not a failure");
    assert.match(check.out, /current and complete/);

    assert.match(p.run("now").out, /Take it off the current list\?/);
    assert.deepEqual(p.current(), [main]);
  } finally { p.done(); }
});

test("--prune answers yes for every complete main task and keeps the others", () => {
  const p = project();
  try {
    const finished = p.file("task", "Finished main");
    const working = p.file("task", "Working main");
    p.run("now", "add", finished);
    p.run("now", "add", working);
    p.run("set", finished, "--status", "parked");
    const r = p.run("now", "--prune");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /taken off the current list/);
    assert.deepEqual(p.current(), [working]);
  } finally { p.done(); }
});

test("a landed main task with open subtasks is a warning that names them, and stays", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    p.file("task", "Open child", "--parent", main);
    p.run("now", "add", main);
    const r = p.run("set", main, "--status", "landed");
    assert.doesNotMatch(r.out, /Take it off the current list\?/);
    assert.match(p.run("check").out, /1 subtask\(s\) are still open/);
  } finally { p.done(); }
});

test("check fails on a row that names nothing or a document that is not a task", () => {
  const p = project();
  try {
    const note = p.file("note", "A note");
    writeFileSync(join(p.root, "docs/data/current.jsonl"), `${JSON.stringify({ task: "task-zzzzzz" })}\n${JSON.stringify({ task: note })}\n`);
    const r = p.run("check");
    assert.equal(r.code, 1);
    assert.match(r.out, /task-zzzzzz' does not exist/);
    assert.match(r.out, /only a task can be current/);
  } finally { p.done(); }
});

test("more than three current tasks is said, not refused", () => {
  const p = project();
  try {
    for (let i = 0; i < 4; i++) assert.equal(p.run("now", "add", p.file("task", `Main ${i}`)).code, 0);
    const r = p.run("check");
    assert.equal(r.code, 0);
    assert.match(r.out, /4 current tasks/);
  } finally { p.done(); }
});

test("docs:rm takes a removed task off the list, and docs:new says where an orphan task could go", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    p.run("now", "add", main);
    const hint = p.run("new", "task", "Loose task", "--area", "core");
    assert.match(hint.out, /not under a parent/);
    assert.match(hint.out, new RegExp(`--parent ${main}`));
    assert.doesNotMatch(p.run("new", "task", "Filed under it", "--area", "core", "--parent", main).out, /not under a parent/);

    const lone = p.file("task", "Lone main");
    p.run("now", "add", lone);
    assert.deepEqual(p.current(), [main, lone]);
    const rm = p.run("rm", lone);
    assert.equal(rm.code, 0, rm.out);
    assert.match(rm.out, /taken off the current and working lists/);
    assert.deepEqual(p.current(), [main]);
    assert.equal(p.run("check").code, 0);
  } finally { p.done(); }
});

test("docs:show marks a current task and the tasks under it; docs:query reads the list", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const child = p.file("task", "Child", "--parent", main);
    p.run("now", "add", main);
    assert.match(p.run("show", "--id", main).out, /\*\*current\*\*/);
    assert.match(p.run("show", "--id", child).out, new RegExp(`Under current task task/${main}`));
    assert.match(p.run("query", "SELECT task, pos FROM current").out, new RegExp(`${main}\\s+1`));
  } finally { p.done(); }
});

test("an empty list offers the tasks already in progress", () => {
  const p = project();
  try {
    const t = p.file("task", "Underway", "--status", "in-progress");
    const r = p.run("now");
    assert.match(r.out, /Nothing is current/);
    assert.match(r.out, new RegExp(t));
  } finally { p.done(); }
});

test("a current task whose subtasks are all landed but is itself open is called out", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const a = p.file("task", "A", "--parent", main);
    const b = p.file("task", "B", "--parent", main);
    p.run("now", "add", main);
    assert.doesNotMatch(p.run("now").out, /is it done\?/);
    p.run("set", a, "--status", "landed");
    const last = p.run("set", b, "--status", "landed");
    assert.match(last.out, new RegExp(`docs:set -- ${main} --status landed`), "said where the last one lands");
    assert.match(p.run("now").out, /all 2 subtask\(s\) are landed and this one is still open/);
    assert.match(p.run("check").out, /all 2 subtask\(s\) are landed or parked/);
    assert.deepEqual(p.current(), [main], "said, never decided");
  } finally { p.done(); }
});

test("docs:set --parent moves a task under another, takes it out, and refuses a cycle", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const loose = p.file("task", "Loose");
    p.run("now", "add", main);
    assert.equal(p.run("set", loose, "--parent", main).code, 0);
    assert.match(p.run("now").out, new RegExp(loose));
    assert.match(p.run("set", loose, "--parent", main).out, /nothing written/);

    const cycle = p.run("set", main, "--parent", loose);
    assert.equal(cycle.code, 1);
    assert.match(cycle.out, /REVERTED/);
    assert.doesNotMatch(readFileSync(join(p.root, "docs/data/docs", `${main}.json`), "utf8"), /parent_id/);

    assert.equal(p.run("set", loose, "--parent", "none").code, 0);
    assert.doesNotMatch(readFileSync(join(p.root, "docs/data/docs", `${loose}.json`), "utf8"), /parent_id/);
    assert.notEqual(p.run("set", loose, "--parent", "task-nope00").code, 0);
  } finally { p.done(); }
});

test("the same call-out is made for a task inside the tree, not only for the main task", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const mid = p.file("task", "Middle", "--parent", main);
    const leaf = p.file("task", "Leaf", "--parent", mid);
    p.file("task", "Other open", "--parent", main);
    p.run("now", "add", main);
    p.run("set", leaf, "--status", "landed");
    const r = p.run("now");
    assert.match(r.out, new RegExp(`all 1 subtask\\(s\\) are done and this one is still open.*docs:set -- ${mid}`));
    assert.doesNotMatch(r.out, new RegExp(`docs:set -- ${main} --status landed`), "the main task still has an open subtask");
  } finally { p.done(); }
});

test("start flags a task as working now (and starts it); stop and a status change unflag it", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const leaf = p.file("task", "Leaf", "--parent", main);
    const elsewhere = p.file("task", "Outside any current task");
    p.run("now", "add", main);
    const working = () => (existsSync(join(p.root, "docs/data/working.jsonl")) ? readFileSync(join(p.root, "docs/data/working.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).task) : []);

    const start = p.run("now", "start", leaf);
    assert.equal(start.code, 0, start.out);
    assert.match(start.out, /now in-progress/);
    assert.match(readFileSync(join(p.root, "docs/data/docs", `${leaf}.json`), "utf8"), /"in-progress"/);
    assert.deepEqual(working(), [leaf]);
    assert.notEqual(p.run("now", "start", leaf).code, 0, "twice");

    const list = p.run("now").out;
    assert.match(list, /Working on now \(1\)/);
    assert.match(list, new RegExp(`▶ ${leaf}[\\s\\S]*under ${main}`));
    assert.match(list, new RegExp(`${leaf}\\s+in-progress\\s+\\S*\\s*▶ Leaf`), "marked in the tree too");
    assert.match(p.run("show", "--id", leaf).out, /working now/);

    assert.match(p.run("now", "start", elsewhere).out, /not under a current task/);
    assert.deepEqual(working(), [leaf, elsewhere]);
    assert.equal(p.run("now", "stop", elsewhere).code, 0);
    assert.deepEqual(working(), [leaf]);

    const landed = p.run("set", leaf, "--status", "landed");
    assert.match(landed.out, /no longer flagged as working now/);
    assert.deepEqual(working(), []);
    assert.notEqual(p.run("now", "start", leaf).code, 0, "a landed task cannot be started");
  } finally { p.done(); }
});

test("a flag left on a task that is not in progress, or for many days, is said by check; and rm clears it", () => {
  const p = project();
  try {
    const t = p.file("task", "Task");
    const old = "2020-01-01";
    writeFileSync(join(p.root, "docs/data/working.jsonl"), `${JSON.stringify({ task: t, at: old })}\n`);
    const r = p.run("check");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /flagged as working but is open/);
    assert.match(r.out, /flagged as working for \d+ days/);
    assert.match(p.run("now").out, /still on it\?/);

    writeFileSync(join(p.root, "docs/data/working.jsonl"), `${JSON.stringify({ task: "task-zzzzzz", at: old })}\n`);
    assert.match(p.run("check").out, /working\.jsonl: 'task-zzzzzz' does not exist/);

    writeFileSync(join(p.root, "docs/data/working.jsonl"), `${JSON.stringify({ task: t, at: old })}\n`);
    assert.equal(p.run("rm", t).code, 0);
    assert.equal(readFileSync(join(p.root, "docs/data/working.jsonl"), "utf8"), "");
    assert.match(p.run("query", "SELECT count(*) AS n FROM working").out, /n\s*\n-+\s*\n0/);
  } finally { p.done(); }
});
