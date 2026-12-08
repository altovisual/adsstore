import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("ref/js/shared-lib.mjs", "utf8");
const marks = ["sm-drift", "Sneaker gallery", "data-shoe", "__FramerMetadata__", "Solemate"];
for (const m of marks) {
  let i = -1;
  const all = [];
  while ((i = src.indexOf(m, i + 1)) !== -1) all.push(i);
  console.log(m, "=>", all.join(", "));
}
const first = Math.min(...["sm-drift", "Sneaker gallery"].map((m) => src.indexOf(m)));
const start = Math.max(0, first - 12000);
const end = Math.min(src.length, first + 60000);
const chunk = src.slice(start, end);
writeFileSync("ref/component.raw.js", chunk);
console.log("\nwrote ref/component.raw.js", chunk.length, "from", start, "to", end);
console.log("total length", src.length);
