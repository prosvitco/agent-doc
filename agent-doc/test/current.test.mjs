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
    assert.match(rm.out, /taken off the current list/);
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

function initGit(root) {
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  };
  git("init", "-q");
  git("config", "user.name", "Test User");
  git("config", "user.email", "test@example.com");
  const commit = (message, date, { file, content } = {}) => {
    if (file) {
      writeFileSync(join(root, file), content ?? `${message}\n`);
      git("add", file);
    }
    const r = spawnSync("git", ["commit", "-q", ...(file ? [] : ["--allow-empty"]), "-m", message], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  };
  return { git, commit };
}

function setDocAt(root, id, at) {
  const path = join(root, "docs/data/docs", `${id}.json`);
  const doc = JSON.parse(readFileSync(path, "utf8"));
  doc.at = at;
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
}

function statusOf(root, id) {
  return JSON.parse(readFileSync(join(root, "docs/data/docs", `${id}.json`), "utf8")).status;
}

test("docs:set --status in-progress propagates upward to open ancestor tasks, and landing does not", () => {
  const p = project();
  try {
    const grand = p.file("task", "Grandparent");
    const middle = p.file("question", "Middle open question", "--parent", grand);
    const parent = p.file("task", "Parent", "--parent", middle);
    const child = p.file("task", "Child", "--parent", parent);

    const started = p.run("set", child, "--status", "in-progress");
    assert.equal(started.code, 0, started.out);
    assert.equal(statusOf(p.root, child), "in-progress");
    assert.equal(statusOf(p.root, parent), "in-progress");
    assert.equal(statusOf(p.root, grand), "in-progress");
    assert.equal(statusOf(p.root, middle), "open", "non-task ancestor is untouched even when open");
    assert.match(started.out, new RegExp(`ancestor\\s+${parent}.*open → in-progress`));
    assert.match(started.out, new RegExp(`ancestor\\s+${grand}.*open → in-progress`));

    // Landing does not propagate anything upward.
    const landed = p.run("set", child, "--status", "landed");
    assert.equal(landed.code, 0, landed.out);
    assert.equal(statusOf(p.root, child), "landed");
    assert.equal(statusOf(p.root, parent), "in-progress");
    assert.equal(statusOf(p.root, grand), "in-progress");

    // A parked ancestor is not changed when a child becomes in-progress.
    const parkedParent = p.file("task", "Parked parent", "--status", "parked");
    const leaf = p.file("task", "Leaf under parked", "--parent", parkedParent);
    assert.equal(p.run("set", leaf, "--status", "in-progress").code, 0);
    assert.equal(statusOf(p.root, leaf), "in-progress");
    assert.equal(statusOf(p.root, parkedParent), "parked");

    // If the change makes the model invalid (cycle), both the target and any propagated ancestor revert.
    const top = p.file("task", "Top");
    const sub = p.file("task", "Sub", "--parent", top);
    const bad = p.run("set", top, "--status", "in-progress", "--parent", sub);
    assert.equal(bad.code, 1);
    assert.match(bad.out, /REVERTED/);
    assert.equal(statusOf(p.root, top), "open");
    assert.equal(statusOf(p.root, sub), "open");
  } finally { p.done(); }
});

test("docs:now orders current mains and siblings by commit time, and shows the Last worked header", () => {
  const p = project();
  try {
    const first = p.file("task", "First added main");
    const firstChild = p.file("task", "First child", "--parent", first);
    const second = p.file("task", "Second added main");
    const secondOlder = p.file("task", "Older sibling", "--parent", second);
    const secondNewer = p.file("task", "Newer sibling", "--parent", second);
    const secondLeaf = p.file("task", "Newer leaf", "--parent", secondNewer);

    for (const id of [first, firstChild, second, secondOlder, secondNewer, secondLeaf]) {
      setDocAt(p.root, id, "2025-01-01");
    }
    p.run("now", "add", first);
    p.run("now", "add", second);

    const { commit } = initGit(p.root);
    commit(`${firstChild}: earlier work on first`, "2025-02-01T10:00:00Z");
    commit(`${secondOlder}: older work on second`, "2025-02-02T10:00:00Z");
    commit(`${secondLeaf}: newest work on second subtree`, "2025-02-05T14:30:00Z");

    const r = p.run("now");
    assert.equal(r.code, 0, r.out);
    // Second main moved last, so it comes before first.
    assert.ok(r.out.indexOf(second) < r.out.indexOf(first), `expected ${second} before ${first}:\n${r.out}`);
    // Header names the document, date, and source for each tree.
    assert.match(r.out, new RegExp(`Last worked: ${secondLeaf} on 2025-02-05 \\(commit\\)`));
    assert.match(r.out, new RegExp(`Last worked: ${firstChild} on 2025-02-01 \\(commit\\)`));
    // Inside second's tree, newer subtree sibling comes before older sibling, and older-than-a-month shows the date.
    assert.ok(r.out.indexOf(secondNewer) < r.out.indexOf(secondOlder), `expected ${secondNewer} before ${secondOlder}:\n${r.out}`);
    assert.match(r.out, new RegExp(`${secondNewer}\\s+open\\s+2025-02-05`));
  } finally { p.done(); }
});

test("a commit that merely touches a file or does not name the whole id does not count", () => {
  const p = project();
  try {
    const first = p.file("task", "First main");
    const second = p.file("task", "Second main");
    setDocAt(p.root, first, "2025-01-01");
    setDocAt(p.root, second, "2025-01-01");
    p.run("now", "add", first);
    p.run("now", "add", second);

    const { commit } = initGit(p.root);
    // Real commit naming first.
    commit(`work on ${first}`, "2025-03-01T10:00:00Z");
    // Newer commit touching second's JSON file directly, without naming its id in the message.
    const secondFile = `docs/data/docs/${second}.json`;
    commit("cleanup without naming any id", "2025-04-01T10:00:00Z", {
      file: secondFile,
      content: readFileSync(join(p.root, secondFile), "utf8"),
    });
    // Newer commit mentioning a non-word-boundary string and a nonexistent id.
    commit(`prefix-${second} and ${second}-suffix and task-zzzzzz`, "2025-04-02T10:00:00Z");

    const r = p.run("now");
    assert.equal(r.code, 0, r.out);
    assert.ok(r.out.indexOf(first) < r.out.indexOf(second), `expected ${first} before ${second}:\n${r.out}`);
    assert.match(r.out, new RegExp(`Last worked: ${first} on 2025-03-01 \\(commit\\)`));
    assert.match(r.out, new RegExp(`Last worked: ${second} on 2025-01-01 \\(filed\\)`));
  } finally { p.done(); }
});

test("with no git repository, docs:now falls back to notes and filed dates, and ties keep order", () => {
  const p = project();
  try {
    const a = p.file("task", "Main A");
    const b = p.file("task", "Main B");
    const bChild = p.file("task", "Child of B", "--parent", b);
    const c = p.file("task", "Main C (tied with A)");
    const sibOpen = p.file("task", "Sibling open", "--parent", a);
    const sibProg = p.file("task", "Sibling in progress", "--parent", a);
    assert.equal(p.run("set", sibProg, "--status", "in-progress").code, 0);

    for (const id of [a, b, bChild, c, sibOpen, sibProg]) setDocAt(p.root, id, "2025-05-01");
    const note = p.file("note", "Progress note on B's child", "--on", bChild);
    setDocAt(p.root, note, "2025-05-10");

    p.run("now", "add", a);
    p.run("now", "add", b);
    p.run("now", "add", c);

    const r = p.run("now");
    assert.equal(r.code, 0, r.out);
    // B has the newest note (2025-05-10); A and C tie at 2025-05-01 (filed) and keep registry order (A before C).
    assert.ok(r.out.indexOf(b) < r.out.indexOf(a), `expected ${b} before ${a}:\n${r.out}`);
    assert.ok(r.out.indexOf(a) < r.out.indexOf(c), `expected ${a} before ${c} on tie:\n${r.out}`);
    assert.match(r.out, new RegExp(`Last worked: ${bChild} on 2025-05-10 \\(note\\)`));
    assert.match(r.out, new RegExp(`Last worked: ${a} on 2025-05-01 \\(filed\\)`));
    // Tied siblings inside A put in-progress before open.
    assert.ok(r.out.indexOf(sibProg) < r.out.indexOf(sibOpen), `expected ${sibProg} before ${sibOpen} on tie:\n${r.out}`);
  } finally { p.done(); }
});

test("cancelled and superseded are task statuses that count as finished, and parked is only deferred", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    assert.equal(p.run("now", "add", main).code, 0);
    const a = p.file("task", "Dropped", "--parent", main);
    const b = p.file("task", "Replaced", "--parent", main);
    assert.equal(p.run("set", a, "--status", "cancelled").code, 0);
    assert.equal(p.run("set", b, "--status", "superseded").code, 0);
    assert.equal(statusOf(p.root, a), "cancelled");
    assert.equal(statusOf(p.root, b), "superseded");
    assert.match(p.run("now").out, /1 cancelled · 1 superseded/);
    assert.match(p.run("now").out, /all 2 subtask\(s\) are landed or closed/);
    assert.notEqual(p.run("set", a, "--status", "nonsense").code, 0);
    assert.match(p.run("vocab").out, /cancelled/);
  } finally { p.done(); }
});

test("a field marked `orders` lists siblings by its value, numbers as numbers, and shows it", () => {
  const p = project();
  try {
    const main = p.file("task", "Main");
    const later = p.file("task", "Tenth", "--parent", main);
    const free = p.file("task", "No step", "--parent", main);
    const second = p.file("task", "Second", "--parent", main);
    const first = p.file("task", "First", "--parent", main);
    p.run("now", "add", main);
    assert.doesNotMatch(p.run("now").out, /#\d/);

    const config = (fields) => writeFileSync(join(p.root, "agent-doc.json"), JSON.stringify({ data: "docs", areas: { core: "everything" }, fields }));
    config({ step: { describes: "its place", types: ["task"], orders: true } });
    for (const [id, step] of [[later, "10"], [second, "2"], [first, "1"]]) assert.equal(p.run("set", id, "--step", step).code, 0);

    const out = p.run("now").out;
    const at = [first, second, later, free].map((id) => out.indexOf(`${id}  `));
    assert.deepEqual(at, [...at].sort((a, b) => a - b), out);
    assert.match(out, new RegExp(`#2\\s+${second}`));

    config({ step: { describes: "a", orders: true }, rank: { describes: "b", orders: true } });
    const refused = p.run("now");
    assert.notEqual(refused.code, 0);
    assert.match(refused.out, /only one field may set 'orders'/);
  } finally { p.done(); }
});
