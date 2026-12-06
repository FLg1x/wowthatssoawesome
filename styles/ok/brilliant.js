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

  // Ключ — первые три поля FEN, а не полный FEN: move-counter и номер хода
  // различают один и тот же эндшпиль, достигнутый разными путями, и при
  // полном ключе кэш промахивался почти всегда (это и было 2/3 времени узла).
  // Атака поля от часов не зависит, так что укрупнение ключа корректно.
  const attackCache = new Map();
  function attackMap(g, color) {
    const key = fenKey(g.fen()) + '|' + color;
    let map = attackCache.get(key);
    if (map) return map;
    map = Object.create(null);
    const moves = legalMoves(g, color);
    for (const m of moves) map[m.to] = true;
    if (attackCache.size > 4000) attackCache.clear();
    attackCache.set(key, map);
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
    const moves = legalMoves(g, color);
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

  // Кэш списков легальных ходов. Почти всё время статики уходило не на оценку,
  // а на повторную генерацию ходов одной и той же позиции: attackMap, luftCount,
  // attackersTo, queenGrabRefutes и forcedRecapture каждый собирали список
  // заново, плюс sideGame парсил FEN целиком. Ключ — posKey + сторона:
  // halfmove/fullmove часы на набор ходов не влияют, смена очереди влияет.
  const MOVE_CACHE = new Map();
  function legalMoves(g, color) {
    if (!g) return [];
    const parts = g.fen().split(' ');
    const side = color || parts[1];
    const key = parts.slice(0, 4).join(' ') + '|' + side;
    const hit = MOVE_CACHE.get(key);
    if (hit) return hit;
    let list = [];
    const gg = parts[1] === side ? g : sideGame(g, side);
    if (gg) {
      try { list = gg.moves({ verbose: true }) || []; } catch (e) { list = []; }
    }
    if (MOVE_CACHE.size > 3000) MOVE_CACHE.clear();
    MOVE_CACHE.set(key, list);
    return list;
  }

  // FEN после хода без сборки доски. wouldRepeat/repeatLevel нужен только ключ
  // посчитать, а клон на каждое сравнение в сортировке съедал больше, чем сама
  // оценка кандидатов.
  const AFTER_FEN = new Map();
  function applyFen(g, uci) {
    if (!g || !uci || uci.length < 4) return '';
    const key = posKey(g.fen()) + '|' + uci;
    const hit = AFTER_FEN.get(key);
    if (hit !== undefined) return hit;      // '' = ход нелегален
    let out = '';
    try {
      const c = mk(g.fen());
      if (c && c.move(moveObj(uci))) out = c.fen();
    } catch (e) { out = ''; }
    if (AFTER_FEN.size > 4000) AFTER_FEN.clear();
    AFTER_FEN.set(key, out);
    return out;
  }

  function fenKey(fen) { return (fen || '').split(' ').slice(0, 3).join(' '); }

  // Идентичность позиции для мемо поиска: поля 1–4 FEN (фигуры, очередь,
  // рокировки, взятие на проходе). Поля 5 и 6 (halfmove-часы и номер хода)
  // различают одну и ту же позицию, достигнувшуюся разными путями, — с полным
  // FEN транспозиции не схлопывались вообще, и это стоило примерно половины
  // узлов. Взятие на проходе оставляем в ключе: оно меняет набор легальных
  // ходов, а значит и доказательство. Halfmove-часы вне ключа могут дать
  // ложное «не ничья» на глубине 6 — на 6 полуходов правило 50 ходов не решает.
  function posKey(fen) { return (fen || '').split(' ').slice(0, 4).join(' '); }

  // сколько раз позиция после этого хода уже встречалась (0 — свежая)
  function repeatLevel(before, uci, counts) {
    if (!counts || !uci || !Object.keys(counts).length) return 0;
    const f = applyFen(before, uci);
    if (!f) return 0;
    return counts[fenKey(f)] || 0;
  }

  // если ход возвращает в уже виденную позицию — ищем второй по крутости ход
  function wouldRepeat(before, uci, counts) { return repeatLevel(before, uci, counts) > 0; }

  // своя история позиций: repeatCounts из ядра копятся только когда панель
  // видна, а стиль вызывают и в скрытом режиме, плюс опрос каждые 400 мс
  // пропускает быстрые ходы. Ключ — первые 3 поля FEN, как в ядре.
  function noteSeen(game, k) {
    if (!game.seen) game.seen = {};
    game.seen[k] = (game.seen[k] || 0) + 1;
    const keys = Object.keys(game.seen);
    for (let i = 0; i < keys.length - 120; i++) delete game.seen[keys[i]];
    if (game.seen[k] == null) game.seen[k] = 1;
    return game.seen[k];
  }

  // сколько раз мы уже СТОИМ в этой позиции (наш ход). Повторный choose на
  // той же позиции счётчик не накручивает: иначе «верни тот же ход» сам
  // выглядел бы как цикл.
  function notePosition(game, fen) {
    const k = fenKey(fen);
    if (game.lastKey === k) return (game.seen && game.seen[k]) || 1;
    game.lastKey = k;
    return noteSeen(game, k);
  }

  // позиция ПОСЛЕ нашего хода считается наравне: цикл «наш ход → его ответ»
  // возвращается именно сюда, а наша очередь при этом выглядит новой. Без
  // этой записи ладья a8/b8 против короля g1/h1 крутится вечно — wouldRepeat
  // смотрит на позицию после хода, а в истории её никогда не было.
  function noteAfter(game, fen) {
    if (!fen) return 0;
    const k = fenKey(fen);
    // повторный choose на той же позиции не накручивает счётчик: иначе
    // законный ход станет «повтором» просто потому, что мы переспросили
    if (game.lastAfterKey === k) return (game.seen && game.seen[k]) || 1;
    game.lastAfterKey = k;
    return noteSeen(game, k);
  }

  // история ядра + наша собственная, по максимуму счётчиков
  function countsFor(game, ctx) {
    const out = Object.assign({}, (ctx && ctx.repeatCounts) || {});
    if (game && game.seen) {
      for (const k in game.seen) if ((out[k] || 0) < game.seen[k]) out[k] = game.seen[k];
    }
    return out;
  }

  function promote(g, from, to) {
    const p = g.get(from);
    if (p && p.type === 'p' && (to[1] === '8' || to[1] === '1')) return 'q';
    return undefined;
  }


  //强制 взятие: после нашей жертвы у соперника нет защит, кроме как взять
  function forcedRecapture(before, uci, us, afterPre) {
    const after = afterPre || applyUci(before, uci);
    if (!after) return false;
    const to = uci.slice(2, 4);
    const moves = legalMoves(after, opp(us));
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
    const moves = legalMoves(g, color);
    const out = [];
    for (const m of moves) {
      if (m.to === sq) out.push({ from: m.from, type: m.piece });
    }
    return out;
  }

  // SEE на живой доске. Раньше здесь был mk(g.fen()) на каждого атакующего
  // на каждой глубине — при размене 4-х пешек это десятки полных разборов FEN
  // на один вызов, и именно эта функция съедала бюджет до того, как дерево
  // успевало сделать первый узел. undo() есть и в 0.10.x, и в 1.x; если его
  // нет, откатываемся на медленный, но верный путь через клон.
  function seeRec(g, sq, color, depth) {
    if (depth <= 0) return 0;
    const atk = attackersTo(g, sq, color);
    if (!atk.length) return 0;
    const canUndo = typeof g.undo === 'function';
    let best = 0;
    for (const a of atk) {
      const target = g.get(sq);
      const gain = target ? val(target.type) : 0;
      let sub;
      if (canUndo) {
        let mv = null;
        try { mv = g.move({ from: a.from, to: sq, promotion: promote(g, a.from, sq) }); } catch (e) { mv = null; }
        if (!mv) continue;
        sub = seeRec(g, sq, opp(color), depth - 1);
        g.undo();
      } else {
        const g2 = mk(g.fen());
        let mv = null;
        try { mv = g2.move({ from: a.from, to: sq, promotion: promote(g2, a.from, sq) }); } catch (e) { mv = null; }
        if (!mv) continue;
        sub = seeRec(g2, sq, opp(color), depth - 1);
      }
      const net = gain - sub;
      if (net > best) best = net;
    }
    return best;
  }

  // < 0 — жертва; -900 значит «отдаём ферзя»
  function sacrificeNet(before, uci, us, afterPre) {
    const after = afterPre || applyUci(before, uci);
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

    const moves = legalMoves(after, opp(us));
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
  const THEIR_BRANCH = 3;   // ветвление на стороне соперника (идея, не доказательство)
  // Потолок на защиту в prove. Раньше обязательными считались ВСЕ взятия доски:
  // 12–18 ответов в типовой позиции, дерево на 6 полуходов giving ~10^5 узлов
  // при бюджете 4000 — доказательство падало по CA_NODE_CAP на каждой попытке,
  // отсюда proves=0 во всех прогонах. Теперь обязательны только ответы,
  // которыми план реально опровергается (theirRefutes), а потолок относится
  // к тихим доборам.
  const THEIR_STRICT = 8;
  // plies считаются полуходами ОТ ПОЗИЦИИ ПОСЛЕ НАШЕГО ВХОДА. Значит 4 — это
  // защита → наш удар → защита → мат, т.е. вход + 2 наших хода: трёхходовую
  // комбинацию («подготовил → пожертвовал → мат») такое доказательство не
  // доставало ни при каком бюджете узлов. Гейт mateIn <= 3 был недостижим по
  // построению. 6 полуходов = вход + 3 наших хода.
  const COMBO_PLIES = 6;    // идея: подготовка → жертва → мат
  const COMBO_NODES = 1800; // узлов на один combo-поиск
  const COMBO_QUOTA = 4;    // идей строим больше — доказываем всё равно мало
  // Доказательство идёт лестницей 2 → 4 → 6 полуходов, и держится самое
  // глубокое успешное звено. Одна цельная попытка на 6 полуходов не проходила
  // ни разу (см. THEIR_STRICT), а мат в 2 после входа — это полноценный
  // бриллиант «жертва → любая защита → мат», и он теперь достижим.
  const PROVE_PLIES = 6;    // потолок лестницы: вход → защита → удар → защита → мат
  const PROVE_LADDER = [2, 4, 6];
  const PROVE_NODES = 9000; // узлов на одно доказательство, на всю лестницу
  const PROVE_QUOTA = 2;    // доказательства на один choose: prove теперь главный
  // 3, не 5: при 5 кандидатов глубокая фаза успевала съесть резерв до
  // доказательства (nodes=29 при ms=463). Доказательство важнее ширины.
  const SEARCH_TOP = 3;     // кандидатов допускаем до дерева
  // статика подешевела после кэша списков ходов, поэтому долю снижаем: резерв нужен дереву
  const STATIC_SHARE = 0.30;
  // Потолки на одну фазу внутри одного кандидата. Без них мат съедал весь
  // резерв и prove стартовал на прошедших часах — см. Searcher.prototype.at.
  // Мат самый дешёвый из трёх (он наполовину мемоизуется), доказательство
  // главное, поэтому ему достаём большую долю остатка.
  const MATE_MS = 50;
  const PROVE_MS = 260;
  const COMBO_MS = 55;
  const PAT_MAX = 8;        // шаблонных жертв добавляем сверх MultiPV
  const PAT_SAC_MIN = 100;  // ниже — не жертва, а размен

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
    this.hard = deadline;      // внешний предел: срезы фаз его не пересекают никогда
    this.nodeCap = nodeCap;
    this.nodes = 0;
    this.combos = 0;   // сколько идей построено за этот choose
    this.proves = 0;   // сколько доказательств потрачено
    this.proved = 0;   // сколько идей прошло доказательство
    this.memo = new Map();
  }

  // Режимы поиска:
  //   'strict' — все защиты, наши ходы только форсирующие (готовый мат)
  //   'prove'  — все взятия/шахи/побеги соперника + тихие до THEIR_STRICT,
  //              наши ходы форсирующие и подготовка. Это ДОКАЗАТЕЛЬСТВО:
  //              именно здесь ловится «а если он возьмёт не пешкой, а слоном».
  //   'combo'  — обрезанные защиты, быстрая генерация идеи. forced=false.
  // наши кандидаты: форсирующие всегда; тихая «подготовка» — только когда
  // у соперника тесно (иначе это просто шум в дереве)
  const SAC_LIVE_CACHE = new Map();

  // Цена хода на живой доске: m — УЖЕ СДЕЛАННЫЙ ход, g — позиция ПОСЛЕ него.
  // Позиция после хода вместе с ходом однозначно задаёт и «что мы взяли», и
  // «кто берёт обратно» (это просто undo), так что ключ (после-позиция | uci)
  // корректен и клон «до» не нужен.
  function sacCostLive(g, m, us) {
    const to = m.to;
    const landed = g.get(to);
    if (!landed || landed.color !== us || landed.type === 'k') return 0;
    const enemy = opp(us);
    if (!attacked(g, to, enemy)) return 0;
    const key = fenKey(g.fen()) + '|' + uciOf(m);
    const hit = SAC_LIVE_CACHE.get(key);
    if (hit !== undefined) return hit;
    const theirGain = seeRec(g, to, enemy, 3);
    const net = (m.captured ? val(m.captured) : 0) - theirGain;
    const cost = net < 0 ? -net : 0;
    if (SAC_LIVE_CACHE.size > 6000) SAC_LIVE_CACHE.clear();
    SAC_LIVE_CACHE.set(key, cost);
    return cost;
  }

  // Тихая «подготовка» годится, только если вскрывает линию на короля,
  // отнимает побег или сама является жертвой. coveredNow — какие поля зоны
  // короля были атакованы ДО хода: считаем один раз на узел, а не на кандидата.
  function prepScore(g, us, zone, coveredNow, esc, m) {
    const enemy = opp(us);
    let gain = 0;
    for (let i = 0; i < zone.length; i++) {
      if (!coveredNow[i] && attacked(g, zone[i], us)) gain++;
    }
    const escDrop = esc - escapeCount(g, enemy);
    const sac = sacCostLive(g, m, us);
    if (!(gain > 0 || escDrop > 0 || sac >= PAT_SAC_MIN)) return 0;
    return 20 + gain * 8 + escDrop * 12 + (sac >= PAT_SAC_MIN ? 15 : 0);
  }

  Searcher.prototype.ourMoves = function (g, us, enemy, moves, mode, quiet) {
    const out = [];
    const strict = mode === 'strict';
    if (!quiet || strict) {
      // форсирующие считаем без всякой доски: захват/шах/превращение/мат
      for (const m of moves) {
        const san = m.san || '';
        if (!(m.captured || m.promotion || san.indexOf('+') >= 0 || san.indexOf('#') >= 0)) continue;
        let w = 100;
        if (san.indexOf('#') >= 0) w += 300;
        if (san.indexOf('+') >= 0) w += 60;
        if (m.captured) w += val(m.captured) / 10;
        out.push({ m: m, w: w, quiet: false });
      }
    } else {
      const esc = escapeCount(g, enemy);
      const zone = kingZone(g, enemy);
      const coveredNow = [];
      for (const sq of zone) coveredNow.push(attacked(g, sq, us));
      const canUndo = typeof g.undo === 'function';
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
        let w = 0;
        if (canUndo) {
          let mv = null;
          try { mv = g.move(moveObj(uciOf(m))); } catch (e) { mv = null; }
          if (mv) { w = prepScore(g, us, zone, coveredNow, esc, m); g.undo(); }
        } else {
          const after = applyUci(g, uciOf(m));
          if (after) w = prepScore(after, us, zone, coveredNow, esc, m);
        }
        if (w > 0) out.push({ m: m, w: w, quiet: true });
      }
    }
    out.sort(function (a, b) {
      if (a.quiet !== b.quiet) return a.quiet ? 1 : -1;
      return b.w - a.w;
    });
    const lim = strict ? moves.length : OUR_BRANCH;
    return out.slice(0, lim).map(function (x) { return x.m; });
  };

  // ответы соперника, которые реально меняют дело (для combo-идеи)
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



  // Опровержения для prove. Инвариант прежний: всё, чем план может рассыпаться,
  // перебирается целиком и по этим веткам список не режется. Но «рассыпается» —
  // это не «любое взятие на другом конце доски», а четыре конкретных случая:
  //   • побег короля (мы строили мат в нете, король вышел — нет нета);
  //   • шах нам (форсаж теряется, темп уходит);
  //   • взятие нашей фигуры, которая АТАКУЕТ хоть одно поле зоны короля — то есть
  //     именно она даёт мат, крышит побег или держит линию. Фигура может стоять
  //     в другом конце доски (слон на b2 по большой диагонали, конь на d5,
  //     накрывающий f7), поэтому «стоит в зоне» тут ни при чём: считаем по
  //     покрытию зоны, а не по её клетке.
  //   • взятие нашей тяжёлой фигуры (материал, на котором держится оценка линии).
  // must не режется никогда, поэтому forced=true по построению верно для этих
  // классов. Не покрыт только один класс — тихая блокировка нашей линии полем
  // вне зоны; такие ходы идут в rest под приоритетом и отсекаются THEIR_STRICT,
  // а cover показывает, насколько ветки реально обрезаны.
  // Список строится только по позиции — значит мемо по posKey остаётся верным.
  Searcher.prototype.theirRefutes = function (g, us, moves) {
    const enemy = opp(us);
    const zone = kingZone(g, enemy);
    const inZone = Object.create(null);
    for (const s of zone) inZone[s] = true;
    // am[s] = «поле s атаковано нами». Снятию подлежит та наша фигура, которая
    // это покрытие даёт: attackersTo возвращает её поле, а не клетку зоны, —
    // слон на b2 по большой диагонали давит на g7, сидя в другом конце доски.
    // Через board() не работаем: в chess.js 0.10.x его элементы отдаются без
    // .square, и такой перебор собирал undefined (это же отмечено у
    // queenGrabRefutes).
    const am = attackMap(g, us);
    const removable = Object.create(null);
    for (const s of zone) {
      if (!am[s]) continue;
      const at = attackersTo(g, s, us);
      for (const a of at) removable[a.from] = true;
    }
    const must = [];
    const rest = [];
    for (const m of moves) {
      const san = m.san || '';
      const givesCheck = san.indexOf('+') >= 0 || san.indexOf('#') >= 0;
      const victim = g.get(m.to);
      const takesUs = !!(victim && victim.color === us);
      if (m.piece === 'k' || givesCheck ||
          (takesUs && (removable[m.to] || victim.type === 'q' || victim.type === 'r'))) {
        must.push(m);
        continue;
      }
      let w = 0;
      if (takesUs) w += 14;          // берёт нашу фигуру, но не ту, что давит
      if (inZone[m.to]) w += 6;      // входит в зону короля
      rest.push({ m: m, w: w });
    }
    rest.sort(function (a, b) { return b.w - a.w; });
    const out = must.slice();        // must не режется никогда
    for (const x of rest) {
      if (out.length >= THEIR_STRICT) break;
      out.push(x.m);
    }
    return out;
  };

  // очередь соперника. Ходы делаем на живой доске и откатываем: раньше каждый
  // узел клонировал FEN через applyUci, а каждый клон — это полный разбор
  // строки. При 26 мс на узел дерево из 6 полуходов не укладывалось в бюджет
  // ни разу, и планировщик не запускался даже на 21-м узле.
  Searcher.prototype.theirs = function (g, us, plies, mode, moves) {
    const enemy = opp(us);
    const list = mode === 'combo' ? this.theirMoves(g, us, moves)
      : mode === 'prove' ? this.theirRefutes(g, us, moves)
      : moves;
    const kids = Object.create(null);
    let ok = 0, worst = 0, sacs = 0;
    const strict = mode !== 'combo';
    const canUndo = typeof g.undo === 'function';
    for (const m of list) {
      const uci = uciOf(m);
      let sub = null;
      if (canUndo) {
        let mv = null;
        try { mv = g.move(moveObj(uci)); } catch (e) { mv = null; }
        // move() бросает ДО изменения доски — откатывать нечего
        if (!mv) { if (strict) return null; continue; }
        try { sub = this.descend(g, us, plies - 1, mode); }
        finally { g.undo(); }
      } else {
        const after = applyUci(g, uci);
        if (!after) { if (strict) return null; continue; }
        sub = this.descend(after, us, plies - 1, mode);
      }
      if (!sub) { if (strict) return null; continue; }
      kids[uci] = sub;
      ok++;
      if (sub.mateIn > worst) { worst = sub.mateIn; sacs = sub.sacs || 0; }
    }
    if (!ok) return null;
    return {
      turn: enemy, move: null, kids: kids,
      mateIn: worst, sacs: sacs,
      // prove перебирает не буквально всё (тихих добираем до 10), но все
      // такические ответы — значит план держится против любого взятия/шаха/побега
      // prove покрывает все опровержения по построению (theirRefutes), поэтому
      // forced здесь — правда, а не «список случайно совпал с полным»: список
      // заведомо короче полного. В strict режим не режет ничего.
      forced: mode === 'prove' ? true
        : mode === 'strict' ? list.length >= moves.length
        : (list.length === moves.length && ok === list.length),
      cover: moves.length ? ok / moves.length : 1
    };
  };

  // очередь us: выбираем лучший наш ход (короткий мат, больше жертв)
  Searcher.prototype.ours = function (g, us, plies, mode, moves) {
    const enemy = opp(us);
    // тихая «подготовка» имеет смысл, только когда королю соперника уже тесно
    const quiet = mode !== 'strict' && escapeCount(g, enemy) <= 3;
    const list = this.ourMoves(g, us, enemy, moves, mode, quiet);
    const cut = mode !== 'combo';
    const canUndo = typeof g.undo === 'function';
    let best = null;
    for (const m of list) {
      const uci = uciOf(m);
      let node = null;
      if (canUndo) {
        let mv = null;
        try { mv = g.move(moveObj(uci)); } catch (e) { mv = null; }
        if (!mv) continue;
        try { node = this.ourNode(g, us, plies, mode, m, uci); }
        finally { g.undo(); }
      } else {
        const after = applyUci(g, uci);
        if (!after) continue;
        node = this.ourNode(after, us, plies, mode, m, uci);
      }
      if (!node) continue;
      if (!best || node.mateIn < best.mateIn ||
          (node.mateIn === best.mateIn && node.sacs > best.sacs) ||
          (node.mateIn === best.mateIn && node.sacs === best.sacs && node.cover > best.cover)) {
        best = node;
      }
      if (cut && best.mateIn === 1) break;
    }
    return best;
  };

  // один наш ход уже сделан, board — позиция после него
  Searcher.prototype.ourNode = function (board, us, plies, mode, m, uci) {
    const sac = sacCostLive(board, m, us) >= PAT_SAC_MIN ? 1 : 0;
    if (isMate(board)) {
      return { turn: us, move: uci, kids: null, mateIn: 1, sacs: sac, forced: true, cover: 1 };
    }
    const child = this.descend(board, us, plies - 1, mode);
    if (!child) return null;
    return {
      turn: us, move: uci, kids: child.kids,
      mateIn: 1 + child.mateIn,
      sacs: sac + (child.sacs || 0),
      forced: child.forced,
      cover: child.cover
    };
  };

  // Узел на ЖИВОЙ доске. Вход — позиция в g, выход — поддерево; g после
  // возврата всегда в том же состоянии, в каком была перед вызовом.
  Searcher.prototype.descend = function (g, us, plies, mode) {
    if (this.nodes++ > this.nodeCap) throw 'CA_NODE_CAP';
    // часы на каждом узле. Раньше троттлил раз в 64 — и это был мой же бак:
    // дедлайн горел ещё до старта дерева, а проверка срабатывала только на
    // 64-м узле, так что nodes=64 во всех прогонах означало «поиск не начался»,
    // а не «поиск уперся в кап». При 0.2 мс/узел цена Date.now() меньше процента
    if (Date.now() > this.deadline) throw 'CA_TIMEOUT';
    if (plies <= 0) return null;
    const key = posKey(g.fen()) + '|' + plies + '|' + mode;
    if (this.memo.has(key)) return this.memo.get(key);

    if (isMate(g)) {
      const res = g.turn() === us ? null
        : { turn: g.turn(), move: null, kids: null, mateIn: 0, sacs: 0, forced: true, cover: 1 };
      this.memo.set(key, res);
      return res;
    }
    if (isStale(g) || isDraw(g)) { this.memo.set(key, null); return null; }

    // список ходов через общий кэш: транспозиции на 6 полуходах повторяются
    // часто, а генерация — самая дорогая часть узла
    const moves = legalMoves(g, g.turn());
    if (!moves.length) { this.memo.set(key, null); return null; }

    const res = g.turn() === us
      ? this.ours(g, us, plies, mode, moves)
      : this.theirs(g, us, plies, mode, moves);
    this.memo.set(key, res);
    return res;
  };

  // Корень всегда на отдельном клоне: поиск ходит по доске make/undo, и
  // внешние before/after обязаны остаться нетронутыми. Бросок (таймаут или
  // кап по узлам) означает конец этого корня — клон выбрасывается целиком,
  // так что незакрытый undo наружу не утекает.
  Searcher.prototype.root = function (fen, us, plies, mode) {
    const g = mk(fen);
    if (!g) return null;
    return this.descend(g, us, plies, mode);
  };

  // строгий форс-мат (как раньше): все защиты перебраны, line не нужна —
  // вместо неё дерево; mateIn = число наших ходов до мата
  Searcher.prototype.mate = function (fen, us, plies) {
    return this.root(fen, us, plies, 'strict');
  };

  // комбинация-ИДЕЯ: подготовка (тихий ход) → жертва → мат. Ответы соперника
  // режутся по релевантности, поэтому forced может оказаться false. Идею
  // играем только после prove().
  Searcher.prototype.combo = function (fen, us, plies, nodeBudget) {
    const cap = this.nodeCap;
    this.nodeCap = this.nodes + nodeBudget;
    try {
      return this.root(fen, us, plies, 'combo');
    } finally {
      this.nodeCap = cap;
    }
  };

  // ДОКАЗАТЕЛЬСТВО идеи: каждое взятие, каждый шах и каждый побег короля
  // соперника перебраны. Возвращает дерево, в котором forced=true по тактическим
  // ответам, — им и играем. Не прошло — идеи нет, сколько бы cover ни показывал.
  // Временной срез фазы. Узлы считаются общим счётчиком, поэтому ограничивать
  // фазу узлами бессмысленно: дорогая позиция даёт 20 узлов за 200 мс, и кап
  // не срабатывает вовсе. Срез же гарантирует, что следующая фаза получит
  // остаток, а не просроченные часы. Жёсткий дедлайн не пересекается: сумма
  // срезов внутри одного choose всегда меньше бюджета.
  Searcher.prototype.at = function (slice, fn) {
    const d = this.deadline;
    this.deadline = Math.min(this.hard, slice);
    try { return fn(); } finally { this.deadline = d; }
  };

  Searcher.prototype.prove = function (fen, us, plies, nodeBudget) {
    const cap = this.nodeCap;
    this.nodeCap = this.nodes + nodeBudget;
    this.proves++;
    try {
      return this.root(fen, us, plies, 'prove');
    } finally {
      this.nodeCap = cap;
    }
  };

  // Лестница глубин. Звеня поднимаемся 2 → 4 → 6 и держим САМОЕ ГЛУБОКОЕ
  // успешное доказательство: успех на 2 полуходах не означает, что план держится
  // на 4, поэтому ранние звенья не дают права остановиться. Бросок (кап по узлам
  // или таймаут) снимает только текущее звено — предыдущее остаётся в руке.
  // Именно из-за отсутствия лестницы прошлая версия возвращала null целиком.
  Searcher.prototype.proveLadder = function (fen, us, maxPlies, nodeBudget) {
    const cap = this.nodeCap;
    this.nodeCap = this.nodes + nodeBudget;
    this.proves++;
    let best = null;
    try {
      for (const plies of PROVE_LADDER) {
        if (plies > maxPlies) break;
        if (Date.now() > this.deadline || this.nodes >= this.nodeCap) break;
        let node = null;
        try { node = this.root(fen, us, plies, 'prove'); } catch (e) { node = null; }
        if (node && node.mateIn >= 1) {
          node.provePlies = plies;
          best = node;
        }
      }
    } finally {
      this.nodeCap = cap;
    }
    return best;
  };

  // Проверенное дерево → готовые продолжения по фактическому ответу соперника.
  // Храним худшие ветки первыми: именно они те, на которых план раньше «ломался».
  function planBranch(root, us, cap) {
    const out = {};
    if (!root || root.turn === us || !root.kids) return out;
    const keys = Object.keys(root.kids).sort(function (a, b) {
      return (root.kids[b].mateIn || 0) - (root.kids[a].mateIn || 0);
    });
    for (let i = 0; i < keys.length && i < (cap || 8); i++) {
      const k = keys[i];
      const steps = comboSteps(root.kids[k], us);
      if (steps.length) {
        out[k] = {
          moves: steps.map(function (s) { return s.our; }),
          answers: steps.map(function (s) { return s.reply; })
        };
      }
    }
    return out;
  }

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
      // Plan is alive, not a script: prove() left us the refuted branches, so
      // an unexpected defence is a jump, not a failure. Only a reply we never
      // verified costs anything.
      const br = plan.branch && reply ? plan.branch[reply] : null;
      if (br && br.moves && br.moves.length) {
        plan.moves = br.moves;
        plan.answers = br.answers || [];
        plan.idx = 0;
        plan.jumps = (plan.jumps || 0) + 1;
        plan.hits = (plan.hits || 0) + 1;
        game.hits++;
        plan.fails = 0;
        plan.stale = false;
        return;
      }
      // такой защиты в доказанном дереве не было: дальше идти по старому
      // списку бессмысленно — позиция уже другая. План снимается целиком,
      // следующий choose построит новый от реальной доски.
      game.fails++;
      game.plan = null;
      return;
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
    // фиксируем и позицию после хода: без неё двухходовой цикл невидим
    noteAfter(game, pick.fenAfter);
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
      // доказанная комбинация: вход + будущие наши ходы и ожидаемые защиты,
      // плюс готовые продолжения на каждую проверенную защиту соперника
      const root = pick.combo.node;
      const steps = comboSteps(root, us);
      const entryReply = root.turn !== us ? worstKey(root) : null;
      const moves = [pick.move].concat(steps.map(function (s) { return s.our; }));
      const answers = [entryReply].concat(steps.map(function (s) { return s.reply; }));
      game.plan = moves.length > 1 ? {
        type: 'combo',
        target: pick.target,
        moves: moves,
        answers: answers,
        branch: planBranch(root, us, 8),
        idx: 0,            // ходим moves[0] прямо сейчас
        hits: 0,
        jumps: 0,
        fails: 0,
        mateIn: root.mateIn,
        sacs: root.sacs || 0,
        cover: root.cover || 0,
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

  // ── шаблоны жертв: ходы, которых нет в MultiPV ────────────────────
  // Стиль раньше видел только топ-3 движка, а красивая жертва в них не
  // попадает: движок её «не любит» ровно потому, что не докапывается до мата.
  // Здесь перебираем ВСЕ легальные ходы и оставляем те, что реально отдают
  // материал (sacCost по SEE) и при этом тактически меняют дело: шах, рост
  // давления на зону короля или отнятие побега. Дальше их оценивает обычный
  // scoreCandidate — то есть каждый проходит связку combo → prove.
  function sacPatterns(before, us, enemy, ctx, limit, deadline) {
    const out = [];
    const esc = escapeCount(before, enemy);
    if (esc > 5) return out;            // далеко до мата — шаблоны только шумят
    const moves = legalMoves(before, us);
    const zone = kingZone(before, enemy);
    const budget = (typeof ctx.sacBudget === 'number' ? ctx.sacBudget : 220) + 140;
    const cap = PAT_SAC_MIN + Math.round(160 * (typeof ctx.aggression === 'number' ? ctx.aggression : 0.6));
    let scanned = 0;
    for (const m of moves) {
      // цена жертвы не выше цены самой фигуры (при превращении — ферзя):
      // пешкой порог cap не взять, а это треть всех переборов
      if (val(m.promotion || m.piece) < cap) continue;
      // SEE на каждом ходе — половина статики; время кончилось — берём то,
      // что уже собрали, вместо пустого списка и съеденного резерва
      if (((++scanned) & 7) === 0 && deadline && Date.now() > deadline) break;
      const uci = uciOf(m);
      const after = applyUci(before, uci);
      if (!after) continue;
      const cost = sacCost(before, uci, us, after);
      if (cost < cap || cost > budget) continue;   // не жертва / слишком дорого
      const san = m.san || '';
      const chk = san.indexOf('+') >= 0 || san.indexOf('#') >= 0;
      let gain = 0;
      const z2 = kingZone(after, enemy);
      for (const sq of z2) {
        if (attacked(after, sq, us) && !attacked(before, sq, us)) gain++;
      }
      const escDrop = esc - escapeCount(after, enemy);
      if (!chk && gain === 0 && escDrop <= 0) continue;
      // щит: бьём пешку рядом с королём или вскрываем линию тяжёлой фигурой
      const victim = before.get(uci.slice(2, 4));
      const shieldBreak = !!(victim && victim.type === 'p' &&
        zone.indexOf(uci.slice(2, 4)) >= 0);
      let tag = 'жертва';
      if (chk) tag = 'шах-жертва';
      else if (shieldBreak) tag = 'пробой щита';
      else if (gain >= 2) tag = 'вскрытие линии';
      else if (escDrop > 0) tag = 'отнятие побега';
      else if (gain > 0) tag = 'устранение защитника';
      out.push({
        m: m, uci: uci,
        w: (chk ? 120 : 0) + gain * 26 + escDrop * 22 + (shieldBreak ? 40 : 0) - cost / 12,
        pattern: tag
      });
    }
    out.sort(function (a, b) { return b.w - a.w; });
    return out.slice(0, limit || PAT_MAX).map(function (x) {
      return { move: x.uci, pv: x.uci, score: 0, template: true, pattern: x.pattern };
    });
  }

  // phase='static' — только локальные признаки, без дерева. phase='deep' —
  // поверх статики запускается mate/combo/prove. Разделение обязательно:
  // статика на каждого кандидата это несколько клонов FEN (attackEval,
  // sacrificeNet, forcedRecapture, queenGrabRefutes, sacCost), и в едином
  // цикле она съедала весь бюджет ДО того, как поиск делал первый узел.
  function scoreCandidate(before, m, ctx, us, enemy, escBefore, game, searcher, topScore, phase) {
    const deep = phase !== 'static';
    const after = applyUci(before, m.move);
    if (!after) return null;

    const f = attackEval(before, after, us, enemy, escBefore);
    const immediateMate = isMate(after);
    const sacNet = sacrificeNet(before, m.move, us, after); // < 0 = жертва
    const sacLoss = sacNet < 0 ? -sacNet : 0;
    const queenGrab = queenGrabRefutes(before, after, m.move, us);
    const forceRecap = sacLoss >= 160 && !queenGrab &&
      forcedRecapture(before, m.move, us, after);
    const chainLive = (game.sacChain || 0) >= 2 && m.score >= topScore - 260;
    const topSac = !queenGrab && m.score >= topScore - 45 && sacLoss >= 160 &&
      f.expo >= 1 && f.escapeAfter <= 4;
    const checkSac = !queenGrab && f.check && sacLoss >= 100 && f.escapeAfter <= 3;
    const sacPressure = f.check || f.expo >= 1 || f.escapeAfter <= 3;

    let mateLine = null;
    // У мата теперь свой потолок, доли от остатка. Раньше его не было: один
    // кандидат уходил в mate на 4 полуходах, резерв кончался, и prove
    // стартовал просроченным — отсюда proves=1 / PROVED=0 во всех прогонах.
    const left0 = searcher.deadline - Date.now();
    const mateMs = Math.min(MATE_MS, Math.max(0, Math.round(left0 * 0.25)));
    if (!immediateMate && deep && mateMs > 10) {
      try {
        mateLine = searcher.at(Date.now() + mateMs, () => searcher.mate(after.fen(), us, 4));
      } catch (e) { mateLine = null; }
    }
    const isMateLine = !!(immediateMate || mateLine);

    // собственный план: «хожу сюда → ЛЮБАЯ его защита → ещё одна жертва → мат».
    // Двухстадийно. combo() быстро рисует идею на обрезанных ответах — её
    // берём в оборот только как зацепку. prove() перебирает все взятия, шахи
    // и побеги короля: вот результат и играем. Идея, которая рассыпается от
    // «а возьму-ка я слоном», до бонуса не доходит — cover больше не валюта.
    let combo = null;
    // Порядок важнее экономии. Раньше prove был вложен в combo: идея забирала
    // последний резерв, доказательство не начиналось, и наружу уходила
    // необоснованная метка. Теперь сначала ДОКАЗАТЕЛЬСТВО прямо на кандидате —
    // оно и есть вердикт, — а идея только как зацепка, если время осталось.
    // Остаток после мата делится между доказательством и идеей: доказательству
    // достаём почти всё, идее — остаток минус страховка на выход. Срез, а не
    // голый Date.now() < deadline: лестнице нужно дойти до звена 4 и 6, а на
    // общем дедлайне она обрывалась после первого же звена.
    const left1 = searcher.deadline - Date.now();
    const proveMs = Math.min(PROVE_MS, Math.max(0, left1 - 12));
    const provable = !immediateMate && !mateLine && deep && proveMs > 25 &&
      (sacLoss >= 100 || f.expo >= 2 || f.escapeAfter <= 2) &&
      searcher.proves < PROVE_QUOTA;
    if (provable) {
      const proof = searcher.at(Date.now() + proveMs, () =>
        searcher.proveLadder(after.fen(), us, PROVE_PLIES,
          ctx.council ? 2200 : PROVE_NODES));
      // Жертва уже совершена ходом m и в дереве от after не считается:
      // требовать proof.sacs >= 1 значило отбраковывать ровно ту линию,
      // ради которой всё затевалось («вход → любая защита → мат», sacs=0).
      // Поэтому засчитываем и внешнюю жертву: sacLoss по SEE на входе.
      if (proof && proof.mateIn >= 1 && proof.mateIn <= 3 &&
          ((proof.sacs || 0) >= 1 || sacLoss >= 100)) {
        searcher.proved++;
        combo = { node: proof, idea: proof, fen: after.fen() };
      }
    }
    const left2 = searcher.deadline - Date.now();
    const comboMs = Math.min(COMBO_MS, Math.max(0, left2 - 12));
    if (!combo && !immediateMate && !mateLine && deep && comboMs > 25 &&
        searcher.combos < COMBO_QUOTA) {
      try {
        searcher.combos++;
        // в совете на вызов всего 110 мс — идею строим в уменьшенном бюджете
        const nodes = ctx.council ? 900 : COMBO_NODES;
        const idea = searcher.at(Date.now() + comboMs, () =>
          searcher.combo(after.fen(), us, COMBO_PLIES, nodes));
        const left3 = searcher.deadline - Date.now();
        const proveMs2 = Math.min(PROVE_MS, Math.max(0, left3 - 12));
        if (idea && idea.mateIn >= 1 && idea.mateIn <= 3 && (idea.sacs || 0) >= 1 &&
            searcher.proves < PROVE_QUOTA && proveMs2 > 25) {
          const proof = searcher.at(Date.now() + proveMs2, () =>
            searcher.proveLadder(after.fen(), us, PROVE_PLIES,
              ctx.council ? 2200 : PROVE_NODES));
          if (proof && proof.mateIn >= 1 && proof.mateIn <= 3 &&
              ((proof.sacs || 0) >= 1 || sacLoss >= 100)) {
            searcher.proved++;
            combo = { node: proof, idea: idea, fen: after.fen() };
          }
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
      // доказанная многоходовка: скидку на cover не даём, cover здесь только
      // диагностика полноты тихих веток
      s += 6600 - 260 * combo.node.mateIn + 140 * (combo.node.sacs || 0);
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
    // Флаг без доказательства был главной претензией к прошлой версии: !! стояло
    // на статике, а план был пустой. Теперь флаг требует доказанной линии, мата
    // движка, либо жертвы с вынужденным взятием при реальном нете — того, что
    // действительно видно на доске, а не того, что позволил себе агрессор.
    const brilliant = !queenGrab && (comboSac || immediateMate || !!mateLine ||
      (checkSac && f.escapeAfter <= 2) ||
      (forceRecap && sacLoss >= 150 && (f.expo >= 1 || f.escapeAfter <= 3)) ||
      (topSac && (f.expo >= 2 || f.escapeAfter <= 2)) ||
      (chainLive && sacLoss >= 150 && (f.expo >= 2 || f.escapeAfter <= 2)));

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
      const visits = notePosition(game, ctx.fen);   // сколько раз мы уже здесь
      const counts = countsFor(game, ctx);          // история ядра + своя
      const escBefore = escapeCount(before, enemy);

      // повторный вызов на той же позиции — отдаём тот же ход. visits <= 1
      // обязателен: вернулись в позицию позже (Rc7-c8 / Rb8-c8 / Rc8-c7),
      // и прежний выбор как раз и есть половина цикла
      if (game.lastPick && visits <= 1 && ctx.fen === game.lastPick.fen &&
          game.lastPick.fenAfter && game.lastPick.move) {
        const legal = applyUci(before, game.lastPick.move);
        // план нельзя переигрывать, если он ведёт в уже пройденную позицию
        if (legal && !wouldRepeat(before, game.lastPick.move, counts)) {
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
          const sac = sacrificeNet(before, sm.move, us, after);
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
      const t0 = Date.now();
      const budget = council ? 110 : TIME_BUDGET;
      const deadline = t0 + budget;
      // статика обязана оставить резерв: без неё choose уходил в 1375 мс при
      // TIME_BUDGET=460, потому что проверка дедлайна стояла только между
      // кандидатами, а один кандидат мог потратить всё
      const staticDeadline = t0 + Math.round(budget * STATIC_SHARE);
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
      // шаблоны жертв: то, чего движок в MultiPV не показал
      const pats = sacPatterns(before, us, enemy, ctx, PAT_MAX,
        t0 + Math.round(budget * 0.22));
      for (const t of pats) {
        if (!t.move || seen[t.move]) continue;
        if (wouldRepeat(before, t.move, counts)) continue;
        seen[t.move] = true;
        candidates.push({ move: t.move, pv: t.pv, score: topScore - 90, template: true, pattern: t.pattern });
      }

      const planned = planCurrentMove(game);
      if (planned && !seen[planned] && applyUci(before, planned)) {
        if (wouldRepeat(before, planned, counts)) {
          // план ведёт обратно в пройденную позицию: гасим его, иначе +520
          // за следование своей линии каждый ход тянет нас в цикл
          if (game.plan) {
            game.plan.stale = true;
            game.plan.fails = (game.plan.fails || 0) + 1;
            if (game.plan.fails >= 2) game.plan = null;
          }
        } else {
          seen[planned] = true;
          candidates.push({
            move: planned,
            score: topScore - (game.plan.type === 'combo' ? 90 : 150),
            pv: planned,
            planMove: true
          });
        }
      }

      const noRepeat = function (m) {
        return !wouldRepeat(before, m.move, counts);
      };
      let usable = candidates.filter(noRepeat);
      if (!usable.length && Object.keys(counts).length) {
        // все ходы из MultiPV повторяют позицию — добираем свежие ходы ниже отсечки
        usable = ctx.moves.filter(function (m) {
          return m && m.move && !seen[m.move] && noRepeat(m) &&
            typeof m.score === 'number' && m.score > -90000;
        });
      }
      if (!usable.length) usable = candidates;
      // свежее вперёд, внутри свежего — сильное: тасовка пройденного не должна
      // выигрывать, а если время/узлы кончатся, лучшие уже оценены
      usable = usable.slice().sort(function (a, b) {
        const ra = repeatLevel(before, a.move, counts);
        const rb = repeatLevel(before, b.move, counts);
        if (ra !== rb) return ra - rb;
        return (b.score || 0) - (a.score || 0);
      });
      // фаза 1: статика по всем кандидатам, без дерева
      const ranked = [];
      for (const m of usable) {
        if (Date.now() > staticDeadline && ranked.length) break;
        let sc = null;
        try {
          sc = scoreCandidate(before, m, ctx, us, enemy, escBefore, game, searcher, topScore, 'static');
        } catch (e) {
          sc = null;
        }
        if (sc) ranked.push(sc);
      }
      if (!ranked.length) return null;
      ranked.sort(function (a, b) {
        if (a.immediateMate !== b.immediateMate) return a.immediateMate ? -1 : 1;
        if (a.mateLine && b.mateLine && a.mateLine.mateIn !== b.mateLine.mateIn) {
          return a.mateLine.mateIn - b.mateLine.mateIn;
        }
        return b.s - a.s;
      });

      // фаза 2: доказательство только по лучшим. Именно здесь рождается plan
      // типа combo; в старом едином цикле до неё не доходило никогда
      let best = ranked[0];
      const deepTop = ranked.slice(0, council ? 3 : SEARCH_TOP);
      for (const sc of deepTop) {
        if (Date.now() > deadline) break;
        let deep = null;
        try {
          deep = scoreCandidate(before, sc.m, ctx, us, enemy, escBefore, game, searcher, topScore, 'deep');
        } catch (e) {
          deep = null;
        }
        if (!deep) continue;
        if (deep.s > best.s ||
            (deep.mateLine && best.mateLine && deep.mateLine.mateIn < best.mateLine.mateIn) ||
            (deep.combo && !best.combo)) {
          best = deep;
        }
      }

      if (!best) return null;

      // приборная панель: почему план построился или не построился. Наружу,
      // чтобы можно было смотреть из консоли вкладки без правок стиля.
      R.brilliant.lastStats = {
        combos: searcher.combos, proves: searcher.proves, proved: searcher.proved,
        nodes: searcher.nodes, ms: Date.now() - t0, planType: best.planType,
        templates: pats.length
      };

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
          .sort(function (a, b) {
            const ra = repeatLevel(before, a.move, counts);
            const rb = repeatLevel(before, b.move, counts);
            if (ra !== rb) return ra - rb;
            return b.score - a.score;
          })[0];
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
      else if (line) {
        const pat = best.m.pattern ? best.m.pattern + ' → ' : '';
        const mi = (best.combo && best.combo.node && best.combo.node.mateIn) ||
          (game.plan && game.plan.mateIn) || 0;
        reason = 'доказанный план (' + pat + 'мат в ' + mi + '): ' + line.join(' ');
      }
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
