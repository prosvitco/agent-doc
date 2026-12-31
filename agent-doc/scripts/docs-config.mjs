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
//     "axes": {                                // optional: closed tag axes besides `area`
//       "stage": { "values": { "atoms": "…" }, "types": ["task"], "required": ["task"] } },
//     "fields": {                              // optional: fields a document may carry
//       "goal":    { "describes": "…", "types": ["task"], "required": ["task"] },
//       "success": { "describes": "…", "types": ["task"], "list": true },
//       "step":    { "describes": "…", "types": ["task"], "orders": true } },  // docs:now lists siblings by it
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

const KEYS = new Set(["data", "areas", "types", "axes", "fields"]);
const AXIS_KEYS = new Set(["values", "types", "required"]);
const FIELD_KEYS = new Set(["describes", "types", "required", "list", "orders"]);
// An axis or field is a `--flag` of docs:new and docs:set, so it cannot take a name they or a document already use.
const RESERVED = new Set([
  "id", "type", "title", "status", "priority", "source", "at", "kind", "entries", "parent_id", "areas", "axes",
  "area", "parent", "on", "note", "url", "prose", "prose-from", "summary", "all", "no-prose",
]);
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
  const strings = (v) => v === undefined || (Array.isArray(v) && v.every((t) => typeof t === "string"));
  for (const [kind, map, keys] of [["axis", json.axes ?? {}, AXIS_KEYS], ["field", json.fields ?? {}, FIELD_KEYS]]) {
    for (const [name, spec] of Object.entries(map)) {
      if (!/^[a-z][a-z-]*$/.test(name) || RESERVED.has(name)) bad.push(`${kind} '${name}': not a free lowercase name`);
      for (const k of Object.keys(spec ?? {})) if (!keys.has(k)) bad.push(`${kind} '${name}': unknown key '${k}' (${[...keys].join(", ")})`);
      if (!strings(spec?.types) || !strings(spec?.required)) bad.push(`${kind} '${name}': 'types' and 'required' are lists of type names`);
      if (kind === "axis" && (!spec?.values || !Object.keys(spec.values).length)) bad.push(`axis '${name}' needs 'values': value → what it is`);
    }
  }
  for (const name of Object.keys(json.fields ?? {})) if (name in (json.axes ?? {})) bad.push(`'${name}' is both an axis and a field`);
  const ordering = Object.entries(json.fields ?? {}).filter(([, spec]) => spec?.orders);
  if (ordering.length > 1) bad.push(`only one field may set 'orders' (${ordering.map(([name]) => name).join(", ")})`);
  if (ordering.some(([, spec]) => spec.list)) bad.push("the field that sets 'orders' holds one value, so it cannot be a 'list'");
  if (bad.length) throw new Error(`${file}:\n  ${bad.join("\n  ")}`);
  const root = dirname(file);
  return { file, root, data: resolve(root, json.data), areas, types: json.types ?? {}, axes: json.axes ?? {}, fields: json.fields ?? {} };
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
