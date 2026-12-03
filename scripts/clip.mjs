// Captures a zoomed (2x) region of a page: node scripts/clip.mjs <url> <out.png> <x> <y> <w> <h> [light|dark]
import { chromium } from "@playwright/test";
const [url, out, x, y, w, h, theme="light"] = process.argv.slice(2);
const b = await chromium.launch();
const c = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
await c.addInitScript((t) => localStorage.setItem("theme", t), theme);
const p = await c.newPage();
await p.goto(url, { waitUntil: "networkidle" });
await p.waitForTimeout(300);
await p.screenshot({ path: out, clip: { x: +x, y: +y, width: +w, height: +h }, fullPage: true });
await b.close();
