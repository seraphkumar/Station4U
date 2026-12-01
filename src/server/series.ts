// Series: the owner's own names for the kinds of video they post ("Day in the
// life", "Tutorials"). Pure rules shared by the page (app.js) and the MCP
// tools (mcp.ts), tested in series.test.ts.
//
// The list lives in one record, `config/series` ({ list: [...] }); a new
// Station has none. A post's series is typed on the post (the `series` field
// of its `poststats` record holds the key) from the Posts tab or with the MCP
// tool update_post; nothing sets it automatically.

// The same palette names as the board's stages (board.ts COLORS; series.test.ts checks they match).
// Kept here too so this file imports nothing and runs as it is under `npm test`.
export const COLORS = ['gray', 'green', 'brown', 'orange', 'yellow', 'blue', 'purple', 'pink', 'red', 'teal'] as const;

export type Series = { key: string; name: string; emoji: string; color: string };
export const SERIES_LIMITS = { name: 30, emoji: 16, count: 12 };

const line = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 30);

// The list as stored, made safe to draw.
export function seriesOf(rec: unknown): Series[] {
  const list = (rec && typeof rec === 'object' ? (rec as Record<string, unknown>).list : null) ?? [];
  const out: Series[] = [], seen = new Set<string>();
  for (const raw of Array.isArray(list) ? list : []) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = line(o.name, SERIES_LIMITS.name), key = slug(String(o.key ?? '')) || slug(name);
    if (!name || !key || seen.has(key) || out.length >= SERIES_LIMITS.count) continue;
    seen.add(key);
    out.push({ key, name, emoji: line(o.emoji, SERIES_LIMITS.emoji), color: (COLORS as readonly string[]).includes(String(o.color)) ? String(o.color) : 'gray' });
  }
  return out;
}

// A series' key from its key or its name, any case; '' when the list has no such series.
export function seriesKeyOf(list: Series[], value: unknown): string {
  const v = String(value ?? '').trim().toLowerCase();
  if (!v) return '';
  return (list.find((s) => s.key === v) ?? list.find((s) => s.name.toLowerCase() === v))?.key ?? '';
}

// A new whole list, checked. A series keeps its posts by keeping its key (send the key
// back, or the same name); a name with no key gets a new one. An empty list is allowed.
export function seriesIn(now: Series[], list: unknown): { list: Series[] } | { error: string } {
  if (!Array.isArray(list)) return { error: 'series must be a list (it may be empty).' };
  if (list.length > SERIES_LIMITS.count) return { error: `At most ${SERIES_LIMITS.count} series.` };
  const out: Series[] = [], seen = new Set<string>(), names = new Set<string>();
  for (const raw of list) {
    const o = (typeof raw === 'string' ? { name: raw } : raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const was = now.find((s) => s.key === slug(String(o.key ?? ''))) ?? now.find((s) => s.name.toLowerCase() === line(o.name, SERIES_LIMITS.name).toLowerCase());
    const name = line(o.name, SERIES_LIMITS.name) || was?.name || '';
    if (!name) return { error: 'Every series needs a name.' };
    if (names.has(name.toLowerCase())) return { error: `Two series are named "${name}".` };
    names.add(name.toLowerCase());
    let key = was?.key ?? (slug(String(o.key ?? '')) || slug(name) || 'series');
    if (seen.has(key)) { if (was) return { error: `The series "${name}" is listed twice.` }; let i = 2; while (seen.has(`${key}-${i}`)) i++; key = `${key}-${i}`; }
    seen.add(key);
    const color = o.color === undefined ? was?.color ?? 'gray' : String(o.color);
    if (!(COLORS as readonly string[]).includes(color)) return { error: `"${color}" is not a color. Use one of: ${COLORS.join(', ')}.` };
    out.push({ key, name, emoji: o.emoji === undefined ? was?.emoji ?? '' : line(o.emoji, SERIES_LIMITS.emoji), color });
  }
  return { list: out };
}
