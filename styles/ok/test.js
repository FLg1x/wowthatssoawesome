/* brilliant-engine.js — Brilliant JS chess engine (v1.0)
 *
 * A self-contained chess engine in pure JavaScript (no dependencies, no WASM).
 * Speaks UCI over postMessage, so it can replace Stockfish inside the
 * "The Swaggiest Chess Helper" userscript (engine source = Brilliant JS).
 *
 * The idea ("brilliant" thinking):
 *   Every piece of the side to move is split into three groups:
 *     ACTIVE  — pieces that already work: good mobility, pressure on the
 *               enemy king zone, threats against enemy material.
 *     LAZY    — pieces with low activity but with potential: undeveloped
 *               minors, rooks behind own pawns, sliders blocked by their own
 *               pieces, pawns that can advance and open lines.
 *     TRAITORS— pieces that may be sacrificed: hanging pieces and pieces that
 *               block their own slider's ray toward the enemy king / heavy
 *               piece. A traitor move that opens a line for an ACTIVE or LAZY
 *               piece gets a "brilliant" bonus (e.g. sac a pawn that blocks
 *               the path, then the knight/bishop strikes).
 *
 * Everything stays tunable through UCI options:
 *     Temperature  0..100  — noise injected into the root move choice
 *     Aggression   0..100  — how willingly the engine sacrifices material
 *     SacBudget    cp      — maximal material the engine accepts to give up
 *     Contempt             — accepted for compatibility (tie-break bias)
 *     MultiPV              — number of lines to report
 *     Hash, Threads, Skill Level — accepted for compatibility
 *
 * Works in a Web Worker (UCI onmessage/postMessage), in a browser page, and
 * as a CommonJS module for tests (module.exports).
 */
(function (root) {
  'use strict';

  // ════════════════════════════════════════════════════════════════════════
  //  1. Constants & tables
  // ════════════════════════════════════════════════════════════════════════
  var PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  var WHITE = 0, BLACK = 8;
  var VAL = [0, 100, 320, 330, 500, 900, 0];
  var THREAT = [0, 1, 3, 3, 5, 9, 0];
  var FILES = 'abcdefgh';
  var PIECE_CHAR = ' PNBRQK';
  var PROMO_CHAR = ['', '', 'n', 'b', 'r', 'q'];
  var MATE = 30000, MATE_BOUND = 29000, INF = 1000000;

  var ROLE_ACTIVE = 1, ROLE_LAZY = 2, ROLE_TRAITOR = 3;
  var ROLE_BONUS = [0, 2, 14, 12, 10, 8, 0];
  // activity needed for a piece to count as ACTIVE (mob + 1.5*kingZone + threats)
  var ACTIVE_MIN = [0, 1.8, 5.0, 5.5, 5.0, 8.0, 0];

  // Piece-square tables. Index 0 = a8 ... 63 = h1 (white's view from rank 8).
  var PST_PAWN = [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0
  ];
  var PST_KNIGHT = [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50
  ];
  var PST_BISHOP = [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20
  ];
  var PST_ROOK = [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0
  ];
  var PST_QUEEN = [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20
  ];
  var KING_MG = [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20
  ];
  var KING_EG = [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50
  ];
  var PST = [null, PST_PAWN, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, null];
  var PASSED = [0, 5, 12, 22, 38, 60, 90, 130];

  var FILE_OF = new Int8Array(64), RANK_OF = new Int8Array(64);
  for (var sq0 = 0; sq0 < 64; sq0++) { FILE_OF[sq0] = sq0 & 7; RANK_OF[sq0] = sq0 >> 3; }

  function sqName(sq) { return FILES[sq & 7] + (1 + (sq >> 3)); }

  // ── precomputed attack tables ──────────────────────────────────────────
  var KNIGHT_ATT = [], KING_ATT = [], DIAG_RAYS = [], ORTHO_RAYS = [];
  (function buildAttacks() {
    var kn = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
    var kg = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
    var dg = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    var or = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (var sq = 0; sq < 64; sq++) {
      var f = sq & 7, r = sq >> 3, list, i, ray;
      list = [];
      for (i = 0; i < kn.length; i++) {
        var nf = f + kn[i][0], nr = r + kn[i][1];
        if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) list.push(nr * 8 + nf);
      }
      KNIGHT_ATT.push(list);
      list = [];
      for (i = 0; i < kg.length; i++) {
        var kf = f + kg[i][0], kr = r + kg[i][1];
        if (kf >= 0 && kf < 8 && kr >= 0 && kr < 8) list.push(kr * 8 + kf);
      }
      KING_ATT.push(list);
      DIAG_RAYS.push(buildRays(f, r, dg));
      ORTHO_RAYS.push(buildRays(f, r, or));
    }
    function buildRays(f, r, dirs) {
      var rays = [];
      for (var d = 0; d < dirs.length; d++) {
        var ray = [], nf = f + dirs[d][0], nr = r + dirs[d][1];
        while (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
          ray.push(nr * 8 + nf);
          nf += dirs[d][0]; nr += dirs[d][1];
        }
        rays.push(ray);
      }
      return rays;
    }
  })();

  // ════════════════════════════════════════════════════════════════════════
  //  2. Move encoding
  //     bits 0-5: from, 6-11: to, 12-14: promotion type, 15-17: flags,
  //     18-20: captured piece type (0..6). flags: 1=ep, 2=double push, 4=castle
  // ════════════════════════════════════════════════════════════════════════
  var FLAG_EP = 1, FLAG_DOUBLE = 2, FLAG_CASTLE = 4;
  function mk(from, to, promo, flags, cap) {
    return from | (to << 6) | (promo << 12) | (flags << 15) | (cap << 18);
  }
  function mFrom(m) { return m & 63; }
  function mTo(m) { return (m >> 6) & 63; }
  function mPromo(m) { return (m >> 12) & 7; }
  function mFlags(m) { return (m >> 15) & 7; }
  function mCap(m) { return (m >> 18) & 7; }
  function moveToUci(m) {
    return FILES[mFrom(m)] + (1 + (mFrom(m) >> 3)) + FILES[mTo(m)] + (1 + (mTo(m) >> 3)) +
      (mPromo(m) ? PROMO_CHAR[mPromo(m)] : '');
  }

  // ════════════════════════════════════════════════════════════════════════
  //  3. Zobrist keys (deterministic xorshift PRNG)
  // ════════════════════════════════════════════════════════════════════════
  var _seed = 0x1a2b3c4d;
  function rnd32() {
    _seed ^= _seed << 13; _seed >>>= 0;
    _seed ^= _seed >>> 17;
    _seed ^= _seed << 5; _seed >>>= 0;
    return _seed >>> 0;
  }
  var Z_LO = new Uint32Array(16 * 64), Z_HI = new Uint32Array(16 * 64);
  for (var zi = 0; zi < 16 * 64; zi++) { Z_LO[zi] = rnd32(); Z_HI[zi] = rnd32(); }
  var Z_SIDE_LO = rnd32(), Z_SIDE_HI = rnd32();
  var Z_CAST_LO = new Uint32Array(16), Z_CAST_HI = new Uint32Array(16);
  for (var zc = 0; zc < 16; zc++) { Z_CAST_LO[zc] = rnd32(); Z_CAST_HI[zc] = rnd32(); }
  var Z_EP_LO = new Uint32Array(8), Z_EP_HI = new Uint32Array(8);
  for (var ze = 0; ze < 8; ze++) { Z_EP_LO[ze] = rnd32(); Z_EP_HI[ze] = rnd32(); }

  // Castling rights lost when a piece moves from / is captured on a square.
  var CMASK = new Int8Array(64);
  CMASK[4] = 3; CMASK[0] = 2; CMASK[7] = 1;          // e1, a1, h1
  CMASK[60] = 12; CMASK[56] = 8; CMASK[63] = 4;      // e8, a8, h8

  // ════════════════════════════════════════════════════════════════════════
  //  4. Position & make/unmake
  // ════════════════════════════════════════════════════════════════════════
  function Position() {
    this.board = new Int8Array(64);
    this.stm = WHITE;
    this.castling = 0;
    this.ep = -1;
    this.half = 0;
    this.full = 1;
    this.kings = [-1, -1];
    this.lo = 0;
    this.hi = 0;
  }

  function parseFen(pos, fen) {
    var b = pos.board;
    for (var i = 0; i < 64; i++) b[i] = 0;
    pos.kings[0] = -1; pos.kings[1] = -1;
    var parts = String(fen || '').trim().split(/\s+/);
    var rows = (parts[0] || '8/8/8/8/8/8/8/8').split('/');
    for (var r = 0; r < 8 && r < rows.length; r++) {
      var file = 0, row = rows[r];
      for (var c = 0; c < row.length; c++) {
        var ch = row[c];
        if (ch >= '1' && ch <= '8') { file += ch.charCodeAt(0) - 48; continue; }
        var code = 0, lower = ch.toLowerCase();
        if (lower === 'p') code = 1; else if (lower === 'n') code = 2; else if (lower === 'b') code = 3;
        else if (lower === 'r') code = 4; else if (lower === 'q') code = 5; else if (lower === 'k') code = 6;
        if (!code) continue;
        if (ch !== lower) code |= 8;
        var sq = (7 - r) * 8 + file;
        b[sq] = code;
        if ((code & 7) === KING) pos.kings[(code & 8) ? 1 : 0] = sq;
        file++;
      }
    }
    pos.stm = (parts[1] === 'b') ? BLACK : WHITE;
    pos.castling = 0;
    var cast = parts[2] || '-';
    if (cast.indexOf('K') >= 0) pos.castling |= 1;
    if (cast.indexOf('Q') >= 0) pos.castling |= 2;
    if (cast.indexOf('k') >= 0) pos.castling |= 4;
    if (cast.indexOf('q') >= 0) pos.castling |= 8;
    pos.ep = -1;
    if (parts[3] && parts[3] !== '-') {
      pos.ep = (parts[3].charCodeAt(1) - 49) * 8 + (parts[3].charCodeAt(0) - 97);
    }
    pos.half = parseInt(parts[4], 10); if (!(pos.half >= 0)) pos.half = 0;
    pos.full = parseInt(parts[5], 10); if (!(pos.full >= 1)) pos.full = 1;
    // full zobrist recompute
    var lo = 0, hi = 0;
    for (var s = 0; s < 64; s++) {
      var pc = b[s];
      if (pc) { lo ^= Z_LO[pc * 64 + s]; hi ^= Z_HI[pc * 64 + s]; }
    }
    if (pos.stm === BLACK) { lo ^= Z_SIDE_LO; hi ^= Z_SIDE_HI; }
    lo ^= Z_CAST_LO[pos.castling]; hi ^= Z_CAST_HI[pos.castling];
    if (pos.ep >= 0) { lo ^= Z_EP_LO[pos.ep & 7]; hi ^= Z_EP_HI[pos.ep & 7]; }
    pos.lo = lo >>> 0; pos.hi = hi >>> 0;
    return pos;
  }

  function posFen(pos) {
    var b = pos.board, out = '';
    for (var r = 7; r >= 0; r--) {
      var empty = 0;
      for (var f = 0; f < 8; f++) {
        var pc = b[r * 8 + f];
        if (!pc) { empty++; continue; }
        if (empty) { out += empty; empty = 0; }
        var t = pc & 7, ch = PIECE_CHAR[t];
        out += (pc & 8) ? ch.toLowerCase() : ch;
      }
      if (empty) out += empty;
      if (r) out += '/';
    }
    out += pos.stm === WHITE ? ' w ' : ' b ';
    var cast = '';
    if (pos.castling & 1) cast += 'K';
    if (pos.castling & 2) cast += 'Q';
    if (pos.castling & 4) cast += 'k';
    if (pos.castling & 8) cast += 'q';
    out += (cast || '-') + ' ';
    out += pos.ep >= 0 ? sqName(pos.ep) : '-';
    out += ' ' + pos.half + ' ' + pos.full;
    return out;
  }

  // Undo stack (parallel arrays, shared by search and all temporary make/unmake)
  var HMAX = 4096;
  var H_M = new Int32Array(HMAX), H_CAST = new Int8Array(HMAX), H_EP = new Int8Array(HMAX),
    H_HALF = new Int16Array(HMAX), H_LO = new Uint32Array(HMAX), H_HI = new Uint32Array(HMAX),
    H_K0 = new Int8Array(HMAX), H_K1 = new Int8Array(HMAX);
  var HPLY = 0;

  function makeMove(pos, m) {
    var from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, flags = (m >> 15) & 7, cap = (m >> 18) & 7;
    var us = pos.stm, them = us ^ 8, b = pos.board;
    var i = HPLY++;
    H_M[i] = m; H_CAST[i] = pos.castling; H_EP[i] = pos.ep; H_HALF[i] = pos.half;
    H_LO[i] = pos.lo; H_HI[i] = pos.hi; H_K0[i] = pos.kings[0]; H_K1[i] = pos.kings[1];

    var lo = pos.lo, hi = pos.hi;
    var moved = b[from], type = moved & 7;

    b[from] = 0; lo ^= Z_LO[moved * 64 + from]; hi ^= Z_HI[moved * 64 + from];

    if (cap) {
      var capSq = (flags & FLAG_EP) ? (us === WHITE ? to - 8 : to + 8) : to;
      var cpiece = b[capSq];
      lo ^= Z_LO[cpiece * 64 + capSq]; hi ^= Z_HI[cpiece * 64 + capSq];
      b[capSq] = 0;
    }

    var placed = promo ? (us | promo) : moved;
    b[to] = placed; lo ^= Z_LO[placed * 64 + to]; hi ^= Z_HI[placed * 64 + to];

    if (flags & FLAG_CASTLE) {
      var rf, rt;
      if ((to & 7) === 6) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
      var rook = b[rf]; b[rf] = 0; b[rt] = rook;
      lo ^= Z_LO[rook * 64 + rf] ^ Z_LO[rook * 64 + rt];
      hi ^= Z_HI[rook * 64 + rf] ^ Z_HI[rook * 64 + rt];
    }

    var cast = pos.castling & ~(CMASK[from] | CMASK[to]);
    if (cast !== pos.castling) {
      lo ^= Z_CAST_LO[pos.castling] ^ Z_CAST_LO[cast];
      hi ^= Z_CAST_HI[pos.castling] ^ Z_CAST_HI[cast];
      pos.castling = cast;
    }

    if (pos.ep >= 0) { lo ^= Z_EP_LO[pos.ep & 7]; hi ^= Z_EP_HI[pos.ep & 7]; }
    if (flags & FLAG_DOUBLE) {
      pos.ep = (from + to) >> 1;
      lo ^= Z_EP_LO[pos.ep & 7]; hi ^= Z_EP_HI[pos.ep & 7];
    } else pos.ep = -1;

    if (type === PAWN || cap) pos.half = 0; else pos.half++;
    if (us === BLACK) pos.full++;
    pos.stm = them; lo ^= Z_SIDE_LO; hi ^= Z_SIDE_HI;
    if (type === KING) pos.kings[us >> 3] = to;
    pos.lo = lo >>> 0; pos.hi = hi >>> 0;
  }

  function unmakeMove(pos, m) {
    var from = m & 63, to = (m >> 6) & 63, promo = (m >> 12) & 7, flags = (m >> 15) & 7, cap = (m >> 18) & 7;
    var i = --HPLY;
    var us = pos.stm ^ 8;
    var b = pos.board;
    pos.stm = us;
    pos.castling = H_CAST[i]; pos.ep = H_EP[i]; pos.half = H_HALF[i];
    pos.lo = H_LO[i]; pos.hi = H_HI[i];
    pos.kings[0] = H_K0[i]; pos.kings[1] = H_K1[i];
    if (us === BLACK) pos.full--;
    var placed = b[to];
    b[to] = 0;
    b[from] = promo ? (us | PAWN) : placed;
    if (cap) {
      var capSq = (flags & FLAG_EP) ? (us === WHITE ? to - 8 : to + 8) : to;
      b[capSq] = (us ^ 8) | cap;
    }
    if (flags & FLAG_CASTLE) {
      var rf, rt;
      if ((to & 7) === 6) { rf = to + 1; rt = to - 1; } else { rf = to - 2; rt = to + 1; }
      var rook = b[rt]; b[rt] = 0; b[rf] = rook;
    }
  }

  // ════════════════════════════════════════════════════════════════════════
  //  5. Attacks & move generation
  // ════════════════════════════════════════════════════════════════════════
  function isAttacked(pos, sq, by) {
    var b = pos.board, f = sq & 7, r = sq >> 3, to, pc, i, ray, j, l;
    // pawns
    if (by === WHITE) {
      if (r > 0) {
        if (f > 0 && b[sq - 9] === 1) return true;
        if (f < 7 && b[sq - 7] === 1) return true;
      }
    } else {
      if (r < 7) {
        if (f > 0 && b[sq + 7] === 9) return true;
        if (f < 7 && b[sq + 9] === 9) return true;
      }
    }
    // knights
    var kn = KNIGHT_ATT[sq], knp = by | KNIGHT;
    for (i = 0; i < kn.length; i++) if (b[kn[i]] === knp) return true;
    // king
    var kg = KING_ATT[sq], kgp = by | KING;
    for (i = 0; i < kg.length; i++) if (b[kg[i]] === kgp) return true;
    // diagonal sliders
    var dr = DIAG_RAYS[sq], bp = by | BISHOP, qp = by | QUEEN;
    for (i = 0; i < 4; i++) {
      ray = dr[i];
      for (j = 0; j < ray.length; j++) {
        pc = b[ray[j]];
        if (pc) { if (pc === bp || pc === qp) return true; break; }
      }
    }
    // orthogonal sliders
    var or = ORTHO_RAYS[sq], rp = by | ROOK;
    for (i = 0; i < 4; i++) {
      ray = or[i];
      for (j = 0; j < ray.length; j++) {
        pc = b[ray[j]];
        if (pc) { if (pc === rp || pc === qp) return true; break; }
      }
    }
    return false;
  }

  var TGT = new Int32Array(32);
  // All squares attacked by piece (sq,type,us); sliders stop at first blocker
  // (blocker is included only when it is an enemy piece). Returns count.
  function attackTargets(pos, sq, type, us, out) {
    var b = pos.board, n = 0, i, j, ray, pc;
    if (type === PAWN) {
      var up = us === WHITE ? 8 : -8, f = sq & 7, r = sq >> 3;
      var nr = r + (us === WHITE ? 1 : -1);
      if (nr >= 0 && nr < 8) {
        if (f > 0) out[n++] = sq + up - 1;
        if (f < 7) out[n++] = sq + up + 1;
      }
      return n;
    }
    if (type === KNIGHT) {
      var kn = KNIGHT_ATT[sq];
      for (i = 0; i < kn.length; i++) out[n++] = kn[i];
      return n;
    }
    if (type === KING) {
      var kg = KING_ATT[sq];
      for (i = 0; i < kg.length; i++) out[n++] = kg[i];
      return n;
    }
    var rays, nr2;
    if (type === BISHOP) rays = DIAG_RAYS[sq];
    else if (type === ROOK) rays = ORTHO_RAYS[sq];
    else { // queen: both, merged via two loops
      rays = DIAG_RAYS[sq];
      for (i = 0; i < 4; i++) {
        ray = rays[i];
        for (j = 0; j < ray.length; j++) {
          pc = b[ray[j]];
          if (!pc) { out[n++] = ray[j]; continue; }
          if ((pc & 8) !== us) out[n++] = ray[j];
          break;
        }
      }
      rays = ORTHO_RAYS[sq];
      for (i = 0; i < 4; i++) {
        ray = rays[i];
        for (j = 0; j < ray.length; j++) {
          pc = b[ray[j]];
          if (!pc) { out[n++] = ray[j]; continue; }
          if ((pc & 8) !== us) out[n++] = ray[j];
          break;
        }
      }
      return n;
    }
    for (i = 0; i < 4; i++) {
      ray = rays[i];
      for (j = 0; j < ray.length; j++) {
        pc = b[ray[j]];
        if (!pc) { out[n++] = ray[j]; continue; }
        if ((pc & 8) !== us) out[n++] = ray[j];
        break;
      }
    }
    return n;
  }

  function generatePseudo(pos, capsOnly) {
    var b = pos.board, us = pos.stm, them = us ^ 8, out = [];
    var push = us === WHITE ? 8 : -8;
    var startRank = us === WHITE ? 1 : 6;
    var promoRank = us === WHITE ? 6 : 1;
    var sq, pc, t, to, nr, f;
    for (sq = 0; sq < 64; sq++) {
      pc = b[sq];
      if (!pc || (pc & 8) !== us) continue;
      t = pc & 7;
      if (t === PAWN) {
        nr = (sq >> 3) + (us === WHITE ? 1 : -1);
        if (nr < 0 || nr > 7) continue;
        to = sq + push;
        if (b[to] === 0) {
          if ((sq >> 3) === promoRank) {
            out.push(mk(sq, to, QUEEN, 0, 0)); out.push(mk(sq, to, ROOK, 0, 0));
            out.push(mk(sq, to, BISHOP, 0, 0)); out.push(mk(sq, to, KNIGHT, 0, 0));
          } else if (!capsOnly) {
            out.push(mk(sq, to, 0, 0, 0));
            if ((sq >> 3) === startRank) {
              var to2 = sq + 2 * push;
              if (b[to2] === 0) out.push(mk(sq, to2, 0, FLAG_DOUBLE, 0));
            }
          }
        }
        f = sq & 7;
        for (var df = -1; df <= 1; df += 2) {
          var ff = f + df;
          if (ff < 0 || ff > 7) continue;
          var ts = to + df, tp = b[ts];
          if (tp && (tp & 8) === them) {
            var cap = tp & 7;
            if ((sq >> 3) === promoRank) {
              out.push(mk(sq, ts, QUEEN, 0, cap)); out.push(mk(sq, ts, ROOK, 0, cap));
              out.push(mk(sq, ts, BISHOP, 0, cap)); out.push(mk(sq, ts, KNIGHT, 0, cap));
            } else out.push(mk(sq, ts, 0, 0, cap));
          } else if (!tp && ts === pos.ep) {
            out.push(mk(sq, ts, 0, FLAG_EP, PAWN));
          }
        }
      } else if (t === KNIGHT || t === KING) {
        var list = t === KNIGHT ? KNIGHT_ATT[sq] : KING_ATT[sq];
        for (var i = 0; i < list.length; i++) {
          to = list[i]; pc = b[to];
          if (pc && (pc & 8) === us) continue;
          if (capsOnly && !pc) continue;
          out.push(mk(sq, to, 0, 0, pc ? (pc & 7) : 0));
        }
      } else {
        var rays = t === BISHOP ? DIAG_RAYS[sq] : (t === ROOK ? ORTHO_RAYS[sq] : null);
        if (rays) {
          for (var ri = 0; ri < 4; ri++) {
            var ray = rays[ri];
            for (var rj = 0; rj < ray.length; rj++) {
              to = ray[rj]; pc = b[to];
              if (!pc) { if (!capsOnly) out.push(mk(sq, to, 0, 0, 0)); continue; }
              if ((pc & 8) !== us) out.push(mk(sq, to, 0, 0, pc & 7));
              break;
            }
          }
        } else { // queen
          for (var pass = 0; pass < 2; pass++) {
            rays = pass === 0 ? DIAG_RAYS[sq] : ORTHO_RAYS[sq];
            for (var qi = 0; qi < 4; qi++) {
              var qray = rays[qi];
              for (var qj = 0; qj < qray.length; qj++) {
                to = qray[qj]; pc = b[to];
                if (!pc) { if (!capsOnly) out.push(mk(sq, to, 0, 0, 0)); continue; }
                if ((pc & 8) !== us) out.push(mk(sq, to, 0, 0, pc & 7));
                break;
              }
            }
          }
        }
      }
    }
    if (!capsOnly) {
      if (us === WHITE && (pos.castling & 3)) {
        if ((pos.castling & 1) && b[4] === 6 && b[7] === 4 && b[5] === 0 && b[6] === 0 &&
          !isAttacked(pos, 4, them) && !isAttacked(pos, 5, them) && !isAttacked(pos, 6, them))
          out.push(mk(4, 6, 0, FLAG_CASTLE, 0));
        if ((pos.castling & 2) && b[4] === 6 && b[0] === 4 && b[1] === 0 && b[2] === 0 && b[3] === 0 &&
          !isAttacked(pos, 4, them) && !isAttacked(pos, 3, them) && !isAttacked(pos, 2, them))
          out.push(mk(4, 2, 0, FLAG_CASTLE, 0));
      } else if (us === BLACK && (pos.castling & 12)) {
        if ((pos.castling & 4) && b[60] === 14 && b[63] === 12 && b[61] === 0 && b[62] === 0 &&
          !isAttacked(pos, 60, them) && !isAttacked(pos, 61, them) && !isAttacked(pos, 62, them))
          out.push(mk(60, 62, 0, FLAG_CASTLE, 0));
        if ((pos.castling & 8) && b[60] === 14 && b[56] === 12 && b[57] === 0 && b[58] === 0 && b[59] === 0 &&
          !isAttacked(pos, 60, them) && !isAttacked(pos, 59, them) && !isAttacked(pos, 58, them))
          out.push(mk(60, 58, 0, FLAG_CASTLE, 0));
      }
    }
    return out;
  }

  // Make a move if it does not leave our king attacked; returns false when illegal.
  function makeIfLegal(pos, m) {
    var us = pos.stm;
    makeMove(pos, m);
    if (isAttacked(pos, pos.kings[us >> 3], us ^ 8)) { unmakeMove(pos, m); return false; }
    return true;
  }

  function generateLegal(pos) {
    var pseudo = generatePseudo(pos, false), out = [];
    for (var i = 0; i < pseudo.length; i++) {
      var m = pseudo[i];
      var us = pos.stm;
      makeMove(pos, m);
      if (!isAttacked(pos, pos.kings[us >> 3], us ^ 8)) out.push(m);
      unmakeMove(pos, m);
    }
    return out;
  }

  function findMove(pos, uci) {
    var moves = generateLegal(pos);
    for (var i = 0; i < moves.length; i++) if (moveToUci(moves[i]) === uci) return moves[i];
    return 0;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  6. Piece roles & evaluation
  // ════════════════════════════════════════════════════════════════════════
  function isKz(sq, kf, kr) {
    var f = sq & 7, r = sq >> 3;
    return (f - kf >= -1 && f - kf <= 1 && r - kr >= -1 && r - kr <= 1);
  }

  var _ps = { mob: 0, kz: 0, thr: 0, act: 0, pot: 0, role: 0 };

  function rayPotential(pos, sq, us, rays) {
    var pot = 0, b = pos.board;
    for (var i = 0; i < rays.length; i++) {
      var ray = rays[i];
      for (var j = 0; j < ray.length; j++) {
        var pc = b[ray[j]];
        if (pc) { if ((pc & 8) === us) pot += 0.7; break; }
      }
    }
    return pot;
  }

  function pieceStats(pos, sq, type, us, withTraitor, out) {
    var b = pos.board, them = us ^ 8;
    var ek = pos.kings[them >> 3], ekf = ek & 7, ekr = ek >> 3;
    var n = attackTargets(pos, sq, type, us, TGT);
    var mob = 0, kz = 0, thr = 0, i, to, pc;
    for (i = 0; i < n; i++) {
      to = TGT[i]; pc = b[to];
      if (pc && (pc & 8) === us) continue;
      mob++;
      if (isKz(to, ekf, ekr)) kz++;
      if (pc) thr += THREAT[pc & 7];
    }
    // potential: undeveloped minors, rooks behind own pawns/blockers, sliders
    // whose rays are blocked by their own pieces, pawns that can advance
    var pot = 0;
    var home = us === WHITE ? 0 : 7;
    var r = sq >> 3, f = sq & 7;
    if (type === KNIGHT || type === BISHOP) { if (r === home) pot += 2.4; }
    if (type === ROOK) { if (r === home && (f === 0 || f === 7)) pot += 1.4; }
    if (type === BISHOP) pot += rayPotential(pos, sq, us, DIAG_RAYS[sq]);
    else if (type === ROOK) pot += rayPotential(pos, sq, us, ORTHO_RAYS[sq]);
    else if (type === QUEEN) {
      pot += rayPotential(pos, sq, us, DIAG_RAYS[sq]);
      pot += rayPotential(pos, sq, us, ORTHO_RAYS[sq]);
    } else if (type === PAWN) {
      var fwd = sq + (us === WHITE ? 8 : -8);
      if (fwd >= 0 && fwd < 64 && b[fwd] === 0) pot += 0.9;
      if (r === home) pot += 0.5;
    }
    var act = mob + 1.5 * kz + thr;
    var role;
    if (withTraitor && isAttacked(pos, sq, them) && !isAttacked(pos, sq, us)) role = ROLE_TRAITOR;
    else if (act >= ACTIVE_MIN[type]) role = ROLE_ACTIVE;
    else role = ROLE_LAZY;
    out.mob = mob; out.kz = kz; out.thr = thr; out.act = act; out.pot = pot; out.role = role;
  }

  var _saBonus = 0, _saKz = 0;
  function sideActivity(pos, us) {
    var b = pos.board, bonus = 0, kzTotal = 0;
    var ek = pos.kings[(us ^ 8) >> 3], ekf = ek & 7, ekr = ek >> 3;
    for (var sq = 0; sq < 64; sq++) {
      var pc = b[sq];
      if (!pc || (pc & 8) !== us) continue;
      var t = pc & 7;
      if (t === KING) continue;
      pieceStats(pos, sq, t, us, false, _ps);
      if (_ps.role === ROLE_ACTIVE) bonus += ROLE_BONUS[t];
      else if (_ps.role === ROLE_LAZY) bonus += ROLE_BONUS[t] * 0.35;
      kzTotal += _ps.kz;
    }
    _saBonus = bonus; _saKz = kzTotal;
  }

  function pawnStructure(pos, us) {
    var b = pos.board, own = [], enemy = [], sq, pc, t;
    for (sq = 0; sq < 64; sq++) {
      pc = b[sq]; if (!pc) continue;
      t = pc & 7; if (t !== PAWN) continue;
      if ((pc & 8) === us) own.push(sq); else enemy.push(sq);
    }
    var counts = [0, 0, 0, 0, 0, 0, 0, 0], score = 0, i, j;
    for (i = 0; i < own.length; i++) counts[own[i] & 7]++;
    for (i = 0; i < own.length; i++) {
      var s = own[i], f = s & 7, r = s >> 3;
      if (counts[f] > 1) score -= 12;
      var iso = true;
      if (f > 0 && counts[f - 1] > 0) iso = false;
      if (f < 7 && counts[f + 1] > 0) iso = false;
      if (iso) score -= 14;
      var passed = true;
      for (j = 0; j < enemy.length; j++) {
        var es = enemy[j], ef = es & 7, er = es >> 3;
        if (Math.abs(ef - f) > 1) continue;
        if (us === WHITE ? er > r : er < r) { passed = false; break; }
      }
      if (passed) score += PASSED[us === WHITE ? r : 7 - r];
    }
    return score;
  }

  function pawnShield(pos, us) {
    var k = pos.kings[us >> 3], kf = k & 7, kr = k >> 3, dir = us === WHITE ? 1 : -1, sc = 0;
    for (var df = -1; df <= 1; df++) {
      var f = kf + df; if (f < 0 || f > 7) continue;
      for (var d = 1; d <= 2; d++) {
        var r = kr + dir * d; if (r < 0 || r > 7) break;
        var pc = pos.board[r * 8 + f];
        if (pc && (pc & 8) === us && (pc & 7) === PAWN) { sc += d === 1 ? 2 : 1; break; }
      }
    }
    return sc;
  }

  function kingPst(sq, phase, white) {
    var idx = white ? (sq ^ 56) : sq;
    return ((KING_MG[idx] * phase + KING_EG[idx] * (24 - phase)) / 24) | 0;
  }

  function evaluate(pos) {
    var b = pos.board;
    var score = 0, phase = 0, wB = 0, bB = 0, sq, pc, t;
    for (sq = 0; sq < 64; sq++) {
      pc = b[sq]; if (!pc) continue;
      t = pc & 7; if (t === KING) continue;
      var v = VAL[t];
      if ((pc & 8) === WHITE) {
        score += v + PST[t][sq ^ 56];
        if (t === KNIGHT || t === BISHOP) { phase += 1; if (t === BISHOP) wB++; }
        else if (t === ROOK) phase += 2;
        else if (t === QUEEN) phase += 4;
      } else {
        score -= v + PST[t][sq];
        if (t === KNIGHT || t === BISHOP) { phase += 1; if (t === BISHOP) bB++; }
        else if (t === ROOK) phase += 2;
        else if (t === QUEEN) phase += 4;
      }
    }
    if (wB === 2) score += 28;
    if (bB === 2) score -= 28;
    if (phase > 24) phase = 24;
    score += kingPst(pos.kings[0], phase, true) - kingPst(pos.kings[1], phase, false);
    score += pawnStructure(pos, WHITE) - pawnStructure(pos, BLACK);
    sideActivity(pos, WHITE);
    var wBonus = _saBonus, wKz = _saKz;
    sideActivity(pos, BLACK);
    var bBonus = _saBonus, bKz = _saKz;
    score += wBonus - bBonus;
    score += (wKz - bKz) * 5 + (pawnShield(pos, WHITE) - pawnShield(pos, BLACK)) * 3;
    score += pos.stm === WHITE ? 10 : -10;
    return pos.stm === WHITE ? score : -score;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  7. Static exchange evaluation (SEE)
  // ════════════════════════════════════════════════════════════════════════
  function attackersTo(pos, sq, by) {
    var b = pos.board, out = [], f = sq & 7, r = sq >> 3, i, j, ray, pc, to;
    if (by === WHITE) {
      if (r > 0) {
        if (f > 0 && b[sq - 9] === 1) out.push({ from: sq - 9, type: 1 });
        if (f < 7 && b[sq - 7] === 1) out.push({ from: sq - 7, type: 1 });
      }
    } else {
      if (r < 7) {
        if (f > 0 && b[sq + 7] === 9) out.push({ from: sq + 7, type: 1 });
        if (f < 7 && b[sq + 9] === 9) out.push({ from: sq + 9, type: 1 });
      }
    }
    var kn = KNIGHT_ATT[sq];
    for (i = 0; i < kn.length; i++) if (b[kn[i]] === (by | KNIGHT)) out.push({ from: kn[i], type: KNIGHT });
    var kg = KING_ATT[sq];
    for (i = 0; i < kg.length; i++) if (b[kg[i]] === (by | KING)) out.push({ from: kg[i], type: KING });
    var mr = DIAG_RAYS[sq];
    for (i = 0; i < 4; i++) {
      ray = mr[i];
      for (j = 0; j < ray.length; j++) {
        pc = b[ray[j]];
        if (!pc) continue;
        to = ray[j];
        if ((pc & 8) === by) { var tt = pc & 7; if (tt === BISHOP || tt === QUEEN) out.push({ from: to, type: tt }); }
        break;
      }
    }
    mr = ORTHO_RAYS[sq];
    for (i = 0; i < 4; i++) {
      ray = mr[i];
      for (j = 0; j < ray.length; j++) {
        pc = b[ray[j]];
        if (!pc) continue;
        to = ray[j];
        if ((pc & 8) === by) { var t2 = pc & 7; if (t2 === ROOK || t2 === QUEEN) out.push({ from: to, type: t2 }); }
        break;
      }
    }
    out.sort(function (a, b2) { return VAL[a.type] - VAL[b2.type]; });
    return out;
  }

  function see(pos, sq, side, depth) {
    if (depth <= 0) return 0;
    var target = pos.board[sq];
    if (target && (target & 7) === KING) return 0;
    var atks = attackersTo(pos, sq, side);
    if (!atks.length) return 0;
    var best = 0;
    for (var i = 0; i < atks.length; i++) {
      var a = atks[i];
      var gain = target ? VAL[target & 7] : 0;
      var moved = pos.board[a.from], promo = 0;
      if ((moved & 7) === PAWN) {
        var r = sq >> 3;
        if ((side === WHITE && r === 7) || (side === BLACK && r === 0)) promo = QUEEN;
      }
      var m = mk(a.from, sq, promo, 0, target ? (target & 7) : 0);
      makeMove(pos, m);
      var sub = see(pos, sq, side ^ 8, depth - 1);
      unmakeMove(pos, m);
      var v = gain - sub;
      if (v > best) best = v;
    }
    return best;
  }

  // Material lost on the move m (position pos is ALREADY after the move).
  function sacCostAfter(pos, m, us) {
    var to = mTo(m), landed = pos.board[to];
    if (!landed || (landed & 8) !== us) return 0;
    var lt = landed & 7;
    if (lt === KING) return 0;
    var enemy = us ^ 8;
    if (!isAttacked(pos, to, enemy)) return 0;
    var theirGain = see(pos, to, enemy, 5);
    var ourGain = mCap(m) ? VAL[mCap(m)] : 0;
    var net = ourGain - theirGain;
    return net < 0 ? -net : 0;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  8. Role analysis for the root (three groups: ACTIVE / LAZY / TRAITORS)
  // ════════════════════════════════════════════════════════════════════════
  function escapeCount(pos, kingColor, bySide) {
    var k = pos.kings[kingColor >> 3], kf = k & 7, kr = k >> 3, n = 0;
    for (var dr = -1; dr <= 1; dr++) {
      for (var df = -1; df <= 1; df++) {
        if (!dr && !df) continue;
        var ff = kf + df, rr = kr + dr;
        if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
        var s = rr * 8 + ff, pc = pos.board[s];
        if (pc && (pc & 8) === kingColor) continue;
        if (!isAttacked(pos, s, bySide)) n++;
      }
    }
    return n;
  }

  function analyseRoot(pos, us) {
    var b = pos.board, enemy = us ^ 8;
    var info = {
      role: new Int8Array(64), mob: new Int16Array(64),
      zoneAtk: 0, escape: 0, pieces: []
    };
    var ek = pos.kings[enemy >> 3], ekf = ek & 7, ekr = ek >> 3;
    var sq, pc, t, i, j, k;
    for (sq = 0; sq < 64; sq++) {
      pc = b[sq]; if (!pc || (pc & 8) !== us) continue;
      t = pc & 7; if (t === KING) continue;
      pieceStats(pos, sq, t, us, true, _ps);
      info.role[sq] = _ps.role; info.mob[sq] = _ps.mob; info.zoneAtk += _ps.kz;
      info.pieces.push({ sq: sq, type: t, role: _ps.role, act: _ps.act, mob: _ps.mob });
    }
    // TRAITORS by blocking: an own piece standing on a slider's ray before the
    // enemy king zone (or right in front of an enemy queen/rook) can be given
    // up to open the line. Mark that blocker as a traitor.
    for (i = 0; i < info.pieces.length; i++) {
      var p = info.pieces[i];
      if (p.role === ROLE_TRAITOR || p.type < BISHOP) continue;
      var rays;
      if (p.type === BISHOP) rays = DIAG_RAYS[p.sq];
      else if (p.type === ROOK) rays = ORTHO_RAYS[p.sq];
      else rays = DIAG_RAYS[p.sq].concat(ORTHO_RAYS[p.sq]);
      var marker = -1;
      for (k = 0; k < rays.length && marker < 0; k++) {
        var ray = rays[k], first = -1, bpc = 0;
        for (j = 0; j < ray.length; j++) {
          var q = b[ray[j]];
          if (q) { first = j; bpc = q; break; }
        }
        if (first < 0) continue;                          // open ray: nothing blocks
        if ((bpc & 8) !== us) continue;                   // enemy blocker: not ours
        if ((bpc & 7) === KING) continue;                 // own king is not a sacrifice
        var blockerSq = ray[first];
        for (j = first + 1; j < ray.length; j++) {
          var s2 = ray[j], q2 = b[s2];
          if (q2 && (q2 & 8) === us) break;               // own piece behind: ray is dead
          if (isKz(s2, ekf, ekr)) { marker = blockerSq; break; }
          if (q2) {
            var qt = q2 & 7;
            if ((q2 & 8) === enemy && (qt === QUEEN || qt === ROOK) && j === first + 1) marker = blockerSq;
            break;                                        // any other piece stops the ray
          }
        }
      }
      if (marker >= 0) {
        info.role[marker] = ROLE_TRAITOR;
        for (j = 0; j < info.pieces.length; j++) {
          if (info.pieces[j].sq === marker) { info.pieces[j].role = ROLE_TRAITOR; break; }
        }
      }
    }
    info.escape = escapeCount(pos, enemy, us);
    return info;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  9. Search
  // ════════════════════════════════════════════════════════════════════════
  var TIMEOUT = { timeout: true };
  var now = function () { return Date.now(); };

  var S = {
    nodes: 0,
    tt: new Map(),
    ttMax: 160000,
    killers: new Int32Array(256),
    history: new Int32Array(64 * 64),
    pvLen: new Int32Array(128),
    pv: new Int32Array(128 * 128)
  };

  var E = {
    options: {
      MultiPV: 1, Hash: 16, Contempt: 0, Threads: 1, Skill: 20,
      Temperature: 35, Aggression: 60, SacBudget: 180, Style: 'balanced'
    },
    searching: false,
    stopFlag: false,
    deadline: 0,
    maxNodes: 0,
    searchId: 0,
    session: null,
    onOutput: null
  };

  function expired() {
    if (E.stopFlag) return true;
    if (E.maxNodes && S.nodes >= E.maxNodes) return true;
    if (E.deadline && now() >= E.deadline) return true;
    return false;
  }
  function checkLimits() { if (expired()) throw TIMEOUT; }

  function isRepetition(pos) {
    var lo = pos.lo, hi = pos.hi, half = pos.half;
    for (var j = HPLY - 2; j >= 0 && (HPLY - j) <= half; j -= 2) {
      if (H_LO[j] === lo && H_HI[j] === hi) return true;
    }
    return false;
  }

  function storeTT(pos, depth, flag, score, move) {
    if (score > MATE_BOUND || score < -MATE_BOUND) return;
    if (S.tt.size > S.ttMax) S.tt.clear();
    S.tt.set(pos.lo, { hi: pos.hi, depth: depth, flag: flag, score: score, move: move });
  }

  function moveOrderScore(m, ttMove, ply) {
    if (m === ttMove) return 10000000;
    var s = 0, cap = mCap(m), promo = mPromo(m);
    if (cap) s += 1000000 + VAL[cap] * 16 - VAL[mFrom(m) >= 0 ? (0) : 0];
    if (promo) s += 900000 + VAL[promo];
    if (!cap && !promo) {
      if (S.killers[ply * 2] === m) s += 800000;
      else if (S.killers[ply * 2 + 1] === m) s += 790000;
      else s += S.history[mFrom(m) * 64 + mTo(m)];
    } else {
      // MVV-LVA: prefer capturing valuable pieces with cheap pieces
      var movedT = 0;
      s += 0;
    }
    return s;
  }

  function orderMoves(pos, moves, ttMove, ply) {
    var b = pos.board;
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], s = 0, cap = mCap(m), promo = mPromo(m);
      if (m === ttMove) s = 10000000;
      else if (cap) {
        var mv = b[mFrom(m)];
        s = 1000000 + VAL[cap] * 16 - VAL[mv & 7];
      } else if (promo) s = 900000 + VAL[promo];
      else if (S.killers[ply * 2] === m) s = 800000;
      else if (S.killers[ply * 2 + 1] === m) s = 790000;
      else s = S.history[mFrom(m) * 64 + mTo(m)];
      scored.push({ m: m, s: s });
    }
    scored.sort(function (a, b2) { return b2.s - a.s; });
    var out = new Array(moves.length);
    for (var j = 0; j < scored.length; j++) out[j] = scored[j].m;
    return out;
  }

  function updatePV(ply, m) {
    S.pv[ply * 128] = m;
    var cl = S.pvLen[ply + 1];
    for (var i = 0; i < cl; i++) S.pv[ply * 128 + 1 + i] = S.pv[(ply + 1) * 128 + i];
    S.pvLen[ply] = cl + 1;
  }

  function qsearch(pos, alpha, beta, ply) {
    S.nodes++;
    if ((S.nodes & 1023) === 0) checkLimits();
    S.pvLen[ply] = 0;
    if (ply >= 90) return evaluate(pos);
    var us = pos.stm, enemy = us ^ 8;
    var inCheck = isAttacked(pos, pos.kings[us >> 3], enemy);
    var best, moves, i, m;

    if (inCheck) {
      moves = generateLegal(pos);
      if (!moves.length) return -(MATE - ply);
      moves = orderMoves(pos, moves, 0, ply);
      best = -INF;
    } else {
      var stand = evaluate(pos);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
      var pseudo = generatePseudo(pos, true);
      // filter & order captures / promotions by MVV-LVA
      var b = pos.board, scored = [];
      for (i = 0; i < pseudo.length; i++) {
        m = pseudo[i];
        var cap = mCap(m), promo = mPromo(m);
        var s = (cap ? VAL[cap] * 16 - VAL[b[mFrom(m)] & 7] : 0) + (promo ? VAL[promo] : 0);
        scored.push({ m: m, s: s });
      }
      scored.sort(function (a, b2) { return b2.s - a.s; });
      moves = scored;
    }

    for (i = 0; i < moves.length; i++) {
      m = inCheck ? moves[i] : moves[i].m;
      if (!makeIfLegal(pos, m)) continue;
      var sc;
      try { sc = -qsearch(pos, -beta, -alpha, ply + 1); }
      finally { unmakeMove(pos, m); }
      if (sc > best) {
        best = sc;
        if (sc > alpha) {
          alpha = sc;
          if (alpha >= beta) break;
        }
      }
    }
    return best;
  }

  function negamax(pos, depth, alpha, beta, ply) {
    S.nodes++;
    if ((S.nodes & 1023) === 0) checkLimits();
    S.pvLen[ply] = 0;
    if (ply > 0) {
      if (pos.half >= 100 || isRepetition(pos)) return 0;
    }
    var us = pos.stm, enemy = us ^ 8;
    var inCheck = isAttacked(pos, pos.kings[us >> 3], enemy);
    if (inCheck && ply < 60) depth++;
    if (depth <= 0) return qsearch(pos, alpha, beta, ply);

    var ttMove = 0;
    var e = S.tt.get(pos.lo);
    if (e && e.hi === pos.hi) {
      ttMove = e.move;
      if (e.depth >= depth) {
        if (e.flag === 0) return e.score;
        if (e.flag === 1 && e.score <= alpha) return e.score;
        if (e.flag === 2 && e.score >= beta) return e.score;
      }
    }

    var moves = generateLegal(pos);
    if (!moves.length) return inCheck ? -(MATE - ply) : 0;
    moves = orderMoves(pos, moves, ttMove, ply);

    var best = -INF, bestMove = 0, flag = 1, origAlpha = alpha;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      makeMove(pos, m);
      var sc;
      try { sc = -negamax(pos, depth - 1, -beta, -alpha, ply + 1); }
      finally { unmakeMove(pos, m); }
      if (sc > best) {
        best = sc; bestMove = m;
        if (sc > alpha) {
          alpha = sc; flag = 0;
          updatePV(ply, m);
          if (alpha >= beta) {
            flag = 2;
            if (!mCap(m)) {
              if (S.killers[ply * 2] !== m) { S.killers[ply * 2 + 1] = S.killers[ply * 2]; S.killers[ply * 2] = m; }
              S.history[mFrom(m) * 64 + mTo(m)] += depth * depth;
            }
            break;
          }
        }
      }
    }
    storeTT(pos, depth, flag, best, bestMove);
    return best;
  }

  // ════════════════════════════════════════════════════════════════════════
  //  10. Brilliant root selection (roles + sacrifice bonuses + temperature)
  // ════════════════════════════════════════════════════════════════════════
  function hashNoise(seed, m) {
    var x = (seed ^ Math.imul(m | 0, 2654435761)) >>> 0;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296 - 0.5;
  }

  function roleLetter(type) { return PIECE_CHAR[type]; }

  function brilliantSelect(pos, rootMoves, opts) {
    if (!rootMoves.length) return { report: 'no legal moves' };
    var us = pos.stm, enemy = us ^ 8;
    var before = analyseRoot(pos, us);
    var temp = Math.max(0, Math.min(100, +opts.Temperature || 0)) / 100;
    var aggro = Math.max(0, Math.min(100, +opts.Aggression || 0)) / 100;
    var sacBudget = Math.max(0, +opts.SacBudget || 0);
    var seed = (pos.lo ^ Math.imul(pos.hi | 0, 2654435761)) >>> 0;
    var i, rm, m;

    for (i = 0; i < rootMoves.length; i++) {
      rm = rootMoves[i]; m = rm.move;
      var from = mFrom(m), to = mTo(m), promo = mPromo(m);
      makeMove(pos, m);
      var after = analyseRoot(pos, us);
      var check = isAttacked(pos, pos.kings[enemy >> 3], us);
      var sacLoss = sacCostAfter(pos, m, us);
      var movedType = pos.board[to] & 7;
      var movedIsQueen = (movedType === QUEEN && from !== to) || promo === QUEEN;

      // queen blunder: we did not move the queen, but the enemy can win it now
      var queenGrab = false;
      if (!movedIsQueen) {
        var qsq = -1;
        for (var s = 0; s < 64; s++) { if (pos.board[s] === (us | QUEEN)) { qsq = s; break; } }
        if (qsq >= 0 && isAttacked(pos, qsq, enemy)) {
          var qgain = see(pos, qsq, enemy, 5);
          if (qgain >= 100) queenGrab = true;
        }
      }
      unmakeMove(pos, m);

      // piece-role transitions
      var unblockedSum = 0, newActive = 0;
      for (var p = 0; p < before.pieces.length; p++) {
        var bp = before.pieces[p];
        if (bp.sq === from) continue;                 // the moved piece itself
        var mobA = after.mob[bp.sq], mobB = before.mob[bp.sq];
        if (mobA > mobB) unblockedSum += (mobA - mobB);
        if (bp.role !== ROLE_ACTIVE && after.role[bp.sq] === ROLE_ACTIVE) newActive++;
      }
      var beforeRole = before.role[from], afterRole = after.role[to];
      var moverWasTraitor = beforeRole === ROLE_TRAITOR;
      var lazyActivated = beforeRole === ROLE_LAZY && afterRole === ROLE_ACTIVE;
      var escapeDrop = before.escape - after.escape;
      var pressureGain = after.zoneAtk - before.zoneAtk;

      var bonus = 0, penalty = 0;
      if (check) bonus += 12;
      bonus += Math.max(-4, Math.min(6, pressureGain)) * 5;
      bonus += Math.max(-2, Math.min(4, escapeDrop)) * 7;
      if (lazyActivated) bonus += 14;
      if (newActive > 0) bonus += Math.min(2, newActive) * 8;
      if (unblockedSum >= 2) bonus += Math.min(24, unblockedSum * 2);
      if (moverWasTraitor && afterRole === ROLE_ACTIVE && sacLoss === 0) bonus += 8;

      var isSac = sacLoss >= 80;
      var sacOK = false;
      if (isSac) {
        var tactical = check || pressureGain > 0 || escapeDrop > 0 || newActive > 0 || unblockedSum >= 2;
        if (queenGrab) penalty += 420;
        else if (sacLoss <= sacBudget && tactical) {
          sacOK = true;
          bonus += 0.11 * aggro * Math.min(sacLoss, 700);
          if (check) bonus += 18;
          if (unblockedSum >= 2) bonus += Math.min(45, unblockedSum * 5);
          if (moverWasTraitor) bonus += 18;
          if (check && escapeDrop >= 1) bonus += 15;
        } else {
          penalty += Math.min(520, sacLoss * 0.35 + 30);
        }
      } else if (queenGrab) {
        penalty += 420;
      }

      var isMate = rm.score > MATE_BOUND, isMated = rm.score < -MATE_BOUND;
      var base;
      if (isMate || isMated) base = rm.score;
      else base = 0.85 * rm.score + bonus - penalty;
      var noise = temp > 0 ? hashNoise(seed, m) * temp * 80 : 0;
      rm.outScore = base + noise;
      rm.rank = rm.outScore;
      rm.brill = {
        bonus: bonus, penalty: penalty, sacLoss: sacLoss, sacOK: sacOK, check: check,
        pressureGain: pressureGain, escapeDrop: escapeDrop, unblocked: unblockedSum,
        newActive: newActive, moverWasTraitor: moverWasTraitor, lazyActivated: lazyActivated,
        queenGrab: queenGrab, beforeRole: beforeRole, afterRole: afterRole
      };
    }

    rootMoves.sort(function (a, b) { return (b.rank || 0) - (a.rank || 0); });

    // report for debugging / info string
    var act = [], lazy = [], tra = [];
    for (i = 0; i < before.pieces.length; i++) {
      var pp = before.pieces[i], nm = roleLetter(pp.type) + sqName(pp.sq);
      if (pp.role === ROLE_ACTIVE) act.push(nm);
      else if (pp.role === ROLE_LAZY) lazy.push(nm);
      else tra.push(nm);
    }
    var top = rootMoves[0], b = top.brill || {};
    var reason = [];
    if (b.sacOK) reason.push('sacrifice');
    if (b.check) reason.push('check');
    if (b.unblocked >= 2) reason.push('unblock+' + b.unblocked);
    if (b.lazyActivated) reason.push('lazy->active');
    if (b.newActive) reason.push('activates+' + b.newActive);
    if (b.moverWasTraitor) reason.push('traitor');
    if (b.queenGrab) reason.push('queen-hang');
    var report = 'ACTIVE=[' + act.join(' ') + '] LAZY=[' + lazy.join(' ') + '] TRAITORS=[' + tra.join(' ') + ']' +
      ' pick=' + moveToUci(top.move) + ' score=' + Math.round(top.outScore) +
      ' reason=' + (reason.join(',') || 'best') + ' temp=' + Math.round(temp * 100) +
      ' aggro=' + Math.round(aggro * 100) + ' sacBudget=' + sacBudget;
    return { report: report };
  }

  // ════════════════════════════════════════════════════════════════════════
  //  11. UCI layer
  // ════════════════════════════════════════════════════════════════════════
  function emitLine(line) {
    if (typeof E.onOutput === 'function') { E.onOutput(line); return; }
    if (root && typeof root.postMessage === 'function') root.postMessage(line);
  }

  function scoreString(sc) {
    if (sc > MATE_BOUND) return 'mate ' + Math.ceil((MATE - sc) / 2);
    if (sc < -MATE_BOUND) return 'mate -' + Math.ceil((MATE + sc) / 2);
    return 'cp ' + Math.round(sc);
  }

  function uciSetOption(name, value) {
    var n = String(name).trim().toLowerCase();
    var o = E.options, v = String(value == null ? '' : value).trim();
    if (n === 'multipv') { var mp = parseInt(v, 10); if (mp >= 1) o.MultiPV = Math.min(64, mp); }
    else if (n === 'hash') { var h = parseInt(v, 10); if (h >= 1) o.Hash = Math.min(4096, h); }
    else if (n === 'threads') { o.Threads = Math.max(1, parseInt(v, 10) || 1); }
    else if (n === 'skill level' || n === 'skill') { o.Skill = parseInt(v, 10) || 20; }
    else if (n === 'contempt' || n === 'uci_contempt') { o.Contempt = parseInt(v, 10) || 0; }
    else if (n === 'temperature') { var t = parseFloat(v); if (isFinite(t)) o.Temperature = Math.max(0, Math.min(100, t)); }
    else if (n === 'aggression') { var a = parseFloat(v); if (isFinite(a)) o.Aggression = Math.max(0, Math.min(100, a)); }
    else if (n === 'sacbudget' || n === 'sac budget' || n === 'sacrifice budget') {
      var sb = parseFloat(v); if (isFinite(sb)) o.SacBudget = Math.max(0, Math.min(2000, sb));
    }
    else if (n === 'style') { o.Style = v.toLowerCase(); }
  }

  function makeRootMoves(pos) {
    var moves = generateLegal(pos), out = [];
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      makeMove(pos, m);
      var sc = -evaluate(pos);
      unmakeMove(pos, m);
      out.push({ move: m, score: sc, pv: [m], outScore: sc, rank: sc, brill: null });
    }
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  function resetSearchState() {
    S.nodes = 0;
    S.tt.clear();
    S.killers.fill(0);
    S.history.fill(0);
    S.pvLen.fill(0);
  }

  // ── async search (UCI `go`) ────────────────────────────────────────────
  var _pendingFn = null, _mc = null;
  function schedule(fn) {
    if (typeof MessageChannel === 'function') {
      if (!_mc) {
        _mc = new MessageChannel();
        _mc.port1.onmessage = function () { var f = _pendingFn; _pendingFn = null; if (f) f(); };
      }
      _pendingFn = fn;
      _mc.port2.postMessage(0);
    } else {
      setTimeout(fn, 0);
    }
  }

  function emitInfo(ss) {
    var n = Math.min(E.options.MultiPV, ss.rootMoves.length);
    var elapsed = Math.max(1, now() - ss.start);
    var nps = Math.round(S.nodes * 1000 / elapsed);
    for (var i = 0; i < n; i++) {
      var rm = ss.rootMoves[i];
      var pv = rm.pv && rm.pv.length ? rm.pv : [rm.move];
      var pvUci = [];
      for (var j = 0; j < pv.length && j < 32; j++) pvUci.push(moveToUci(pv[j]));
      emitLine('info depth ' + ss.doneDepth + ' seldepth ' + ss.doneDepth + ' multipv ' + (i + 1) +
        ' score ' + scoreString(rm.outScore) + ' nodes ' + S.nodes + ' nps ' + nps +
        ' time ' + elapsed + ' pv ' + pvUci.join(' '));
    }
  }

  function finishSearch(ss) {
    if (ss.finished) return;
    ss.finished = true;
    if (E.session === ss) { E.session = null; E.searching = false; }
    E.deadline = 0; E.maxNodes = 0;
    if (ss.doneDepth === 0 && ss.rootMoves.length) {
      var res = brilliantSelect(ss.pos, ss.rootMoves, E.options);
      ss.report = res.report;
      emitLine('info depth 0 seldepth 0 multipv 1 score ' + scoreString(ss.rootMoves[0].outScore) +
        ' nodes ' + S.nodes + ' pv ' + moveToUci(ss.rootMoves[0].move));
    }
    if (ss.report) emitLine('info string brill ' + ss.report);
    var best = ss.rootMoves.length ? moveToUci(ss.rootMoves[0].move) : '0000';
    emitLine('bestmove ' + best);
  }

  function stepSearch(ss) {
    if (ss.finished) return;
    if (E.session !== ss) return;
    try {
      if (E.stopFlag || ss.curDepth > ss.maxDepth) { finishSearch(ss); return; }
      while (ss.idx < ss.rootMoves.length) {
        if (expired()) { finishSearch(ss); return; }
        var rm = ss.rootMoves[ss.idx];
        var m = rm.move;
        makeMove(ss.pos, m);
        var sc;
        try {
          S.pvLen[1] = 0;
          sc = -negamax(ss.pos, ss.curDepth - 1, -INF, INF, 1);
        } finally { unmakeMove(ss.pos, m); }
        var pv = [m], pl = S.pvLen[1];
        for (var i = 0; i < pl; i++) pv.push(S.pv[128 + i]);
        ss.partial.set(m, { score: sc, pv: pv });
        ss.idx++;
        // yield to the event loop after every root move so `stop` is honoured
        schedule(function () { stepSearch(ss); });
        return;
      }
      // depth completed
      for (var j = 0; j < ss.rootMoves.length; j++) {
        var r = ss.rootMoves[j], got = ss.partial.get(r.move);
        if (got) { r.score = got.score; r.pv = got.pv; }
      }
      ss.doneDepth = ss.curDepth;
      var res = brilliantSelect(ss.pos, ss.rootMoves, E.options);
      ss.report = res.report;
      emitInfo(ss);
      if (ss.curDepth >= ss.maxDepth || expired()) { finishSearch(ss); return; }
      ss.curDepth++;
      ss.idx = 0;
      ss.partial = new Map();
      schedule(function () { stepSearch(ss); });
    } catch (e) {
      if (e === TIMEOUT) { finishSearch(ss); return; }
      // never leave the worker without bestmove
      try { finishSearch(ss); } catch (e2) { emitLine('bestmove ' + (ss.rootMoves.length ? moveToUci(ss.rootMoves[0].move) : '0000')); }
      throw e;
    }
  }

  function startSearch(pos, params) {
    // stop any previous search
    if (E.session) { E.stopFlag = true; E.session.finished = true; E.session = null; }
    E.stopFlag = false;
    resetSearchState();
    E.deadline = params.movetime > 0 ? now() + params.movetime : 0;
    E.maxNodes = params.nodes > 0 ? params.nodes : 0;
    var rootMoves = makeRootMoves(pos);
    var ss = {
      id: ++E.searchId, pos: pos, rootMoves: rootMoves, doneDepth: 0, curDepth: 1, idx: 0,
      partial: new Map(), maxDepth: params.maxDepth, deadline: E.deadline, start: now(),
      finished: false, report: ''
    };
    E.session = ss; E.searching = true;
    if (!rootMoves.length) { finishSearch(ss); return; }
    schedule(function () { stepSearch(ss); });
  }

  function handleGo(tokens) {
    var pos = E.pos, depth = 0, movetime = 0, wtime = 0, btime = 0, winc = 0, binc = 0, nodes = 0, infinite = false;
    for (var i = 1; i < tokens.length; i++) {
      var t = tokens[i];
      if (t === 'depth') depth = parseInt(tokens[++i], 10) || 0;
      else if (t === 'movetime') movetime = parseInt(tokens[++i], 10) || 0;
      else if (t === 'wtime') wtime = parseInt(tokens[++i], 10) || 0;
      else if (t === 'btime') btime = parseInt(tokens[++i], 10) || 0;
      else if (t === 'winc') winc = parseInt(tokens[++i], 10) || 0;
      else if (t === 'binc') binc = parseInt(tokens[++i], 10) || 0;
      else if (t === 'nodes') nodes = parseInt(tokens[++i], 10) || 0;
      else if (t === 'infinite') infinite = true;
      else if (t === 'movestogo' || t === 'searchmoves') { i++; }
    }
    if (!depth) depth = 64;
    if (depth > 64) depth = 64;
    if (!movetime && !infinite && !nodes) {
      var myTime = pos.stm === WHITE ? wtime : btime;
      var inc = pos.stm === WHITE ? winc : binc;
      if (myTime > 0) movetime = Math.max(20, Math.floor(myTime / 30 + inc / 2));
      else movetime = 1000;
    }
    startSearch(pos, { maxDepth: depth, movetime: movetime, nodes: nodes });
  }

  function handlePosition(tokens) {
    var pos = E.pos;
    // reset to start position
    parseFen(pos, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    var i = 1;
    if (tokens[i] === 'startpos') {
      i++;
    } else if (tokens[i] === 'fen') {
      var fen = tokens.slice(i + 1, i + 7).join(' ');
      parseFen(pos, fen);
      i += 7;
    }
    if (tokens[i] === 'moves') {
      i++;
      for (; i < tokens.length; i++) {
        var m = findMove(pos, tokens[i]);
        if (!m) break;
        makeMove(pos, m);
      }
    }
    HPLY = 0;
  }

  function handleLine(line) {
    if (line == null) return;
    var s = String(line).trim();
    if (!s) return;
    var tokens = s.split(/\s+/);
    var cmd = tokens[0];
    if (cmd === 'uci') {
      emitLine('id name Brilliant JS 1.0');
      emitLine('id author chess-helper');
      emitLine('option name Hash type spin default 16 min 1 max 4096');
      emitLine('option name Threads type spin default 1 min 1 max 1');
      emitLine('option name MultiPV type spin default 1 min 1 max 64');
      emitLine('option name Skill Level type spin default 20 min 0 max 20');
      emitLine('option name Contempt type spin default 0 min -100 max 100');
      emitLine('option name Temperature type spin default 35 min 0 max 100');
      emitLine('option name Aggression type spin default 60 min 0 max 100');
      emitLine('option name SacBudget type spin default 180 min 0 max 2000');
      emitLine('option name Style type string default balanced');
      emitLine('uciok');
    } else if (cmd === 'isready') {
      emitLine('readyok');
    } else if (cmd === 'ucinewgame') {
      S.tt.clear();
    } else if (cmd === 'setoption') {
      var m = s.match(/^setoption\s+name\s+(.+?)(?:\s+value\s+(.*))?$/i);
      if (m) uciSetOption(m[1], m[2] == null ? '' : m[2]);
    } else if (cmd === 'position') {
      handlePosition(tokens);
    } else if (cmd === 'go') {
      handleGo(tokens);
    } else if (cmd === 'stop') {
      if (E.searching) E.stopFlag = true;
    } else if (cmd === 'quit') {
      if (E.searching) E.stopFlag = true;
      if (E.session) { E.session.finished = true; E.session = null; }
      E.searching = false;
    } else if (cmd === 'ponderhit') {
      // no pondering implemented
    }
  }

  // ── synchronous search for tests / direct use ──────────────────────────
  function searchSync(fen, params) {
    params = params || {};
    var pos = new Position();
    parseFen(pos, fen);
    HPLY = 0;
    if (params.Temperature != null) E.options.Temperature = params.Temperature;
    if (params.Aggression != null) E.options.Aggression = params.Aggression;
    if (params.SacBudget != null) E.options.SacBudget = params.SacBudget;
    if (params.MultiPV != null) E.options.MultiPV = params.MultiPV;
    resetSearchState();
    E.stopFlag = false;
    E.deadline = params.movetime ? now() + params.movetime : 0;
    E.maxNodes = params.nodes || 0;
    var maxDepth = Math.min(params.depth || 64, 64);
    var root = makeRootMoves(pos);
    var done = 0, report = '', i;
    for (var d = 1; d <= maxDepth; d++) {
      var partial = new Map(), timeout = false;
      for (i = 0; i < root.length; i++) {
        if (expired()) { timeout = true; break; }
        var rm = root[i], mm = rm.move;
        makeMove(pos, mm);
        var sc, pv = [mm];
        try {
          S.pvLen[1] = 0;
          sc = -negamax(pos, d - 1, -INF, INF, 1);
          var pl = S.pvLen[1];
          for (var k = 0; k < pl; k++) pv.push(S.pv[128 + k]);
        } catch (e) { if (e !== TIMEOUT) throw e; timeout = true; }
        finally { unmakeMove(pos, mm); }
        if (timeout) break;
        partial.set(mm, { score: sc, pv: pv });
      }
      if (timeout) break;
      for (i = 0; i < root.length; i++) {
        var g = partial.get(root[i].move);
        if (g) { root[i].score = g.score; root[i].pv = g.pv; }
      }
      done = d;
      report = brilliantSelect(pos, root, E.options).report;
    }
    if (done === 0) report = brilliantSelect(pos, root, E.options).report;
    E.deadline = 0; E.maxNodes = 0;
    var lines = [];
    for (i = 0; i < root.length; i++) {
      var r = root[i];
      lines.push({
        uci: moveToUci(r.move), score: r.score, out: r.outScore, rank: r.rank,
        scoreStr: scoreString(r.outScore), pv: r.pv.map(moveToUci), brill: r.brill
      });
    }
    return {
      move: root.length ? moveToUci(root[0].move) : '0000', depth: done,
      nodes: S.nodes, report: report, lines: lines
    };
  }

  // ── tests helper: perft ────────────────────────────────────────────────
  function perft(pos, depth) {
    if (depth === 0) return 1;
    var moves = generateLegal(pos);
    if (depth === 1) return moves.length;
    var n = 0;
    for (var i = 0; i < moves.length; i++) {
      makeMove(pos, moves[i]);
      n += perft(pos, depth - 1);
      unmakeMove(pos, moves[i]);
    }
    return n;
  }

  // ── runtime wiring ─────────────────────────────────────────────────────
  E.pos = new Position();
  parseFen(E.pos, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      E: E, S: S, Position: Position, parseFen: parseFen, posFen: posFen,
      generateLegal: generateLegal, perft: perft, evaluate: evaluate,
      searchSync: searchSync, handleLine: handleLine, moveToUci: moveToUci
    };
  } else if (typeof root !== 'undefined' && root && typeof root === 'object') {
    // Web Worker or page: accept UCI lines through onmessage
    root.onmessage = function (e) {
      var data = (e && typeof e === 'object' && 'data' in e) ? e.data : e;
      if (typeof data === 'string') handleLine(data);
    };
    root.BrilliantEngine = E;
    root.__BR_TEST__ = {
      Position: Position, parseFen: parseFen, posFen: posFen, generateLegal: generateLegal,
      perft: perft, evaluate: evaluate, searchSync: searchSync, handleLine: handleLine,
      moveToUci: moveToUci
    };
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
