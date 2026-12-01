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
- `src/server/board.ts`: the CMS board's rules (stages, card fields, what a field may hold), pure and tested, shared by the page and the MCP tools. A new card field goes here first (`Card`, `cardOf`, `cardIn`), then in `CARD_FIELDS` in `mcp.ts` and in `kbOpen` and `kbSaveForm` in `app.js`.
- `src/station/`: the page. `app.js` (views, pop-ups, events), `backend.js` (its connection to the server), `tip.js` (hover cards), `styles.css`. `app.js` is long: search it for the function you need rather than reading it whole.
- `migrations/0001_station.sql`: the database tables. Records live in `station_docs` (any collection name, no new table needed).

## Commands

- `npm run preview`: build and start the local copy at http://localhost:8787/station (no login locally).
- `npm test` and `npm run typecheck`: run both after changing anything in `src/server`.
- `npm run deploy`: tests, build, deploy. Only when the owner asks.
- `npm run db:migrate:remote`: apply the tables to the live database (setup, or after adding a migration).

## Where numbers come from

Every hour at :02 the Worker pulls each app that is connected through its API, then reads the Google Sheet if `SHEET_ID` is set (`wrangler.jsonc` vars). Both write the same table (`station_social`), so the page does not care which was used. A typed number on a post (the `poststats` collection, from the page or the MCP tool `update_post`) wins over a pulled or Sheet number.

## Series

Series are the owner's own names for the kinds of video they post. The list is one record, `config/series`, and is empty on a new Station; rules in `src/server/series.ts` (pure, tested). A post's series is the key on its `poststats` record, picked from the tag icon after its hook on Posts or with the MCP tool `update_post`; nothing sets it automatically. The owner edits the list with the Edit series button on Posts, or Claude does with `set_series`. The kit has no songs or song parts.

## The CMS board

The CMS tab is a kanban board after the class's Notion template: stages in columns (Hook/Ideas, Greenlit Concepts, Scripts Written, Pre-Production, Production, Editing, Complete, Posted) and one card per video idea. Records: `cards/<id>` and `config/board` (title, emoji, stages; none saved means the template). Everything on the tab can be changed through MCP: `get_board`, `get_card`, `add_card`, `update_card` (also moves a card), `delete_card`, `set_board`. On the page a card opens as a sheet, each field saves when it is left, and cards drag between columns on a computer (on a phone, change the card's Status).
