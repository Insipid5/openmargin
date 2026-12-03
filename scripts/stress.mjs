/**
 * Hydration stress test: parallel browsers load pages again and again and fail on any page error
 * or console error (React #418 came back only under load, when the stream arrives in pieces).
 * Usage: node scripts/stress.mjs [baseURL] [workers=6] [reps=25] [paths]
 */
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://127.0.0.1:3210";
const workers = Number(process.argv[3] ?? 6);
const reps = Number(process.argv[4] ?? 25);
const urls = (process.argv[5] ?? "/,/attribution?range=30,/orders,/attribution/pixel,/sync,/cogs,/products").split(",");
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
let loads = 0;
let bad = 0;
await Promise.all(
  Array.from({ length: workers }, async (_, w) => {
    const theme = ["till", "halo", "meter"][w % 3];
    const mode = w % 2 ? "dark" : "light";
    const ctx = await browser.newContext({ colorScheme: mode, baseURL: base, viewport: w % 2 ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
    await ctx.addCookies([
      { name: "openmargin-theme", value: theme, url: base },
      { name: "openmargin-mode", value: mode, url: base },
    ]);
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push(`pageerror ${e.message.slice(0, 2000)}`));
    page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 2000)));
    for (let r = 0; r < reps; r++)
      for (const u of urls) {
        try {
          await page.goto(u, { waitUntil: r % 2 ? "load" : "networkidle" });
          await page.waitForTimeout(r % 3 ? 50 : 400);
        } catch (e) {
          errs.push(`navigation ${e.message.slice(0, 200)}`);
        }
        loads++;
        if (errs.length) {
          bad++;
          console.log("BAD", theme, mode, u, "\n  " + errs.join("\n  "));
          errs.length = 0;
        }
      }
    await ctx.close();
  }),
);
console.log("loads", loads, "bad", bad);
await browser.close();
process.exit(bad ? 1 : 0);
