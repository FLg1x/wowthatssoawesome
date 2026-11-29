/* Позиционный: пешечная структура, центр, ладьи на открытых линиях,
   слоновья пара, конь на укреплённом аванпосте. Избегаем авантюр. */
(function () {
  'use strict';
  const R = (window.__CHESS_ASSIST_STYLES__ = window.__CHESS_ASSIST_STYLES__ || {});
  R.positional = {
    id: 'positional', name: 'Позиционный', contempt: -20, margin: 30,
    bookCategories: ['positional', 'classic', 'aggressive', 'trap', 'mate'],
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
        if (!after) continue;
        const my = U.squares(after, ctx.myColor);
        const bishops = my.filter(function (p) { return p.type === 'b'; }).length;
        let outposts = 0;
        for (const p of my) {
          if (p.type !== 'n') continue;
          const r = parseInt(p.square[1], 10);
          const advanced = ctx.myColor === 'w' ? r >= 5 : r <= 4;
          if (advanced && U.attackedBy(after, p.square, ctx.myColor)) outposts++;
        }
        const s = m.score
          + 7 * f.center
          + 6 * f.pawns.passed
          - 8 * f.pawns.doubled
          - 6 * f.pawns.isolated
          + 5 * (4 - f.homeMinors)
          + 9 * f.rooksOpen
          + (bishops >= 2 ? 16 : 0)
          + 12 * outposts
          + 4 * f.shield
          - 5 * f.tension
          - 14 * (f.sac ? 1 : 0);
        if (!best || s > best.s) best = { m: m, f: f, s: s };
      }
      return best ? U.result(best, 'позиция') : null;
    }
  };
})();
