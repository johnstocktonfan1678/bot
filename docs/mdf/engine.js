/* TrainMDF engine: river hand ranking, percentiles and MDF threshold.
   Cards are ints 0..51: rank = c >> 2 (0 = deuce .. 12 = ace), suit = c & 3.
   Works in the browser (window.MDF) and in Node (module.exports). */
(function (root) {
  "use strict";
  var RANKS = "23456789TJQKA";
  var SUITS = "shdc";
  var NAMES = ["Twos", "Threes", "Fours", "Fives", "Sixes", "Sevens", "Eights", "Nines", "Tens", "Jacks", "Queens", "Kings", "Aces"];
  var ONE = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"];
  var CATS = ["High card", "Pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush"];
  var B = 13; // base for packing tie-break ranks

  function cardStr(c) { return RANKS[c >> 2] + SUITS[c & 3]; }
  function parseCard(s) { return RANKS.indexOf(s[0].toUpperCase()) * 4 + SUITS.indexOf(s[1].toLowerCase()); }

  // Score a 5-card hand: larger is better. score = cat * 13^5 + tie-break ranks packed base 13.
  function pack(cat, ks) {
    var v = cat;
    for (var i = 0; i < 5; i++) v = v * B + (ks[i] || 0);
    return v;
  }
  function score5(a, b, c, d, e) {
    var r = [a >> 2, b >> 2, c >> 2, d >> 2, e >> 2];
    var flush = (a & 3) === (b & 3) && (a & 3) === (c & 3) && (a & 3) === (d & 3) && (a & 3) === (e & 3);
    var cnt = new Array(13).fill(0);
    for (var i = 0; i < 5; i++) cnt[r[i]]++;
    // groups sorted by count desc, then rank desc
    var g = [];
    for (var k = 12; k >= 0; k--) if (cnt[k]) g.push([cnt[k], k]);
    g.sort(function (x, y) { return y[0] - x[0] || y[1] - x[1]; });
    var straightTop = -1;
    if (g.length === 5) {
      if (g[0][1] - g[4][1] === 4) straightTop = g[0][1];
      else if (g[0][1] === 12 && g[1][1] === 3) straightTop = 3; // wheel A-2-3-4-5, top is the five
    }
    var ks = g.map(function (x) { return x[1]; });
    if (straightTop >= 0 && flush) return pack(8, [straightTop]);
    if (g[0][0] === 4) return pack(7, ks);
    if (g[0][0] === 3 && g[1][0] === 2) return pack(6, ks);
    if (flush) return pack(5, ks);
    if (straightTop >= 0) return pack(4, [straightTop]);
    if (g[0][0] === 3) return pack(3, ks);
    if (g[0][0] === 2 && g[1][0] === 2) return pack(2, ks);
    if (g[0][0] === 2) return pack(1, ks);
    return pack(0, ks);
  }
  // Best five of seven (21 subsets).
  function score7(cs) {
    var best = -1;
    for (var i = 0; i < 7; i++) for (var j = i + 1; j < 7; j++) {
      var h = [];
      for (var k = 0; k < 7; k++) if (k !== i && k !== j) h.push(cs[k]);
      var s = score5(h[0], h[1], h[2], h[3], h[4]);
      if (s > best) best = s;
    }
    return best;
  }
  function unpack(s) {
    var ks = [];
    for (var i = 0; i < 5; i++) { ks.unshift(s % B); s = Math.floor(s / B); }
    return { cat: s, ks: ks };
  }
  function rk(i) { return RANKS[i] === "T" ? "10" : RANKS[i]; }
  // Full description, kickers included.
  function describe(s) {
    var u = unpack(s), k = u.ks;
    switch (u.cat) {
      case 8: return k[0] === 12 ? "Royal flush" : ONE[k[0]] + "-high straight flush";
      case 7: return "Quad " + NAMES[k[0]].toLowerCase() + ", " + rk(k[1]) + " kicker";
      case 6: return NAMES[k[0]] + " full of " + NAMES[k[1]].toLowerCase();
      case 5: return "Flush, " + k.map(rk).join("-");
      case 4: return ONE[k[0]] + "-high straight";
      case 3: return "Trip " + NAMES[k[0]].toLowerCase() + ", " + rk(k[1]) + "-" + rk(k[2]) + " kickers";
      case 2: return NAMES[k[0]] + " and " + NAMES[k[1]].toLowerCase() + ", " + rk(k[2]) + " kicker";
      case 1: return "Pair of " + NAMES[k[0]].toLowerCase() + ", " + rk(k[1]) + "-" + rk(k[2]) + "-" + rk(k[3]);
      default: return ONE[k[0]] + " high, " + k.slice(1).map(rk).join("-");
    }
  }
  // Coarse group for the strength ladder (no kickers).
  function groupOf(s) {
    var u = unpack(s), k = u.ks, cat = u.cat, name;
    switch (cat) {
      case 8: name = k[0] === 12 ? "Royal flush" : ONE[k[0]] + "-high straight flush"; break;
      case 7: name = "Quad " + NAMES[k[0]].toLowerCase(); break;
      case 6: name = NAMES[k[0]] + " full of " + NAMES[k[1]].toLowerCase(); break;
      case 5: name = ONE[k[0]] + "-high flush"; break;
      case 4: name = ONE[k[0]] + "-high straight"; break;
      case 3: name = "Trip " + NAMES[k[0]].toLowerCase(); break;
      case 2: name = NAMES[k[0]] + " and " + NAMES[k[1]].toLowerCase(); break;
      case 1: name = "Pair of " + NAMES[k[0]].toLowerCase(); break;
      default: name = ONE[k[0]] + " high";
    }
    var key = cat >= 6 || cat === 2 ? cat * 169 + k[0] * 13 + k[1] : cat * 169 + k[0] * 13;
    return { key: key, name: name, cat: cat };
  }
  // 13x13 chart label: row/col use ace-first order.
  function classOf(c1, c2) {
    var a = c1 >> 2, b = c2 >> 2;
    if (a < b) { var t = a; a = b; b = t; }
    if (a === b) return RANKS[a] + RANKS[b];
    return RANKS[a] + RANKS[b] + ((c1 & 3) === (c2 & 3) ? "s" : "o");
  }

  function mdf(pot, bet) { return pot / (pot + bet); }

  /* Rank the combos in a range on a river board.
     weightOf(hi, lo) gives each combo's weight in the range (0..1); omit it for every two-card hand.
     Counts below are weighted. pct: 100 = best hand in the range, 0 = worst; equal hands share a value.
     It is the weight strictly worse, scaled so the top tie group sits at 100. */
  function analyze(board, pot, bet, weightOf) {
    var used = {};
    board.forEach(function (c) { used[c] = 1; });
    var combos = [];
    for (var i = 0; i < 52; i++) if (!used[i]) for (var j = i + 1; j < 52; j++) if (!used[j]) {
      var w = weightOf ? weightOf(j, i) : 1;
      if (!(w > 0)) continue;
      combos.push({ c1: j, c2: i, w: w, score: score7(board.concat([i, j])), cls: classOf(i, j) });
    }
    combos.sort(function (x, y) { return y.score - x.score; });
    var N = 0;
    var tiers = [];
    combos.forEach(function (c) {
      var t = tiers[tiers.length - 1];
      if (!t || t.score !== c.score) { t = { score: c.score, combos: [], above: N, count: 0 }; tiers.push(t); }
      t.combos.push(c); t.count += c.w; N += c.w;
    });
    var eps = 1e-9 * Math.max(1, N);
    var topTie = tiers.length ? tiers[0].count : 0;
    tiers.forEach(function (t) {
      t.n = t.combos.length;
      t.worse = Math.max(0, N - t.above - t.count);
      t.pct = N - topTie < eps ? 100 : 100 * t.worse / (N - topTie); // everyone chops: all 100
      t.desc = describe(t.score);
      t.combos.forEach(function (c) { c.tier = t; });
    });
    // MDF: defend the strongest mdf*N of the range. The tier that straddles the line calls part of the time.
    var m = mdf(pot, bet), need = m * N, thr = null;
    tiers.forEach(function (t) {
      if (t.above + t.count <= need + eps) t.defend = 1;
      else if (t.above >= need - eps) t.defend = 0;
      else t.defend = (need - t.above) / t.count;
      if (t.defend > 0) thr = t;
    });
    // ladder groups
    var groups = [], gmap = {};
    tiers.forEach(function (t) {
      var g = groupOf(t.score);
      var G = gmap[g.key];
      if (!G) { G = gmap[g.key] = { name: g.name, cat: g.cat, count: 0, defendCombos: 0, top: t.pct, bottom: t.pct, tiers: [] }; groups.push(G); }
      G.count += t.count; G.defendCombos += t.defend * t.count; G.bottom = t.pct; G.tiers.push(t);
    });
    // per chart cell
    var cells = {};
    combos.forEach(function (c) {
      var x = cells[c.cls] || (cells[c.cls] = { cls: c.cls, combos: [], weight: 0, defendCombos: 0 });
      x.combos.push(c); x.weight += c.w; x.defendCombos += c.w * c.tier.defend;
    });
    return { board: board, pot: pot, bet: bet, N: N, mdf: m, need: need, combos: combos, tiers: tiers, threshold: thr, groups: groups, cells: cells };
  }

  var api = { RANKS: RANKS, SUITS: SUITS, CATS: CATS, cardStr: cardStr, parseCard: parseCard, score5: score5, score7: score7,
    unpack: unpack, describe: describe, groupOf: groupOf, classOf: classOf, mdf: mdf, analyze: analyze };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.MDF = api;
})(this);
