#!/usr/bin/env node
/**
 * Builds the website's legal pages (site/legal/…) from docs/legal/*.md, so the texts
 * have one source. Run after editing the Markdown: `node scripts/build-legal.mjs`.
 * Handles the Markdown these documents use: headings, paragraphs, lists, tables,
 * bold, code, links.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "docs/legal");
const OUT = path.join(root, "site/legal");
const SITE = "https://insipid5.github.io/openmargin";
const REPO = "https://github.com/Insipid5/openmargin";

const PAGES = [
  { file: "privacy-policy.md", slug: "privacy", description: "What personal data OpenMargin handles, why, who receives it and what your rights are." },
  { file: "terms-of-service.md", slug: "terms", description: "The agreement for using OpenMargin Cloud, the hosted version of OpenMargin." },
  { file: "dpa.md", slug: "dpa", description: "GDPR Art. 28, UK GDPR and CCPA terms for store data processed by OpenMargin Cloud, with the sub-processor list." },
  { file: "cookie-notice.md", slug: "cookies", description: "The cookies OpenMargin sets: one sign-in cookie and two display preferences. No tracking." },
  { file: "refund-policy.md", slug: "refunds", description: "Refunds for OpenMargin Cloud subscriptions and the one-time setup." },
  { file: "acceptable-use.md", slug: "acceptable-use", description: "What you may not do with OpenMargin Cloud." },
];
const slugOf = Object.fromEntries(PAGES.map((p) => [p.file, p.slug]));

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const anchor = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Links between the Markdown files become links between the pages; repo files go to GitHub. */
function href(target) {
  const [file, hash] = target.split("#");
  if (slugOf[file]) return `../${slugOf[file]}/${hash ? `#${hash}` : ""}`;
  if (file.startsWith("../../")) return `${REPO}/blob/main/${file.slice(6)}`;
  return target;
}

function inline(text) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, target) => `<a href="${href(target)}">${label}</a>`);
  s = s.replace(/(^|[\s(])(https:\/\/[^\s<)]+[^\s<).,])/g, '$1<a href="$2">$2</a>');
  // Square brackets that are not links are blanks the owner still has to fill in.
  s = s.replace(/\[([A-Za-z][^\]<]*)\]/g, '<mark class="blank">[$1]</mark>');
  return s;
}

function toHtml(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let title = "";
  let i = 0;
  const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      if (level === 1) title = h[2];
      out.push(level === 1 ? `<h1>${inline(h[2])}</h1>` : `<h${level} id="${anchor(h[2])}">${inline(h[2])}</h${level}>`);
      i++;
      continue;
    }
    if (line.trim().startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      const hasHeader = rows.length > 1 && rows[1].every((c) => /^:?-+:?$/.test(c));
      const head = hasHeader ? rows[0] : null;
      const body = hasHeader ? rows.slice(2) : rows;
      const blankHead = head && head.every((c) => c === "");
      out.push(
        `<div class="tablewrap"><table>${head && !blankHead ? `<thead><tr>${head.map((c) => `<th scope="col">${inline(c)}</th>`).join("")}</tr></thead>` : ""}<tbody>${body
          .map((r) => `<tr>${r.map((c, n) => (blankHead && n === 0 ? `<th scope="row">${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join("")}</tr>`)
          .join("")}</tbody></table></div>`,
      );
      continue;
    }
    const li = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push(m[3]);
        i++;
      }
      out.push(`<${ordered ? "ol" : "ul"}>${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\||\s*([-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${inline(para.join(" "))}</p>`);
  }
  return { title, html: out.join("\n") };
}

const CSS = `
@font-face { font-family: "Bricolage"; src: url("{A}fonts/BricolageGrotesque-var.woff2") format("woff2"); font-weight: 200 800; font-stretch: 75% 100%; font-display: swap; }
:root { --bg:#E7EAF3; --surface:#F6F7FB; --ink:#161827; --text:#2A2D42; --muted:#5B5F78; --rule:#D3D7E5; --accent:#1D3CE6; --band:#1D3CE6; --mark:#FFF1B8; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { --bg:#070B24; --surface:#0E1438; --ink:#EEF0FF; --text:#CDD2F3; --muted:#A3A9D6; --rule:#222B5E; --accent:#8C9EFF; --band:#0A1240; --mark:#4A3D00; color-scheme: dark; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 400 17px/1.65 "Bricolage", ui-sans-serif, system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
a { color: var(--accent); text-underline-offset: 3px; }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 2px; }
header.top { background: var(--band); }
header.top .wrap { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 24px; }
header.top a { color: #fff; text-decoration: none; font-weight: 650; }
header.top nav a { font-weight: 450; font-size: 15px; margin-left: 18px; opacity: .9; }
.wrap { max-width: 860px; margin: 0 auto; padding: 0 24px; }
main { padding: 44px 0 72px; }
h1 { font-size: clamp(32px, 5vw, 46px); line-height: 1.1; color: var(--ink); margin: 0 0 8px; font-weight: 700; letter-spacing: -.01em; }
h2 { font-size: 24px; color: var(--ink); margin: 44px 0 10px; line-height: 1.25; }
h3 { font-size: 19px; color: var(--ink); margin: 30px 0 8px; }
p, ul, ol { margin: 0 0 14px; }
li { margin-bottom: 6px; }
code { font: 14px/1.4 ui-monospace, Menlo, Consolas, monospace; background: var(--surface); border: 1px solid var(--rule); border-radius: 4px; padding: 1px 5px; }
.tablewrap { overflow-x: auto; margin: 0 0 18px; border: 1px solid var(--rule); border-radius: 10px; background: var(--surface); }
table { border-collapse: collapse; width: 100%; font-size: 15px; line-height: 1.5; }
th, td { text-align: left; vertical-align: top; padding: 10px 14px; border-bottom: 1px solid var(--rule); }
tr:last-child > * { border-bottom: 0; }
th { color: var(--ink); font-weight: 650; }
mark.blank { background: var(--mark); color: inherit; border-radius: 3px; padding: 0 3px; }
.draft { background: var(--surface); border: 1px solid var(--rule); border-left: 4px solid var(--accent); border-radius: 8px; padding: 12px 16px; font-size: 15px; margin: 18px 0 28px; }
footer { border-top: 1px solid var(--rule); padding: 26px 0 48px; font-size: 14.5px; color: var(--muted); }
footer a { margin-right: 16px; white-space: nowrap; }
ul.cards { list-style: none; padding: 0; display: grid; gap: 12px; }
ul.cards li { background: var(--surface); border: 1px solid var(--rule); border-radius: 10px; padding: 14px 18px; margin: 0; }
ul.cards a { font-weight: 650; font-size: 18px; }
ul.cards p { margin: 4px 0 0; color: var(--muted); font-size: 15.5px; }
`;

const DRAFT =
  '<p class="draft"><strong>Draft.</strong> OpenMargin Cloud is not on sale yet. This text takes effect when it launches; the highlighted blanks will be filled in before then. The self-hosted software is covered by the AGPL-3.0 licence only.</p>';

function page({ title, description, body, depth, canonical }) {
  const up = "../".repeat(depth);
  const nav = PAGES.map((p) => `<a href="${up}legal/${p.slug}/">${p.navTitle}</a>`).join(" ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · OpenMargin</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)} · OpenMargin">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="https://raw.githubusercontent.com/Insipid5/openmargin/main/site/assets/og.png">
<meta property="og:image:width" content="1280">
<meta property="og:image:height" content="640">
<link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">
<style>${CSS.replaceAll("{A}", `${up}assets/`)}</style>
</head>
<body>
<header class="top"><div class="wrap"><a href="${up}">OpenMargin</a><nav aria-label="Site"><a href="${up}legal/">Legal</a><a href="${REPO}">Source code</a></nav></div></header>
<main><div class="wrap">
${body}
</div></main>
<footer><div class="wrap"><p>${nav}</p><p>OpenMargin is an independent open-source project (AGPL-3.0). It is not affiliated with, endorsed by or sponsored by Shopify Inc., Meta Platforms, Inc. or Triple Whale Inc.; those names are trademarks of their owners.</p></div></footer>
</body>
</html>
`;
}

const built = PAGES.map((p) => ({ ...p, ...toHtml(readFileSync(path.join(SRC, p.file), "utf8")) }));
for (const p of PAGES) p.navTitle = built.find((b) => b.slug === p.slug).title.replace(/ \(.*\)$/, "");

for (const p of built) {
  const body = p.html.replace("</h1>", `</h1>\n${DRAFT}`);
  mkdirSync(path.join(OUT, p.slug), { recursive: true });
  writeFileSync(path.join(OUT, p.slug, "index.html"), page({ title: p.title, description: p.description, body, depth: 2, canonical: `${SITE}/legal/${p.slug}/` }));
}

const index = `<h1>Legal</h1>
<p>These documents cover OpenMargin Cloud, the hosted service, and this website. When you self-host OpenMargin, nobody else receives your data and only the <a href="${REPO}/blob/main/LICENSE">AGPL-3.0 licence</a> applies.</p>
${DRAFT}
<ul class="cards">
${built.map((p) => `<li><a href="./${p.slug}/">${esc(p.title)}</a><p>${esc(p.description)}</p></li>`).join("\n")}
</ul>
<h2 id="open-source">Open source</h2>
<p>OpenMargin is licensed under the GNU Affero General Public License v3.0. The complete source code of the version that runs in OpenMargin Cloud and in the public demo is at <a href="${REPO}">${REPO}</a>. Third-party components and fonts are listed with their licences in <a href="${REPO}/blob/main/THIRD_PARTY_LICENSES">THIRD_PARTY_LICENSES</a>.</p>
<h2 id="security">Security</h2>
<p>To report a vulnerability, use the private channel described in <a href="${REPO}/blob/main/SECURITY.md">SECURITY.md</a>.</p>`;
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "index.html"), page({ title: "Legal", description: "Privacy policy, terms, data processing agreement, cookie notice, refund policy and acceptable use policy for OpenMargin Cloud.", body: index, depth: 1, canonical: `${SITE}/legal/` }));
console.log(`Wrote ${built.length + 1} pages to site/legal/`);
