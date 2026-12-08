import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("ref/js/shared-lib.mjs", "utf8");
const start = Number(process.argv[2] ?? 75500);
const end = Number(process.argv[3] ?? 90000);
const chunk = src.slice(start, end);

// Split into lines at top-level-ish statement boundaries without breaking strings.
let out = "";
let i = 0;
let state = null; // null | "'" | '"' | '`' | '//' | '/*'
let depth = 0;
while (i < chunk.length) {
  const ch = chunk[i];
  const prev = chunk[i - 1];
  if (state === null) {
    if (ch === "'" || ch === '"' || ch === "`") state = ch;
    else if (ch === "/" && chunk[i + 1] === "/") state = "//";
    else if (ch === "/" && chunk[i + 1] === "*") state = "/*";
    out += ch;
    if (ch === "{") depth++;
    if (ch === "}") depth--;
    if (ch === ";" || ch === "}" || ch === "{") {
      out += "\n" + "  ".repeat(Math.max(0, depth));
    }
    i++;
    continue;
  }
  if (state === "//") {
    out += ch;
    if (ch === "\n") state = null;
    i++;
    continue;
  }
  if (state === "/*") {
    out += ch;
    if (ch === "*" && chunk[i + 1] === "/") {
      out += "/";
      i += 2;
      state = null;
      continue;
    }
    i++;
    continue;
  }
  // inside string
  out += ch;
  if (ch === "\\") {
    out += chunk[i + 1] ?? "";
    i += 2;
    continue;
  }
  if (ch === state) state = null;
  i++;
}

writeFileSync("ref/component.fmt.js", out);
console.log("lines:", out.split("\n").length, "chars:", out.length);
