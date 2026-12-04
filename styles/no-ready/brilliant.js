/* brilliant.js — «Бриллиантовый»: глубокий план и жертвы.
   Отличие от остальных стилей: модуль помнит партию между вызовами
   (sessionStorage + память вкладки), ведёт план атаки на короля,
   считает escape-квадраты, ищет форсированный мат мини-поиском
   и отличает настоящую жертву от размена через SEE.

   Контракт тот же: window.__CHESS_ASSIST_STYLES__.brilliant.choose(ctx). */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  const FILES = 'abcdefgh';
  const VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
  const MEM_KEY = 'ca_brilliant_memory_v1';
  const TIME_BUDGET = 320;   // мс на один choose
  const NODE_CAP = 45000;    // узлов поиска на один choose

  function val(t) { return VALUE[t] || 0; }
  function opp(c) { return c === 'w' ? 'b' : 'w'; }
  function fileOf(s) { return FILES.indexOf(s[0]); }
  function rankOf(s) { return parseInt(s[1], 10); }

  function mk(fen) { try { return new window.Chess(fen); } catch (e) { return null; } }

  function call(g, names) {
    for (let i = 0; i < names.length; i++) {
      if (typeof g[names[i]] === 'function') return g[names[i]]();
    }
    return false;
  }
  function isCheck(g) { return call(g, ['isCheck', 'inCheck', 'in_check']); }
  function isMate(g) { return call(g, ['isCheckmate', 'inCheckmate', 'in_checkmate']); }
  function isStale(g) { return call(g, ['isStalemate', 'inStalemate', 'in_stalemate']); }
  function isDraw(g) { return call(g, ['isDraw', 'inDraw', 'in_draw']); }

  function pieces(g, color) {
    const out = [];
    g.board().forEach(function (row, ri) {
      row.forEach(function (p, ci) {
        if (!p) return;
        const sq = p.square || (FILES[ci] + (8 - ri));
        if (!color || p.color === color) out.push({ square: sq, type: p.type, color: p.color });
      });
    });
    return out;
  }

  function kingSq(g, color) {
    const p = pieces(g, color).find(function (x) { return x.type === 'k'; });
    return p ? p.square : null;
  }

  function material(g, color) {
    return pieces(g, color).reduce(function (s, p) { return s + val(p.type); }, 0);
  }

  // позиция, в которой право хода принадлежит color — нужна для атак и побегов
  function sideGame(g, color) {
    const parts = g.fen().split(' ');
    if (parts[1] === color) return mk(g.fen());
    parts[1] = color;
    return mk(parts.join(' ')) || mk(g.fen());
  }

  const attackCache = new Map();
  function attackMap(g, color) {
    const key = g.fen() + '|' + color;
    let map = attackCache.get(key);
    if (map) return map;
    map = Object.create(null);
    const g2 = sideGame(g, color);
    let moves = [];
    try { moves = g2.moves({ verbose: true }); } catch (e) { moves = []; }
    for (const m of moves) map[m.to] = true;
    attackCache.set(key, map);
    if (attackCache.size > 900) attackCache.clear();
    return map;
  }
  function attacked(g, sq, color) { return !!attackMap(g, color)[sq]; }

  function kingZone(g, color) {
    const k = kingSq(g, color);
    if (!k) return [];
    const out = [];
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        const f = fileOf(k) + df, r = rankOf(k) + dr;
        if (f >= 0 && f < 8 && r >= 1 && r <= 8) out.push(FILES[f] + r);
      }
    }
    return out;
  }

  function zonePressure(g, zone, byColor) {
    let n = 0;
    for (const s of zone) if (attacked(g, s, byColor)) n++;
    return n;
  }

  function escapeCount(g, kingColor) {
    const k = kingSq(g, kingColor);
    if (!k) return 0;
    const enemy = opp(kingColor);
    let n = 0;
    for (let df = -1; df <= 1; df++) {
      for (let dr = -1; dr <= 1; dr++) {
        if (!df && !dr) continue;
        const f = fileOf(k) + df, r = rankOf(k) + dr;
        if (f < 0 || f > 7 || r < 1 || r > 8) continue;
        const sq = FILES[f] + r;
        const p = g.get(sq);
        if (p && p.color === kingColor) continue;
        if (!attacked(g, sq, enemy)) n++;
      }
    }
    return n;
  }

  // сколько пешечных ходов рядом с королём (то самое «escape route через пешку»)
  function luftCount(g, color) {
    const k = kingSq(g, color);
    if (!k) return 0;
    const g2 = sideGame(g, color);
    let moves = [];
    try { moves = g2.moves({ verbose: true }); } catch (e) { moves = []; }
    let n = 0;
    for (const m of moves) {
      if (m.piece !== 'p') continue;
      if (Math.abs(fileOf(m.to) - fileOf(k)) <= 1 &&
          Math.abs(rankOf(m.to) - rankOf(k)) <= 2) n++;
    }
    return n;
  }

  function shield(g, color) {
    const k = kingSq(g, color);
    if (!k) return 0;
    const dir = color === 'w' ? 1 : -1;
    let score = 0;
    for (let df = -1; df <= 1; df++) {
      const f = fileOf(k) + df;
      if (f < 0 || f > 7) continue;
      for (let d = 1; d <= 2; d++) {
        const r = rankOf(k) + dir * d;
        if (r < 1 || r > 8) break;
        const p = g.get(FILES[f] + r);
        if (p && p.color === color && p.type === 'p') { score += d === 1 ? 2 : 1; break; }
      }
    }
    return score;
  }

  function hangingPenalty(g, us, movedTo) {
    const enemy = opp(us);
    let penalty = 0;
    for (const p of pieces(g, us)) {
      if (p.type === 'k' || p.square === movedTo) continue;
      if (attacked(g, p.square, enemy) && !attacked(g, p.square, us)) {
        penalty += val(p.type) * 0.22;
      }
    }
    return Math.min(360, penalty);
  }

  function uciOf(m) {
    return m.from + m.to + (m.promotion || '');
  }

  function moveObj(uci) {
    const o = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
    if (uci.length > 4) o.promotion = uci[4];
    return o;
  }

  function applyUci(g, uci) {
    try {
      const c = mk(g.fen());
      const mv = c.move(moveObj(uci));
      return mv ? c : null;
    } catch (e) { return null; }
  }

  // если ход возвращает в уже виденную позицию — ищем второй по крутости ход
  function wouldRepeat(before, uci, counts) {
    if (!counts || !uci || !Object.keys(counts).length) return false;
    const after = applyUci(before, uci);
    if (!after) return false;
    const key = after.fen().split(' ').slice(0, 3).join(' ');
    return (counts[key] || 0) > 0;
  }

  function promote(g, from, to) {
    const p = g.get(from);
    if (p && p.type === 'p' && (to[1] === '8' || to[1] === '1')) return 'q';
    return undefined;
  }


  //强制 взятие: после нашей жертвы у соперника нет защит, кроме как взять
  function forcedRecapture(before, uci, us) {
    const after = applyUci(before, uci);
    if (!after) return false;
    const to = uci.slice(2, 4);
    let moves = [];
    try { moves = after.moves({ verbose: true }); } catch (e) { return false; }
    if (!moves.length) return false;
    let caps = 0;
    for (const mv of moves) {
      const victim = after.get(mv.to);
      if (victim && victim.color === us && mv.to === to) caps++;
    }
    return caps === moves.length || (caps >= 2 && caps / moves.length >= 0.75);
  }

  // ── SEE: сколько материала реально теряется на поле to ─────────
  function attackersTo(g, sq, color) {
    const g2 = sideGame(g, color);
    let moves = [];
    try { moves = g2.moves({ verbose: true }); } catch (e) { moves = []; }
    const out = [];
    for (const m of moves) {
      if (m.to === sq) out.push({ from: m.from, type: m.piece });
    }
    return out;
  }

  function seeRec(g, sq, color, depth) {
    if (depth <= 0) return 0;
    const atk = attackersTo(g, sq, color);
    if (!atk.length) return 0;
    let best = 0;
    for (const a of atk) {
      const target = g.get(sq);
      const gain = target ? val(target.type) : 0;
      const g2 = mk(g.fen());
      let mv = null;
      try { mv = g2.move({ from: a.from, to: sq, promotion: promote(g2, a.from, sq) }); } catch (e) { mv = null; }
      if (!mv) continue;
      const sub = seeRec(g2, sq, opp(color), depth - 1);
      const net = gain - sub;
      if (net > best) best = net;
    }
    return best;
  }

  // < 0 — жертва; -900 значит «отдаём ферзя»
  function sacrificeNet(before, uci, us) {
    const after = applyUci(before, uci);
    if (!after) return 0;
    const to = uci.slice(2, 4);
    const moved = before.get(uci.slice(0, 2));
    const captured = before.get(to);
    const landed = after.get(to);
    if (!moved || !landed || landed.color !== us) return 0;
    const enemy = opp(us);
    if (!attacked(after, to, enemy)) return 0;
    const theirBest = seeRec(after, to, enemy, 5);
    const ourGain = captured ? val(captured.type) : 0;
    return ourGain - theirBest;
  }

  // Ложная «жертва»: наша пешка атакует ферзя соперника, но соперник
  // просто забирает нашего ферзя. Это зевок, а не brilliant.
  // chess.js 0.10.x: board() отдаёт фигуры без .square — работаем через get().
  function queenGrabRefutes(before, after, uci, us) {
    if (!before || !after) return false;
    if (after.turn() === us) return false;   // должен быть ход соперника
    if (uci.length > 4) return false;        // превращение не считаем
    const mover = before.get(uci.slice(0, 2));
    if (!mover || mover.type !== 'p' || mover.color !== us) return false;

    const to = uci.slice(2, 4);
    const dir = us === 'w' ? 1 : -1;
    const f = fileOf(to), r = parseInt(to[1], 10);
    let attacksQueen = false;
    for (let df = -1; df <= 1; df += 2) {
      const ff = f + df, rr = r + dir;
      if (ff < 0 || ff > 7 || rr < 1 || rr > 8) continue;
      const q = after.get(FILES[ff] + rr);
      if (q && q.color === opp(us) && q.type === 'q') { attacksQueen = true; break; }
    }
    if (!attacksQueen) return false;

    let moves = [];
    try { moves = after.moves({ verbose: true }); } catch (e) { moves = []; }
    for (const mv of moves) {
      const victim = after.get(mv.to);
      if (victim && victim.color === us && victim.type === 'q') return true;
    }
    return false;
  }

  // ── форсированный мат: мини-поиск по шахам/взятиям ─────────────
  function Searcher(deadline, nodeCap) {
    this.deadline = deadline;
    this.nodeCap = nodeCap;
    this.nodes = 0;
    this.memo = new Map();
  }

  Searcher.prototype.mate = function (fen, us, plies) {
    if (this.nodes++ > this.nodeCap) throw 'CA_NODE_CAP';
    if (Date.now() > this.deadline) throw 'CA_TIMEOUT';
    if (plies <= 0) return null;
    const key = fen + '|' + plies;
    if (this.memo.has(key)) return this.memo.get(key);

    const g = mk(fen);
    if (!g) return null;
    if (isMate(g)) {
      const res = g.turn() === us ? null : { line: [], mateIn: 0 };
      this.memo.set(key, res);
      return res;
    }
    if (isStale(g) || isDraw(g)) { this.memo.set(key, null); return null; }

    let moves = [];
    try { moves = g.moves({ verbose: true }); } catch (e) { moves = []; }
    if (!moves.length) { this.memo.set(key, null); return null; }

    let result = null;
    if (g.turn() === us) {
      // наш ход: ищем только форсирующие продолжения (шахи, взятия, маты)
      const forcing = moves.filter(function (m) {
        if (m.captured || m.promotion) return true;
        const g2 = mk(g.fen());
        try {
          g2.move({ from: m.from, to: m.to, promotion: m.promotion });
          return isCheck(g2);
        } catch (e) { return false; }
      });
      // сначала шахи, потом взятия
      forcing.sort(function (a, b) {
        return (b.san && b.san.indexOf('+') >= 0 ? 1 : 0) - (a.san && a.san.indexOf('+') >= 0 ? 1 : 0);
      });
      for (const m of forcing) {
        const after = applyUci(g, uciOf(m));
        if (!after) continue;
        if (isMate(after)) {
          result = { line: [uciOf(m)], mateIn: 1 };
          break;
        }
        const sub = this.mate(after.fen(), us, plies - 1);
        if (sub) {
          result = { line: [uciOf(m)].concat(sub.line), mateIn: 1 + sub.mateIn };
          break;
        }
      }
    } else {
      // ход соперника: перебрать все защиты, мат должен быть везде
      let worst = null;
      for (const m of moves) {
        const after = applyUci(g, uciOf(m));
        if (!after) { worst = null; break; }
        if (isMate(after)) {
          // не может быть: после хода соперника мат получаем мы
          worst = null; break;
        }
        const sub = this.mate(after.fen(), us, plies - 1);
        if (!sub) { worst = null; break; }
        if (!worst || sub.mateIn > worst.mateIn) {
          worst = { line: [uciOf(m)].concat(sub.line), mateIn: sub.mateIn };
        }
      }
      result = worst;
    }
    this.memo.set(key, result);
    return result;
  };

  // ── память партии ───────────────────────────────────────────────
  function loadStore() {
    try {
      if (typeof sessionStorage === 'undefined') return { game: null, games: 0, brilliant: 0 };
      const raw = sessionStorage.getItem(MEM_KEY);
      if (!raw) return { game: null, games: 0, brilliant: 0 };
      const o = JSON.parse(raw);
      return o && typeof o === 'object' ? o : { game: null, games: 0, brilliant: 0 };
    } catch (e) { return { game: null, games: 0, brilliant: 0 }; }
  }

  let STORE = null;
  function store() {
    if (!STORE) STORE = loadStore();
    return STORE;
  }

  function saveStore() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.setItem(MEM_KEY, JSON.stringify(store()));
    } catch (e) {}
  }

  function gameState(fen) {
    const parts = fen.split(' ');
    const fullmove = parseInt(parts[5], 10) || 1;
    const s = store();
    if (s.game && fullmove < s.game.lastFullmove - 2) {
      // новая партия или глубокий откат
      s.game = null;
    }
    if (!s.game) {
      s.game = {
        startedAt: Date.now(),
        lastFullmove: fullmove,
        lastFen: fen,
        lastPick: null,
        plan: null,
        hits: 0,
        fails: 0,
        sacChain: 0,
        bestChain: 0
      };
      s.games = (s.games || 0) + 1;
    }
    s.game.lastFullmove = Math.max(s.game.lastFullmove, fullmove);
    s.game.lastFen = fen;
    return s.game;
  }

  function planProgress(game, fen, enemy) {
    if (!game.plan || !game.lastPick) return;
    if (fen === game.lastPick.fenAfter) return; // тот же ход, соперник ещё не ответил
    const g = mk(fen);
    if (!g) return;
    const alive = kingSq(g, enemy) === game.plan.target;
    const nowEsc = alive ? escapeCount(g, enemy) : 99;
    if (!alive && game.plan.type === 'mate') {
      game.plan = null;
      return;
    }
    const better = alive && nowEsc <= (game.plan.bestEscapes == null ? 99 : game.plan.bestEscapes);
    if (better) {
      game.hits++;
      game.plan.bestEscapes = nowEsc;
      game.plan.fails = 0;
    } else {
      game.fails++;
      game.plan.fails = (game.plan.fails || 0) + 1;
      if (game.plan.fails >= 2) game.plan = null;
    }
  }

  function planBonus(game, after, us, enemy, moveUci, isMateLine) {
    const plan = game.plan;
    if (!plan) return 0;
    let bonus = 0;
    if (plan.target && kingSq(after, enemy) === plan.target) bonus += 18;
    if (plan.ourMoves && plan.ourMoves.indexOf(moveUci) >= 0) {
      bonus += isMateLine ? 400 : 30;
    }
    if (plan.type === 'net') {
      const esc = escapeCount(after, enemy);
      if (esc < plan.bestEscapes) bonus += 35;
      if (plan.squares) {
        let hits = 0;
        for (const sq of plan.squares) if (attacked(after, sq, us)) hits++;
        bonus += Math.min(80, hits * 12);
      }
    }
    if (game.lastPick && game.lastPick.target === plan.target &&
        game.lastPick.move === moveUci) bonus -= 60; // не топчемся на месте
    return bonus;
  }

  function remember(game, fen, us, enemy, pick, mateLine) {
    game.lastPick = {
      fen: fen,
      fenAfter: pick.fenAfter,
      move: pick.move,
      target: pick.target,
      escapeAfter: pick.escapeAfter,
      planType: pick.planType,
      brilliant: pick.brilliant
    };
    if (mateLine) {
      const our = [];
      // линия от лица соперника: наши ходы идут через один
      for (let i = 1; i < mateLine.line.length; i += 2) our.push(mateLine.line[i]);
      game.plan = {
        type: 'mate',
        target: pick.target,
        ourMoves: our,
        bestEscapes: pick.escapeAfter,
        fails: 0,
        createdPly: game.lastFullmove
      };
    } else if ((pick.expo >= 3 && pick.escapeAfter <= 2) ||
               (pick.escapeAfter === 0 && pick.expo >= 1)) {
      const g = mk(pick.fenAfter);
      const zone = g ? kingZone(g, enemy) : [];
      const squares = g ? zone.filter(function (s) { return attacked(g, s, us); }) : [];
      game.plan = {
        type: 'net',
        target: pick.target,
        squares: squares,
        bestEscapes: pick.escapeAfter,
        fails: 0,
        createdPly: game.lastFullmove
      };
    } else if (!game.plan || game.plan.type === 'mate' || game.plan.target !== pick.target) {
      game.plan = {
        type: 'hunt',
        target: pick.target,
        bestEscapes: pick.escapeAfter,
        fails: 0,
        createdPly: game.lastFullmove
      };
    }
    if (pick.brilliant) {
      game.hits++;
      store().brilliant = (store().brilliant || 0) + 1;
    }
    if ((pick.sacLoss || 0) >= 200) {
      game.sacChain = (game.sacChain || 0) + 1;
      game.bestChain = Math.max(game.bestChain || 0, game.sacChain);
    } else {
      game.sacChain = 0;
    }
  }

  // ── оценка атаки после хода ─────────────────────────────────────
  function attackEval(before, after, us, enemy, escBefore) {
    const zone = kingZone(after, enemy);
    const ownZone = kingZone(after, us);
    const expo = zonePressure(after, zone, us);
    const ownExpo = zonePressure(after, ownZone, enemy);
    const escAfter = escapeCount(after, enemy);
    const luft = luftCount(after, enemy);
    const check = isCheck(after) && after.turn() === enemy;
    const ownShield = shield(after, us);
    return {
      expo: expo,
      ownExpo: ownExpo,
      escapeBefore: escBefore,
      escapeAfter: escAfter,
      luft: luft,
      check: check,
      shield: ownShield,
      zone: zone
    };
  }

  function scoreCandidate(before, m, ctx, us, enemy, escBefore, game, searcher, topScore) {
    const after = applyUci(before, m.move);
    if (!after) return null;

    const f = attackEval(before, after, us, enemy, escBefore);
    const immediateMate = isMate(after);
    const sacNet = sacrificeNet(before, m.move, us); // < 0 = жертва
    const sacLoss = sacNet < 0 ? -sacNet : 0;
    const queenGrab = queenGrabRefutes(before, after, m.move, us);
    const forceRecap = sacLoss >= 200 && !queenGrab &&
      forcedRecapture(before, m.move, us);
    const chainLive = (game.sacChain || 0) >= 2 && m.score >= topScore - 180;
    const topSac = !queenGrab && m.score >= topScore - 20 && sacLoss >= 200 &&
      f.expo >= 1 && f.escapeAfter <= 3;
    const checkSac = !queenGrab && f.check && sacLoss >= 120 && f.escapeAfter <= 2;
    const sacPressure = f.check || f.expo >= 2 || f.escapeAfter <= 2;

    let mateLine = null;
    if (!immediateMate) {
      try {
        mateLine = searcher.mate(after.fen(), us, 4);
      } catch (e) { mateLine = null; }
    }
    const isMateLine = !!(immediateMate || mateLine);

    let s = m.score * 0.85;
    s += 26 * (f.escapeBefore - f.escapeAfter);
    s += 19 * Math.min(7, f.expo);
    s -= 16 * Math.min(7, f.ownExpo);
    s += f.check ? 24 : 0;
    s += f.luft === 0 ? 14 : 0;
    s += f.shield * 2;
    s -= hangingPenalty(after, us, m.move.slice(2, 4));
    s += planBonus(game, after, us, enemy, m.move, isMateLine);
    const temp = typeof ctx.temperature === 'number' ? ctx.temperature : 0;
    const aggro = typeof ctx.aggression === 'number' ? ctx.aggression : 0;
    s -= 0.7 * (1 - 0.7 * temp) * Math.max(0, topScore - m.score);
    if (sacLoss >= 200 && aggro > 0) s += aggro * Math.min(sacLoss, 400) * 0.06;

    if (immediateMate) s += 9000;
    else if (mateLine) s += 7000 - 140 * mateLine.mateIn;

    if (queenGrab) s -= 420; // пешка «атакует ферзя», но наш ферзь гибнет — бландер
    if (forceRecap) s += 180; // жертва с вынужденным ответом — чистая идея
    if (chainLive && sacLoss >= 200) s += 60; // держим цепочку жертв, но не бесконечно
    if (topSac) s += 90; // жертва, которую движок всё равно ставит первым
    if (checkSac) s += 70; // шах-жертва: завлекаем короля
    // третья жертва подряд — только за мат, форсаж или топ-ход
    if ((game.sacChain || 0) >= 2 && sacLoss >= 200 &&
        !immediateMate && !mateLine && !forceRecap && !topSac) {
      s -= 380;
    }
    if (sacLoss >= 200 && !queenGrab) {
      // жертва оправдана только матом или сильной атакой при живой оценке
      if (immediateMate || mateLine) s += 600;
      else if (f.expo >= 3 && m.score >= topScore - 140) s += 120;
      else s -= Math.min(900, sacLoss * 0.5);
    }

    const brilliant = !queenGrab &&
      (checkSac ||
        (sacLoss >= 200 &&
          (immediateMate || !!mateLine || forceRecap ||
            (chainLive && (f.expo >= 2 || f.escapeAfter <= 2)) || topSac ||
            (m.score >= topScore - (120 + 200 * temp + 200 * aggro) &&
              (f.expo >= 3 || f.escapeAfter === 0)))) ||
        (aggro >= 0.5 && sacLoss >= 200 && sacPressure &&
          m.score >= topScore - (ctx.sacBudget || 180)));

    return {
      m: m,
      after: after,
      f: f,
      s: s,
      mateLine: mateLine,
      immediateMate: immediateMate,
      sacLoss: sacLoss,
      brilliant: brilliant,
      queenGrab: queenGrab,
      forceRecap: forceRecap,
      topSac: topSac,
      checkSac: checkSac,
      sacPressure: sacPressure,
      sacLoss: sacLoss,
      escapeAfter: f.escapeAfter,
      target: kingSq(after, enemy),
      planType: mateLine ? 'mate' : (f.escapeAfter <= 1 ? 'net' : 'hunt'),
      fenAfter: after.fen()
    };
  }

  R.brilliant = {
    id: 'brilliant',
    name: 'Бриллиантовый',
    contempt: 55,
    margin: 220,
    bookCategories: ['mate', 'trap', 'aggressive', 'classic', 'positional'],

    choose: function (ctx) {
      if (!ctx || !ctx.fen || !ctx.moves || !ctx.moves.length) return null;
      if (typeof window.Chess === 'undefined') return null;
      const U = window.__CA_STYLE_UTIL__ || null;
      if (U && U.isBullet()) return U.quickChoice(ctx, 'brilliant: bullet');
      const preWide = !!(U && U.isPreMove());

      const before = mk(ctx.fen);
      if (!before) return null;
      const us = ctx.myColor || before.turn();
      const enemy = opp(us);
      const game = gameState(ctx.fen);
      const escBefore = escapeCount(before, enemy);

      // повторный вызов на той же позиции — отдаём тот же ход
      if (game.lastPick && ctx.fen === game.lastPick.fen &&
          game.lastPick.fenAfter && game.lastPick.move) {
        const legal = applyUci(before, game.lastPick.move);
        // план нельзя переигрывать, если он ведёт в уже пройденную позицию
        if (legal && !wouldRepeat(before, game.lastPick.move, ctx.repeatCounts)) {
          return {
            move: game.lastPick.move,
            pv: game.lastPick.move,
            score: 0,
            reason: 'план уже выбран',
            brilliant: !!game.lastPick.brilliant
          };
        }
      }

      planProgress(game, ctx.fen, enemy);

      // 1) мат, который уже видит Stockfish
      if (U && typeof U.matePick === 'function') {
        const sm = U.matePick(ctx.moves);
        if (sm) {
          const after = applyUci(before, sm.move);
          const sac = sacrificeNet(before, sm.move, us);
          remember(game, ctx.fen, us, enemy, {
            fenAfter: after ? after.fen() : ctx.fen,
            move: sm.move,
            target: after ? kingSq(after, enemy) : null,
            escapeAfter: after ? escapeCount(after, enemy) : 0,
            expo: 0,
            planType: 'mate',
            brilliant: sac < -200
          }, null);
          saveStore();
          return {
            move: sm.move,
            pv: sm.pv || sm.move,
            score: sm.score,
            reason: 'мат найден движком',
            brilliant: sac < -200
          };
        }
      }

      let topScore = -Infinity;
      for (const m of ctx.moves) {
        if (typeof m.score === 'number' && m.score < 90000 && m.score > topScore) topScore = m.score;
      }
      if (!isFinite(topScore)) topScore = 0;
      if (topScore > 90000) {
        // не должны сюда попасть, но подстрахуемся
        return U && U.matePick ? U.result({ m: U.matePick(ctx.moves) }, 'мат') : null;
      }

      const council = !!ctx.council;
      const deadline = Date.now() + (council ? 110 : TIME_BUDGET);
      const searcher = new Searcher(deadline, council ? 12000 : NODE_CAP);

      // 2) добавляем запланированный ход, даже если его нет в MultiPV
      const candidates = [];
      const seen = Object.create(null);
      for (const m of ctx.moves) {
        if (!m || !m.move || seen[m.move]) continue;
        if (typeof m.score === 'number' && m.score < -90000) continue;
        const margin = preWide ? Math.max(this.margin, 340) : this.margin;
        if (topScore - m.score > margin) continue;
        seen[m.move] = true;
        candidates.push(m);
      }
      if (game.plan && game.plan.ourMoves && game.plan.ourMoves.length) {
        const planned = game.plan.ourMoves[0];
        if (planned && !seen[planned] && applyUci(before, planned)) {
          seen[planned] = true;
          candidates.push({ move: planned, score: topScore - 150, pv: planned, planMove: true });
        }
      }

      const noRepeat = function (m) {
        return !wouldRepeat(before, m.move, ctx.repeatCounts);
      };
      let usable = candidates.filter(noRepeat);
      if (!usable.length && ctx.repeatCounts) {
        // все ходы из MultiPV повторяют позицию — добираем свежие ходы ниже отсечки
        usable = ctx.moves.filter(function (m) {
          return m && m.move && !seen[m.move] && noRepeat(m) &&
            typeof m.score === 'number' && m.score > -90000;
        });
      }
      if (!usable.length) usable = candidates;
      let best = null;
      for (const m of usable) {
        if (Date.now() > deadline && best) break;
        let sc = null;
        try {
          sc = scoreCandidate(before, m, ctx, us, enemy, escBefore, game, searcher, topScore);
        } catch (e) {
          sc = null;
        }
        if (!sc) continue;
        if (!best || sc.s > best.s ||
            (sc.mateLine && best.mateLine && sc.mateLine.mateIn < best.mateLine.mateIn)) {
          best = sc;
        }
      }

      if (!best) return null;

      // страховка от блаундера: если стиль выбрал ход заметно хуже движка
      // и это не мат и не жертва — отдаём лучший ход движка
      const styleSacOK = best.topSac || best.checkSac || best.forceRecap ||
        ((ctx.aggression || 0) >= 0.5 && best.sacLoss >= 200 && best.sacPressure &&
          best.m.score >= topScore - (ctx.sacBudget || 180));
      if (!best.immediateMate && !best.mateLine && !styleSacOK && best.m.score < topScore - 140) {
        const safe = usable
          .filter(function (c) {
            if (c.score < topScore - 30) return false;
            const a2 = applyUci(before, c.move);
            return !queenGrabRefutes(before, a2, c.move, us);
          })
          .sort(function (a, b) { return b.score - a.score; })[0];
        if (safe) {
          const after = applyUci(before, safe.move);
          if (after) {
            const f = attackEval(before, after, us, enemy, escBefore);
            best = {
              m: safe, after: after, f: f, s: safe.score,
              mateLine: null, immediateMate: isMate(after), sacLoss: 0,
              brilliant: false, queenGrab: false, escapeAfter: f.escapeAfter,
              target: kingSq(after, enemy),
              planType: 'hunt', fenAfter: after.fen()
            };
          }
        }
      }

      // план на следующий ход
      remember(game, ctx.fen, us, enemy, best, best.mateLine);
      saveStore();

      let reason;
      if (best.immediateMate) reason = 'мат';
      else if (best.mateLine) reason = 'форсированный мат в ' + (1 + Math.ceil(best.mateLine.mateIn / 2));
      else if (best.queenGrab) reason = 'пешка атакует ферзя, но ферзь гибнет';
      else if (best.topSac) reason = 'жертва-завлечение';
      else if (best.checkSac) reason = 'шах-жертва';
      else if (best.forceRecap) reason = 'жертва с вынужденным взятием';
      else if ((game.sacChain || 0) >= 2) reason = 'цепочка жертв ×' + game.sacChain;
      else if (best.sacLoss >= 200) reason = 'жертва за атаку';
      else if (game.plan && game.plan.type === 'net') reason = 'план: сеть на короля';
      else if (game.plan && game.plan.type === 'mate') reason = 'план: матовая атака';
      else reason = 'план: давление';

      return {
        move: best.m.move,
        pv: best.m.pv || best.m.move,
        score: best.m.score,
        reason: reason,
        brilliant: best.brilliant
      };
    }
  };
})();
