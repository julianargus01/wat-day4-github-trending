import { logger, schedules } from "@trigger.dev/sdk/v3";
import * as cheerio from "cheerio";
import nodemailer from "nodemailer";

const RECIPIENT = "mostmessages@gmail.com";
const TOP_N = 10;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) github-trending-digest/1.0";

type Repo = {
  fullName: string;
  url: string;
  description: string;
  language: string;
  stars: string;
  momentum: string;
};

/** Scrape https://github.com/trending for one period. Defensive: skips malformed rows. */
async function fetchTrending(period: "daily" | "weekly"): Promise<Repo[]> {
  const url = `https://github.com/trending?since=${period}`;
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "text/html" },
  });
  if (!res.ok) {
    throw new Error(`GitHub trending fetch failed (${period}): HTTP ${res.status}`);
  }
  const $ = cheerio.load(await res.text());
  const rows = $("article.Box-row");
  if (rows.length === 0) {
    // Layout changed — fail loudly so the run surfaces it rather than emailing nothing.
    throw new Error(
      `Parsed 0 trending rows for ${period}. GitHub's HTML likely changed (selector article.Box-row).`,
    );
  }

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
        language:
          $el.find('[itemprop="programmingLanguage"]').first().text().trim() || "—",
        stars: $el.find('a[href$="/stargazers"]').first().text().trim() || "?",
        momentum: $el.find(".float-sm-right").last().text().trim() || "",
      });
    } catch {
      /* skip a single malformed row, keep the rest */
    }
  });
  return repos.slice(0, TOP_N);
}

function renderSection(title: string, repos: Repo[]): string {
  const items = repos
    .map((r, i) => {
      const mo = r.momentum ? ` &middot; <strong>${r.momentum}</strong>` : "";
      return `
      <li style="margin:0 0 14px 0;">
        <a href="${r.url}" style="font-size:15px;font-weight:600;color:#0969da;text-decoration:none;">
          ${i + 1}. ${r.fullName}
        </a><br>
        <span style="color:#57606a;font-size:13px;">${r.language} &middot; ⭐ ${r.stars}${mo}</span><br>
        <span style="color:#24292f;font-size:13px;">${r.description}</span>
      </li>`;
    })
    .join("");
  return `<h2 style="font-size:18px;color:#24292f;border-bottom:1px solid #d0d7de;padding-bottom:6px;">${title}</h2>
    <ol style="list-style:none;padding:0;margin:0 0 24px 0;">${items}</ol>`;
}

function renderEmail(daily: Repo[], weekly: Repo[], dateStr: string): string {
  return `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:680px;margin:0 auto;padding:16px;">
    <h1 style="font-size:22px;color:#24292f;">GitHub Trending — ${dateStr}</h1>
    <p style="color:#57606a;font-size:13px;">Top ${TOP_N} repos by momentum. Source: github.com/trending</p>
    ${renderSection("🔥 Trending Today", daily)}
    ${renderSection("📈 Trending This Week", weekly)}
    <p style="color:#8c959f;font-size:11px;border-top:1px solid #d0d7de;padding-top:8px;">Automated daily by Trigger.dev · WAT Day 4 build</p>
  </body></html>`;
}

async function sendEmail(subject: string, html: string): Promise<void> {
  const user = process.env.GMAIL_ADDRESS;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) {
    throw new Error(
      "Missing GMAIL_ADDRESS / GMAIL_APP_PASSWORD env vars (set in .env for dev and in the Trigger.dev dashboard for prod).",
    );
  }
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });
  await transporter.sendMail({ from: user, to: RECIPIENT, subject, html });
}

export const githubTrendingDigest = schedules.task({
  id: "github-trending-digest",
  // 8:00 AM Eastern, daily. (IANA zone for Atlanta/Eastern is America/New_York.)
  cron: { pattern: "0 8 * * *", timezone: "America/New_York" },
  maxDuration: 120,
  run: async (payload) => {
    const dateStr = payload.timestamp.toLocaleDateString("en-US", {
      timeZone: payload.timezone || "America/New_York",
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    const [daily, weekly] = await Promise.all([
      fetchTrending("daily"),
      fetchTrending("weekly"),
    ]);
    logger.log("Scraped trending repos", { daily: daily.length, weekly: weekly.length });

    const html = renderEmail(daily, weekly, dateStr);
    await sendEmail(`GitHub Trending — ${dateStr}`, html);
    logger.log("Digest emailed", { to: RECIPIENT });

    return { dailyCount: daily.length, weeklyCount: weekly.length, sentTo: RECIPIENT };
  },
});
