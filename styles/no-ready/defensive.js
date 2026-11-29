/* Оборонительный: приоритет безопасности своего короля и отсутствие
   ненужных осложнений. При материальном перевесе — размениваем фигуры. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.defensive = {
    id: 'defensive', name: 'Оборонительный', contempt: -35, margin: 35,
    bookCategories: ['positional', 'classic', 'trap', 'aggressive', 'mate'],
    choose: function (ctx) {
      const U = window.__CA_STYLE_UTIL__;
      if (!U || typeof window.Chess === 'undefined') return null;
      const mate = U.matePick(ctx.moves);
      if (mate && mate.score > 90000) return U.result({ m: mate }, 'мат');
      const before = U.game(ctx.fen);
      const enemy = ctx.myColor === 'w' ? 'b' : 'w';
      const ahead = U.material(before, ctx.myColor) > U.material(before, enemy);
      let best = null;
      for (const m of U.pool(ctx, this.margin)) {
        const f = U.feature(ctx.fen, m.move, ctx.myColor);
        if (!f) continue;
        let s = m.score
          + 12 * f.shield
          - 9 * f.ownExposure
          - 7 * f.tension
          - 16 * (f.sac ? 1 : 0)
          - 5 * f.pawns.doubled
          + 4 * (4 - f.homeMinors);
        if (ahead && f.capture) s += 10;
        if (f.pawnNearKing) s -= 14;
        if (f.endgame && ahead) s += 8;
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'надёжно, без осложнений') : null;
    }
  };
})();
