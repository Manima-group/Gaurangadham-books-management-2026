import type { NextConfig } from "next";
import { execSync } from "node:child_process";

// Short app version shown in the side menu and on My Account (src/lib/version.ts).
// Vercel gives the deployed commit; locally fall back to git, else leave it blank.
function commit(): string {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}
// Build date in India time, e.g. 2026.12.12.
const buildDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" })
  .format(new Date())
  .replaceAll("-", ".");

const nextConfig: NextConfig = {
  env: { APP_BUILD_DATE: buildDate, APP_COMMIT: commit() },
  serverExternalPackages: ["postgres", "pdfkit", "exceljs", "fontkit"],
  // Re-use pages visited in the last 30 s when going back and forth — instant navigation.
  // Any change a user makes refreshes the affected pages immediately.
  // bodySizeLimit: room for an Excel book list upload (the import itself caps files at 2 MB).
  experimental: { staleTimes: { dynamic: 30 }, serverActions: { bodySizeLimit: "3mb" } },
  // The PDF route reads these at runtime; make sure Vercel ships them with it.
  outputFileTracingIncludes: {
    "/api/export/[kind]": ["./assets/fonts/**", "./node_modules/pdfkit/js/data/**"],
    "/api/export/**": ["./assets/fonts/**", "./node_modules/pdfkit/js/data/**"],
  },
};

export default nextConfig;
