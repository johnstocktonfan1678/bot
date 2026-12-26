{
const $ = i => document.getElementById(i);
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const LIGHT = ['#8f1d14', '#b5341c', '#c9531a', '#b9691a', '#94741a', '#66782e', '#2f7d5c', '#1c7d78', '#17709a', '#0a5590'];
const DARK = ['#c93a2c', '#d14c30', '#cf5f27', '#c0721f', '#9c7f22', '#718838', '#388c69', '#218b86', '#1f83b4', '#2a78c4'];
const css = v => getComputedStyle(document.body).getPropertyValue(v);
let dark = false, INK = {};
const color = s => (dark ? DARK : LIGHT)[s - 1];
const HOME = { A: [41.9247, -87.6553], B: [41.8819, -87.6278] }; // DePaul to the Loop
const ASK = '[out:xml][timeout:180];(way["highway"]["highway"!~"^(motorway|motorway_link|steps|construction|proposed|corridor|elevator)$"]["footway"!="sidewalk"](41.862,-87.705,41.960,-87.595);way["leisure"="park"](41.862,-87.705,41.960,-87.595);way["waterway"="river"](41.862,-87.705,41.960,-87.595););out body;>;out skel qt;';
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

let saved = {};
try { saved = JSON.parse(localStorage.getItem('bikemap') || '{}'); } catch {}
const state = { min: saved.min || 7, strict: !!saved.strict, ends: saved.ends || { ...HOME }, fixes: saved.fixes || {} };
const keep = () => { try { localStorage.setItem('bikemap', JSON.stringify(state)); } catch {} };

/* The street file stays in this browser. */
const store = (mode, run) => new Promise((ok, bad) => {
  const o = indexedDB.open('bikemap', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('f');
  o.onerror = () => bad(o.error);
  o.onsuccess = () => { const q = run(o.result.transaction('f', mode).objectStore('f')); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); };
});

let data, net, trip, picked, paths, labels = [];
const view = { x: 0, y: 0, k: .05 }; // metres from the origin at screen centre, pixels per metre
const O = [41.911, -87.645], X = p => (p[1] - O[1]) * Engine.KX, Y = p => (O[0] - p[0]) * Engine.KY;
const cv = $('map'), g = cv.getContext('2d');
let W = 0, H = 0;

function trace(path, c) { c.forEach((p, i) => i ? path.lineTo(X(p), Y(p)) : path.moveTo(X(p), Y(p))); return path; }
function shapes() {
  paths = { s: Array.from({ length: 11 }, () => new Path2D()), m: Array.from({ length: 11 }, () => new Path2D()), park: new Path2D(), water: new Path2D() };
  for (const r of data.roads) trace(paths[r.minor ? 'm' : 's'][r.s], r.c);
  for (const c of data.parks) trace(paths.park, c);
  for (const c of data.water) trace(paths.water, c);
  labels = data.roads.filter(r => r.n).map(r => {
    let m = 0, best; for (let i = 1; i < r.c.length; i++) { const d = Engine.dist(r.c[i - 1], r.c[i]); if (d > m) { m = d; best = i; } }
    const a = r.c[best - 1], b = r.c[best]; let t = Math.atan2(Y(b) - Y(a), X(b) - X(a)); if (t > Math.PI / 2 || t <= -Math.PI / 2) t += Math.PI;
    return { n: r.n.replace(/^(North|South|East|West) /, '').replace(/ (Street|Avenue)$/, ''), x: (X(a) + X(b)) / 2, y: (Y(a) + Y(b)) / 2, t, big: /Busy|Major|Collector|trail|Trail/.test(r.w[0]) };
  }).sort((a, b) => b.big - a.big);
}
let queued = false;
const draw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } };
function paint() {
  if (!data || !W) return;
  const q = devicePixelRatio || 1, k = view.k, line = (p, c, w, a = 1) => { g.strokeStyle = c; g.lineWidth = w / k; g.globalAlpha = a; g.stroke(p); };
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = INK.land; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(q * k, 0, 0, q * k, q * (W / 2 - view.x * k), q * (H / 2 - view.y * k));
  g.lineCap = g.lineJoin = 'round';
  g.fillStyle = INK.park; g.fill(paths.park);
  line(paths.water, INK.water, Math.max(3, 60 * k));
  const base = Math.max(1, Math.min(5, k * 14));
  if (k > .22) for (let s = 1; s <= 10; s++) line(paths.m[s], color(s), base * .4, s < state.min ? .3 : .6); // alleys and footpaths, close up only
  for (let s = 1; s <= 10; s++) s < state.min ? line(paths.s[s], color(s), base * .5, trip ? .25 : .4) : line(paths.s[s], color(s), base, trip ? .5 : .95);
  if (picked) line(trace(new Path2D(), picked.r.c), INK.ink, base + 6, .9), line(trace(new Path2D(), picked.r.c), color(picked.r.s), base + 2);
  if (trip) { for (const p of trip.parts) line(trace(new Path2D(), p.c), INK.ink, 10); for (const p of trip.parts) line(trace(new Path2D(), p.c), color(p.s), 6); }
  g.setTransform(q, 0, 0, q, 0, 0); g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'middle';
  const sx = x => (x - view.x) * k + W / 2, sy = y => (y - view.y) * k + H / 2;
  if (k > .06) {
    g.font = '600 13px Overpass, sans-serif'; g.lineWidth = 4; g.strokeStyle = INK.land; g.fillStyle = INK.ink;
    const used = [], names = {};
    for (const l of labels) {
      if (!l.big && k < .28) break;
      const x = sx(l.x), y = sy(l.y); if (x < 20 || y < 10 || x > W - 20 || y > H - 10) continue;
      if (used.length > 45) break;
      if (used.some(u => Math.abs(u[0] - x) < 74 && Math.abs(u[1] - y) < 44) || (names[l.n] || []).some(u => Math.hypot(u[0] - x, u[1] - y) < 260)) continue;
      used.push([x, y]); (names[l.n] ||= []).push([x, y]);
      g.save(); g.translate(x, y); g.rotate(l.t); g.strokeText(l.n, 0, 0); g.fillText(l.n, 0, 0); g.restore();
    }
  }
  if (me) { g.beginPath(); g.arc(sx(X(me)), sy(Y(me)), 9, 0, 7); g.fillStyle = '#1a73e8'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
  for (const n of ['A', 'B']) if (state.ends[n]) {
    const x = sx(X(state.ends[n])), y = sy(Y(state.ends[n]));
    g.beginPath(); g.arc(x, y, 14, 0, 7); g.fillStyle = INK.ink; g.fill(); g.lineWidth = 2; g.strokeStyle = INK.bg; g.stroke();
    g.fillStyle = INK.bg; g.font = '800 15px Overpass, sans-serif'; g.fillText(n, x, y + 1);
  }
}
function theme() {
  const c = document.createElement('i'); document.body.append(c);
  for (const n of ['land', 'park', 'water', 'ink', 'bg']) { c.style.color = `var(--${n})`; INK[n] = getComputedStyle(c).color; }
  c.remove();
  dark = +(INK.bg.match(/[\d.]+/) || [255])[0] < 100 && !/color\(/.test(INK.bg);
  $('scale').replaceChildren(...LIGHT.map((_, i) => { const b = el('i'); b.style.background = color(i + 1); return b; }));
  const say = { 10: 'Lakefront Trail', 8: 'Dearborn protected lane', 7: 'Quiet Lincoln Park side streets', 6: 'Wells, painted lane', 4: 'Halsted or Clark with no lane', 3: 'Fullerton and Ashland', 1: 'Highway' };
  $('ramp').replaceChildren(...[10, 8, 7, 6, 4, 3, 1].map(s => { const d = el('div', {}, el('b', { textContent: s }), say[s]); d.style.background = color(s); return d; }));
  draw();
}
function size() {
  const r = $('view').getBoundingClientRect(), q = devicePixelRatio || 1; if (!r.width) return;
  W = r.width; H = r.height; cv.width = W * q; cv.height = H * q; paint();
}
const sizer = new ResizeObserver(size); sizer.observe($('view'));
function fit(list) {
  size();
  const xs = list.map(X), ys = list.map(Y), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
  view.x = (a + b) / 2; view.y = (c + d) / 2; view.k = Math.min(1, Math.max(.02, Math.min((W - 60) / (b - a || 1), (H - 110) / (d - c || 1)))); view.y -= 25 / view.k; draw(); // leave room for the button on top
}
function zoom(f, px = W / 2, py = H / 2) {
  const k = Math.max(.02, Math.min(4, view.k * f)), x = view.x + (px - W / 2) / view.k, y = view.y + (py - H / 2) / view.k;
  view.k = k; view.x = x - (px - W / 2) / k; view.y = y - (py - H / 2) / k; draw();
}
$('zin').onclick = () => zoom(1.7); $('zout').onclick = () => zoom(1 / 1.7);
const touch = new Map(); let moved = 0;
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); if (!touch.size) moved = 0; touch.set(e.pointerId, [e.offsetX, e.offsetY]); };
cv.onpointermove = e => {
  const was = touch.get(e.pointerId); if (!was) return; const now = [e.offsetX, e.offsetY], other = [...touch].find(([i]) => i !== e.pointerId)?.[1];
  moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
  if (other) { moved = 99; const half = p => [(p[0] + other[0]) / 2, (p[1] + other[1]) / 2], a = half(was), b = half(now);
    view.x -= (b[0] - a[0]) / view.k; view.y -= (b[1] - a[1]) / view.k; zoom(Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), ...b);
  } else if (moved > 6) { view.x -= (now[0] - was[0]) / view.k; view.y -= (now[1] - was[1]) / view.k; draw(); }
  touch.set(e.pointerId, now);
};
cv.onpointerup = e => { const was = touch.delete(e.pointerId); if (was && !touch.size && moved <= 6) tap(e.offsetX, e.offsetY); };
cv.onpointercancel = e => touch.delete(e.pointerId);
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY / 400), e.offsetX, e.offsetY); }, { passive: false });

function tap(px, py) {
  const x = view.x + (px - W / 2) / view.k, y = view.y + (py - H / 2) / view.k, reach = 20 / view.k, hits = [];
  for (const r of data.roads) {
    if (r.minor && view.k <= .22) continue;
    let d = Infinity, spot, turn;
    for (let i = 1; i < r.c.length; i++) {
      const ax = X(r.c[i - 1]), ay = Y(r.c[i - 1]), dx = X(r.c[i]) - ax, dy = Y(r.c[i]) - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), qx = ax + t * dx, qy = ay + t * dy, q = Math.hypot(qx - x, qy - y);
      if (q < d) { d = q; spot = [qx, qy]; turn = Math.atan2(dx, -dy) * 180 / Math.PI; }
    }
    if (d < reach) hits.push({ r, d, at: [O[0] - spot[1] / Engine.KY, O[1] + spot[0] / Engine.KX], turn });
  }
  const far0 = h => h.d + (h.r.minor ? 12 : 0); hits.sort((a, b) => far0(a) - far0(b)); // streets win over crosswalks and alleys
  const seen = new Set(), close = hits.filter(h => Math.abs(h.d - hits[0].d) < 12 && !seen.has(h.r.n + h.r.l) && seen.add(h.r.n + h.r.l)).slice(0, 3);
  show(close, 0, [O[0] - y / Engine.KY, O[1] + x / Engine.KX]);
}
function show(hits, n, point) {
  const h = picked = hits[n], card = $('card'); card.replaceChildren();
  if (h) {
    const b = el('div', { className: 'badge', textContent: h.r.s }); b.style.background = color(h.r.s);
    const own = h.r.id in state.fixes;
    card.append(el('div', { className: 'row' }, b, el('div', { className: 'grow' }, el('h2', { textContent: h.r.n || 'Unnamed path' }), el('p', { className: 'mute', textContent: h.r.w.join(' · ') + (own ? ' · Your score' : '') }))));
    if (hits.length > 1) card.append(el('div', { className: 'acts' }, ...hits.flatMap((o, i) => i === n ? [] : [el('button', { textContent: `${o.r.n || 'Unnamed path'} (${o.r.s})`, onclick: () => show(hits, i, point) })])));
    const rate = d => { const s = Math.max(1, Math.min(10, h.r.s + d)); if (s === h.r.s) return; h.r.s = s; if (s === h.r.auto) delete state.fixes[h.r.id]; else state.fixes[h.r.id] = s; keep(); shapes(); show(hits, n, point); go(false); };
    const see = el('a', { className: 'btn', textContent: 'Street View', target: '_blank', rel: 'noopener', href: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${h.at.map(v => v.toFixed(6))}&heading=${Math.round(h.turn)}` });
    card.append(el('div', { className: 'acts' }, el('button', { className: 'step', textContent: '−', ariaLabel: 'Lower this score', onclick: () => rate(-1) }), el('button', { className: 'step', textContent: '+', ariaLabel: 'Raise this score', onclick: () => rate(1) }), see));
  } else card.append(el('p', { className: 'mute', textContent: 'No road right here.' }));
  const at = h ? h.at : point, end = n => { state.ends[n] = at; picked = null; keep(); hint(); go(true); };
  card.append(el('div', { className: 'acts' }, el('button', { textContent: 'Start here', onclick: () => end('A') }), el('button', { className: 'main', textContent: 'End here', onclick: () => end('B') })));
  $('panel').scrollTop = 0; draw();
}
const hint = () => $('card').replaceChildren(el('p', { className: 'mute', textContent: 'Tap a road to see its score, change it, or start and end there.' }));
const far = m => m < 160 ? `${Math.max(10, Math.round(m * 3.281 / 10) * 10)} ft` : `${(m / 1609.34).toFixed(1)} mi`;
function go(move) {
  const r = Engine.route(net, state.ends.A, state.ends.B, state.min, state.strict), box = $('result');
  trip = r.error ? null : r;
  if (r.error) box.replaceChildren(el('p', { textContent: r.error }));
  else {
    const open = box.querySelector('details')?.open, steps = [];
    for (const p of r.parts) { const n = p.n || p.w, l = steps.at(-1); if (l && l.n === n) { l.m += p.m; l.s = Math.min(l.s, p.s); } else steps.push({ n, m: p.m, s: p.s }); }
    box.replaceChildren(el('h2', { textContent: `${far(r.metres)}, about ${Math.max(1, Math.round(r.seconds / 60))} min` }),
      el('p', { className: 'mute', textContent: r.worst >= state.min ? `The whole route is ${state.min} or better.` : `${Math.min(99, Math.floor(r.good * 100))}% is ${state.min} or better. The worst part is a ${r.worst}, for ${far(r.worstMetres)}.` }),
      r.gap > 60 ? el('p', { className: 'mute', textContent: `The nearest road that good is ${far(r.gap)} from your start or end, so walk or ride that bit with care.` }) : '',
      el('details', { open: !!open }, el('summary', { textContent: 'Street by street' }), el('ul', { id: 'steps' }, ...steps.map(s => { const b = el('b', { textContent: s.s }); b.style.background = color(s.s); return el('li', {}, b, el('span', { className: 'grow', textContent: s.n }), el('span', { className: 'mute', textContent: far(s.m) })); }))));
    if (move) requestAnimationFrame(() => fit(r.parts.flatMap(p => p.c)));
  }
  draw();
}
$('min').value = state.min; $('minv').textContent = state.min; $('strict').checked = state.strict;
let timer;
$('min').oninput = () => { state.min = +$('min').value; $('minv').textContent = state.min; draw(); clearTimeout(timer); timer = setTimeout(() => { keep(); go(false); }, 120); };
$('strict').onchange = () => { state.strict = $('strict').checked; keep(); go(false); };

function open(text) {
  if (!/<osm|"elements"|"bikemap"/.test(text.slice(0, 2000))) throw new Error('not a street file');
  if (/<remark>|"remark"/.test(text) || (!/^\s*\{/.test(text) && !/<\/osm>\s*$/.test(text.slice(-200)))) throw new Error('cut short');
  const d = Engine.parse(text);
  if (!d.roads.length) throw new Error('no streets');
  for (const r of d.roads) { r.auto = r.s; if (r.id in state.fixes) r.s = state.fixes[r.id]; }
  data = d; net = Engine.graph(d.roads); picked = null; shapes();
  $('setup').hidden = true; $('app').hidden = false; size(); hint(); go(true);
}
/* Our own copy, refreshed monthly by a GitHub job. */
async function ours() {
  const r = await fetch('streets.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('status ' + r.status);
  const text = await r.text(); if (!text.startsWith('{"bikemap"')) throw new Error('not streets'); // offline fallback can be a page
  return text;
}
const save = async text => { await store('readwrite', s => s.put(text, 'osm')); try { localStorage.setItem('bikemap-got', Date.now()); } catch {} };
/* Once a week, quietly pick up newer streets for the next time the app opens. */
async function freshen() {
  try { if (Date.now() - (localStorage.getItem('bikemap-got') || 0) > 7 * 864e5) await save(await ours()); } catch (e) { console.warn(e); }
}
/* Backup: fetch the streets from OpenStreetMap's free servers, trying each a few times because they get busy.
   POST, so the shared offline cache in sw.js leaves it alone; the copy we keep is the one in store(). */
let loading = false;
async function grab(url) {
  const stop = new AbortController(); let idle = setTimeout(() => stop.abort(), 90000);
  try {
    const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: ASK }), signal: stop.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    const read = r.body.getReader(), bits = []; let n = 0;
    for (;;) {
      const { done, value } = await read.read(); if (done) break;
      clearTimeout(idle); idle = setTimeout(() => stop.abort(), 30000);
      bits.push(value); n += value.length; $('msg').textContent = `Getting Chicago's streets… ${(n / 1e6).toFixed(1)} MB`;
    }
    return await new Blob(bits).text();
  } finally { clearTimeout(idle); }
}
async function load() {
  if (loading) return; loading = true;
  $('app').hidden = true; $('setup').hidden = false; $('retry').hidden = true; $('bar').hidden = false; $('back').hidden = !data;
  $('msg').textContent = "Getting Chicago's streets…";
  for (let i = -1; i < SERVERS.length * 2; i++) {
    try {
      const text = i < 0 ? await ours() : await grab(SERVERS[i % SERVERS.length]);
      $('msg').textContent = 'Scoring every road…'; await new Promise(r => setTimeout(r, 50));
      open(text); loading = false;
      try { await save(text); } catch (e) { console.warn(e); }
      return;
    } catch (e) {
      console.warn(i, e);
      if (navigator.onLine === false) break;
      if (i < 0) continue;
      $('msg').textContent = 'That map server is busy. Trying another…'; await new Promise(r => setTimeout(r, 2500));
    }
  }
  loading = false; $('bar').hidden = true; $('retry').hidden = false;
  $('msg').textContent = navigator.onLine === false ? "You're offline. Connect once to get the streets." : 'The free map servers are all busy right now. Give it a minute, then try again.';
}
$('retry').onclick = $('again').onclick = load;

/* Your location: the first fix sets the start, then the dot follows you. */
let me = null, watch = null;
$('me').onclick = () => {
  if (!navigator.geolocation) return say("This phone won't share its location.");
  let first = true; if (watch !== null) navigator.geolocation.clearWatch(watch);
  $('me').textContent = 'Finding you…';
  watch = navigator.geolocation.watchPosition(p => {
    me = [p.coords.latitude, p.coords.longitude]; $('me').textContent = 'Start from my location';
    if (first) { first = false;
      if (me[0] > 41.862 && me[0] < 41.96 && me[1] > -87.705 && me[1] < -87.595) { state.ends.A = me; keep(); go(true); }
      else say("You're outside this map, so I kept your old start.");
    }
    draw();
  }, e => { $('me').textContent = 'Start from my location'; if (first) say(e.code === 1 ? 'Location is off for this app. Turn it on in Settings to start from where you are.' : "Couldn't find your location. Try again outside."); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
};
const say = t => { $('card').replaceChildren(el('p', { textContent: t })); $('panel').scrollTop = 0; };
$('back').onclick = () => { $('setup').hidden = true; $('app').hidden = false; size(); };
theme();
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme);
const themer = new MutationObserver(theme); themer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
document.fonts?.ready.then(draw);
(async () => { try { const t = await store('readonly', s => s.get('osm')); if (t) { open(t); freshen(); return; } } catch (e) { console.warn(e); } load(); })();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => {});
}
}
