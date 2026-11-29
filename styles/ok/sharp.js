/* Острый: максимум напряжения, взаимных атак и фигур на доске.
   Избегаем упрощений и спокойных эндшпилей. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.sharp = {
    id: 'sharp', name: 'Острый', contempt: 55, margin: 75,
    bookCategories: ['mate', 'trap', 'aggressive', 'classic', 'positional'],
    choose: function (ctx) {
      const U = window.__CA_STYLE_UTIL__;
      if (!U || typeof window.Chess === 'undefined') return null;
      const mate = U.matePick(ctx.moves);
      if (mate && mate.score > 90000) return U.result({ m: mate }, 'мат');
      let best = null;
      for (const m of U.pool(ctx, this.margin)) {
        const f = U.feature(ctx.fen, m.move, ctx.myColor);
        if (!f) continue;
        const after = U.after(ctx.fen, m.move);
        const keepQueens = after && U.squares(after, ctx.myColor)
          .some(function (p) { return p.type === 'q'; }) ? 12 : 0;
        const s = m.score
          + 11 * f.tension
          + 17 * (f.check ? 1 : 0)
          + 11 * f.enemyExposure
          + 14 * (f.sac ? 1 : 0)
          + 9 * (f.capture ? 1 : 0)
          + 6 * f.mobility
          + keepQueens
          - 12 * (f.endgame ? 1 : 0)
          - 6 * (f.draw ? 1 : 0);
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'осложнения', best && best.f && best.f.sac) : null;
    }
  };
})();
