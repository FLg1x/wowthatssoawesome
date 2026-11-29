# Стили шахматного помощника

В папке — 9 настоящих алгоритмов, по одному на каждый стиль из скрипта
`chesscom-assist-v44-plus.user.js`, плюс общие утилиты и загрузчик.

Раньше стиль фактически сводился к `Contempt` и паре `if` в `processBestMove`.
Теперь каждый стиль — это функция `choose(ctx)`, которая перебирает
кандидатов из MultiPV, прокручивает каждый ход на доске через chess.js и
оценивает его по своим критериям: шахи, взятия, жертвы, безопасность короля,
центр, развитие, пешечная структура, напряжение, открытые линии и т.д.

## Состав

| Файл | Стиль | Идея |
|---|---|---|
| `_common.js` | утилиты | разбор FEN, атаки, щит короля, структура пешек |
| `balanced.js` | Сбалансированный | доверие движку + мелкие позиционные бонусы |
| `defensive.js` | Оборонительный | щит короля, размены при перевесе, без жертв |
| `aggressive.js` | Агрессивный | шахи, давление на короля, жертвы ради инициативы |
| `gambit.js` | Гамбитный | дебют: центр и развитие; эндшпиль: проходные |
| `positional.js` | Позиционный | структура, аванпосты, слоновья пара, открытые линии |
| `sharp.js` | Острый | максимум напряжения, сохранение ферзей |
| `solid.js` | Крепкий | минимум риска, никаких дыр у короля |
| `human.js` | Человечный | естественные ходы + лёгкий рандом |
| `hunter.js` | Охотник | прикрытая жертва: фигура под боем, но защищена |
| `brilliant.js` | Бриллиантовый | память партии, план на короля, жертвы и форсированный мат |
| `loader.js` | загрузчик | динамическая загрузка через `GM_xmlhttpRequest` |

## Вариант A — `@require` (самый простой)

Залить папку в репо и дописать в шапку userscript **до** тела скрипта:

```js
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/_common.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/balanced.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/defensive.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/aggressive.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/gambit.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/positional.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/sharp.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/solid.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/human.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/hunter.js?v=1
// @require https://raw.githubusercontent.com/<USER>/<REPO>/main/styles/brilliant.js?v=1
```

`@connect raw.githubusercontent.com` и `@grant GM_xmlhttpRequest` в шапке уже есть.
`?v=1` — чтобы Tampermonkey не кешировал старую версию; при обновлении увеличивай номер.

## Вариант B — динамическая загрузка через raw GitHub

Если хочешь подтягивать стили во время работы скрипта:

1. Добавить `loader.js` в шапку через `@require` (или вставить его код в тело).
2. После функции `gmFetch()` (~строка 3693) добавить:

```js
window.__CA_GM_FETCH__ = gmFetch;
```

3. В ветке `readyok` (~строка 3713) вместо/после `applyEngineStyle()`:

```js
if (!window.__CA_STYLES_LOADED__) loadStyles();
```

## Подключение к `processBestMove()`

1. В `applyEngineStyle()` (~строка 3612) заменить:

```js
const c = STYLE_CONTEMPT[engineStyle] || 0;
```

на:

```js
const mod = window.__CHESS_ASSIST_STYLES__ && window.__CHESS_ASSIST_STYLES__[engineStyle];
const c = mod && typeof mod.contempt === 'number'
  ? mod.contempt : (STYLE_CONTEMPT[engineStyle] || 0);
```

2. В `processBestMove()` сразу после `let styleApplied = false;` (строка 3995)
   вставить хук:

```js
const styleMod = window.__CHESS_ASSIST_STYLES__ && window.__CHESS_ASSIST_STYLES__[engineStyle];
if (styleMod && typeof styleMod.choose === 'function' &&
    !featRumble && (currentMode === 'j' || currentMode === 'f1')) {
  const pick = styleMod.choose({
    fen: currentFen,
    moves: multipvMoves,
    myColor, turnIsWhite, isMyTurn,
    mode: currentMode,
    bookMove: (typeof getBookMove === 'function' ? getBookMove(currentFen) : null)
  });
  if (pick && pick.move) {
    selectedMove = pick.move;
    selectedPv = pick.pv || selectedMove;
    isBrilliant = !!pick.brilliant;
    styleApplied = true;
  }
}
```

3. В условии старого блока (строка 3997) добавить `!styleApplied &&`:

```js
if (!featRumble && !styleApplied && engineStyle !== 'balanced' &&
    (currentMode === 'j' || currentMode === 'f1')) {
```

Это важный шаг: иначе старая логика с `Contempt`/`margin` перезапишет выбор модуля.

4. Опционально: в `RUMBLE_POOL` уже есть все 9 стилей. Воркеры читают
   `STYLE_CONTEMPT[slot.style]` (строки 3816 и 3859) — можно заменить на
   `mod.contempt` из реестра, чтобы и «борьба» использовала новые значения.

## Бриллиантовый: память и план

`brilliant.js` — не просто набор эвристик. Внутри:

- **память партии** в `sessionStorage` (`ca_brilliant_memory_v1`) и в памяти вкладки:
  хранится план, цель (квадрат короля), число escape-квадратов, попадания/провалы;
- **план атаки**: если у короля соперника нет «люфта» и escape-квадратов мало,
  модуль ведёт сеть несколько ходов и не бросает её после первой неудачи;
- **форсированный мат**: мини-поиск по шахам/взятиям на 4 полухода, поэтому
  находит жертву ферзя, после которой мат через ход-два;
- **SEE**: жертва отличается от размена по реальному материальному итогу,
  а `brilliant: true` ставится только за жертву, которая ведёт к мату или
  к сильной атаке при живой оценке движка;
- **антиблаундер**: ход не может быть хуже лучшего больше чем на `margin` (220), а если стиль всё же ушёл дальше — берётся лучший ход движка.

Поиск ограничен ~320 мс и 45 000 узлов на вызов, чтобы не вешать страницу.
Память сбрасывается при старте новой партии или глубоком откате ходов.

## Контракт `choose(ctx)`

`ctx` содержит: `fen`, `moves` (массив `{move, score, pv, isMate, mateIn}`),
`myColor`, `turnIsWhite`, `isMyTurn`, `mode`, `bookMove`.

Возврат: `{ move, pv, score, reason, brilliant }` или `null` (тогда работает
 штатная логика). Мат всегда имеет приоритет над стилистикой.

Все модули изолированы: не трогают внутренние функции основного скрипта,
используют только глобальный `Chess` и `window.__CA_STYLE_UTIL__`.
