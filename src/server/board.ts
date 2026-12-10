// The CMS board: stages (columns) and cards. Pure rules shared by the page
// (src/station/app.js) and the MCP tools (mcp.ts), tested in board.test.ts.
//
// Records: one `cards/<id>` per card, and `config/board` for the board itself
// (its title, emoji and stages). With no `config/board` the board is the
// template below. Everything on the tab can be changed through MCP: get_board,
// get_card, add_card, update_card, delete_card, set_board.

export type Stage = { key: string; name: string; color: string };
export type Board = { title: string; emoji: string; stages: Stage[] };
export type Card = {
  id?: string;
  title: string;
  emoji: string;
  status: string; // a stage key
  priority: '' | 'high' | 'medium' | 'low';
  posting: string; // YYYY-MM-DD, the day it is meant to go up, or ''
  notes: string;
  assets: string; // a link to the folder holding the footage, or ''
  example: string; // a link to a video to model it on, or ''
  hook: string; // the words on screen in the first second
  script: string;
  preprod: string; // pre-production notes and needs
  caption: string;
  comments: string[]; // the first two comments to post under it
  // The post this card became, as `<tt|ig|yt>:<post id>` (one copy is enough; its other copies are
  // found by pairing). '' is not linked yet (a Posted card links itself when a post carries its hook,
  // matchCardPosts), 'none' is no post, picked by hand, so it is never linked by itself.
  post: string;
  order: number; // place in its column, low first
  createdAt?: string;
  updatedAt?: string;
};

// Stage colors are names from the page's palette (styles.css), never raw colors.
export const COLORS = ['gray', 'green', 'brown', 'orange', 'yellow', 'blue', 'purple', 'pink', 'red', 'teal'] as const;
export const PRIORITIES = ['high', 'medium', 'low'] as const;

export const DEFAULT_BOARD: Board = {
  title: 'Content Management System',
  emoji: '🚀',
  stages: [
    { key: 'ideas', name: 'Hook/Ideas', color: 'gray' },
    { key: 'greenlit', name: 'Greenlit Concepts', color: 'green' },
    { key: 'scripted', name: 'Scripts Written', color: 'brown' },
    { key: 'preprod', name: 'Pre-Production', color: 'orange' },
    { key: 'production', name: 'Production', color: 'yellow' },
    { key: 'editing', name: 'Editing', color: 'blue' },
    { key: 'complete', name: 'Complete', color: 'purple' },
    { key: 'posted', name: 'Posted', color: 'pink' },
  ],
};

export const LIMITS = { title: 200, emoji: 16, notes: 4000, link: 1000, hook: 500, script: 20000, preprod: 10000, caption: 2200, comment: 500, stageName: 40, boardTitle: 80, stages: 12 };

const text = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').slice(0, max);
const line = (v: unknown, max: number) => text(v, max).replace(/\s+/g, ' ').trim();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
// A post's key, as the Posts tab and `poststats` ids write it: tt, ig or yt, a colon, the app's post id.
export const POST_KEY = /^(tt|ig|yt):[A-Za-z0-9_\-.~:@+]{1,180}$/;
const postOf = (v: unknown) => { const s = String(v ?? '').trim(); return s === 'none' || POST_KEY.test(s) ? s : ''; };
// Only web links are kept: anything else (javascript:, a bare word) is refused.
export const link = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`); return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.toString().slice(0, LIMITS.link) : null; } catch { return null; }
};

// The board as stored, made safe to draw: a bad or missing record is the template.
export function boardOf(rec: unknown): Board {
  const r = (rec && typeof rec === 'object' ? rec : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const stages: Stage[] = [];
  for (const s of Array.isArray(r.stages) ? r.stages : []) {
    const o = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
    const name = line(o.name, LIMITS.stageName), key = slug(String(o.key ?? '')) || slug(name);
    if (!name || !key || seen.has(key) || stages.length >= LIMITS.stages) continue;
    seen.add(key);
    stages.push({ key, name, color: (COLORS as readonly string[]).includes(String(o.color)) ? String(o.color) : 'gray' });
  }
  return {
    title: line(r.title, LIMITS.boardTitle) || DEFAULT_BOARD.title,
    emoji: line(r.emoji, LIMITS.emoji) || (r.emoji === '' ? '' : DEFAULT_BOARD.emoji),
    stages: stages.length ? stages : DEFAULT_BOARD.stages,
  };
}

// A change to the board, checked. `stages` is the whole list in order: a stage keeps its
// cards by keeping its key (send the key back, or the same name), and a name with no key
// gets a new one. Returns the board to save, or the reason it was refused.
export function boardIn(now: Board, patch: Record<string, unknown>): { board: Board } | { error: string } {
  const next: Board = { ...now };
  if (patch.title !== undefined) {
    const t = line(patch.title, LIMITS.boardTitle);
    if (!t) return { error: 'The board title cannot be empty.' };
    next.title = t;
  }
  if (patch.emoji !== undefined) next.emoji = line(patch.emoji, LIMITS.emoji);
  if (patch.stages !== undefined) {
    if (!Array.isArray(patch.stages) || !patch.stages.length) return { error: 'stages must be a list with at least one stage.' };
    if (patch.stages.length > LIMITS.stages) return { error: `A board holds at most ${LIMITS.stages} stages.` };
    const byName = new Map(now.stages.map((s) => [s.name.toLowerCase(), s]));
    const seen = new Set<string>();
    const stages: Stage[] = [];
    for (const raw of patch.stages) {
      const o = (typeof raw === 'string' ? { name: raw } : raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const was = now.stages.find((s) => s.key === slug(String(o.key ?? ''))) ?? byName.get(line(o.name, LIMITS.stageName).toLowerCase());
      const name = line(o.name, LIMITS.stageName) || was?.name || '';
      if (!name) return { error: 'Every stage needs a name.' };
      let key = was?.key ?? (slug(String(o.key ?? '')) || slug(name) || 'stage');
      if (seen.has(key)) { if (was) return { error: `The stage "${name}" is listed twice.` }; let i = 2; while (seen.has(`${key}-${i}`)) i++; key = `${key}-${i}`; }
      seen.add(key);
      const color = o.color === undefined ? was?.color ?? 'gray' : String(o.color);
      if (!(COLORS as readonly string[]).includes(color)) return { error: `"${color}" is not a stage color. Use one of: ${COLORS.join(', ')}.` };
      stages.push({ key, name, color });
    }
    next.stages = stages;
  }
  return { board: next };
}

// A card as stored, made safe to draw. A status the board no longer has lands in the first stage.
export function cardOf(rec: unknown, board: Board): Card {
  const r = (rec && typeof rec === 'object' ? rec : {}) as Record<string, unknown>;
  const status = board.stages.some((s) => s.key === r.status) ? String(r.status) : board.stages[0].key;
  const comments = (Array.isArray(r.comments) ? r.comments : []).slice(0, 2).map((c) => text(c, LIMITS.comment));
  while (comments.length < 2) comments.push('');
  return {
    ...(r.id != null ? { id: String(r.id) } : {}),
    title: line(r.title, LIMITS.title),
    emoji: line(r.emoji, LIMITS.emoji),
    status,
    priority: (PRIORITIES as readonly string[]).includes(String(r.priority)) ? (r.priority as Card['priority']) : '',
    posting: /^\d{4}-\d{2}-\d{2}$/.test(String(r.posting ?? '')) ? String(r.posting) : '',
    notes: text(r.notes, LIMITS.notes),
    assets: link(r.assets) ?? '',
    example: link(r.example) ?? '',
    hook: text(r.hook, LIMITS.hook),
    script: text(r.script, LIMITS.script),
    preprod: text(r.preprod, LIMITS.preprod),
    caption: text(r.caption, LIMITS.caption),
    comments,
    post: postOf(r.post),
    order: typeof r.order === 'number' && Number.isFinite(r.order) ? r.order : 0,
    ...(typeof r.createdAt === 'string' ? { createdAt: r.createdAt } : {}),
    ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
  };
}

// The fields of a change to a card, checked: only the ones named come back. A status takes a
// stage's key or its name. Returns the fields to save, or the reason the change was refused.
export function cardIn(patch: Record<string, unknown>, board: Board): { fields: Partial<Card> } | { error: string } {
  const f: Partial<Card> = {};
  const has = (k: string) => patch[k] !== undefined;
  if (has('title')) {
    const t = line(patch.title, LIMITS.title);
    if (!t) return { error: 'A card needs a title.' };
    f.title = t;
  }
  if (has('emoji')) f.emoji = line(patch.emoji, LIMITS.emoji);
  if (has('status')) {
    const want = String(patch.status ?? '').trim().toLowerCase();
    const st = board.stages.find((s) => s.key === want || s.name.toLowerCase() === want);
    if (!st) return { error: `"${String(patch.status)}" is not a stage on this board. Stages: ${board.stages.map((s) => `${s.key} (${s.name})`).join(', ')}.` };
    f.status = st.key;
  }
  if (has('priority')) {
    const p = String(patch.priority ?? '').trim().toLowerCase();
    if (p && !(PRIORITIES as readonly string[]).includes(p)) return { error: 'priority is high, medium, low, or empty for none.' };
    f.priority = p as Card['priority'];
  }
  if (has('posting')) {
    const d = String(patch.posting ?? '').trim();
    if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T12:00:00Z`)))) return { error: 'posting is a date like 2026-11-21, or empty for none.' };
    f.posting = d;
  }
  for (const k of ['assets', 'example'] as const) {
    if (!has(k)) continue;
    const u = link(patch[k]);
    if (u == null) return { error: `${k} must be a web link (https://...), or empty for none.` };
    f[k] = u;
  }
  if (has('notes')) f.notes = text(patch.notes, LIMITS.notes);
  if (has('hook')) f.hook = text(patch.hook, LIMITS.hook);
  if (has('script')) f.script = text(patch.script, LIMITS.script);
  if (has('preprod')) f.preprod = text(patch.preprod, LIMITS.preprod);
  if (has('caption')) f.caption = text(patch.caption, LIMITS.caption);
  if (has('comments')) {
    if (!Array.isArray(patch.comments) || patch.comments.length > 2) return { error: 'comments is a list of up to two lines.' };
    const c = patch.comments.map((x) => text(x, LIMITS.comment));
    while (c.length < 2) c.push('');
    f.comments = c;
  }
  if (has('post')) {
    const v = String(patch.post ?? '').trim();
    if (v && v !== 'none' && !POST_KEY.test(v)) return { error: 'post is a post key like tt:7301234567890 (tt, ig or yt, a colon, the post id), "none" for no post, or empty to let it link itself by its hook.' };
    f.post = v;
  }
  if (has('order')) {
    if (typeof patch.order !== 'number' || !Number.isFinite(patch.order)) return { error: 'order is a number.' };
    f.order = patch.order;
  }
  return { fields: f };
}

// The cards of one stage, top first.
export const inStage = (cards: Card[], key: string) =>
  cards.filter((c) => c.status === key).sort((a, b) => a.order - b.order || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));

// The order number that puts a card at `index` among `siblings` (the stage's other cards,
// already sorted): halfway between its neighbors, so no other card needs rewriting.
export function orderAt(siblings: Card[], index: number): number {
  const i = Math.max(0, Math.min(index, siblings.length));
  const before = siblings[i - 1]?.order, after = siblings[i]?.order;
  if (before == null && after == null) return 0;
  if (before == null) return after! - 1;
  if (after == null) return before + 1;
  return (before + after) / 2;
}

// Words to compare, the same whatever the case, punctuation or emojis: "Wait, WHAT?! 😳" is "wait what".
export const plainWords = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A post as matchCardPosts sees it: its key, its date (YYYY-MM-DD), and its words (caption, the hook read
// off its cover, a typed hook).
export type PostText = { key: string; date: string; text: string[] };
const PLAT_ORDER = ['tt', 'ig', 'yt'];

// Posted cards with no post yet, each matched to a post whose words hold the card's hook (or its title
// when it has no hook), at least two words of it. A card planned for a day takes the post closest to that
// day, else the newest; a post already linked to a card is left alone, and of one video's copies the
// TikTok one is named first (the rest are found by pairing). Returns card id to post key, only for the
// cards it found a post for. Pure: the caller saves the result, so a link never flips by itself.
export function matchCardPosts(cards: Card[], posts: PostText[], postedStage = 'posted'): Record<string, string> {
  const out: Record<string, string> = {};
  const taken = new Set(cards.map((c) => c.post).filter((k) => k && k !== 'none'));
  const said = posts.map((p) => ({ ...p, words: ` ${p.text.map(plainWords).join('  ')} ` }));
  const dayMs = (d: string) => Date.parse(`${d}T12:00:00Z`);
  for (const c of cards) {
    if (!c.id || c.post || c.status !== postedStage) continue;
    const want = plainWords(c.hook) || plainWords(c.title);
    if (want.split(' ').length < 2) continue;
    const hits = said.filter((p) => !taken.has(p.key) && p.words.includes(` ${want} `));
    if (!hits.length) continue;
    const aim = c.posting ? dayMs(c.posting) : null;
    hits.sort((a, b) => (aim != null ? Math.abs(dayMs(a.date) - aim) - Math.abs(dayMs(b.date) - aim) : 0) || b.date.localeCompare(a.date) || PLAT_ORDER.indexOf(a.key.slice(0, 2)) - PLAT_ORDER.indexOf(b.key.slice(0, 2)));
    out[c.id] = hits[0].key;
    taken.add(hits[0].key);
  }
  return out;
}
