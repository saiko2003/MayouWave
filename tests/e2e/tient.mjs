/** Ce qui dépasse de la forme du widget, ou se chevauche : la liste doit être vide pour chaque apparence et chaque format. */
export const fits = (w) => w.evaluate(() => {
  const card = document.querySelector('.w'), k = card.getBoundingClientRect(), z = k.width / card.offsetWidth, r = Math.min(parseFloat(getComputedStyle(card).borderTopLeftRadius) * z || 0, k.width / 2, k.height / 2), cut = card.classList.contains('s-gaming'), out = [], seen = [];
  const inside = (x, y) => { const X = x - k.left, Y = y - k.top; if (X < -0.6 || Y < -0.6 || X > k.width + 0.6 || Y > k.height + 0.6) return false; const dx = Math.max(r - X, X - (k.width - r), 0), dy = Math.max(r - Y, Y - (k.height - r), 0); return cut ? dx + dy <= r + 1 : Math.hypot(dx, dy) <= r + 1; };
  const alpha = (e) => { let a = 1; for (let p = e; p && p !== card; p = p.parentElement) a *= Number(getComputedStyle(p).opacity); return a; }, name = (e) => `${e.className?.baseVal ?? e.className ?? ''}`.split(' ').slice(0, 2).join('.') || e.tagName, sat = card.querySelector('.sat');
  for (const e of card.querySelectorAll('button, .line, time, .cov, .bar, small, .film, .pane li')) {
    if (e.closest('.out, .engr, .p-queue') && !e.matches('.p-queue')) continue; const q = e.getBoundingClientRect(); if (!q.width || !q.height || alpha(e) < 0.05) continue; const label = `${name(e)}${e.getAttribute('aria-label') ? `(${e.getAttribute('aria-label')})` : ''}`;
    const round = e.matches('.cov.rd, .wplay'), t = Math.min(4, q.height / 4) * 1, pts = round ? [[q.left + 1, q.top + q.height / 2], [q.right - 1, q.top + q.height / 2], [q.left + q.width / 2, q.top + 1], [q.left + q.width / 2, q.bottom - 1]] : [[q.left + t, q.top + t], [q.right - t, q.top + t], [q.left + t, q.bottom - t], [q.right - t, q.bottom - t]];
    if (!sat?.contains(e) && !pts.every(([x, y]) => inside(x, y))) out.push(`dépasse : ${label} ${Math.round(q.left - k.left)},${Math.round(q.top - k.top)} ${Math.round(q.width)}×${Math.round(q.height)}`);
    if (e.matches('button, .line, time, .bar, .film, small')) seen.push([label, q, e]);
  }
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) { const [a, p, ea] = seen[i], [b, q, eb] = seen[j]; if (ea.contains(eb) || eb.contains(ea)) continue; if ((ea.closest('.tools') && eb.closest('.ttl, .cap-t')) || (eb.closest('.tools') && ea.closest('.ttl, .cap-t'))) continue; if (ea.closest('.out') || eb.closest('.out')) continue; const x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (x > 2.5 && y > 3.5) out.push(`se chevauchent : ${a} / ${b} (${Math.round(x)}×${Math.round(y)})`); }
  return out;
});
