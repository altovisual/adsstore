import { readFileSync, writeFileSync } from "node:fs";

const h = readFileSync("ref/dom.html", "utf8");
const bodyIdx = h.indexOf("<body");
const body = h.slice(bodyIdx);
writeFileSync("ref/body.pretty.html", body.replace(/></g, ">\n<"));

const names = [...h.matchAll(/data-framer-name="([^"]*)"/g)].map((m) => m[1]);
const counts = {};
for (const n of names) counts[n] = (counts[n] ?? 0) + 1;

const text = [...h.matchAll(/>([^<>{}]{2,120})</g)]
  .map((m) => m[1].trim())
  .filter((t) => t && !t.startsWith(".") && !t.includes("{") && !t.startsWith("@") && /[a-zA-Z0-9]/.test(t));

console.log("=== data-framer-name ===");
console.log(JSON.stringify(counts, null, 1));
console.log("\n=== visible text nodes (unique) ===");
console.log([...new Set(text)].join("\n"));
console.log("\n=== body lines ===", body.split("\n").length);
