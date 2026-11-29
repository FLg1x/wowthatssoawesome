/* Человечный: «естественные» ходы — развитие, рокировка, централизация
   ладей, никаких движковых выкрутасов. Лёгкий рандом среди равных. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.human = {
    id: 'human', name: 'Человечный', contempt: 10, margin: 45,
    bookCategories: ['classic', 'positional', 'aggressive', 'trap', 'mate'],
    choose: function (ctx) {
      const U = window.__CA_STYLE_UTIL__;
      if (!U || typeof window.Chess === 'undefined') return null;
      const mate = U.matePick(ctx.moves);
      if (mate && mate.score > 90000) return U.result({ m: mate }, 'мат');
      let best = null;
      for (const m of U.pool(ctx, this.margin)) {
        const f = U.feature(ctx.fen, m.move, ctx.myColor);
        if (!f) continue;
        let s = m.score
          + 7 * (4 - f.homeMinors)
          + 6 * f.center
          + 5 * f.shield
          + 5 * f.pawns.passed
          - 7 * (f.sac ? 1 : 0)
          - 5 * f.tension
          - 5 * f.pawns.doubled
          + 3 * f.rooksOpen
          + Math.random() * 18; // живой человек не всегда берёт «идеальный» ход
        if (ctx.bookMove && m.move === ctx.bookMove.uci) s += 25;
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'по-человечески') : null;
    }
  };
})();
