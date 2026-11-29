/* Агрессивный: ищем шахи, взятия и давление на короля соперника.
   Допускаем материальную уступку в пределах margin ради инициативы. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.aggressive = {
    id: 'aggressive', name: 'Агрессивный', contempt: 40, margin: 60,
    bookCategories: ['aggressive', 'trap', 'classic', 'positional', 'mate'],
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
          + 22 * (f.check ? 1 : 0)
          + 11 * f.enemyExposure
          - 8 * f.ownExposure
          + 10 * (f.capture ? 1 : 0)
          + (f.sac ? 26 + 9 * f.enemyExposure : 0)
          + 8 * f.tension
          + 4 * f.center
          + 6 * (4 - f.homeMinors)
          - 8 * (f.endgame ? 1 : 0);
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'атака', best && best.f && best.f.sac) : null;
    }
  };
})();
