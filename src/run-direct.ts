/**
 * Direct test runner — executes the digest logic without going through Trigger.dev.
 * Fetches GitHub trending, builds the email, and sends it.
 * Run: npx tsx src/run-direct.ts
 */
import * as cheerio from "cheerio";
import nodemailer from "nodemailer";
import { config } from "dotenv";

config();

const RECIPIENT = "mostmessages@gmail.com";
const TOP_N = 10;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) github-trending-digest/1.0";

type Repo = { fullName: string; url: string; description: string; language: string; stars: string; momentum: string };

async function fetchTrending(period: "daily" | "weekly"): Promise<Repo[]> {
  const url = `https://github.com/trending?since=${period}`;
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" } });
  if (!res.ok) throw new Error(`GitHub trending fetch failed (${period}): HTTP ${res.status}`);
  const $ = cheerio.load(await res.text());
  const rows = $("article.Box-row");
  if (rows.length === 0) throw new Error(`Parsed 0 rows for ${period} — selector article.Box-row may have changed.`);
  const repos: Repo[] = [];
  rows.each((_, el) => {
    try {
      const $el = $(el);
      const path = $el.find("h2 a").attr("href")?.trim();
      if (!path) return;
      repos.push({
        fullName: path.replace(/^\//, ""),
        url: `https://github.com${path}`,
        description: $el.find("p").first().text().trim() || "(no description)",
        language: $el.find('[itemprop="programmingLanguage"]').first().text().trim() || "—",
        stars: $el.find('a[href$="/stargazers"]').first().text().trim() || "?",
        momentum: $el.find(".float-sm-right").last().text().trim() || "",
      });
    } catch { /* skip malformed row */ }
  });
  return repos.slice(0, TOP_N);
}

function renderSection(title: string, repos: Repo[]): string {
  const items = repos.map((r, i) => {
    const mo = r.momentum ? ` &middot; <strong>${r.momentum}</strong>` : "";
    return `<li style="margin:0 0 14px 0;">
      <a href="${r.url}" style="font-size:15px;font-weight:600;color:#0969da;text-decoration:none;">${i + 1}. ${r.fullName}</a><br>
      <span style="color:#57606a;font-size:13px;">${r.language} &middot; ⭐ ${r.stars}${mo}</span><br>
      <span style="color:#24292f;font-size:13px;">${r.description}</span>
    </li>`;
  }).join("");
  return `<h2 style="font-size:18px;color:#24292f;border-bottom:1px solid #d0d7de;padding-bottom:6px;">${title}</h2>
    <ol style="list-style:none;padding:0;margin:0 0 24px 0;">${items}</ol>`;
}

async function main() {
  const user = process.env.GMAIL_ADDRESS;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) throw new Error("Missing GMAIL_ADDRESS / GMAIL_APP_PASSWORD in .env");

  console.log("Fetching GitHub trending (daily + weekly)...");
  const [daily, weekly] = await Promise.all([fetchTrending("daily"), fetchTrending("weekly")]);
  console.log(`  Daily: ${daily.length} repos | Weekly: ${weekly.length} repos`);

  const dateStr = new Date().toLocaleDateString("en-US", {
    timeZone: "America/New_York", weekday: "long", year: "numeric", month: "long", day: "numeric",
  });

  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:680px;margin:0 auto;padding:16px;">
    <h1 style="font-size:22px;color:#24292f;">GitHub Trending — ${dateStr}</h1>
    <p style="color:#57606a;font-size:13px;">Top ${TOP_N} repos by momentum. Source: github.com/trending</p>
    ${renderSection("🔥 Trending Today", daily)}
    ${renderSection("📈 Trending This Week", weekly)}
    <p style="color:#8c959f;font-size:11px;border-top:1px solid #d0d7de;padding-top:8px;">Automated daily by Trigger.dev · WAT Day 4 build</p>
  </body></html>`;

  console.log(`Sending to ${RECIPIENT}...`);
  const transporter = nodemailer.createTransport({ service: "gmail", auth: { user, pass: pass.replace(/\s+/g, "") } });
  await transporter.sendMail({ from: user, to: RECIPIENT, subject: `GitHub Trending — ${dateStr}`, html });
  console.log("Done. Check your inbox.");
}

main().catch(e => { console.error(e); process.exit(1); });
