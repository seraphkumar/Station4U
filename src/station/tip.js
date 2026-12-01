/* The hover card (`tip`): shown next to the pointer on a computer, under what was tapped on a phone. */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

/* ---------- tooltip ---------- */
const tipEl = () => document.getElementById("tip");
export const tip = {
  show(ev, html){ const t = tipEl(); if (!t) return; t.innerHTML = html; t.hidden = false; tip.move(ev); },
  move(ev){ const t = tipEl(); if (!t || t.hidden) return;
    const r = t.getBoundingClientRect(); let x = ev.clientX + 14, y = ev.clientY + 14;
    if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14;
    t.style.left = x + "px"; t.style.top = y + "px"; },
  // Tapped: the card sits under what was tapped, inside the screen, and takes taps itself (.tap) so a tap
  // on it closes it instead of reaching the row underneath.
  showAt(el, html){ const t = tipEl(); if (!t) return; t.innerHTML = html; t.hidden = false; t.classList.add("tap");
    const a = el.getBoundingClientRect(), r = t.getBoundingClientRect();
    const x = Math.max(8, Math.min(a.left + a.width / 2 - r.width / 2, innerWidth - r.width - 8));
    let y = a.bottom + 8; if (y + r.height > innerHeight - 8) y = Math.max(8, a.top - r.height - 8);
    t.style.left = x + "px"; t.style.top = y + "px"; },
  hide(){ const t = tipEl(); if (t){ t.hidden = true; t.classList.remove("tap"); } },
  rows(title, rows){ return `<div class="t">${title && title.html != null ? title.html : esc(title)}</div>` + rows.map(([k, v, color]) => `<div class="r"><span>${color ? `<i style="--pc:${color}"></i>` : ""}${esc(k)}</span><b class="num">${esc(v)}</b></div>`).join(""); },
};
document.addEventListener("pointerdown", () => tip.hide());
