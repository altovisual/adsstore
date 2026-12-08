import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Turn an REA browser-scenario capture (or its spill file) into local artifacts:
 *   shots/<label>.png     screenshot
 *   shots/<label>.html    DOM
 *   shots/<label>.a11y.txt
 * plus a compact report of console errors, page errors and failed requests.
 */
const capturePath = process.argv[2];
const outDir = process.argv[3] ?? "shots";
const label = process.argv[4] ?? "build-1440";
mkdirSync(outDir, { recursive: true });

const capture = JSON.parse(readFileSync(capturePath, "utf8"));
const result =
  capture.normalized_result ??
  capture.records?.find((record) => record.operation === "capture_browser_scenario")?.normalized_result ??
  capture.records?.at(-1)?.normalized_result ??
  capture;
const steps = result.steps ?? [];
const step = steps.at(-1);
const artifacts = step?.artifacts ?? {};

// One file per captured step, plus the final state under the plain label.
for (const entry of steps) {
  const shot = entry.artifacts?.screenshot;
  if (shot?.state !== "captured") continue;
  const bytes = Buffer.from(shot.value.data_base64, "base64");
  writeFileSync(join(outDir, `${label}-s${entry.step_index}-${entry.step_id}.png`), bytes);
  console.log(`step ${entry.step_index} ${entry.step_id.padEnd(12)} ${bytes.length} bytes  ${shot.value.sha256.slice(0, 12)}`);
}

if (artifacts.screenshot?.state === "captured") {
  const bytes = Buffer.from(artifacts.screenshot.value.data_base64, "base64");
  writeFileSync(join(outDir, `${label}.png`), bytes);
}

if (artifacts.dom?.state === "captured") {
  writeFileSync(join(outDir, `${label}.html`), artifacts.dom.value.text);
  console.log(`dom         ${artifacts.dom.value.bytes} bytes`);
}

if (artifacts.accessibility?.state === "captured") {
  writeFileSync(join(outDir, `${label}.a11y.txt`), artifacts.accessibility.value.text);
}

const items = result.events?.items ?? [];
const consoleErrors = items.filter((e) => e.kind === "console" && e.level === "error");
const pageErrors = items.filter((e) => e.kind === "page-error");
const failed = items.filter((e) => e.kind === "response" && e.status >= 400);

console.log(`\nconsole errors: ${consoleErrors.length}`);
for (const e of consoleErrors.slice(0, 8)) console.log(`  ! ${e.text}  ${e.url?.url ?? ""}`);
console.log(`page errors: ${pageErrors.length}`);
for (const e of pageErrors.slice(0, 8)) console.log(`  ! ${e.message}\n    ${(e.stack ?? "").split("\n")[1] ?? ""}`);
console.log(`http >=400: ${failed.length}`);
for (const e of failed.slice(0, 8)) console.log(`  ! ${e.status} ${e.url.url}`);

console.log(`\nfinal url: ${step?.after_url?.url ?? "?"}`);
