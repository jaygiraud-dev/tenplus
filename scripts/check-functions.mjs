#!/usr/bin/env node

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const roots = ["netlify/functions", "netlify/functions/_lib"];
let checked = 0, failed = 0;

for (const dir of roots) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (!name.endsWith(".js") || statSync(path).isDirectory()) continue;
    checked++;
    try {
      require(process.cwd() + "/" + path);
    } catch (err) {
      failed++;
      console.error(`✗ ${path}\n  ${err.message.split("\n")[0]}`);
    }
  }
}

console.log(`${checked - failed}/${checked} function files load clean`);
process.exit(failed ? 1 : 0);
