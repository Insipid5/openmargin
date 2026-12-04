// Captures full-page light and dark screenshots of every page: node scripts/screenshots.mjs [baseUrl] [outDir] [path ...]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const [baseUrl = "http://localhost:3000", outDir = "./screenshots", ...rest] = process.argv.slice(2);
const pages = rest.length
  ? rest
  : ["/", "/ads", "/products", "/customers", "/connections", "/settings", "/sync", "/setup", "/today"];

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
for (const theme of ["light", "dark"]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: 1 });
  await context.addInitScript((t) => localStorage.setItem("theme", t), theme);
  const page = await context.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  for (const p of pages) {
    await page.goto(new URL(p, baseUrl).toString(), { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    const name = (p === "/" ? "overview" : p.replace(/^\//, "").replace(/[/?=&]/g, "-")) + `-${theme}.png`;
    await page.screenshot({ path: path.join(outDir, name), fullPage: true });
    console.log(`saved ${name}`);
  }
  if (errors.length) console.warn(`console errors (${theme}):\n${errors.join("\n")}`);
  await context.close();
}
await browser.close();
