/* Scoring and routing. No page code here, so it can be tested on its own. */
const Engine = (() => {
  const BASE = { living_street: 8, residential: 7, service: 6, unclassified: 6, road: 5, tertiary: 5, secondary: 4, primary: 3, trunk: 1 };
  const LABEL = { residential: 'Quiet side street', living_street: 'Very calm street', service: 'Service road or alley', unclassified: 'Minor road',
    tertiary: 'Collector street', secondary: 'Busy street', primary: 'Major street', trunk: 'Highway' };
  const set = s => new Set(s.split(' '));
  const SKIP = set('construction proposed steps corridor elevator platform motorway motorway_link raceway bus_guideway escape razed abandoned');
  const YES = set('yes designated permissive official'), NO = set('no private use_sidepath dismount');
  const OFF = set('cycleway path footway pedestrian bridleway track'), SMOOTH = set('compacted fine_gravel paving_stones');
  const ROUGH = set('cobblestone sett unhewn_cobblestone gravel unpaved ground dirt grass sand mud pebblestone wood metal metal_grid');
  const CAPS = { Fullerton: 3, Ashland: 3 };
  const num = v => { const n = parseFloat(v); return Number.isNaN(n) ? null : n; };
  const RANK = { track: 4, buffered: 3, lane: 2, shared: 1, none: 0 };

  function lane(t) {
    const kind = side => {
      const k = side ? 'cycleway:' + side : 'cycleway', v = t[k];
      if (['track', 'opposite_track', 'separate'].includes(v)) return 'track';
      if (v === 'lane' || v === 'opposite_lane') {
        if (!['no', 'none', 'solid_line', 'dashed_line'].includes(t[k + ':separation'] ?? 'no')) return 'track';
        return (t[k + ':buffer'] ?? 'no') !== 'no' ? 'buffered' : 'lane';
      }
      return ['shared_lane', 'share_busway', 'shoulder', 'opposite_share_busway'].includes(v) ? 'shared' : 'none';
    };
    const top = a => a.reduce((x, y) => RANK[y] > RANK[x] ? y : x);
    const l = kind('left'), r = kind('right'), whole = top([kind(''), kind('both')]), best = top([whole, l, r]);
    return [best, t.oneway !== 'yes' && RANK[best] >= 2 && RANK[whole] < RANK[best] && Math.min(RANK[l], RANK[r]) < 2];
  }

  /* [score, reasons], or null when bikes can't use it. */
  function score(t) {
    let hw = t.highway; const name = t.name || '', bike = t.bicycle;
    if (!hw || SKIP.has(hw) || t.area === 'yes' || NO.has(bike)) return null;
    if (NO.has(t.access) && !YES.has(bike)) return null;
    const link = hw.endsWith('_link'); hw = hw.replace(/_link$/, '');
    if (hw === 'trunk' && (name.includes('Lake Shore Drive') || link || t.motorroad === 'yes')) return null;
    if (t.footway === 'sidewalk' && !YES.has(bike)) return null;
    const why = [], off = OFF.has(hw); let s;
    if (hw === 'cycleway') {
      if (t.is_sidepath === 'yes' || t.cycleway === 'track' || (/Bikeway|Street|Avenue|Road|Boulevard|Parkway/.test(name) && !/Trail|Path|Greenway/.test(name))) { s = 8; why.push('Protected bike lane beside a street'); }
      else if (t.footway === 'crossing' || t.cycleway === 'crossing') { s = 8; why.push('Bike crossing'); }
      else { s = 10; why.push('Dedicated bike trail'); }
    } else if (off && bike === 'designated') { s = 10; why.push('Trail meant for bikes'); }
    else if (off && YES.has(bike)) { s = 9; why.push('Path that allows bikes'); }
    else if (hw === 'path') { s = 8; why.push('Off-street path'); }
    else if (off) { s = 4; why.push('Footpath: walk your bike'); }
    else {
      if (!(hw in BASE)) return null;
      s = BASE[hw]; why.push(LABEL[hw] || 'Road');
      if (['alley', 'parking_aisle', 'driveway'].includes(t.service)) s -= 2;
      const [k, one] = lane(t);
      if (k === 'track') { s = s >= 7 ? 9 : 8; why.push('Protected bike lane'); }
      else if (k === 'buffered') { s = Math.max(Math.min(s + 2, 8), 6); why.push('Buffered bike lane'); }
      else if (k === 'lane') { s = s >= 7 || s <= 3 ? Math.max(Math.min(s + 2, 8), 5) : 6; why.push('Painted bike lane'); }
      else if (k === 'shared') why.push('Shared lane markings only');
      if (one) { s--; why.push('Lane on one side only'); }
      if (t.bicycle_road === 'yes' || t.cyclestreet === 'yes') { s = Math.max(s, 9); why.push('Bike-priority street'); }
      let mph = num(t.maxspeed); if (mph && !t.maxspeed.includes('mph')) mph *= .621;
      const lanes = num(t.lanes);
      if (k !== 'track') {
        if (mph && mph >= 35) { s -= 2; why.push(`Fast traffic (${Math.round(mph)} mph)`); }
        else if (mph && mph <= 20 && hw !== 'service') { s++; why.push(`Slow traffic (${Math.round(mph)} mph)`); }
        if (lanes && lanes >= 4) { s--; why.push(`${lanes} car lanes`); }
      }
      if (name.startsWith('Lower ') || name.includes('Lower Wacker')) { s = Math.min(s, 2); why.push('Lower-level street'); }
      s = Math.min(s, 9);
    }
    const f = t.surface || '';
    if (f === 'metal' || f === 'metal_grid' || ((t.bridge ?? 'no') !== 'no' && f.includes('metal'))) { s -= 2; why.push('Metal grate deck, slick when wet'); }
    else if (ROUGH.has(f)) { s -= 2; why.push(`Rough surface (${f.replaceAll('_', ' ')})`); }
    else if (SMOOTH.has(f) && off) { s--; why.push(`Not fully smooth (${f.replaceAll('_', ' ')})`); }
    if (!off) for (const c in CAPS) if (name.includes(c) && s > CAPS[c]) { s = CAPS[c]; why.push('Capped by hand'); }
    return [Math.max(1, Math.min(10, s)), why];
  }

  /* 1 = both ways, 2 = forward only, 3 = backward only */
  function direction(t) {
    if (t.oneway === '-1') return t['oneway:bicycle'] === 'no' ? 1 : 3;
    if (t.oneway !== 'yes' && t.junction !== 'roundabout') return 1;
    if (t['oneway:bicycle'] === 'no') return 1;
    for (const k of ['cycleway', 'cycleway:left', 'cycleway:right', 'cycleway:both'])
      if (/^opposite/.test(t[k] || '') || ['no', '-1'].includes(t[k + ':oneway'])) return 1;
    return 2;
  }

  const plain = s => s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([\da-f]+));/gi, (m, n, d, x) => d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n]);

  /* Read an OpenStreetMap file (XML or Overpass JSON) into roads and background shapes. */
  function parse(text) {
    const at = new Map(), ways = [];
    if (/^\s*\{/.test(text)) {
      const j = JSON.parse(text);
      if (j.bikemap) { // streets.json, made by tools/bike_streets.py
        for (let i = 0; i < j.points.length; i += 2) at.set(i / 2, [j.points[i] / 1e6, j.points[i + 1] / 1e6]);
        ways.push(...j.ways);
      }
      for (const e of j.elements || []) {
        if (e.type === 'node') at.set(e.id, [e.lat, e.lon]);
        else if (e.type === 'way') ways.push([e.id, e.nodes, e.tags || {}]);
      }
    } else {
      const attr = (s, k) => (s.match(new RegExp(`\\b${k}=(?:"([^"]*)"|'([^']*)')`)) || []).slice(1).find(x => x !== undefined);
      for (const m of text.matchAll(/<node\b([^>]*)>/g)) at.set(+attr(m[1], 'id'), [+attr(m[1], 'lat'), +attr(m[1], 'lon')]);
      for (const m of text.matchAll(/<way\b([^>]*)>([\s\S]*?)<\/way>/g)) {
        const tags = {};
        for (const t of m[2].matchAll(/<tag\b([^>]*)>/g)) tags[plain(attr(t[1], 'k'))] = plain(attr(t[1], 'v'));
        ways.push([+attr(m[1], 'id'), [...m[2].matchAll(/<nd\b[^>]*ref=["'](\d+)/g)].map(r => +r[1]), tags]);
      }
    }
    const roads = [], parks = [], water = [];
    for (const [id, refs, t] of ways) {
      const ok = refs.filter(r => at.has(r)), c = ok.map(r => at.get(r));
      if (c.length < 2) continue;
      if (t.leisure === 'park') parks.push(c);
      else if (t.waterway) water.push(c);
      const r = score(t);
      if (r) roads.push({ id, n: t.name || '', s: r[0], w: r[1], l: t.layer || '0', d: direction(t), foot: r[1][0].startsWith('Footpath') ? 1 : 0, minor: t.highway === 'service' || r[1][0].startsWith('Footpath'), r: ok, c });
    }
    return { roads, parks, water };
  }

  const KY = 110540, KX = 111320 * Math.cos(41.91 * Math.PI / 180);
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * KY, (a[1] - b[1]) * KX);

  /* Same avoid-this-much numbers as the GraphHopper version. 0 = never. */
  const weight = (s, min, strict) => s >= min ? 1 - .03 * (10 - s) : strict ? 0 : min - s <= 2 ? .15 : .04;

  function graph(roads) {
    const index = new Map(), pts = [], A = [], B = [], W = [], L = [];
    const node = (key, p) => { let i = index.get(key); if (i === undefined) { i = pts.length; index.set(key, i); pts.push(p); } return i; };
    roads.forEach((r, w) => {
      for (let i = 1; i < r.c.length; i++) {
        const a = r.c[i - 1], b = r.c[i], len = dist(a, b), n = Math.max(1, Math.ceil(len / 40)); // short pieces, so starts land mid-block
        let from = node(r.r[i - 1], a);
        for (let k = 1; k <= n; k++) {
          let to;
          if (k === n) to = node(r.r[i], b);
          else { to = pts.length; pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
          A.push(from); B.push(to); W.push(w); L.push(len / n); from = to;
        }
      }
    });
    const N = pts.length, M = A.length, head = new Int32Array(N).fill(-1), next = new Int32Array(2 * M);
    for (let e = 0; e < M; e++) { next[2 * e] = head[A[e]]; head[A[e]] = 2 * e; next[2 * e + 1] = head[B[e]]; head[B[e]] = 2 * e + 1; }
    // Keep to the main connected network, so taps don't snap onto stray bits.
    const group = new Int32Array(N).fill(-1), sizes = [];
    for (let s = 0; s < N; s++) if (group[s] < 0) {
      const g = sizes.length, stack = [s]; let size = 0; group[s] = g;
      while (stack.length) { const u = stack.pop(); size++; for (let h = head[u]; h >= 0; h = next[h]) { const v = h & 1 ? A[h >> 1] : B[h >> 1]; if (group[v] < 0) { group[v] = g; stack.push(v); } } }
      sizes.push(size);
    }
    let main = 0; sizes.forEach((s, i) => { if (s > sizes[main]) main = i; });
    return { roads, pts, A, B, W, L, head, next, group, main };
  }

  /* Strict mode: find the connected set of good-enough roads that comes closest to both ends. */
  function strictEnds(g, from, to, min) {
    const N = g.pts.length, seen = new Uint8Array(N); let best = null;
    for (let s = 0; s < N; s++) {
      if (seen[s]) continue;
      const stack = [s]; let a = -1, b = -1, da = 400, db = 400, size = 0; seen[s] = 1;
      while (stack.length) {
        const u = stack.pop(); size++;
        const x = dist(g.pts[u], from), y = dist(g.pts[u], to);
        if (x < da) { da = x; a = u; } if (y < db) { db = y; b = u; }
        for (let h = g.head[u]; h >= 0; h = g.next[h]) { const e = h >> 1; if (g.roads[g.W[e]].s < min) continue; const v = h & 1 ? g.A[e] : g.B[e]; if (!seen[v]) { seen[v] = 1; stack.push(v); } }
      }
      if (size > 1 && a >= 0 && b >= 0 && (!best || da + db < best[2])) best = [a, b, da + db, da, db];
    }
    return best;
  }

  function snap(g, p, min, strict) {
    let best = -1, d = 400;
    for (let i = 0; i < g.pts.length; i++) {
      if (g.group[i] !== g.main) continue;
      const x = dist(g.pts[i], p); if (x >= d) continue;
      let ok = !strict;
      for (let h = g.head[i]; h >= 0 && !ok; h = g.next[h]) ok = g.roads[g.W[h >> 1]].s >= min;
      if (ok) { d = x; best = i; }
    }
    return best;
  }

  /* A* search. Cost is travel time divided by how much we like the road. */
  function route(g, from, to, min, strict) {
    let s = snap(g, from, min, strict), t = snap(g, to, min, strict), gap = 0;
    if (strict && s >= 0 && t >= 0) { const b = strictEnds(g, from, to, min); if (b) { [s, t] = b; gap = Math.max(b[3], b[4]); } }
    if (s < 0 || t < 0) return { error: strict ? "There's no road that good near your start or end. Turn off strict mode or lower the minimum." : 'Your start or end is too far from a road on this map.' };
    if (s === t) return { error: 'Your start and end are the same spot. Pick another one.' };
    const FAST = 5, WALK = 1.4, cost = new Float64Array(g.pts.length).fill(Infinity), via = new Int32Array(g.pts.length).fill(-1), done = new Uint8Array(g.pts.length);
    const goal = g.pts[t], heap = [], keys = [];
    const push = (v, k) => { let i = heap.length; heap.push(v); keys.push(k); while (i) { const p = (i - 1) >> 1; if (keys[p] <= k) break; heap[i] = heap[p]; keys[i] = keys[p]; i = p; } heap[i] = v; keys[i] = k; };
    const pop = () => { const top = heap[0], v = heap.pop(), k = keys.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && keys[c + 1] < keys[c]) c++; if (keys[c] >= k) break; heap[i] = heap[c]; keys[i] = keys[c]; i = c; } heap[i] = v; keys[i] = k; } return top; };
    cost[s] = 0; push(s, 0);
    while (heap.length) {
      const u = pop(); if (done[u]) continue; done[u] = 1; if (u === t) break;
      for (let h = g.head[u]; h >= 0; h = g.next[h]) {
        const e = h >> 1, back = h & 1, r = g.roads[g.W[e]];
        if ((r.d === 2 && back) || (r.d === 3 && !back)) continue;
        const w = weight(r.s, min, strict); if (!w) continue;
        const v = back ? g.A[e] : g.B[e], c = cost[u] + g.L[e] / (r.foot ? WALK : FAST) / w;
        if (c < cost[v]) { cost[v] = c; via[v] = h; push(v, c + dist(g.pts[v], goal) / FAST); }
      }
    }
    if (!done[t]) return { error: strict ? 'No route stays above that minimum. Turn off strict mode or lower the minimum.' : 'No legal bike route connects those points.' };
    const hops = []; for (let v = t; v !== s;) { const h = via[v]; hops.push(h); v = h & 1 ? g.B[h >> 1] : g.A[h >> 1]; } hops.reverse();
    const parts = []; let metres = 0, seconds = 0, good = 0;
    for (const h of hops) {
      const e = h >> 1, r = g.roads[g.W[e]], a = g.pts[h & 1 ? g.B[e] : g.A[e]], b = g.pts[h & 1 ? g.A[e] : g.B[e]];
      let p = parts.at(-1);
      if (!p || p.s !== r.s || p.n !== r.n) parts.push(p = { s: r.s, n: r.n, w: r.w[0], m: 0, c: [a] });
      p.c.push(b); p.m += g.L[e]; metres += g.L[e]; seconds += g.L[e] / (r.foot ? WALK : FAST); if (r.s >= min) good += g.L[e];
    }
    const worst = Math.min(...parts.map(p => p.s));
    return { parts, gap, metres, seconds, cost: cost[t], good: good / metres, worst, worstMetres: parts.filter(p => p.s === worst).reduce((x, p) => x + p.m, 0) };
  }
  return { score, direction, parse, graph, route, dist, KX, KY };
})();
if (typeof module !== 'undefined') module.exports = Engine;
