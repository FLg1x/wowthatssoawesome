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
  const LS_KEY = 'ca_brilliant_memory_ls_v1';   // зеркало: переживает перезагрузку вкладки
  const LS_TTL = 45 * 60 * 1000;                // зеркало старше 45 минут не восстанавливаем
  const TIME_BUDGET = 460;   // мс на один choose
  const NODE_CAP = 65000;    // узлов поиска на один choose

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

  // ── планирование: дерево «мой ход → его ответ → мой ход → …» ────
  // Узел, в котором ход у нас: { turn: us, move: uci, kids: {егоUci: узел},
  //                                mateIn: наши ходы до мата, sacs, forced }
  // Узел, в котором ход у соперника: { turn: enemy, move: null, kids: {...}, ... }
  // Корень всегда строится на позиции ПОСЛЕ нашего хода, т.е. очередь соперника.
  const OUR_BRANCH = 5;     // ветвление на нашей стороне
  const THEIR_BRANCH = 3;   // ветвление на стороне соперника
  const COMBO_PLIES = 4;    // наш выбор → его ответ → подготовка → его ответ → жертва/мат
  const COMBO_NODES = 4000; // узлов на один combo-поиск
  const COMBO_QUOTA = 3;    // не больше 3 combo-поисков на один choose

  // REAL price of a move, by static exchange evaluation: 0 = we give nothing,
  // > 0 = how much material we actually hand over after the sequence settles.
  // Unlike the old "landed on a square attacked by the enemy" test, this one
  // counts what we took on the way — so Rxe5 followed by ...d6 winning the
  // rook back is a sacrifice, but Bxg6 fxg6 with nothing to recapture is
  // priced at the bishop minus the pawn, and a favourable trade is priced 0.
  // Depth 3 here (the scorer uses 5): the tree only needs the bucket
  // "is this a real giveaway", not the exact number.
  const SAC_CACHE = new Map();
  function sacCost(before, uci, us, afterPre) {
    const key = before.fen() + '|' + uci;
    const hit = SAC_CACHE.get(key);
    if (hit !== undefined) return hit;
    const after = afterPre || applyUci(before, uci);
    let cost = 0;
    if (after) {
      const to = uci.slice(2, 4);
      const landed = after.get(to);
      if (landed && landed.color === us && landed.type !== 'k') {
        const enemy = opp(us);
        if (attacked(after, to, enemy)) {
          const captured = before.get(to);
          const theirBest = seeRec(after, to, enemy, 3);
          const net = (captured ? val(captured.type) : 0) - theirBest;
          if (net < 0) cost = -net;
        }
      }
    }
    if (SAC_CACHE.size > 6000) SAC_CACHE.clear();
    SAC_CACHE.set(key, cost);
    return cost;
  }

  function worstKey(n) {
    const keys = n && n.kids ? Object.keys(n.kids) : [];
    if (!keys.length) return null;
    let worst = keys[0];
    for (const k of keys) {
      if ((n.kids[k].mateIn || 0) > (n.kids[worst].mateIn || 0)) worst = k;
    }
    return worst;
  }


  // все наши ходы плана по наихудшей ветке — для «играем по плану»
  function planLineMoves(plan, us) {
    const out = [];
    let n = plan && plan.node;
    const guard = [];
    while (n && guard.indexOf(n) < 0 && out.length < 8) {
      guard.push(n);
      if (n.turn === us) {
        if (n.move) out.push(n.move);
        const k = worstKey(n);
        n = k ? n.kids[k] : null;
      } else {
        const k = worstKey(n);
        n = k ? n.kids[k] : null;
      }
    }
    return out;
  }

  function sanOf(g, uci) {
    if (!g) return uci;
    try {
      const c = mk(g.fen());
      const mv = c.move(moveObj(uci));
      return mv && mv.san ? mv.san : uci;
    } catch (e) { return uci; }
  }


  // SAN-строка плана: «Qd8+ …Kxd8 Ne6#». fromIdx — с какого шага печатать
  // (для комбо fromIdx = plan.idx: вход мы уже сделали).
  function flatPlanSan(before, plan, fromIdx) {
    if (!before || !plan || !plan.moves) return null;
    const out = [];
    let g = before;
    for (let i = fromIdx || 0; i < plan.moves.length && out.length < 7; i++) {
      if (!g || !plan.moves[i]) break;
      out.push(sanOf(g, plan.moves[i]));
      g = applyUci(g, plan.moves[i]);
      if (!g) break;
      const a = plan.answers && plan.answers[i];
      if (a) {
        out.push('…' + sanOf(g, a));
        g = applyUci(g, a);
      }
    }
    return out.length ? out : null;
  }

  // ход соперника между двумя позициями — чтобы двигать план по факту
  function oppReply(fromFen, toFen) {
    if (!fromFen || !toFen || fromFen === toFen) return null;
    const g = mk(fromFen);
    if (!g) return null;
    let moves = [];
    try { moves = g.moves({ verbose: true }); } catch (e) { return null; }
    for (const m of moves) {
      const after = applyUci(g, uciOf(m));
      if (after && after.fen() === toFen) return uciOf(m);
    }
    return null;
  }

  function Searcher(deadline, nodeCap) {
    this.deadline = deadline;
    this.nodeCap = nodeCap;
    this.nodes = 0;
    this.combos = 0;   // сколько планов построено за этот choose
    this.memo = new Map();
  }

  // наши кандидаты: форсирующие всегда; тихая «подготовка» — только когда
  // у соперника тесно (иначе это просто шум в дереве)
  Searcher.prototype.ourMoves = function (g, us, enemy, moves, all, quiet) {
    const out = [];
    const esc = escapeCount(g, enemy);
    for (const m of moves) {
      const san = m.san || '';
      const forcing = !!(m.captured || m.promotion || san.indexOf('+') >= 0 || san.indexOf('#') >= 0);
      if (forcing) {
        let w = 100;
        if (san.indexOf('#') >= 0) w += 300;
        if (san.indexOf('+') >= 0) w += 60;
        if (m.captured) w += val(m.captured) / 10;
        out.push({ m: m, w: w, quiet: false });
        continue;
      }
      if (!quiet || all) continue; // строгий мат ищет только форсирующие — как раньше
      const after = applyUci(g, uciOf(m));
      if (!after) continue;
      let gain = 0;
      const z2 = kingZone(after, enemy);
      for (const sq of z2) {
        if (attacked(after, sq, us) && !attacked(g, sq, us)) gain++;
      }
      const escDrop = esc - escapeCount(after, enemy);
      const sac = sacCost(g, uciOf(m), us, after);
      if (gain > 0 || escDrop > 0 || sac >= 100) {
        out.push({ m: m, w: 20 + gain * 8 + escDrop * 12 + (sac >= 100 ? 15 : 0), quiet: true });
      }
    }
    out.sort(function (a, b) {
      if (a.quiet !== b.quiet) return a.quiet ? 1 : -1;
      return b.w - a.w;
    });
    const lim = all ? moves.length : (quiet ? OUR_BRANCH : OUR_BRANCH - 2);
    return out.slice(0, lim).map(function (x) { return x.m; });
  };

  // ответы соперника, которые реально меняют дело (для combo-плана)
  Searcher.prototype.theirMoves = function (g, us, moves) {
    const enemy = opp(us);
    const scored = [];
    for (const m of moves) {
      let w = 0;
      const san = m.san || '';
      if (m.captured) w += 40 + val(m.captured) / 10;
      if (m.piece === 'k') w += 30;                 // побег короля
      if (san.indexOf('+') >= 0) w += 25;           // шах нам
      if (m.promotion) w += 20;
      const victim = g.get(m.to);
      if (victim && victim.color === us) w += 10;
      scored.push({ m: m, w: w });
    }
    scored.sort(function (a, b) { return b.w - a.w; });
    return scored.slice(0, THEIR_BRANCH).map(function (x) { return x.m; });
  };

  // очередь соперника: all=true → мат обязан быть против ЛЮБОЙ защиты;
  // all=false → держим ветки, где план жив, и помечаем неполноту как forced=false
  Searcher.prototype.theirs = function (g, us, plies, all, moves) {
    const enemy = opp(us);
    const list = all ? moves : this.theirMoves(g, us, moves);
    const kids = Object.create(null);
    let ok = 0, worst = 0, sacs = 0;
    for (const m of list) {
      const after = applyUci(g, uciOf(m));
      if (!after) { if (all) return null; continue; }
      const sub = this.tree(after.fen(), us, plies - 1, all);
      if (!sub) { if (all) return null; continue; }
      kids[uciOf(m)] = sub;
      ok++;
      if (sub.mateIn > worst) { worst = sub.mateIn; sacs = sub.sacs || 0; }
    }
    if (!ok) return null;
    return {
      turn: enemy, move: null, kids: kids,
      mateIn: worst, sacs: sacs,
      forced: all ? true : (list.length === moves.length && ok === list.length),
      cover: moves.length ? ok / moves.length : 1
    };
  };

  // очередь us: выбираем лучший наш ход (короткий мат, больше жертв)
  Searcher.prototype.ours = function (g, us, plies, all, moves) {
    const enemy = opp(us);
    // тихая «подготовка» имеет смысл, только когда королю соперника уже тесно
    const quiet = !all && escapeCount(g, enemy) <= 3;
    const list = this.ourMoves(g, us, enemy, moves, all, quiet);
    let best = null;
    for (const m of list) {
      const uci = uciOf(m);
      const after = applyUci(g, uci);
      if (!after) continue;
      const sac = sacCost(g, uci, us, after) >= 100 ? 1 : 0;
      if (isMate(after)) {
        const node = { turn: us, move: uci, kids: null, mateIn: 1, sacs: sac, forced: true, cover: 1 };
        if (!best || node.mateIn < best.mateIn) best = node;
        if (all) break;
        continue;
      }
      const child = this.tree(after.fen(), us, plies - 1, all);
      if (!child) continue;
      const node = {
        turn: us, move: uci, kids: child.kids,
        mateIn: 1 + child.mateIn,
        sacs: sac + (child.sacs || 0),
        forced: child.forced,
        cover: child.cover
      };
      if (!best || node.mateIn < best.mateIn ||
          (node.mateIn === best.mateIn && node.sacs > best.sacs) ||
          (node.mateIn === best.mateIn && node.sacs === best.sacs && node.cover > best.cover)) {
        best = node;
      }
      if (all && best.mateIn === 1) break;
    }
    return best;
  };

  Searcher.prototype.tree = function (fen, us, plies, all) {
    if (this.nodes++ > this.nodeCap) throw 'CA_NODE_CAP';
    if (Date.now() > this.deadline) throw 'CA_TIMEOUT';
    if (plies <= 0) return null;
    const key = fen + '|' + plies + '|' + (all ? 1 : 0);
    if (this.memo.has(key)) return this.memo.get(key);

    const g = mk(fen);
    if (!g) { this.memo.set(key, null); return null; }
    if (isMate(g)) {
      const res = g.turn() === us ? null
        : { turn: g.turn(), move: null, kids: null, mateIn: 0, sacs: 0, forced: true, cover: 1 };
      this.memo.set(key, res);
      return res;
    }
    if (isStale(g) || isDraw(g)) { this.memo.set(key, null); return null; }

    let moves = [];
    try { moves = g.moves({ verbose: true }); } catch (e) { moves = []; }
    if (!moves.length) { this.memo.set(key, null); return null; }

    const res = g.turn() === us
      ? this.ours(g, us, plies, all, moves)
      : this.theirs(g, us, plies, all, moves);
    this.memo.set(key, res);
    return res;
  };

  // строгий форс-мат (как раньше): все защиты перебраны, line не нужна —
  // вместо неё дерево; mateIn = число наших ходов до мата
  Searcher.prototype.mate = function (fen, us, plies) {
    return this.tree(fen, us, plies, true);
  };

  // комбинация: подготовка (тихий ход) → жертва → мат. Ответы соперника
  // режутся по релевантности, поэтому forced может оказаться false.
  Searcher.prototype.combo = function (fen, us, plies, nodeBudget) {
    const cap = this.nodeCap;
    this.nodeCap = this.nodes + nodeBudget;
    try {
      return this.tree(fen, us, plies, false);
    } finally {
      this.nodeCap = cap;
    }
  };

  // ── память партии ───────────────────────────────────────────────
  function loadStore() {
    try {
      let o = null;
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(MEM_KEY);
        if (raw) o = JSON.parse(raw);
      }
      if (o && typeof o === 'object') return o;
      // вкладку перезагрузили — sessionStorage пуст, поднимаем зеркало из
      // localStorage, пока оно свежее. gameState() сама сбросит game, если
      // fullmove откатился (новая партия), так что протухший план не выживет.
      if (typeof localStorage !== 'undefined') {
        const lraw = localStorage.getItem(LS_KEY);
        if (lraw) {
          const lo = JSON.parse(lraw);
          if (lo && lo.savedAt && Date.now() - lo.savedAt < LS_TTL &&
              lo.store && typeof lo.store === 'object') {
            return lo.store;
          }
        }
      }
    } catch (e) {}
    return { game: null, games: 0, brilliant: 0 };
  }

  let STORE = null;
  function store() {
    if (!STORE) STORE = loadStore();
    return STORE;
  }

  function saveStore() {
    const s = store();
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(MEM_KEY, JSON.stringify(s));
    } catch (e) {}
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LS_KEY, JSON.stringify({ savedAt: Date.now(), store: s }));
      }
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

  // дерево плана → плоские шаги [{our, reply}] по наихудшей для соперника ветке.
  // Корень строится на позиции после нашего хода, поэтому первый шаг — это
  // уже следующий наш ход, а не тот, которым мы вошли в дерево.
  function comboSteps(tree, us) {
    const steps = [];
    let n = tree && tree.node ? tree.node : tree;
    const guard = [];
    while (n && guard.indexOf(n) < 0 && steps.length < 6) {
      guard.push(n);
      if (n.turn === us) {
        if (!n.move) break;
        const k = worstKey(n);
        steps.push({ our: n.move, reply: k || null });
        n = k ? n.kids[k] : null;
      } else {
        const k = worstKey(n);
        if (!k) break;
        n = n.kids[k];
      }
    }
    return steps;
  }

  // план хранится как два параллельных списка: moves — наши ходы,
  // answers — ожидаемые ответы соперника после каждого. idx — указатель на
  // наш следующий сыгранный ход (moves[idx-1] сыграли, moves[idx] играем).
  function planCurrentMove(game) {
    const plan = game && game.plan;
    if (!plan) return null;
    if (plan.moves && plan.moves.length) {
      return plan.idx < plan.moves.length ? plan.moves[plan.idx] : null;
    }
    if (plan.ourMoves && plan.ourMoves.length) return plan.ourMoves[0];
    return null;
  }

  // соперник ответил — сверяем факт с деревом и сдвигаем план.
  // idx — индекс нашего следующего хода: moves[idx] мы только что сыграли,
  // answers[idx] — то, как соперник обязан был ответить, moves[idx+1] — дальше.
  function comboTick(game, fen, enemy) {
    const plan = game.plan;
    // та же позиция (повторный вызов) или ещё не было ответа соперника — план не двигаем
    if (fen === game.lastPick.fenAfter || fen === game.lastPick.fen) return;
    const g = mk(fen);
    if (!g) { game.plan = null; return; }
    if (kingSq(g, enemy) !== plan.target) { game.plan = null; return; }

    const i = plan.idx || 0;
    const played = plan.moves[i];
    if (!played) { game.plan = null; return; }

    if (game.lastPick.move !== played) {
      plan.fails = (plan.fails || 0) + 1;   // свернули с задуманной линии
      game.fails++;
      if (plan.fails >= 2) game.plan = null;
      return;
    }
    const want = plan.answers && plan.answers[i];
    const reply = oppReply(game.lastPick.fenAfter, fen);
    if (want && reply && reply !== want) {
      // выбрал другую защиту: идею не бросаем, но дальше сверяемся с доской
      plan.stale = true;
      plan.fails = (plan.fails || 0) + 1;
      game.fails++;
    } else {
      plan.hits = (plan.hits || 0) + 1;
      game.hits++;
      plan.fails = 0;
      plan.stale = false;
    }
    plan.idx = i + 1;
    if (plan.fails >= 2 || plan.idx >= plan.moves.length) game.plan = null;
  }

  function planProgress(game, fen, enemy) {
    if (!game.plan || !game.lastPick) return;
    // план — не реликвия: он обязывает нас ровно три наших хода, дальше
    // сверяемся с доской, а не с тем, что когда-то нарисовало дерево
    const ply = parseInt(String(fen).split(' ')[5], 10) || 1;
    if (game.plan.createdPly != null && ply - game.plan.createdPly > 3) {
      game.plan = null;
      return;
    }
    if (game.plan.type === 'combo' && game.plan.moves) {
      comboTick(game, fen, enemy);
      return;
    }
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
    const cur = planCurrentMove(game);
    if (cur === moveUci && plan.type === 'combo') {
      // следующий ход собственной многоходовки — дороже любого локального «красивого» хода
      bonus += plan.stale ? 120 : 520 + Math.min(150, (plan.hits || 0) * 30);
    } else if (plan.type === 'combo' && !plan.stale) {
      bonus -= 140;   // не сворачиваем с линии ради импульса
    } else if (cur === moveUci || (plan.ourMoves && plan.ourMoves.indexOf(moveUci) >= 0)) {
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
    if (pick.combo && pick.combo.node) {
      // задуманная комбинация: вход + будущие наши ходы и ожидаемые защиты
      const steps = comboSteps(pick.combo.node, us);
      const root = pick.combo.node;
      const entryReply = root.turn !== us ? worstKey(root) : null;
      const moves = [pick.move].concat(steps.map(function (s) { return s.our; }));
      const answers = [entryReply].concat(steps.map(function (s) { return s.reply; }));
      game.plan = moves.length > 1 ? {
        type: 'combo',
        target: pick.target,
        moves: moves,
        answers: answers,
        idx: 0,            // ходим moves[0] прямо сейчас
        hits: 0,
        fails: 0,
        mateIn: pick.combo.node.mateIn,
        sacs: pick.combo.node.sacs || 0,
        bestEscapes: pick.escapeAfter,
        createdPly: game.lastFullmove
      } : null;
    } else if (mateLine) {
      // дерево мата: наши ходы по наихудшей для соперника ветке
      game.plan = {
        type: 'mate',
        target: pick.target,
        ourMoves: planLineMoves({ node: mateLine }, us),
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
    if ((pick.sacLoss || 0) >= 150) {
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
    const forceRecap = sacLoss >= 160 && !queenGrab &&
      forcedRecapture(before, m.move, us);
    const chainLive = (game.sacChain || 0) >= 2 && m.score >= topScore - 260;
    const topSac = !queenGrab && m.score >= topScore - 45 && sacLoss >= 160 &&
      f.expo >= 1 && f.escapeAfter <= 4;
    const checkSac = !queenGrab && f.check && sacLoss >= 100 && f.escapeAfter <= 3;
    const sacPressure = f.check || f.expo >= 1 || f.escapeAfter <= 3;

    let mateLine = null;
    if (!immediateMate) {
      try {
        mateLine = searcher.mate(after.fen(), us, 4);
      } catch (e) { mateLine = null; }
    }
    const isMateLine = !!(immediateMate || mateLine);

    // собственный план: «хожу сюда → он защищается → ещё одна жертва → мат».
    // Строим только когда готового мата нет и у короля соперника есть куда бежать —
    // иначе это работа строгого mate().
    let combo = null;
    if (!immediateMate && !mateLine && searcher.combos < COMBO_QUOTA) {
      try {
        searcher.combos++;
        // в совете на вызов всего 110 мс — план строим в уменьшенном бюджете
        const budget = ctx.council ? 1500 : COMBO_NODES;
        const node = searcher.combo(after.fen(), us, COMBO_PLIES, budget);
        // обрезанное дерево — не доказательство: принимаем план только если мат
        // либо проверен против всех защит, либо покрыта большая часть ответов
        const sound = node && (node.forced || (node.cover || 0) >= 0.6);
        if (sound && node.mateIn >= 1 && node.mateIn <= 3 && (node.sacs || 0) >= 1) {
          combo = { node: node, fen: after.fen() };
        }
      } catch (e) { combo = null; }
    }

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
    if (sacLoss >= 160 && aggro > 0) s += aggro * Math.min(sacLoss, 700) * 0.11;

    if (immediateMate) s += 9000;
    else if (mateLine) s += 7000 - 140 * mateLine.mateIn;
    else if (combo) {
      const gain = 6200 - 260 * combo.node.mateIn + 120 * (combo.node.sacs || 0);
      s += combo.node.forced ? gain : gain * (0.35 + 0.45 * (combo.node.cover || 0));
    }

    if (queenGrab) s -= 420; // пешка «атакует ферзя», но наш ферзь гибнет — бландер
    if (forceRecap) s += 300; // жертва с вынужденным ответом — чистая идея
    if (chainLive && sacLoss >= 160) s += 150; // держим цепочку жертв, но не бесконечно
    if (topSac) s += 210; // жертва, которую движок всё равно ставит первым
    if (checkSac) s += 160; // шах-жертва: завлекаем короля
    // третья жертва подряд — только за мат, форсаж или топ-ход
    if ((game.sacChain || 0) >= 3 && sacLoss >= 160 &&
        !immediateMate && !mateLine && !forceRecap && !topSac && !checkSac) {
      s -= 150;
    }
    if (sacLoss >= 160 && !queenGrab) {
      // жертва оправдана только матом или сильной атакой при живой оценке
      if (immediateMate || mateLine) s += 900;
      else if (f.expo >= 2 && m.score >= topScore - 200) s += 260;
      else s -= Math.min(520, sacLoss * 0.28);
    }

    // план доводит до мата ценой материала — это и есть бриллиант
    const comboSac = !!combo && (combo.node.sacs || 0) >= 1 && sacLoss >= 100;
    const brilliant = !queenGrab &&
      (comboSac || checkSac ||
        (sacLoss >= 150 &&
          (immediateMate || !!mateLine || forceRecap ||
            (chainLive && (f.expo >= 1 || f.escapeAfter <= 3)) || topSac ||
            (m.score >= topScore - (200 + 260 * temp + 260 * aggro) &&
              (f.expo >= 2 || f.escapeAfter <= 1)))) ||
        (aggro >= 0.35 && sacLoss >= 150 && sacPressure &&
          m.score >= topScore - (ctx.sacBudget || 220)));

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
      planType: mateLine ? 'mate' : (combo ? 'combo' : (f.escapeAfter <= 1 ? 'net' : 'hunt')),
      combo: combo,
      fenAfter: after.fen()
    };
  }

  R.brilliant = {
    id: 'brilliant',
    name: 'Бриллиантовый',
    contempt: 62,
    margin: 250,
    bookCategories: ['mate', 'trap', 'aggressive', 'classic', 'positional'],

    choose: function (ctx) {
      if (!ctx || !ctx.fen || !ctx.moves || !ctx.moves.length) return null;
      if (typeof window.Chess === 'undefined') return null;
      const U = window.__CA_STYLE_UTIL__ || null;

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
        if (topScore - m.score > this.margin) continue;
        seen[m.move] = true;
        candidates.push(m);
      }
      const planned = planCurrentMove(game);
      if (planned && !seen[planned] && applyUci(before, planned)) {
        seen[planned] = true;
        candidates.push({
          move: planned,
          score: topScore - (game.plan.type === 'combo' ? 90 : 150),
          pv: planned,
          planMove: true
        });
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
      // сильные ходы первыми: если время/узлы кончатся, лучшие уже оценены
      usable = usable.slice().sort(function (a, b) {
        return (b.score || 0) - (a.score || 0);
      });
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
      // и это не мат и не жертва — отдаём лучший БЕЗОПАСНЫЙ ход движка
      const styleSacOK = best.topSac || best.checkSac || best.forceRecap ||
        ((ctx.aggression || 0) >= 0.35 && best.sacLoss >= 150 && best.sacPressure &&
          best.m.score >= topScore - (ctx.sacBudget || 220));
      if (!best.immediateMate && !best.mateLine && !styleSacOK && best.m.score < topScore - 200) {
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

      const plan = game.plan;
      // plan.idx — наш следующий ход: у свежего плана это 0 (тот самый ход,
      // который играем сейчас), у подхваченного из памяти — середина линии
      let startIdx = -1;
      if (plan && plan.type === 'combo' && plan.moves && plan.idx < plan.moves.length) {
        startIdx = plan.idx;
      }
      const line = startIdx >= 0 ? flatPlanSan(before, plan, startIdx) : null;
      let reason;
      if (best.immediateMate) reason = 'мат';
      else if (best.mateLine) reason = 'форсированный мат в ' + best.mateLine.mateIn;
      else if (line) reason = 'план: ' + line.join(' ');
      else if (best.queenGrab) reason = 'пешка атакует ферзя, но ферзь гибнет';
      else if (best.topSac) reason = 'жертва-завлечение';
      else if (best.checkSac) reason = 'шах-жертва';
      else if (best.forceRecap) reason = 'жертва с вынужденным взятием';
      else if ((game.sacChain || 0) >= 2) reason = 'цепочка жертв ×' + game.sacChain;
      else if (best.sacLoss >= 200) reason = 'жертва за атаку';
      else if (game.plan && game.plan.type === 'net') reason = 'план: сеть на короля';
      else if (game.plan && game.plan.type === 'mate') reason = 'план: матовая атака';
      else reason = 'план: давление';

      let pv = best.m.pv || best.m.move;
      if (startIdx >= 0) {
        const seq = [];
        for (let i = startIdx; i < plan.moves.length && seq.length < 9; i++) {
          seq.push(plan.moves[i]);
          if (plan.answers && plan.answers[i]) seq.push(plan.answers[i]);
        }
        if (seq.length) pv = seq.join(' ');
      }
      return {
        move: best.m.move,
        pv: pv,
        score: best.m.score,
        reason: reason,
        brilliant: best.brilliant
      };
    }
  };
})();
