// A post's hook when nothing was typed on it. Pure, shared by the page (app.js), the export
// and the MCP server (station.ts flatPosts), tested in post-meta.test.ts.
//
// The hook is the text on screen in the first second. The pull reads it off each new post's
// cover with Workers AI (hook-read.ts, `hookreads` records); typed on the page or with the MCP
// tool update_post, it wins over the read one. Until either exists, the caption's first line
// without its hashtags stands in.

const TAG = /#([\p{L}\p{N}_]+)/gu;

/** The caption's first line with its hashtags taken out, at most 120 characters. */
export function captionHook(caption: unknown): string {
  for (const line of String(caption ?? '').split('\n')) {
    const t = line.replace(TAG, '').replace(/\s+/g, ' ').trim();
    if (t) return t.slice(0, 120);
  }
  return '';
}

/** The model's answer about a cover, as a hook: one line, no quotes, '' for NONE or nothing. */
export function coverHookText(answer: unknown): string {
  let t = String(answer ?? '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(text|caption|hook)\s*:\s*/i, '').replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').trim();
  if (!t || /^none\.?$/i.test(t) || t.length > 200) return '';
  return t;
}
