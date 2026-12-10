// The Worker's settings beyond what `wrangler types` reads from wrangler.jsonc. All are
// optional, so a missing one switches a feature off rather than breaking the build.
// Secrets are set with `npx wrangler secret put <NAME>`.
interface __BaseEnv_Env {
  // The Station's own login (src/server/auth.ts). Secrets.
  STATION_PASSWORD?: string;
  MCP_SECRET?: string; // signs the login cookie and the tokens the MCP server hands to Claude
  MCP_TOKEN?: string; // optional plain Bearer token for an MCP client with no login flow
  STATS_TOKEN?: string; // optional Bearer token for GET /api/station/export
  DEMO?: string; // "1" only on a public demo Station with sample data: no login, no pulls, no app connections
  STATION_DEV?: string; // "1" in .dev.vars only: the local preview skips the login
  // Cloudflare Access in front of the Station, for anyone who sets it up (station.ts).
  ACCESS_TEAM?: string; // the Access team domain, like yourname.cloudflareaccess.com
  ACCESS_AUD?: string; // the Access application's audience tag
  // Developer apps (src/server/social.ts). Secrets, except the YouTube client ID.
  TIKTOK_CLIENT_KEY?: string;
  TIKTOK_CLIENT_SECRET?: string;
  IG_APP_ID?: string;
  IG_APP_SECRET?: string;
  IG_CONFIG_ID?: string; // the login configuration ID from Meta's dashboard
  YOUTUBE_CLIENT_SECRET?: string;
  // The Google Sheet reader (src/server/sheet.ts).
  SHEET_CSV_URL?: string; // local preview only: a CSV address to read instead of the Sheet
  // Bindings that may be absent: the Workflow in an older local setup, R2 until it is
  // switched on, Workers AI in the local preview.
  SOCIAL_PULL?: Workflow;
  THUMBS?: R2Bucket;
  AI?: Ai;
}
