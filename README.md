# Station4U

**Plan a video, post it, and see what it did, in one private place.**

**Try the live demo:** https://station4u-demo.seraphkumar-site.workers.dev (made-up numbers, no login, works on your phone too).

**Read the manual:** [Station4U Manual (PDF)](docs/Station4U-Manual.pdf), a 10-page guide to every tab.

Station4U is a dashboard for people who post short videos. It keeps your TikToks, Instagram Reels and YouTube Shorts in one list, links each post back to the hook and script you planned it from, and shows you what grew over the last month.

![The Posts tab: every video in one list, with its skip rate, shares and views on each app](docs/posts.png)

## Who it is for

Students and small creators who post the same short videos on more than one app and want to learn what works, without paying for a tool or handing their accounts to one.

Use it at three moments:

- **When you plan a video.** Write the hook and the script on a card.
- **Right after you post.** Check the first numbers, on your computer or your phone.
- **Once a week.** Open Growth and see what grew and which scripts worked.

## How it works: Plan, Post, Learn

1. **Plan** on the CMS tab. Each video idea is a card. Move it through the stages, from Hook/Ideas to Posted, and write its hook, script and caption on it.
2. **Post** it on your apps as usual. Every hour the Station pulls the numbers. When a card is in Posted, the Station finds the post that carries the card's hook and links the two. You can also pick the post by hand on the card.
3. **Learn** on the Growth tab. It compares the last 30 days with the 30 before, shows every post on a chart, lists your top 5 with the script each one came from, and says which series went up or down.

![A card on the CMS board, linked to its post, with the post's numbers](docs/card.png)

![The Growth tab: this month against last month, and every post on a chart](docs/growth.png)

![The top 5 posts of the month, each with the script it came from](docs/growth-top.png)

Claude can do all of it for you. It reads and writes the Station through a connector: it can plan cards, fill in scripts, read your numbers and sum up the month.

## Try it in 5 minutes

You can try the whole thing on your computer with made-up numbers first. You need [Node.js](https://nodejs.org) (a recent version, 22 or newer) and the code.

Get the code:

```sh
git clone https://github.com/seraphkumar/Station4U.git
```

Go into the folder and install what it needs:

```sh
cd Station4U
npm install
```

Fill the local database with sample posts and cards:

```sh
npm run demo
```

Start the Station on your computer:

```sh
npm run preview
```

Then open http://localhost:8787/station in your browser.

The sample is a made-up student who posts study tips, campus life and dorm cooking: 24 videos over two months, each on two or three apps, and 11 cards. Things to try:

- On **Posts**, press the small card icon after a hook. It shows the card that video was made from. Press **Open card**.
- On the card, look at **Linked post**: the post's views, skip rate, shares and likes. Pick another post from the list, reload the page, and it stays.
- Open **Growth** (or press 3). Study hacks took off this month; dorm cooking slipped.

Everything the demo writes stays on your computer. To take it out again:

```sh
npm run demo -- --clear
```

## Set it up for real

You do not need to know how to code. You need a computer, a free Cloudflare account (Claude helps you make one) and [Claude Code](https://claude.com/claude-code).

1. On this page press **Use this template**, then **Create a new repository**. That makes your own copy.
2. Get your copy onto your computer and open the folder in Claude Code.
3. Say:

> Set up my Station. Follow SETUP.md.

Claude walks you through it one step at a time. It takes about 20 minutes with a Google Sheet. At the end your Station lives at your own address, behind your own password.

### Two ways to get your numbers in

| | Google Sheet | Developer apps |
| --- | --- | --- |
| What you need | A Google Sheet you keep up to date | Approval for a developer app from TikTok, Meta or Google |
| How numbers arrive | You (or your Claude) type them into the Sheet; the Station reads it every hour | The Station pulls them itself every hour |
| Good for | Starting today, or when an app turns you down | Hands-off numbers once you are approved |

You can mix them: for example YouTube through its API and TikTok and Instagram through the Sheet. An app connected through its API ignores its rows in the Sheet.

## Use it with Claude

Once the connector is on (SETUP.md, step 7), you can ask Claude things like:

- "Add a card for a hook about studying in the library at night."
- "Write a 30 second script for the card about dorm ramen."
- "Move the finals week card to Posted."
- "Which scripts did best this month?"
- "How did my skip rate change since last month?"
- "Which post is the finals week card linked to, and how did it do?"

Claude says plainly when a number is missing, and treats a few posts as a hint, not proof.

## On your phone

The Station works in your phone's browser, at the same address. Add it to your Home Screen and it opens like an app:

- **iPhone (Safari):** open your Station, press **Share**, then **Add to Home Screen**.
- **Android (Chrome):** open your Station, press the **menu** (three dots), then **Add to Home screen**.

On the phone you can check your numbers right after posting, move a card to its next stage, and read Growth.

<p>
  <img src="docs/phone-posts.png" alt="Posts on a phone, with the Start here steps" width="300">
  <img src="docs/phone-growth.png" alt="Growth on a phone" width="300">
</p>

## FAQ

**Is it free?**
Yes. It runs on a free Cloudflare account. The Google Sheet is free too.

**Who sees my data?**
Only you. It lives in your own Cloudflare account, behind your own password. Nothing goes to whoever made this kit.

**Do I need to code?**
No. Claude does the setup with you, one step at a time, and can change the Station later if you ask.

**Does it post for me?**
No. You post on your apps as usual. The Station reads the numbers afterwards.

**Will it tell me why a video did well?**
It shows what went up and down, and which scripts were behind your best posts. It never claims one thing caused another: a few posts are a hint, not proof.

## What is in here

- `SETUP.md`: the setup guide Claude follows.
- `CLAUDE.md`: what Claude needs to know to work on the code later.
- `sheet-template.csv`: the columns for the Google Sheet.
- `scripts/demo.mjs`: the sample data (`npm run demo`).
- `docs/`: the pictures on this page and the manual (`Station4U-Manual.pdf`).
- `src/station/`: the page. `src/server/`: the server (login, pulls, the Sheet reader, the Claude connector, the Growth numbers).

## Privacy

Your Station is yours alone: your Cloudflare account, your database, your password. Nothing is sent to whoever made this kit. With the Google Sheet option, the Sheet has to be readable by anyone who has its link, so keep only post numbers in it.
