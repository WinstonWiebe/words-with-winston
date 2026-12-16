// Hand-built SVG charts with hover tooltips. No libraries.
import { money, moneyShort, esc } from './lib.js';

const niceMax = (v) => {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
};

function tooltipFor(container) {
  let tip = container.querySelector('.tooltip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'tooltip'; tip.hidden = true; container.appendChild(tip); }
  return tip;
}

// series: [{ name, color, points: [[x, y]...], dashed }]; x = day of month.
export function lineChart(el, { series, xMax, xLabel = (x) => x, height = 220, mark, xTicks }) {
  const W = el.clientWidth || 600, H = height;
  const pad = { l: 52, r: 14, t: 12, b: 26 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const yMax = niceMax(Math.max(1, ...series.flatMap((s) => s.points.map((p) => p[1]))));
  const x = (v) => pad.l + ((v - 1) / Math.max(1, xMax - 1)) * iw;
  const y = (v) => pad.t + ih - (v / yMax) * ih;
  const ticks = [0, yMax / 4, yMax / 2, (3 * yMax) / 4, yMax];
  const xt = xTicks || [1, 5, 10, 15, 20, 25, xMax].filter((v, i, a) => v <= xMax && a.indexOf(v) === i && !(v !== xMax && xMax - v < 3));
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending by day">`;
  for (const t of ticks) svg += `<line class="${t === 0 ? 'baseline' : 'gridline'}" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="tick-label" x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end">${moneyShort(t)}</text>`;
  for (const t of xt) svg += `<text class="tick-label" x="${x(t)}" y="${H - 6}" text-anchor="middle">${esc(xLabel(t))}</text>`;
  if (mark) svg += `<line x1="${x(mark)}" x2="${x(mark)}" y1="${pad.t}" y2="${pad.t + ih}" stroke="#b8913f" stroke-width="1" stroke-dasharray="3 3"/>`;
  for (const s of series) {
    if (!s.points.length) continue;
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
    if (s.fill) svg += `<path d="${d}L${x(s.points.at(-1)[0])},${y(0)}L${x(s.points[0][0])},${y(0)}Z" fill="${s.color}" opacity=".08"/>`;
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 4"' : ''}/>`;
    const last = s.points.at(-1);
    if (!s.dashed) svg += `<circle cx="${x(last[0])}" cy="${y(last[1])}" r="4" fill="${s.color}" stroke="#fff" stroke-width="2"/>`;
  }
  svg += `<line class="xhair" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ih}" stroke="#13233a" stroke-width="1" opacity="0"/>`;
  svg += `<rect class="hit" x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}"/></svg>`;
  el.innerHTML = svg;
  el.classList.add('chart');
  const tip = tooltipFor(el);
  const hit = el.querySelector('.hit'), xh = el.querySelector('.xhair');
  const move = (ev) => {
    const r = el.querySelector('svg').getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const day = Math.max(1, Math.min(xMax, Math.round(1 + ((px - pad.l) / iw) * (xMax - 1))));
    xh.setAttribute('x1', x(day)); xh.setAttribute('x2', x(day)); xh.setAttribute('opacity', '.35');
    const rows = series.map((s) => {
      const p = s.points.find((q) => q[0] === day);
      return p ? `<div class="tt-row"><i style="background:${s.color}"></i>${esc(s.name)}: <b>${money(p[1], { whole: true })}</b></div>` : '';
    }).join('');
    if (!rows) { tip.hidden = true; return; }
    tip.innerHTML = `<div class="tt-title">${esc(xLabel(day, true))}</div>${rows}`;
    tip.hidden = false;
    tip.style.left = `${(x(day) / W) * r.width}px`;
    tip.style.top = `${pad.t / H * r.height + 8}px`;
  };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerleave', () => { tip.hidden = true; xh.setAttribute('opacity', '0'); });
}

// groups: [{ label, values: [cents per series] }], series: [{ name, color }]
export function barChart(el, { groups, series, height = 220 }) {
  const W = el.clientWidth || 600, H = height;
  const pad = { l: 52, r: 8, t: 12, b: 26 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const yMax = niceMax(Math.max(1, ...groups.flatMap((g) => g.values)));
  const y = (v) => pad.t + ih - (Math.max(0, v) / yMax) * ih;
  const gw = iw / groups.length;
  const gap = 2;
  const bw = Math.min(28, (gw * 0.62 - gap * (series.length - 1)) / series.length);
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Income and spending by month">`;
  for (const t of [0, yMax / 4, yMax / 2, (3 * yMax) / 4, yMax]) {
    svg += `<line class="${t === 0 ? 'baseline' : 'gridline'}" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="tick-label" x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end">${moneyShort(t)}</text>`;
  }
  groups.forEach((g, gi) => {
    const cx = pad.l + gw * gi + gw / 2;
    const total = bw * series.length + gap * (series.length - 1);
    g.values.forEach((v, si) => {
      const bx = cx - total / 2 + si * (bw + gap);
      const top = y(v), h = Math.max(0, y(0) - top);
      if (h > 0) {
        const r = Math.min(4, h, bw / 2);
        svg += `<path d="M${bx},${y(0)}V${top + r}Q${bx},${top} ${bx + r},${top}H${bx + bw - r}Q${bx + bw},${top} ${bx + bw},${top + r}V${y(0)}Z" fill="${series[si].color}"/>`;
      }
    });
    svg += `<text class="tick-label" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(g.label)}</text>`;
    svg += `<rect class="hit" data-g="${gi}" x="${pad.l + gw * gi}" y="${pad.t}" width="${gw}" height="${ih}" style="cursor:default"/>`;
  });
  svg += '</svg>';
  el.innerHTML = svg;
  el.classList.add('chart');
  const tip = tooltipFor(el);
  el.querySelectorAll('.hit').forEach((h) => {
    h.addEventListener('pointerenter', () => {
      const g = groups[Number(h.dataset.g)];
      const r = el.querySelector('svg').getBoundingClientRect();
      tip.innerHTML = `<div class="tt-title">${esc(g.title || g.label)}</div>` + series.map((s, i) =>
        `<div class="tt-row"><i style="background:${s.color}"></i>${esc(s.name)}: <b>${money(g.values[i], { whole: true })}</b></div>`).join('') +
        (g.note ? `<div class="tt-row" style="opacity:.8">${esc(g.note)}</div>` : '');
      tip.hidden = false;
      const gi = Number(h.dataset.g);
      tip.style.left = `${((pad.l + gw * gi + gw / 2) / W) * r.width}px`;
      tip.style.top = `${(y(Math.max(...g.values)) / H) * r.height}px`;
    });
    h.addEventListener('pointerleave', () => { tip.hidden = true; });
  });
}
