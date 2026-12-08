import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const files = JSON.parse(process.argv[2]);
const outDir = process.argv[3];
mkdirSync(outDir, { recursive: true });

let ok = 0;
let fail = 0;
await Promise.all(
  files.map(async ([url, name]) => {
    const dest = join(outDir, name);
    if (existsSync(dest)) {
      ok++;
      return;
    }
    try {
      const res = await fetch(url, {
        headers: {
          "user-agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(dest, buf);
      ok++;
      console.log(`OK   ${name}  ${buf.length}`);
    } catch (e) {
      fail++;
      console.log(`FAIL ${name}  ${e.message}`);
    }
  }),
);
console.log(`\ndone: ${ok} ok, ${fail} failed`);
