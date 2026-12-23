// `paperback-cli test` exits successfully even when tests fail, so read its
// results and fail the run ourselves.
import { readFileSync } from "node:fs";

const results = JSON.parse(readFileSync("bundles/tests.json", "utf8"));
let total = 0;
const failures = [];

for (const [source, result] of Object.entries(results)) {
  if (result.error) failures.push(`${source}: ${result.error}`);
  if (result.skipped) console.log(result.skipped);
  for (const test of result.tests ?? []) {
    total++;
    if (test.status !== "pass") failures.push(`${source} / ${test.name}: ${test.error}`);
  }
}

if (total === 0) failures.push("No tests ran.");

if (failures.length > 0) {
  console.error(`${failures.length} test failure(s):\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`${total} tests passed.`);
