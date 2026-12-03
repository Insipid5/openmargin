// find-overflow.mjs - list elements wider than a 390 px viewport (outside scroll containers): node scripts/find-overflow.mjs <baseUrl> <path...>
import { chromium } from "@playwright/test";
const [base, ...paths] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
for (const path of paths) {
  await p.goto(base + path, { waitUntil: "networkidle" });
  const r = await p.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const rect = el.getBoundingClientRect();
      if (rect.right > W + 0.5 && el.children.length < 50) {
        let skip = false;
        for (let a = el.parentElement; a; a = a.parentElement) { const s = getComputedStyle(a); if (s.overflowX === "auto" || s.overflowX === "hidden") { skip = true; break; } }
        if (!skip) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)} right=${Math.round(rect.right)} w=${Math.round(rect.width)}`);
      }
    }
    return { sw: document.documentElement.scrollWidth, out: out.slice(0, 12) };
  });
  console.log(path, r.sw, "\n  " + r.out.join("\n  "));
}
await b.close();
