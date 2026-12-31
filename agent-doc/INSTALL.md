# agent-doc — install & configure

**This is a kit, not a project's documentation.** It is an empty copy of a
normalised documentation model aimed at AI agents as much as at people:
documents are filed through commands rather than by convention, IDs are
minted rather than typed, and every vocabulary is closed and validated. No
data travels — a seeded project starts with an empty model and one skill
document, so `docs:show` answers something on the first run.

This file covers **install and configuration only**, and is deliberately not
named `README.md` so agents don't re-read it every session. How to *work* with
the model is documented where agents look: `AGENTS.md.example` (the quick
reference) and `skill-docs-model`, the skill document (the full explanation).

No dependencies, no install step: plain ESM and `node:sqlite`. **Node 22.5 or
newer** — the derived index will not build on older runtimes.

## Install

The kit is code and the general vocabulary. A project does not copy it: it
checks the kit out where it will stay, pinned to a commit, and keeps only its
own data and its own vocabulary.

```bash
git submodule add git@github.com:prosvitco/agent-doc.git agent-doc-kit    # pinned at the commit you add
node agent-doc-kit/agent-doc/scripts/docs-seed.mjs .                      # a new model
```

The seed writes, in the project:

| | |
|---|---|
| `agent-doc.json` | the project's config, at its root: where its data is, its areas, any type it adds |
| `agent-doc/package.json` | `docs:*` scripts that run the kit's, by a path from the seed to the kit |
| `agent-doc/docs/data`, `docs/reports` | the project's documents, empty to start |

and puts `docs/data/.docs.db*` in `agent-doc/.gitignore`. It refuses a project
that has a model or an `agent-doc.json` unless you pass `--force`, which
EMPTIES the model. Commands run from the project root via `--prefix`:

```bash
npm --prefix agent-doc run docs:check               # should pass with 1 resource
npm --prefix agent-doc run docs:show -- --id skill-docs-model   # the skill explains it
```

A project that already carries its own copy (an `agent-doc/` with `scripts/` and
`docs/taxonomy.mjs`) moves onto the kit with `docs-adopt.mjs`, once the kit is
checked out where it will stay: it lists what it will do, and `--write` does it.
The project's areas and any type the kit lacks become `agent-doc.json`, the
copied scripts and taxonomy go, `docs/data` and `docs/reports` are not touched. It
refuses a taxonomy that changed the kit's general vocabulary beyond that.

```bash
node agent-doc-kit/agent-doc/scripts/docs-adopt.mjs .            # what it would do
node agent-doc-kit/agent-doc/scripts/docs-adopt.mjs . --write
```

## Configure

`agent-doc.json` is found from the working directory upward (so `--prefix
agent-doc` finds the one at the project root), or named by `$AGENT_DOC_CONFIG`.
Without one the kit reads its own folder, as it did before the file existed.

```json
{
  "data": "agent-doc/docs",
  "areas": { "core": "what the area is", "workflow": "tooling, docs, entry points" },
  "types": { "brief": { "heading": "Briefs", "blurb": "A client brief.", "status": { "open": "new", "used": "built" } } }
}
```

- `data` is the folder holding `data/` and `reports/`, from the file.
- `areas` is the project's own layers, closed: every document carries at least
  one. Inheriting another project's list is worse than having none, because it
  validates.
- `types` is optional: a type the kit does not have, with its own statuses. One that
  reuses a kit type's name is refused. Every other vocabulary (statuses of the
  kit's types, relationships, note kinds, priorities) is general and lives in the
  kit's `docs/taxonomy.mjs`.

- `axes` is optional: closed tag axes besides `area`, one value per document.
  `values` maps each value to what it is; `types` limits which types may carry
  it (all, when left out); `required` names the types that must.
- `fields` is optional: fields of the project's own on a document, with
  `describes`, `types`, `required`, and `list: true` for a repeatable one.
  Both become flags of `docs:new` and `docs:set`; an axis also filters `docs:show`.
  `orders: true` on one field makes `docs:now` list a tree's siblings by it,
  lowest first, numbers as numbers.

`docs:new … --prose-from <file>` and `docs:set <id> --prose-from <file>` file a
document's prose at `reports/<type>/<id>/index.md`; for a type that carries no
entries (a task's spec) the report that holds it is filed with it.

`npm --prefix agent-doc run docs:vocab` prints what the project's commands accept,
as JSON, for a tool that needs to know.

**Copying documents between projects** (a work record that has to be in two places): `npm --prefix agent-doc run
docs:import -- --from <the other project's agent-doc/docs> --id <id>[,<id>…] [--area-map from=to] [--dry-run]`
copies the documents named, with their ids, and the notes and reports that point at them (and the reports that document
those notes), with their areas, prose files and place in the id ledger. The source is not changed; a link to a document
that was not copied is dropped and counted; a document this model already has is skipped when it is the same and
refused when it is not. `--dry-run` lists what it would do. After it the two records are independent.

**Updating the kit** is `git -C agent-doc-kit pull` (or checking out another
commit) and committing the submodule's new pointer: every command of the project
runs the new scripts, and nothing is copied.

**2. Wire up `AGENTS.md`.** The seed copies `AGENTS.md.example` next to the
model; it is the starting point for the project's root `AGENTS.md`, the single
instruction file for AI agents. At the project root:

```bash
cp agent-doc/AGENTS.md.example AGENTS.md    # then edit the project sections
ln -s AGENTS.md CLAUDE.md                   # Claude Code
ln -s AGENTS.md GEMINI.md                   # Gemini CLI
mkdir -p .github && ln -s ../AGENTS.md .github/copilot-instructions.md
```

Every provider-specific file is a **symlink, never a copy** — a copy drifts,
a symlink cannot.

## What is in the kit

| | |
|---|---|
| `scripts/` | the `docs-*.mjs` commands, run by every project from the kit's checkout |
| `test/` | the kit's own tests (`npm test` in this folder), run against a throwaway project |
| `docs/taxonomy.mjs` | the general vocabularies; a project's areas and types are its `agent-doc.json`'s (`scripts/docs-taxonomy.mjs` merges them) |
| `AGENTS.md.example` | starting point for the target project's `AGENTS.md` |
| `seed/docs-model-skill.md` | the text of `skill-docs-model`, the kit's own document |

**The kit holds no model of its own** — no `docs/data/`, no `docs/reports/` —
except one document, `skill-docs-model`, the explanation every project's
`AGENTS.md` points at. It is read from `seed/docs-model-skill.md` by every
command (`scripts/docs-builtin.mjs`), so `docs:show -- --id skill-docs-model`
answers in a project with an empty model, a link can name it, and a project
holds no copy: a change to the text reaches every project that updates its kit
checkout. It carries no area, and `docs:set` and `docs:rm` refuse it. A project
that still has a copy of it (from before this) fails `docs:check` until it
removes it: `docs:rm -- skill-docs-model --force`; `docs-adopt.mjs` does it for
a project it moves. Running `docs:check` in the kit itself passes with the
one resource.

## Maintaining the kit

Edit `seed/docs-model-skill.md` to change the explanation; nothing needs
copying anywhere afterwards.

Verify any change by seeding a throwaway directory rather than trusting the
diff — the kit has no model to try a command against, so this is the only way
to exercise one end to end:

```bash
mkdir /tmp/seedcheck && git init /tmp/seedcheck && node scripts/docs-seed.mjs /tmp/seedcheck
cd /tmp/seedcheck && npm --prefix agent-doc run docs:check && npm --prefix agent-doc run docs:new -- task "smoke" --area core
```

A project on the kit tracks it by its submodule pointer; one that still has its
own copy of the scripts moves over with `docs-adopt.mjs`.

⚠️ **Do not re-seed a live project with `--force`.** The seed writes a fresh empty model: it truncates
`docs/data/links.jsonl`, `tags.jsonl` and `ids.jsonl`, and resets `agent-doc.json`'s areas to the placeholder.
(Nothing to lose in *this* directory, which holds no model — the warning is
about the projects you seed.) On a project with real
documentation in it, that is data loss, not an upgrade.
