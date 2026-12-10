# Setting up a Station

This guide is written for Claude. The owner says "Set up my Station" and you walk them through it.

## How to run this walkthrough

- One action per message, then wait for the owner to say it is done. Never stack two things to do.
- Plain words. Assume they have never used a terminal. Say what a step is for in one short sentence.
- Run the commands yourself where you can. Hand the owner only what needs their own hands: making accounts, signing in, typing a password, clicking Allow.
- Never ask the owner to tell you a password or a secret, and never print one. When a secret is needed, give them the command and let them type the value into the terminal.
- Never create an account, accept terms or click Allow for them.
- If a command fails, read the error, fix what you can, and explain in one line. Do not skip a step.
- Developer sites change. If a screen does not match what is written here, look at the service's current documentation rather than guessing.
- Keep a short list of what is done so you can pick up where you left off in a later session.

## Step 0. Two questions first

Ask these before anything else, one at a time.

1. "What should your Station be called?" (for example "Maya Station"). From it make a short name with only small letters, numbers and dashes (for example `maya-station`). This becomes part of the address.
2. "How do you want your numbers to get in?" Explain the two choices in a sentence each:
   - **Google Sheet** (Part A): works today, no approvals. They keep one row per post in a Sheet.
   - **Developer apps** (Part B): the Station pulls numbers by itself, but each app has to approve them first, which can take days and can be refused.

   If they are unsure, start with the Google Sheet. A developer app can be added later for any one app, and that app's Sheet rows are then ignored.

## Step 1. What the computer needs

Check, and help install what is missing:

- Node.js 20 or newer (`node --version`). If missing, send them to https://nodejs.org to install the LTS version.
- This folder open in Claude Code.

Then run `npm install`.

## Step 2. A free Cloudflare account

1. Ask the owner to make a free account at https://dash.cloudflare.com/sign-up and confirm their email. Wait.
2. Run `npx wrangler login`. A browser page opens; they click Allow. Wait.
3. Check with `npx wrangler whoami`.

If this is their first Worker, Cloudflare asks them to pick a `workers.dev` subdomain the first time they deploy. That is normal; any name is fine.

## Step 3. Name it

Edit `wrangler.jsonc` (comments in the file explain each line):

- `name`: the short name from step 0.
- `workflows[0].name`: the short name plus `-pull`.
- `d1_databases[0].database_name`: the short name.
- `vars.STATION_NAME`: the full name from step 0.
- `vars.OWNER_NAME` and `vars.CONTACT_EMAIL`: ask for these. They appear only on the `/privacy` and `/terms` pages, which the developer apps require. If they will only ever use the Google Sheet, these can stay blank.
- `vars.TIME_ZONE`: their time zone as an IANA name (for example `America/New_York`). Ask which city they live near and pick the zone.

## Step 4. The database

1. Run `npx wrangler d1 create <short name>`.
2. Copy the `database_id` from its output into `wrangler.jsonc` in place of `PASTE-D1-DATABASE-ID-HERE`.
3. Run `npm run db:migrate:remote` and answer yes when it asks to apply the migrations.

## Step 5. Secrets

Two are required. The owner types the values; you never see them.

1. The password they will sign in with. Tell them: at least 12 characters, not one they use anywhere else. Give them this to run themselves, and tell them the typing stays hidden:

   ```bash
   npx wrangler secret put STATION_PASSWORD
   ```

2. The signing secret. This one is random and nobody needs to remember it, so run it yourself:

   ```bash
   openssl rand -hex 32 | npx wrangler secret put MCP_SECRET
   ```

If `wrangler secret put` says the Worker does not exist yet and offers to create it, answer yes.

## Step 6. First deploy

Ask before running it, then run `npm run deploy`. It runs the checks, builds the page and puts it online. The output ends with the address, like `https://maya-station.<subdomain>.workers.dev`. Give them the address with `/station` on the end and ask them to sign in with their password.

The Posts tab is empty until numbers arrive. Go to Part A or Part B.

## Part A. Numbers from a Google Sheet

### A1. Make the Sheet

1. Ask the owner to go to https://sheets.new, then File, Import, Upload, and pick `sheet-template.csv` from this folder (choose "Replace spreadsheet"). Wait.
2. Ask them to delete the three example rows under the header.

If you have a Google Sheets connector in this session, you may offer to create and fill the Sheet for them instead.

### A2. Share it

The Station reads the Sheet without signing in to Google, so the Sheet has to be readable by link.

1. Tell them plainly first: anyone who has the link can see what is in the Sheet, so keep only post numbers in it.
2. Share, General access, "Anyone with the link", role Viewer. Wait.
3. Ask them to copy the Sheet's address from the browser and paste it to you.

### A3. Point the Station at it

1. Put the whole address in `vars.SHEET_ID` in `wrangler.jsonc`. The Station reads the tab that address points at (the first tab when it names none). Only if their posts are on a different tab, set `SHEET_GID` to the number after `gid=` in the address while that tab is open.
2. Ask, then run `npm run deploy`.

### A4. Fill it in

One row per post per app. The same video on three apps is three rows; the Station pairs them into one video by posting time and hook.

| Column | What goes in it | Needed? |
| --- | --- | --- |
| Platform | TikTok, Instagram or YouTube (the link decides if they disagree) | no |
| Link | The post's link: open the post, Share, Copy link | yes |
| Posted | The day it went up. 2026-11-21 is the safest way to write it; 11/21/2026 works too | yes |
| Time | The time it went up, like 6:30 PM | no |
| Hook | The words on screen in the first second | no |
| Caption | The caption | no |
| Views, Likes, Comments, Shares, Saves | Whole numbers; 1,234 and 12.5K both work | Views, yes |
| Skip rate % | The share of viewers gone by 0:03 (lower is better). 38 and 38% both work | no |
| Still watching at 0:05 % | The share still there at five seconds | no |
| Avg watch (s) | Average watch time in seconds | no |
| Length (s) | The video's length, like 14 or 0:14 | no |
| New followers | Followers gained from the post | no |
| Cover | A link to a cover image, if they have one | no |

Where the numbers are, as of this writing (check the app if a name has moved):

- **TikTok**: open the post, More data (or the three dots, Analytics). Views, likes, comments, shares and saves are at the top. Average watch time and the retention graph are under it; read the graph at 0:03 for the skip rate (100 minus the percent still watching) and at 0:05 for still watching.
- **Instagram**: open the Reel, View insights. Views, likes, comments, shares, saves, average watch time, and the skip rate where Instagram shows it.
- **YouTube**: YouTube Studio, Content, the Short, Analytics. Views and likes on Overview; average view duration and the retention graph on Engagement.

Blank cells are fine. They show as blank on the Station, never as zero.

Things a real Sheet does that are worth knowing:

- A number typed on the Station (tap a cell on Posts) wins over the Sheet's number for that post until it is cleared there. If the Station shows something different from the Sheet, that is why.
- A date like 03/04/2026 is read month first (March 4). A date that can only be day first (28/11/2026) is understood. When in doubt, write 2026-04-03.
- A percent cell that shows something impossible, like 4700%, is treated as blank. That happens when a plain number lands in a cell formatted as a percent: retype it.
- A row is matched to its post by its link, so a row can be moved or re-sorted freely. Deleting a row removes that post from the Station on the next read.
- A title row above the header, blank rows, and extra columns of their own are all fine.
- Covers: a YouTube post gets its cover by itself. TikTok and Instagram posts usually show an empty frame unless a cover image link is put in the Cover column.

Column headers can be reworded a little (for example "URL" for Link, "Plays" for Views), but keep one header row with a link column in it.

### A5. See it

On the Station, press the star at the top left, then Pull now. The posts appear within a minute. After that the Sheet is read every hour at two minutes past.

If nothing shows, read what the last pull found. The page does not show it, so look it up yourself:

```bash
npx wrangler d1 execute DB --remote --command "SELECT started_at, status, detail FROM station_runs ORDER BY started_at DESC LIMIT 3"
```

The `detail` says how many posts the Sheet gave and the first rows it left out and why (no link, a date it could not read, a link that is not a post link), by their row number in the Sheet. If it says the Sheet could not be read, it is not shared by link; if it says the tab was not found, clear `SHEET_GID`. Once Claude is connected (step 7), the `overview` tool answers the same under `lastPull`.

Offer once: "Want me to keep the Sheet up to date for you?" If they have Claude in Chrome or a Sheets connector, you can read their analytics screens or screenshots and fill rows in. Only write what you can actually read.

## Part B. Numbers from developer apps

Do only the apps the owner was approved for, or wants to apply for. Each needs the Station to be deployed first (step 6), because the apps ask for its address.

Addresses every app will ask for (replace ADDRESS with theirs, no `/station` on the end):

- Privacy policy: `https://ADDRESS/privacy`
- Terms: `https://ADDRESS/terms`
- Redirect address: `https://ADDRESS/api/station/connect/tiktok/callback` (or `instagram`, or `youtube`)

After an app's secrets are set, run `npm run deploy`, then have the owner open `https://ADDRESS/api/station/connect/<tiktok|instagram|youtube>` while signed in to the Station and allow it. The first pull runs within the hour, or at once with Pull now.

Be honest with the owner at the start of each: approval is the app's decision, it can take days, and it can be refused. The Google Sheet works in the meantime.

### B1. TikTok

1. https://developers.tiktok.com, sign in, Manage apps, create an app.
2. Add the products Login Kit and Display API. Scopes: `user.info.basic`, `user.info.stats`, `video.list`.
3. Add the redirect address, privacy and terms links above.
4. Secrets (the owner pastes each value themselves):

   ```bash
   npx wrangler secret put TIKTOK_CLIENT_KEY
   ```

   ```bash
   npx wrangler secret put TIKTOK_CLIENT_SECRET
   ```

5. TikTok's Sandbox mode lets the app's own listed test accounts connect before review; add the owner's account as a target user there. Going past Sandbox needs TikTok's review.

TikTok's API gives views, likes, comments and shares. It does not give skip rate or watch time: those are typed on the Station (tap the cell) or kept in the Sheet.

### B2. Instagram

Needs a professional (Creator or Business) Instagram account.

1. https://developers.facebook.com, create an app, add "Instagram API" with the login that goes through Facebook ("Instagram API with Facebook Login" or "Unified login", whichever the current dashboard offers).
2. Make a login configuration with the permissions `instagram_basic` and `instagram_manage_insights`, and note its configuration ID.
3. Add the redirect address.
4. Secrets: `IG_APP_ID`, `IG_APP_SECRET`, `IG_CONFIG_ID`, each with `npx wrangler secret put <NAME>`, typed by the owner.
5. While the Meta app is in Development mode it works for the people listed on the app (its admins and testers), which is enough for the owner's own account. If the Station connects but finds no account, put the Instagram account ID in `vars.IG_ACCOUNT_ID`.

### B3. YouTube

1. https://console.cloud.google.com, new project, turn on "YouTube Data API v3" and "YouTube Analytics API".
2. Set up the consent screen (Google Auth Platform). With a personal Gmail it has to be External; add the owner as a test user.
3. Create an OAuth client, type Web application, with the redirect address.
4. Put the client ID in `vars.YOUTUBE_CLIENT_ID` (it is not secret). The client secret is: `npx wrangler secret put YOUTUBE_CLIENT_SECRET`.
5. Tell the owner this plainly: while a Google app is External and in Testing, the login lapses after 7 days and they have to reconnect each week. Publishing the app removes that, but Google reviews apps that read analytics. A school or work Google account that can make the app Internal avoids both. If the weekly reconnect is a nuisance, YouTube through the Sheet is the simpler path.

## Step 7. Connect Claude

So the owner's Claude can read the Station and save hooks:

- **Claude app**: Settings, Connectors, Add custom connector, address `https://ADDRESS/mcp`. It sends them to the Station's login, then an Allow page.
- **Claude Code**: `claude mcp add --transport http station https://ADDRESS/mcp`, then `/mcp` to sign in.

## Step 8. Make it theirs

Two short questions, then set them up through the connector (or show them the buttons):

1. "What kinds of video do you post?" Their answers become their series (for example Tutorials, Day in the life). Save them with `set_series`, or they press Add series on the Posts tab. Each post can then be tagged with one from the tag icon after its hook.
2. "Do the stages on the CMS board fit how you work?" The board starts with Hook/Ideas, Greenlit Concepts, Scripts Written, Pre-Production, Production, Editing, Complete and Posted. Change them with `set_board`, or they press Edit board.

Then offer to add their first few video ideas to the board as cards (`add_card`).

## Step 9. On the phone

Open `https://ADDRESS/station` in Safari, sign in, Share, Add to Home Screen. On Android: Chrome, the menu (three dots), Add to Home screen.

If they want to see every tab with numbers in it before their own posts arrive, they can try the sample data on their computer: `npm run demo`, then `npm run preview`, then open http://localhost:8787/station. It only touches the local copy, never the live Station, and `npm run demo -- --clear` takes it out.

## When something goes wrong

- **"This Station has no password yet"**: step 5 was skipped, or the deploy ran before the secrets. Set both secrets, then deploy again.
- **The page says Not available**: they are signed out. Open `/login`.
- **Forgot the password**: run `npx wrangler secret put STATION_PASSWORD` again with a new one.
- **Sign every device out**: set a new `MCP_SECRET` (step 5, command 2). Claude's connector has to be allowed again too.
- **Sheet numbers look old**: the Station shows what the Sheet held at the last hourly read. Press Pull now.
- **A post is missing**: its row has no link, no readable date, or the same link is on two rows. The run log (Part A5) names the first such row.
