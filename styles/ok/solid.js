/* Крепкий: минимум риска. Щит короля, размены при перевесе,
   никаких пешечных дыр возле короля и никаких жертв без явной нужды. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.solid = {
    id: 'solid', name: 'Крепкий', contempt: -55, margin: 20,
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
          + 14 * f.shield
          - 9 * f.ownExposure
          - 10 * f.tension
          - 18 * (f.sac ? 1 : 0)
          - 7 * f.pawns.doubled
          - 6 * f.pawns.isolated
          + 5 * (4 - f.homeMinors);
        if (ahead && f.capture) s += 12;
        if (f.pawnNearKing) s -= 16;
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'крепко') : null;
    }
  };
})();
