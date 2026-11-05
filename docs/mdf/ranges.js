/* TrainMDF ranges: turns a preflop call range into the range that reaches the river
   after calling a flop bet and a turn bet. A heuristic model, not a solver:
   pairs and draws continue, air mostly folds, weak pairs thin out on the turn.
   Needs engine.js (MDF) loaded first. Works in the browser (window.RANGES) and Node. */
(function (root) {
  "use strict";
  var E = root.MDF || (typeof require !== "undefined" ? require("./engine.js") : null);

  // Best category from 5 or 6 cards (flop or turn).
  function bestScore(cards) {
    if (cards.length === 5) return E.score5(cards[0], cards[1], cards[2], cards[3], cards[4]);
    var best = -1;
    for (var skip = 0; skip < cards.length; skip++) {
      var h = cards.filter(function (_, k) { return k !== skip; });
      var s = E.score5(h[0], h[1], h[2], h[3], h[4]);
      if (s > best) best = s;
    }
    return best;
  }
  function boardCat(board) { // 0 none, 1 pair, 2 two pair, 3 trips, 7 quads (fewer than 5 cards: no straights or flushes)
    var cnt = {}, pairs = 0, trips = 0, quads = 0;
    board.forEach(function (c) { cnt[c >> 2] = (cnt[c >> 2] || 0) + 1; });
    for (var r in cnt) { if (cnt[r] === 2) pairs++; if (cnt[r] === 3) trips++; if (cnt[r] === 4) quads++; }
    if (quads) return 7; if (trips) return 3; if (pairs >= 2) return 2; if (pairs) return 1; return 0;
  }
  // Ranks that complete a straight using at least one hole card.
  function straightOuts(hole, board) {
    var have = {};
    hole.concat(board).forEach(function (c) { have[c >> 2] = 1; });
    var holeR = [hole[0] >> 2, hole[1] >> 2];
    function runs(set) { // list of 5-runs present; ace also plays low
      var out = [];
      for (var lo = -1; lo <= 8; lo++) {
        var ok = true, uses = false;
        for (var r = lo; r < lo + 5; r++) {
          var rr = r === -1 ? 12 : r;
          if (!set[rr]) { ok = false; break; }
          if (holeR.indexOf(rr) >= 0) uses = true;
        }
        if (ok && uses) out.push(lo);
      }
      return out;
    }
    if (runs(have).length) return -1; // already a straight
    var outs = 0;
    for (var x = 0; x < 13; x++) {
      if (have[x]) continue;
      var s = Object.assign({}, have); s[x] = 1;
      if (runs(s).length) outs++;
    }
    return outs;
  }
  function flushInfo(hole, board) {
    var fd = false, bd = false;
    for (var suit = 0; suit < 4; suit++) {
      var h = hole.filter(function (c) { return (c & 3) === suit; }).length;
      var b = board.filter(function (c) { return (c & 3) === suit; }).length;
      if (h && h + b === 4) fd = true;
      if (h === 2 && b === 1) bd = true;
    }
    return { fd: fd, bd: bd };
  }
  /* Features of a hand on a flop or turn. */
  function features(hole, board) {
    var cat = E.unpack(bestScore(hole.concat(board))).cat, bc = boardCat(board);
    var ranks = board.map(function (c) { return c >> 2; }).filter(function (r, i, a) { return a.indexOf(r) === i; }).sort(function (a, b) { return b - a; });
    var h1 = hole[0] >> 2, h2 = hole[1] >> 2, top = ranks[0];
    var f = { strong: false, pair: null, fd: false, bd: false, oesd: false, gut: false, overs: 0 };
    if (cat >= 2 && cat > bc) f.strong = true;
    else if (cat === 1 && bc === 0) {
      var pr = h1 === h2 ? h1 : (ranks.indexOf(h1) >= 0 ? h1 : h2);
      if (pr >= top) f.pair = "top";            // top pair or overpair
      else if (pr >= ranks[1]) f.pair = "mid";
      else f.pair = "low";                      // bottom pair or underpair
    }
    var fl = flushInfo(hole, board); f.fd = fl.fd; f.bd = fl.bd && board.length === 3;
    var so = straightOuts(hole, board);
    if (so < 0) f.strong = true; else { f.oesd = so >= 2; f.gut = so === 1; }
    f.overs = (h1 > top ? 1 : 0) + (h2 > top && h2 !== h1 ? 1 : 0);
    return f;
  }
  // How often each kind of hand calls a flop bet.
  function flopWeight(f) {
    if (f.strong || f.fd || f.oesd || f.pair === "top" || f.pair === "mid") return 1;
    var w = 0.04;
    if (f.pair === "low") w = 0.8;
    if (f.gut) w = Math.max(w, f.overs ? 0.85 : 0.55);
    if (f.overs === 2) w = Math.max(w, 0.55);
    else if (f.overs === 1) w = Math.max(w, 0.25);
    if (f.bd) w += 0.25;
    return Math.min(1, w);
  }
  // How often each kind of hand calls a turn bet.
  function turnWeight(f) {
    if (f.strong || f.fd || f.pair === "top") return 1;
    var draw = f.oesd || f.gut;
    if (f.pair && draw) return 1;
    if (f.oesd) return 0.95;
    if (f.pair === "mid") return 0.75;
    if (f.pair === "low") return 0.4;
    if (f.gut) return f.overs ? 0.45 : 0.3;
    if (f.overs === 2) return 0.12;
    return 0;
  }
  function preWeight(spot, hi, lo) { return spot.w[E.classOf(hi, lo)] || 0; }

  /* Range weight function for a spot and board (5 cards: flop, turn, river). */
  function weightFn(spot, board) {
    var flop = board.slice(0, 3), turn = board.slice(0, 4);
    return function (hi, lo) {
      var w = preWeight(spot, hi, lo);
      if (!w) return 0;
      w *= flopWeight(features([hi, lo], flop));
      if (!w) return 0;
      w *= turnWeight(features([hi, lo], turn));
      return w;
    };
  }

  /* Per-combo street weights: pre = share in the preflop call range,
     flop/turn = share that keeps calling on that street (given it got there). */
  function stagesFn(spot, board) {
    var flop = board.slice(0, 3), turn = board.slice(0, 4);
    return function (hi, lo) {
      var pre = preWeight(spot, hi, lo);
      var f = pre ? flopWeight(features([hi, lo], flop)) : 0;
      var t = pre && f ? turnWeight(features([hi, lo], turn)) : 0;
      return { pre: pre, flop: f, turn: t };
    };
  }

  var api = { stagesFn: stagesFn, features: features, flopWeight: flopWeight, turnWeight: turnWeight, weightFn: weightFn, straightOuts: straightOuts, preWeight: preWeight };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.RANGES = api;
})(this);
