// A project's own axes and fields, and prose filed from a file: the real scripts against a throwaway project.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts");
const CONFIG = {
  data: "docs",
  areas: { core: "everything" },
  axes: { stage: { values: { one: "first", two: "second" }, types: ["task", "question"], required: ["task"] } },
  fields: {
    goal: { describes: "what for", types: ["task"], required: ["task"] },
    success: { describes: "a passing result", types: ["task"], list: true },
  },
};

function project(config = CONFIG) {
  const root = mkdtempSync(join(tmpdir(), "agent-doc-fields-"));
  writeFileSync(join(root, "agent-doc.json"), JSON.stringify(config));
  mkdirSync(join(root, "docs", "data", "docs"), { recursive: true });
  const run = (script, ...args) => {
    const r = spawnSync(process.execPath, [join(SCRIPTS, `docs-${script}.mjs`), ...args], {
      cwd: root, encoding: "utf8", env: { ...process.env, AGENT_DOC_CONFIG: join(root, "agent-doc.json") },
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const ok = (...args) => { const r = run(...args); assert.equal(r.code, 0, r.out); return r.out; };
  const read = (file) => readFileSync(join(root, "docs", file), "utf8");
  const task = () => ok("new", "task", "Work", "--area", "core", "--stage", "one", "--goal", "g", "--success", "a", "--success", "b")
    .match(/task\/(task-\w+)/)[1];
  return { root, run, ok, read, task, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("a task carries the project's axis and fields, and is refused without a required one", () => {
  const p = project();
  try {
    const refused = p.run("new", "task", "No goal", "--area", "core", "--stage", "one");
    assert.equal(refused.code, 1);
    assert.match(refused.out, /needs --goal/);
    assert.equal(p.run("new", "task", "Bad stage", "--area", "core", "--stage", "nine", "--goal", "g").code, 1);
    const id = p.task();
    assert.deepEqual(JSON.parse(p.read(`data/docs/${id}.json`)).success, ["a", "b"]);
    assert.match(p.ok("show", "--id", id), /stage `one`[\s\S]*## Goal[\s\S]*## Success[\s\S]*- b/);
    assert.match(p.ok("show", "--stage", "one"), new RegExp(id));
    assert.doesNotMatch(p.ok("show", "--stage", "two"), new RegExp(id));
    p.ok("set", id, "--stage", "two", "--goal", "new goal");
    assert.match(p.ok("show", "--id", id), /stage `two`[\s\S]*new goal/);
    p.ok("check");
  } finally { p.done(); }
});

test("set --prose-from files a task's spec once and replaces it after", () => {
  const p = project();
  try {
    const id = p.task();
    const spec = join(p.root, "spec.md");
    writeFileSync(spec, "# Spec\n\n> First.\n");
    p.ok("set", id, "--prose-from", spec);
    writeFileSync(spec, "# Spec\n\n> Second.\n");
    p.ok("set", id, "--prose-from", spec);
    assert.match(p.read(`reports/task/${id}/index.md`), /Second/);
    assert.equal(p.read("data/links.jsonl").trim().split("\n").length, 1);
    assert.match(p.ok("show", "--id", id), /Second/);
    p.ok("check");
  } finally { p.done(); }
});

test("a spec write the model refuses leaves nothing behind", () => {
  const p = project();
  try {
    const id = p.task();
    const blocker = p.task();
    p.ok("link", id, "blocked_on", blocker);
    const spec = join(p.root, "spec.md");
    writeFileSync(spec, "# Spec\n");
    const r = p.run("set", id, "--status", "landed", "--prose-from", spec);
    assert.equal(r.code, 1, r.out);
    assert.equal(existsSync(join(p.root, "docs", "reports", "task", id, "index.md")), false);
    assert.equal(p.read("data/links.jsonl").trim().split("\n").length, 1);
    p.ok("check");
  } finally { p.done(); }
});

test("new --prose-from files the text with the document", () => {
  const p = project();
  try {
    const id = p.task();
    const body = join(p.root, "body.md");
    writeFileSync(body, "# Evidence\n\n> Measured.\n");
    const report = p.ok("new", "report", "Evidence", "--area", "core", "--on", id, "--prose-from", body).match(/report\/(report-\w+)/)[1];
    assert.match(p.read(`reports/report/${report}/index.md`), /Measured/);
    p.ok("check");
  } finally { p.done(); }
});

test("a config that reuses a taken name is refused", () => {
  const p = project({ ...CONFIG, fields: { status: { describes: "no" } } });
  try {
    const r = p.run("check");
    assert.equal(r.code, 1);
    assert.match(r.out, /not a free lowercase name/);
  } finally { p.done(); }
});
