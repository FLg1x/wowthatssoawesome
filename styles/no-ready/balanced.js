/* Сбалансированный: доверяем движку, но берём небольшие позиционные бонусы.
   Никаких насильственных жертв — только если движок их сам одобрил. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.balanced = {
    id: 'balanced', name: 'Сбалансированный', contempt: 0, margin: 15,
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
        const s = m.score
          + 5 * f.center
          + 3 * (4 - f.homeMinors)
          + 2 * f.shield
          - 3 * f.ownExposure
          - (f.sac ? 20 : 0)
          - 6 * f.pawns.doubled
          - 4 * f.pawns.isolated
          + 5 * f.pawns.passed
          + 3 * f.rooksOpen;
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'сбалансированный выбор') : null;
    }
  };
})();
