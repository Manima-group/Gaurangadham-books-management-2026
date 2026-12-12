/**
 * Short app version, stamped at build time (see next.config.ts):
 * "v2026.12.12 · a2e9ce6" = build date (India time) · first 7 letters of the deployed commit.
 * Shown small in the side menu and on My Account so a user can read it out when asking for help.
 */
export const APP_BUILD_DATE = process.env.APP_BUILD_DATE ?? "";
export const APP_COMMIT = process.env.APP_COMMIT ?? "";
export const APP_VERSION = [APP_BUILD_DATE && `v${APP_BUILD_DATE}`, APP_COMMIT].filter(Boolean).join(" · ") || "dev";
