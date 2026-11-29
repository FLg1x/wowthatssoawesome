/* _common.js — общие утилиты для всех алгоритмов стилей.
   ГРУЗИТЬ ПЕРВЫМ (до остальных styles/*.js).
   Использует глобальный Chess из chess.js 0.10.3, который уже подключает основной скрипт. */
(function () {
  'use strict';
  if (window.__CA_STYLE_UTIL__) return;

  const U = {};
  const FILES = 'abcdefgh';
  U.VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

  U.game = function (fen) { return new window.Chess(fen); };

  // копия позиции, где ход праздной стороны заменён на нужную — чтобы
  // chess.js генерировал ходы и для неё (атаки считаются от лица color)
  function gameFor(game, color) {
    const parts = game.fen().split(' ');
    if (parts[1] !== color) parts[1] = color;
    return new window.Chess(parts.join(' '));
  }

  const attackCache = new Map();
  U.attackedBy = function (game, square, color) {
    if (!square) return false;
    const key = game.fen() + '|' + color;
    let map = attackCache.get(key);
    if (!map) {
      map = {};
      const g = gameFor(game, color);
      U.squares(g, color).forEach(function (p) {
        try {
          g.moves({ square: p.square, verbose: true }).forEach(function (m) {
            (map[m.to] = map[m.to] || []).push(p);
          });
        } catch (e) {}
      });
      attackCache.set(key, map);
      if (attackCache.size > 240) attackCache.clear();
    }
    return !!map[square];
  };

  U.after = function (fen, uci) {
    try {
      const g = new window.Chess(fen);
      const ok = g.move({
        from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined
      });
      return ok ? g : null;
    } catch (e) { return null; }
  };

  // chess.js 0.10.x отдаёт фигуры без поля square — нормализуем
  U.squares = function (game, color) {
    const out = [];
    game.board().forEach(function (row, ri) {
      row.forEach(function (p, ci) {
        if (!p) return;
        const sq = p.square || (FILES[ci] + (8 - ri));
        if (!color || p.color === color) out.push({ square: sq, type: p.type, color: p.color });
      });
    });
    return out;
  };

  // в 0.10.x методы зовутся in_check / in_checkmate / in_draw,
  // в 1.x — isCheck / isCheckmate / isDraw. Поддерживаем оба.
  function callAny(g, names) {
    for (const n of names) if (typeof g[n] === 'function') return g[n]();
    return false;
  }
  U.check = function (g) { return callAny(g, ['isCheck', 'inCheck', 'in_check']); };
  U.checkmate = function (g) { return callAny(g, ['isCheckmate', 'inCheckmate', 'in_checkmate']); };
  U.draw = function (g) { return callAny(g, ['isDraw', 'inDraw', 'in_draw']); };

  U.material = function (game, color) {
    return U.squares(game, color).reduce(function (s, p) {
      return s + (U.VALUE[p.type] || 0);
    }, 0);
  };

  U.mobility = function (game, color) {
    const g = gameFor(game, color);
    let n = 0;
    U.squares(g, color).forEach(function (p) {
      try { n += g.moves({ square: p.square, verbose: true }).length; } catch (e) {}
    });
    return n;
  };

  U.kingSquare = function (game, color) {
    const p = U.squares(game, color).find(function (x) { return x.type === 'k'; });
    return p ? p.square : null;
  };

  function vec(sq) { return { f: FILES.indexOf(sq[0]), r: parseInt(sq[1], 10) }; }
  function sqOf(f, r) { return FILES[f] + r; }

  U.kingZone = function (game, color) {
    const k = U.kingSquare(game, color);
    if (!k) return [];
    const v = vec(k), out = [];
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        const f = v.f + df, r = v.r + dr;
        if (f >= 0 && f < 8 && r >= 1 && r <= 8) out.push(sqOf(f, r));
      }
    }
    return out;
  };

  U.zonePressure = function (game, zone, byColor) {
    let n = 0;
    for (const s of zone) if (U.attackedBy(game, s, byColor)) n++;
    return n;
  };

  U.shield = function (game, color) {
    const k = U.kingSquare(game, color);
    if (!k) return 0;
    const v = vec(k), dir = color === 'w' ? 1 : -1;
    let score = 0;
    for (let df = -1; df <= 1; df++) {
      const f = v.f + df;
      if (f < 0 || f > 7) continue;
      for (let d = 1; d <= 2; d++) {
        const r = v.r + dir * d;
        if (r < 1 || r > 8) break;
        const p = game.get(sqOf(f, r));
        if (p && p.color === color && p.type === 'p') { score += (d === 1 ? 2 : 1); break; }
      }
    }
    return score; // 0..6
  };

  U.centerControl = function (game, color) {
    const centers = ['d4', 'e4', 'd5', 'e5'];
    let n = 0;
    for (const s of centers) if (U.attackedBy(game, s, color)) n++;
    return n;
  };

  U.development = function (game, color) {
    const home = color === 'w' ? ['b1', 'c1', 'f1', 'g1'] : ['b8', 'c8', 'f8', 'g8'];
    let atHome = 0;
    for (const s of home) {
      const p = game.get(s);
      if (p && p.color === color && (p.type === 'n' || p.type === 'b')) atHome++;
    }
    return atHome; // чем меньше — тем лучше развиты
  };

  U.pawnStats = function (game, color) {
    const pawns = U.squares(game, color).filter(function (p) { return p.type === 'p'; });
    const byFile = {};
    pawns.forEach(function (p) {
      const f = p.square[0];
      (byFile[f] = byFile[f] || []).push(parseInt(p.square[1], 10));
    });
    const enemyPawns = U.squares(game, color === 'w' ? 'b' : 'w')
      .filter(function (p) { return p.type === 'p'; });
    let doubled = 0, isolated = 0, passed = 0;
    for (const f in byFile) {
      if (byFile[f].length > 1) doubled += byFile[f].length - 1;
      const fi = FILES.indexOf(f);
      if (!byFile[FILES[fi - 1]] && !byFile[FILES[fi + 1]]) isolated++;
      for (const r of byFile[f]) {
        let isPassed = true;
        for (const ep of enemyPawns) {
          const ef = FILES.indexOf(ep.square[0]), er = parseInt(ep.square[1], 10);
          if (Math.abs(ef - fi) <= 1 && (color === 'w' ? er > r : er < r)) {
            isPassed = false; break;
          }
        }
        if (isPassed) passed++;
      }
    }
    return { doubled: doubled, isolated: isolated, passed: passed };
  };

  U.tension = function (game, color) {
    const enemy = color === 'w' ? 'b' : 'w';
    let n = 0;
    U.squares(game, color).forEach(function (p) {
      if (p.type === 'k' || p.type === 'p') return;
      if (U.attackedBy(game, p.square, enemy)) n++;
    });
    return n;
  };

  U.endgame = function (game) {
    let mat = 0;
    ['w', 'b'].forEach(function (c) {
      U.squares(game, c).forEach(function (p) {
        if (p.type !== 'p' && p.type !== 'k') mat += U.VALUE[p.type];
      });
    });
    return mat < 2600;
  };

  U.feature = function (fen, uci, myColor) {
    myColor = myColor || ((fen.split(' ')[1] === 'w') ? 'w' : 'b');
    const before = U.game(fen), after = U.after(fen, uci);
    const enemy = myColor === 'w' ? 'b' : 'w';
    if (!after) return null;
    const to = uci.slice(2, 4);
    const captured = before.get(to);
    const mover = before.get(uci.slice(0, 2));
    if (!mover) return null;
    const gain = U.material(after, myColor) - U.material(before, myColor);
    const k = U.kingSquare(after, myColor);
    return {
      to: to,
      moved: mover.type,
      capture: !!captured,
      gain: gain,
      sac: gain < -40 && U.VALUE[mover.type] > (captured ? U.VALUE[captured.type] : 0),
      check: U.check(after),
      mate: U.checkmate(after),
      draw: U.draw(after),
      guarded: U.attackedBy(after, to, myColor),
      hunted: U.attackedBy(after, to, enemy),
      ownExposure: U.zonePressure(after, U.kingZone(after, myColor), enemy),
      enemyExposure: U.zonePressure(after, U.kingZone(after, enemy), myColor),
      shield: U.shield(after, myColor),
      center: U.centerControl(after, myColor),
      mobility: U.mobility(after, myColor) - U.mobility(before, myColor),
      homeMinors: U.development(after, myColor),
      pawns: U.pawnStats(after, myColor),
      tension: U.tension(after, myColor),
      endgame: U.endgame(after),
      rooksOpen: U.squares(after, myColor).filter(function (p) {
        if (p.type !== 'r') return false;
        const file = p.square[0];
        for (let r = 1; r <= 8; r++) {
          const q = after.get(file + r);
          if (q && q.type === 'p') return false;
        }
        return true;
      }).length,
      pawnNearKing: mover.type === 'p' && !!k &&
        Math.abs(FILES.indexOf(to[0]) - FILES.indexOf(k[0])) <= 1 &&
        Math.abs(parseInt(to[1], 10) - parseInt(k[1], 10)) <= 2
    };
  };

  U.pool = function (ctx, margin) {
    let top = -Infinity;
    ctx.moves.forEach(function (m) { if (m.score > top) top = m.score; });
    return ctx.moves.filter(function (m) { return top - m.score <= margin; });
  };

  // ── режимы Bullet / Blitz / PreMove ─────────────────────────────
  U.mode = function () {
    let tempo = 'normal', auto = 'normal';
    try { tempo = localStorage.getItem('chess_assist_tempo') || 'normal'; } catch (e) {}
    try { auto = localStorage.getItem('chess_assist_automove_mode') || 'normal'; } catch (e) {}
    return { tempo: tempo, auto: auto };
  };
  U.isBullet = function () {
    const m = U.mode();
    return m.tempo === 'bullet' || m.tempo === 'blitz';
  };
  U.isPreMove = function () { return U.mode().auto === 'pre'; };

  // быстрая проверка только по шаху/взятию — для bullet
  U.fastFeature = function (fen, uci, myColor) {
    const after = U.after(fen, uci);
    if (!after) return null;
    return {
      check: U.check(after),
      mate: U.checkmate(after),
      draw: U.draw(after),
      capture: !!U.game(fen).get(uci.slice(2, 4))
    };
  };

  U.quickChoice = function (ctx, reason) {
    const mate = U.matePick(ctx.moves);
    if (mate && mate.score > 90000) return U.result({ m: mate }, 'bullet: мат');
    const top = ctx.moves.slice().sort(function (a, b) { return b.score - a.score; })[0];
    if (!top) return null;
    const f = U.fastFeature(ctx.fen, top.move, ctx.myColor);
    return U.result({ m: top }, (reason || 'bullet: топ движка') + (f && f.check ? ' + шах' : ''));
  };

  // PreMove: глубокий выбор с памятью плана на серию ходов
  U.preMoveChoice = function (ctx, o) {
    o = o || {};
    const mate = U.matePick(ctx.moves);
    if (mate && mate.score > 90000) return U.result({ m: mate }, 'PreMove: мат');

    const storeKey = 'ca_premove_plan_' + (o.id || 'style');
    let plan = null;
    try { plan = JSON.parse(localStorage.getItem(storeKey) || 'null'); } catch (e) {}
    if (plan && plan.fen === ctx.fen) {
      const same = ctx.moves.find(function (m) { return m.move === plan.move; });
      if (same) return U.result({ m: same }, 'PreMove: план');
    }

    const w = o.weights || {};
    let best = null;
    const topScore = ctx.moves[0] ? ctx.moves[0].score : 0;
    for (const m of U.pool(ctx, Math.max(o.margin || 200, 200))) {
      const f = U.feature(ctx.fen, m.move, ctx.myColor);
      if (!f) continue;
      let s = m.score
        + (w.check || 0) * (f.check ? 1 : 0)
        + (w.capture || 0) * (f.capture ? 1 : 0)
        + (w.enemyExposure || 0) * f.enemyExposure
        - (w.ownExposure || 0) * f.ownExposure
        + (w.sac || 0) * (f.sac ? 1 : 0)
        + (w.center || 0) * f.center
        + (w.mobility || 0) * f.mobility
        + (w.development || 0) * (4 - f.homeMinors)
        + (w.tension || 0) * f.tension
        + (w.passed || 0) * f.pawns.passed
        + (w.shield || 0) * f.shield
        + (w.openFile || 0) * f.rooksOpen
        - (w.alpha || 0) * Math.max(0, topScore - m.score);
      if (o.bonus) s += o.bonus(m, f, ctx);
      if (!best || s > best.s) best = { m: m, f: f, s: s };
    }
    if (!best) return U.quickChoice(ctx, o.name || 'PreMove');

    try {
      localStorage.setItem(storeKey, JSON.stringify({ fen: ctx.fen, move: best.m.move, ts: Date.now() }));
    } catch (e) {}
    return U.result(best, (o.name || 'стиль') + ': PreMove',
      !!(best.f.sac && (best.f.check || best.f.enemyExposure >= 3)));
  };

  U.matePick = function (moves) {
    const mates = moves.filter(function (m) { return m.isMate && m.mateIn > 0; })
      .sort(function (a, b) { return a.mateIn - b.mateIn; });
    return mates.length ? mates[0] : null;
  };

  U.result = function (entry, reason, brilliant) {
    const m = entry && entry.m ? entry.m : entry;
    return {
      move: m.move,
      pv: m.pv || m.move,
      score: m.score,
      reason: reason || '',
      brilliant: !!brilliant
    };
  };

  window.__CA_STYLE_UTIL__ = U;
})();
