// scripts/docs-config.mjs
//
// Where a project's documents live, and what its own vocabulary is.
//
// The kit holds the code and the GENERAL vocabulary (types, statuses, link
// relations, note kinds, priorities). A project holds its DATA and the part of
// the vocabulary that is its own: its areas, and any document type it adds.
// That part is one small JSON file at the project's root, `agent-doc.json`:
//
//   {
//     "data": "agent-doc/docs",                // the folder holding data/ and reports/, from this file
//     "areas": { "core": "what the area is" }, // closed; every document carries at least one
//     "types": {                               // optional: types the kit does not have
//       "ticket": { "heading": "Tickets", "blurb": "…", "status": { "open": "…", "done": "…" } }
//     }
//   }
//
// The file is found from the working directory upward (`npm --prefix agent-doc run
// …` runs from the project's agent-doc folder, so the project root is above it),
// or named by $AGENT_DOC_CONFIG. Without one the kit reads its own folder, as it
// always did, with the areas of its own taxonomy.mjs: a copy of the kit that
// has not moved to a config file keeps working.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const CONFIG_NAME = "agent-doc.json";

const KEYS = new Set(["data", "areas", "types"]);
const TYPE_KEYS = new Set(["heading", "blurb", "status", "requires"]);

function find(from) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const file = join(dir, CONFIG_NAME);
    if (existsSync(file)) return file;
    if (dirname(dir) === dir) return null;
  }
}

function read(file) {
  let json;
  try { json = JSON.parse(readFileSync(file, "utf8")); } catch (e) { throw new Error(`${file}: ${e.message}`); }
  const bad = [];
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error(`${file}: expected a JSON object`);
  for (const k of Object.keys(json)) if (!KEYS.has(k)) bad.push(`unknown key '${k}' (${[...KEYS].join(", ")})`);
  if (typeof json.data !== "string" || !json.data) bad.push("'data' must name the folder holding data/ and reports/");
  const areas = json.areas;
  if (!areas || typeof areas !== "object" || !Object.keys(areas).length || !Object.values(areas).every((v) => typeof v === "string")) {
    bad.push("'areas' must be an object of area name → what it is, with at least one");
  }
  for (const [name, spec] of Object.entries(json.types ?? {})) {
    if (!/^[a-z]+$/.test(name)) bad.push(`type '${name}' must be lowercase letters only (ids are <type>-<suffix>)`);
    for (const k of Object.keys(spec ?? {})) if (!TYPE_KEYS.has(k)) bad.push(`type '${name}': unknown key '${k}' (${[...TYPE_KEYS].join(", ")})`);
    if (typeof spec?.heading !== "string" || typeof spec?.blurb !== "string") bad.push(`type '${name}' needs a 'heading' and a 'blurb'`);
    if (!spec?.status || typeof spec.status !== "object" || !Object.keys(spec.status).length) bad.push(`type '${name}' needs a 'status' object with at least one status`);
  }
  if (bad.length) throw new Error(`${file}:\n  ${bad.join("\n  ")}`);
  const root = dirname(file);
  return { file, root, data: resolve(root, json.data), areas, types: json.types ?? {} };
}

const named = process.env.AGENT_DOC_CONFIG;
const file = named ? resolve(named) : find(process.cwd());

/** The project's config, or null where the kit reads its own folder. */
function load() {
  try {
        return file ? read(file) : null;
  } catch (e) {
    // A wrong config is the user's to fix, not a stack to read.
    console.error(e.message);
    process.exit(1);
  }
}
export const config = load();
