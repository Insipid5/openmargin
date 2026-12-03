#!/usr/bin/env node
/**
 * Counts the tests and writes the numbers into README.md between
 * <!-- forge:test-counts:start --> and <!-- forge:test-counts:end -->, so they are never typed by hand.
 *
 *   node scripts/test-counts.mjs           # print the counts
 *   node scripts/test-counts.mjs --write   # also update README.md
 *   node scripts/test-counts.mjs --check   # exit 1 when README.md is out of date
 *
 * Unit: a `vitest run` (every test, including ones skipped without a database).
 * End-to-end: `playwright test --list`.
 * Cloud control: runs its suite (node --test) and reads the TAP total. Its Postgres store tests only
 * exist with TEST_DATABASE_URL, so --write and --check refuse to run without it.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv.includes("--write") ? "write" : process.argv.includes("--check") ? "check" : "print";
const run = (cmd, args, cwd = root) =>
  execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });

// A real run: `vitest list` misses tests that are only defined once a file has run its setup.
const reportFile = path.join(tmpdir(), `openmargin-vitest-${process.pid}.json`);
run("npx", ["vitest", "run", "--reporter=json", `--outputFile=${reportFile}`, "--silent"]);
const unitReport = JSON.parse(readFileSync(reportFile, "utf8"));
rmSync(reportFile, { force: true });
const unit = unitReport.numTotalTests;
const e2eOut = run("npx", ["playwright", "test", "--list"]);
const e2e = Number(/Total: (\d+) tests?/.exec(e2eOut)?.[1]);
if (mode !== "print" && !process.env.TEST_DATABASE_URL) {
  console.error("Set TEST_DATABASE_URL (a scratch Postgres) so cloud control's Postgres store tests are counted too.");
  process.exit(2);
}
const cloudOut = run("npm", ["test", "--silent"], path.join(root, "cloud"));
const cloud = Number(/^# tests (\d+)$/m.exec(cloudOut)?.[1]);
if (!unit || !e2e || !cloud) {
  console.error(`Could not count: unit ${unit}, e2e ${e2e}, cloud ${cloud}`);
  process.exit(2);
}

const text = `${unit} unit and ${e2e} end-to-end tests in the app, ${cloud} in cloud control`;
console.log(text);
const readmePath = path.join(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const rx = /(<!-- forge:test-counts:start -->)([\s\S]*?)(<!-- forge:test-counts:end -->)/;
if (!rx.test(readme)) {
  console.error("README.md has no <!-- forge:test-counts:start --> … <!-- forge:test-counts:end --> markers.");
  process.exit(2);
}
const current = rx.exec(readme)[2];
if (mode === "check" && current !== text) {
  console.error(`README.md says "${current}"; run node scripts/test-counts.mjs --write`);
  process.exit(1);
}
if (mode === "write" && current !== text) {
  writeFileSync(readmePath, readme.replace(rx, `$1${text}$3`));
  console.log("README.md updated.");
}
