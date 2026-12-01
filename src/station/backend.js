// db: saved records (D1 on the server). doc("cms/abc").set / update / delete / onSnapshot, and
// collection("cms").onSnapshot. live: tables the server builds fresh: the site's stats ("Website") and the
// posts pulled from TikTok and Instagram ("Social Live"). status: whether the last check reached the
// server, for the page's footer.

const API = "/api/station";
const POLL_MS = 60_000; // pick up changes made on another device
const LIVE_POLL_MS = 5 * 60_000;

class ApiError extends Error {
  constructor(code, status){ super(code); this.code = code; this.status = status; }
}

// The server tags each reply (ETag). Sending the tag back gets a 304 with no
// body when nothing changed, which is most checks: the page asks every minute.
const etags = new Map();

async function call(method, path, body){
  let res;
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (method === "GET" && etags.has(path)) headers["If-None-Match"] = etags.get(path);
  try {
    res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: "same-origin" });
  } catch(e){ throw new ApiError("offline", 0); }
  // Cloudflare Access sends an expired login to its sign-in page.
  if (res.redirected || res.status === 401) throw new ApiError("signed_out", res.status);
  if (res.status === 304) return null; // unchanged since last time
  let data = null;
  try { data = await res.json(); } catch(e){}
  if (!res.ok){ const err = new ApiError((data && data.error) || "server_error", res.status); if (data && data.message) err.detail = String(data.message); throw err; }
  const tag = res.headers.get("ETag");
  if (method === "GET" && tag) etags.set(path, tag);
  return data;
}

/* ---------- connection status ---------- */

// ok: the last check reached the server. at: when it last did. error: the
// code of the last failure. busy: a refresh is running.
const status = { ok: true, at: 0, error: null, busy: 0 };
const statusSubs = new Set();
function setStatus(patch){
  Object.assign(status, patch);
  for (const fn of statusSubs) { try { fn({...status}); } catch(e){ console.error(e); } }
}
const noteOk = () => setStatus({ ok: true, at: Date.now(), error: null });
const noteFail = e => setStatus({ ok: false, error: (e && e.code) || "server_error" });

/* ---------- saved records ---------- */

const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
// Same rule as the server: an update changes only the fields it names, at any depth.
function merge(base, patch){
  const out = {...base};
  for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
  return out;
}

const store = new Map();          // collection -> Map(id -> data)
const docSubs = new Map();        // "coll/id" -> Set(fn)
const collSubs = new Map();       // coll -> Set({next, error})
let loaded = false;

const coll = name => { if (!store.has(name)) store.set(name, new Map()); return store.get(name); };
const split = path => { const i = path.indexOf("/"); return [path.slice(0, i), path.slice(i + 1)]; };

function emitColl(name){
  const m = coll(name);
  const snap = {docs: [...m.entries()].map(([id, d]) => ({id, data: () => ({...d})}))};
  for (const s of collSubs.get(name) || []) s.next(snap);
}
function emitDoc(path){
  const [c, id] = split(path);
  const d = coll(c).get(id);
  const snap = {exists: d !== undefined, data: () => (d ? {...d} : undefined)};
  for (const s of docSubs.get(path) || []) s.next(snap);
}
function emitAll(){
  for (const name of collSubs.keys()) emitColl(name);
  for (const path of docSubs.keys()) emitDoc(path);
}
function emitError(err){
  for (const set of [...collSubs.values(), ...docSubs.values()]) for (const s of set) if (s.error) s.error(err);
}

let loading = null;
let pending = 0;        // writes on their way to the server
let writes = 0;         // every write ever started, to spot one that came and went during a check
let loadAgain = false;  // a check was dropped while a write was out: run one more once it lands
async function load(){
  if (loading) return loading;
  loading = (async () => {
    try {
      const w0 = writes;
      const res = await call("GET", "/docs");
      // A write went out while this check was in flight, so the reply may be
      // older than what the page shows. Dropping it keeps the edit on screen;
      // a fresh check runs once the write has landed.
      // The same goes for a write that started and finished while the check was out.
      if (pending || writes !== w0){ etags.delete("/docs"); noteOk(); if (pending) loadAgain = true; else setTimeout(load, 0); return; }
      if (res){
        store.clear();
        for (const [name, docs] of Object.entries(res.collections)) {
          const m = coll(name);
          for (const {id, ...data} of docs) m.set(id, data);
        }
        loaded = true;
        emitAll();
      } else if (!loaded) {
        // A 304 before anything loaded can't happen (no tag yet), but be safe.
        loaded = true; emitAll();
      }
      noteOk();
    } catch(e){
      noteFail(e);
      if (!loaded) emitError(e);
    } finally { loading = null; }
  })();
  return loading;
}

function watch(map, key, sub){
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(sub);
  if (loaded) queueMicrotask(() => map === collSubs ? emitColl(key) : emitDoc(key));
  else load();
  return () => map.get(key).delete(sub);
}

// Writes show at once, then go to the server. If the server says no, the page
// goes back to what the server has.
async function write(path, method, data, apply){
  const [c, id] = split(path);
  const before = coll(c).get(id);
  apply(coll(c), id, before);
  emitColl(c); emitDoc(path);
  pending++; writes++;
  try {
    await call(method, "/docs/" + encodeURIComponent(c) + "/" + encodeURIComponent(id), data);
    etags.delete("/docs"); // the next check must fetch the server's copy
    noteOk();
  } catch(e){
    if (before === undefined) coll(c).delete(id); else coll(c).set(id, before);
    emitColl(c); emitDoc(path);
    noteFail(e);
    loadAgain = true;
    throw e;
  } finally {
    if (--pending === 0 && loadAgain){ loadAgain = false; load(); }
  }
}

export const db = {
  doc(path){
    return {
      set: data => write(path, "PUT", data, (m, id) => m.set(id, {...data})),
      update: data => {
        const [c, id] = split(path);
        if (!coll(c).has(id)) return Promise.reject(new ApiError("not_found", 404));
        return write(path, "PATCH", data, (m, id, before) => m.set(id, merge(before, data)));
      },
      delete: () => write(path, "DELETE", null, (m, id) => m.delete(id)),
      onSnapshot: (next, error) => watch(docSubs, path, {next, error}),
    };
  },
  collection(name){
    return { onSnapshot: (next, error) => watch(collSubs, name, {next, error}) };
  },
};

/* ---------- live tables ---------- */

const tabSubs = new Map(); // table name -> Set(fn)
const srcSubs = new Set(); // fns wanting the connections and run log
let liveLoading = null;
let lastTabs = null; // the last full reply, re-sent to tables that subscribe later
let lastSources = null;

function sendTabs(tabs){
  for (const [tab, subs] of tabSubs) {
    const t = tabs[tab] || {error: "no_tab"};
    const ev = t.values
      ? {type: "data", result: {payload: {values: t.values}, cache: {storedAt: Date.parse(t.at) || Date.now()}}}
      : {type: "error", error: {code: t.error}};
    for (const fn of subs) safely(fn, ev);
  }
}

async function loadLive(){
  if (liveLoading) return liveLoading;
  liveLoading = (async () => {
    try {
      const res = await call("GET", "/live");
      if (res) { lastTabs = res.tabs; lastSources = res.sources || null; sendTabs(lastTabs); for (const fn of srcSubs) safely(fn, lastSources); }
      else if (lastTabs) sendTabs(lastTabs); // unchanged: tell any new subscribers
      noteOk();
    } catch(e){
      noteFail(e);
      if (!lastTabs) for (const subs of tabSubs.values()) for (const fn of subs) safely(fn, {type: "error", error: {code: e.code || "server_error"}});
    } finally { liveLoading = null; }
  })();
  return liveLoading;
}

// One table's bad data shouldn't stop the others: log it and carry on.
function safely(fn, ev){
  try { fn(ev); } catch(e){ console.error("Station: couldn't use a table", e); }
}

let liveQueued = false;
export const live = {
  watch(tab, fn){
    if (!tabSubs.has(tab)) tabSubs.set(tab, new Set());
    tabSubs.get(tab).add(fn);
    // All tables come in one request: wait until every one has asked.
    if (!liveQueued){ liveQueued = true; queueMicrotask(() => { liveQueued = false; loadLive(); }); }
    return () => tabSubs.get(tab).delete(fn);
  },
  invalidate: () => loadLive(),
  // Connected accounts and the run log, sent with every reply.
  onSources(fn){ srcSubs.add(fn); if (lastSources) queueMicrotask(() => safely(fn, lastSources)); return () => srcSubs.delete(fn); },
};

/* ---------- other calls the page makes ---------- */

export const api = {
  get: path => call("GET", path),
  post: (path, body) => call("POST", path, body || {}),
  del: path => call("DELETE", path),
};

/* ---------- staying current ---------- */

// Everything at once: records and the live tables. The Refresh button calls this.
export async function refresh(){
  setStatus({ busy: status.busy + 1 });
  try { await Promise.all([load(), loadLive()]); }
  finally { setStatus({ busy: Math.max(0, status.busy - 1) }); }
  return status.ok;
}

export const connection = {
  get: () => ({...status}),
  onChange(fn){ statusSubs.add(fn); return () => statusSubs.delete(fn); },
};

setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
setInterval(() => { if (document.visibilityState === "visible" && tabSubs.size) loadLive(); }, LIVE_POLL_MS);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && loaded) refresh(); });
window.addEventListener("online", () => { if (loaded) refresh(); });
