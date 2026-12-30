// scripts/docs-vocab.mjs
//
// Prints the vocabulary this project's commands validate against, as JSON:
// `{ areas, docTypes }` — the kit's types with the project's on top, and the
// project's areas (docs-taxonomy.mjs). For a tool that must know what the model
// accepts without importing the kit's scripts.

import { areas, docTypes, projectAxes, projectFields } from "./docs-taxonomy.mjs";

console.log(JSON.stringify({ areas, docTypes, axes: projectAxes, fields: projectFields }, null, 2));
