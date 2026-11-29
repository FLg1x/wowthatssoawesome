/* Гамбитный: в дебюте — центр, развитие и жертва ради инициативы;
   в эндшпиле — проходные пешки и активность. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.gambit = {
    id: 'gambit', name: 'Гамбитный', contempt: 70, margin: 90,
    bookCategories: ['trap', 'aggressive', 'mate', 'classic', 'positional'],
    choose: function (ctx) {
      const U = window.__CA_STYLE_UTIL__;
      if (!U || typeof window.Chess === 'undefined') return null;
      const mate = U.matePick(ctx.moves);
      if (mate && mate.score > 90000) return U.result({ m: mate }, 'мат');
      const moveNo = parseInt((ctx.fen.split(' ')[5] || '1'), 10) || 1;
      const early = moveNo <= 14;
      let best = null;
      for (const m of U.pool(ctx, this.margin)) {
        const f = U.feature(ctx.fen, m.move, ctx.myColor);
        if (!f) continue;
        let s = m.score
          + 14 * (f.check ? 1 : 0)
          + 9 * f.enemyExposure
          - 6 * f.ownExposure
          - 8 * f.pawns.doubled;
        if (early) {
          s += 18 * f.center + 13 * (4 - f.homeMinors);
          if (f.sac) s += f.guarded ? 34 : 20;
          if (f.moved === 'p' && f.center >= 2) s += 10;
        } else {
          s += 9 * f.pawns.passed + 7 * f.tension + 6 * f.rooksOpen;
          if (f.sac && f.guarded) s += 16;
        }
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, early ? 'гамбит: инициатива' : 'активный эндшпиль',
        best && best.f && best.f.sac) : null;
    }
  };
})();
