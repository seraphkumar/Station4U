import { db, live as liveData, refresh, connection, api } from "./backend.js";
import { tip } from "./tip.js";
import { captionHook } from "../server/post-meta.ts";
import { seriesOf as seriesList0, seriesIn, seriesKeyOf, SERIES_LIMITS } from "../server/series.ts";
import { boardOf, boardIn, cardOf, cardIn, inStage, orderAt, COLORS as KB_COLORS, LIMITS } from "../server/board.ts";
import { growth as growthOf, videoNumbers, NOTE as G_NOTE } from "../server/growth.ts";

(() => {
"use strict";

/* ---------- theme ---------- */
const THEME_KEY = "signal-theme";
const root = document.documentElement;
try { const t = localStorage.getItem(THEME_KEY); if (t === "dark" || t === "light") root.dataset.theme = t; } catch(e){}
const mq = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
const isDark = () => root.dataset.theme ? root.dataset.theme === "dark" : !!(mq && mq.matches);
const themeSwitch = document.getElementById("themeSwitch");
function syncSwitch(){ themeSwitch.setAttribute("aria-checked", String(isDark())); }
themeSwitch.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  root.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch(e){}
  syncSwitch();
});
if (mq && mq.addEventListener) mq.addEventListener("change", syncSwitch);
syncSwitch();

/* ---------- constants ---------- */
/* The table the server builds fresh (src/server/station.ts): the posts pulled from
   TikTok, Instagram and YouTube, or read from the Google Sheet. */
const TABS = [["social","Social Live"]];
// No pulled posts yet is normal, not a failure.
const OPTIONAL_TABS = new Set(["social"]);
/* Each view: key and name, in tab order. The first one opens by default. */
const VIEWS = [["posts","Posts"],["cms","CMS"],["growth","Growth"]];
const HOME = VIEWS[0][0];
/* The other tabs, their number keys and their addresses land on Posts. Desktop is unchanged. PHONE_W
   matches styles.css. */
const PHONE = matchMedia("(max-width: 699px)");
const PHONE_VIEWS = new Set(["posts", "cms", "growth"]);
const views = () => PHONE.matches ? VIEWS.filter(v => PHONE_VIEWS.has(v[0])) : VIEWS;
/* The apps posts come from: the page's short key, the server's provider name, the name shown. */
const PLATS = ["tt", "ig", "yt"];
const PROV = {tt:"tiktok", ig:"instagram", yt:"youtube"}, PLAT_OF = {tiktok:"tt", instagram:"ig", youtube:"yt"};
const PLAT_NAME = {tt:"TikTok", ig:"Instagram", yt:"YouTube"};
/* Small line icons, drawn in the text color. */
const svgI = d => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MI = {
  tiktok: svgI('<path d="M9.4 2v8.3a2.6 2.6 0 1 1-2.6-2.6"/><path d="M9.4 2c.3 1.9 1.6 3.1 3.6 3.3"/>'),
  instagram: svgI('<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="3.4"/><circle cx="8" cy="8" r="2.7"/><circle cx="11.6" cy="4.4" r=".7" fill="currentColor" stroke="none"/>'),
  youtube: svgI('<rect x="1.6" y="3.4" width="12.8" height="9.2" rx="2.8"/><path d="M6.6 5.9v4.2L10.2 8z" fill="currentColor"/>'),
  eye: svgI('<path d="M1.5 8S3.9 3.5 8 3.5 14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>'),
  watch: svgI('<circle cx="8" cy="9.2" r="5"/><path d="M8 9.2V6.6M6.4 1.8h3.2M8 1.8v2.4M12.1 4.6l1-1"/>'),
  heart: svgI('<path d="M8 13.2C5 11.2 1.8 8.8 1.8 5.9A3 3 0 0 1 8 4.4a3 3 0 0 1 6.2 1.5c0 2.9-3.2 5.3-6.2 7.3z"/>'),
  bubble: svgI('<path d="M3.5 3h9a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H7.5L4.5 13.5V11h-1A1.5 1.5 0 0 1 2 9.5v-5A1.5 1.5 0 0 1 3.5 3z"/>'),
  bookmark: svgI('<path d="M4.2 2.2h7.6v11.6L8 10.9l-3.8 2.9z"/>'),
  share: svgI('<path d="M9 2.8l5 4.6-5 4.6V9.4c-3.4 0-5.5 1.2-7 3.8.4-4 2.6-6.8 7-7.2z"/>'),
  skip: svgI('<path d="M2.2 12.2C3 6 12.4 5.2 13.6 10.8"/><path d="M11 10.3l2.6.9.9-2.7"/><path d="M6.6 13.4h2.8"/>'),
  link: svgI('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/>'),
  mail: svgI('<rect x="1.8" y="3.3" width="12.4" height="9.4" rx="2"/><path d="M2.6 4.6L8 8.7l5.4-4.1"/>'),
  trophy: svgI('<path d="M4.6 2.4h6.8v3.4a3.4 3.4 0 0 1-6.8 0z"/><path d="M4.6 3.6H2.6v.9a2.2 2.2 0 0 0 2.2 2.2M11.4 3.6h2v.9a2.2 2.2 0 0 1-2.2 2.2M8 9.2v2.4M5.4 13.6h5.2M6.2 13.6l.4-2h2.8l.4 2"/>'),
  // Filled: a solid frame with the sun and hills cut out.
  photo: `<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M4 2.5h8A2.5 2.5 0 0 1 14.5 5v6a2.5 2.5 0 0 1-2.5 2.5H4A2.5 2.5 0 0 1 1.5 11V5A2.5 2.5 0 0 1 4 2.5zM5.6 5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM3.2 11.8h9.6l-2.6-3.6-1.8 2.1-2.2-3z"/></svg>`,
  clock: svgI('<circle cx="8" cy="8" r="6"/><path d="M8 4.8V8l2.2 1.6"/>'),
  ff: svgI('<path d="M2.2 4l5.4 4-5.4 4zM8.4 4l5.4 4-5.4 4z"/>'),
  pull: svgI('<path d="M8 2.2v8"/><path d="M4.8 7.2 8 10.4l3.2-3.2"/><path d="M2.8 13.6h10.4"/>'),
  loop: svgI('<path d="M2.8 7.4a5 5 0 0 1 8.7-3.2"/><path d="M12 1.8v2.8H9.2"/><path d="M13.2 8.6a5 5 0 0 1-8.7 3.2"/><path d="M4 14.2v-2.8h2.8"/>'),
  globe: svgI('<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.7 1.7 2.6 3.7 2.6 6S9.7 12.3 8 14M8 2C6.3 3.7 5.4 5.7 5.4 8s.9 4.3 2.6 6"/>'),
  play: svgI('<path d="M5.2 3.3v9.4l7.4-4.7z"/>'),
  person: svgI('<circle cx="8" cy="5.2" r="2.7"/><path d="M2.8 13.8c.5-2.8 2.6-4.4 5.2-4.4s4.7 1.6 5.2 4.4"/>'),
  plus: svgI('<path d="M8 3.2v9.6M3.2 8h9.6"/>'),
  minus: svgI('<path d="M3.2 8h9.6"/>'),
  x: svgI('<path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/>'),
  // A stretch of a song's waveform.
  part: svgI('<path d="M2.2 8h1.4M12.4 8h1.4M5.4 5.4v5.2M8 3.2v9.6M10.6 5.4v5.2"/>'),
  surge: svgI('<path d="M1.8 11.8l4-4 2.6 2.6 5.2-5.2"/><path d="M10.2 5.2h3.4v3.4"/>'),
  // A bin.
  gone: svgI('<path d="M2.8 4.2h10.4M6.3 4.2V2.8h3.4v1.4M4.2 4.2l.7 9h6.2l.7-9M6.8 6.6v4.4M9.2 6.6v4.4"/>'),
  // A day on a calendar page.
  tag: svgI('<path d="M1.5 8l3.6-3.9h8.3a1.1 1.1 0 0 1 1.1 1.1v5.6a1.1 1.1 0 0 1-1.1 1.1H5.1z"/><circle cx="5.6" cy="8" r="1" fill="currentColor" stroke="none"/>'), // sideways, point on the left
  day: svgI('<rect x="2.2" y="3" width="11.6" height="10.8" rx="2.2"/><path d="M2.2 6.6h11.6M5.4 1.8v2.4M10.6 1.8v2.4"/>'),
  // A card on a board: the CMS mark on a post made from a card.
  card: svgI('<rect x="2.2" y="2.6" width="11.6" height="10.8" rx="2"/><path d="M5 6h6M5 8.6h6M5 11.2h3.4"/>'),
  flask: svgI('<path d="M6.2 2.2h3.6M6.9 2.2v4.1L3.3 12a1.3 1.3 0 0 0 1.1 2h7.2a1.3 1.3 0 0 0 1.1-2L9.1 6.3V2.2"/><path d="M5.1 10.2h5.8"/>'),
};
// The views' icons: plain line glyphs that take the tab's color (blue when current).
const NAVI = {
  growth: svgI('<path d="M2 12l3.6-3.8 2.6 2.4L14 4.6"/><path d="M10.4 4.6H14v3.6"/>'),
  viralnet: svgI('<path d="M2 12l3.6-3.8 2.6 2.4L14 4.6"/><path d="M10.4 4.6H14v3.6"/>'),
  testing: svgI('<path d="M6.2 2.2h3.6M6.9 2.2v4.1L3.3 12a1.3 1.3 0 0 0 1.1 2h7.2a1.3 1.3 0 0 0 1.1-2L9.1 6.3V2.2"/><path d="M5.1 10.2h5.8"/>'),
  cms: svgI('<path d="M10.6 2.6l2.8 2.8-7.6 7.6-3.4.6.6-3.4z"/><path d="M9.2 4l2.8 2.8"/>'),
  posts: svgI('<circle cx="8" cy="8" r="6"/><path d="M6.6 5.6l3.6 2.4-3.6 2.4z" fill="currentColor"/>'),
  songs: svgI('<path d="M6 12.2V3.6l7-1.4v8.4"/><circle cx="4.2" cy="12.2" r="1.8"/><circle cx="11.2" cy="10.6" r="1.8"/>'),
  website: svgI('<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.7 1.7 2.6 3.7 2.6 6S9.7 12.3 8 14M8 2C6.3 3.7 5.4 5.7 5.4 8s.9 4.3 2.6 6"/>'),
  playbook: svgI('<path d="M2.4 3.4h3.8c1 0 1.8.8 1.8 1.8v8.4c0-.7-.6-1.2-1.3-1.2H2.4zM13.6 3.4H9.8c-1 0-1.8.8-1.8 1.8v8.4c0-.7.6-1.2 1.3-1.2h4.3z"/>'),
};
// An icon in place of a word; the word stays as its accessible name and hover title.
const ic = (k, label, word = label) => `<span class="mi" title="${esc(label)}">${MI[k]}${word ? `<span class="mw">${esc(word)}</span>` : ""}</span>`;
// The record collections the page loads (station_docs on the server).
const COLL = ["cards","poststats","hookreads"];
/* Class targets (IDSN 579, Engineered Virality lecture) */
const T = { watch:21, ret3:60, ret5:50, avgPct:70, share:6 };
// "Skip Win": a post whose skip rate is under 40% once it is a day old.
const SKIP_WIN = { skip:40, hours:24 };
// The win tags, all judged once the post is a day old: Skip Win (skip rate under 40%), Retention Win (50%
// or more still watching at 0:05, ret5) and Share Win.
const WINS = [
  {name:"Skip Win", icon:"ff", goal:`Skip rate under ${SKIP_WIN.skip}%`, val:p => fmtP(p.skip, 0), title:`Skip rate under ${SKIP_WIN.skip}% after ${SKIP_WIN.hours} hours`, won:p => p.skip != null && p.skip < SKIP_WIN.skip},
  {name:"Retention Win", icon:"clock", goal:"Half still watching at 0:05", val:() => "Hit", title:`50% or more still watching at 0:05 after ${SKIP_WIN.hours} hours`, won:p => p.ret5 != null && p.ret5 >= 50},
  {name:"Share Win", icon:"share", goal:`Over ${T.share} shares per 100 views`, val:p => `${fmtP(rateOf(p, "shares"), 1)} shared`, title:`More than ${T.share} shares per 100 views after ${SKIP_WIN.hours} hours`, won:p => { const r = rateOf(p, "shares"); return r != null && r > T.share; }},
];
const STAGES = [
  {key:"test", label:"Test", icon:"person", max:500, note:"Under about 500 views. The algorithm showed it to a small test group and stopped."},
  {key:"micro", label:"Micro", max:10000, note:"500 to 10K. It passed the test group and reached one niche."},
  {key:"macro", label:"Macro", max:100000, note:"10K to 100K. Several niches picked it up."},
  {key:"mass", label:"Viral", max:Infinity, note:"100K and up."},
];
// A tier's mark: four bars rising like a phone's signal, one lit per tier reached, in the tier's color
// from dark blue (Test) to neon blue (Viral); bars not reached stay gray. Next to every tier name.
function tierIco(st){
  const n = st ? STAGES.findIndex(x => x.key === st.key) + 1 : 0; if (!n) return "";
  return `<svg class="tierico" viewBox="0 0 16 16" style="--pc:var(--tier${n})" aria-hidden="true">${[4, 7, 10, 13].map((h, i) => `<rect x="${0.5 + i * 4}" y="${14.5 - h}" width="3" height="${h}" rx="1"${i < n ? ' class="on"' : ""}/>`).join("")}</svg>`;
}
/* ---------- state ---------- */
const S = { board:null, sources:null, ready:false, loaded:new Set() };
COLL.forEach(c => S[c] = []);
const LV = { rows:{}, err:{}, at:{}, got:{}, raw:{} };
const D = { posts:[], tt:[], ig:[], yt:[], social:[] };
let DB = null, LIVE = null, BOOTED = false;
let VIEW = HOME;
// pCols: Posts shows Views, Skip rate and Shares ("few") or every number ("more"); gTop: Growth's top 5 by
// views or by shares; start: the Start here strip on Posts, shown until closed ("hide").
const UI = { pSort:"new", pPlat:"all", pSeries:"all", pCols:"few", gTop:"views", start:"show", refreshing:false, pulling:0 };
/* Filters survive a reload, on this device only. */
const UI_KEYS = ["pSort","pPlat","pSeries","pCols","gTop","start"];
const UI_STORE = "station-ui";
try { const saved = JSON.parse(localStorage.getItem(UI_STORE) || "{}"); for (const k of UI_KEYS) if (typeof saved[k] === "string") UI[k] = saved[k]; } catch(e){}
function saveUI(){ try { localStorage.setItem(UI_STORE, JSON.stringify(Object.fromEntries(UI_KEYS.map(k => [k, UI[k]])))); } catch(e){} }
let renderQueued = false, dirty = true;

/* ---------- helpers ---------- */
const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function num(v){
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  let s = String(v).trim().toLowerCase().replace(/,/g,"").replace(/%$/,"").replace(/s$/,"");
  let mult = 1;
  if (s.endsWith("k")) { mult = 1e3; s = s.slice(0,-1); } else if (s.endsWith("m")) { mult = 1e6; s = s.slice(0,-1); }
  if (!/^-?\d*\.?\d+$/.test(s)) return null;
  const n = parseFloat(s); return isFinite(n) ? n * mult : null;
}
const pad = n => String(n).padStart(2,"0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseD = s => { const [y,m,d] = String(s).split("-").map(Number); return new Date(y, (m||1)-1, d||1); };
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DOW = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const fmtDL = s => { if(!s) return ""; const d = parseD(s); return `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`; };
function fmtN(n){ if(n==null) return "–"; const a=Math.abs(n); if(a>=1e6) return (n/1e6).toFixed(a>=1e7?0:1)+"M"; if(a>=1e4) return Math.round(n/1e3)+"K"; if(a>=1e3) return (n/1e3).toFixed(1)+"K"; return String(Math.round(n)); }
const fmtP = (n,d=1) => n==null ? "–" : n.toFixed(d)+"%";
function ago(ms){ if(!ms) return ""; const m = Math.round((Date.now()-ms)/60000); if (m < 1) return "just now"; if (m < 60) return m+" min ago"; const h = Math.round(m/60); if (h < 24) return h+" h ago"; return Math.round(h/24)+" d ago"; }
const byId = (coll, id) => S[coll].find(x => x.id === id);
// toast("Saved"); toast("Hidden", {label:"Undo", fn}) adds a button and stays up longer.
function toast(msg, act){
  const t=$("#toast"); t.textContent=msg;
  if (act){ const b=document.createElement("button"); b.type="button"; b.className="toast-b"; b.textContent=act.label; b.onclick=()=>{ t.hidden=true; Promise.resolve().then(act.fn).catch(e=>toast(errMsg(e))); }; t.append(b); }
  t.hidden=false; clearTimeout(toast._t); toast._t=setTimeout(()=>t.hidden=true, act ? 6000 : 2600);
}
function errMsg(e){
  const c = e && e.code;
  if (c === "signed_out") return "Signed out. Reload the page to sign in again, then try once more.";
  return "Couldn't save. Check your connection and try again.";
}
const docKey = k => String(k).replace(/[^A-Za-z0-9_\-.~:@+]/g,"_").slice(0,180);
// One record per post (collection poststats), keyed by platform and post ID.
// Posts copied from the old Sheet without an ID carry their record's id.
const postStatId = p => p.statId || docKey(p.plat + ":" + (p.id || p.key));

/* ---------- tables from the server ---------- */
function payloadOf(r){
  if (!r) return null;
  let p = r.payload;
  if (typeof p === "string"){ try { p = JSON.parse(p); } catch(e){ p = null; } }
  return p && typeof p === "object" ? p : null;
}
function toObjects(values){
  if (!Array.isArray(values) || !values.length) return [];
  const head = values[0].map(h => String(h ?? "").trim().toLowerCase());
  return values.slice(1).filter(r => Array.isArray(r) && r.some(c => String(c ?? "").trim() !== "")).map(r => {
    const o = {}; head.forEach((h,i) => { if (h) o[h] = r[i] != null ? String(r[i]).trim() : ""; }); return o;
  });
}
const jsonOr = (s, dflt) => { try { return s ? JSON.parse(s) : dflt; } catch(e){ return dflt; } };
const col = (o, ...names) => { for (const n of names){ const v = o[n.toLowerCase()]; if (v != null && v !== "") return v; } return ""; };
/* Older labels (Text, Music OTW, Car Performances, Music Video, Cut) fold into them; anything else
   keeps its own name. */
const seriesName = raw => { const s = serOf(seriesKey(raw)); return s ? s.name : ""; };

function mins(t){ const m = String(t||"").match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i); if (!m) return -1; let h = +m[1] % 12; if (m[3] && m[3].toLowerCase()==="pm") h += 12; else if (!m[3]) h = +m[1]; return h*60 + +m[2]; }
function stageOf(v){ if (v == null) return null; return STAGES.find(s => v < s.max); }

const blankPost = (plat, id) => ({key:plat + ":" + id, plat, id, url:"", date:"", series:"", hook:"", song:"", time:"",
  views:null, likes:null, comments:null, shares:null, saves:null, follows:null, avgWatch:null, ret3:null, r3:null, ret5:null, skip:null, full:null, fyp:null,
  views7d:null, shares7d:null, follows7d:null, capturedAt:"", hours:null, lifetime:false, variant:"", length:null, live:null});
// Fields a post's record (poststats) sets over what the apps send: what was
// typed on the post, and what was copied over from the old Sheet.
const REC_TEXT = ["url","series","hook","song","time","variant","capturedAt"];
const REC_NUM = ["views","likes","comments","shares","saves","follows","avgWatch","r3","ret5","full","fyp","views7d","shares7d","follows7d","hours","length"];

function rebuild(){
  // Posts pulled straight from TikTok, Instagram and YouTube (src/server/social.ts).
  D.social = (LV.rows.social||[]).map(o => ({plat: PLAT_OF[col(o,"provider")] || "ig", id:col(o,"post id"), url:col(o,"post url"), caption:col(o,"caption"), at:col(o,"posted at"),
    views:num(col(o,"views")), likes:num(col(o,"likes")), comments:num(col(o,"comments")), shares:num(col(o,"shares")), saves:num(col(o,"saves")), reach:num(col(o,"reach")), length:num(col(o,"length (s)")), avgWatch:num(col(o,"avg watch (s)")), skipRate:num(col(o,"skip rate")), follows:num(col(o,"new followers")), unfollows:num(col(o,"subscribers lost")), avgPct:num(col(o,"avg % watched")), engaged:num(col(o,"engaged views")), skipFrom:col(o,"skip from"), type:col(o,"type"), fetchedAt:col(o,"fetched at"), thumb:col(o,"thumb") === "1", first:jsonOr(col(o,"first hours"), null), track:jsonOr(col(o,"first day"), null), surge:jsonOr(col(o,"surge"), null), ret5:num(col(o,"still 5s")), removed:col(o,"removed")})).filter(s => s.id);
  const posts = [], seen = new Set();
  for (const s of D.social){
    const d = new Date(s.at); if (isNaN(d)) continue;
    const h = d.getHours(), p = blankPost(s.plat, s.id);
    Object.assign(p, {url:s.url, date:iso(d), time:`${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`, hook:captionHook(s.caption), series:"",
      views:s.views, likes:s.likes, comments:s.comments, shares:s.shares, saves:s.saves, length:s.length, avgWatch:s.avgWatch, avgPct:s.avgPct, follows:s.follows, live:s});
    // Instagram Reels come with their skip rate (reels_skip_rate); a typed one replaces it below.
    if (s.skipRate != null){ p.skip = s.skipRate; p.r3 = p.ret3 = Math.round((100 - s.skipRate) * 10) / 10; }
    // Still watching at 0:05 (YouTube's, off its watch curve); a typed one replaces it below.
    if (s.ret5 != null) p.ret5 = s.ret5;
    posts.push(p); seen.add(postStatId(p));
  }
  // Posts the apps don't return any more, kept from their saved record.
  for (const r of S.poststats){
    if (seen.has(r.id) || !r.date || !r.plat) continue;
    const p = blankPost(r.plat, r.postId || r.id);
    p.statId = r.id; p.date = r.date; p.lifetime = !!r.lifetime;
    posts.push(p);
  }
  // The hook the pull read off the cover beats the caption.
  const reads = new Map(S.hookreads.filter(r => r.text).map(r => [r.id, r.text]));
  for (const p of posts){ const t = reads.get(postStatId(p)); if (t){ p.hook = t; p.hookRead = true; } }
  // A post's record wins over what the apps send.
  for (const p of posts){
    const m = byId("poststats", postStatId(p)); if (!m) continue;
    p.typed = m;
    for (const k of REC_TEXT) if (m[k]) p[k] = k === "series" ? seriesName(m[k]) : m[k];
    for (const k of REC_NUM){ const v = num(m[k]); if (v != null && !(k === "r3" && ((p.plat === "yt" && viaApi("yt")) || skipPulled(p)))) p[k] = v; }
    if (p.r3 != null){ p.ret3 = p.r3; p.skip = 100 - p.r3; }
  }
  for (const p of posts) if (isPhoto(p)) p.skip = p.r3 = p.ret3 = null;
  D.posts = posts.sort((a,b) => (b.date||"").localeCompare(a.date||"") || mins(b.time) - mins(a.time));
  for (const k of PLATS) D[k] = D.posts.filter(p => p.plat === k);
  pairPosts();
  // Missing posts are gone: a video with no cover on any copy (a saved copy the apps no longer return, or
  // a post whose cover couldn't be kept) leaves every tab. Their records stay in D1. Until some post has a
  // cover (locally, or before the live table loads) nothing is dropped, so the page never empties itself.
  const hasCover = p => vid(p).some(x => x.live && x.live.thumb);
  // Posts read from a Google Sheet often have no cover (Instagram gives none without its API), so nothing is dropped then.
  if (!(S.sources && S.sources.sheet) && D.posts.some(hasCover)){
    D.posts = D.posts.filter(hasCover);
    for (const k of PLATS) D[k] = D[k].filter(hasCover);
  }
}
// The same video goes up on TikTok, Instagram and YouTube, so the Posts tab shows them as one.
// Two posts on different apps are the same video when their hooks match (within 3 days;
// YouTube's hook is the video's title) or they went up within an hour of each other.
// Closest pairs join first, and a video holds at most one post per app. Each post's
// `vid` is every copy of its video, in PLATS order (TikTok first).
function postTs(p){
  if (p.live && p.live.at){ const d = new Date(p.live.at); if (!isNaN(d)) return d.getTime(); }
  if (p.date && p.time && mins(p.time) >= 0){ const d = parseD(p.date); return d.getTime() + mins(p.time) * 60000; }
  // TikTok ids carry the post time in their top bits.
  if (p.plat === "tt" && /^\d{15,}$/.test(p.id)) return Number(BigInt(p.id) >> 32n) * 1000;
  return null;
}
const hookKey = h => String(h || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function pairPosts(){
  const H = 3600000, cands = [];
  for (const p of D.posts) p.vid = [p];
  PLATS.forEach((a, i) => PLATS.slice(i + 1).forEach(b => {
    for (const t of D[a]){ const tt = postTs(t), th = hookKey(t.hook);
      for (const g of D[b]){ const gt = postTs(g), gap = tt != null && gt != null ? Math.abs(tt - gt) : null;
        const sameHook = th && th === hookKey(g.hook) && (gap != null ? gap <= 72 * H : Math.abs(parseD(t.date) - parseD(g.date)) <= 72 * H);
        if (sameHook) cands.push([0, gap ?? 0, t, g]);
        else if (gap != null && gap <= H) cands.push([1, gap, t, g]);
      } }
  }));
  cands.sort((a,b) => a[0] - b[0] || a[1] - b[1]);
  for (const [, , t, g] of cands){
    if (t.vid === g.vid || t.vid.some(x => g.vid.some(y => y.plat === x.plat))) continue;
    const v = [...t.vid, ...g.vid].sort((x, y) => PLATS.indexOf(x.plat) - PLATS.indexOf(y.plat));
    for (const x of v) x.vid = v;
  }
}
// Every copy of a post's video (just the post when it went up on one app).
const vid = p => p.vid || [p];
const liveReady = () => TABS.every(([k]) => LV.got[k]);
const liveDown = () => TABS.filter(([k]) => !OPTIONAL_TABS.has(k)).map(([k]) => LV.err[k]).find(Boolean) || null;

/* ---------- aggregates ---------- */
/* A skip rate, colored by how well the hook holds: green when 60% or more are still
   watching at 0:03 (skip 40% or less), amber down to 40% still watching, red below that.
   The meaning is in the tooltip, since the number carries no tag. */
function skipHTML(v, title = true){ if (v == null) return "–"; const r = 100 - v; const [c, w] = r >= T.ret3 ? ["sk-ok","Hook holds"] : r >= T.ret3-20 ? ["sk-warn","Hook leaks"] : ["sk-bad","Hook loses most"]; return `<span class="${c}"${title ? ` title="${w}"` : ""}>${pctHTML(v,0)}</span>`; }

/* ---------- render core ---------- */
// Data changes mark the page dirty; the next frame rebuilds once and draws
// once, however many tabs or records arrived in between.
function invalidate(){ dirty = true; queueRender(); }
// On the next frame, or on a short timer when frames are paused (the page is
// in a background tab), so it is never left showing the skeleton until shown.
// While the mouse button is down nothing is redrawn: swapping the page between press and
// release loses the click (leaving one caption field for the next took two clicks).
let ptrDown = false;
document.addEventListener("pointerdown", () => { ptrDown = true; }, true);
for (const e of ["pointerup", "pointercancel"]) document.addEventListener(e, () => { ptrDown = false; }, true);
window.addEventListener("blur", () => { ptrDown = false; });
function queueRender(){
  if (renderQueued) return; renderQueued = true;
  let ran = false;
  const run = () => {
    if (ran) return; ran = true; renderQueued = false;
    if (ptrDown){ document.addEventListener("pointerup", () => setTimeout(queueRender, 0), {once:true}); return; }
    // Typing in a field: the redraw waits until the field loses focus, so it never
    // pulls the field out from under the cursor.
    const ae = document.activeElement;
    if (ae && $("#view").contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName)) { ae.addEventListener("blur", () => queueRender(), {once:true}); return; }
    render();
  };
  requestAnimationFrame(run); setTimeout(run, 300);
}
const navBtn = ([k,l]) => `<button class="nav" type="button" data-go="${k}" ${VIEW===k?'aria-current="page"':""}>${NAVI[k]}<span>${l}</span></button>`;
function navHTML(){ return views().map(navBtn).join(""); }
/* The last pull from TikTok and Instagram, at the top of the Dashboard. A server that
   can't be reached or numbers that won't load take its place. */
function pullHTML(){
  const down = liveDown(), net = connection.get();
  const pull = ((S.sources && S.sources.runs) || []).find(r => r.kind === "social");
  const [dot, text] = !net.ok ? ["bad", "Can't reach the server"]
    : down ? ["bad", `Numbers: ${liveErrText(down)}`]
    : pull ? [pull.status === "ok" ? "ok" : pull.status === "partial" ? "warn" : "bad", `Posts pulled ${ago(Date.parse(pull.finishedAt || pull.startedAt))}${pull.status === "ok" ? "" : pull.status === "partial" ? " (partly)" : " (failed)"}`]
    : ["", liveReady() ? "Not pulled yet" : "Loading…"];
  return `<p class="pull"><span class="dot ${dot}" aria-hidden="true"></span>${esc(text)}</p>`;
}
function liveErrText(e){
  const c = e && e.code;
  return c === "signed_out" ? "signed out, reload the page"
    : c === "offline" ? "you seem to be offline"
    : "the server couldn't send them right now";
}
// The frame around the view (nav, title, footer) only touches the page when
// its text changed, so a data check that changed nothing costs nothing.
const painted = {};
function paint(sel, html){ if (painted[sel] !== html){ painted[sel] = html; $(sel).innerHTML = html; } }
// The "Posts pulled 2 h ago" line in a list header, redrawn in place so it keeps time
// (and follows a new pull) without the list around it being rebuilt.
function paintPull(){
  pullDone();
  const html = pullHTML();
  document.querySelectorAll(".pull").forEach(el => { if (el.outerHTML !== html) el.outerHTML = html; });
  const btn = pullBtnHTML();
  document.querySelectorAll(".pullnow").forEach(el => { if (el.outerHTML !== btn) el.outerHTML = btn; });
}
/* Pull now, next to the pull time until then: this week's posts in full, older ones from the list
   only, no audience (station.ts /pull). The server allows one every 10 minutes, counting the hourly
   pull. While it runs the button reads "Pulling…"; it is done when a button run shows in the run log
   (the live tables are asked again at 45, 75, 120 and 180 seconds), or after 4 minutes whatever
   happened. */
const pullBtnHTML = () => `<button class="btn sm pullnow" type="button" data-act="pullNow" title="Pull this week's posts now"${UI.pulling ? " disabled" : ""}>${MI.pull}<span>${UI.pulling ? "Pulling…" : "Pull now"}</span></button>`;
async function pullNow(){
  if (UI.pulling) return;
  UI.pulling = Date.now(); paintPull();
  try {
    await api.post("/pull");
    for (const sec of [45, 75, 120, 180]) setTimeout(() => liveData.invalidate(), sec * 1000);
    setTimeout(() => { if (UI.pulling){ UI.pulling = 0; paintPull(); } }, 240_000);
  } catch(e){
    UI.pulling = 0; paintPull();
    toast(e.code === "too_soon" ? (e.detail || "Pulled under 10 minutes ago. Try again soon.") : e.code === "signed_out" ? "Signed out. Reload the page." : "Couldn't start the pull. Try again in a minute.");
  }
}
function pullDone(){
  if (!UI.pulling) return;
  const run = ((S.sources && S.sources.runs) || []).find(r => r.kind === "social" && /\(button/.test(r.detail || "") && Date.parse(r.startedAt) >= UI.pulling - 30_000);
  if (!run) return;
  UI.pulling = 0;
  toast(run.status === "ok" ? "Pulled" : run.status === "partial" ? "Pulled, partly" : "The pull failed");
}
function renderChrome(){
  paint("#viewnav", navHTML());
  const [, title] = VIEWS.find(v => v[0]===VIEW)||VIEWS[0];
  document.title = VIEW === HOME ? "Station" : `${title} · Station`;
}
let drawnView = null;
// When the Posts tab was opened (0 when it wasn't drawn yet): its rows settle in one after
// another on the first draw, and a redraw moments later (records still arriving) carries
// the animation on from where it was instead of starting it over.
let enterAt = 0;
function render(animate){
  if (dirty){ rebuild(); dirty = false; }
  renderChrome();
  const v = $("#view");
  if (!BOOTED){ return; }
  if (drawnView !== VIEW) enterAt = 0;

  // A glow older than its 1.3s is dropped before the draw, so a later redraw never plays it again.
  for (const [k, at] of FLASH_AT) if (performance.now() - at > 1300){ FLASH.delete(k); FLASH_AT.delete(k); }
  linkMap();
  v.innerHTML = liveBanner() + ({cms:vCms, posts:vPosts, growth:vGrowth}[VIEW] || vPosts)();
  drawnView = VIEW;
  watchHead();
}
// The post list's column header lifts into a floating glass bar once it sticks under the toolbar.
const stuckObs = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle("stuck", e.intersectionRatio < 1 && e.boundingClientRect.top <= 78)), {rootMargin:"-77px 0px 0px 0px", threshold:[1]});
function watchHead(){ stuckObs.disconnect(); document.querySelectorAll(".phead").forEach(h => stuckObs.observe(h)); }
// Every change in the Station is drawn instantly. Kept as a function so the call sites stay readable.
function transition(fn){ fn(); return Promise.resolve(); }
function liveBanner(){
  const e = liveDown(); if (!e) return "";
  return `<div class="group banner"><p><b>Couldn't load the post and site numbers.</b> <span class="muted">${esc(liveErrText(e).replace(/^./, c => c.toUpperCase()))}.</span></p><button class="btn sm" type="button" data-act="refresh">Try again</button></div>`;
}
/* The address holds the view (#posts), so the back button and links work. */
function go(k){
  if (!views().some(v => v[0] === k)) k = HOME;
  if (location.hash !== "#"+k){ location.hash = k; return; } // hashchange draws it
  show(k);
}
function show(k){ VIEW = k; tip.hide(); render(); window.scrollTo({top:0}); }
window.addEventListener("hashchange", () => { const k = location.hash.replace("#",""); show(views().some(v => v[0] === k) ? k : HOME); });
// The phone's sheets sit at the bottom of the screen; when the keyboard opens they ride above it (--kb in styles.css).
if (window.visualViewport){ const kb = () => root.style.setProperty("--kb", Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop)) + "px"); visualViewport.addEventListener("resize", kb); visualViewport.addEventListener("scroll", kb); }
// Turning the window narrow (or a phone) redraws with the phone's tabs; a tab the phone hasn't goes to Posts.
PHONE.addEventListener("change", () => { closePop(); if (!views().some(v => v[0] === VIEW)) go(HOME); else render(); });
function segHTML(name, opts, cur, label){ return `<div class="seg" role="group"${label ? ` aria-label="${esc(label)}"` : ""}>${opts.map(([v,l,ic,only]) => `<button type="button" data-seg="${name}" data-val="${esc(v)}" aria-pressed="${cur===v}"${only ? ` class="ic-only" aria-label="${esc(l)}" title="${esc(l)}"` : ""}>${ic || ""}${only ? "" : `<span>${esc(l)}</span>`}</button>`).join("")}</div>`; }
const platName = p => PLAT_NAME[p] || p;
// The Posts series filter works on keys: a post counts under its series whatever label it was saved with.
const serFilterVal = raw => seriesKey(raw) || "none";
const serFilterOpts = () => [["all","All series"], ...serList().map(s => [s.key, s.name]), ["none","No series"]];
// A series tag: its icon in its color, then the name. Unknown names keep a gray dot.
const seriesBadge = s => serBadge(seriesKey(s));

/* ---------- charts ----------
   Drawn by charts.js (D3). A view puts viz(...) boxes in its HTML; render() draws them. */
/* ---------- Missing numbers ---------- */
/* ---------- Posts ---------- */
// The skip rate is typed from the app's analytics: tap it to change it, or the + to add one. Instagram's
// skip rate comes from its API and YouTube's is worked out from the watch curve: once pulled it wins over
// a typed one and can't be edited. Neither is ever typed: until YouTube's arrives, 2 to 3 days after
// posting, a clock waits in its place. TikTok's is always typed.
// Whether an app's numbers are pulled through its API (connected at /api/station/connect/<app>).
// An app read from the Google Sheet is not: its numbers are the owner's own, so any of them
// can be typed over on the page, and what is typed here wins over the Sheet.
const viaApi = plat => !!(S.sources && S.sources.connections && S.sources.connections[PROV[plat]] && S.sources.connections[PROV[plat]].connected);
const skipPulled = x => (x.plat === "ig" || x.plat === "yt") && viaApi(x.plat) && x.live != null && x.live.skipRate != null;
// A TikTok photo post comes with a length of 0. TikTok gives no skip rate for a single image, so for now
// every photo post keeps its skip rate blank and it can't be typed.
const isPhoto = x => x.plat === "tt" && x.live != null && x.live.length === 0;
const skipLocked = x => ((x.plat === "ig" || x.plat === "yt") && viaApi(x.plat)) || isPhoto(x);
const SKIP_WAIT = `<span class="skipwait" role="img" aria-label="Skip rate arrives 2 to 3 days after posting" title="Skip rate arrives 2 to 3 days after posting">${MI.clock}</span>`;
const skipBtn = x => skipLocked(x) ? (x.skip != null ? `<span class="skipb locked">${skipHTML(x.skip, false)}</span>` : x.plat === "yt" ? SKIP_WAIT : BLANK)
  : x.skip != null
  ? `<button type="button" class="skipb${FLASH.get(x.key) === "skip" ? " flash" : ""}" data-skip="${esc(x.key)}" aria-label="Change the ${platName(x.plat)} skip rate, now ${fmtP(x.skip, 0)}">${skipHTML(x.skip, false)}</button>`
  : `<button type="button" class="skipb add" data-skip="${esc(x.key)}" aria-label="Add the ${platName(x.plat)} skip rate"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5v7M2.5 6h7"/></svg></button>`;
// Posts table: an empty stat is left blank, no dash.
const BLANK = `<span class="none" aria-label="none"></span>`;
const cnt = v => v == null ? BLANK : fmtN(v);
// Rewatch rate: how far past one full watch the average view goes. Average watch over length is the share
// of the video watched (watched); only what's past 100% is a rewatch, so 90% watched is 0% rewatch and
// 150% watched is 50%. The length comes from the post, else from another app's copy of the same video
// (Instagram's is read from the video file by the pull, and older Reels may have none).
const vidLen = x => x.length > 0 ? x.length : (vid(x).find(y => y.length > 0) || {}).length;
// YouTube gives the share watched itself (avgPct, averageViewPercentage), finer than its
// whole-second avg watch over the length; a typed avg watch still wins.
const watched = x => { if (x.avgPct > 0 && !(x.typed && num(x.typed.avgWatch) != null)) return x.avgPct; const len = vidLen(x); return x.avgWatch > 0 && len > 0 ? x.avgWatch / len * 100 : null; };
// Shares, comments, likes and saves show as a rate per 100 views; the count is in the hover card. In the
// Posts table the % sign is smaller and gray (pctHTML, .ptab .pctsign).
const rateOf = (x, k) => x[k] != null && x.views > 0 ? x[k] / x.views * 100 : null;
// Under 1: the leading "0." keeps the number's size and weight but goes gray, the digits after it shrink
// to the % sign's size and keep the number's color (.lead0, .pctfrac). A stat that shows as 0% is all
// gray, number and sign.
const pctHTML = (n, d = 1) => { if (n == null) return "–"; const t = n.toFixed(d); if (+t === 0) return `<span class="pct0">${t}<span class="pctsign">%</span></span>`; return `${t.startsWith("0.") ? `<span class="lead0">0.</span><span class="pctfrac">${t.slice(2)}</span>` : t}<span class="pctsign">%</span>`; };
const fmtR = r => r == null ? BLANK : pctHTML(r, r === 0 ? 0 : r >= 1 ? 1 : 2);
const rateCell = (x, k) => fmtR(rateOf(x, k));
// [label, cell, icon, hover kind, short label]. Short labels keep columns narrow: "Skip rt", "Cmnts"; the
// full name stays as the hover title. TikTok and Instagram give no 0:05 number, so it is typed here: a tap
// opens the same pop-up as the skip rate (retPop). YouTube's is pulled and locked, and so is a TikTok
// photo post.
const retLocked = x => (x.plat === "yt" && viaApi("yt")) || isPhoto(x);
const retCls = v => v >= T.ret5 ? "sk-ok" : v >= T.ret5 - 20 ? "sk-warn" : "sk-bad";
const retNum = x => `<span class="${retCls(x.ret5)}">${pctHTML(x.ret5, 0)}</span>`;
const retCell = x => retLocked(x) ? (x.ret5 == null ? BLANK : retNum(x))
  : x.ret5 != null
  ? `<button type="button" class="skipb retb${FLASH.get(x.key) === "ret5" ? " flash" : ""}" data-ret5="${esc(x.key)}" aria-label="Change the ${platName(x.plat)} retention rate, now ${fmtP(x.ret5, 0)}">${retNum(x)}</button>`
  : `<button type="button" class="skipb retb add" data-ret5="${esc(x.key)}" aria-label="Add the ${platName(x.plat)} retention rate"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5v7M2.5 6h7"/></svg></button>`;
// Avg watched: the share of the video's length the average view watches (watched()), over 100 when people
// rewatch. YouTube gives the percent and Instagram the seconds, both pulled and locked; TikTok's API has
// neither, so its cell takes the avg watch time in seconds, typed (avgWatchPop), off TikTok Studio.
const avgLocked = x => (x.plat !== "tt" && viaApi(x.plat)) || isPhoto(x);
const avgCls = v => v >= T.avgPct ? "sk-ok" : v >= T.avgPct - 20 ? "sk-warn" : "sk-bad";
const avgNum = (x, w) => `<span class="${avgCls(w)}">${pctHTML(w, 0)}</span>`;
const avgCell = x => { const w = watched(x);
  if (avgLocked(x)) return w == null ? BLANK : avgNum(x, w);
  return w != null
    ? `<button type="button" class="skipb avgwb${FLASH.get(x.key) === "avgWatch" ? " flash" : ""}" data-avgw="${esc(x.key)}" aria-label="Change the TikTok avg watch time, now ${fmtP(w, 0)} of the video">${avgNum(x, w)}</button>`
    : `<button type="button" class="skipb avgwb add" data-avgw="${esc(x.key)}" aria-label="Add the TikTok avg watch time"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.5v7M2.5 6h7"/></svg></button>`; };
// Skip rate, retention rate, avg watched and shares on the left, a gap, then views, likes and comments.
// SUM_SPLIT is where the gap goes; withDiv puts it into a row of cells. Labels with the vowels out, all
// about the same length; the full name stays in the hover title.
const ALL_COLS = [["Skip rate", x => skipBtn(x), "ff", "skip", "Skp rt"], ["Retention rate", x => retCell(x), "clock", "ret5", "Rtn rt"], ["Avg watched", x => avgCell(x), "play", "avgpct", "Avg wt"], ["Share rate", x => rateCell(x, "shares"), "share", "shares", "Shr rt"],
  ["Views", x => cnt(x.views), "eye", "views", "Vws"], ["Like rate", x => rateCell(x, "likes"), "heart", "likes", "Lk rt"], ["Comment rate", x => rateCell(x, "comments"), "bubble", "comments", "Cmt rt"]];
// By default only Skip rate and Shares, then Views (FEW_COLS); More numbers (UI.pCols) shows them all.
// setCols runs before each draw of Posts; the .plist.few rules in styles.css place the short set.
const FEW_COLS = ["skip", "shares", "views"];
let SUM_COLS = ALL_COLS, SUM_SPLIT = 4;
const colsFew = () => UI.pCols !== "more";
function setCols(){ SUM_COLS = colsFew() ? ALL_COLS.filter(c => FEW_COLS.includes(c[3])) : ALL_COLS; SUM_SPLIT = colsFew() ? 2 : 4; }
const withDiv = (cells, div) => { const a = [...cells]; a.splice(SUM_SPLIT, 0, div); return a.join(""); };
// Hovering a number (tip from charts.js): views and the skip rate show the reach tier (Test,
// Micro, ...); likes, comments and shares show
// their rate per 100 views. Views, likes, comments and shares also get a small line of
// every pull in the post's first 24 hours (trackHTML).
function cellTip(cell){
  if (cell.dataset.tipHtml) return cell.dataset.tipHtml;
  const p = postByKey(cell.dataset.tip), k = cell.dataset.k; if (!p) return "";
  if (k === "views" || k === "skip"){
    const st = stageOf(p.views), rows = [];
    if (k === "skip" && p.skip != null) rows.push(["Skip rate", fmtP(p.skip, 0)], ["Hook", 100 - p.skip >= T.ret3 ? "holds" : 100 - p.skip >= T.ret3 - 20 ? "leaks" : "loses most"]);
    if (p.views != null) rows.push(["Views", fmtN(p.views)]);
    const card = tip.rows(st ? {html: `<span class="tiername">${tierIco(st)}${esc(st.label)} tier</span>`} : "No views yet", rows);
    // A YouTube skip rate the Station worked out (not typed): what to keep in mind about it.
    if (k === "skip") return p.plat === "yt" && skipPulled(p) ? card + (p.live.skipFrom === "engaged" ? YT_ENGAGED_NOTE : YT_SKIP_NOTE) : p.plat === "ig" && skipPulled(p) ? card + IG_SKIP_NOTE : card;
    return card + trackHTML(p, "views") + firstHoursHTML(p.live && p.live.first);
  }
  // Rtn rt and Avg wt: the number, where it came from and its line.
  if (k === "ret5" && p.ret5 != null){
    const rows = [["Still watching at 0:05", fmtP(p.ret5, 0)], ["Target", `${T.ret5}% or more`], ["Status", p.ret5 >= T.ret5 ? "On target" : p.ret5 >= T.ret5 - 20 ? "Close" : "Far off"]];
    if (p.views != null) rows.push(["Views", fmtN(p.views)]);
    return tip.rows("Retention rate", rows) + `<div class="tip-n"><p>${p.plat === "yt" ? "From YouTube's watch curve, so it can't be typed over." : `Typed from ${platName(p.plat)}'s own numbers. Tap to change it.`}</p></div>`;
  }
  if (k === "avgpct"){
    const w = watched(p); if (w == null) return "";
    const len = vidLen(p), rows = [["Watched", `${fmtP(w, 0)} of the video`]];
    if (p.avgWatch > 0) rows.push(["Avg watch", `${+(+p.avgWatch).toFixed(1)}s`]);
    if (len > 0) rows.push(["Length", `${+(+len).toFixed(1)}s`]);
    rows.push(["Target", `${T.avgPct}% or more`], ["Status", w >= T.avgPct ? "On target" : w >= T.avgPct - 20 ? "Close" : "Far off"]);
    const from = p.plat === "yt" ? "From YouTube's average percentage viewed." : p.plat === "ig" ? "Instagram's avg watch over the video's length." : "Typed from TikTok Studio's avg watch time. Tap to change it.";
    return tip.rows("Avg watched", rows) + `<div class="tip-n"><p>${w > 100 ? "Over 100% means people rewatch. " : ""}${from}</p></div>`;
  }
  const n = p[k], v = p.views, r = rateOf(p, k);
  const name = {likes:"Like", comments:"Comment", shares:"Share", saves:"Save"}[k] + " rate";
  // The cell shows the rate, so the card shows the count and the views it came from.
  const rows = [[k[0].toUpperCase() + k.slice(1), n == null ? "–" : fmtN(n)], ["Views", v == null ? "–" : fmtN(v)]];
  return tip.rows(name, rows) + trackHTML(p, k);
}
// The metric at every pull in the post's first 24 hours (the "first day" column of the live table,
// src/server/social.ts firstDay), as a small line: 0 to 24 hours across, the lowest to highest value up.
const TRACK_COL = {views:[1, "--blue"], likes:[2, "--pink"], comments:[3, "--teal"], shares:[4, "--green"]};
function trackHTML(p, k){
  const [i, color] = TRACK_COL[k] || [], tr = p.live && p.live.track;
  const pts = Array.isArray(tr) ? tr.filter(r => r[i] != null && r[0] <= 1470).map(r => [Math.min(r[0], 1440), r[i]]) : [];
  if (pts.length < 2) return "";
  const W = 220, H = 52, pd = 4, vs = pts.map(q => q[1]), lo = Math.min(...vs), hi = Math.max(...vs);
  const x = m => (m / 1440 * (W - 2 * pd) + pd).toFixed(1), y = v => (hi === lo ? H / 2 : H - pd - (v - lo) / (hi - lo) * (H - 2 * pd)).toFixed(1);
  const d = pts.map((q, j) => (j ? "L" : "M") + x(q[0]) + " " + y(q[1])).join(""), last = pts[pts.length - 1];
  const at = last[0] >= 1440 ? "24 h" : last[0] >= 60 ? `${Math.round(last[0] / 60)} h` : `${last[0]} min`;
  return `<div class="tip-n tip-tr" style="--pc:var(${color})"><b>First 24 hours</b><svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="base" d="M${pd} ${H - 0.5}H${W - pd}"/><path class="ln" d="${d}"/><circle cx="${x(last[0])}" cy="${y(last[1])}" r="3"/></svg><div class="tr-ax"><span>0 h</span><span>${fmtN(last[1])} at ${at}</span><span>24 h</span></div></div>`;
}
// Under the tier card on the Views hover; nothing for older posts.
function firstHoursHTML(first){
  const marks = [1, 6, 24, 48].filter(h => first && first[h] != null);
  if (!marks.length) return "";
  return `<div class="tip-n tip-fh"><b>First hours</b>${marks.map(h => `<div class="r"><span>After ${h} h</span><b class="num">${fmtN(first[h])}</b></div>`).join("")}</div>`;
}
// YouTube's skip rate isn't in its API; the server works it out from the watch curve
// (ytSkipRate in src/server/social.ts). Its limits, shown under the number on hover.
const YT_SKIP_NOTE = `<div class="tip-n"><b>Worked out, not from YouTube</b>
  <p>From the watch curve: the share still watching at 0:03, taken from 100%.</p>
  <p>Replays are taken out using the curve's start. If many people swipe in the first split second and many replay, some replays slip through and this reads a little low.</p>
  <p>Shows up 2 to 3 days after posting. Can differ from Studio's "Viewed vs swiped away".</p></div>`;
// A Short's engaged views give a stand-in skip rate until its watch curve is read: YouTube counts every
// replay as a view, so it reads high.
const YT_ENGAGED_NOTE = `<div class="tip-n"><b>Stand-in until the watch curve arrives</b>
  <p>The views YouTube didn't count as engaged, out of all views.</p>
  <p>YouTube counts every replay of a Short as a view, so on a Short people replay this reads too high. The watch curve replaces it at the next full read.</p></div>`;
const IG_SKIP_NOTE = `<div class="tip-n"><b>From Instagram</b><p>Pulled with every pull, so it can't be typed over.</p></div>`;
// The column header is printed once, at the top of the list (sticky under the toolbar), and every row's
// table lines its numbers up under it with fixed column widths. Each row keeps a header of its own for
// screen readers only. The post count moved into the Top records pop-up; the header keeps the pull time.
function postHead(n, total){
  if (PHONE.matches) return `<div class="phead phone"><span class="row pleft">${pullHTML()}</span></div>`;
  return `<div class="phead"><span class="row pleft">${pullHTML()}</span><span class="pcols" role="group" aria-label="Sort by"><span></span>${withDiv(SUM_COLS.map(([k, , i, sk, short]) => `<button type="button" class="n sorth" data-sort="${sk}" aria-pressed="${UI.pSort === sk}" aria-label="Sort by ${esc(k.toLowerCase())}">${ic(i, k, short || k)}</button>`), `<span class="pdiv" aria-hidden="true"></span>`)}</span></div>`;
}
const PCOLS = () => `<colgroup><col class="cp">${withDiv(SUM_COLS.map(c => `<col class="c-${c[3]}">`), `<col class="c-div">`)}</colgroup>`;
function statsTable(plats){
  if (PHONE.matches) return phoneStats(plats);
  const head = withDiv(SUM_COLS.map(([k]) => `<th scope="col">${esc(k)}</th>`), `<td class="pdiv" aria-hidden="true"></td>`);
  const hasTip = (x, k) => k === "ret5" ? x.ret5 != null : k === "avgpct" ? watched(x) != null : k === "views" || k === "skip" ? x.views != null || x.skip != null : x[k] != null;
  const line = ([k, x]) => `<tr><th scope="row">${pdotHTML(k, x ? "" : ": not posted there")}</th>${withDiv(SUM_COLS.map(([, f, , tk]) => `<td class="n"${x && hasTip(x, tk) ? ` data-tip="${esc(x.key)}" data-k="${tk}"` : ""}>${x ? f(x) : BLANK}</td>`), `<td class="pdiv" aria-hidden="true"></td>`)}</tr>`;
  return `<table class="ptab">${PCOLS()}<thead class="sr"><tr><th scope="col">Platform</th>${head}</tr></thead><tbody>${plats.map(line).join("")}</tbody></table>`;
}
const postStats = p => statsTable([[p.plat, p]]);
// The phone's metric table: one table per post, the seven metric icons once across the top in the
// desktop's two groups, then a 44px row per app, its logo on the left. The icon key: a tap anywhere on the
// icon row opens one card naming every icon and what its number means, through the tap cards above.
const PG_KEY = {skip:"Gone by 0:03", ret5:"Still watching at 0:05", avgpct:"How much of the video the average view watches", shares:"Shares per 100 views", views:"Times played", likes:"Likes per 100 views", comments:"Comments per 100 views"};
const PG_KEY_TIP = () => `<div class="t">What each icon means</div>` + SUM_COLS.map(([k, , i, tk]) => `<div class="pg-key"><span class="pci">${MI[i]}</span><span><b>${esc(k)}</b>${esc(PG_KEY[tk] || "")}</span></div>`).join("") + `<div class="tip-n"><p>A % by an icon means its numbers are percents.</p></div>`;
function phoneStats(plats){
  const hasTip = (x, k) => k === "ret5" ? x.ret5 != null : k === "avgpct" ? watched(x) != null : k === "views" || k === "skip" ? x.views != null || x.skip != null : x[k] != null;
  const cell = (x, [, f, , tk]) => `<span class="pc" role="cell"${hasTip(x, tk) ? ` data-tip="${esc(x.key)}" data-k="${tk}"` : ""}><span class="pcv">${f(x)}</span></span>`;
  const gap = `<span class="pg-gap" aria-hidden="true"></span>`;
  // Every column but Views is a percent: on the phone its % sign sits once by the header icon, not on each
  // number.
  const th = ([k, , i, tk]) => `<span class="pg-m" role="columnheader" aria-label="${esc(k)}${tk === "views" ? "" : ", in percent"}"><span class="pci">${MI[i]}</span>${tk === "views" ? "" : `<span class="pg-pct" aria-hidden="true">%</span>`}</span>`;
  const head = `<div class="pg-h" role="row" data-tip="" data-tip-html="${esc(PG_KEY_TIP())}"><span role="columnheader"><span class="sr">App</span></span>${withDiv(SUM_COLS.map(th), gap)}</div>`;
  const row = ([k, x]) => `<div class="pg-r" role="row"><span class="pg-app" role="rowheader">${pdotHTML(k)}</span>${withDiv(SUM_COLS.map(c => cell(x, c)), gap)}</div>`;
  return `<div class="pgrid" role="table">${head}${plats.map(row).join("")}</div>`;
}
// The badges under a post's hook. In All the platform shows in the stats table instead of a mark.
// A post is a Skip Win once it is a day old with a skip rate under 40% (typed or pulled).
// Before the day is up the number may still move, so the tag waits.
const dayOld = (p, now = Date.now()) => { const t = postTs(p); return t != null && now - t >= SKIP_WIN.hours * 3600000; };
const winTags = ps => WINS.filter(w => ps.some(x => w.won(x) && dayOld(x)))
  .map(w => `<span class="badge win" role="img" aria-label="${esc(`${w.name}: ${w.title}`)}"${tipAttr({html:`<span aria-hidden="true">🏆</span> ${esc(w.name)}`}, [["Target", w.goal], ...ps.filter(x => w.won(x) && dayOld(x)).map(x => [platName(x.plat), w.val(x)])])}>${MI[w.icon]}</span>`).join("");
// Surge: an older post taking off again. The pull works it out (viewSurge in social-parse.ts: a week or
// more old, 100+ views a day since a day ago and 3 times its usual day) and sends it as the "surge"
// column; the tag carries the numbers.
function surgeTag(ps){
  const hot = ps.filter(x => x.live && x.live.surge);
  if (!hot.length) return "";
  const t = hot.map(x => `${platName(x.plat)}: ${fmtN(x.live.surge.perDay)} views a day lately, usually ${fmtN(x.live.surge.usual)}`).join(". ");
  return `<span class="badge surge" title="${esc(t)}">${MI.surge}Surge</span>`;
}
// Deleted: a copy taken down on its app. The pull stamps it `removed` when it first finds it gone
// (vanishedPosts in social-parse.ts) and keeps its last numbers. In All the tag names the apps whose
// copies are gone; the hover card says when each was noticed.
function goneTag(ps){
  const gone = ps.filter(x => x.live && x.live.removed);
  if (!gone.length) return "";
  const word = ps.length > 1 && gone.length < ps.length ? `Deleted on ${gone.map(x => platName(x.plat)).join(" and ")}` : "Deleted";
  const when = s => { const d = new Date(s); if (isNaN(d)) return ""; const h = d.getHours(); return `${fmtDL(iso(d))}, ${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`; };
  const rows = gone.map(x => [platName(x.plat), `gone by ${when(x.live.removed)}`]);
  return `<span class="badge gone"${tipAttr("Deleted on the app, last numbers kept", rows)} aria-label="${esc(word)}">${MI.gone}${esc(word)}</span>`;
}
// Same day: the tag reads month/day plus the letter, 11/21A (the letter alone until later that day). Every
// post gets a letter for its place in its day, A for the day's first post (and for a day's only post), B
// for the second, and so on. In All it counts videos (a video on three apps is one); in TikTok, Instagram
// or YouTube, that app's posts. Deleted posts count too: they still went up that day. Its hover card holds
// the date, time and length, which no longer sit on the row.
const DAY_LONG = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MON_LONG = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const ordDay = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th","st","nd","rd"][n % 10] || "th");
function sameDayTag(p, mark, len){
  if (!p.date) return "";
  const pool = mark ? D.posts.filter(x => x.plat === p.plat) : D.posts.filter(x => vid(x)[0] === x);
  const day = pool.filter(x => x.date === p.date).sort((x, y) => (postTs(x) ?? 0) - (postTs(y) ?? 0));
  const letter = String.fromCharCode(65 + Math.max(0, day.indexOf(p)));
  const d = parseD(p.date);
  const rows = [["Date", `${DAY_LONG[d.getDay()]}, ${MON_LONG[d.getMonth()]} ${ordDay(d.getDate())}`]];
  if (p.time) rows.push(["Time", p.time]);
  if (len > 0) rows.push(["Length", `${Math.floor(Math.round(len) / 60)}:${pad(Math.round(len) % 60)}`]);
  const title = day.length > 1 ? `Post ${letter} of ${day.length} that day` : "The only post that day";
  return `<span class="badge day"${tipAttr(title, rows)} aria-label="${esc(`Post ${letter}: ${rows.map(r => r[1]).join(", ")}`)}">${MI.day}${d.getMonth() + 1}/${d.getDate()}${letter}</span>`;
}
// The tags under a post's hook: the day letter first, then platform (single-platform views), series, song,
// part, then the win tags and Claude read, then the date, time and length as plain text. The reach tier
// shows when hovering the views or skip rate instead of as a tag. In All the win tags show when any app's
// copy earned one; in TikTok, Instagram or YouTube, that post's own. The reach tier as a tag: the signal
// bars and the tier's name, after the day letter. In All it is the copy with the most views; its hover
// card lists every copy.
function tierTag(ps){
  const top = ps.filter(x => x.views != null).sort((a, b) => b.views - a.views)[0];
  const st = top && stageOf(top.views); if (!st) return "";
  const rows = ps.filter(x => x.views != null).map(x => [platName(x.plat), `${fmtN(x.views)} views, ${stageOf(x.views).label}`]);
  return `<span class="badge tier"${tipAttr(`${st.label} tier`, rows)} aria-label="${esc(`${st.label} tier`)}">${tierIco(st)}${esc(st.label)}</span>`;
}
function tagsTag(p, both){
  const ser = seriesKey(p.series || both.find(x => x.series)?.series), sn = ser ? seriesName(ser) : "";
  const fl = FLASH.get(p.key) === "series" ? " flash" : "";
  return `<button type="button" class="tagsb${fl}" data-ser="${esc(p.key)}" title="${esc(sn || "No series")}" aria-label="${esc("Series: " + (sn || "none"))}">${MI.tag}</button>`;
}
const tagsPop = btn => seriesPop(btn);
function postFlags(p, mark, len){
  const both = vid(p);
  return [
    // The facts lead as one line of gray text with dots between, no pills.
    `<span class="pmeta">${[mark ? pdotHTML(p.plat) : "", sameDayTag(p, mark, len), tierTag(mark ? [p] : both)].filter(Boolean).join('<span class="psep" aria-hidden="true">·</span>')}</span>`,
    winTags(mark ? [p] : both),
    surgeTag(mark ? [p] : both),
    goneTag(mark ? [p] : both),
  ].join("");
}
// The post's cover, copied at pull time (/api/station/thumb). Saved copies have none: an empty frame.
function postThumb(...ps){
  ps = ps.filter(Boolean);
  const p = ps.find(x => x.live && x.live.thumb), links = ps.filter(x => x.url);
  const img = p ? `<img class="pthumb" src="/api/station/thumb/${PROV[p.plat]}/${encodeURIComponent(p.id)}" alt="" loading="lazy" decoding="async">`
    : `<span class="pthumb" aria-hidden="true"></span>`;
  if (links.length > 1) return `<button type="button" class="pthumb-a" data-links="${esc(links.map(x => x.key).join(" "))}" aria-label="Open this post" title="Open on ${esc(links.map(x => platName(x.plat)).join(", ").replace(/, ([^,]*)$/, " or $1"))}">${img}</button>`;
  return links.length ? `<a class="pthumb-a" href="${esc(links[0].url)}" target="_blank" rel="noopener" title="Open on ${platName(links[0].plat)}">${img}</a>` : img;
}
function linkPop(btn){
  const ps = btn.dataset.links.split(" ").map(postByKey).filter(x => x && x.url);
  openPop(btn, `<div class="pop-l">${ps.map(x => `<a class="btn sm" href="${esc(x.url)}" target="_blank" rel="noopener" data-pop-close>${MI[PROV[x.plat]]}<span>${platName(x.plat)}</span></a>`).join("")}</div>`);
}
// A row's name for view transitions: when the sort or filter changes, the rows that
// stay slide to their new place instead of jumping (macOS list reorder).
const vtn = k => "p-" + String(k).replace(/[^\w-]/g, "_");
const rowAttrs = (key, i) => `class="post" data-key="${esc(key)}" style="--i:${i};view-transition-name:${vtn(key)}"`;
function postRow(p, i){
  return `<div ${rowAttrs(p.key, i)}>
    ${postThumb(p)}<div class="pmain">${hookHTML(p, p.hook)}<div class="pflags">${postFlags(p, true, p.length)}</div></div>
    ${postStats(p)}</div>`;
}
// All view: one row per video, a line of numbers for each app it went up on (TikTok, Instagram, YouTube,
// in that order). An app it isn't on gets no line.
function videoRow(p, i){
  const v = vid(p), on = k => v.find(x => x.plat === k) || null, lead = v[0];
  const hook = v.map(x => x.hook).find(Boolean) || "";
  const rows = ["tt", "ig", "yt"].map(k => [k, on(k)]).filter(r => r[1]);
  return `<div ${rowAttrs("v:" + p.key, i)}>
    ${postThumb(...v)}<div class="pmain">${hookHTML(lead, hook)}<div class="pflags">${postFlags(lead, false, v.map(x => x.length).find(x => x > 0))}</div></div>
    ${statsTable(rows)}</div>`;
}
// The hook is the post's title: the text on screen. Tap it to type the right one, saved on every copy of
// the video.
const PHOTO_MARK = `<span class="photom" role="img" aria-label="Photo post" title="Photo post: no skip rate">${MI.photo}</span>`;
// The hook is a span acting as a button (a real button can't wrap across lines), so the tag
// icon runs on right after its last word; Enter or Space opens it like a tap (keydown below).
// The last word and the icon never part (.hooknw), so the icon is never alone on a line or clipped.
function hookHTML(p, hook){
  const txt = String(hook || "No hook yet").trim(), cut = txt.search(/\S+$/);
  const head = txt.slice(0, cut), last = txt.slice(cut);
  const attrs = `data-hook="${esc(p.key)}" title="${esc(hook ? hook + " (click to change)" : "Type the hook")}"`;
  return `<div class="hook">${vid(p).some(isPhoto) ? PHOTO_MARK : ""}${head ? `<span class="hookb" role="button" tabindex="0" ${attrs}>${esc(head)}</span>` : ""}<span class="hooknw"><span class="hookb"${head ? "" : ' role="button" tabindex="0"'} ${attrs}>${esc(last)}</span>${tagsTag(p, vid(p))}${cardMark(p)}</span></div>`;
}
function hookPop(btn){
  const p = postByKey(btn.dataset.hook); if (!p) return;
  const v = vid(p), typed = v.map(x => x.typed && x.typed.hook).find(Boolean);
  const cur = v.map(x => x.hook).find(Boolean) || "";
  const read = v.some(x => x.hookRead);
  const from = typed ? `Typed here. Empty it to go back to ${read ? "the one read off the cover" : "the caption"}.` : read ? "Read off the cover. Fix it here if it's wrong." : "From the caption. Type the text on screen.";
  const el = openPop(btn, `<form class="pop-f hook-f" data-pop="hook" data-key="${esc(p.key)}" novalidate>
    <label class="fine muted" for="hookIn">The text on screen</label>
    <input type="text" id="hookIn" name="v" autocomplete="off" maxlength="300" value="${esc(cur)}">
    <span class="fine muted">${from}</span>
    <div class="pop-b"><button class="btn sm" type="button" data-pop-close>Cancel</button><button class="btn primary sm" type="submit">Save</button></div>
  </form>`);
  const i = el.querySelector("input"); i.focus(); i.select();
}
// What's typed on a post: its Series and the skip rate at 3 seconds, each through a small pop-up.
// "Skip rate 3s" is stored as r3 (% still watching at 0:03), so the record keeps its old shape.
const pdotHTML = (k, extra = "") => `<span class="pdot" role="img" aria-label="${platName(k)}" title="${platName(k)}${extra}">${MI[PROV[k]]}</span>`;
const postByKey = k => D.posts.find(p => p.key === k);
// What was just saved, post key to "skip" or "series": that value glows once on the next draw.
const FLASH = new Map(), FLASH_AT = new Map();
const flashSet = (k, kind) => { FLASH.set(k, kind); FLASH_AT.set(k, performance.now()); };
// Only the fields given are stored, so the pulled counts aren't frozen into the Station by a save.
async function savePosts(ps, patch, kind){
  if (!DB){ toast("Saving needs the Station login"); return false; }
  try {
    for (const p of ps){
      flashSet(p.key, kind ? kind : "r3" in patch ? "skip" : "song" in patch ? "song" : "series");
      const id = postStatId(p), at = {updatedAt: new Date().toISOString()};
      if (byId("poststats", id)) await DB.doc("poststats/" + id).update({...patch, ...at});
      else await DB.doc("poststats/" + id).set({plat:p.plat, postId:p.id || undefined, date:p.date, ...patch, ...at});
    }
    toast("Saved"); return true;
  } catch(e){ toast(errMsg(e)); return false; }
}
function closePop(){ const el = $("#pop"); if (el) el.remove(); const rb = $("#recBtn"); if (rb) rb.setAttribute("aria-expanded", "false"); }
function openPop(anchor, html, above = false){
  const ar = anchor.getBoundingClientRect(); anchor = {getBoundingClientRect: () => ar};
  closePop();
  const el = document.createElement("div"); el.id = "pop"; el.className = "pop"; el.setAttribute("role", "dialog"); el.innerHTML = html;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  const up = above ? r.top - h - 8 >= 12 : r.bottom + 8 + h > innerHeight - 12, top = up ? r.top - h - 8 : r.bottom + 8;
  el.classList.toggle("up", up);
  el.style.left = left + "px"; el.style.top = top + "px";
  return el;
}
// Every delete asks first in a small pop-up over the button pressed: Cancel or the red Delete. askDel(btn,
// "Delete this photo?", fn) runs fn only on Delete.
let ASK_FN = null;
function skipPop(btn){
  const p = postByKey(btn.dataset.skip); if (!p || skipLocked(p)) return;
  const el = openPop(btn, `<form class="pop-f" data-pop="skip" data-key="${esc(p.key)}" novalidate>
    <label class="pct"><input type="text" inputmode="decimal" autocomplete="off" name="v" maxlength="5" aria-label="${platName(p.plat)} skip rate at 3 seconds, in percent" value="${p.r3 == null ? "" : +(100 - p.r3).toFixed(2)}"><span aria-hidden="true">%</span></label>
    <div class="pop-b"><button class="btn sm" type="button" data-pop-close>Cancel</button><button class="btn primary sm" type="submit">Save</button></div>
  </form>`);
  const i = el.querySelector("input"); i.focus(); i.select();
}
function retPop(btn){
  const p = postByKey(btn.dataset.ret5); if (!p || retLocked(p)) return;
  const el = openPop(btn, `<form class="pop-f" data-pop="ret5" data-key="${esc(p.key)}" novalidate>
    <label class="pct"><input type="text" inputmode="decimal" autocomplete="off" name="v" maxlength="5" aria-label="${platName(p.plat)} still watching at 5 seconds, in percent" value="${p.ret5 == null ? "" : +(+p.ret5).toFixed(2)}"><span aria-hidden="true">%</span></label>
    <div class="pop-b"><button class="btn sm" type="button" data-pop-close>Cancel</button><button class="btn primary sm" type="submit">Save</button></div>
  </form>`);
  const i = el.querySelector("input"); i.focus(); i.select();
}
// TikTok Studio gives the avg watch time in seconds, so that is what is typed; the cell shows it as a share of the length.
function avgWatchPop(btn){
  const p = postByKey(btn.dataset.avgw); if (!p || avgLocked(p)) return;
  const el = openPop(btn, `<form class="pop-f" data-pop="avgw" data-key="${esc(p.key)}" novalidate>
    <label class="pct"><input type="text" inputmode="decimal" autocomplete="off" name="v" maxlength="5" aria-label="TikTok average watch time, in seconds" value="${p.typed && num(p.typed.avgWatch) != null ? +(+p.typed.avgWatch).toFixed(2) : ""}"><span aria-hidden="true">s</span></label>
    <div class="pop-b"><button class="btn sm" type="button" data-pop-close>Cancel</button><button class="btn primary sm" type="submit">Save</button></div>
  </form>`);
  const i = el.querySelector("input"); i.focus(); i.select();
}
function seriesPop(btn){
  const p = postByKey(btn.dataset.ser); if (!p) return;
  const cur = seriesKey(p.series);
  const opts = [...serList().map(s => [s.key, s.name]), ["", "No series"]];
  openPop(btn, `<div class="pop-m" role="menu" data-key="${esc(p.key)}">${opts.map(([v, l]) => `<button type="button" role="menuitemradio" aria-checked="${cur === v}" data-ser-pick="${esc(v)}">${seriesBadge(v)}</button>`).join("")}<button type="button" class="ser-edit" data-ser-edit>Edit series…</button></div>`);
}
// Every copy of a video carries the same series.
const withTwin = vid;
function postListHTML(){
  // The phone has no filters: every post, whatever the desktop filters say (they stay saved).
  const F = PHONE.matches ? {pPlat:"all", pSeries:"all", pSort:"new"} : UI;
  const all = F.pPlat === "all";
  // In All, a video shows once, under its first copy (TikTok, then Instagram, then YouTube).
  let list = all ? D.posts.filter(p => vid(p)[0] === p) : D.posts.filter(p => p.plat === F.pPlat);
  const total = list.length;
  const both = p => all ? vid(p) : [p];
  if (F.pSeries !== "all") list = list.filter(p => both(p).some(x => serFilterVal(x.series) === F.pSeries));
  const sum = (p, k) => { const v = both(p).map(x => x[k]).filter(v => v != null); return v.length ? v.reduce((a,b) => a+b, 0) : null; };
  const low = (p, k) => { const v = both(p).map(x => x[k]).filter(v => v != null); return v.length ? Math.min(...v) : null; };
  const high = (p, f) => { const v = both(p).map(f).filter(v => v != null); return v.length ? Math.max(...v) : null; };
  // Tapping a column header sorts by it: counts most first, the skip rate lowest first (lower is better).
  // Posts without the number go last.
  const most = k => (a, b) => (sum(b, k) ?? -1) - (sum(a, k) ?? -1);
  // Shares, comments and likes sort by their rate, pooled over the copies that have both numbers.
  const pooled = (p, k) => { const xs = both(p).filter(x => rateOf(x, k) != null); return xs.length ? xs.reduce((a, x) => a + x[k], 0) / xs.reduce((a, x) => a + x.views, 0) : null; };
  const best = k => (a, b) => (pooled(b, k) ?? -1) - (pooled(a, k) ?? -1);
  const sorters = {views:most("views"), likes:best("likes"), comments:best("comments"), shares:best("shares"),
    skip:(a,b)=>(low(a,"skip")??999)-(low(b,"skip")??999), ret5:(a,b)=>(high(b,x=>x.ret5)??-1)-(high(a,x=>x.ret5)??-1),
    avgpct:(a,b)=>(high(b,watched)??-1)-(high(a,watched)??-1)};
  // One long list, no week groups. Latest keeps D.posts' order (newest first).
  if (sorters[F.pSort]) list.sort(sorters[F.pSort]);
  if (!list.length) return !D.posts.length && liveReady()
    ? `<div class="group empty"><h3>No posts yet</h3><p class="muted">Connect your apps or a Google Sheet (SETUP.md shows how) and your posts show up here within the hour.</p></div>`
    : `<div class="group empty"><h3>No posts here</h3><p class="muted">${liveReady() ? "No posts match these filters. Pick All to see every post." : "Loading posts…"}</p></div>`;
  const t = enterAt ? performance.now() - enterAt : 0;
  const settle = !enterAt || t < 900;
  if (!enterAt) enterAt = performance.now();
  return `<div class="group plist${colsFew() ? " few" : ""}${settle ? " in" : ""}"${settle ? ` style="--t:${Math.round(t)}ms"` : ""}>${postHead(list.length, total)}${list.map(all ? videoRow : postRow).join("")}</div>`;
}
/* Top records: the best single post copy for views, skip rate (lowest) and like rate, in the pop-up
   under the Station's icon, top left of every tab. All posts, whatever the Posts filters say. Like
   rate counts only copies with 100 views or more, so a post seen by a handful of people can't top it.
   YouTube's skip rate never counts here. */
const TOP_MIN_VIEWS = 100;
function topRecords(){
  const ps = D.posts || [];
  const pick = (f, low) => { let b = null, bv = null; for (const p of ps){ const v = f(p); if (v != null && (bv == null || (low ? v < bv : v > bv))){ b = p; bv = v; } } return b && [b, bv]; };
  return [["Views", "eye", pick(p => p.views), v => fmtN(v)],
    ["Skip rate", "ff", pick(p => p.plat === "yt" ? null : p.skip, true), v => skipHTML(v, false)],
    ["Like rate", "heart", pick(p => p.views >= TOP_MIN_VIEWS ? rateOf(p, "likes") : null), v => pctHTML(v, 1)]];
}
// The number of posts, at the top of the pop-up: videos, a video on three apps counted once, and how many
// went up on each app.
function recCount(){
  const n = D.posts.filter(p => vid(p)[0] === p).length;
  const by = ["tt", "ig", "yt"].map(k => [k, D.posts.filter(p => p.plat === k).length]).filter(([, c]) => c);
  return `<span><b class="num">${n}</b> post${n === 1 ? "" : "s"}</span><span class="rec-m">${by.map(([k, c]) => `${platName(k)} ${c}`).join(" · ")}</span>`;
}
function recordsPop(btn){
  if ($("#pop .rec-f")){ closePop(); return; }
  const el = openPop(btn, `<div class="rec-f" aria-label="Top records"><div class="rec-h"><span class="rec-n">${recCount()}</span>${pullBtnHTML()}</div><h3 class="rec-t rec-t1">Top records</h3>${topRecords().map(([l, ic, hit, f]) => {
    if (!hit) return `<div class="rec"><span class="rec-k">${MI[ic]}${l}</span><b class="num none">No posts yet</b></div>`;
    const [p, v] = hit;
    return `<div class="rec"><span class="rec-k">${MI[ic]}${l}</span><b class="num">${f(v)}</b><span class="rec-p">${esc(p.hook || "Untitled")}</span><span class="rec-m">${platName(p.plat)}${p.date ? ` · ${esc(p.date)}` : ""}</span></div>`;
  }).join("")}</div>`);
  // Always under the button, its left edge on the button's.
  const r = btn.getBoundingClientRect(); el.classList.remove("up"); el.style.left = r.left + "px"; el.style.top = r.bottom + 8 + "px";
  btn.setAttribute("aria-expanded", "true");
}
function vPosts(){
  // Every series is listed, posts or not, then No series and any older label no series takes in. A kept
  // value that is none of these falls back to All.
  const opts = serFilterOpts();
  if (!opts.some(([v]) => v === UI.pSeries)) UI.pSeries = "all";
  setCols();
  if (PHONE.matches) return `${startHTML()}<section class="sec posts"><div class="row pmore-row">${moreBtn()}</div><div id="postList">${postListHTML()}</div></section>`;
  return `${startHTML()}<section class="sec posts"><div class="spread filters">
      <div class="row">${segHTML("pPlat", [["all","All"],["tt","TikTok",MI.tiktok,true],["ig","Instagram",MI.instagram,true],["yt","YouTube",MI.youtube,true]], UI.pPlat, "Platform")}
</div>
      <div class="row">${moreBtn()}${serList().length ? `<select id="fSeries" aria-label="Series">${opts.map(([v,l]) => `<option value="${esc(v)}" ${UI.pSeries===v?"selected":""}>${esc(v === "all" || v === "none" ? l : serLabel(v, l))}</option>`).join("")}</select>` : ""}<button type="button" class="btn" data-ser-edit>${serList().length ? "Edit series" : "Add series"}</button></div>
    </div>
    <div id="postList">${postListHTML()}</div></section>`;
}
// More numbers: the rest of the columns (Retention rate, Avg watched, Likes, Comments), remembered.
const moreBtn = () => `<button type="button" class="btn morebtn" data-act="moreCols" aria-pressed="${!colsFew()}">${colsFew() ? MI.plus : MI.minus}<span>${colsFew() ? "More numbers" : "Fewer numbers"}</span></button>`;

/* ---------- Start here ----------
   The loop in three steps at the top of Posts, until it is closed (UI.start). How it works, in the top
   bar, brings it back. */
function startHTML(){
  if (UI.start === "hide") return "";
  const step = (n, name, where, line, attr) => `<li><button type="button" class="start-step" ${attr}><span class="start-n" aria-hidden="true">${n}</span><span class="start-t"><b>${name}</b>${where ? ` <span class="muted">on ${where}</span>` : ""}</span><span class="start-l">${line}</span></button></li>`;
  return `<section class="group start" aria-labelledby="startT"><div class="start-h"><h2 id="startT">Start here</h2><button type="button" class="kb-ib" data-act="startClose" aria-label="Close Start here" title="Close">${MI.x}</button></div>
    <ol class="start-steps">
      ${step(1, "Plan", "CMS", "Write the hook and the script on a card.", 'data-go="cms"')}
      ${step(2, "Post", "", "Post it. Every hour the Station pulls the numbers and links the post to its card.", 'data-act="toList"')}
      ${step(3, "Learn", "Growth", "See what grew and which scripts worked.", 'data-go="growth"')}
    </ol>
    <p class="fine muted">Claude can do all of it for you through the connector: plan cards, read your numbers, sum up the month.</p></section>`;
}

/* ---------- card to post ----------
   A card names the post it became (`post`, board.ts); its other copies are found by pairing. Posts shows a
   card mark after the hook of a linked video; the card sheet shows the post's numbers. */
let CARD_AT = new Map();
function linkMap(){ CARD_AT = new Map(kbCards().filter(c => c.post && c.post !== "none").map(c => [c.post, c])); }
const cardForVid = p => vid(p).map(x => CARD_AT.get(x.key)).find(Boolean) || null;
function cardMark(p){
  const c = cardForVid(p); if (!c) return "";
  return `<button type="button" class="cardb" data-card-pop="${esc(c.id)}" title="Made from a CMS card" aria-label="${esc("Made from the CMS card " + (c.title || "Untitled"))}">${MI.card}</button>`;
}
function cardPop(btn){
  const c = kbCard(btn.dataset.cardPop); if (!c) return;
  const sec = (k, v, cls = "") => `<div class="cp-sec"><span class="cp-k">${k}</span>${v ? `<p class="${cls}">${esc(v)}</p>` : `<p class="muted">None written</p>`}</div>`;
  openPop(btn, `<div class="cardpop"><span class="fine muted">Made from this card</span><h3>${c.emoji ? `<span aria-hidden="true">${esc(c.emoji)}</span> ` : ""}${esc(c.title || "Untitled")}</h3>
    ${sec("Hook", c.hook)}${sec("Script", c.script, "cp-script")}${sec("Caption", c.caption)}
    <button class="btn primary sm" type="button" data-open-card="${esc(c.id)}">Open card</button></div>`);
}
// The numbers of the video a card links to, the way Growth counts a video (growth.ts videoNumbers).
function kbPostNums(p){
  const v = vid(p), n = videoNumbers({key:p.key, date:p.date, hook:"", series:"", copies:v.map(x => ({plat:x.plat, views:x.views, skip:x.skip, shares:x.shares}))});
  const lk = v.filter(x => x.likes != null && x.views > 0), likes = lk.length ? lk.reduce((a, x) => a + x.likes, 0) / lk.reduce((a, x) => a + x.views, 0) * 100 : null;
  const stat = (k, html) => `<span class="kb-num"><span class="kb-k">${k}</span><b>${html}</b></span>`;
  return `<div class="kb-nums">${stat("Views", n.views == null ? "–" : fmtN(n.views))}${stat("Skip rate", skipHTML(n.skip))}${stat("Shares", n.shareRate == null ? "–" : n.shareRate.toFixed(1) + " per 100")}${stat("Likes", likes == null ? "–" : likes.toFixed(1) + " per 100")}</div>`;
}
const postLabel = p => `${p.date ? fmtDL(p.date) + " · " : ""}${(vid(p).map(x => x.hook).find(Boolean) || "No hook yet").slice(0, 70)}`;
function kbPostPick(c){
  const leads = D.posts.filter(p => vid(p)[0] === p);
  const cur = c.post && c.post !== "none" ? postByKey(c.post) : null, curLead = cur ? vid(cur)[0] : null;
  const list = leads.slice(0, 60); if (curLead && !list.includes(curLead)) list.push(curLead);
  // The linked video's option carries the key the card holds, so saving another field never rewrites it.
  const opts = [opt("", "None yet: links itself by the hook once Posted", c.post), opt("none", "None", c.post),
    ...list.map(p => opt(p === curLead ? c.post : p.key, postLabel(p), c.post))];
  if (c.post && c.post !== "none" && !cur) opts.push(opt(c.post, "A post the Station no longer has", c.post));
  const pick = `<select name="post" class="kb-post" aria-label="Linked post">${opts.join("")}</select>`;
  if (!curLead) return pick;
  return `<div class="kb-postbox">${pick}${kbPostNums(curLead)}<button class="btn sm" type="button" data-open-post="${esc(curLead.key)}">Show on Posts</button></div>`;
}
// Posts, every app and series, scrolled to one video's row.
function openPost(key){
  closeDlg(); closePop();
  UI.pPlat = "all"; UI.pSeries = "all"; saveUI();
  // Straight to Posts without the hashchange redraw, which would scroll back to the top.
  if (location.hash !== "#posts") history.pushState(null, "", "#posts");
  VIEW = "posts"; tip.hide(); render();
  const row = document.querySelector(`.post[data-key="${CSS.escape("v:" + key)}"]`);
  if (row){ row.classList.add("hl"); row.scrollIntoView({block:"center"}); }
}

/* ---------- Growth ----------
   This 30 days against the 30 before, every post as a dot, the top 5 with their scripts, and what changed
   per series. The numbers come from src/server/growth.ts, the same as the MCP tool growth. */
function growthVideos(){
  return D.posts.filter(p => vid(p)[0] === p).map(p => {
    const v = vid(p), c = cardForVid(p);
    return {key:p.key, date:p.date, hook:v.map(x => x.hook).find(Boolean) || "", series:v.map(x => x.series).find(Boolean) || "",
      copies:v.map(x => ({plat:x.plat, views:x.views, skip:x.skip, shares:x.shares})), card:c ? {id:c.id, title:c.title, hook:c.hook, script:c.script} : null};
  });
}
const shortDay = s => { const d = parseD(s); return `${MON[d.getMonth()]} ${d.getDate()}`; };
function gTile(t){
  const f = v => v == null ? "–" : t.key === "posts" ? String(v) : t.key === "views" ? fmtN(v) : t.key === "skip" ? fmtP(v, 0) : v.toFixed(1);
  const was = t.before == null ? "" : `from ${f(t.before)}`;
  const word = t.change == null ? "" : t.change === "same" ? "Same" : t.change === "up" ? "Up" : "Down";
  const cls = t.better == null ? "g-same" : t.better ? "g-good" : "g-bad";
  const arrow = t.change === "up" ? "▲" : t.change === "down" ? "▼" : "";
  const judge = t.better == null ? "" : t.better ? ", better" : ", worse";
  const line = t.change == null ? `<span class="muted">${t.now == null ? "No number in the last 30 days" : "Nothing to compare with yet"}</span>`
    : `<span class="${cls}">${arrow ? `<span aria-hidden="true">${arrow}</span> ` : ""}${word} ${was}${judge}</span>`;
  return `<div class="group pad g-tile"><span class="g-k">${esc(t.label)}${t.lowerIsBetter ? ` <span class="fine muted">(lower is better)</span>` : ""}</span><span class="stat">${f(t.now)}</span><span class="g-ch">${line}</span></div>`;
}
function gChart(g){
  const pts = g.points; if (pts.length < 2) return `<p class="muted">The chart needs posts with views on at least two days.</p>`;
  const W = Math.max(280, (($("#view") && $("#view").clientWidth) || 800) - 48), H = PHONE.matches ? 220 : 280;
  const L = 48, R = 12, Tp = 14, B = 28;
  const day = s => parseD(s).getTime(), x0 = Math.min(...pts.map(p => day(p.date))), x1 = Math.max(day(g.today), ...pts.map(p => day(p.date)));
  const vs = pts.map(p => Math.max(1, p.views)), lo = Math.min(...vs), hi = Math.max(...vs), log = hi / lo > 20;
  const yv = log ? v => Math.log10(Math.max(1, v)) : v => v;
  const ylo = log ? Math.floor(Math.log10(lo)) : 0, yhi = log ? Math.ceil(Math.log10(hi)) : hi * 1.08 || 1;
  const X = t => (L + (x1 === x0 ? 0.5 : (t - x0) / (x1 - x0)) * (W - L - R)).toFixed(1);
  const Y = v => (Tp + (1 - (yv(v) - ylo) / ((yhi - ylo) || 1)) * (H - Tp - B)).toFixed(1);
  const ticks = log ? Array.from({length:yhi - ylo + 1}, (_, i) => 10 ** (ylo + i)) : [0, 1, 2, 3].map(i => hi * 1.08 * i / 3);
  const grid = ticks.map(v => `<line class="g-grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="g-ax" x="${L - 8}" y="${+Y(v) + 4}" text-anchor="end">${fmtN(v)}</text>`).join("");
  const nx = PHONE.matches ? 3 : 6, xt = Array.from({length:nx}, (_, i) => x0 + (x1 - x0) * i / (nx - 1));
  const xax = xt.map((t, i) => `<text class="g-ax" x="${X(t)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === nx - 1 ? "end" : "middle"}">${shortDay(iso(new Date(t)))}</text>`).join("");
  const band = `<rect class="g-band" x="${X(Math.max(x0, day(g.period.from)))}" y="${Tp}" width="${Math.max(0, X(x1) - X(Math.max(x0, day(g.period.from))))}" height="${H - Tp - B}"/>`;
  const line = g.median.map((m, i) => `${i ? "L" : "M"}${X(day(m.date))} ${Y(Math.max(1, m.views))}`).join("");
  const dots = pts.map(p => `<circle class="g-dot" cx="${X(day(p.date))}" cy="${Y(Math.max(1, p.views))}" r="4.5" data-tip="" data-tip-html="${esc(tip.rows(p.hook || "No hook yet", [["Posted", fmtDL(p.date)], ["Views", fmtN(p.views)]]))}"/>`).join("");
  return `<svg class="g-chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Views per post over time, with a running median line">${band}${grid}${xax}<path class="g-line" d="${line}"/>${dots}</svg>
    <div class="keys"><span class="key"><i style="background:var(--blue)"></i>A post's views (all its apps)</span><span class="key"><i style="background:var(--orange)"></i>Running median of 7 posts${log ? ", on a log scale" : ""}</span><span class="key"><i class="g-bandkey"></i>Last 30 days</span></div>`;
}
function gTopRow(t, i){
  const p = postByKey(t.key), v = p ? vid(p) : [];
  const script = t.card && t.card.script ? t.card.script.replace(/\s+/g, " ").trim() : "";
  const cardLine = t.card ? `<p class="g-script"><span class="cp-k">Script</span> ${script ? esc(script.length > 180 ? script.slice(0, 180) + "…" : script) : `<span class="muted">No script on the card</span>`}</p>
      <button type="button" class="btn plain sm" data-open-card="${esc(t.card.id)}">${MI.card}<span>Open card</span></button>`
    : `<p class="g-script muted">No card linked</p>`;
  const meta = [fmtDL(t.date), t.plats.map(k => pdotHTML(k)).join(""), t.series ? esc(t.series) : ""].filter(Boolean).join('<span class="psep" aria-hidden="true">·</span>');
  return `<li class="g-top"><span class="g-rank num">${i + 1}</span>${v.length ? postThumb(...v) : `<span class="pthumb" aria-hidden="true"></span>`}
    <div class="g-main"><p class="g-hook">${esc(t.hook || "No hook yet")}</p><p class="pmeta">${meta}</p>${cardLine}</div>
    <dl class="g-nums"><div><dt>Views</dt><dd>${t.views == null ? "–" : fmtN(t.views)}</dd></div><div><dt>Skip rate</dt><dd>${skipHTML(t.skip)}</dd></div><div><dt>Shares</dt><dd>${t.shareRate == null ? "–" : `${t.shareRate.toFixed(1)} <span class="g-per">per 100</span>`}</dd></div></dl></li>`;
}
function vGrowth(){
  const g = growthOf(growthVideos(), iso(new Date()));
  if (!g.enough) return `<section class="sec growth"><div class="group empty"><h3>Not enough posts yet</h3><p class="muted">${liveReady() ? `Growth needs at least 3 posts: connect your apps or a Google Sheet, then keep posting.` : "Loading posts…"}</p></div></section>`;
  const top = UI.gTop === "shares" ? g.top.shares : g.top.views;
  return `<section class="sec growth">
    <p class="muted g-sub">The last 30 days (${shortDay(g.period.from)} to ${shortDay(g.period.to)}) against the 30 before. A video on several apps counts once.</p>
    <div class="grid g4 g-tiles">${g.tiles.map(gTile).join("")}</div>
    <div class="group pad"><h3>Views per post</h3>${gChart(g)}</div>
    <div class="group pad"><div class="spread"><h3>Top 5, last 30 days</h3>${segHTML("gTop", [["views","By views"],["shares","By shares"]], UI.gTop, "Rank the top 5")}</div>
      ${top.length ? `<ol class="g-toplist">${top.map(gTopRow).join("")}</ol>` : `<p class="muted">No posts with ${UI.gTop === "shares" ? "shares" : "views"} in the last 30 days.</p>`}</div>
    <div class="group pad"><h3>What changed</h3>
      ${g.changes.length ? `<ul class="g-changes">${g.changes.map(c => `<li><span class="${c.change === "up" ? "g-good" : c.change === "down" ? "g-bad" : "g-same"}"><span aria-hidden="true">${c.change === "up" ? "▲" : c.change === "down" ? "▼" : "="}</span></span> ${esc(c.text)}</li>`).join("")}</ul>`
        : `<p class="muted">No series has 3 posts on both sides yet. Give your posts a series on Posts (the tag after each hook) to compare them.</p>`}
      <p class="fine muted">${esc(G_NOTE)}</p></div>
  </section>`;
}
let GROWTH_RZ = 0;
addEventListener("resize", () => { if (VIEW !== "growth") return; clearTimeout(GROWTH_RZ); GROWTH_RZ = setTimeout(() => render(), 150); });

const tipAttr = (title, rows) => ` data-tip="" data-tip-html="${esc(tip.rows(title, rows))}"`;
// The kit's series are the owner's own (config/series, src/server/series.ts): the list is
// filled when that record arrives (setSeries below) and is empty on a new Station.
const SER_DEF = [];
const KC_VAR = c => c === "gray" ? "#8e8e93" : `var(--${c})`;
function setSeries(rec){
  SER_DEF.splice(0, SER_DEF.length, ...seriesList0(rec).map(x => ({key:x.key, name:x.name, short:x.name, emoji:x.emoji, kc:x.color, color:KC_VAR(x.color)})));
}
const seriesKey = v => seriesKeyOf(SER_DEF, v);
const serList = () => SER_DEF.filter(s => !s.retired);
// Each series is shown by its emoji, in tags, pickers and filters alike.
const serEmo = s => s.emoji ? `<span class="emo" aria-hidden="true">${esc(s.emoji)}</span>` : `<i></i>`;
const serLabel = (raw, name) => { const s = serOf(seriesKey(raw)); return s ? `${s.emoji ? s.emoji + " " : ""}${name || s.short}` : (name || raw); };
const serOf = k => SER_DEF.find(s => s.key === k) || null;
const serBadge = k => { const s = serOf(k); return s ? `<span class="badge ser" style="--pc:${s.color}">${serEmo(s)}${esc(s.short)}</span>` : `<span class="badge"><i></i>No series</span>`; };
const newId = p => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
const nowISO = () => new Date().toISOString();
const dlg = () => document.getElementById("cmsDlg");

/* Face photos: a square 120px <who>.jpg per artist in src/station/faces. A missing one shows the
   initial. */
const HB_FACE = {};
document.addEventListener("error", ev => {
  const el = ev.target; if (!el || !el.matches) return;
  if (el.matches(".face img")){ HB_FACE[el.dataset.who] = ""; el.remove(); }
  else if (el.matches("#anu > img, #anu > video")) anFail(el);
}, true);
function anFail(el){ el.outerHTML = `<div class="empty"><p class="muted">This one couldn't be loaded. Try the next.</p></div>`; }
/* ---------- CMS: the board (the kit's own tab, after the class's Notion template) ----------
   A kanban: one column per stage, one card per video idea. A tap on a card opens it as a
   sheet with every field; a card is dragged between columns on a computer, or moved with
   its Status field anywhere. Records: `cards/<id>` and `config/board` (title, emoji,
   stages). The rules for both (what a field may hold, where a moved card lands) are in
   src/server/board.ts, shared with the MCP tools, which can change everything here too. */
const kbBoard = () => boardOf(S.board);
const kbCards = b => S.cards.map(c => cardOf(c, b || kbBoard()));
const kbCard = id => kbCards().find(c => c.id === id) || null;
const KB_PRI = {high:"High", medium:"Medium", low:"Low"};
const kbDate = d => d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", {month:"long", day:"numeric", year:"numeric"}) : "";
const kbPri = p => p ? `<span class="kb-pri ${p}">${KB_PRI[p]}</span>` : "";
function kbCardHTML(c){
  const sub = [c.posting ? `<span class="kb-date">${esc(kbDate(c.posting))}</span>` : "", kbPri(c.priority)].filter(Boolean).join("");
  return `<div class="kb-card" role="button" tabindex="0" draggable="true" data-kb-card="${esc(c.id)}" aria-label="${esc(c.title || "Untitled")}${c.priority ? ", " + KB_PRI[c.priority] + " priority" : ""}${c.posting ? ", posting " + esc(kbDate(c.posting)) : ""}">
    <div class="kb-ct">${c.emoji ? `<span class="kb-emo" aria-hidden="true">${esc(c.emoji)}</span>` : ""}<span class="kb-name${c.title ? "" : " ph"}">${esc(c.title || "Untitled")}</span></div>${sub ? `<div class="kb-sub">${sub}</div>` : ""}
  </div>`;
}
function kbColHTML(s, cards){
  return `<section class="kb-col kc-${esc(s.color)}" data-kb-col="${esc(s.key)}" aria-label="${esc(s.name)}, ${cards.length} card${cards.length === 1 ? "" : "s"}">
    <header class="kb-colh"><span class="kb-stage"><i></i>${esc(s.name)}</span><span class="kb-n num">${cards.length || ""}</span><button type="button" class="kb-add" data-kb-add="${esc(s.key)}" aria-label="Add a card to ${esc(s.name)}" title="Add a card">${MI.plus}</button></header>
    <div class="kb-list">${cards.map(kbCardHTML).join("")}</div>
  </section>`;
}
function vCms(){
  if (!DB) return `<div class="group banner"><p>The CMS saves to this page's database, which isn't available in this view.</p></div>`;
  const b = kbBoard(), cards = kbCards(b);
  return `<div class="kb"><div class="kb-h"><h2>${b.emoji ? `<span class="kb-bemo" aria-hidden="true">${esc(b.emoji)}</span>` : ""}${esc(b.title)}</h2><button type="button" class="btn sm" data-kb-settings>Edit board</button></div>
    ${cards.length ? "" : `<p class="muted kb-empty">No cards yet. Press + on ${esc(b.stages[0].name)} to plan your first video.</p>`}
    <div class="kb-cols">${b.stages.map(s => kbColHTML(s, inStage(cards, s.key))).join("")}</div></div>`;
}

// Every write shows at once (backend.js applies it before the round trip), so the board is
// redrawn right away; the server is only waited on for an error.
async function kbWrite(fn){
  const w = fn(); render();
  try { await w; return true; } catch(err){ toast(errMsg(err)); return false; }
}
async function kbAdd(stage){
  if (!DB) return;
  const b = kbBoard(), sibs = inStage(kbCards(b), stage), at = nowISO(), id = newId("k");
  const card = cardOf({title:"Untitled", status:stage, order:orderAt(sibs, sibs.length), createdAt:at, updatedAt:at}, b);
  if (await kbWrite(() => DB.doc("cards/" + id).set(card))) kbOpen(id, true);
}
// A card dropped into a column at `index` among that column's other cards.
function kbMove(id, stage, index){
  const b = kbBoard(), c = kbCard(id); if (!c || !DB || !b.stages.some(s => s.key === stage)) return;
  const sibs = inStage(kbCards(b), stage).filter(x => x.id !== id);
  const at = Math.max(0, Math.min(index, sibs.length));
  // Dropped back where it was: nothing to save.
  if (c.status === stage && inStage(kbCards(b), stage).findIndex(x => x.id === id) === at) return;
  kbWrite(() => DB.doc("cards/" + id).update({status:stage, order:orderAt(sibs, at), updatedAt:nowISO()}));
}
async function kbDelete(id){
  const rec = byId("cards", id); if (!rec || !DB) return;
  const {id: _, ...data} = rec;
  closeDlg();
  if (await kbWrite(() => DB.doc("cards/" + id).delete())) toast("Card deleted", {label:"Undo", fn: () => kbWrite(() => DB.doc("cards/" + id).set(data))});
}

/* The card sheet. Each field saves when it is left (the change event) and once more when
   the sheet closes, so nothing typed is lost; a value the rules refuse is said under the
   fields and the field goes back to what was saved. */
const kbField = (label, html, cls = "") => `<div class="kb-f ${cls}"><span class="kb-k">${label}</span>${html}</div>`;
const kbLink = (name, v, label) => `<span class="kb-linkrow"><input type="url" name="${name}" value="${esc(v)}" placeholder="Paste a link" aria-label="${label}" autocomplete="off">${v ? `<a class="btn sm" href="${esc(v)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}</span>`;
function kbOpen(id, fresh){
  const c = kbCard(id), b = kbBoard(); if (!c) return;
  const d = dlg();
  d.innerHTML = `<form method="dialog" class="kb-form" data-kb-form="${esc(id)}">
    <div class="dlg-h"><div class="kb-titlerow"><input class="kb-emoji" type="text" name="emoji" value="${esc(c.emoji)}" maxlength="${LIMITS.emoji}" placeholder="🙂" aria-label="Emoji" autocomplete="off"><input class="kb-title" type="text" name="title" id="dlgT" value="${esc(c.title)}" maxlength="${LIMITS.title}" placeholder="Untitled" aria-label="Title" autocomplete="off"></div><button class="btn plain" type="submit">Done</button></div>
    <div class="dlg-b">
      <div class="kb-props">
        ${kbField("Priority", `<select name="priority" aria-label="Priority">${opt("", "None", c.priority)}${Object.entries(KB_PRI).map(([k, l]) => opt(k, l, c.priority)).join("")}</select>`)}
        ${kbField("Posting", `<input type="date" name="posting" value="${esc(c.posting)}" aria-label="Posting date">`)}
        ${kbField("Status", `<select name="status" aria-label="Status">${b.stages.map(s => opt(s.key, s.name, c.status)).join("")}</select>`)}
        ${kbField("Linked post", kbPostPick(c), "top")}
        ${kbField("Notes", `<textarea name="notes" rows="3" maxlength="${LIMITS.notes}" aria-label="Notes" placeholder="The idea in a few sentences">${esc(c.notes)}</textarea>`, "top")}
        ${kbField("Assets folder", kbLink("assets", c.assets, "Assets folder link"))}
        ${kbField("Example", kbLink("example", c.example, "Example link"))}
      </div>
      <p class="kb-err" role="alert" hidden></p>
      <label class="kb-sec"><span>Hook</span><textarea name="hook" rows="2" maxlength="${LIMITS.hook}" placeholder="The words on screen in the first second">${esc(c.hook)}</textarea></label>
      <label class="kb-sec"><span>Script</span><textarea name="script" rows="8" maxlength="${LIMITS.script}">${esc(c.script)}</textarea></label>
      <label class="kb-sec"><span>Pre-production notes and needs</span><textarea name="preprod" rows="4" maxlength="${LIMITS.preprod}" placeholder="Props, people, places, shots">${esc(c.preprod)}</textarea></label>
      <label class="kb-sec"><span>Caption</span><textarea name="caption" rows="3" maxlength="${LIMITS.caption}">${esc(c.caption)}</textarea></label>
      <div class="kb-sec"><span id="kbCm">First 2 comments</span><input type="text" name="comment0" value="${esc(c.comments[0])}" maxlength="${LIMITS.comment}" aria-label="First comment" autocomplete="off"><input type="text" name="comment1" value="${esc(c.comments[1])}" maxlength="${LIMITS.comment}" aria-label="Second comment" autocomplete="off"></div>
      <div class="kb-foot" data-kb-foot><button class="btn sm kb-del" type="button" data-kb-del-ask>Delete card</button></div>
    </div></form>`;
  if (!d.open) d.showModal();
  if (fresh){ const t = d.querySelector(".kb-title"); t.focus(); t.select(); }
}
// What the sheet holds now, set against the saved card: only the fields that differ are written.
function kbSaveForm(form){
  const id = form.dataset.kbForm, c = kbCard(id); if (!c || !DB) return;
  const v = n => form.elements[n] ? form.elements[n].value : "";
  const now = {title:v("title"), emoji:v("emoji"), priority:v("priority"), posting:v("posting"), status:v("status"), notes:v("notes"), assets:v("assets"), example:v("example"), hook:v("hook"), script:v("script"), preprod:v("preprod"), caption:v("caption"), comments:[v("comment0"), v("comment1")], post:v("post")};
  const b = kbBoard(), patch = {}, err = form.querySelector(".kb-err");
  let said = "";
  for (const [k, val] of Object.entries(now)){
    const got = cardIn({[k]: val}, b);
    if (got.error){
      // An emptied title keeps the old one; anything else refused is named.
      if (k !== "title") said = got.error;
      if (form.elements[k]) form.elements[k].value = c[k];
      continue;
    }
    if (JSON.stringify(got.fields[k]) !== JSON.stringify(c[k])) patch[k] = got.fields[k];
  }
  if (err){ err.textContent = said; err.hidden = !said; }
  if (!Object.keys(patch).length) return;
  if (patch.status){ const sibs = inStage(kbCards(b), patch.status).filter(x => x.id !== id); patch.order = orderAt(sibs, sibs.length); }
  kbWrite(() => DB.doc("cards/" + id).update({...patch, updatedAt:nowISO()}));
  // A link just saved gets its Open button.
  if ("assets" in patch || "example" in patch || "post" in patch){ const at = document.activeElement && document.activeElement.name; if (dlg().open && form.isConnected) queueMicrotask(() => { if (dlg().open && dlg().querySelector(`[data-kb-form="${CSS.escape(id)}"]`)){ kbOpen(id); const f = at && dlg().querySelector(`[name="${at}"]`); if (f) f.focus(); } }); }
}

/* The board's own settings: its title, emoji and stages. Worked on as a draft and saved
   whole with Save; a stage keeps its cards by keeping its key, and the cards of a removed
   stage move to the first one. */
let KB_DRAFT = null;
function kbSettings(){
  const b = kbBoard();
  KB_DRAFT = {title:b.title, emoji:b.emoji, stages:b.stages.map(s => ({...s}))};
  kbSettingsDraw();
}
function kbSettingsRead(){
  const f = dlg().querySelector("[data-kb-board]"); if (!f || !KB_DRAFT) return;
  KB_DRAFT.title = f.elements.title.value; KB_DRAFT.emoji = f.elements.emoji.value;
  f.querySelectorAll("[data-kb-st]").forEach((row, i) => { const s = KB_DRAFT.stages[i]; if (!s) return; s.name = row.querySelector("input").value; s.color = row.querySelector("select").value; });
}
function kbSettingsDraw(focus){
  const d = dlg(), dr = KB_DRAFT, cards = kbCards();
  const kept = new Set(dr.stages.map(s => s.key).filter(Boolean));
  const lost = cards.filter(c => !kept.has(c.status)).length;
  d.innerHTML = `<form method="dialog" class="kb-form" data-kb-board>
    <div class="dlg-h"><h3 id="dlgT">Edit board</h3><button class="btn plain" type="submit" value="cancel">Cancel</button></div>
    <div class="dlg-b">
      <div class="kb-props">${kbField("Title", `<span class="kb-titlerow"><input class="kb-emoji" type="text" name="emoji" value="${esc(dr.emoji)}" maxlength="${LIMITS.emoji}" placeholder="🙂" aria-label="Board emoji" autocomplete="off"><input type="text" name="title" value="${esc(dr.title)}" maxlength="${LIMITS.boardTitle}" aria-label="Board title" autocomplete="off"></span>`)}</div>
      <div class="kb-sec"><span>Stages</span>
        <ol class="kb-stages">${dr.stages.map((s, i) => `<li data-kb-st="${i}" class="kc-${esc(s.color)}"><i class="kb-dot" aria-hidden="true"></i><input type="text" value="${esc(s.name)}" maxlength="${LIMITS.stageName}" aria-label="Stage ${i + 1} name" autocomplete="off"><select aria-label="Stage ${i + 1} color">${KB_COLORS.map(col => opt(col, col[0].toUpperCase() + col.slice(1), s.color)).join("")}</select><button type="button" class="kb-ib" data-kb-st-up="${i}" aria-label="Move ${esc(s.name || "stage")} up" ${i ? "" : "disabled"}>↑</button><button type="button" class="kb-ib" data-kb-st-down="${i}" aria-label="Move ${esc(s.name || "stage")} down" ${i < dr.stages.length - 1 ? "" : "disabled"}>↓</button><button type="button" class="kb-ib" data-kb-st-del="${i}" aria-label="Remove ${esc(s.name || "stage")}" ${dr.stages.length > 1 ? "" : "disabled"}>${MI.x}</button></li>`).join("")}</ol>
        <div><button type="button" class="btn sm" data-kb-st-add ${dr.stages.length >= LIMITS.stages ? "disabled" : ""}>${MI.plus}Add a stage</button></div>
      </div>
      ${lost ? `<p class="kb-note">${lost} card${lost === 1 ? "" : "s"} in the removed stage${lost === 1 ? "" : "s"} will move to ${esc(dr.stages[0].name || "the first stage")}.</p>` : ""}
      <p class="kb-err" role="alert" hidden></p>
      <div class="kb-foot"><span></span><button class="btn primary" type="button" data-kb-board-save>Save</button></div>
    </div></form>`;
  if (!d.open) d.showModal();
  if (focus != null){ const el = d.querySelector(focus); if (el) el.focus(); }
}
async function kbSettingsSave(){
  kbSettingsRead();
  const now = kbBoard(), got = boardIn(now, KB_DRAFT), err = dlg().querySelector(".kb-err");
  if (got.error){ err.textContent = got.error; err.hidden = false; return; }
  const b = got.board, keys = new Set(b.stages.map(s => s.key));
  const orphans = kbCards(now).filter(c => !keys.has(c.status));
  let next = inStage(kbCards(now), b.stages[0].key).reduce((m, c) => Math.max(m, c.order), -1) + 1;
  KB_DRAFT = null; closeDlg();
  await kbWrite(() => Promise.all([DB.doc("config/board").set({...b, updatedAt:nowISO()}), ...orphans.map(c => DB.doc("cards/" + c.id).update({status:b.stages[0].key, order:next++, updatedAt:nowISO()}))]));
}

/* The owner's series: their names, emojis and colors, worked on as a draft and saved whole.
   A series keeps its posts by keeping its key; the posts of a removed one go back to none. */
let SER_DRAFT = null;
function serSettings(){ SER_DRAFT = SER_DEF.map(s => ({key:s.key, name:s.name, emoji:s.emoji, color:s.kc})); serSettingsDraw(SER_DRAFT.length ? null : "add"); }
function serSettingsRead(){
  dlg().querySelectorAll("[data-ser-row]").forEach((row, i) => { const s = SER_DRAFT[i]; if (!s) return; const [emo, name] = row.querySelectorAll("input"); s.emoji = emo.value; s.name = name.value; s.color = row.querySelector("select").value; });
}
function serSettingsDraw(focus){
  if (focus === "add" && SER_DRAFT.length < SERIES_LIMITS.count){ SER_DRAFT.push({key:"", name:"", emoji:"", color:"blue"}); focus = `[data-ser-row="${SER_DRAFT.length - 1}"] input:nth-of-type(2)`; }
  const d = dlg(), gone = SER_DEF.filter(s => !SER_DRAFT.some(x => x.key === s.key)).map(s => s.key);
  const lost = gone.length ? S.poststats.filter(r => gone.includes(r.series)).length : 0;
  d.innerHTML = `<form method="dialog" class="kb-form" data-ser-form>
    <div class="dlg-h"><h3 id="dlgT">Series</h3><button class="btn plain" type="submit">Cancel</button></div>
    <div class="dlg-b">
      <p class="kb-note">Your own names for the kinds of video you post. Each post can be tagged with one.</p>
      <ol class="kb-stages ser">${SER_DRAFT.map((s, i) => `<li data-ser-row="${i}" class="kc-${esc(s.color)}"><i class="kb-dot" aria-hidden="true"></i><input class="kb-emoji" type="text" value="${esc(s.emoji)}" maxlength="${SERIES_LIMITS.emoji}" placeholder="🙂" aria-label="Series ${i + 1} emoji" autocomplete="off"><input type="text" value="${esc(s.name)}" maxlength="${SERIES_LIMITS.name}" placeholder="Name" aria-label="Series ${i + 1} name" autocomplete="off"><select aria-label="Series ${i + 1} color">${KB_COLORS.map(col => opt(col, col[0].toUpperCase() + col.slice(1), s.color)).join("")}</select><button type="button" class="kb-ib" data-ser-del="${i}" aria-label="Remove ${esc(s.name || "series")}">${MI.x}</button></li>`).join("")}</ol>
      <div><button type="button" class="btn sm" data-ser-add ${SER_DRAFT.length >= SERIES_LIMITS.count ? "disabled" : ""}>${MI.plus}Add a series</button></div>
      ${lost ? `<p class="kb-note">${lost} post${lost === 1 ? "" : "s"} in the removed series will go back to no series.</p>` : ""}
      <p class="kb-err" role="alert" hidden></p>
      <div class="kb-foot"><span></span><button class="btn primary" type="button" data-ser-save>Save</button></div>
    </div></form>`;
  if (!d.open) d.showModal();
  if (focus){ const el = d.querySelector(focus); if (el) el.focus(); }
}
async function serSettingsSave(){
  serSettingsRead();
  // A row left with no name is dropped rather than refused.
  const now = SER_DEF.map(s => ({key:s.key, name:s.name, emoji:s.emoji, color:s.kc}));
  const got = seriesIn(now, SER_DRAFT.filter(s => String(s.name).trim() || s.key).map(s => ({...(s.key ? {key:s.key} : {}), name:s.name, emoji:s.emoji, color:s.color})));
  const err = dlg().querySelector(".kb-err");
  if (got.error){ err.textContent = got.error; err.hidden = false; return; }
  const gone = now.filter(s => !got.list.some(x => x.key === s.key)).map(s => s.key);
  const clear = gone.length ? S.poststats.filter(r => gone.includes(r.series)) : [];
  SER_DRAFT = null; closeDlg();
  await kbWrite(() => Promise.all([DB.doc("config/series").set({list:got.list, updatedAt:nowISO()}), ...clear.map(r => DB.doc("poststats/" + r.id).update({series:"", updatedAt:nowISO()}))]));
}
document.addEventListener("click", ev => {
  const t = ev.target; if (!t.closest) return;
  if (t.closest("[data-ser-add]")){ serSettingsRead(); serSettingsDraw("add"); return; }
  const del = t.closest("[data-ser-del]"); if (del){ serSettingsRead(); SER_DRAFT.splice(+del.dataset.serDel, 1); serSettingsDraw(); return; }
  if (t.closest("[data-ser-save]")){ serSettingsSave(); return; }
});
document.addEventListener("change", ev => { const row = ev.target.closest && ev.target.closest("[data-ser-row]"); if (row && ev.target.tagName === "SELECT") row.className = "kc-" + ev.target.value; });

/* The board's taps, keys and drags. */
document.addEventListener("click", ev => {
  const t = ev.target; if (!t.closest) return;
  const add = t.closest("[data-kb-add]"); if (add){ kbAdd(add.dataset.kbAdd); return; }
  const card = t.closest("[data-kb-card]"); if (card){ kbOpen(card.dataset.kbCard); return; }
  if (t.closest("[data-kb-settings]")){ kbSettings(); return; }
  if (t.closest("[data-kb-del-ask]")){ const f = t.closest("[data-kb-foot]"); f.innerHTML = `<span class="kb-q">Delete this card?</span><span class="kb-qb"><button class="btn sm" type="button" data-kb-del-no>Cancel</button><button class="btn sm danger" type="button" data-kb-del-yes>Delete</button></span>`; f.querySelector("[data-kb-del-no]").focus(); return; }
  if (t.closest("[data-kb-del-no]")){ const f = t.closest("[data-kb-foot]"); f.innerHTML = `<button class="btn sm kb-del" type="button" data-kb-del-ask>Delete card</button>`; f.firstChild.focus(); return; }
  if (t.closest("[data-kb-del-yes]")){ const f = t.closest("[data-kb-form]"); if (f) kbDelete(f.dataset.kbForm); return; }
  if (t.closest("[data-kb-board-save]")){ kbSettingsSave(); return; }
  const up = t.closest("[data-kb-st-up]"), down = t.closest("[data-kb-st-down]"), del = t.closest("[data-kb-st-del]");
  if (up || down){ kbSettingsRead(); const i = +(up || down).dataset[up ? "kbStUp" : "kbStDown"], j = up ? i - 1 : i + 1, st = KB_DRAFT.stages; if (st[j]){ [st[i], st[j]] = [st[j], st[i]]; kbSettingsDraw(`[data-kb-st="${j}"] input`); } return; }
  if (del){ kbSettingsRead(); const i = +del.dataset.kbStDel; if (KB_DRAFT.stages.length > 1){ KB_DRAFT.stages.splice(i, 1); kbSettingsDraw(`[data-kb-st="${Math.min(i, KB_DRAFT.stages.length - 1)}"] input`); } return; }
  if (t.closest("[data-kb-st-add]")){ kbSettingsRead(); if (KB_DRAFT.stages.length < LIMITS.stages){ KB_DRAFT.stages.push({key:"", name:"", color:"gray"}); kbSettingsDraw(`[data-kb-st="${KB_DRAFT.stages.length - 1}"] input`); } return; }
});
document.addEventListener("change", ev => {
  const f = ev.target.closest && ev.target.closest("[data-kb-form]"); if (f){ kbSaveForm(f); return; }
  // A stage's color shows on its dot at once.
  const st = ev.target.closest && ev.target.closest("[data-kb-st]"); if (st && ev.target.tagName === "SELECT") st.className = "kc-" + ev.target.value;
});
dlg().addEventListener("close", () => { const f = dlg().querySelector("[data-kb-form]"); if (f && f.dataset.kbForm) kbSaveForm(f); KB_DRAFT = null; });
// Enter in a one-line field of the sheet saves and stays; it doesn't close the sheet.
dlg().addEventListener("keydown", ev => {
  if (ev.key !== "Enter" || ev.target.tagName !== "INPUT" || ev.target.closest("[data-ser-form]") || !ev.target.closest("[data-kb-form], [data-kb-board]")) return;
  ev.preventDefault();
  if (ev.target.closest("[data-kb-board]")) kbSettingsSave(); else ev.target.blur();
});
dlg().addEventListener("keydown", ev => {
  if (ev.key === "Enter" && ev.target.tagName === "INPUT" && ev.target.closest("[data-ser-form]")){ ev.preventDefault(); serSettingsSave(); }
});
document.addEventListener("keydown", ev => {
  const card = ev.target.closest && ev.target.closest("[data-kb-card]");
  if (card && (ev.key === "Enter" || ev.key === " ")){ ev.preventDefault(); kbOpen(card.dataset.kbCard); }
});
let KB_DRAG = null;
const kbClearDrop = () => document.querySelectorAll(".kb-col.over, .kb-card.dragging").forEach(el => el.classList.remove("over", "dragging"));
document.addEventListener("dragstart", ev => {
  const card = ev.target.closest && ev.target.closest("[data-kb-card]"); if (!card) return;
  KB_DRAG = card.dataset.kbCard;
  ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", KB_DRAG);
  card.classList.add("dragging");
});
document.addEventListener("dragover", ev => {
  const col = KB_DRAG && ev.target.closest && ev.target.closest("[data-kb-col]"); if (!col) return;
  ev.preventDefault(); ev.dataTransfer.dropEffect = "move";
  if (!col.classList.contains("over")){ document.querySelectorAll(".kb-col.over").forEach(el => el.classList.remove("over")); col.classList.add("over"); }
});
document.addEventListener("drop", ev => {
  const col = KB_DRAG && ev.target.closest && ev.target.closest("[data-kb-col]"); if (!col) return;
  ev.preventDefault();
  const id = KB_DRAG; KB_DRAG = null;
  // Its place: before the first other card whose middle is under the pointer.
  const others = [...col.querySelectorAll("[data-kb-card]")].filter(el => el.dataset.kbCard !== id);
  let index = others.findIndex(el => { const r = el.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
  if (index < 0) index = others.length;
  kbClearDrop();
  kbMove(id, col.dataset.kbCol, index);
});
document.addEventListener("dragend", () => { KB_DRAG = null; kbClearDrop(); });
const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(cur||"")===String(v)?"selected":""}>${esc(l)}</option>`;
// How it works (top bar): the loop, what the numbers mean and where to read more, in a sheet. Each step
// goes to its tab; Show Start here brings the strip back on Posts if it was closed.
function howDlg(){
  const d = dlg();
  const step = (n, name, where, line, go) => `<li><button type="button" class="start-step" ${go ? `data-go="${go}"` : 'data-act="howStart"'}><span class="start-n" aria-hidden="true">${n}</span><span class="start-t"><b>${name}</b>${where ? ` <span class="muted">on ${where}</span>` : ""}</span><span class="start-l">${line}</span></button></li>`;
  d.innerHTML = `<form method="dialog" class="kb-form how">
    <div class="dlg-h"><h3 id="dlgT">How it works</h3><button class="btn plain" type="submit">Done</button></div>
    <div class="dlg-b">
      <p>Plan a video, post it, and see what it did, in one place. Three steps, over and over:</p>
      <ol class="start-steps how-steps">
        ${step(1, "Plan", "CMS", "Each video idea is a card. Write its hook, script and caption, and move it through the stages to Posted.", "cms")}
        ${step(2, "Post", "", "Post on your apps as usual. Every hour the Station pulls the numbers, and links each Posted card to the post with its hook.", "posts")}
        ${step(3, "Learn", "Growth", "The last 30 days against the 30 before, your top 5 posts with their scripts, and which series went up.", "growth")}
      </ol>
      <h4 class="how-h">The numbers on Posts</h4>
      <dl class="how-dl">
        <dt>Skip rate</dt><dd>The share of viewers gone by 0:03. Lower is better.</dd>
        <dt>Share rate</dt><dd>Shares per 100 views.</dd>
        <dt>Views</dt><dd>Views on each app. More numbers shows the rest.</dd>
      </dl>
      <h4 class="how-h">With Claude</h4>
      <p class="muted">Claude can do all of it through the connector. Try "Add a card for a hook about finals week" or "Which scripts did best this month?"</p>
      <div class="kb-foot"><a class="btn" href="https://github.com/seraphkumar/Station4U/blob/main/docs/Station4U-Manual.pdf" target="_blank" rel="noopener">Read the manual</a><button class="btn primary" type="button" data-act="howStart">Show Start here</button></div>
    </div></form>`;
  if (!d.open) d.showModal();
}
function closeDlg(){ const el = dlg(); if (el.open) el.close(); }

/* ---------- live numbers ---------- */
const UNSUB = [];
function watchLive(){
  for (const [k, tab] of TABS){
    UNSUB.push(LIVE.watch(tab, ev => {
      if (ev.type === "data"){
        const p = payloadOf(ev.result), values = p && p.values || [];
        LV.at[k] = ev.result.cache?.storedAt || Date.now();
        // An unchanged check sends the same table again: no need to compare it cell by cell.
        if (LV.got[k] && !LV.err[k] && LV.vals && LV.vals[k] === values){ renderChrome(); return; }
        (LV.vals ??= {})[k] = values;
        const raw = JSON.stringify(values);
        if (LV.got[k] && !LV.err[k] && LV.raw[k] === raw){ renderChrome(); return; }
        LV.raw[k] = raw; LV.rows[k] = toObjects(values); LV.err[k] = null;
      }
      else {
        const c = ev.error && ev.error.code, same = LV.got[k] && LV.err[k] && LV.err[k].code === c;
        LV.err[k] = ev.error || {code:"server_error"}; LV.raw[k] = null;
        if (same){ renderChrome(); return; }
      }
      LV.got[k] = true; invalidate();
    }));
  }
}
// Records and the live numbers, both again (the "Try again" button). 304s make this cheap when nothing changed.
async function refreshAll(){
  if (UI.refreshing) return;
  UI.refreshing = true; renderChrome();
  const ok = await refresh();
  UI.refreshing = false; renderChrome();
  toast(ok ? "Up to date" : "Couldn't reach the server. Showing the last copy.");
}

/* ---------- events ---------- */
document.addEventListener("click", ev => {
  const t = ev.target;
  // Post pop-ups: skip rate and series.
  const lk = t.closest("button.pthumb-a"); if (lk){ ev.preventDefault(); linkPop(lk); return; }
  const rb = t.closest(".retb"); if (rb){ ev.preventDefault(); retPop(rb); return; }
  const ab = t.closest(".avgwb"); if (ab){ ev.preventDefault(); avgWatchPop(ab); return; }
  const sk = t.closest(".skipb"); if (sk){ ev.preventDefault(); skipPop(sk); return; }
  const hk = t.closest(".hookb"); if (hk){ ev.preventDefault(); hookPop(hk); return; }
  const cpb = t.closest("[data-card-pop]"); if (cpb){ ev.preventDefault(); cardPop(cpb); return; }
  const oc = t.closest("[data-open-card]"); if (oc){ const id = oc.dataset.openCard; closePop(); go("cms"); kbOpen(id); return; }
  const op = t.closest("[data-open-post]"); if (op){ openPost(op.dataset.openPost); return; }
  if (t.closest("[data-ask-ok]")){ const fn = ASK_FN; ASK_FN = null; closePop(); if (fn) fn(); return; }
  const tgs = t.closest(".tagsb"); if (tgs){ ev.preventDefault(); tagsPop(tgs); return; }
  const sb = t.closest(".serb"); if (sb){ ev.preventDefault(); seriesPop(sb); return; }
  const pk = t.closest("[data-ser-pick]");
  if (pk){ const p = postByKey(pk.closest(".pop-m").dataset.key), v = pk.dataset.serPick; closePop();
    if (p && v !== (seriesKey(p.series) || "")) savePosts(withTwin(p), {series:v}); return; }
  if (t.closest("[data-ser-edit]")){ closePop(); serSettings(); return; }
  if (t.closest("#recBtn")){ recordsPop(t.closest("#recBtn")); return; }
  if (t.closest("[data-pop-close]")){ setTimeout(closePop); return; }
  if ($("#pop") && !t.closest("#pop")) closePop();
  if (t === dlg()){ closeDlg(); return; }
  const goEl = t.closest("[data-go]"); if (goEl){ ev.preventDefault(); if (goEl.closest("#cmsDlg")) closeDlg(); go(goEl.dataset.go); if (goEl.closest(".how")) window.scrollTo({top:0}); return; }
  // Posts: a column header sorts by it; tapping the sorted one again goes back to newest first.
  const so = t.closest("[data-sort]"); if (so){ UI.pSort = UI.pSort === so.dataset.sort ? "new" : so.dataset.sort; saveUI(); transition(() => render(true)); return; }
  const seg = t.closest("[data-seg]"); if (seg){ UI[seg.dataset.seg] = seg.dataset.val; saveUI(); transition(() => render(true)); return; }
  const act = t.closest("[data-act]"); if (!act) return;
  const a = act.dataset.act;
  if (a === "refresh") refreshAll();
  else if (a === "pullNow") pullNow();
  else if (a === "moreCols"){ UI.pCols = colsFew() ? "more" : "few"; saveUI(); render(); }
  else if (a === "startClose"){ UI.start = "hide"; saveUI(); render(); toast("How it works, in the top bar, brings it back"); }
  else if (a === "how") howDlg();
  else if (a === "howStart"){ closeDlg(); UI.start = "show"; saveUI(); if (VIEW === "posts") render(); else go("posts"); window.scrollTo({top:0}); }
  else if (a === "toList"){ const l = $("#postList"); if (l) l.scrollIntoView({block:"start"}); }
  else if (a === "copyText"){ navigator.clipboard.writeText(act.dataset.text || "").then(() => toast("Copied"), () => toast("Couldn't copy here")); }
});
// A count's rate on hover (Posts tab). A finger has no hover: on the phone, or any touch, a tap opens the
// card under what was tapped, and a tap on the card, on the same thing again or anywhere else closes it. A
// button inside (a typed number's pop-up, the tags) still does its own job, with no card.
const byHover = ev => ev.pointerType === "mouse" && !PHONE.matches;
let TIP_AT = null, TIP_WAS = null, TIP_HOVER = true;
document.addEventListener("pointerover", ev => { if (!byHover(ev)) return; const c = ev.target.closest && ev.target.closest("[data-tip]"); if (c) tip.show(ev, cellTip(c)); });
document.addEventListener("pointermove", ev => { if (byHover(ev) && ev.target.closest && ev.target.closest("[data-tip]")) tip.move(ev); });
document.addEventListener("pointerout", ev => { if (!byHover(ev)) return; const c = ev.target.closest && ev.target.closest("[data-tip]"); if (c && !(ev.relatedTarget && c.contains(ev.relatedTarget))) tip.hide(); });
document.addEventListener("pointerdown", ev => { // capture: before viz.js closes the card on any press
  const el = document.getElementById("tip"); TIP_HOVER = byHover(ev);
  TIP_WAS = TIP_HOVER ? null : (el && !el.hidden && el.classList.contains("tap") ? TIP_AT : null); }, true);
document.addEventListener("click", ev => {
  if (!TIP_AT && !(ev.target.closest && ev.target.closest("[data-tip]"))) return;
  if (TIP_HOVER) return;
  const t = ev.target, c = t.closest && t.closest("[data-tip]"), b = t.closest && t.closest("button, a, input, select, label");
  tip.hide(); const was = TIP_WAS; TIP_AT = TIP_WAS = null;
  if (!c || (b && c.contains(b)) || c === was) return;
  const html = cellTip(c); if (html){ tip.showAt(c, html); TIP_AT = c; }
}, true);
addEventListener("scroll", () => { if (TIP_AT){ tip.hide(); TIP_AT = null; } }, {passive:true, capture:true});
document.addEventListener("change", ev => {
  const t = ev.target;
  if (t.id === "fSeries"){ UI.pSeries = t.value; saveUI(); transition(() => render(true)); return; }
});

document.addEventListener("submit", ev => {
  if (ev.target && ev.target.dataset && ev.target.dataset.pop === "hook"){
    ev.preventDefault(); const f = ev.target, p = postByKey(f.dataset.key), v = f.elements.v.value.replace(/\s+/g, " ").trim();
    closePop(); if (p) savePosts(withTwin(p), {hook:v}, "hook");
  }
  if (ev.target && ev.target.dataset && ev.target.dataset.pop === "avgw"){
    ev.preventDefault(); const f = ev.target, p = postByKey(f.dataset.key), raw = f.elements.v.value.trim(), v = Number(raw);
    if (raw && (!isFinite(v) || v <= 0 || v > 600)){ toast("Type the seconds, like 4.3"); return; }
    closePop(); if (p) savePosts([p], {avgWatch: raw === "" ? null : +v.toFixed(2)}, "avgWatch");
  }
  if (ev.target && ev.target.dataset && ev.target.dataset.pop === "ret5"){
    ev.preventDefault(); const f = ev.target, p = postByKey(f.dataset.key), raw = f.elements.v.value.trim(), v = Number(raw);
    if (raw && (!isFinite(v) || v < 0 || v > 100)){ toast("Type a percent from 0 to 100"); return; }
    closePop(); if (p) savePosts([p], {ret5: raw === "" ? null : +v.toFixed(2)}, "ret5");
  }
  if (ev.target && ev.target.dataset && ev.target.dataset.pop === "skip"){
    ev.preventDefault(); const f = ev.target, p = postByKey(f.dataset.key), raw = f.elements.v.value.trim(), v = Number(raw);
    if (raw && (!isFinite(v) || v < 0 || v > 100)){ toast("Type a percent from 0 to 100"); return; }
    closePop(); if (p) savePosts([p], {r3: raw === "" ? null : +(100 - v).toFixed(2)});
  }
});
/* Shortcuts: 1 to 3 switch views, n adds a card (CMS), ? lists them. */
document.addEventListener("keydown", ev => {
  const t = ev.target;
  if (ev.key === "Escape" && $("#pop")){ closePop(); return; }
  if ((ev.key === "Enter" || ev.key === " ") && t.classList && t.classList.contains("hookb")){ ev.preventDefault(); hookPop(t); return; }
  if (ev.metaKey || ev.ctrlKey || ev.altKey || dlg().open) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
  if (typing) return;
  const n = parseInt(ev.key, 10);
  if (n >= 1 && n <= views().length){ go(views()[n-1][0]); return; }
  if (ev.key === "n" && VIEW === "cms"){ ev.preventDefault(); kbAdd(kbBoard().stages[0].key); return; }
  if (ev.key === "?") toast(`Keys: 1 to ${views().length} switch views, n adds a card on CMS`);
});

/* ---------- boot ---------- */
const hash = (location.hash||"").replace("#","");
if (views().some(v => v[0] === hash)) VIEW = hash;
else if (hash && PHONE.matches && VIEWS.some(v => v[0] === hash)) { try { history.replaceState(null, "", "#" + HOME); } catch(e){} } // a desktop tab's address on the phone
render();
(async () => {
  // Saved records and the live numbers come from this site's own server (backend.js).
  DB = db; LIVE = liveData; BOOTED = true;
  watchLive();
  // The footer's "3 min ago" lines, and the warning when the server can't be reached.
  let wasOk = true;
  connection.onChange(st => { if (st.ok !== wasOk){ wasOk = st.ok; renderChrome(); paintPull(); } });
  setInterval(() => { if (document.visibilityState === "visible"){ renderChrome(); paintPull(); } }, 60_000);
  const need = [...COLL];
  // Only the records the numbers are built from (rebuild) redo that work; a caption, a hidden
  // line or a photo just redraws.
  const REBUILD_ON = new Set(["poststats","hookreads"]);
  const mark = k => { S.loaded.add(k); if (!S.ready && need.every(x => S.loaded.has(x))) S.ready = true; if (REBUILD_ON.has(k)) invalidate(); else queueRender(); };
  // The owner's series (src/server/series.ts); the posts are rebuilt, since their tags and the filter read it.
  DB.doc("config/series").onSnapshot(s => { setSeries(s.exists ? s.data() : null); invalidate(); }, () => {});
  // The CMS board's title, emoji and stages (src/server/board.ts); none saved means the template.
  DB.doc("config/board").onSnapshot(s => { S.board = s.exists ? s.data() : null; queueRender(); }, () => {});
  // Connections and the run log only show in the footer, so they touch nothing else.
  // Which apps are connected and whether a Sheet is read decide which cells can be typed, so the posts are rebuilt.
  LIVE.onSources(src => { S.sources = src; invalidate(); renderChrome(); paintPull(); });
  // Back from connecting an account (src/server/social.ts sends ?connected=...).
  const connected = new URLSearchParams(location.search).get("connected");
  if (connected){
    const appName = p => PLAT_NAME[PLAT_OF[p]] || p;
    toast(/failed/.test(connected) ? `Connecting ${appName(connected.replace("-failed",""))} didn't work. Try again.` : `${appName(connected)} connected`);
    try { history.replaceState(null, "", location.pathname + location.hash); } catch(e){}
  }
  for (const c of COLL){
    DB.collection(c).onSnapshot(snap => { S[c] = snap.docs.map(d => ({id:d.id, ...d.data()})); mark(c); }, err => { mark(c); if (err?.code === "signed_out") toast("Signed out. Reload the page to sign in again."); else toast("Couldn't load your saved data. Reload to try again."); });
  }
  setTimeout(() => { if (!S.ready){ S.ready = true; queueRender(); } }, 8000);
  render();
})();
})();
