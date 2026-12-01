// Reads each post's hook (the text on screen) off its cover with Workers AI. Runs in the pull right after
// the covers are saved (social.ts pullProvider), on the full-size cover link the app just handed over: the
// saved copy is 160px wide, too small to read reliably. It answers NONE when the text runs off the edge of
// the picture instead of guessing (Llama 4 Scout guessed half words), so a cut-off hook stays for typing.
// - Saved as a `hookreads` record keyed <plat>:<post id> ({ text, at, model }), text '' when there was
// nothing to read. One try per post; delete the record to read it again. A hook typed on the post
// (poststats `hook`) always wins, and a post that already has one is never sent. - At most READS_PER_RUN
// (15) covers per platform per pull, so a backfill spreads over a few hours and never slows the pull down.
// Best effort: any failure is skipped and tried on the next pull. - Cost: a few posts a day sits well
// inside the Workers AI free daily allowance.
import type { SocialPost } from './social-parse';
import { coverHookText } from './post-meta';

export const HOOK_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
const READS_PER_RUN = 15;
const MAX_IMAGE = 4_000_000;
const PROMPT =
  'This is the cover of a short vertical music video. Copy the caption text that is overlaid on the picture, exactly as written, as one line. ' +
  'If no overlaid text is visible, or the text is cut off at the edge of the picture so a word is incomplete, answer exactly NONE. Answer with the text only.';
const PLAT: Record<string, string> = { tiktok: 'tt', instagram: 'ig', youtube: 'yt' };

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function fetchImage(src: string): Promise<{ mime: string; buf: ArrayBuffer } | null> {
  try {
    const res = await fetch(src);
    const mime = (res.headers.get('Content-Type') || '').split(';')[0].trim();
    if (!res.ok || !mime.startsWith('image/')) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength && buf.byteLength <= MAX_IMAGE ? { mime, buf } : null;
  } catch {
    return null;
  }
}

/** The text on one cover, '' when there is none or it can't be read whole. Throws when the AI call fails. */
export async function readCoverText(ai: Ai, img: { mime: string; buf: ArrayBuffer }): Promise<string> {
  const url = `data:${img.mime};base64,${base64(img.buf)}`;
  const out = (await ai.run(HOOK_MODEL as Parameters<Ai['run']>[0], {
    messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url } }] }],
    max_tokens: 80,
    temperature: 0,
  } as never)) as { response?: unknown };
  return coverHookText(out?.response);
}

/** Read the hook of every post in this pull that has neither a typed hook nor a read one yet. */
export async function readHooks(env: Env, provider: string, posts: SocialPost[]): Promise<void> {
  if (!env.AI) return;
  const plat = PLAT[provider];
  if (!plat) return;
  try {
    const ids = posts.filter((p) => p.cover || p.coverAlt).map((p) => `${plat}:${p.id}`);
    if (!ids.length) return;
    const q = ids.map(() => '?').join(',');
    const { results } = await env.DB.prepare(
      `SELECT collection, id, data FROM station_docs WHERE collection IN ('hookreads', 'poststats') AND id IN (${q})`,
    ).bind(...ids).all<{ collection: string; id: string; data: string }>();
    const done = new Set<string>();
    for (const r of results) {
      if (r.collection === 'hookreads') done.add(r.id);
      else {
        try { if (String((JSON.parse(r.data) as { hook?: unknown }).hook ?? '').trim()) done.add(r.id); } catch {}
      }
    }
    const save = env.DB.prepare(
      `INSERT INTO station_docs (collection, id, data, updated_at) VALUES ('hookreads', ?, ?, ?)
       ON CONFLICT (collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    );
    let n = 0;
    for (const p of posts) {
      const id = `${plat}:${p.id}`;
      if (done.has(id) || n >= READS_PER_RUN) continue;
      let img: { mime: string; buf: ArrayBuffer } | null = null;
      for (const src of [p.cover, p.coverAlt]) if (src && !img) img = await fetchImage(src);
      if (!img) continue;
      n++;
      try {
        const text = await readCoverText(env.AI, img);
        const at = new Date().toISOString();
        await save.bind(id, JSON.stringify({ id, plat, postId: p.id, text, at, model: HOOK_MODEL }), at).run();
      } catch {}
    }
  } catch {}
}
