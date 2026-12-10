# Station4U

A private short-video dashboard (TikTok, Instagram, YouTube Shorts) on a Cloudflare Worker. This file is for Claude. If the owner asks to set the Station up, follow `SETUP.md` exactly.

## Rules

- The owner may be new to code. Explain each step plainly. In a setup walkthrough, give one action per message, then wait for them.
- Never print, read aloud, commit or copy a secret (`.dev.vars`, the password, `MCP_SECRET`, `MCP_TOKEN`, any app secret). The owner types secrets into the terminal themselves.
- Deploy only when the owner asks. Ask before anything that deletes data in the database.
- Never invent a number. A blank is unknown.
- Small samples are hints, not findings: do not claim one thing caused a post to do well.

## Layout

- `src/worker.ts`: routes and the every-minute cron.
- `src/server/auth.ts`: the password login (cookie signed with `MCP_SECRET`).
- `src/server/station.ts`: the page's API (`/api/station/docs`, `/live`, `/pull`, `/export`, `/connect/<app>`).
- `src/server/social.ts`, `social-parse.ts`: the API pulls. Parsing is pure and tested.
- `src/server/sheet.ts`, `sheet-parse.ts`: the Google Sheet reader. Parsing is pure and tested.
- `src/server/mcp.ts`: the MCP server at `/mcp` (tools start with READ or WRITE).
- `src/server/board.ts`: the CMS board's rules (stages, card fields, what a field may hold), pure and tested, shared by the page and the MCP tools. A new card field goes here first (`Card`, `cardOf`, `cardIn`), then in `CARD_FIELDS` in `mcp.ts` and in `kbOpen` and `kbSaveForm` in `app.js`. It also holds `matchCardPosts`, which links a Posted card to its post (see The CMS board).
- `src/server/growth.ts`: the Growth tab's numbers (this 30 days against the 30 before, the running median, the top 5, what changed per series), pure and tested. The page (`vGrowth` in `app.js`) and the MCP tool `growth` both call `growth()`, so there is one source for the math.
- `src/station/`: the page. `app.js` (views, pop-ups, events), `backend.js` (its connection to the server), `tip.js` (hover cards), `styles.css`. `app.js` is long: search it for the function you need rather than reading it whole.
- `scripts/demo.mjs`: sample data for the local database only (`npm run demo`, `npm run demo -- --clear`). Its ids all carry `demo`.
- `docs/`: the screenshots the README shows.
- `migrations/0001_station.sql`: the database tables. Records live in `station_docs` (any collection name, no new table needed).

## Commands

- `npm run preview`: build and start the local copy at http://localhost:8787/station (no login locally).
- `npm run demo`: fill the LOCAL database with a made-up creator (24 videos on 2 or 3 apps each, 3 series, 11 cards), then `npm run preview`. `npm run demo -- --clear` takes it out and brings the owner's own series list back. It refuses `--remote`.
- `npm test` and `npm run typecheck`: run both after changing anything in `src/server`.
- `npm run deploy`: tests, build, deploy. Only when the owner asks.
- `npm run db:migrate:remote`: apply the tables to the live database (setup, or after adding a migration).

## Where numbers come from

Every hour at :02 the Worker pulls each app that is connected through its API, then reads the Google Sheet if `SHEET_ID` is set (`wrangler.jsonc` vars). Both write the same table (`station_social`), so the page does not care which was used. A typed number on a post (the `poststats` collection, from the page or the MCP tool `update_post`) wins over a pulled or Sheet number.

## Series

Series are the owner's own names for the kinds of video they post. The list is one record, `config/series`, and is empty on a new Station; rules in `src/server/series.ts` (pure, tested). A post's series is the key on its `poststats` record, picked from the tag icon after its hook on Posts or with the MCP tool `update_post`; nothing sets it automatically. The owner edits the list with the Edit series button on Posts, or Claude does with `set_series`. The kit has no songs or song parts.

## The CMS board

The CMS tab is a kanban board after the class's Notion template: stages in columns (Hook/Ideas, Greenlit Concepts, Scripts Written, Pre-Production, Production, Editing, Complete, Posted) and one card per video idea. Records: `cards/<id>` and `config/board` (title, emoji, stages; none saved means the template). Everything on the tab can be changed through MCP: `get_board`, `get_card`, `add_card`, `update_card` (also moves a card), `delete_card`, `set_board`. On the page a card opens as a sheet, each field saves when it is left, and cards drag between columns on a computer (on a phone, change the card's Status).

A card's `post` is the post it became, as `<tt|ig|yt>:<post id>` (one copy; the others are found by pairing). Empty means not linked yet: when the page reads `/api/station/docs` or an MCP board tool runs, every Posted card with no post gets the post whose caption, read hook or typed hook holds the card's hook (`linkCards` in `station.ts`, `matchCardPosts` in `board.ts`) and keeps it. `none` means no post, picked by hand, and is never linked automatically. The card sheet's Linked post picker sets it, and `update_card` takes `post`. On Posts a linked video shows a card mark after its hook (`cardMark`, `cardPop`); `list_posts` and `get_post` return each post's `card` (id, title, hook, script).

## The page

Tabs in order: Posts, CMS, Growth (keys 1 to 3; Posts opens first; all three on a phone).

- **Posts** starts with the Start here strip (Plan, Post, Learn, each a button to its tab), closed with its x and brought back by How it works in the top bar (`startHTML`, `UI.start`). It shows Skip rate, Shares and Views by default; More numbers shows the rest (`UI.pCols`, `setCols`, the `.plist.few` rules in `styles.css`).
- **Growth** (`vGrowth`): four tiles (posts made, median views, median skip rate where lower is better, median shares per 100 views, each against the 30 days before and blank when a side has none), one chart of every video's views with a running median of 7 (plain SVG), the top 5 of the last 30 days by views or shares (`UI.gTop`) with each one's card script, and What changed per series (only series with 3 videos on both sides). A video counts once across its apps; YouTube's skip rate is left out. Under 3 videos it says what to do instead. The MCP tool `growth` returns the same.
- Every toggle is remembered in `UI_KEYS`.

## The public demo

https://station4u-demo.seraphkumar-site.workers.dev, the kit's owner's demo with sample data: its own Worker and database (`wrangler.demo.jsonc`, not in git), `DEMO=1` (no login, no pulls or app connections, a note at the top of the page; the MCP server stays shut without secrets). Reset its data with `node scripts/demo.mjs --demo-site`; deploy it with `npx vite build && npx wrangler deploy -c wrangler.demo.jsonc`. A student's own Station never sets `DEMO`.
