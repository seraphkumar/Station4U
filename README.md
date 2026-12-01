# Station4U

A private dashboard for your short videos. It shows every TikTok, Instagram Reel and YouTube Short you post in one list, one row per video across the three apps, with the numbers that matter: views, skip rate, still watching at 0:05, average watched, shares, likes and comments. A second tab (CMS) is a planning board: one card per video idea, moved through stages from Hook/Ideas to Posted, each card holding its hook, script, caption and notes.

It runs on a free Cloudflare account at your own address, behind your own password, and works on your phone. Claude can read it and write to it through its built-in connector: it can add ideas to your board, write scripts into cards, move them along and change the board itself.

## Two ways to get your numbers in

| | Google Sheet | Developer apps |
| --- | --- | --- |
| What you need | A Google Sheet you keep up to date | Approval for a developer app from TikTok, Meta or Google |
| How numbers arrive | You (or your Claude) type them into the Sheet; the Station reads it every hour | The Station pulls them itself every hour |
| Good for | Starting today, or when an app turns you down | Hands-off numbers once you are approved |

You can mix them: for example YouTube through its API and TikTok and Instagram through the Sheet. An app connected through its API ignores its rows in the Sheet.

## Set it up

You do not need to know how to code. You need a computer, a free Cloudflare account (Claude helps you make one) and Claude Code.

1. Get your own copy: on this repo's GitHub page press **Use this template** (or Code, Download ZIP), then open the folder in Claude Code.
2. Say:

> Set up my Station. Follow SETUP.md.

Claude walks you through it one step at a time. It takes about 20 minutes with a Google Sheet.

## What is in here

- `SETUP.md`: the setup guide Claude follows.
- `CLAUDE.md`: what Claude needs to know to work on the code later.
- `sheet-template.csv`: the columns for the Google Sheet.
- `src/station/`: the page. `src/server/`: the server (login, pulls, the Sheet reader, the Claude connector).

## Privacy

Your Station is yours alone: your Cloudflare account, your database, your password. Nothing is sent to whoever made this kit. With the Google Sheet option, the Sheet has to be readable by anyone who has its link, so keep only post numbers in it.
