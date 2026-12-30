// scripts/docs-taxonomy.mjs
//
// The vocabulary the commands validate against: the kit's general one
// (docs/taxonomy.mjs) with the project's own on top (agent-doc.json: its areas,
// and any type it adds — see docs-config.mjs). Every script imports from here and
// never from docs/taxonomy.mjs, so no command can read the kit's vocabulary
// without the project's.
//
// A project's type may not reuse a kit type's name: the kit's statuses are what a
// copy of the kit elsewhere validates against, and two meanings of `task` is the
// "26 spellings of done" the closed vocabularies exist to prevent.

import * as kit from "../docs/taxonomy.mjs";
import { config } from "./docs-config.mjs";

const clash = Object.keys(config?.types ?? {}).filter((t) => t in kit.docTypes);
if (clash.length) {
  console.error(`${config.file}: type ${clash.map((t) => `'${t}'`).join(", ")} is already one of the kit's (${Object.keys(kit.docTypes).join(", ")})`);
  process.exit(1);
}

export const { noteTypes, linkRels, singularRels, reportEntryTypes, sourceSystems, priorities } = kit;

export const areas = config ? config.areas : kit.areas;
export const docTypes = config ? { ...kit.docTypes, ...config.types } : kit.docTypes;
/** The project's own closed tag axes and document fields (agent-doc.json); none without a config. */
export const projectAxes = config?.axes ?? {};
export const projectFields = config?.fields ?? {};
export const tagAxes = { area: areas, ...Object.fromEntries(Object.entries(projectAxes).map(([name, spec]) => [name, spec.values])) };
/** May a document of this type carry the axis or field, and must it. */
export const mayCarry = (spec, type) => !spec.types || spec.types.includes(type) || (spec.required ?? []).includes(type);
export const mustCarry = (spec, type) => (spec.required ?? []).includes(type);
export const types = Object.keys(docTypes);

/** Ask the capability, never the type name (see docs/taxonomy.mjs). */
export const carriesEntries = (type) => Boolean(docTypes[type]?.requires?.includes("entries"));
