/* Охотник: «умная жертва» — после хода наша атакующая фигура оказывается
   прикрыта своей и одновременно под боем у врага. Именно тот паттерн,
   который в оригинале был зашит в processBestMove. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.hunter = {
    id: 'hunter', name: 'Охотник', contempt: 65, margin: 80,
    bookCategories: ['trap', 'mate', 'aggressive', 'classic', 'positional'],
    choose: function (ctx) {
      const U = window.__CA_STYLE_UTIL__;
      if (!U || typeof window.Chess === 'undefined') return null;
      const mate = U.matePick(ctx.moves);
      if (mate && mate.score > 90000) return U.result({ m: mate }, 'мат');
      let best = null;
      for (const m of U.pool(ctx, this.margin)) {
        const f = U.feature(ctx.fen, m.move, ctx.myColor);
        if (!f) continue;
        let rank = 0;
        if ((f.sac || f.capture) && f.guarded && f.hunted) rank = 5;   // идеальная приманка
        else if (f.guarded && f.hunted) rank = 4;
        else if (f.sac && f.guarded) rank = 3;
        else if (f.guarded) rank = 2;
        else if (f.sac) rank = 1;
        const s = m.score
          + 26 * rank
          + 11 * f.enemyExposure
          - 7 * f.ownExposure
          + 9 * (f.check ? 1 : 0)
          + 4 * f.center;
        if (!best || s > best.s) best = { m: m, f: f, s: s, rank: rank };
      }
      if (!best) return null;
      return U.result(best, best.rank ? 'охота: прикрытая жертва' : 'охотник: лучший ход',
        best.f.sac && best.f.guarded);
    }
  };
})();
