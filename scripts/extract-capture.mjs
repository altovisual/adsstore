import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const file = process.argv[2];
const outDir = process.argv[3] ?? "ref";
mkdirSync(outDir, { recursive: true });

const capture = JSON.parse(readFileSync(file, "utf8"));
const step = capture.normalized_result.steps.at(-1);

const art = step.artifacts;

if (art.screenshot?.state === "captured") {
  const buf = Buffer.from(art.screenshot.value.data_base64, "base64");
  writeFileSync(join(outDir, "desktop-1440.png"), buf);
  console.log("screenshot bytes:", buf.length);
}

if (art.dom?.state === "captured") {
  writeFileSync(join(outDir, "dom.html"), art.dom.value.text);
  console.log("dom bytes:", art.dom.value.bytes);
}

if (art.accessibility?.state === "captured") {
  writeFileSync(join(outDir, "a11y.txt"), art.accessibility.value.text);
  console.log("a11y bytes:", art.accessibility.value.bytes);
}

if (art.storage?.state === "captured") {
  writeFileSync(join(outDir, "storage.json"), JSON.stringify(art.storage.value, null, 2));
}

// Unique network assets
const events = capture.normalized_result.events.items;
const urls = new Map();
for (const e of events) {
  if (!e.url?.url) continue;
  if (e.kind !== "request" && e.kind !== "response") continue;
  const u = e.url.url;
  if (!urls.has(u)) urls.set(u, { url: u, type: e.resource_type, status: null });
  if (e.kind === "response") urls.get(u).status = e.status;
}
const list = [...urls.values()];
writeFileSync(join(outDir, "assets.json"), JSON.stringify(list, null, 2));

const byType = {};
for (const a of list) byType[a.type] = (byType[a.type] ?? 0) + 1;
console.log("unique assets:", list.length, byType);

for (const a of list) {
  if (["document", "stylesheet", "font", "image", "media", "other"].includes(a.type)) {
    console.log(a.type.padEnd(11), a.url);
  }
}
