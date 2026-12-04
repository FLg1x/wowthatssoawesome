// ==UserScript==
// @name         The Swaggiest Chess Helper V.69.0 — Presets & Brilliancy Edition
// @name:ru      Самый сваговый шахматный помощник V.69.0 — Пресеты и Бриллианты
// @namespace    http://tampermonkey.net/
// @version      69.0
// @updateURL    https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/main/sixseven.js
// @downloadURL  https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/main/sixseven.js
// @description  Stockfish WASM Assist: F2 color, F3 flip, Hunter style and multi-engine rumble voting.
// @description:ru Помощник для Chess.com: F2 цвет, F3 переворот, стиль «Охотник» и голосование нескольких Stockfish.
// @author       urs_ditch (patched by LO & ENI)
// @license      CC BY-NC-ND 4.0
// @match        https://www.chess.com/*
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// @connect      *
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/_common.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/balanced.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/defensive.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/aggressive.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/gambit.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/positional.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/sharp.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/solid.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/human.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/hunter.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/brilliant.js
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    const STOCKFISH_WASM_WORKER = 'https://raw.githubusercontent.com/FLg1x/TEST/refs/heads/main/stockfish-19.js';
    const STOCKFISH_WASM_LEGACY = 'https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/stockfish-19-asm.js';
    const NNUE_GLUE = 'https://cdn.jsdelivr.net/npm/stockfish-nnue.wasm@1.0.0-1946a675.smolnet/stockfish.js';
    const NNUE_WASM = 'https://cdn.jsdelivr.net/npm/stockfish-nnue.wasm@1.0.0-1946a675.smolnet/stockfish.wasm';
    const LOCAL_WASM_PATH = 'file:///C:/Users/Admin/Downloads/test/stockfish-19.wasm';
    const LOCAL_GLUE_PATH = 'file:///C:/Users/Admin/Downloads/test/stockfish-19.js';
    const LEGACY_GLUE_PATH = 'file:///C:/Users/Admin/Downloads/test/stockfish-19-asm.js';
    let engineSource = localStorage.getItem('chess_assist_engine_src');
    // один раз принудительно ставим GitHub основным, дальше выбор пользователя сохраняется
    if (localStorage.getItem('chess_assist_engine_src_v2') !== '1') {
        engineSource = 'github';
        localStorage.setItem('chess_assist_engine_src', 'github');
        localStorage.setItem('chess_assist_engine_src_v2', '1');
    }
    if (engineSource !== 'local' && engineSource !== 'github' && engineSource !== 'nnue') engineSource = 'github';
    let wasmObjectUrl = null;
    let engineInitTimer = null;
    let engineGlueIndex = 0;
    const CHESS_JS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js';
    const STYLE_BASE = 'https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/main/styles/ok/';
    const STYLE_FILES = ['_common', 'balanced', 'defensive', 'aggressive', 'gambit', 'positional',
        'sharp', 'solid', 'human', 'hunter', 'brilliant'];
    let stylesBooted = false;
    function bootFreshStyles(done) {
        if (stylesBooted) { done(); return; }
        stylesBooted = true;
        let finished = false;
        const finish = function () { if (!finished) { finished = true; done(); } };
        setTimeout(finish, 6000);
        if (typeof GM_xmlhttpRequest !== 'function') { finish(); return; }
        let left = STYLE_FILES.length;
        STYLE_FILES.forEach(function (name) {
            GM_xmlhttpRequest({
                method: 'GET',
                url: STYLE_BASE + name + '.js?cb=' + Date.now() + '_' + Math.random().toString(36).slice(2),
                onload: function (r) {
                    if (r && (r.status === 200 || !r.status) && r.responseText) {
                        try { window.eval(r.responseText); } catch (e) { console.warn('[CA style]', name, e); }
                    }
                    if (--left === 0) finish();
                },
                onerror: function () { if (--left === 0) finish(); },
                ontimeout: function () { if (--left === 0) finish(); }
            });
        });
    }

    const script = document.createElement('script');
    script.src = CHESS_JS_CDN;
    document.head.appendChild(script);

    let engine = null;
    let isCalculating = false;
    let isEngineReady = false;
    let currentFen = '';
    let multipvMoves = [];
    let currentMode = 'j';
    let isPanelHidden = false;

    // ── v68: «борьба крутяк» — несколько Stockfish голосуют за ход ───
    let featRumble = localStorage.getItem('chess_assist_feat_rumble') === 'true';
    const RUMBLE_SIZE = 3;
    const RUMBLE_POOL = ['aggressive', 'defensive', 'sharp', 'gambit', 'solid', 'hunter', 'balanced', 'human', 'positional'];
    const STYLE_SHORT = { balanced: 'BL', defensive: 'DEF', aggressive: 'AGG', gambit: 'GMB', positional: 'POS', sharp: 'SHP', solid: 'SLD', human: 'HUM', hunter: 'HNT' };
    let rumbleWorkers = [];
    let rumbleResults = [];
    let rumbleCursor = 0;
    let rumbleRosterNow = [];

    let activeLine = [];
    let lineBaseFen = '';

    // король, которому светит мат: { sq: 'e8', cls: 'hl-king-lost' | 'hl-king-check' }
    let kingMark = null;
    let lastEngineEval = null;
    let lastEngineFen = '';
    let lastSearchDepth = 0;

    // ── фишки: включаются/выключаются в меню ──────────────────────
    let featKing = localStorage.getItem('chess_assist_feat_king') !== 'false';
    let featStale = localStorage.getItem('chess_assist_feat_stale') !== 'false';
    let featEval = localStorage.getItem('chess_assist_feat_eval') !== 'false';
    let ratingManualOff = localStorage.getItem('chess_assist_rating_manual_off') === 'true' ||
        localStorage.getItem('chess_assist_feat_rating') === 'false';
    let featRating = !ratingManualOff && localStorage.getItem('chess_assist_feat_rating') !== 'false';
    let featNextCheck = localStorage.getItem('chess_assist_feat_check') !== 'false';
    let featGraph = localStorage.getItem('chess_assist_feat_graph') !== 'false';
    let featAlerts = localStorage.getItem('chess_assist_feat_alerts') !== 'false';
    let featSound = localStorage.getItem('chess_assist_feat_sound') === 'true';
    let featConfetti = localStorage.getItem('chess_assist_feat_confetti') !== 'false';
    let featMood = localStorage.getItem('chess_assist_feat_mood') !== 'false';
    let featChat = localStorage.getItem('chess_assist_feat_chat') !== 'false';
    let featShake = localStorage.getItem('chess_assist_feat_shake') !== 'false';
    let featPawnRadar = localStorage.getItem('chess_assist_feat_pawn') === 'true';
    let pawnRadarCount = 0;
    let pawnRadarFen = '';
    let featThreatRadar = localStorage.getItem('chess_assist_feat_threat') === 'true';
    let threatRadarCount = 0;
    let threatRadarFen = '';
    let featHang = localStorage.getItem('chess_assist_feat_hang') === 'true';
    let hangCount = 0;
    let hangFen = '';
    let featReply = localStorage.getItem('chess_assist_feat_reply') === 'true';
    let featOnly = localStorage.getItem('chess_assist_feat_only') === 'true';
    let featCombo = localStorage.getItem('chess_assist_feat_combo') === 'true';
    let featAutoJ = localStorage.getItem('chess_assist_feat_autoj') === 'true';
    let autoJLastFen = '';
    let featKeysOnly = localStorage.getItem('chess_assist_feat_keysonly') === 'true';
    let featBookAll = localStorage.getItem('chess_assist_feat_bookall') === 'true';
    let featRoundAsk = localStorage.getItem('chess_assist_feat_roundask') === 'true';
    let featAutoMove = localStorage.getItem('chess_assist_feat_automove') === 'true';
    let featHiddenRun = localStorage.getItem('chess_assist_feat_hiddenrun') !== 'false';
    let featMateHunt = localStorage.getItem('chess_assist_feat_matehunt') === 'true';
    let autoMoveMode = localStorage.getItem('chess_assist_automove_mode');
    if (autoMoveMode !== 'pre' && autoMoveMode !== 'normal' && autoMoveMode !== 'analysis') autoMoveMode = 'normal';
    let premoveQueue = [];
    let premoveIndex = 0;
    let premoveRunning = false;
    let premoveTimer = null;
    let premoveLastFen = '';
    let autoMovePending = false;
    let autoMoveBaseFen = '';
    let autoMoveKey = '';
    let autoMoveWatchdog = null;
    let autoMoveTimer = null;
    let autoDelayA = parseFloat(localStorage.getItem('chess_assist_automove_delay_a'));
    if (!isFinite(autoDelayA) || autoDelayA < 0) autoDelayA = 0.4;
    let autoDelayB = parseFloat(localStorage.getItem('chess_assist_automove_delay_b'));
    if (!isFinite(autoDelayB) || autoDelayB <= 0) autoDelayB = NaN;
    let roundModalOpen = false;
    // состояние раунда переживает перезагрузку страницы
    let roundState = null;
    try { roundState = JSON.parse(localStorage.getItem('chess_assist_round_state') || 'null'); } catch (e) { roundState = null; }
    let roundAskedKey = (roundState && roundState.fenKey) || '';
    let lastRoundFullmove = (roundState && roundState.fullmove) || 0;
    function saveRoundState(fullmove, fenKey) {
        try {
            localStorage.setItem('chess_assist_round_state', JSON.stringify({
                fullmove: fullmove || 1,
                fenKey: fenKey || '',
                color: myColor,
                ts: Date.now()
            }));
        } catch (e) {}
    }
    let featMate = true;   // мат-счётчик — всегда включён по базе
    let featClassic = localStorage.getItem('chess_assist_preset_classic') === 'true';
    let classicSnapshot = null;
    let featPlayback = true;   // покадровый прогноз — всегда включён по базе

    // покадровый показ прогноза F1
    let futurePlayMoves = [];
    let futurePlayIndex = 0;
    let futurePlayTimer = null;
    let futurePlayPaused = false;
    const FUTURE_PLAY_DELAY = 700;
    const CLASSIC_NEW_KEYS = ['combo','autoj','automove','gifts','bookline','pawn','threat','hang','reply','only','confetti','mood','chat','shake','sound','graph','alerts','repeat','clock','material','random','coords','pawnstruct','fastrating','movelog','rumble'];
    const CLASSIC_CORE_KEYS = ['king','stale','eval','rating','check'];

    // статистика качества ходов и история оценки
    const QUALITY_KEYS = ['brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];
    function emptyQualityStats() {
        const o = {};
        QUALITY_KEYS.forEach(k => { o[k] = 0; });
        return o;
    }
    let qualityStats = { me: emptyQualityStats(), opp: emptyQualityStats() };
    let evalHistory = [];
    let alertTimer = null;
    let audioCtx = null;

    // оценка сыгранных ходов: базовая позиция перед нашим ходом
    let baselineEval = null;
    let ratingActive = false;
    let pendingRating = null;
    let lastBoardFen = '';
    let queuedMoveCheck = null;   // ход, пришедший во время поиска движка — оценим после
    let suggestBadge = null;      // метка на подсказанном ходе (внутри highlightLayer)
    let tacticNote = '';          // пояснение материал-ориентированного выбора хода
    let checkerNote = '';         // диагноз чекера материала (SaaS-стиль)
    let councilNote = '';         // результат встроенного совета бриллиантов
    let nextCheckSqs = [];        // куда будет шах после подсказанного хода
    let qualityTimer = null;
    let searchWatchdog = null;
    let suggestTimer = null;      // отложенный показ хода (при задержке > 0)

    // ── память движка: хэш (МБ) + кэш позиций ───────────────────
    const HASH_OPTIONS = [128, 256, 512, 1024];
    let engineHash = parseInt(localStorage.getItem('chess_assist_hash'), 10);
    if (!HASH_OPTIONS.includes(engineHash)) engineHash = 512;
    let featCache = localStorage.getItem('chess_assist_feat_cache') !== 'false';
    let featGifts = localStorage.getItem('chess_assist_feat_gifts') !== 'false';
    let giftFen = '';
    let giftCount = 0;
    let featBookLine = localStorage.getItem('chess_assist_feat_bookline') !== 'false';
    let featRepeat = localStorage.getItem('chess_assist_feat_repeat') !== 'false';
    let featMoveClock = localStorage.getItem('chess_assist_feat_clock') !== 'false';
    let featMaterial = localStorage.getItem('chess_assist_feat_material') !== 'false';
    let featRandom = localStorage.getItem('chess_assist_feat_random') === 'true';
    let featCoords = localStorage.getItem('chess_assist_feat_coords') === 'true';
    let featPawnStruct = localStorage.getItem('chess_assist_feat_pawnstruct') !== 'false';
    let featFastRating = localStorage.getItem('chess_assist_feat_fastrating') === 'true';
    let featMoveLog = localStorage.getItem('chess_assist_feat_movelog') !== 'false';
    let positionSeen = new Map();
    let lastFenKeySeen = '';
    let lastClockFen = '';
    let lastRepeatKey = '';
    let lastFenChangeAt = Date.now();
    let moveLog = [];
    const engineCache = new Map();     // key -> { lines, depth, ts }
    const CACHE_LIMIT = 400;
    let lastSearchFen = '';
    let cacheHits = 0;
    let lastWasCacheHit = false;

    const MOVE_CLASSES = {
        brilliant:   { text: '!!', color: '#22d3ee', label: 'Brilliant' },
        great:       { text: '!',  color: '#58a6ff', label: 'Great' },
        best:        { text: '★',  color: '#7ee787', label: 'Best' },
        good:        { text: '✓',  color: '#9ece6a', label: 'Good' },
        book:        { text: '📖', color: '#f0a35e', label: 'Теория' },
        inaccuracy:  { text: '?!', color: '#f2cc60', label: 'Inaccuracy' },
        mistake:     { text: '?',  color: '#ff9e64', label: 'Mistake' },
        blunder:     { text: '??', color: '#ff5c5c', label: 'Blunder' },
        only:        { text: '★', color: '#fbbf24', label: 'Only move' },
        check:       { text: '+',  color: '#3fb950', label: 'Шах' }
    };

    // ── движок: время и глубина ──────────────────────────────────
    const TIME_OPTIONS = [300, 500, 800, 1000, 1500, 2500, 4000, 6000, 10000];
    let timeIsCustom = localStorage.getItem('chess_assist_time_custom') === 'true';
    let engineMoveTime = parseInt(localStorage.getItem('chess_assist_time'), 10);
    if (timeIsCustom) {
        if (!Number.isFinite(engineMoveTime) || engineMoveTime < 100 || engineMoveTime > 120000) { engineMoveTime = 1000; timeIsCustom = false; }
    } else if (!TIME_OPTIONS.includes(engineMoveTime)) engineMoveTime = 1000;
    const DEPTH_OPTIONS = [500, 240, 120, 86, 64, 48, 40, 32, 24, 20, 16];
    let depthIsCustom = localStorage.getItem('chess_assist_depth_custom') === 'true';
    let engineDepth = parseInt(localStorage.getItem('chess_assist_depth'), 10);
    if (depthIsCustom) {
        if (!Number.isFinite(engineDepth) || engineDepth < 4 || engineDepth > 500) { engineDepth = 120; depthIsCustom = false; }
    } else if (!DEPTH_OPTIONS.includes(engineDepth)) engineDepth = 120;

    // радар пата: ходы, которые прямо сейчас дают пат
    let staleRadarFen = '';
    let staleRadarMoves = [];

    let isChoosingFuture = false;
    let futureMovesCount = 10;

    // ── F1: прогноз всей партии (итеративное продление линии) ────
    const MAX_FUTURE_PLIES = 240;     // до ~120 наших ходов
    const MAX_FUTURE_SEARCHES = 60;   // продлений поиска
    let futureChain = null;           // { startFen, tailFen, plies, sans, seen, searches, lastReason }
    let futureActive = false;         // идёт ли цепочка прогноза прямо сейчас
    let futureSans = [];              // SAN наших ходов для ленты
    let discardBestmove = false;      // отменить прогноз — проглотить следующий bestmove

    let myColor = 'w';
    let manualColor = localStorage.getItem('chess_assist_color');
    if (manualColor !== 'w' && manualColor !== 'b') manualColor = null;

    let forceFlipped = localStorage.getItem('chess_assist_flip') === 'true';

    // ── тема интерфейса ─────────────────────────────────────────
    const THEMES = [
        { id: 'glass',    name: 'Стёкло (по умолчанию)' },
        { id: 'midnight', name: 'Полночь — синий' },
        { id: 'light',    name: 'Светлая' },
        { id: 'neon',     name: 'Неон' },
        { id: 'solar',    name: 'Солнечная' },
        { id: 'mono',     name: 'Монохром (R=G=B)' }
    ];
    let uiTheme = localStorage.getItem('chess_assist_theme') || 'glass';
    if (!THEMES.some(t => t.id === uiTheme)) uiTheme = 'glass';

    // монохром: любой цвет превращается в равные R=G=B (без единого цветного оттенка)
    function gray(color) {
        if (typeof color !== 'string') return '#808080';
        let r = 128, g = 128, b = 128, a = 1;
        let m = color.match(/^#([0-9a-f]{6})$/i);
        if (m) {
            r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16);
        } else {
            m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
            if (m) { r = +m[1]; g = +m[2]; b = +m[3]; if (m[4] !== undefined) a = +m[4]; }
        }
        const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        return a < 1 ? `rgba(${v},${v},${v},${a})` : `rgb(${v},${v},${v})`;
    }
    function tc(color) { return uiTheme === 'mono' ? gray(color) : color; }
    function ensureMonoFonts() {
        if (uiTheme !== 'mono') return;
        if (document.getElementById('ca-mono-fonts')) return;
        const st = document.createElement('style');
        st.id = 'ca-mono-fonts';
        st.textContent = '@import url("https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap");';
        (document.head || document.documentElement).appendChild(st);
    }

    // ── ДОБАВЛЕНО v44.1: стиль движка и дебют ─────────────────────
    let engineStyle = localStorage.getItem('chess_assist_style');
    if (!['balanced', 'defensive', 'aggressive', 'gambit', 'positional', 'sharp', 'solid', 'human', 'hunter', 'brilliant'].includes(engineStyle)) engineStyle = 'balanced';

    // режим стиля: старый Contempt или новый алгоритм из styles/*.js
    let styleMode = localStorage.getItem('chess_assist_style_mode');
    if (styleMode !== 'contempt' && styleMode !== 'algorithm') styleMode = 'algorithm';
    let styleTemp = parseFloat(localStorage.getItem('chess_assist_style_temp'));
    if (!isFinite(styleTemp) || styleTemp < 0 || styleTemp > 100) styleTemp = 35;
    let styleAggro = parseFloat(localStorage.getItem('chess_assist_style_aggro'));
    if (!isFinite(styleAggro) || styleAggro < 0 || styleAggro > 100) styleAggro = 60;
    let styleSac = parseFloat(localStorage.getItem('chess_assist_style_sac'));
    if (!isFinite(styleSac) || styleSac < 0 || styleSac > 900) styleSac = 180;

    // темп показа хода: задержка перед мувом и глубина поиска
    const TEMPO = {
        normal: { label: 'Обычный', delay: 0,   minTime: 0,    multipv: 5 },
        blitz:  { label: 'Blitz',   delay: 0,   minTime: 0,    multipv: 5 },
        bullet: { label: 'Bullet',  delay: 0,   minTime: 0,    multipv: 5, movetimeMax: 100 },
        slow:   { label: 'Slow',    delay: 0,   minTime: 9000, multipv: 12 }
    };
    let tempoMode = localStorage.getItem('chess_assist_tempo');
    if (!TEMPO[tempoMode]) tempoMode = 'normal';
    function tempoTag() {
        return tempoMode === 'normal' ? '' :
            (tempoMode === 'blitz' ? ' · blitz' :
                (tempoMode === 'bullet' ? ' · bullet' : ' · slow 9s'));
    }

    let openingChoice = localStorage.getItem('chess_assist_opening');

    let sideTab = localStorage.getItem('chess_assist_side_tab') || 'w';
    let catTab = localStorage.getItem('chess_assist_cat_tab') || 'all';

    // ── v69: пресеты игры/меню и стили рандома между авто-ходами ───
    const PRESET_GAME_KEY = 'chess_assist_game_presets_v1';
    const PRESET_MENU_KEY = 'chess_assist_menu_presets_v1';
    const PRESET_GAME_OVERRIDE_KEY = 'chess_assist_game_preset_overrides_v1';
    const PRESET_MENU_OVERRIDE_KEY = 'chess_assist_menu_preset_overrides_v1';
    const PRESET_BINDS_KEY = 'chess_assist_keybinds_v1';
    const PRESET_ALG_KEY = 'chess_assist_alg_presets_v1';
    const PRESET_ALG_OVERRIDE_KEY = 'chess_assist_alg_preset_overrides_v1';

    let randomStyle = localStorage.getItem('chess_assist_random_style');
    if (randomStyle !== 'plain' && randomStyle !== 'human') randomStyle = 'plain';
    let randomWindow = parseFloat(localStorage.getItem('chess_assist_random_window'));
    if (!isFinite(randomWindow) || randomWindow < 0) randomWindow = 30;
    let humanRandomWeight = parseFloat(localStorage.getItem('chess_assist_human_random_weight'));
    if (!isFinite(humanRandomWeight) || humanRandomWeight < 0) humanRandomWeight = 100;
    let humanRandomJitter = parseFloat(localStorage.getItem('chess_assist_human_random_jitter'));
    if (!isFinite(humanRandomJitter) || humanRandomJitter < 0) humanRandomJitter = 35;
    let lastOppDifficulty = 0.5;
    let lastOppDifficultyAt = 0;

    const ALL_FLAG_KEYS = [
        'combo', 'king', 'stale', 'eval', 'rating', 'check', 'graph', 'alerts', 'sound',
        'confetti', 'mood', 'chat', 'shake', 'pawn', 'threat', 'hang', 'reply', 'only',
        'autoj', 'cache', 'gifts', 'bookline', 'bookall', 'repeat', 'clock', 'material',
        'random', 'coords', 'pawnstruct', 'fastrating', 'movelog', 'rumble', 'roundask',
        'automove', 'keysonly', 'hiddenrun', 'matehunt'
    ];

    const BIND_ACTIONS = [
        { id: 'autoJ',          label: 'авто-J',          def: ']',    core: false },
        { id: 'automove',       label: 'авто-ход',        def: 'm',    core: false },
        { id: 'hide',           label: 'скрыть всё',      def: '[',    core: true },
        { id: 'pawn',           label: 'радар пешек',     def: 'p',    core: false },
        { id: 'combo',          label: 'комбо',           def: 'c',    core: false },
        { id: 'threat',         label: 'угрозы',          def: 't',    core: false },
        { id: 'hang',           label: 'висящие',         def: 'h',    core: false },
        { id: 'reply',          label: 'ответ',           def: 'r',    core: false },
        { id: 'gifts',          label: 'подарки',         def: 'g',    core: false },
        { id: 'only',           label: 'единственный',    def: 'y',    core: false },
        { id: 'color',          label: 'смена цвета',     def: 'f2',   core: true },
        { id: 'flip',           label: 'переворот',       def: 'f3',   core: true },
        { id: 'menu',           label: 'меню',            def: 'o',    core: true },
        { id: 'best',           label: 'J — лучший ход',  def: 'j',    core: true },
        { id: 'three',          label: 'K — 3 хода',      def: 'k',    core: true },
        { id: 'forecast',       label: 'F1 — прогноз',    def: 'f1',   core: true },
        { id: 'reset',          label: 'L — сброс',       def: 'l',    core: false },
        { id: 'forecastPause',  label: 'пауза прогноза',  def: 'space', core: true },
        { id: 'forecastBack',   label: 'назад прогноза',  def: 'q',    core: true },
        { id: 'forecastNext',   label: 'вперёд прогноза', def: 'e',    core: true },
        { id: 'forecastStop',   label: 'стоп прогноза',   def: 'escape', core: true }
    ];

    function defaultBinds() {
        const o = {};
        BIND_ACTIONS.forEach(a => { o[a.id] = a.def; });
        return o;
    }
    function loadJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const v = JSON.parse(raw);
            return v && typeof v === 'object' ? v : fallback;
        } catch (e) { return fallback; }
    }
    let userGamePresets = loadJson(PRESET_GAME_KEY, []);
    let userMenuPresets = loadJson(PRESET_MENU_KEY, []);
    let userAlgPresets = loadJson(PRESET_ALG_KEY, []);
    let algOverrides = loadJson(PRESET_ALG_OVERRIDE_KEY, {});
    let gameOverrides = loadJson(PRESET_GAME_OVERRIDE_KEY, {});
    let menuOverrides = loadJson(PRESET_MENU_OVERRIDE_KEY, {});
    let activeBinds = Object.assign(defaultBinds(), loadJson(PRESET_BINDS_KEY, {}));
    let activeGamePresetId = localStorage.getItem('chess_assist_active_game_preset') || '';
    let activeMenuPresetId = localStorage.getItem('chess_assist_active_menu_preset') || '';
    let activeAlgPresetId = localStorage.getItem('chess_assist_active_alg_preset') || '';
    let currentKeyTokens = null;
    let presetUiUntil = 0;
    function markPresetUi() { presetUiUntil = Date.now() + 900; }
    function inPresetUi(t) {
        const sels = ['#ca-game-presets', '#ca-menu-presets', '#ca-alg-presets', '#ca-game-preset-add',
            '#ca-menu-preset-add', '#ca-alg-preset-add', '#ca-presets-json', '#ca-preset-toggle-menu',
            '#ca-preset-hide-all', '#ca-preset-auto-j', '#ca-preset-auto-move'];
        return sels.some(s => { const el = menuPanel.querySelector(s); return !!el && el.contains(t); });
    }

    const UI_CUSTOM_KEY = 'chess_assist_ui_custom_v1';
    const DEFAULT_UI = {
        accent: '#00ff88', accent2: '#00d4ff', danger: '#ff5c5c',
        bg: '#101218', alpha: 0.92, text: '#e2e8f0', muted: '#94a3b8',
        border: 'rgba(255,255,255,0.12)', radius: 12, blur: 12,
        font: 1, glow: true, compact: false, motion: true, stealth: false
    };
    let uiCustom = Object.assign({}, DEFAULT_UI, loadJson(UI_CUSTOM_KEY, {}));

    function hexToRgb(hex) {
        const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
        if (!m) return [0, 255, 136];
        return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
    }
    function rgbaOf(hex, a) {
        const r = hexToRgb(hex);
        return `rgba(${r[0]},${r[1]},${r[2]},${a})`;
    }

    function keyTokens(e) {
        const s = new Set();
        if (e.key) s.add(String(e.key).toLowerCase());
        if (e.code) {
            s.add(String(e.code).toLowerCase());
            const m = /^key([a-z])$/i.exec(e.code);
            if (m) s.add(m[1].toLowerCase());
        }
        if (e.key === ' ') s.add('space');
        if (e.code === 'Space') s.add('space');
        if (e.code === 'BracketLeft') s.add('[');
        if (e.code === 'BracketRight') s.add(']');
        return s;
    }
    function canonBind(v) {
        if (!v) return '';
        let s = String(v).trim().toLowerCase();
        if (s === ' ') s = 'space';
        if (s === '[' || s === 'bracketleft') return '[';
        if (s === ']' || s === 'bracketright') return ']';
        let m = /^key([a-z])$/.exec(s); if (m) return m[1];
        m = /^digit([0-9])$/.exec(s); if (m) return m[1];
        return s;
    }
    function canonBinds(v) {
        if (!v) return [];
        return String(v).split(/[\s,]+/).map(canonBind).filter(Boolean);
    }
    function bound(action) {
        if (!currentKeyTokens) return false;
        return canonBinds(activeBinds[action]).some(b => currentKeyTokens.has(b));
    }
    function realTarget(e) {
        return (e.composedPath && e.composedPath()[0]) || e.target;
    }
    function isTypingTarget(t) {
        return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || !!t.isContentEditable);
    }
    function savePresets() {
        try {
            localStorage.setItem(PRESET_GAME_KEY, JSON.stringify(userGamePresets));
            localStorage.setItem(PRESET_MENU_KEY, JSON.stringify(userMenuPresets));
            localStorage.setItem(PRESET_GAME_OVERRIDE_KEY, JSON.stringify(gameOverrides));
            localStorage.setItem(PRESET_MENU_OVERRIDE_KEY, JSON.stringify(menuOverrides));
            localStorage.setItem(PRESET_ALG_KEY, JSON.stringify(userAlgPresets));
            localStorage.setItem(PRESET_ALG_OVERRIDE_KEY, JSON.stringify(algOverrides));
            localStorage.setItem(PRESET_BINDS_KEY, JSON.stringify(activeBinds));
        } catch (e) {}
    }

    const OPENING_META = {
        london:   { name: 'Лондонская система',     color: 'w', cat: 'positional' },
        caro:     { name: 'Защита Каро-Канн',       color: 'b', cat: 'classic' },
        alien:    { name: 'Гамбит Пришельцев',      color: 'w', cat: 'aggressive' },
        evans:    { name: 'Гамбит Эванса',          color: 'w', cat: 'aggressive' },
        danish:   { name: 'Датский гамбит',         color: 'w', cat: 'aggressive' },
        scholar:  { name: 'Учебный мат (детский)',  color: 'w', cat: 'mate' },
        legal:    { name: 'Ловушка Легаля',         color: 'w', cat: 'trap' },
        englund:  { name: 'Гамбит Энглунда',        color: 'b', cat: 'trap' },
        stafford: { name: 'Гамбит Стаффорда',       color: 'b', cat: 'trap' },
        budapest: { name: 'Будапештский гамбит',    color: 'b', cat: 'aggressive' },
        cooltrap: { name: 'Гамбит крутой очень ой ловушка шах мат и тд', color: 'w', cat: 'mate' },
        // белые
        kings:    { name: 'Королевский гамбит',       color: 'w', cat: 'aggressive' },
        hamppe:   { name: 'Гамбиты Гампе и Стейница', color: 'w', cat: 'aggressive' },
        scotchg:  { name: 'Шотландский гамбит',       color: 'w', cat: 'aggressive' },
        bdg:      { name: 'Гамбит Блэкмара — Димера', color: 'w', cat: 'aggressive' },
        staunton: { name: 'Гамбит Стаунтона',         color: 'w', cat: 'aggressive' },
        krejcik:  { name: 'Гамбит Крейчика',          color: 'w', cat: 'aggressive' },
        fried:    { name: 'Атака «Жареная печень»',   color: 'w', cat: 'aggressive' },
        russian:  { name: 'Русская партия — ловушка', color: 'w', cat: 'trap' },
        greco:    { name: 'Ловушка Греко',            color: 'w', cat: 'trap' },
        qg:       { name: 'Ферзевый гамбит',          color: 'w', cat: 'classic' },
        // чёрные
        sicilian: { name: 'Сицилианская защита',       color: 'b', cat: 'classic' },
        french:   { name: 'Французская защита',        color: 'b', cat: 'classic' },
        pirc:     { name: 'Защита Пирца-Уфимцева',     color: 'b', cat: 'classic' },
        scandi:   { name: 'Скандинавская защита',      color: 'b', cat: 'classic' },
        alekhine: { name: 'Защита Алехина',            color: 'b', cat: 'aggressive' },
        owen:     { name: 'Защита Оуэна',              color: 'b', cat: 'classic' },
        nimzoe4:  { name: 'Защита Нимцовича (1...Nc6)', color: 'b', cat: 'classic' },
        nimzo:    { name: 'Защита Нимцовича',          color: 'b', cat: 'classic' },
        qid:      { name: 'Новоиндийская защита',      color: 'b', cat: 'positional' },
        kid:      { name: 'Староиндийская защита',     color: 'b', cat: 'aggressive' },
        gruenfeld:{ name: 'Защита Грюнфельда',         color: 'b', cat: 'positional' },
        benoni:   { name: 'Защита Бенони',             color: 'b', cat: 'aggressive' },
        slav:     { name: 'Славянская защита',         color: 'b', cat: 'positional' },
        dutch:    { name: 'Голландская защита',        color: 'b', cat: 'aggressive' },
        chigorin: { name: 'Защита Чигорина',           color: 'b', cat: 'classic' },
        tarrasch: { name: 'Защита Тарраша',            color: 'b', cat: 'classic' },
        volga:    { name: 'Волжский гамбит',           color: 'b', cat: 'aggressive' },
        albin:    { name: 'Контргамбит Альбина',       color: 'b', cat: 'trap' },
        from:     { name: 'Гамбит Фрома',              color: 'b', cat: 'trap' },
        blackburne:{ name: 'Гамбит Блэкберна — Шиллинга', color: 'b', cat: 'trap' },
        scotchtrap:{ name: 'Шотландская ловушка',      color: 'b', cat: 'trap' },
        foolsmate:{ name: 'Дурацкий мат',              color: 'b', cat: 'mate' },
        elephant: { name: 'Слоновья ловушка',          color: 'b', cat: 'trap' },
        noah:     { name: 'Ловушка «Ноев ковчег»',     color: 'b', cat: 'trap' },
        frenchtrap:{ name: 'Французская ловушка — мат Nc3#', color: 'w', cat: 'trap' },
        hippo:    { name: 'Гиппопотам (Hippo)',        color: 'b', cat: 'positional' },
        // вторая порция: редкие гамбиты и экзотика
        halloween:  { name: 'Гамбит Хэллоуина',          color: 'w', cat: 'aggressive' },
        morra:      { name: 'Гамбит Смита — Морра',      color: 'w', cat: 'aggressive' },
        cochrane:   { name: 'Гамбит Кохрена',            color: 'w', cat: 'aggressive' },
        retig:      { name: 'Гамбит Рети',               color: 'w', cat: 'positional' },
        belgrade:   { name: 'Белградский гамбит',        color: 'w', cat: 'aggressive' },
        wing:       { name: 'Гамбит «Птичья клетка»',    color: 'w', cat: 'aggressive' },
        nightingale:{ name: 'Гамбит Найтингейла',        color: 'w', cat: 'aggressive' },
        veresov:    { name: 'Атака Вересова',            color: 'w', cat: 'aggressive' },
        stgeorge:   { name: 'Защита Святого Георгия',    color: 'b', cat: 'classic' },
        cozio:      { name: 'Защита Коцио',              color: 'b', cat: 'classic' },
        halosar:    { name: 'Ловушка Галосара',          color: 'w', cat: 'trap' },
        fajarowicz: { name: 'Ловушка Фахаровича',        color: 'b', cat: 'trap' },
        siberian:   { name: 'Сибирская ловушка',         color: 'b', cat: 'trap' },
        fishingpole:{ name: 'Ловушка «Рыболовная удочка»', color: 'b', cat: 'trap' },
        italianmate:{ name: 'Итальянская ловушка — мат Qg5#', color: 'w', cat: 'mate' },
        berlin:   { name: 'Берлинская защита (испанская)', color: 'b', cat: 'classic' },
        // третья порция: классика
        ruy:      { name: 'Испанская партия (Руй Лопес)', color: 'w', cat: 'classic' },
        ruyex:    { name: 'Испанская — разменный вариант', color: 'w', cat: 'classic' },
        italian:  { name: 'Итальянская партия',           color: 'w', cat: 'classic' },
        scotchg2: { name: 'Шотландская партия',           color: 'w', cat: 'classic' },
        vienna:   { name: 'Венская партия',               color: 'w', cat: 'aggressive' },
        kia:      { name: 'Атака королевского индийца',   color: 'w', cat: 'positional' },
        catalan:  { name: 'Каталонское начало',           color: 'w', cat: 'positional' },
        petrov:   { name: 'Русская партия (Петров)',      color: 'b', cat: 'classic' },
        philidor: { name: 'Защита Филидора',              color: 'b', cat: 'classic' },
        modern:   { name: 'Современная защита',           color: 'b', cat: 'aggressive' },
        semislav: { name: 'Полуславянская защита',        color: 'b', cat: 'classic' },
        // четвёртая порция: системы за белых, индийские защиты, ловушки
        colle:     { name: 'Система Колле',               color: 'w', cat: 'positional' },
        trompowsky:{ name: 'Атака Тромповского',          color: 'w', cat: 'aggressive' },
        english:   { name: 'Английское начало',           color: 'w', cat: 'positional' },
        bogo:      { name: 'Бого-индийская защита',       color: 'b', cat: 'classic' },
        retitrap:  { name: 'Ловушка Рети — мат Nd6#',     color: 'w', cat: 'mate' },
        // пятая порция: редкие гамбиты и экзотика
        pyr:       { name: 'Гамбит «Пиреней» (индийская)', color: 'b', cat: 'aggressive' },
        morris:    { name: 'Контргамбит Морриса (против Лондона)', color: 'b', cat: 'aggressive' },
        ware:      { name: 'Защита Уэра (1...a5)',        color: 'b', cat: 'classic' },
        goldsmith: { name: 'Защита Голдсмита (1...g5)',   color: 'b', cat: 'aggressive' },
        barnes:    { name: 'Защита Барнса (1...f6)',      color: 'b', cat: 'classic' },
        mortimer:  { name: 'Ловушка Мортимера — мат Nd5#', color: 'w', cat: 'mate' },
        // шестая порция: надёжные и нишевые дебюты
        ponziani:  { name: 'Понциани — ловушки',          color: 'w', cat: 'trap' },
        marshall:  { name: 'Атака Маршалла (за чёрных)',  color: 'b', cat: 'aggressive' },
        rousseau:  { name: 'Гамбит Руссо (против итальянской)', color: 'b', cat: 'aggressive' },
        kamsky:    { name: 'Славянская — вариант Камского', color: 'b', cat: 'classic' },
        italianng4:{ name: 'Итальянская — мат Ng4# (19 ходов)', color: 'w', cat: 'mate' },
        // седьмая порция: редкие гамбиты Бёрда/слона/Алехина и экзотика
        tracy:     { name: 'Гамбит Джона Трейси',         color: 'w', cat: 'aggressive' },
        buntin:    { name: 'Гамбит Бунтина',              color: 'w', cat: 'aggressive' },
        osullivan: { name: 'Гамбит О’Салливана',          color: 'b', cat: 'aggressive' },
        hobbs:     { name: 'Гамбит Хоббса',               color: 'b', cat: 'aggressive' },
        sturm:     { name: 'Гамбит Штюрма',               color: 'w', cat: 'positional' },
        wagner:    { name: 'Гамбит Вагнера — Цвитерша (швейцарский)', color: 'w', cat: 'aggressive' },
        prokofiev: { name: 'Гамбит Прокофьева',           color: 'w', cat: 'aggressive' },
        grecog:    { name: 'Гамбит Греко (дебют слона)',  color: 'w', cat: 'aggressive' },
        urusov:    { name: 'Гамбит Урусова',              color: 'w', cat: 'aggressive' },
        anderssen: { name: 'Гамбит Андерсена',            color: 'b', cat: 'aggressive' },
        bogodutch: { name: 'Бого-голландская защита',     color: 'b', cat: 'positional' },
        ragozin:   { name: 'Защита Рагозина',             color: 'b', cat: 'classic' },
        carotrap:  { name: 'Каро-Канн — ловушка с Nf3',   color: 'w', cat: 'trap' },
        // восьмая порция
        sokolsky:  { name: 'Дебют Сокольского (1.b4, «Орангутанг»)', color: 'w', cat: 'positional' },
        schara:    { name: 'Гамбит Шара — Хеннига (Тарраш)', color: 'b', cat: 'aggressive' },
        romanishin:{ name: 'Понциани — вариант Романишина (3...Be7)', color: 'b', cat: 'classic' },
        // девятая порция
        dragon:    { name: 'Сицилианская — дракон', color: 'b', cat: 'aggressive' },
        najdorf:   { name: 'Сицилианская — Найдорф', color: 'b', cat: 'aggressive' },
        engrev:    { name: 'Гамбит Энглунда отклонён — обратный французский (1.d4 e5 2.e3)', color: 'w', cat: 'positional' },
        // десятая порция
        qga:       { name: 'Ферзевый гамбит принят (QGA)', color: 'w', cat: 'classic' },
        wayward:   { name: 'Атака Уэйуорд (1.e4 e5 2.Qh5)', color: 'w', cat: 'trap' },
        scotch:    { name: 'Шотландская партия', color: 'w', cat: 'classic' },
        // одиннадцатая порция
        torre:     { name: 'Атака Торре', color: 'w', cat: 'positional' },
        bird:      { name: 'Дебют Бёрда (1.f4)', color: 'w', cat: 'positional' },
        larsen:    { name: 'Атака Ларсена (1.b3)', color: 'w', cat: 'aggressive' },
        bishops:   { name: 'Дебют слона (2.Bc4)', color: 'w', cat: 'classic' },
        fourk:     { name: 'Дебют четырёх коней', color: 'w', cat: 'classic' },
        alapin:    { name: 'Сицилианская — вариант Алапина (2.c3)', color: 'w', cat: 'classic' },
        benko:     { name: 'Гамбит Бенко', color: 'b', cat: 'aggressive' },
        twok:      { name: 'Защита двух коней', color: 'b', cat: 'aggressive' },
        // двенадцатая порция: гамбиты, контргамбиты, защиты
        bishg:      { name: 'Слоновий гамбит (Королевский)', color: 'w', cat: 'aggressive' },
        muzio:      { name: 'Гамбит Музио', color: 'w', cat: 'aggressive' },
        goring:     { name: 'Гамбит Гёринга', color: 'w', cat: 'aggressive' },
        sicwing:    { name: 'Сицилианский крылатый гамбит', color: 'w', cat: 'aggressive' },
        jerome:     { name: 'Гамбит Джерома', color: 'w', cat: 'trap' },
        nakhmanson: { name: 'Гамбит Накимсона', color: 'w', cat: 'aggressive' },
        rossolimo:  { name: 'Сицилианская — Россолимо', color: 'w', cat: 'classic' },
        vienng:     { name: 'Венский гамбит', color: 'w', cat: 'aggressive' },
        latvian:    { name: 'Латышский гамбит', color: 'b', cat: 'aggressive' },
        elephantg:  { name: 'Слоновий гамбит (чёрные)', color: 'b', cat: 'aggressive' },
        falkbeer:   { name: 'Контргамбит Фалькбеера', color: 'b', cat: 'aggressive' },
        traxler:    { name: 'Контратака Тракслера', color: 'b', cat: 'trap' },
        blumenfeld: { name: 'Гамбит Блюменфельда', color: 'b', cat: 'aggressive' },
        portuguese: { name: 'Португальский гамбит', color: 'b', cat: 'aggressive' },
        // тринадцатая порция: важные системы и вариации
        reti:       { name: 'Дебют Рети (1.Nf3)', color: 'w', cat: 'positional' },
        grob:       { name: 'Атака Гроба (1.g4)', color: 'w', cat: 'aggressive' },
        closedsic:  { name: 'Закрытая сицилианская', color: 'w', cat: 'positional' },
        sveshnikov: { name: 'Сицилианская — Свешников', color: 'b', cat: 'aggressive' },
        grandprix:  { name: 'Атака Гран-при', color: 'w', cat: 'aggressive' },
        winawer:    { name: 'Французская — Винавер', color: 'b', cat: 'aggressive' },
        panov:      { name: 'Каро-Канн — атака Панова', color: 'w', cat: 'aggressive' },
        kfian:      { name: 'Королевское фианкетто', color: 'w', cat: 'positional' },
        austrian:   { name: 'Пирц — австрийская атака', color: 'w', cat: 'aggressive' },
        // четырнадцатая порция: важные системы и вариации
        kan:          { name: 'Сицилианская — Кан', color: 'b', cat: 'positional' },
        taimanov:     { name: 'Сицилианская — Тайманов', color: 'b', cat: 'positional' },
        accel:        { name: 'Сицилианская — ускоренный дракон', color: 'b', cat: 'aggressive' },
        rauzer:       { name: 'Сицилианская — Ройцен', color: 'w', cat: 'aggressive' },
        frenchadv:    { name: 'Французская — атака Адванс', color: 'w', cat: 'aggressive' },
        caroex:       { name: 'Каро-Канн — разменный вариант', color: 'w', cat: 'positional' },
        samisch:      { name: 'Староиндийская — Земиш', color: 'w', cat: 'aggressive' },
        rubinstein:   { name: 'Новоиндийская — Рубинштейн', color: 'b', cat: 'positional' },
        englishsym:   { name: 'Английский старт — симметричный', color: 'w', cat: 'positional' },
        pterod:       { name: 'Современная — птеродактиль', color: 'b', cat: 'aggressive' },
        alekfour:     { name: 'Алехин — четыре пешки', color: 'w', cat: 'aggressive' },
        scandiice:    { name: 'Скандинавская — исландская', color: 'b', cat: 'positional' },
        stonewall:    { name: 'Голландская — каменная стена', color: 'b', cat: 'aggressive' },
        czechbenoni:  { name: 'Чешский Бенони', color: 'b', cat: 'positional' },
        centergame:   { name: 'Центральный гамбит', color: 'w', cat: 'classic' },
        // пятнадцатая порция
        hungarian:      { name: 'Венгерская защита', color: 'b', cat: 'classic' },
        steinitz:       { name: 'Испанская — защита Штейница', color: 'b', cat: 'positional' },
        ruyexchange:    { name: 'Испанская — размен', color: 'w', cat: 'positional' },
        breyer:         { name: 'Испанская — защита Брейера', color: 'b', cat: 'positional' },
        lowenthal:      { name: 'Сицилианская — Лёвенталь', color: 'b', cat: 'aggressive' },
        frenchexchange: { name: 'Французская — размен', color: 'w', cat: 'positional' },
        frenchtarrasch: { name: 'Французская — Тарраш', color: 'w', cat: 'positional' },
        frenchmac:      { name: 'Французская — МакКэтчон', color: 'b', cat: 'aggressive' },
        caroclassic:    { name: 'Каро-Канн — классика', color: 'b', cat: 'classic' },
        pircclassic:    { name: 'Пирц — классическая система', color: 'w', cat: 'positional' },
        modernclassic:  { name: 'Современная — классика', color: 'b', cat: 'aggressive' },
        kidclassic:     { name: 'Староиндийская — классика', color: 'w', cat: 'classic' },
        grunfeldclassic:{ name: 'Грюнфельд — классика', color: 'b', cat: 'classic' },
        dutchclassic:   { name: 'Голландская — классика', color: 'b', cat: 'classic' },
        englishrev:     { name: 'Английский старт — реверс сицилианской', color: 'w', cat: 'classic' },
        catalanopen:    { name: 'Каталон — открытый', color: 'w', cat: 'positional' },
        jobava:         { name: 'Лондон — система Джобава', color: 'w', cat: 'aggressive' },
        moscow:         { name: 'Сицилианская — московский вариант', color: 'w', cat: 'positional' },
        qgdexchange:    { name: 'Ферзевый гамбит — размен', color: 'w', cat: 'positional' },
        allgaier:      { name: 'Гамбит Альгайера', color: 'w', cat: 'aggressive' },
        engdef:        { name: 'Английская защита (1.d4 e6 2.c4 b6)', color: 'b', cat: 'positional' },
        damiano:       { name: 'Защита Дамиано — ловушка', color: 'w', cat: 'trap' }
    };

    const CAT_NAMES = { all: 'Все', aggressive: 'Агрессивный', trap: 'Ловушка', mate: 'Мат', classic: 'Классика', positional: 'Позиция' };

    if (openingChoice !== 'auto' && openingChoice !== 'none' && !OPENING_META[openingChoice]) openingChoice = 'none';

    const OPENING_LINES = {
        // ── ЛОНДОНСКАЯ СИСТЕМА (белые): сетка вариантов ──
        london: [
            // классика против ...Nf6/e6
            ['d4','d5','Bf4','Nf6','e3','e6','Bd3','Bd6','Nf3','O-O','O-O','Nbd7','Nbd2','c5','c3','b6','Qe2','Bb7','Rfe1','Rc8'],
            ['d4','d5','Bf4','Nf6','e3','e6','Bd3','c5','Nf3','Nc6','c3','Bd6','Nbd2','O-O','O-O','b6','Qe2','Bb7','Rfe1','Ne4'],
            ['d4','d5','Bf4','Nf6','e3','e6','Nf3','Bd6','Bd3','O-O','Nbd2','Nbd7','O-O','c5','c3','b6','Qe2','Bb7','Rfe1','Rc8'],
            // раннее ...c5
            ['d4','d5','Bf4','c5','e3','Nc6','c3','Nf6','Nf3','Bg4','Bd3','e6','Nbd2','Bd6','O-O','O-O','h3','Bxf3','Qxf3','Qb6'],
            ['d4','d5','Bf4','c5','e3','Nc6','c3','e6','Nf3','Nf6','Nbd2','Bd6','Bd3','O-O','O-O','b6','Qe2','Bb7','Rfe1','Rc8'],
            // зеркальный слон ...Bf5
            ['d4','d5','Bf4','Bf5','Nf3','e6','e3','Nf6','Bd3','Bxd3','cxd3','Bd6','Nbd2','O-O','O-O','Nbd7','Qe2','c5','dxc5','Bxc5','Rab1','Qc7'],
            ['d4','d5','Bf4','Bf5','e3','Nf6','Nf3','e6','Bd3','Bxd3','cxd3','c5','Nbd2','Nc6','dxc5','Qb6','b3','Bd6'],
            // против KID-расстановки (Nf6 g6)
            ['d4','Nf6','Bf4','g6','Nc3','d5','e3','Bg7','Nf3','O-O','Bd3','Nbd7','O-O','c5','Qe2','b6','dxc5','Nxc5','Rfd1','Bb7'],
            ['d4','Nf6','Bf4','g6','Nc3','Bg7','e3','O-O','Nf3','d6','Bd3','Nbd7','O-O','e5','dxe5','dxe5','Bg5','h6','Bxf6','Nxf6','Nd5','Re8'],
            ['d4','Nf6','Bf4','g6','e3','Bg7','Nf3','O-O','Bd3','d6','O-O','Nbd7','Nbd2','e5','c3','c6','Qe2','b6','Rfe1','Bb7','Rac1','Qc7'],
            // против ...e6 (французская связка)
            ['d4','Nf6','Bf4','e6','e3','b6','Nf3','Bb7','Bd3','Bd6','Nbd2','O-O','O-O','c5','c3','Nc6','Qe2','Qc7','Rfe1','Rac8'],
            ['d4','Nf6','Bf4','e6','e3','d5','Nf3','Bd6','Bd3','O-O','Nbd2','Nbd7','c3','c5','O-O','b6','Qe2','Bb7','Rfe1','Rc8','Rac1','Re8'],
            // против ...c5 (бенони-стиль)
            ['d4','Nf6','Bf4','c5','e3','Nc6','Nf3','e6','Bd3','d5','O-O','Bd6','c3','O-O','Nbd2','b6','Qe2','Bb7','Rfe1','Rc8'],
            ['d4','Nf6','Bf4','c5','e3','g6','Nf3','Bg7','Bd3','O-O','O-O','Nc6','Nbd2','d6','c3','e5','dxe5','Nxe5','Nxe5','dxe5']
        ],
        // ── ЗАЩИТА КАРО-КАНН (чёрные): главные варианты ──
        caro: [
            // классика: 3.Nc3 dxe4 4.Nxe4 Bf5
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Bf5','Ng3','Bg6','h4','h6','Nf3','Nd7','h5','Bh7','Bd3','Bxd3','Qxd3','e6','O-O','Ngf6','Re1','Bd6','c4','c5'],
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Bf5','Ng3','Bg6','Bd3','Bxd3','Qxd3','e6','Nf3','Nf6','O-O','Bd6','Re1','O-O','c4','c5','dxc5','Bxc5'],
            // улучшенный вариант (advance): 3.e5 Bf5
            ['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','c5','c3','Nc6','O-O','cxd4','cxd4','Nge7','Nbd2','Qb6','Nb3'],
            ['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','Nd7','O-O','c5','c3','Ngf6','Nbd2','Qb6','Nb3'],
            ['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','Ne7','O-O','c5','c3','Nbc6','Nbd2','Qb6'],
            // размен: 3.exd5
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nc6','Nc3','Nf6','Nf3','Bg4','Qb3','Na5','Qa4+','Bd7'],
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nf6','Nc3','e6','Nf3','Be7','cxd5','Nxd5','Bd3','Nxc3','bxc3','O-O','O-O','Nc6','Bb2','Bf6','c4','Qc7','Qe2','Rd8'],
            ['e4','c6','d4','d5','exd5','cxd5','Bd3','Nc6','c3','Nf6','Bf4','Bg4','Qb3','Na5','Qa4+','Bd7','Qc2','b5','Nf3','e6','Nbd2','Bd6'],
            // 3.Nf3 Bg4
            ['e4','c6','d4','d5','Nf3','Bg4','c4','Nf6','cxd5','Nxd5','Bd3','e6','Qb3','Bxf3','gxf3','Nb6'],
            // фантазийный вариант: 3.f3
            ['e4','c6','d4','d5','f3','e5','dxe5','d4','Ne2','Nf6','Ng3','Bd6','Bd3','O-O','O-O'],
            // запасные против 2.Nf3
            ['e4','c6','Nf3','d5','exd5','cxd5','d4','Nc6','c4','Nf6','Nc3','e6','cxd5','Nxd5','Bd3','Bb4','O-O','O-O','a3','Bxc3','bxc3','Nxc3','Bb2','Re8','Re1','Ne7'],
            ['e4','c6','Nf3','d5','exd5','cxd5','d4','Nc6','c4','Nf6','Nc3','e6','cxd5','Nxd5','Bd3','Be7','O-O','O-O','Re1','b6','Qe2','Bb7']
        ],
        // ── ГАМБИТ ПРИШЕЛЬЦЕВ (белые): e4 c5 Nf3 d6 d4 cxd4 c4 ──
        alien: [
            // главная: 4...Nf6 5.Nc3 и 6.c5! dxc5 7.e5
            ['e4','c5','Nf3','d6','d4','cxd4','c4','Nf6','Nc3','Nc6','c5','dxc5','e5','Nd5','Qxd4'],
            ['e4','c5','Nf3','d6','d4','cxd4','c4','Nf6','Nc3','g6','c5','dxc5','e5','Ng4','Qxd4'],
            // 4...Nc6 5.c5! dxc5 6.e5
            ['e4','c5','Nf3','d6','d4','cxd4','c4','Nc6','c5','dxc5','e5','e6','Nc3','Be7'],
            // 4...e5?! 5.Nxe5!
            ['e4','c5','Nf3','d6','d4','cxd4','c4','e5','Nxe5','dxe5'],
            // 3...Nf6 без взятия на d4: 4.dxc5 dxc5
            ['e4','c5','Nf3','d6','d4','Nf6','dxc5','dxc5','Nc3','e5','Nxe5','Nc6','Bb5']
        ],
        // ── ГАМБИТ ЭВАНСА (белые, агрессивный) ──
        evans: [
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','b4','Bxb4','c3','Ba5','d4','exd4','O-O','d3','Qb3','Qf6','e5','Qg6','Nbd2','Nge7','Ba3'],
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','b4','Bxb4','c3','Bc5','d4','exd4','cxd4','Bb6','d5','Ne5','Qe2'],
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','b4','Bxb4','c3','Be7','d4','Na5','Bd3','exd4','cxd4','d5']
        ],
        // ── ДАТСКИЙ ГАМБИТ (белые, агрессивный) ──
        danish: [
            ['e4','e5','d4','exd4','c3','dxc3','Bc4','cxb2','Bxb2','d5','Bxd5','Nf6','Bxf7+','Kxf7','Qxd8','Bb4+','Qd2','Bxd2+','Nxd2','Re8'],
            ['e4','e5','d4','exd4','c3','dxc3','Bc4','cxb2','Bxb2','d6','Qb3','Qe7','Nc3'],
            ['e4','e5','d4','exd4','c3','d3','Bxd3','d6','Nf3','Nf6','Qb3','Qe7']
        ],
        // ── УЧЕБНЫЙ МАТ (белые, мат) ──
        scholar: [
            ['e4','e5','Bc4','Nc6','Qh5','Nf6','Qxf7#'],
            ['e4','e5','Bc4','Bc5','Qh5','Nf6','Qxf7#'],
            ['e4','e5','Bc4','Nf6','Qh5','Nc6','Qxf7#'],
            ['e4','e5','Bc4','d6','Qh5','g6','Qf3','Nf6']
        ],
        // ── ЛОВУШКА ЛЕГАЛЯ (белые, ловушка-мат) ──
        legal: [
            ['e4','e5','Nf3','d6','Bc4','Bg4','Nc3','g6','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#'],
            ['e4','e5','Nf3','d6','Bc4','h6','Nc3','Bg4','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#'],
            ['e4','e5','Nf3','d6','Bc4','Bg4','h3','Bh5','Nc3','Nf6','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#']
        ],
        // ── ГАМБИТ ЭНГЛУНДА (чёрные, ловушка) ──
        englund: [
            ['d4','e5','dxe5','Nc6','Nf3','Qe7','Bf4','Qb4+','Bd2','Qxb2','Bc3','Bb4'],
            ['d4','e5','dxe5','Nc6','Nf3','Qe7','Nc3','Qxe5','e3','Nf6','Be2'],
            ['d4','e5','dxe5','Nc6','Nf3','Qe7','e4','Qxe5','Be2','Nf6']
        ],
        // ── ГАМБИТ СТАФФОРДА (чёрные, ловушка) ──
        stafford: [
            ['e4','e5','Nf3','Nf6','Nxe5','Nc6','Nxc6','dxc6','d3','Bc5','Be2','h5','O-O','h4'],
            ['e4','e5','Nf3','Nf6','Nxe5','Nc6','Nxc6','dxc6','Bc4','Bc5','d3','h5'],
            ['e4','e5','Nf3','Nf6','Nxe5','Nc6','Nc3','Nxe5','d4','Bb4']
        ],
        // ── БУДАПЕШТСКИЙ ГАМБИТ (чёрные, агрессивный) ──
        budapest: [
            ['d4','Nf6','c4','e5','dxe5','Ng4','Bf4','Nc6','Nf3','Bb4+','Nbd2','Qe7','e3','Ngxe5','Be2','d6'],
            ['d4','Nf6','c4','e5','dxe5','Ng4','Nf3','Nc6','Bf4','Bb4+','Nbd2','Qe7'],
            ['d4','Nf6','c4','e5','dxe5','Ng4','e4','Nxe5','Nc3','Bb4']
        ],
        // ── «ГАМБИТ КРУТОЙ ОЧЕНЬ ОЙ ЛОВУШКА ШАХ МАТ И ТД» (белые, мат в 4) ──
        // 1.d4 f5 2.Bh6! gxh6 3.e4! fxe4 4.Qh5# — f7 пустая (пешка ушла на f5),
        // e7/d7 заняты своими пешками, блокировать f7 нечем
        cooltrap: [
            ['d4','f5','Bh6','gxh6','e4','fxe4','Qh5#'],
            // чёрные не берут слона — просто забираем g7 и пешку
            ['d4','f5','Bh6','Nf6','Bxg7','Rg8','Bxf8','Rxf8','e4','e6','Nf3'],
            ['d4','f5','Bh6','d5','Bxg7','Kf7','Bxh8','Nc6','e4','fxe4','Nf3'],
            // взяли, но не тем пешком — забираем f5 и давим
            ['d4','f5','Bh6','gxh6','e4','e6','exf5','exf5','Qh5+','Ke7']
        ],
        // ── БЕЛЫЕ: полный набор из списка ──
        kings: [
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ne5','Nf6','d4','d6','Nd3','Nxe4'],
            ['e4','e5','f4','exf4','Nf3','d5','exd5','Nf6','Bc4','Nxd5','O-O','Be7','d4','O-O'],
            ['e4','e5','f4','exf4','Bc4','Qh4+','Kf1','d6','Nf3','Qh5','d4','g5']
        ],
        hamppe: [
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','h4','g4','Ng5','h6','Nxf7','Kxf7','d4','d5','Bxf4'],
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','Bc4','g4','O-O','gxf3','Qxf3','Qf6','d4'],
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','d4','g4','Ne5','Nxe5','dxe5'],
            ['e4','e5','Nc3','Nc6','f4','exf4','d4','Qh4+','Ke2','b6','Nf3','Bb7']
        ],
        scotchg: [
            ['e4','e5','Nf3','Nc6','d4','exd4','Bc4','Nf6','e5','d5','Bb5','Ne4','Nxd4','Bd7','Bxc6','bxc6','O-O'],
            ['e4','e5','Nf3','Nc6','d4','exd4','Bc4','Bc5','c3','Nf6','cxd4','Bb4+','Nc3','Nxe4','O-O']
        ],
        bdg: [
            ['d4','d5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','e6','Bd3','Be7','O-O','O-O','Qe2'],
            ['d4','d5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','g6','Bc4','Bg7','O-O','O-O','Qe2']
        ],
        staunton: [
            ['d4','f5','e4','fxe4','Nc3','Nf6','Bg5','e6','f3','exf3','Nxf3','Be7','Bd3','O-O'],
            ['d4','f5','e4','fxe4','Nc3','Nf6','Bg5','c6','f3','exf3','Nxf3','d5','Bd3']
        ],
        krejcik: [
            ['d4','f5','g4','fxg4','h3','g3','Nf3','gxf2+','Kxf2','d5','e4'],
            ['d4','f5','g4','fxg4','h3','Nf6','hxg4','Nxg4','e4','d6','Be2']
        ],
        fried: [
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','d5','exd5','Nxd5','Nxf7','Kxf7','Qf3+','Ke6','Nc3','Nce7','d4','c6']
        ],
        russian: [
            ['e4','e5','Nf3','Nf6','Nxe5','Nxe4','Qe2','Qe7','Qxe4','d6','d4','Nc6']
        ],
        greco: [
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','c3','Nf6','d4','exd4','cxd4','Bb4+','Nc3','Nxe4','O-O','Bxc3','d5','Bf6','Re1']
        ],
        qg: [
            ['d4','d5','c4','e6','Nc3','Nf6','Bg5','Be7','e3','O-O','Nf3','h6','Bh4','b6','cxd5','exd5','Bd3','Bb7'],
            ['d4','d5','c4','dxc4','Nf3','Nf6','e3','e6','Bxc4','c5','O-O','a6','Qe2','b5','dxc5','Bxc5'],
            // ОФГ: 4.Bg5 Be7 5.e3 O-O 6.Nf3 h6 7.Bh4 b6 8.cxd5 Nxd5
            ['d4','d5','c4','e6','Nc3','Nf6','Bg5','Be7','e3','O-O','Nf3','h6','Bh4','b6','cxd5','Nxd5'],
            // ОФГ: 4.Nf3 Be7 5.Bf4 O-O 6.e3 c5 7.dxc5 Bxc5
            ['d4','d5','c4','e6','Nf3','Nf6','Bf4','Be7','e3','O-O','Bd3','c5','dxc5','Bxc5']
        ],
        // ── ЧЁРНЫЕ: защиты и ловушки ──
        sicilian: [
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Be3','e5','Nb3','Be6','f3','Be7'],
            ['e4','c5','Nf3','e6','d4','cxd4','Nxd4','Nc6','Nc3','Qc7','Be2','Nf6','O-O','a6','Be3','Bb4'],
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','g6','c4','Bg7','Be3','Nf6','Nc3','d6','Be2','O-O'],
            // Найдорф: 6.Bg5 e6 7.f4 Be7 8.Qf3 Qc7 9.O-O-O Nbd7
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Bg5','e6','f4','Be7','Qf3','Qc7','O-O-O','Nbd7'],
            // Дракон, югославская атака: 8.Qd2 Nc6 9.Bc4 Bd7 10.O-O-O
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','g6','Be3','Bg7','f3','O-O','Qd2','Nc6','Bc4','Bd7','O-O-O','Rc8'],
            // Свешников: 5.Nc3 e5 6.Ndb5 d6 7.Bg5 a6 8.Na3 b5 9.Bxf6 gxf6 10.Nd5 f5
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','e5','Ndb5','d6','Bg5','a6','Na3','b5','Bxf6','gxf6','Nd5','f5'],
            // опоченский вариант Найдорфа: 6.Be2 e5 7.Nb3 Be7 8.O-O O-O 9.Be3 Be6
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Be2','e5','Nb3','Be7','O-O','O-O','Be3','Be6'],
            // классика Раузера: 6.Bg5 e6 7.Qd2 a6 8.O-O-O Bd7
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','d6','Bg5','e6','Qd2','a6','O-O-O','Bd7']
        ],
        french: [
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','Qc7','Qg3','O-O'],
            ['e4','e6','d4','d5','Nc3','Nf6','e5','Nfd7','f4','c5','Nf3','Nc6','Be3','Qb6','Na4','Qa5+'],
            // разменный вариант: 3.exd5 exd5
            ['e4','e6','d4','d5','exd5','exd5','Nf3','Nf6','Bd3','Bd6','O-O','O-O','Bg5','Bg4'],
            ['e4','e6','d4','d5','exd5','exd5','c4','Nf6','Nc3','Be7','Nf3','O-O','Bd3','dxc4','Bxc4','Nc6'],
            // вариант коня: 2.Nf3 Nf6 3.Nc3
            ['e4','e6','d4','d5','Nf3','Nf6','Nc3','Nc6','e5','Ne4','Bd3','Nxc3','bxc3','Na5'],
            // вариант виноградаря (Winawer) вторая линия
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','O-O','Bd3','Nbc6'],
            // вариант Тарраша
            ['e4','e6','d4','d5','Nd2','c5','exd5','Qxd5','Ngf3','cxd4','Bc4','Qd6','O-O','Nf6'],
            // вариант продвижения (Advance)
            ['e4','e6','d4','d5','e5','c5','c3','Nc6','Nf3','Qb6','Bd3','cxd4','cxd4','Bd7'],
            // вариант Рубинштейна
            ['e4','e6','d4','d5','Nc3','dxe4','Nxe4','Nd7','Nf3','Ngf6','Nxf6+','Nxf6','Bd3','c5'],
            // Тарраш: 3.Nd2 c5 4.exd5 exd5 5.Ngf3 Nc6 6.Bb5 Bd6
            ['e4','e6','d4','d5','Nd2','c5','exd5','exd5','Ngf3','Nc6','Bb5','Bd6','dxc5','Bxc5','O-O','Ne7'],
            // Винавер: 4.e5 c5 5.a3 Bxc3+ 6.bxc3 Ne7 7.Qg4 Qc7 8.Qxg7 Rg8 9.Qxh7 cxd4
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','Qc7','Qxg7','Rg8','Qxh7','cxd4']
        ],
        pirc: [
            ['e4','d6','d4','Nf6','Nc3','g6','Nf3','Bg7','Be2','O-O','O-O','Bg4','Be3','Nc6','Qd2','e5'],
            ['e4','d6','d4','Nf6','Nc3','g6','f4','Bg7','Nf3','O-O','Bd3','Na6','O-O','c5']
        ],
        scandi: [
            ['e4','d5','exd5','Qxd5','Nc3','Qa5','d4','Nf6','Nf3','c6','Bc4','Bf5','Bd2','e6','Qe2','Bb4'],
            ['e4','d5','exd5','Qxd5','Nc3','Qd6','d4','Nf6','Nf3','a6','g3','b5','Bg2','Bb7'],
            // 3...Qa5: классика со слоном на f5
            ['e4','d5','exd5','Qxd5','Nc3','Qa5','d4','Nf6','Nf3','c6','Bc4','Bf5','Bd2','e6','Qe2','Bb4'],
            // современный вариант 2...Nf6 с ...Bg4
            ['e4','d5','exd5','Nf6','d4','Nxd5','Nf3','Bg4','Be2','e6','O-O','Be7','c4','Nb6','Nc3','O-O']
        ],
        alekhine: [
            ['e4','Nf6','e5','Nd5','d4','d6','Nf3','dxe5','Nxe5','c6','Be2','Nd7','O-O','Nxe5','dxe5','Qc7'],
            ['e4','Nf6','e5','Nd5','c4','Nb6','d4','d6','exd6','cxd6','Nc3','g6','Be3','Bg7'],
            // атака четырёх пешек
            ['e4','Nf6','e5','Nd5','d4','d6','c4','Nb6','f4','dxe5','fxe5','Nc6','Be3','Bf5','Nc3','e6'],
            // современная система
            ['e4','Nf6','e5','Nd5','d4','d6','Nf3','g6','Bc4','Nb6','Bb3','Bg7','Qe2','Nc6','O-O','O-O'],
            // разменный вариант
            ['e4','Nf6','e5','Nd5','d4','d6','exd6','cxd6','Nf3','g6','Be2','Bg7','O-O','O-O','Re1','Nc6'],
            // 5.Nxe5 c6 6.Nc3 Nd7 с разменом
            ['e4','Nf6','e5','Nd5','d4','d6','Nf3','dxe5','Nxe5','c6','Nc3','Nd7','Nxd7','Bxd7','Be2','e6'],
            // два пешечных центра: 4.c4 Nb6 5.f4
            ['e4','Nf6','e5','Nd5','c4','Nb6','Nc3','d6','f4','dxe5','fxe5','Nc6','Nf3','e6']
        ],
        owen: [
            ['e4','b6','d4','Bb7','Bd3','e6','Nf3','c5','c3','Nf6','Qe2','Be7','O-O','O-O'],
            ['e4','b6','Nf3','Bb7','Bd3','e6','O-O','d6','c4','Nd7','Nc3','g6']
        ],
        nimzoe4: [
            ['e4','Nc6','d4','d5','Nc3','dxe4','d5','Nb8','f3','exf3','Nxf3','Nf6','Bd3','g6'],
            ['e4','Nc6','d4','e5','dxe5','Nxe5','Nf3','Nxf3+','Qxf3','d6','Be2','Nf6']
        ],
        nimzo: [
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','O-O','Bd3','d5','Nf3','c5','O-O','Nc6'],
            ['d4','Nf6','c4','e6','Nc3','Bb4','Qc2','O-O','a3','Bxc3+','Qxc3','b6','Bg5','Bb7'],
            // Рубинштейн: 4.e3 O-O 5.Bd3 d5 6.Nf3 c5 7.O-O Nc6 8.a3 Bxc3 9.bxc3
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','O-O','Bd3','d5','Nf3','c5','O-O','Nc6','a3','Bxc3','bxc3'],
            // 4.Nf3 b6 5.Bg5 Bb7 6.e3 h6 7.Bh4 g5
            ['d4','Nf6','c4','e6','Nc3','Bb4','Nf3','b6','Bg5','Bb7','e3','h6','Bh4','g5','Bg3','Ne4'],
            // 4.g3 O-O 5.Bg2 d5 6.Nf3 c5
            ['d4','Nf6','c4','e6','Nc3','Bb4','g3','O-O','Bg2','d5','Nf3','c5','O-O','Nc6','dxc5','Bxc5']
        ],
        qid: [
            ['d4','Nf6','c4','e6','Nf3','b6','g3','Bb7','Bg2','Be7','O-O','O-O','Nc3','Ne4','Qc2','Nxc3'],
            ['d4','Nf6','c4','e6','Nf3','b6','g3','Ba6','b3','Bb4+','Bd2','Be7','Bg2','c6','O-O','d5']
        ],
        kid: [
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6','d5','Ne7'],
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6','Be3','Ng4'],
            // классика Мар-дель-Плата: 8.d5 Ne7 9.Ne1 Nd7 10.f3 f5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6','d5','Ne7','Ne1','Nd7','f3','f5'],
            // Земиш: 5.f3 O-O 6.Be3 c5 7.dxc5 dxc5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f3','O-O','Be3','c5','dxc5','dxc5','Qxd8','Rxd8','Bxc5','Nc6'],
            // атака четырёх пешек: 5.f4 O-O 6.Nf3 c5 7.dxc5 Qa5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f4','O-O','Nf3','c5','dxc5','Qa5','Bd3','Qxc5','Qe2','Nc6'],
            // система Авербаха: 5.Be2 O-O 6.Bg5 c5 7.d5 h6
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Be2','O-O','Bg5','c5','d5','h6','Bf4','e6']
        ],
        gruenfeld: [
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nxc3','bxc3','Bg7','Nf3','c5','Rb1','O-O','Be2','cxd4','cxd4','Qa5+'],
            ['d4','Nf6','c4','g6','Nc3','d5','Nf3','Bg7','Qb3','dxc4','Qxc4','O-O','e4','Na6'],
            // русская система: 5.Qb3 dxc4 6.Qxc4 O-O 7.e4 Na6 8.Be2 c5 9.d5
            ['d4','Nf6','c4','g6','Nc3','d5','Nf3','Bg7','Qb3','dxc4','Qxc4','O-O','e4','Na6','Be2','c5','d5','e6','O-O','exd5'],
            // классический размен с 4.cxd5 и 7.Bc4
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nxc3','bxc3','Bg7','Bc4','c5','Ne2','Nc6','Be3','O-O','O-O','Bg4'],
            // 4.Bg5 Ne4
            ['d4','Nf6','c4','g6','Nc3','d5','Bg5','Ne4','Bh4','Nxc3','bxc3','dxc4','e4','Bg7','Bxc4','c5','Ne2','Nc6']
        ],
        benoni: [
            ['d4','Nf6','c4','c5','d5','e6','Nc3','exd5','cxd5','d6','e4','g6','Nf3','Bg7','Be2','O-O'],
            ['d4','Nf6','c4','c5','d5','e6','Nc3','exd5','cxd5','d6','Nf3','g6','e4','Bg7','Be2','O-O']
        ],
        slav: [
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','dxc4','a4','Bf5','e3','e6','Bxc4','Bb4','O-O','Nbd7'],
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','Bg5','h6','Bh4','dxc4','e4','g5','Bg3','b5'],
            // меранский вариант: 6.Bd3 dxc4 7.Bxc4 b5 8.Bd3 Bb7
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','e3','Nbd7','Bd3','dxc4','Bxc4','b5','Bd3','Bb7'],
            // главная линия с ...dxc4 и ...Bf5, короткая рокировка чёрных
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','dxc4','a4','Bf5','e3','e6','Bxc4','Bb4','O-O','O-O']
        ],
        dutch: [
            ['d4','f5','g3','Nf6','Bg2','e6','Nf3','Be7','O-O','O-O','c4','d6','Nc3','Qe8','Re1','Qh5'],
            ['d4','f5','g3','Nf6','Bg2','g6','Nf3','Bg7','O-O','O-O','c4','d6','Nc3','Nc6']
        ],
        chigorin: [
            ['d4','d5','c4','Nc6','Nf3','Bg4','cxd5','Bxf3','gxf3','Qxd5','e3','e5','Nc3','Bb4','Bd2','Bxc3'],
            ['d4','d5','c4','Nc6','Nf3','e6','Nc3','Nf6','Bg5','Be7','e3','O-O','Rc1','h6','Bh4','b6']
        ],
        tarrasch: [
            ['d4','d5','c4','e6','Nc3','c5','cxd5','exd5','Nf3','Nc6','g3','Nf6','Bg2','Be7','O-O','O-O'],
            ['d4','d5','c4','e6','Nc3','c5','cxd5','exd5','dxc5','d4','Na4','b5','cxb6','axb6','b3','Bb7']
        ],
        volga: [
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','bxa6','Bxa6','Nc3','d6','e4','Bxf1','Kxf1','g6'],
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','e3','axb5','Bxb5','Qa5+','Nc3','Bb7']
        ],
        albin: [
            ['d4','d5','c4','e5','dxe5','d4','Nf3','Nc6','a3','Be6','Nbd2','Qd7','b4','O-O-O'],
            ['d4','d5','c4','e5','dxe5','d4','e3','Bb4+','Bd2','dxe3','Bxb4','exf2+','Ke2','fxg1=N+','Rxg1','Bg4+']
        ],
        from: [
            ['f4','e5','fxe5','d6','exd6','Bxd6','Nf3','g5','d4','g4','Ne5','Bxe5','dxe5','Qxd1+'],
            ['f4','e5','fxe5','d6','exd6','Bxd6','Nf3','g5','d4','g4','Ne5','Bxe5','dxe5','Qxd1+']
        ],
        blackburne: [
            ['e4','e5','Nf3','Nc6','Bc4','Nd4','Nxe5','Qg5','Nxf7','Qxg2','Rf1','Qxe4+','Be2','Nf3#']
        ],
        scotchtrap: [
            ['e4','e5','Nf3','Nc6','d4','exd4','Bc4','Bb4+','Nc3','Nf6','Ne5','Bxc3','bxc3','Nxe5','Qxd4']
        ],
        foolsmate: [
            ['f3','e5','g4','Qh4#']
        ],
        elephant: [
            ['d4','d5','c4','e6','Nc3','Nf6','Bg5','Nbd7','cxd5','exd5','Nxd5','Nxd5','Bxd8','Bb4+','Qd2','Bxd2+','Kxd2','Kxd8']
        ],
        noah: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','d6','d4','b5','Bb3','Nxd4','Nxd4','exd4','Qxd4','c5']
        ],
        // 1.e4 e6 2.Nf3 f5?! 3.exf5 Bd6?? 4.fxe6 Be5?? 5.Nxe5! — и мат в 13
        frenchtrap: [
            ['e4','e6','Nf3','f5','exf5','Bd6','fxe6','Be5','Nxe5','h6','Qh5+','Ke7','exd7','Nf6','Qf7+','Kd6','Nc4+','Kc6','Qe6+','Kc5','b4+','Kxb4','Ba3+','Kb5','Nc3#']
        ],
        // ── ГИППОПОТАМ (чёрные): пешки d6-e6-g6, фигуры на 2-3 ряду, потом ...e5/...b5 ──
        hippo: [
            ['e4','g6','d4','Bg7','Nc3','d6','Nf3','e6','Be2','Ne7','O-O','O-O','Be3','Nd7','Qd2','b6','Rad1','Bb7'],
            ['d4','g6','c4','Bg7','Nc3','d6','e4','e6','Nf3','Ne7','Be2','O-O','O-O','Nd7','Be3','b6','Qd2','Bb7','Rad1','Qe8'],
            ['Nf3','g6','c4','Bg7','Nc3','d6','d4','e6','e4','Ne7','Be2','O-O','O-O','Nd7','Be3','b6','Qd2','Bb7','Rfe1','Qe8']
        ],
        // ── ВТОРАЯ ПОРЦИЯ: редкие гамбиты ──
        halloween: [
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','Nxe5','Nxe5','d4','Ng6','e5','Ng8','Bc4','d6','Qf3','dxe5','Qxf7#'],
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','Nxe5','Nxe5','d4','Nc6','d5','Ne7','e5','Neg8','Bc4','d6','Qf3']
        ],
        morra: [
            ['e4','c5','d4','cxd4','c3','dxc3','Nxc3','Nc6','Nf3','d6','Bc4','e6','O-O','Nf6','Qe2','Be7','Rd1','a6'],
            ['e4','c5','d4','cxd4','c3','dxc3','Nxc3','d6','Nf3','Nc6','Bc4','e6','O-O','Nf6','Qe2','Be7','Rd1','O-O']
        ],
        cochrane: [
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nxf7','Kxf7','d4','Be7','Bc4+','d5','exd5','Re8+','Be2','Nxd5'],
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nxf7','Kxf7','d4','c5','dxc5','Qa5+','Nc3','Qxc5']
        ],
        retig: [
            ['Nf3','d5','c4','dxc4','e3','Nf6','Bxc4','e6','O-O','c5','Qe2','Nc6','Rd1','Be7'],
            ['Nf3','d5','c4','e6','g3','Nf6','Bg2','Be7','O-O','O-O','b3','c5','Bb2','Nc6']
        ],
        belgrade: [
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','d4','exd4','Nd5','Nxe4','Qe2','f5'],
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','d4','exd4','Nd5','Bb4+','Bd2','Bxd2+','Qxd2','Nxd5','exd5','Qe7+']
        ],
        wing: [
            ['e4','c5','b4','cxb4','a3','bxa3','Nxa3','Nc6','d4','d5','exd5','Qxd5','Nf3','e5'],
            ['e4','c5','b4','cxb4','a3','bxa3','Nxa3','Nf6','e5','Nd5','Nf3','Nc6','Bc4','e6']
        ],
        nightingale: [
            ['e4','e5','Bc4','Nf6','Nf3','Nxe4','Nc3','Nxc3','dxc3','d6','O-O','Be7','Qe2','O-O','Re1'],
            ['e4','e5','Bc4','Nf6','Nf3','Nxe4','Nc3','Nxc3','dxc3','Be7','O-O','O-O','Qd5','d6']
        ],
        veresov: [
            ['d4','d5','Nc3','Nf6','Bg5','Nbd7','Nf3','e6','e4','Be7','Bd3','c6','O-O','O-O','Qe2','Re8'],
            ['d4','d5','Nc3','Nf6','Bg5','e6','e4','Be7','e5','Nfd7','Bxe7','Qxe7','f4','c5','Nf3','Nc6']
        ],
        // ── ВТОРАЯ ПОРЦИЯ: экзотические защиты ──
        stgeorge: [
            ['e4','a6','d4','b5','Nf3','Bb7','Bd3','e6','O-O','c5','c3','Nf6','Re1','Be7'],
            ['d4','a6','c4','b5','cxb5','axb5','Nc3','Bb7','Nf3','e6','g3','Nf6','Bg2','Be7']
        ],
        cozio: [
            ['e4','e5','Nf3','Nc6','Bb5','Nge7','O-O','g6','c3','Bg7','d4','exd4','cxd4','O-O','Nc3','d6'],
            ['e4','e5','Nf3','Nc6','Bb5','Nge7','d4','exd4','Nxd4','g6','Nc3','Bg7','Be3','O-O','Be2','d6']
        ],
        // ── ВТОРАЯ ПОРЦИЯ: дополнительные ловушки ──
        halosar: [
            ['d4','d5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','Bg4','Bc4','e6','Bxe6','fxe6','Qd3','Bc5']
        ],
        fajarowicz: [
            ['d4','Nf6','c4','e5','dxe5','Ng4','Nf3','Bb4+','Bd2','Bxd2+','Qxd2','Nc6','e3','Qe7','Be2','Ngxe5'],
            ['d4','Nf6','c4','e5','dxe5','Ng4','Bf4','Nc6','Nf3','Bb4+','Nbd2','Qe7','e3','Ngxe5','Be2','d6']
        ],
        siberian: [
            ['e4','c5','d4','cxd4','c3','dxc3','Nxc3','Nc6','Nf3','e6','Bc4','Qc7','O-O','Nf6','Qe2','Nd4','Qd3','Bc5']
        ],
        fishingpole: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Ng4','h3','h5','hxg4','hxg4','Ne1','Qh4','f4','g3']
        ],
        // 1.e4 e5 2.Nf3 d6 3.Bc4 Nc6 4.d4 a5?! 5.dxe5 Qe7?! 6.Bg5! Nh6?? 7.Bxe7 Kxe7 8.exd6+ Kf6 9.Qd2 b6 10.Qg5#
        italianmate: [
            ['e4','e5','Nf3','d6','Bc4','Nc6','d4','a5','dxe5','Qe7','Bg5','Nh6','Bxe7','Kxe7','exd6+','Kf6','Qd2','b6','Qg5#']
        ],
        // ── БЕРЛИНСКАЯ ЗАЩИТА (чёрные): 1.e4 e5 2.Nf3 Nc6 3.Bb5 Nf6 ──
        berlin: [
            // главная «берлинская стена»: 4.O-O Nxe4 5.d4 Nd6 6.Bxc6 dxc6 7.dxe5 Nf5 8.Qxd8+ Kxd8
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','d4','Nd6','Bxc6','dxc6','dxe5','Nf5','Qxd8+','Kxd8','Rd1','Ke8'],
            // 4.O-O Nxe4 5.Re1 Nd6 6.Nxe5 Be7 7.Bf1 Nxe5 8.Rxe5 O-O
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','Re1','Nd6','Nxe5','Be7','Bf1','Nxe5','Rxe5','O-O','d4','Re8'],
            // анти-берлин 4.d3 Bc5 5.c3 O-O 6.O-O d6
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','d3','Bc5','c3','O-O','O-O','d6','Re1','a6','Ba4','Ba7'],
            // 4.d3 Ne7 (перевод в спокойную испанскую)
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','d3','Ne7','O-O','c6','Ba4','Ng6','c3','d5','exd5','Qxd5'],
            // берлинский эндшпиль: 4.O-O Nxe4 5.d4 Nd6 6.Bxc6 dxc6 7.dxe5 Nf5 8.Qxd8+ Kxd8
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','d4','Nd6','Bxc6','dxc6','dxe5','Nf5','Qxd8+','Kxd8'],
            // Рио-гамбит: 6.Bg5 Be7 7.Bxc6 dxc6 8.dxe5 Nf5
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','d4','Nd6','Bg5','Be7','Bxc6','dxc6','dxe5','Nf5']
        ],
        // ── ИСПАНСКАЯ (белые) ──
        ruy: [
            // закрытый вариант Морфи: 3...a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O 9.h3 Na5
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Na5','Bc2','c5','d4','Qc7'],
            // открытый вариант: 5...Nxe4 6.d4 b5 7.Bb3 d5 8.dxe5 Be6
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Nxe4','d4','b5','Bb3','d5','dxe5','Be6','c3','Be7'],
            // атака Маршалла
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5','exd5','Nxd5','Nxe5','Nxe5','Rxe5','c6','d4','Bd6'],
            // Зайцев: 9...Bb7 10.d4 Re8 11.Nbd2 Bf8 12.a3 h6
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Bb7','d4','Re8','Nbd2','Bf8','a3','h6'],
            // Брейер: 9...Nb8 10.d4 Nbd7
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Nb8','d4','Nbd7','Nbd2','Bb7','Bc2','Re8'],
            // анти-Маршалл: 8.a4
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','a4','Bb7','d3','d6','Nbd2','Nd7'],
            // Чигорин: 9...Na5 10.Bc2 c5 11.d4 Qc7 12.Nbd2
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Na5','Bc2','c5','d4','Qc7','Nbd2','cxd4','cxd4','Nc6']
        ],
        ruyex: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','O-O','f6','d4','exd4','Nxd4','c5','Nb3','Qxd1','Rxd1','Bg4','f3','Be6'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','d4','exd4','Qxd4','Qxd4','Nxd4','Bd7','Be3','O-O-O','Nc3','Ne7']
        ],
        italian: [
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','c3','Nf6','d3','d6','O-O','O-O','Re1','a6','Bb3','Ba7','Nbd2','Ne7'],
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d3','Bc5','c3','d6','O-O','h6','Re1','O-O','Nbd2','Be6'],
            // две коня: 4.d4 exd4 5.O-O Nxe4 6.Re1 d5 7.Bxd5 Qxd5 8.Nc3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d4','exd4','O-O','Nxe4','Re1','d5','Bxd5','Qxd5','Nc3','Qa5'],
            // пианиссимо: 4.O-O Nf6 5.d3
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','O-O','Nf6','d3','O-O']
        ],
        scotchg2: [
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Nf6','Nxc6','bxc6','e5','Qe7','Qe2','Nd5','c4','Ba6','b3','O-O-O'],
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Bc5','Be3','Qf6','c3','Nge7','Bc4','Ne5','Be2','Qg6']
        ],
        vienna: [
            ['e4','e5','Nc3','Nf6','f4','d5','fxe5','Nxe4','Nf3','Be7','d4','O-O','Bd3','f5'],
            ['e4','e5','Nc3','Nc6','Bc4','Bc5','Qh5','Nf6','Qxf7#'],
            // Кракен: 3...Nxe4 4.Qh5 Nd6 5.Bb3 Nc6 6.Nb5 g6 7.Qf3 f5 8.Qd5 Qe7
            ['e4','e5','Nc3','Nf6','Bc4','Nxe4','Qh5','Nd6','Bb3','Nc6','Nb5','g6','Qf3','f5','Qd5','Qe7'],
            // гамбитная 3.f4 exf4 4.Nf3 g5 5.Bc4 Bg7 6.d4 d6 7.O-O h6
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','Bc4','Bg7','d4','d6','O-O','h6'],
            // спокойная 3.Bc4 Nf6 4.d3 Bc5 5.Be3 Bxe3 6.fxe3 d5
            ['e4','e5','Nc3','Nc6','Bc4','Nf6','d3','Bc5','Be3','Bxe3','fxe3','d5']
        ],
        kia: [
            ['Nf3','Nf6','g3','g6','Bg2','Bg7','O-O','O-O','d3','d6','e4','e5','Nbd2','Nc6','c3','Be6'],
            ['Nf3','d5','g3','Nf6','Bg2','e6','O-O','Be7','d3','O-O','Nbd2','c5','e4','Nc6']
        ],
        catalan: [
            ['d4','Nf6','c4','e6','g3','d5','Bg2','Be7','Nf3','O-O','O-O','dxc4','Qc2','a6','Qxc4','b5','Qc2','Bb7'],
            ['d4','Nf6','c4','e6','g3','d5','Bg2','Bb4+','Bd2','Be7','Nf3','O-O','O-O','Nbd7','Qc2','c6']
        ],
        // ── КЛАССИКА ЗА ЧЁРНЫХ ──
        petrov: [
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nf3','Nxe4','d4','d5','Bd3','Nc6','O-O','Be7','c4','Nb4','Be2','O-O'],
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nf3','Nxe4','Qe2','Qe7','d3','Nf6','Bg5','Qxe2+','Bxe2','Be7']
        ],
        philidor: [
            ['e4','e5','Nf3','d6','d4','Nf6','Nc3','Nbd7','Bc4','Be7','O-O','O-O','Re1','c6','a4','Qc7'],
            ['e4','e5','Nf3','d6','d4','exd4','Nxd4','Nf6','Nc3','Be7','Be2','O-O','O-O','Re8','f4','Bf8']
        ],
        modern: [
            ['e4','g6','d4','Bg7','Nc3','d6','Be3','a6','Qd2','b5','f3','Nd7','Nge2','Bb7'],
            ['d4','g6','c4','Bg7','Nc3','d6','e4','e5','Nf3','exd4','Nxd4','Nf6','Be2','O-O']
        ],
        semislav: [
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','e3','Nbd7','Bd3','dxc4','Bxc4','b5','Bd3','a6','e4','c5'],
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','Bg5','h6','Bh4','dxc4','e4','g5','Bg3','b5','Be2','Bb7']
        ],
        // ── ЧЕТВЁРТАЯ ПОРЦИЯ ──
        colle: [
            // классическая система Колле: e3, Bd3, b3, Bb2, Nbd2, Ne5
            ['d4','d5','Nf3','Nf6','e3','e6','Bd3','c5','b3','Nc6','O-O','Bd6','Bb2','O-O','Nbd2','Qe7','Ne5'],
            // против ...g6 с фианкетто
            ['d4','Nf6','Nf3','g6','e3','Bg7','Bd3','O-O','O-O','d6','b3','Nbd7','Bb2','Re8','Nbd2','e5']
        ],
        trompowsky: [
            ['d4','Nf6','Bg5','e6','e4','h6','Bxf6','Qxf6','Nc3','d6','Qd2','g6','O-O-O','Bg7'],
            ['d4','Nf6','Bg5','Ne4','Bf4','d5','f3','Nf6','e4','e6','Nc3','Be7','Qd2','O-O','O-O-O','c5']
        ],
        english: [
            ['c4','e5','Nc3','Nf6','Nf3','Nc6','g3','d5','cxd5','Nxd5','Bg2','Nb6','O-O','Be7','d3','O-O'],
            ['c4','Nf6','Nc3','e6','Nf3','d5','cxd5','exd5','d4','Be7','Bg5','c6','e3','O-O','Bd3','Nbd7'],
            ['c4','c5','Nf3','Nf6','Nc3','Nc6','g3','g6','Bg2','Bg7','O-O','O-O','d4','cxd4','Nxd4','Nxd4']
        ],
        bogo: [
            ['d4','Nf6','c4','e6','Nf3','Bb4+','Nbd2','d5','e3','O-O','Bd3','c5','O-O','Nc6','a3','Bxd2','Qxd2'],
            ['d4','Nf6','c4','e6','Nf3','Bb4+','Bd2','Bxd2+','Qxd2','d5','e3','O-O','Nc3','Nbd7','Rc1','c6']
        ],
        retitrap: [
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Nd7','Qe2','Ngf6','Nd6#']
        ],
        // ── ПЯТАЯ ПОРЦИЯ: редкие гамбиты и экзотика ──
        pyr: [
            // 1.d4 Nf6 2.c4 b5 — жертва пешки b за вскрытие линий
            ['d4','Nf6','c4','b5','cxb5','a6','bxa6','Bxa6','Nc3','d5','Nf3','e6','e3','Be7'],
            ['d4','Nf6','c4','b5','cxb5','a6','e3','axb5','Bxb5','Ba6','Nc3','e6'],
            ['d4','Nf6','c4','b5','cxb5','Bb7','Nc3','a6','bxa6','Bxa6','Nf3','d5','e3','e6']
        ],
        morris: [
            // 1.d4 d5 2.Bf4 c5 3.e4 (Моррис) — чёрные принимают и держат пешку
            ['d4','d5','Bf4','c5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','Nc6','Bb5','Bd7'],
            ['d4','d5','Bf4','c5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','e6','Bd3','Be7']
        ],
        ware: [
            // 1.e4 a5 — защита Уэра
            ['e4','a5','d4','b5','Nf3','Bb7','Bd3','e6','O-O','Nf6','Re1','Be7'],
            ['d4','a5','c4','b5','cxb5','Bb7','Nc3','e6','Nf3','Nf6','g3','Be7']
        ],
        goldsmith: [
            // 1.e4 g5 — защита Голдсмита (она же Борга)
            ['e4','g5','d4','Bg7','Nc3','h6','Nf3','d6','Be3','Nc6','Qd2','e5'],
            ['e4','g5','d4','Bg7','c3','h6','Nf3','d6','h4','g4','Ng1','e5']
        ],
        barnes: [
            // 1.e4 f6 — защита Барнса
            ['e4','f6','d4','e6','Nf3','d5','Nc3','Bb4','Bd3','Ne7','O-O','O-O'],
            ['e4','f6','d4','e6','Nf3','d5','e5','c5','c3','Nc6','Be2','Qb6']
        ],
        mortimer: [
            // 1.e4 e5 2.Nf3 Nc6 3.Bc4 d6 4.Nc3 Bg4 5.h3 Bh5 6.Nxe5! Bxd1 7.Bxf7+ Ke7 8.Nd5#
            ['e4','e5','Nf3','Nc6','Bc4','d6','Nc3','Bg4','h3','Bh5','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#']
        ],
        // ── ШЕСТАЯ ПОРЦИЯ: надёжные и нишевые дебюты ──
        ponziani: [
            // 3...Nf6 4.d4 Nxe4? 5.d5! — конь c6 в ловушке
            ['e4','e5','Nf3','Nc6','c3','Nf6','d4','Nxe4','d5','Ne7','Nxe5'],
            // 3...Nf6 4.d4 d6 5.dxe5 dxe5 6.Qxd8+ Nxd8 7.Nxe5 — белые с лишней пешкой
            ['e4','e5','Nf3','Nc6','c3','Nf6','d4','d6','dxe5','dxe5','Qxd8+','Nxd8','Nxe5']
        ],
        marshall: [
            // главная линия атаки Маршалла после 8.c3 d5
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5','exd5','Nxd5','Nxe5','Nxe5','Rxe5','c6','d4','Bd6','Re1','Qh4','g3','Qh3'],
            // та же атака с 15.Be3 Bg4 16.Qd3 Rae8
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5','exd5','Nxd5','Nxe5','Nxe5','Rxe5','c6','d4','Bd6','Re1','Qh4','g3','Qh3','Be3','Bg4','Qd3','Rae8']
        ],
        rousseau: [
            // 3...f5 — гамбит Руссо; принятие пешки
            ['e4','e5','Nf3','Nc6','Bc4','f5','d3','fxe4','dxe4','Nf6','O-O','Bc5'],
            ['e4','e5','Nf3','Nc6','Bc4','f5','d4','fxe4','Nxe5','Nxe5','dxe5','d6'],
            ['e4','e5','Nf3','Nc6','Bc4','f5','exf5','e4','Qe2','Qe7','Nh4','Nf6']
        ],
        kamsky: [
            // 1.d4 d5 2.c4 c6 3.Nf3 Nf6 4.Nc3 Qb6!? — сюрприз Камского
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','Qb6','Qb3','dxc4','Qxc4','Bf5','e3','e6','Bd3','Bxd3','Qxd3','Nbd7'],
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','Qb6','e3','Bg4','Be2','e6','O-O','Nbd7','b3','Bd6']
        ],
        italianng4: [
            // 1.e4 e5 2.Nf3 Nc6 3.Bc4 d5 4.exd5 Qd6 5.dxc6 Bh3 6.cxb7 Rd8 7.gxh3 Qh6
            // 8.Nxe5 Qd6 9.Bxf7+ Ke7 10.Qe2 Qd5 11.Bxd5 Re8 12.Qa6 g5 13.Qxa7 Nf6
            // 14.b8=Q Rxb8 15.Qxc7+ Nd7 16.Qxd7+ Kf6 17.Qe6+ Kg7 18.Qf7+ Kh6 19.Ng4#
            ['e4','e5','Nf3','Nc6','Bc4','d5','exd5','Qd6','dxc6','Bh3','cxb7','Rd8','gxh3','Qh6','Nxe5','Qd6','Bxf7+','Ke7','Qe2','Qd5','Bxd5','Re8','Qa6','g5','Qxa7','Nf6','b8=Q','Rxb8','Qxc7+','Nd7','Qxd7+','Kf6','Qe6+','Kg7','Qf7+','Kh6','Ng4#']
        ],
        // ── СЕДЬМАЯ ПОРЦИЯ: редкие гамбиты и экзотика ──
        tracy: [
            ['e4','Nf6','Nf3','Nxe4','Bc4','Nf6','Nc3','d6','d4','e6','O-O','Be7'],
            ['e4','Nf6','Nf3','Nxe4','d4','d5','Bd3','Nf6','O-O','e6','Nc3','Be7']
        ],
        buntin: [
            ['e4','Nf6','e5','Nd5','e6','fxe6','d4','d6','Nf3','g6','Bc4','Nb6','O-O','Bg7'],
            ['e4','Nf6','e5','Nd5','e6','dxe6','d4','g6','Nf3','Bg7','Bc4','Nb6']
        ],
        osullivan: [
            ['e4','Nf6','e5','Nd5','d4','b5','Nf3','Bb7','Be2','e6','O-O','Be7'],
            ['e4','Nf6','e5','Nd5','d4','b5','a4','bxa4','Bd3','e6','Qe2','c5']
        ],
        hobbs: [
            ['f4','g5','e4','gxf4','d4','Bg7','Bxf4','d6','Nf3','Nf6'],
            ['f4','g5','fxg5','e5','d4','exd4','Nf3','Nc6']
        ],
        sturm: [
            ['f4','d5','c4','dxc4','Nc3','Nf6','e4','e5','Nf3','exf4','Bxc4','Bb4'],
            ['f4','d5','c4','e6','cxd5','exd5','Nc3','Nf6','d4','Bd6']
        ],
        wagner: [
            ['f4','f5','e4','fxe4','Nc3','Nf6','g4','d5','g5','Ng8','Nxe4','dxe4']
        ],
        prokofiev: [
            ['f4','d5','e4','dxe4','d3','exd3','Bxd3','Nf6','Nf3','e6','O-O','Be7'],
            ['f4','d5','e4','dxe4','d3','Nf6','dxe4','Nxe4','Nf3','e6','Bd3','Be7']
        ],
        grecog: [
            ['e4','e5','Bc4','Nf6','f4','exf4','Nf3','d5','exd5','Nxd5','O-O','Be7'],
            ['e4','e5','Bc4','Nf6','f4','Nxe4','Nf3','d5','Bd3','Be7','O-O','O-O']
        ],
        urusov: [
            ['e4','e5','Bc4','Nf6','d4','exd4','Nf3','Nxe4','Qxd4','Nf6','Bg5','Be7','Nc3','Nc6'],
            ['e4','e5','Bc4','Nf6','d4','exd4','Nf3','Nc6','O-O','Nxe4','Qe2','d5']
        ],
        anderssen: [
            ['e4','e5','Bc4','b5','Bxb5','Nf6','Nf3','Nxe4','O-O','Be7','d4','exd4'],
            ['e4','e5','Bc4','b5','Bd3','Nf6','Nf3','Nc6','O-O','Be7']
        ],
        bogodutch: [
            ['d4','e6','c4','f5','g3','Nf6','Bg2','Be7','Nf3','O-O','O-O','d6','Nc3','Qe8'],
            ['d4','e6','c4','f5','Nc3','Nf6','g3','Bb4','Bg2','Bxc3+','bxc3','O-O']
        ],
        ragozin: [
            ['d4','d5','c4','e6','Nf3','Nf6','Nc3','Bb4','Bg5','h6','Bxf6','Qxf6','e3','O-O'],
            ['d4','d5','c4','e6','Nf3','Nf6','Nc3','Bb4','Qa4+','Nc6','e3','O-O','Bd2','dxc4']
        ],
        carotrap: [
            // 1.e4 c6 2.Nf3 d5 3.d3 dxe4 4.Ng5 exd3 5.Bxd3 Nf6?? 6.Nxf7! Kxf7 7.Bg6+ hxg6 8.Qxd8
            ['e4','c6','Nf3','d5','d3','dxe4','Ng5','exd3','Bxd3','Nf6','Nxf7','Kxf7','Bg6+','hxg6','Qxd8']
        ],
        // ── ВОСЬМАЯ ПОРЦИЯ ──
        sokolsky: [
            // 1.b4 e5 2.Bb2 Bxb4 3.Bxe5 — «орангутанг»
            ['b4','e5','Bb2','Bxb4','Bxe5','Nf6','Nf3','O-O','e3','d5','Be2','Nc6'],
            // против ...d5 с фианкетто на b2
            ['b4','d5','Bb2','Bf5','Nf3','e6','e3','Nf6','c4','c6','Be2','Nbd7']
        ],
        schara: [
            // 1.d4 d5 2.c4 e6 3.Nc3 c5 4.cxd5 cxd4!? — гамбит Шара — Хеннига
            ['d4','d5','c4','e6','Nc3','c5','cxd5','cxd4','Qa4+','Bd7','Qxd4','exd5','Qxd5','Nc6'],
            ['d4','d5','c4','e6','Nc3','c5','cxd5','cxd4','e3','dxe3','Bxe3','Nf6']
        ],
        romanishin: [
            // 1.e4 e5 2.Nf3 Nc6 3.c3 Be7 — вариант Романишина
            ['e4','e5','Nf3','Nc6','c3','Be7','d4','d6','Bd3','Nf6','O-O','O-O','Re1','Re8'],
            ['e4','e5','Nf3','Nc6','c3','Be7','d4','d5','exd5','Qxd5','Be2','Nf6','O-O','O-O']
        ],
        dragon: [
            // югославская атака, главная линия: 9.Bc4 Bd7 10.O-O-O Rc8 11.Bb3 Ne5
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','g6','Be3','Bg7','f3','O-O','Qd2','Nc6','Bc4','Bd7','O-O-O','Rc8','Bb3','Ne5'],
            // классический дракон: 6.Be2 O-O 7.O-O Nc6 8.Nb3 Be6 9.f4 Rc8
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','g6','Be2','Bg7','O-O','O-O','Nb3','Nc6','Be3','Be6','f4','Rc8']
        ],
        najdorf: [
            // английская атака: 6.Be3 e5 7.Nb3 Be6 8.f3 Be7 9.Qd2 O-O 10.O-O-O Nbd7
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Be3','e5','Nb3','Be6','f3','Be7','Qd2','O-O','O-O-O','Nbd7'],
            // отравленная пешка: 6.Bg5 e6 7.f4 Qb6 8.Qd2 Qxb2 9.Rb1 Qa3
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Bg5','e6','f4','Qb6','Qd2','Qxb2','Rb1','Qa3']
        ],
        engrev: [
            // 1.d4 e5 2.e3 exd4 3.exd4 d5 — обратный французский
            ['d4','e5','e3','exd4','exd4','d5','Nf3','Nf6','Bd3','Bd6','O-O','O-O','Re1','Re8'],
            // 2...exd4 3.exd4 Nc6 4.Nf3 d5 5.Bd3 Bd6
            ['d4','e5','e3','exd4','exd4','Nc6','Nf3','d5','Bd3','Bd6','O-O','Nge7','c3','O-O']
        ],
        qga: [
            // классика: 3.Nf3 Nf6 4.e3 e6 5.Bxc4 c5 6.O-O a6
            ['d4','d5','c4','dxc4','Nf3','Nf6','e3','e6','Bxc4','c5','O-O','a6','dxc5','Qxd1','Rxd1','Bxc5'],
            // 3.e4: центр с пешкой на e5
            ['d4','d5','c4','dxc4','e4','Nf6','e5','Nd5','Bxc4','Nb6','Bb3','Nc6','Ne2','Bf5','Nbc3','e6'],
            // 3.e3 и размен ферзей по линии d
            ['d4','d5','c4','dxc4','e3','Nf6','Bxc4','e6','Nf3','c5','O-O','a6','dxc5','Qxd1','Rxd1','Bxc5']
        ],
        wayward: [
            // 2...Nc6 3.Bc4 g6 4.Qf3 Nf6 5.Ne2 Bg7
            ['e4','e5','Qh5','Nc6','Bc4','g6','Qf3','Nf6','Ne2','Bg7','Nbc3','O-O','d3','d6'],
            // ловушка: 3...Nf6?? 4.Qxf7#
            ['e4','e5','Qh5','Nc6','Bc4','Nf6','Qxf7#'],
            // 2...Nf6 3.Qxe5+ Be7 4.Bc4 Nc6 5.Qf4
            ['e4','e5','Qh5','Nf6','Qxe5+','Be7','Bc4','Nc6','Qf4','O-O','Nf3','d6'],
            // 2...g6 3.Qf3 Nf6 4.Bc4 Bg7
            ['e4','e5','Qh5','g6','Qf3','Nf6','Bc4','Bg7','Ne2','O-O','Nbc3','Nc6']
        ],
        scotch: [
            // 4...Bc5 5.Nb3 Bb6 6.Nc3 Nf6 7.Qe2 O-O
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Bc5','Nb3','Bb6','Nc3','Nf6','Qe2','O-O','Be3','Re8'],
            // 4...Nf6 5.Nc3 Bb4 6.Nxc6 bxc6 7.Bd3 d5
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Nf6','Nc3','Bb4','Nxc6','bxc6','Bd3','d5','exd5','cxd5','O-O','O-O'],
            // 5.Nxc6 bxc6 6.e5 Qe7 7.Qe2 Nd5 8.c4 Ba6
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Nf6','Nxc6','bxc6','e5','Qe7','Qe2','Nd5','c4','Ba6']
        ],
        torre: [
            // 1.d4 Nf6 2.Nf3 e6 3.Bg5 h6 4.Bh4 Be7 5.e3 O-O 6.Bd3 d6
            ['d4','Nf6','Nf3','e6','Bg5','h6','Bh4','Be7','e3','O-O','Bd3','d6','Nbd2','Nbd7','c3','b6'],
            // 3...c5 4.e3 Be7 5.c3 cxd4 6.exd4 b6
            ['d4','Nf6','Nf3','e6','Bg5','c5','e3','Be7','c3','cxd4','exd4','b6','Bd3','Bb7','O-O','O-O']
        ],
        bird: [
            // 1.f4 d5 2.Nf3 g6 3.e3 Bg7 4.Be2 Nf6 5.O-O O-O
            ['f4','d5','Nf3','g6','e3','Bg7','Be2','Nf6','O-O','O-O','d3','c5','Qe1','Nc6'],
            // 1...e5: принятый гамбит с ...Bxd6
            ['f4','e5','fxe5','d6','exd6','Bxd6','Nf3','Nf6','d4','O-O','Nc3','Nc6','e3','Re8']
        ],
        larsen: [
            // 1.b3 e5 2.Bb2 Nc6 3.e3 Nf6 4.Bb5 Bd6 5.Nf3 e4 6.Nd4 O-O
            ['b3','e5','Bb2','Nc6','e3','Nf6','Bb5','Bd6','Nf3','e4','Nd4','O-O','Be2','Re8']
        ],
        bishops: [
            // 2...Nf6 3.d3 Nc6 4.Nf3 Bc5 5.c3 d6 6.O-O O-O 7.Re1 a6
            ['e4','e5','Bc4','Nf6','d3','Nc6','Nf3','Bc5','c3','d6','O-O','O-O','Re1','a6','Bb3','Ba7','Nbd2'],
            // 2...Nf6 3.d3 c6 4.Nf3 d5 5.Bb3 Bd6 6.Nc3 O-O
            ['e4','e5','Bc4','Nf6','d3','c6','Nf3','d5','Bb3','Bd6','Nc3','O-O','O-O']
        ],
        fourk: [
            // 4.Bb5 Bb4 5.O-O O-O 6.d3 d6 7.Bg5 Bxc3 8.bxc3 Qe7
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','Bb5','Bb4','O-O','O-O','d3','d6','Bg5','Bxc3','bxc3','Qe7','Re1'],
            // шотландская линия: 4.d4 exd4 5.Nxd4 Bb4 6.Nxc6 bxc6 7.Bd3 d5
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','d4','exd4','Nxd4','Bb4','Nxc6','bxc6','Bd3','d5','exd5','cxd5','O-O','O-O']
        ],
        alapin: [
            // 2...Nf6 3.e5 Nd5 4.d4 cxd4 5.Nf3 Nc6 6.cxd4 d6
            ['e4','c5','c3','Nf6','e5','Nd5','d4','cxd4','Nf3','Nc6','cxd4','d6','Bc4','Nb6','Bb5'],
            // 2...d5 3.exd5 Qxd5 4.d4 Nf6 5.Nf3 Bg4 6.Be2 e6
            ['e4','c5','c3','d5','exd5','Qxd5','d4','Nf6','Nf3','Bg4','Be2','e6','O-O','Nc6','c4','Qd6']
        ],
        benko: [
            // 3...b5 4.cxb5 a6 5.bxa6 Bxa6 6.Nc3 d6 7.e4 Bxf1
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','bxa6','Bxa6','Nc3','d6','e4','Bxf1','Kxf1','g6','Nf3','Bg7'],
            // 5...e6 6.Nc3 exd5 7.Nxd5 Bxa6 8.e4 Bxf1
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','bxa6','e6','Nc3','exd5','Nxd5','Bxa6','e4','Bxf1','Kxf1']
        ],
        twok: [
            // 4.Ng5 d5 5.exd5 Na5 6.Bb5+ c6 7.dxc6 bxc6 8.Be2 h6
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','d5','exd5','Na5','Bb5+','c6','dxc6','bxc6','Be2','h6','Nf3','e4','Ne5','Bd6'],
            // 4.d3 Be7 5.c3 d6 6.O-O O-O 7.Re1 Na5 8.Bb3 Nxb3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d3','Be7','c3','d6','O-O','O-O','Re1','Na5','Bb3','Nxb3','axb3']
        ],
        // ── двенадцатая порция ──
        bishg: [
            // 3.Bc4 Qh4+ 4.Kf1 d6 5.Nf3 Qh5 6.d4 Bg4 7.Bxf4 Nf6 8.Nbd2 Nc6
            ['e4','e5','f4','exf4','Bc4','Qh4+','Kf1','d6','Nf3','Qh5','d4','Bg4','Bxf4','Nf6','Nbd2','Nc6'],
            // 3.Bc4 Nf6 4.Nf3 Be7 5.O-O O-O 6.d4 d6 7.Nbd2 Nc6
            ['e4','e5','f4','exf4','Bc4','Nf6','Nf3','Be7','O-O','O-O','d4','d6','Nbd2','Nc6']
        ],
        muzio: [
            // 5.O-O gxf3 6.Qxf3 Qf6 7.d3 d6 8.Nc3 Nc6
            ['e4','e5','f4','exf4','Nf3','g5','Bc4','g4','O-O','gxf3','Qxf3','Qf6','d3','d6','Nc3','Nc6'],
            // 7.e5 Qxe5 8.d3 Bh6
            ['e4','e5','f4','exf4','Nf3','g5','Bc4','g4','O-O','gxf3','Qxf3','Qf6','e5','Qxe5','d3','Bh6']
        ],
        goring: [
            // 5.Nxc3 d6 6.Bc4 Be7 7.Qe2 Nf6 8.O-O O-O
            ['e4','e5','Nf3','Nc6','d4','exd4','c3','dxc3','Nxc3','d6','Bc4','Be7','Qe2','Nf6','O-O','O-O'],
            // 4...d3 5.Bxd3 d6 6.O-O Nf6 7.Re1 Be7 8.Bf4 O-O
            ['e4','e5','Nf3','Nc6','d4','exd4','c3','d3','Bxd3','d6','O-O','Nf6','Re1','Be7','Bf4','O-O']
        ],
        sicwing: [
            // 2.b4 cxb4 3.a3 bxa3 4.Nxa3 Nf6 5.e5 Nd5 6.Nf3 Nc6 7.Bc4 e6 8.O-O Be7
            ['e4','c5','b4','cxb4','a3','bxa3','Nxa3','Nf6','e5','Nd5','Nf3','Nc6','Bc4','e6','O-O','Be7']
        ],
        jerome: [
            // 6.Bxf7+ Kxf7 7.Nxe5+ Nxe5 8.Qh5+ g6 9.Qxe5 Nf6 10.d4 Bxd4
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','Bxf7+','Kxf7','Nxe5+','Nxe5','Qh5+','g6','Qxe5','Nf6','d4','Bxd4'],
            // 8...Ke6 9.Qf5+ Kd6 10.d4 Bxd4
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','Bxf7+','Kxf7','Nxe5+','Nxe5','Qh5+','Ke6','Qf5+','Kd6','d4','Bxd4']
        ],
        nakhmanson: [
            // 5.O-O Nxe4 6.Re1 d5 7.Bxd5 Qxd5 8.Nc3 dxc3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d4','exd4','O-O','Nxe4','Re1','d5','Bxd5','Qxd5','Nc3','dxc3'],
            // 8...Qh5
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d4','exd4','O-O','Nxe4','Re1','d5','Bxd5','Qxd5','Nc3','Qh5']
        ],
        rossolimo: [
            // 3...g6 4.Bxc6 dxc6 5.d3 Bg7 6.h3 Nf6 7.Nc3 O-O 8.Be3 b6
            ['e4','c5','Nf3','Nc6','Bb5','g6','Bxc6','dxc6','d3','Bg7','h3','Nf6','Nc3','O-O','Be3','b6'],
            // 3...d6 4.d4 cxd4 5.Qxd4 Bd7 6.Bxc6 Bxc6 7.Nc3 Nf6 8.Bg5 e6
            ['e4','c5','Nf3','Nc6','Bb5','d6','d4','cxd4','Qxd4','Bd7','Bxc6','Bxc6','Nc3','Nf6','Bg5','e6']
        ],
        vienng: [
            // 5.fxe5 Nxe4 6.Nf3 Be7 7.d4 O-O 8.Bd3 f5
            ['e4','e5','Nc3','Nf6','f4','d5','fxe5','Nxe4','Nf3','Be7','d4','O-O','Bd3','f5'],
            // 6.Qf3 Nxc3 7.bxc3 Be7 8.d4 O-O
            ['e4','e5','Nc3','Nf6','f4','d5','fxe5','Nxe4','Qf3','Nxc3','bxc3','Be7','d4','O-O']
        ],
        latvian: [
            // 3.Nxe5 Qf6 4.d4 d6 5.Nc4 fxe4 6.Nc3 Qg6 7.Be3 Nf6
            ['e4','e5','Nf3','f5','Nxe5','Qf6','d4','d6','Nc4','fxe4','Nc3','Qg6','Be3','Nf6'],
            // 3.Bc4 fxe4 4.Nxe5 Qg5 5.d4 Qxg2 6.Rf1 d6 7.Nd3 Nf6
            ['e4','e5','Nf3','f5','Bc4','fxe4','Nxe5','Qg5','d4','Qxg2','Rf1','d6','Nd3','Nf6']
        ],
        elephantg: [
            // 3...Bd6 4.d4 e4 5.Ne5 Nf6 6.Bc4 O-O 7.Nc3 Bxe5
            ['e4','e5','Nf3','d5','exd5','Bd6','d4','e4','Ne5','Nf6','Bc4','O-O','Nc3','Bxe5'],
            // 3...e4 4.Qe2 Nf6 5.d3 Qxd5 6.Nc3 Qe6 7.dxe4 Nxe4
            ['e4','e5','Nf3','d5','exd5','e4','Qe2','Nf6','d3','Qxd5','Nc3','Qe6','dxe4','Nxe4']
        ],
        falkbeer: [
            // 3...e4 4.d3 Nf6 5.dxe4 Nxe4 6.Nf3 Bc5 7.Qe2 Bf5
            ['e4','e5','f4','d5','exd5','e4','d3','Nf6','dxe4','Nxe4','Nf3','Bc5','Qe2','Bf5'],
            // 3...exf4 4.Nf3 Nf6 5.Bc4 Bd6 6.O-O O-O 7.d4 Nbd7
            ['e4','e5','f4','d5','exd5','exf4','Nf3','Nf6','Bc4','Bd6','O-O','O-O','d4','Nbd7']
        ],
        traxler: [
            // 7.Nxf7 Bxf2+ 8.Kxf2 Nxe4+ 9.Kg1 Qh4 10.g3 Qxg3 11.hxg3 Nxg3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','Bc5','Nxf7','Bxf2+','Kxf2','Nxe4+','Kg1','Qh4','g3','Qxg3','hxg3','Nxg3'],
            // 7.Bxf7+ Ke7 8.Bb3 Rf8 9.d3 d6
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','Bc5','Bxf7+','Ke7','Bb3','Rf8','d3','d6']
        ],
        blumenfeld: [
            // 5.dxe6 fxe6 6.cxb5 d5 7.e3 Bd6 8.Nc3 O-O
            ['d4','Nf6','c4','e6','Nf3','c5','d5','b5','dxe6','fxe6','cxb5','d5','e3','Bd6','Nc3','O-O'],
            // 8.g3 Be7 9.Bg2 O-O
            ['d4','Nf6','c4','e6','Nf3','c5','d5','b5','dxe6','fxe6','cxb5','d5','g3','Be7','Bg2','O-O']
        ],
        portuguese: [
            // 3...Bg4 4.Be2 Bxe2 5.Qxe2 Qxd5 6.Nf3 Nc6 7.O-O O-O-O
            ['e4','d5','exd5','Nf6','d4','Bg4','Be2','Bxe2','Qxe2','Qxd5','Nf3','Nc6','O-O','O-O-O'],
            // 4.f3 Bf5 5.c4 e6 6.dxe6 Bxe6 7.Nc3 Be7 8.Bd3 O-O
            ['e4','d5','exd5','Nf6','d4','Bg4','f3','Bf5','c4','e6','dxe6','Bxe6','Nc3','Be7','Bd3','O-O']
        ],
        // ── тринадцатая порция: важные системы и вариации ──
        reti: [
            // 1.Nf3 d5 2.c4 e6 3.g3 Nf6 4.Bg2 Be7 5.O-O O-O 6.b3 c5 7.Bb2 Nc6 8.e3 b6
            ['Nf3','d5','c4','e6','g3','Nf6','Bg2','Be7','O-O','O-O','b3','c5','Bb2','Nc6','e3','b6'],
            // 2...dxc4 3.Qa4+ Nc6 4.Qxc4 e6 5.g3 Nf6 6.Bg2 Be7 7.O-O O-O 8.b3 b6
            ['Nf3','d5','c4','dxc4','Qa4+','Nc6','Qxc4','e6','g3','Nf6','Bg2','Be7','O-O','O-O','b3','b6']
        ],
        grob: [
            // 1.g4 d5 2.Bg2 Bxg4 3.c4 d4 4.d3 Nc6 5.Nf3 e5 6.O-O Nf6
            ['g4','d5','Bg2','Bxg4','c4','d4','d3','Nc6','Nf3','e5','O-O','Nf6'],
            // 1...e5 2.Bg2 d5 3.d3 Nc6 4.h3 Be6 5.Nf3 Qd7
            ['g4','e5','Bg2','d5','d3','Nc6','h3','Be6','Nf3','Qd7']
        ],
        closedsic: [
            // 2.Nc3 Nc6 3.g3 g6 4.Bg2 Bg7 5.d3 d6 6.Nge2 e6 7.O-O Nge7 8.f4 O-O
            ['e4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','d3','d6','Nge2','e6','O-O','Nge7','f4','O-O'],
            // 5...e6 6.Be3 Nge7 7.Qd2 d5 8.Nf3 O-O
            ['e4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','d3','e6','Be3','Nge7','Qd2','d5','Nf3','O-O']
        ],
        sveshnikov: [
            // 5...e5 6.Ndb5 d6 7.Bg5 a6 8.Na3 b5
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','e5','Ndb5','d6','Bg5','a6','Na3','b5'],
            // 5...e6 6.Ndb5 d6 7.Bf4 e5 8.Bg5 a6
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','e6','Ndb5','d6','Bf4','e5','Bg5','a6']
        ],
        grandprix: [
            // 2.Nc3 d6 3.f4 Nc6 4.Nf3 g6 5.Bc4 Bg7 6.O-O e6 7.d3 Nge7
            ['e4','c5','Nc3','d6','f4','Nc6','Nf3','g6','Bc4','Bg7','O-O','e6','d3','Nge7'],
            // 3...Nc6 4.Nf3 g6 5.Bc4 Bg7 6.O-O Nge7 7.d3 d5
            ['e4','c5','Nc3','Nc6','f4','g6','Nf3','Bg7','Bc4','e6','O-O','Nge7','d3','d5']
        ],
        winawer: [
            // 3.Nc3 Bb4 4.e5 c5 5.a3 Bxc3+ 6.bxc3 Ne7 7.Qg4 Qc7 8.Qg3 Nbc6
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','Qc7','Qg3','Nbc6'],
            // 7.Nf3 Nbc6 8.Bd3 Qa5
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Nf3','Nbc6','Bd3','Qa5']
        ],
        panov: [
            // 3.exd5 cxd5 4.c4 Nf6 5.Nc3 e6 6.Nf3 Be7 7.cxd5 exd5 8.Bd3 O-O
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nf6','Nc3','e6','Nf3','Be7','cxd5','exd5','Bd3','O-O'],
            // 5...Nc6 6.Nf3 Bg4 7.cxd5 Nxd5 8.Be2 e6
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nf6','Nc3','Nc6','Nf3','Bg4','cxd5','Nxd5','Be2','e6']
        ],
        kfian: [
            // 1.d4 Nf6 2.c4 g6 3.Nf3 Bg7 4.g3 O-O 5.Bg2 d6 6.O-O Nbd7 7.Nc3 e5 8.e4 c6
            ['d4','Nf6','c4','g6','Nf3','Bg7','g3','O-O','Bg2','d6','O-O','Nbd7','Nc3','e5','e4','c6'],
            // 6...Nc6 7.Nc3 a6 8.b3 Rb8
            ['d4','Nf6','c4','g6','Nf3','Bg7','g3','O-O','Bg2','d6','O-O','Nc6','Nc3','a6','b3','Rb8']
        ],
        austrian: [
            // 3.Nc3 g6 4.f4 Bg7 5.Nf3 O-O 6.Bd3 Nc6 7.O-O e5
            ['e4','d6','d4','Nf6','Nc3','g6','f4','Bg7','Nf3','O-O','Bd3','Nc6','O-O','e5'],
            // 5...c5 6.dxc5 Qa5 7.Bd3 Qxc5 8.Qe2 Nc6
            ['e4','d6','d4','Nf6','Nc3','g6','f4','Bg7','Nf3','c5','dxc5','Qa5','Bd3','Qxc5','Qe2','Nc6']
        ],
        // ── четырнадцатая порция ──
        kan: [
            // 2...e6 3.d4 cxd4 4.Nxd4 a6 5.Nc3 Qc7 6.Be2 b5 7.O-O Bb7 8.Bf3 d6
            ['e4','c5','Nf3','e6','d4','cxd4','Nxd4','a6','Nc3','Qc7','Be2','b5','O-O','Bb7','Bf3','d6'],
            // 5...Nf6 6.Be2 d6 7.O-O Be7 8.f4 Nc6
            ['e4','c5','Nf3','e6','d4','cxd4','Nxd4','a6','Nc3','Nf6','Be2','d6','O-O','Be7','f4','Nc6']
        ],
        taimanov: [
            // 2...Nc6 3.d4 cxd4 4.Nxd4 e6 5.Nc3 Qc7 6.Be2 a6 7.O-O Nf6 8.Be3 Be7
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e6','Nc3','Qc7','Be2','a6','O-O','Nf6','Be3','Be7'],
            // 5...a6 6.Nxc6 bxc6 7.Bd3 d5 8.O-O Nf6
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e6','Nc3','a6','Nxc6','bxc6','Bd3','d5','O-O','Nf6']
        ],
        accel: [
            // 2...Nc6 3.d4 cxd4 4.Nxd4 g6 5.c4 Bg7 6.Nc3 Nf6 7.Be2 d6 8.O-O O-O
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','g6','c4','Bg7','Nc3','Nf6','Be2','d6','O-O','O-O'],
            // 5.Be3 Bg7 6.Nc3 Nf6 7.Bc4 d6 8.O-O O-O
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','g6','Be3','Bg7','Nc3','Nf6','Bc4','d6','O-O','O-O']
        ],
        rauzer: [
            // 2...d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 Nc6 6.Bg5 e6 7.Qd2 Be7 8.O-O-O O-O
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','Nc6','Bg5','e6','Qd2','Be7','O-O-O','O-O'],
            // 6.Bg5 a6 7.Qd2 e6 8.O-O-O Bd7
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','Nc6','Bg5','a6','Qd2','e6','O-O-O','Bd7']
        ],
        frenchadv: [
            // 3.e5 c5 4.c3 Nc6 5.Nf3 Qb6 6.a3 Nh6 7.b4 cxd4 8.cxd4 Nf5
            ['e4','e6','d4','d5','e5','c5','c3','Nc6','Nf3','Qb6','a3','Nh6','b4','cxd4','cxd4','Nf5'],
            // 3.e5 c5 4.c3 Nc6 5.Nf3 Bd7 6.Be2 cxd4 7.cxd4 Nge7 8.Nc3 Nf5
            ['e4','e6','d4','d5','e5','c5','c3','Nc6','Nf3','Bd7','Be2','cxd4','cxd4','Nge7','Nc3','Nf5']
        ],
        caroex: [
            // 3.exd5 cxd5 4.Nc3 Nf6 5.Bg5 Nc6 6.Bb5 e6 7.Nf3 Be7 8.O-O O-O
            ['e4','c6','d4','d5','exd5','cxd5','Nc3','Nf6','Bg5','Nc6','Bb5','e6','Nf3','Be7','O-O','O-O'],
            // 4.Bf4 Nf6 5.Nc3 Nc6 6.Bb5 e6 7.Nf3 Bd6 8.Bxd6 Qxd6
            ['e4','c6','d4','d5','exd5','cxd5','Bf4','Nf6','Nc3','Nc6','Bb5','e6','Nf3','Bd6','Bxd6','Qxd6']
        ],
        samisch: [
            // 3.Nc3 Bg7 4.e4 d6 5.f3 O-O 6.Be3 e5 7.d5 Nh5 8.Qd2 f5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f3','O-O','Be3','e5','d5','Nh5','Qd2','f5'],
            // 5.f3 c5 6.d5 e6 7.Nge2 exd5 8.cxd5 Nbd7
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f3','c5','d5','e6','Nge2','exd5','cxd5','Nbd7']
        ],
        rubinstein: [
            // 3.Nc3 Bb4 4.e3 O-O 5.Bd3 d5 6.Nf3 c5 7.O-O Nc6 8.a3 Bxc3
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','O-O','Bd3','d5','Nf3','c5','O-O','Nc6','a3','Bxc3'],
            // 4.e3 b6 5.Bd3 Bb7 6.Nf3 O-O 7.O-O d5 8.cxd5 Nxd5
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','b6','Bd3','Bb7','Nf3','O-O','O-O','d5','cxd5','Nxd5']
        ],
        englishsym: [
            // 1.c4 c5 2.Nc3 Nc6 3.g3 g6 4.Bg2 Bg7 5.Nf3 Nf6 6.O-O O-O 7.d4 cxd4 8.Nxd4 Nxd4
            ['c4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','Nf3','Nf6','O-O','O-O','d4','cxd4','Nxd4','Nxd4'],
            // 5...d6 6.d3 e6 7.Bd2 Nge7 8.Rb1 O-O
            ['c4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','Nf3','d6','d3','e6','Bd2','Nge7','Rb1','O-O']
        ],
        pterod: [
            // 1.e4 g6 2.d4 Bg7 3.Nc3 a6 4.f4 b5 5.Nf3 Bb7 6.Bd3 d6 7.O-O Nd7 8.Qe1 c5
            ['e4','g6','d4','Bg7','Nc3','a6','f4','b5','Nf3','Bb7','Bd3','d6','O-O','Nd7','Qe1','c5'],
            // 3.Nc3 d6 4.f4 a6 5.Nf3 b5 6.Bd3 Nd7 7.O-O Bb7 8.Qe1 e6
            ['e4','g6','d4','Bg7','Nc3','d6','f4','a6','Nf3','b5','Bd3','Nd7','O-O','Bb7','Qe1','e6']
        ],
        alekfour: [
            // 2.e5 Nd5 3.d4 d6 4.c4 Nb6 5.f4 dxe5 6.fxe5 Nc6 7.Be3 Bf5 8.Nc3 e6
            ['e4','Nf6','e5','Nd5','d4','d6','c4','Nb6','f4','dxe5','fxe5','Nc6','Be3','Bf5','Nc3','e6'],
            // 4...dxe5 5.dxe5 Nc6 6.Nf3 Bg4 7.Nc3 e6 8.Be2 Bb4
            ['e4','Nf6','e5','Nd5','d4','d6','c4','dxe5','dxe5','Nc6','Nf3','Bg4','Nc3','e6','Be2','Bb4']
        ],
        scandiice: [
            // 2.exd5 Nf6 3.d4 Nxd5 4.Nf3 g6 5.c4 Nb6 6.Nc3 Bg7 7.Be3 O-O 8.Qd2 Nc6
            ['e4','d5','exd5','Nf6','d4','Nxd5','Nf3','g6','c4','Nb6','Nc3','Bg7','Be3','O-O','Qd2','Nc6'],
            // 3...Qxd5 4.Nc3 Qa5 5.d4 c6 6.Nf3 Bg4 7.Bf4 e6 8.Be2 Bb4
            ['e4','d5','exd5','Qxd5','Nc3','Qa5','d4','c6','Nf3','Bg4','Bf4','e6','Be2','Bb4']
        ],
        stonewall: [
            // 2...e6 3.Nc3 c6 4.e3 f5 5.Nf3 Nf6 6.Bd3 Bd6 7.O-O O-O 8.b3 Nbd7
            ['d4','d5','c4','e6','Nc3','c6','e3','f5','Nf3','Nf6','Bd3','Bd6','O-O','O-O','b3','Nbd7'],
            // 4.Bf4 Nf6 5.e3 Be7 6.Nf3 O-O 7.Bd3 Ne4 8.Qc2 Nd7
            ['d4','d5','c4','e6','Nc3','c6','Bf4','Nf6','e3','Be7','Nf3','O-O','Bd3','Ne4','Qc2','Nd7']
        ],
        czechbenoni: [
            // 2...e6 3.Nc3 c5 4.d5 exd5 5.cxd5 d6 6.e4 g6 7.Nf3 Bg7 8.Be2 O-O
            ['d4','Nf6','c4','e6','Nc3','c5','d5','exd5','cxd5','d6','e4','g6','Nf3','Bg7','Be2','O-O'],
            // 5...g6 6.e4 Bg7 7.Nf3 O-O 8.Be2 Nbd7
            ['d4','Nf6','c4','e6','Nc3','c5','d5','exd5','cxd5','g6','e4','Bg7','Nf3','O-O','Be2','Nc6']
        ],
        centergame: [
            // 2...exd4 3.Qxd4 Nc6 4.Qe3 Nf6 5.Nc3 Bb4 6.Bd2 O-O 7.O-O-O Re8 8.Bc4 d6
            ['e4','e5','d4','exd4','Qxd4','Nc6','Qe3','Nf6','Nc3','Bb4','Bd2','O-O','O-O-O','Re8','Bc4','d6'],
            // 3...Nc6 4.Qe3 Nf6 5.Nc3 Be7 6.Bc4 d6 7.Nge2 O-O 8.O-O a6
            ['e4','e5','d4','exd4','Qxd4','Nc6','Qe3','Nf6','Nc3','Be7','Bc4','d6','Nge2','O-O','O-O','a6']
        ],
        // ── пятнадцатая порция ──
        hungarian: [
            ['e4','e5','Nf3','Nc6','Bc4','Be7','O-O','Nf6','Nc3','d6','d4','Bg4','h3','Bxf3','Qxf3','exd4','Nd5'],
            ['e4','e5','Nf3','Nc6','Bc4','Be7','d4','exd4','Nxd4','Nf6','Nc3','O-O','O-O','d6','Re1','Re8']
        ],
        steinitz: [
            ['e4','e5','Nf3','Nc6','Bb5','d6','d4','Bd7','O-O','Nge7','Nc3','Ng6','Be3','Be7'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','d4','b5','Bb3','d6']
        ],
        ruyexchange: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','O-O','Nf6','d4','Nxe4','Qe2','Qd5','c4','Qe6'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','d4','exd4','Qxd4','Qxd4','Nxd4','Bd7','Nc3','Be6','O-O']
        ],
        breyer: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','Nb8'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5']
        ],
        lowenthal: [
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e5','Nb5','d6','c4','Nf6','N1c3','a6','Na3','Be6'],
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e5','Nb5','a6','N5c3','Nf6','Be2','Be7','O-O','O-O']
        ],
        frenchexchange: [
            ['e4','e6','d4','d5','exd5','exd5','Nf3','Nf6','Bd3','Be7','O-O','O-O','c3','c5'],
            ['e4','e6','d4','d5','exd5','Qxd5','Nc3','Qa5','Nf3','c6','Bd3','Nf6','O-O','Be7']
        ],
        frenchtarrasch: [
            ['e4','e6','d4','d5','Nd2','c5','exd5','exd5','Ngf3','Nc6','Bb5','Bd6','O-O','Nge7'],
            ['e4','e6','d4','d5','Nd2','Nf6','e5','Nfd7','Bd3','c5','c3','Nc6','Ne2','cxd4','cxd4','f6']
        ],
        frenchmac: [
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Nf3','Qa5','Bd2','Nbc6'],
            ['e4','e6','d4','d5','Nc3','Bb4','e5','b6','a3','Bxc3+','bxc3','Qd7','Nf3','Ba6']
        ],
        caroclassic: [
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Bf5','Ng3','Bg6','h4','h6','Nf3','Nd7'],
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Nf6','Nxf6+','exf6','Nf3','Bd6']
        ],
        pircclassic: [
            ['e4','d6','d4','Nf6','Nc3','g6','Nf3','Bg7','Be2','O-O','O-O','Nc6','h3','e5'],
            ['e4','d6','d4','Nf6','Nc3','g6','Nf3','Bg7','Be2','c6','O-O','b5','e5','Nd5']
        ],
        modernclassic: [
            ['e4','g6','d4','Bg7','Nc3','d6','f4','Nf6','Nf3','O-O','Be2','c5'],
            ['e4','g6','d4','Bg7','Nc3','d6','f4','a6','Nf3','b5','Bd3','Bb7','O-O','Nd7']
        ],
        kidclassic: [
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6'],
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','Nbd7','O-O','e5','d5','Nh5']
        ],
        grunfeldclassic: [
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nb6','Nf3','Bg7','Be2','O-O','O-O','Nc6'],
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nxc3','bxc3','Bg7','Be3','O-O','Qd2','c5']
        ],
        dutchclassic: [
            ['d4','f5','c4','Nf6','Nc3','e6','Nf3','Be7','e3','O-O','Bd3','d6'],
            ['d4','f5','c4','Nf6','Nc3','e6','Nf3','Be7','e3','b6','Bd3','Bb7','O-O','d5']
        ],
        englishrev: [
            ['c4','e5','Nc3','Nf6','g3','d5','cxd5','Nxd5','Bg2','Be6','Nf3','Nc6','O-O','Be7'],
            ['c4','e5','Nc3','Nc6','g3','g6','Bg2','Bg7','e3','Nge7','Nge2','d6','O-O','O-O']
        ],
        catalanopen: [
            ['d4','Nf6','c4','e6','g3','d5','Bg2','dxc4','Qa4+','Nc6','Qxc4','Bd7','Nf3','Be7','O-O','O-O'],
            ['d4','Nf6','c4','e6','g3','d5','Bg2','dxc4','Nf3','c5','O-O','Nc6','Qa4','Bd7','Qxc4','b6']
        ],
        jobava: [
            ['d4','d5','Nc3','Nf6','Bf4','e6','e3','c5','Nf3','Nc6','Be2','Bd6','Bxd6','Qxd6','O-O','O-O'],
            ['d4','d5','Nc3','Nf6','Bf4','Bf5','f3','e6','e4','dxe4','fxe4','Nxe4','Nxe4','Bxe4']
        ],
        moscow: [
            ['e4','c5','Nf3','d6','Bb5+','Nd7','O-O','Ngf6','Re1','a6','Bf1','e6','c3','Be7'],
            ['e4','c5','Nf3','d6','Bb5+','Nd7','d4','cxd4','Qxd4','Ngf6','Nc3','a6','Bxd7+','Bxd7','Bg5','e6']
        ],
        qgdexchange: [
            ['d4','d5','c4','e6','Nc3','Nf6','cxd5','exd5','Bg5','Be7','e3','O-O','Bd3','h6','Bh4','c6'],
            ['d4','d5','c4','e6','Nc3','Nf6','cxd5','exd5','Nf3','c6','Bf4','Bd6','Bxd6','Qxd6','e3','O-O']
        ],
        // ── новые дебюты от агентусов ──
        allgaier: [
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','h6','Nxf7','Kxf7','Qxg4','Nf6','Qxf4','Bd6','Qxd6','cxd6'],
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','h6','Nxf7','Kxf7','Qxg4','Qxh4+','Qxh4','Nf6','d4','Bd6'],
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','Qe7','Nxf7','Qxf7','Qxg4','Nf6','Qxf4','d6','Nc3','Nc6'],
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','Qxg5','hxg5','h6','gxh6','Rxh6','d4','Nc6','Bxf4','d5']
        ],
        engdef: [
            ['d4','e6','c4','b6','Nc3','Bb7','e4','Bb4','Bd3','f5','Qh5+','g6','Qe2','Nf6','exf5','gxf5','Nf3','O-O','O-O'],
            ['d4','e6','c4','b6','Nc3','Bb7','a3','Nf6','e4','d5','cxd5','exd5','e5','Ne4','Bd3','Nxc3','bxc3','Be7','Nf3','O-O'],
            ['Nf3','e6','c4','b6','g3','Bb7','Bg2','Nf6','O-O','Be7','Nc3','O-O','d4','d5','cxd5','Nxd5','Nxd5','Bxd5','Qc2','c5']
        ],
        damiano: [
            ['e4','e5','Nf3','f6','Nxe5','fxe5','Qh5+','g6','Qxe5+','Qe7','Qxh8','Nf6','Bc4','d6','O-O','Nbd7','d3','Kd8','Nc3','h6'],
            ['e4','e5','Nf3','f6','Nxe5','fxe5','Qh5+','g6','Qxe5+','Qe7','Qxh8','Nf6','Bc4','d6','O-O','Nbd7','d3','h6','Nc3','g5'],
            ['e4','e5','Nf3','f6','Nxe5','fxe5','Qh5+','Ke7','Qxe5+','Kf7','Bc4+','d5','Bxd5+','Kg6','Qg3+','Kh6','d4+','g5','h4','Kh5']
        ]
    };

    // openingKey -> { fenKey -> {uci, name, cat, depth} }
    let bookMaps = null;

    function ensureBook() {
        if (bookMaps) return bookMaps;
        if (typeof Chess === 'undefined') return null;
        bookMaps = {};
        for (const key of Object.keys(OPENING_LINES)) {
            const meta = OPENING_META[key];
            const map = bookMaps[key] = {};
            for (const line of OPENING_LINES[key]) {
                // запись для позиций, где ход цвета дебюта:
                const g2 = new Chess();
                let depth = 0;
                for (const san of line) {
                    depth++;
                    let mv = null;
                    if (g2.turn() === meta.color) {
                        // ключ: доска+очередь+рокировки, БЕЗ поля взятия на проходе —
                        // chess.com и chess.js записывают его по-разному после двойных ходов пешек
                        const fenKey = g2.fen().split(' ').slice(0, 3).join(' ');
                        try { mv = g2.move(san, { sloppy: true }); } catch (e) { mv = null; }
                        if (!mv) break;
                        const uci = mv.from + mv.to + (mv.promotion || '');
                        if (!map[fenKey]) map[fenKey] = { uci, name: meta.name, cat: meta.cat, depth };
                    } else {
                        try { mv = g2.move(san, { sloppy: true }); } catch (e) { mv = null; }
                        if (!mv) break;
                    }
                }
            }
        }
        return bookMaps;
    }

    const START_KEY = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq';
    const STYLE_PREF = {
        aggressive: ['aggressive', 'trap', 'classic', 'positional', 'mate'],
        defensive: ['positional', 'classic', 'trap', 'aggressive', 'mate'],
        gambit: ['trap', 'aggressive', 'mate', 'classic', 'positional'],
        positional: ['positional', 'classic', 'aggressive', 'trap', 'mate'],
        balanced: ['classic', 'positional', 'aggressive', 'trap', 'mate'],
        sharp: ['mate', 'trap', 'aggressive', 'classic', 'positional'],
        solid: ['positional', 'classic', 'trap', 'aggressive', 'mate'],
        human: ['classic', 'positional', 'aggressive', 'trap', 'mate'],
        hunter: ['trap', 'mate', 'aggressive', 'classic', 'positional'],
        brilliant: ['mate', 'trap', 'aggressive', 'classic', 'positional']
    };

    // на старте: подсветить оба первых хода и подписать по одному дебюту под стиль
    function pickStartBook(maps, key, uci) {
        const pref = STYLE_PREF[engineStyle] || STYLE_PREF.balanced;
        let best = null;
        for (const k of Object.keys(maps)) {
            const e = maps[k][key];
            if (!e || e.uci !== uci) continue;
            if (!best || pref.indexOf(e.cat) < pref.indexOf(best.cat)) best = e;
        }
        return best;
    }

    function startSuggestion(maps, key) {
        if (key !== START_KEY) return null;
        const e4 = pickStartBook(maps, key, 'e2e4');
        const d4 = pickStartBook(maps, key, 'd2d4');
        if (!e4 && !d4) return null;
        if (!e4 || !d4) {
            const only = e4 || d4;
            return { uci: only.uci, name: only.name, cat: only.cat, depth: 1 };
        }
        return {
            uci: e4.uci,
            ucis: ['e2e4', 'd2d4'],
            name: `e4: ${e4.name} · d4: ${d4.name}`,
            cat: e4.cat,
            depth: 1
        };
    }

    function getBookMove(fen) {
        if (openingChoice === 'none') return null;
        const maps = ensureBook();
        if (!maps) return null;
        // ключ без ep-поля — см. комментарий в ensureBook
        const key = fen.split(' ').slice(0, 3).join(' ');
        if (openingChoice === 'auto') {
            // стартовая позиция: сразу e4 и d4, без случайности
            const start = startSuggestion(maps, key);
            if (start) return start;
            // автовыбор: перебираем все книги и берём самый глубокий книжный ход
            // (глубже = дальше в теории, значит «стратегичнее» для текущей позиции)
            // при равной глубине — приоритет категории под выбранный стиль
            const pref = STYLE_PREF[engineStyle] || STYLE_PREF.balanced;
            let best = null;
            for (const k of Object.keys(maps)) {
                const e = maps[k][key];
                if (!e) continue;
                if (!best) { best = e; continue; }
                if (e.depth > best.depth) { best = e; continue; }
                if (e.depth === best.depth && pref.indexOf(e.cat) < pref.indexOf(best.cat)) best = e;
            }
            return best;
        }
        const e = maps[openingChoice] && maps[openingChoice][key];
        return e || null;
    }

    // все дебюты, которые имеют ход в этой позиции (без выбора по стилю)
    function getAllBookMoves(fen) {
        if (openingChoice === 'none') return [];
        const maps = ensureBook();
        if (!maps) return [];
        const key = fen.split(' ').slice(0, 3).join(' ');
        const byUci = new Map();
        for (const k of Object.keys(maps)) {
            const e = maps[k][key];
            if (!e) continue;
            if (!byUci.has(e.uci)) byUci.set(e.uci, { uci: e.uci, names: [], cat: e.cat });
            const rec = byUci.get(e.uci);
            if (rec.names.indexOf(e.name) < 0) rec.names.push(e.name);
        }
        return Array.from(byUci.values());
    }

    function isCaptureUci(move, fen) {
        const map = parseFenToBoard(fen);
        return !!map[move.slice(2, 4)];
    }

    const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    function materialBalance(fen) {
        const map = parseFenToBoard(fen || '');
        let balance = 0;
        for (const sq in map) {
            const p = map[sq];
            if (!p) continue;
            const v = PIECE_VALUE[p.toLowerCase()] || 0;
            balance += (p === p.toUpperCase()) ? v : -v;
        }
        return balance; // >0 — у белых перевес, <0 — у чёрных
    }
    // чекер материала: считает фигуры обеих сторон и определяет, хватает ли материала на мат
    function sideMaterialReport(fen, color) {
        const map = parseFenToBoard(fen || '');
        const white = color === 'w';
        const c = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
        for (const sq in map) {
            const p = map[sq];
            if (!p) continue;
            if ((p === p.toUpperCase()) !== white) continue;
            const k = p.toLowerCase();
            if (k in c) c[k]++;
        }
        const value = c.p * 100 + c.n * 320 + c.b * 330 + c.r * 500 + c.q * 900;
        const minors = c.n + c.b;
        const nonKing = c.p + minors + c.r + c.q;
        // классическая недостаточность: один конь/слон или только король
        const insufficient = nonKing === 0 || (nonKing === 1 && minors === 1 && c.p === 0);
        // K+Q / K+R против голого короля или одной лёгкой фигуры — уже матовая сеть
        const simpleMate = (c.q > 0 || c.r > 0) && c.p === 0 && minors <= 1;
        return { counts: c, value, insufficient, simpleMate };
    }
    function materialReport(fen) {
        const w = sideMaterialReport(fen, 'w');
        const b = sideMaterialReport(fen, 'b');
        return { w, b, balance: w.value - b.value };
    }
    function capturedValue(fen, uci) {
        const map = parseFenToBoard(fen || '');
        const p = map[(uci || '').slice(2, 4)];
        return p ? (PIECE_VALUE[p.toLowerCase()] || 0) : 0;
    }
    function moveGivesCheck(fen, uci) {
        if (!fen || !uci || typeof Chess === 'undefined') return false;
        try {
            const g = new Chess(fen);
            const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
            return !!m && g.in_check();
        } catch (e) { return false; }
    }

    // ход приводит ровно к пату (не мату): у соперника нет ходов и нет шаха
    function leadsToStalemate(fen, uci) {
        if (!fen || !uci || typeof Chess === 'undefined') return false;
        try {
            const g = new Chess(fen);
            const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
            if (!mv) return false;
            return g.in_stalemate();
        } catch (e) {
            return false;
        }
    }

    function findKingSquare(fen, color) {
        const map = parseFenToBoard(fen);
        const target = color === 'w' ? 'K' : 'k';
        for (const sq in map) if (map[sq] === target) return sq;
        return null;
    }

    // красное кольцо на короле, которому 100% мат; жёлтое — если просто шах
    function updateKingMark(fen, ev) {
        kingMark = null;
        if (!featKing || !fen) return;
        const side = fen.split(' ')[1];
        const other = side === 'w' ? 'b' : 'w';
        let doomed = null;
        if (ev && ev.isMate) {
            if (ev.mateIn > 0) doomed = other;        // мат ставим мы
            else if (ev.mateIn < 0) doomed = side;    // мат ставят нам
        }
        if (doomed) {
            const sq = findKingSquare(fen, doomed);
            if (sq) { kingMark = { sq, cls: 'hl-king-lost' }; return; }
        }
        if (typeof Chess !== 'undefined') {
            try {
                const g = new Chess(fen);
                if (g.in_check()) {
                    const sq = findKingSquare(fen, side);
                    if (sq) kingMark = { sq, cls: 'hl-king-check' };
                }
            } catch (e) {}
        }
    }

    // если движок уже считал ровно эту позицию — берём его оценку, иначе только шах
    function refreshKingMark(fen) {
        if (!fen) { kingMark = null; return; }
        const key = fen.split(' ').slice(0, 3).join(' ');
        updateKingMark(fen, (lastEngineEval && lastEngineFen === key) ? lastEngineEval : null);
    }

    // все ходы, которые СРАЗУ дают пат (у соперника нет ходов и нет шаха)
    function findStalemateMoves(fen) {
        if (!featStale || !fen || typeof Chess === 'undefined') return [];
        const out = [];
        try {
            const g = new Chess(fen);
            for (const mv of g.moves({ verbose: true })) {
                const g2 = new Chess(fen);
                const made = g2.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
                if (!made) continue;
                if (g2.in_stalemate()) {
                    const uci = mv.from + mv.to + (mv.promotion || '');
                    if (!out.includes(uci)) out.push(uci);
                }
            }
        } catch (e) {}
        return out;
    }

    function updateStaleRadar(fen) {
        staleRadarFen = fen || '';
        staleRadarMoves = findStalemateMoves(fen);
        return staleRadarMoves.length;
    }

    function staleSuffix(fen, shownMoves = []) {
        if (!featStale || !fen || staleRadarFen !== fen) return '';
        const extra = staleRadarMoves.filter(m => !shownMoves.includes(m));
        if (!extra.length) return '';
        return ` · ПАТ: ${extra.length}`;
    }

    // ── оценка ходов: Best / Great / Brilliant / Blunder ─────────
    function fenKeyOf(fen) {
        return (fen || '').split(' ').slice(0, 3).join(' ');
    }

    function evalToCp(ev) {
        if (!ev) return 0;
        if (ev.isMate) return (ev.mateIn > 0 ? 1 : -1) * (100000 - Math.abs(ev.mateIn) * 100);
        return ev.score || 0;
    }

    function sameMove(a, b) {
        return !!a && !!b && a.slice(0, 4) === b.slice(0, 4);
    }

    function evalDeltaFromLines(lines, uci) {
        if (!lines || !lines.length) return null;
        const found = lines.find(l => sameMove(l.move, uci));
        if (!found) return null;
        return evalToCp(found) - evalToCp(lines[0]);
    }

    // строгие пороги: оценка берётся из ТОГО ЖЕ поиска, что и лучший ход
    function classifyKnown(delta, isBest, isSacrifice, bestCp) {
        if (isSacrifice && delta >= -60 && bestCp > -300) return 'brilliant';
        if (isBest) return 'best';
        if (delta >= -25) return 'great';
        if (delta >= -60) return 'good';
        if (delta >= -120) return 'inaccuracy';
        if (delta >= -250) return 'mistake';
        return 'blunder';
    }

    // ход вне топ-5: оценка после поиска шумная, поэтому пороги мягче
    function classifyUnknown(delta, isSacrifice, bestCp) {
        if (isSacrifice && delta >= -60 && bestCp > -300) return 'brilliant';
        if (delta >= -80) return 'good';
        if (delta >= -180) return 'inaccuracy';
        if (delta >= -350) return 'mistake';
        return 'blunder';
    }

    function kindForKnownMove(lines, uci) {
        if (!lines || !lines.length) return 'good';
        if (sameMove(lines[0].move, uci)) return 'best';
        const delta = evalDeltaFromLines(lines, uci);
        if (delta === null) return 'good';
        return classifyKnown(delta, false, false, evalToCp(lines[0]));
    }

    // какой ход только что сыгран: сравниваем доску до и после
    function detectPlayedMove(prevFen, fen) {
        if (!prevFen || !fen) return null;
        try {
            const a = parseFenToBoard(prevFen);
            const b = parseFenToBoard(fen);
            const prevTurn = prevFen.split(' ')[1];
            const own = ch => prevTurn === 'w'
                ? !!ch && ch === ch.toUpperCase()
                : !!ch && ch === ch.toLowerCase();
            const changed = [];
            const all = new Set([...Object.keys(a), ...Object.keys(b)]);
            all.forEach(sq => { if ((a[sq] || '') !== (b[sq] || '')) changed.push(sq); });

            const fromCandidates = changed.filter(sq => own(a[sq]) && !own(b[sq]));
            const toCandidates = changed.filter(sq => own(b[sq]) && a[sq] !== b[sq]);
            if (!fromCandidates.length || !toCandidates.length) return null;

            let to = toCandidates[0];
            if (toCandidates.length > 1) {
                const king = prevTurn === 'w' ? 'K' : 'k';
                to = toCandidates.find(sq => b[sq] === king) || to;
            }
            const king = prevTurn === 'w' ? 'K' : 'k';
            const from = fromCandidates.find(sq => sq !== to && a[sq] === king)
                || fromCandidates.find(sq => sq !== to);
            if (!from) return null;

            let promo = '';
            const pawn = prevTurn === 'w' ? 'P' : 'p';
            if (a[from] === pawn && b[to] && b[to].toLowerCase() !== 'p') {
                promo = b[to].toLowerCase();
            }
            return { from, to, uci: from + to + promo };
        } catch (e) {
            return null;
        }
    }

    function computeNextCheckSqs(fen, ucis) {
        if (!featNextCheck || !fen || typeof Chess === 'undefined') return [];
        const out = [];
        for (const uci of ucis) {
            try {
                const g = new Chess(fen);
                const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
                if (!mv || !g.in_check()) continue;
                const sq = findKingSquare(g.fen(), g.turn());
                if (sq && !out.includes(sq)) out.push(sq);
            } catch (e) {}
        }
        return out;
    }
    // ── КОНЕЦ ДОБАВЛЕНИЯ v44.1 (часть 1) ──────────────────────────

    const PIECE_VALUES = { p: 1, n: 3.05, b: 3.33, r: 5.63, q: 9.5, k: 0 };

    const FAST_TRAP_DATABASE = {
        'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -': 'c6d4',
        'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': 'c4g8',
        'r1bqkb1r/ppp2ppp/2np1n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq -': 'f3e5',
        'r1bqk2r/pppp1ppp/2n2n2/4p3/1b2P3/2NP1N2/PPP2PPP/R1BQKB1R w KQkq -': 'f3e5',
        'rnbqk2r/ppp1bppp/4pn2/3p4/3PP3/2N2N2/PPP2PPP/R1BQKB1R w KQkq -': 'e4e5',
        'r1bqkb1r/pppp1ppp/2n5/4P3/1b6/2N2N2/PPP1PPPP/R1BQKB1R b KQkq -': 'g4e5'
    };

    const hideDefaultHighlightStyle = document.createElement('style');
    hideDefaultHighlightStyle.textContent = `
        chess-board .highlight, wc-chess-board .highlight {
            display: none !important;
            opacity: 0 !important;
        }
    `;
    (document.head || document.documentElement).appendChild(hideDefaultHighlightStyle);

    const overlayHost = document.createElement('div');
    overlayHost.id = 'app-root-' + Math.random().toString(36).substring(2, 9);
    overlayHost.dataset.theme = uiTheme;
    document.documentElement.appendChild(overlayHost);

    const shadow = overlayHost.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = `
        .status-box {
            position: fixed; bottom: 24px; right: 24px; padding: 12px 20px;
            background: rgba(16, 18, 24, 0.85);
            color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            font-size: 15px; font-weight: 600; letter-spacing: 0.5px;
            border-radius: 12px; z-index: 999999; pointer-events: none;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            transition: opacity 0.2s ease, transform 0.2s ease;
            display: flex; align-items: center; gap: 10px;
        }

        .piece-icon { font-size: 24px; line-height: 1; filter: drop-shadow(0 0 6px rgba(255,255,255,0.4)); }
        .move-text { font-weight: 500; font-size: 15px; color: #94a3b8; margin-left: 6px; }
        .arrow-sep { color: #475569; margin: 0 4px; font-weight: bold; }

        .highlight-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9998; }

        .hl-sq {
            position: absolute; width: 12.5%; height: 12.5%;
            box-sizing: border-box; border-radius: 6px;
            transition: all 0.2s ease;
        }

        .hl-std-from { border: 2px solid rgba(255, 255, 255, 0.6); background: rgba(255, 255, 255, 0.1); }
        .hl-std-to { border: 3px solid rgba(255, 255, 255, 0.9); background: rgba(255, 255, 255, 0.2); box-shadow: 0 0 12px rgba(255, 255, 255, 0.3); }

        .hl-brilliant-from { border: 2px solid rgba(0, 220, 255, 0.7); background: rgba(0, 220, 255, 0.1); }
        .hl-brilliant-to { border: 3px solid rgba(0, 220, 255, 1); background: rgba(0, 220, 255, 0.2); box-shadow: 0 0 12px rgba(0, 220, 255, 0.4); }

        .hl-trap-from { border: 2px solid rgba(255, 170, 0, 0.7); background: rgba(255, 170, 0, 0.1); }
        .hl-trap-to { border: 3px solid rgba(255, 170, 0, 1); background: rgba(255, 170, 0, 0.2); box-shadow: 0 0 12px rgba(255, 170, 0, 0.4); }

        .hl-stale-from { border: 2px solid rgba(255, 60, 60, 0.8); background: rgba(255, 0, 0, 0.12); }
        .hl-stale-to { border: 3px solid rgba(255, 40, 40, 1); background: rgba(255, 0, 0, 0.22); box-shadow: 0 0 12px rgba(255, 40, 40, 0.5); }

        @keyframes caKingPulse {
            0%, 100% { box-shadow: 0 0 6px 2px rgba(255, 40, 40, 0.85), inset 0 0 6px rgba(255, 40, 40, 0.45); }
            50% { box-shadow: 0 0 20px 7px rgba(255, 40, 40, 0.45), inset 0 0 12px rgba(255, 40, 40, 0.25); }
        }
        .hl-king-lost { border: 3px solid rgba(255, 40, 40, 0.95); border-radius: 8px; animation: caKingPulse 1.1s ease-in-out infinite; }
        .hl-king-check { border: 3px solid rgba(255, 200, 0, 0.95); border-radius: 8px; box-shadow: 0 0 14px rgba(255, 200, 0, 0.55); }

        @keyframes caStaleRadar {
            0%, 100% { opacity: 0.55; }
            50% { opacity: 1; }
        }
        .hl-radar-from { border: 2px dashed rgba(255, 90, 90, 0.85); background: rgba(255, 0, 0, 0.06); }
        .hl-radar-to { border: 3px solid rgba(255, 70, 70, 0.95); background: rgba(255, 0, 0, 0.15); box-shadow: 0 0 10px rgba(255, 50, 50, 0.45); animation: caStaleRadar 1.4s ease-in-out infinite; }
        .hl-radar-badge {
            position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
            width: 22px; height: 22px; border-radius: 50%; background: #ff4d4d; color: #000;
            font: 900 13px Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            box-shadow: 0 2px 6px rgba(0,0,0,0.5); z-index: 10000;
        }

        .quality-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 10001; }

        .hl-qbadge {
            position: absolute; top: -7px; right: -7px;
            min-width: 24px; height: 24px; padding: 0 3px; box-sizing: border-box;
            border-radius: 12px; display: flex; align-items: center; justify-content: center;
            font: 900 13px/1 Arial, sans-serif; color: #0b0f14;
            border: 2px solid rgba(0, 0, 0, 0.35);
            box-shadow: 0 3px 10px rgba(0, 0, 0, 0.65);
            z-index: 10002; white-space: nowrap;
        }
        .hl-qbadge.q-brilliant { background: #22d3ee; }
        .hl-qbadge.q-great { background: #58a6ff; }
        .hl-qbadge.q-best { background: #7ee787; }
        .hl-qbadge.q-good { background: #9ece6a; }
        .hl-qbadge.q-book { background: #f0a35e; font-size: 14px; }
        .hl-qbadge.q-inaccuracy { background: #f2cc60; }
        .hl-qbadge.q-mistake { background: #ff9e64; }
        .hl-qbadge.q-blunder { background: #ff5c5c; }
        .hl-qbadge.q-check { background: #3fb950; color: #04120a; }

        .hl-check-next { border: 3px solid rgba(70, 255, 130, 0.95); border-radius: 8px; background: rgba(0, 255, 100, 0.12); box-shadow: 0 0 14px rgba(0, 255, 100, 0.5); }

        /* ── карточка оценки и статистики ─────────────────────── */
        .insight-card {
            position: fixed; left: 24px; bottom: 24px; width: 232px;
            padding: 10px 12px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.85); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            border-radius: 12px; z-index: 999999; pointer-events: none;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            display: none; flex-direction: column; gap: 5px;
        }
        .insight-card.visible { display: flex; }
        .insight-head { display: flex; align-items: baseline; justify-content: space-between; }
        .insight-sub { font-size: 10px; letter-spacing: 1px; text-transform: uppercase; color: #64748b; font-weight: 700; }
        .insight-eval { font-size: 16px; font-weight: 800; letter-spacing: 0.5px; }
        .insight-graph { width: 100%; height: 40px; display: block; }
        .insight-stats { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; color: #64748b; }
        .insight-stats .q { color: #cbd5e1; }
        .insight-stats .q i { font-style: normal; font-weight: 800; }

        .insight-extra { display: flex; flex-wrap: wrap; gap: 5px 10px; font-size: 10px; color: #94a3b8; }
        .insight-extra span { white-space: nowrap; }
        .insight-movelog { display: flex; flex-wrap: wrap; gap: 3px; max-height: 40px; overflow: hidden; }
        .ml-chip { display: inline-flex; align-items: center; gap: 3px; padding: 1px 5px; border-radius: 6px; background: rgba(255,255,255,0.06); font-size: 10px; font-weight: 700; }
        .coord-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9997; }
        .coord {
            position: absolute; font: 800 11px/1 Arial, sans-serif;
            color: rgba(255,255,255,0.65); text-shadow: 0 1px 3px #000, 0 0 6px #000;
        }
        .coord-rank { left: 3px; transform: translateY(-50%); }
        .coord-file { bottom: 2px; transform: translateX(-50%); }

        /* ── баннер «зевок» ───────────────────────────────────── */
        .alert-banner {
            position: fixed; top: 11%; left: 50%;
            transform: translate(-50%, -12px) scale(0.95);
            display: flex; flex-direction: column; align-items: center; gap: 2px;
            padding: 10px 24px; border-radius: 12px;
            background: rgba(16, 18, 24, 0.92);
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            font-size: 15px; font-weight: 800; letter-spacing: 1px;
            border: 1px solid rgba(255, 255, 255, 0.15);
            opacity: 0; pointer-events: none; z-index: 1000002;
            transition: opacity 0.18s ease, transform 0.18s ease;
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        }
        .alert-banner.show { opacity: 1; transform: translate(-50%, 0) scale(1); }
        .alert-sub { font-size: 11px; font-weight: 600; letter-spacing: 0.5px; color: #94a3b8; text-transform: none; }

        /* ── лента прогноза партии (F1) ───────────────────────── */
        .future-ribbon {
            position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
            max-width: min(72vw, 760px); padding: 9px 12px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.88); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            border-radius: 12px; z-index: 1000000; pointer-events: none;
            border: 1px solid rgba(0, 220, 255, 0.25);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08);
            display: none; flex-direction: column; gap: 6px;
        }
        .future-ribbon.visible { display: flex; }
        .fr-title { font-size: 10px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase; color: #00d4ff; }
        .fr-moves { display: flex; flex-wrap: wrap; gap: 5px; max-height: 30vh; overflow-y: auto; padding-right: 2px; }
        .fr-moves::-webkit-scrollbar { width: 5px; }
        .fr-moves::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .fr-chip {
            display: inline-flex; align-items: center; gap: 5px;
            padding: 3px 8px 3px 3px; border-radius: 8px;
            background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.08);
            font-size: 12px; font-weight: 600; color: #cbd5e1; white-space: nowrap;
        }
        .fr-chip b {
            display: inline-flex; align-items: center; justify-content: center;
            min-width: 19px; height: 19px; padding: 0 3px; box-sizing: border-box;
            border-radius: 6px; font-size: 11px; font-weight: 900; color: #0b0f14;
        }
        .fr-chip.future { display: none; }
        .fr-chip.current { border-color: rgba(0, 220, 255, 0.7); background: rgba(0, 220, 255, 0.14); }
        .fr-end { font-size: 11px; font-weight: 700; letter-spacing: 0.5px; color: #fbbf24; }

        /* ── весёлые эффекты ──────────────────────────────────── */
        .confetti-canvas { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 1000003; }

        .mood-chip {
            position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
            display: none; align-items: center; gap: 8px; padding: 7px 16px;
            background: rgba(16, 18, 24, 0.85); border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif; z-index: 999999; pointer-events: none;
        }
        .mood-chip.visible { display: flex; }
        .mood-emoji { font-size: 22px; line-height: 1; }
        .mood-word { font-size: 12px; font-weight: 800; letter-spacing: 1px; color: #cbd5e1; }

        .chat-bubble {
            position: fixed; top: 18px; left: 24px; max-width: 280px;
            padding: 9px 14px; border-radius: 14px 14px 14px 4px;
            background: rgba(16, 18, 24, 0.92); color: #e2e8f0;
            border: 1px solid rgba(0, 220, 255, 0.3);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif; font-size: 13px; font-weight: 600;
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
            opacity: 0; transform: translateY(-8px); transition: opacity 0.2s ease, transform 0.2s ease;
            z-index: 1000002; pointer-events: none;
        }
        .chat-bubble.show { opacity: 1; transform: translateY(0); }
        .chat-bubble .cb-tag { display: block; font-size: 9px; letter-spacing: 1.5px; text-transform: uppercase; color: #00d4ff; margin-bottom: 2px; }

        .fx-flash { position: fixed; inset: 0; pointer-events: none; z-index: 1000004; opacity: 0; transition: opacity 0.5s ease; }
        .fx-flash.show { opacity: 1; transition: opacity 0.05s ease; }

        @keyframes caShake {
            0%, 100% { transform: translateX(0); }
            20% { transform: translateX(-6px); }
            40% { transform: translateX(6px); }
            60% { transform: translateX(-4px); }
            80% { transform: translateX(4px); }
        }
        .ca-shake { animation: caShake 0.4s ease; }
        .mood-chip.ca-shake { animation: caShake 0.4s ease; }

        /* ── радар пешек соперника ────────────────────────────── */
        .pawn-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9999; }
        .pawn-sq { position: absolute; width: 12.5%; height: 12.5%; box-sizing: border-box; }
        .pawn-danger {
            border: 3px solid rgba(255, 70, 70, 0.95); border-radius: 8px;
            background: rgba(255, 0, 0, 0.14); animation: caStaleRadar 1.2s ease-in-out infinite;
        }
        .pawn-dot { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); border-radius: 50%; }
        .pawn-cap .pawn-dot { width: 12px; height: 12px; background: rgba(255, 170, 0, 0.85); box-shadow: 0 0 8px rgba(255, 170, 0, 0.6); }
        .pawn-push .pawn-dot { width: 8px; height: 8px; background: rgba(120, 160, 255, 0.5); }
        .pawn-badge {
            position: absolute; top: -7px; right: -7px; min-width: 22px; height: 22px; padding: 0 3px;
            box-sizing: border-box; border-radius: 11px; background: #ff5c5c; color: #0b0f14;
            font: 900 14px/1 Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            border: 2px solid rgba(0, 0, 0, 0.35); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
        }
        .hang-sq {
            border: 3px solid rgba(232, 121, 249, 0.95); border-radius: 8px;
            background: rgba(232, 121, 249, 0.14); animation: caStaleRadar 1.2s ease-in-out infinite;
        }
        .hang-badge {
            position: absolute; top: -7px; right: -7px; min-width: 22px; height: 22px;
            box-sizing: border-box; border-radius: 11px; background: #e879f9; color: #1a041a;
            font: 900 14px/1 Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            border: 2px solid rgba(0, 0, 0, 0.35); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
        }
        .gift-sq {
            border: 3px solid rgba(0, 255, 136, 0.95); border-radius: 8px;
            background: rgba(0, 255, 136, 0.14); animation: caStaleRadar 1.2s ease-in-out infinite;
        }
        .gift-badge {
            position: absolute; top: -7px; right: -7px; min-width: 22px; height: 22px;
            box-sizing: border-box; border-radius: 11px; background: #00ff88; color: #04120a;
            font: 900 14px/1 Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            border: 2px solid rgba(0, 0, 0, 0.35); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
        }
        .book-ribbon {
            position: fixed; top: 6px; left: 50%; transform: translateX(-50%);
            max-width: min(72vw, 760px); padding: 9px 12px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.88); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
            border-radius: 12px; z-index: 999999; pointer-events: none;
            border: 1px solid rgba(240, 163, 94, 0.35);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
            display: none; flex-direction: column; gap: 6px;
        }
        .book-ribbon.visible { display: flex; }
        .book-ribbon .fr-title { color: #f0a35e; }
        .book-ribbon .fr-group { border-top: 1px solid rgba(255,255,255,0.08); padding-top: 5px; }
        .book-ribbon .fr-group:first-of-type { border-top: none; padding-top: 0; }
        .book-ribbon .fr-group > b { font-size: 11px; color: #e2e8f0; }
        .reply-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9999; }
        .hl-qbadge.q-only { background: #fbbf24; color: #1a1204; }

        /* ── счётчик форсированного мата ──────────────────────── */
        .mate-counter {
            position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
            display: none; align-items: center; gap: 10px; padding: 8px 18px;
            background: rgba(16, 18, 24, 0.92); border-radius: 12px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif; z-index: 1000005; pointer-events: none;
        }
        .mate-counter.visible { display: flex; }
        .mate-counter.win { border-color: rgba(0, 255, 136, 0.5); }
        .mate-counter.lose { border-color: rgba(255, 77, 77, 0.6); }
        .mate-num { font-size: 26px; font-weight: 900; line-height: 1; letter-spacing: -1px; }
        .mate-counter.win .mate-num { color: #00ff88; text-shadow: 0 0 14px rgba(0,255,136,0.5); }
        .mate-counter.lose .mate-num { color: #ff5c5c; text-shadow: 0 0 14px rgba(255,92,92,0.5); }
        .mate-txt { display: flex; flex-direction: column; }
        .mate-title { font-size: 13px; font-weight: 800; letter-spacing: 0.5px; }
        .mate-counter.win .mate-title { color: #00ff88; }
        .mate-counter.lose .mate-title { color: #ff5c5c; }
        .mate-sub { font-size: 10px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; color: #64748b; }
    `;
    shadow.appendChild(styleEl);

    // ── ДОБАВЛЕНО v44.1 (часть 2): меню выбора стиля и дебюта ────
    // стиль — в духе существующего статус-бокса, ничего не перекрашиваем
    const menuStyleEl = document.createElement('style');
    menuStyleEl.textContent = `
        .gear-btn {
            position: fixed; bottom: 84px; right: 24px;
            width: 34px; height: 34px; border-radius: 50%;
            background: rgba(16, 18, 24, 0.85); color: #94a3b8;
            display: flex; align-items: center; justify-content: center;
            font-size: 18px; cursor: pointer; z-index: 1000000;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            transition: transform 0.25s ease, color 0.2s ease;
            user-select: none;
        }
        .gear-btn:hover { color: #e2e8f0; transform: rotate(45deg); }
        .gear-btn.open { color: #00ff88; transform: rotate(45deg); }

        .menu-panel {
            position: fixed; bottom: 128px; right: 24px; width: 280px;
            background: rgba(16, 18, 24, 0.92); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            border-radius: 12px; z-index: 1000001; padding: 14px 16px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            display: none; flex-direction: column; gap: 10px;
            max-height: calc(100vh - 150px); overflow-y: auto;
        }
        .menu-panel::-webkit-scrollbar { width: 6px; }
        .menu-panel::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .menu-panel.visible { display: flex; }

        .menu-title { font-size: 13px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #94a3b8; }

        .menu-row label { display: block; font-size: 11px; color: #64748b; margin-bottom: 4px; letter-spacing: 0.5px; }
        .menu-row select {
            width: 100%; padding: 6px 8px; border-radius: 8px;
            background: rgba(255, 255, 255, 0.06); color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.12);
            font-family: inherit; font-size: 13px; outline: none; cursor: pointer;
        }
        .menu-row select:focus { border-color: rgba(0, 255, 136, 0.4); }
        .engine-settings { display: flex; gap: 6px; }
        .engine-settings select, .engine-settings input {
            padding: 6px 8px; border-radius: 8px;
            background: rgba(255, 255, 255, 0.06); color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.12);
            font-family: inherit; font-size: 13px; outline: none; cursor: pointer;
        }
        .engine-settings label { font-size: 11px; color: #94a3b8; display: flex; align-items: center; gap: 5px; }
        .engine-settings input { width: 84px; cursor: text; }
        .engine-custom { display: none; flex-direction: column; gap: 5px; margin-top: 6px; }
        .engine-custom.visible { display: flex; }
        .engine-custom label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; color: #94a3b8; }
        .engine-custom input {
            width: 92px; padding: 5px 6px; border-radius: 7px; outline: none;
            background: rgba(255, 255, 255, 0.06); color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.12); font-family: inherit; font-size: 12px;
        }

        .menu-hint { font-size: 11px; color: #475569; line-height: 1.6; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 8px; }

        .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
        .tab {
            padding: 5px 10px; border-radius: 8px; cursor: pointer;
            font-size: 12px; color: #94a3b8; user-select: none;
            background: rgba(255, 255, 255, 0.06);
            border: 1px solid rgba(255, 255, 255, 0.12);
            transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
        }
        .tab:hover { color: #e2e8f0; border-color: rgba(255, 255, 255, 0.25); }
        .tab.active { color: #00ff88; border-color: rgba(0, 255, 136, 0.5); background: rgba(0, 255, 136, 0.1); }
        .tab-preset { flex-basis: 100%; text-align: center; font-weight: 700; letter-spacing: 0.5px; border-color: rgba(0, 220, 255, 0.3); }
        .tab-preset.active { color: #00d4ff; border-color: rgba(0, 220, 255, 0.6); background: rgba(0, 220, 255, 0.1); }

        /* ── v69: пресеты игры и меню ───────────────────────────── */
        .preset-list { display: flex; flex-direction: column; gap: 4px; max-height: 156px; overflow-y: auto; padding-right: 2px; }
        .preset-list::-webkit-scrollbar { width: 6px; }
        .preset-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .ps-item {
            display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 8px;
            cursor: pointer; font-size: 12px; color: #cbd5e1; background: rgba(255,255,255,0.04);
            border: 1px solid transparent;
        }
        .ps-item:hover { background: rgba(255,255,255,0.08); }
        .ps-item.active { color: #00ff88; border-color: rgba(0,255,136,0.45); background: rgba(0,255,136,0.08); }
        .ps-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ps-tag { font-size: 9px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; }
        .ps-item.active .ps-tag { color: #00b368; }
        .ps-icon { width: 18px; flex: none; text-align: center; font-size: 11px; opacity: 0.45; cursor: pointer; }
        .ps-icon:hover { opacity: 1; color: #00ff88; }
        .ps-icon.del:hover { color: #ff6b6b; }
        .preset-add { margin-top: 4px; text-align: center; border-style: dashed; font-size: 11px; }
        .preset-quick { display: flex; gap: 6px; margin-top: 6px; }
        .preset-quick .tab { flex: 1; text-align: center; font-size: 11px; }
        .ui-controls { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 10px; }
        .ui-controls label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 10px; color: #94a3b8; }
        .ui-controls input[type="color"] { width: 34px; height: 22px; padding: 0; border: 1px solid rgba(255,255,255,0.15); border-radius: 5px; background: none; cursor: pointer; }
        .ui-controls input[type="range"] { width: 92px; cursor: pointer; }
        .ui-controls input[type="checkbox"] { cursor: pointer; }
        .preset-modal {
            position: fixed; inset: 0; display: none; align-items: center; justify-content: center;
            background: rgba(0,0,0,0.72); z-index: 1000013; pointer-events: auto;
        }
        .preset-modal.visible { display: flex; }
        .preset-card {
            width: min(92vw, 540px); max-height: 86vh; overflow-y: auto; box-sizing: border-box;
            padding: 18px; border-radius: 14px; background: rgba(16,18,24,0.97); color: #e2e8f0;
            border: 1px solid rgba(255,255,255,0.15); box-shadow: 0 16px 48px rgba(0,0,0,0.75);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
        }
        .preset-title { font-size: 15px; font-weight: 800; margin-bottom: 4px; }
        .preset-sub { font-size: 11px; color: #94a3b8; margin-bottom: 12px; }
        .preset-section { font-size: 11px; color: #00d4ff; margin: 10px 0 6px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 7px; }
        .preset-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
        .preset-field { display: flex; flex-direction: column; gap: 3px; font-size: 10px; color: #94a3b8; }
        .preset-field input, .preset-field select {
            width: 100%; box-sizing: border-box; padding: 5px 6px; border-radius: 7px; outline: none;
            background: rgba(255,255,255,0.06); color: #e2e8f0; font-family: inherit; font-size: 12px;
            border: 1px solid rgba(255,255,255,0.12);
        }
        .preset-flags { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; }
        .preset-flags label { display: flex; align-items: center; gap: 5px; font-size: 10px; color: #cbd5e1; }
        .preset-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 14px; }
        .preset-btn {
            padding: 7px 13px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 700;
            color: #e2e8f0; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15);
        }
        .preset-btn.save { background: #00ff88; color: #04120a; border-color: #00ff88; }
        .preset-btn.del { background: rgba(255,77,77,0.15); color: #ff8a8a; border-color: rgba(255,77,77,0.5); }
        .preset-btn:hover { filter: brightness(1.12); }

        .opening-list { display: flex; flex-direction: column; gap: 4px; max-height: 190px; overflow-y: auto; padding-right: 2px; }
        .opening-list::-webkit-scrollbar { width: 6px; }
        .opening-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .op-item {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            padding: 6px 9px; border-radius: 8px; cursor: pointer; font-size: 12px;
            color: #cbd5e1; background: rgba(255, 255, 255, 0.04);
            border: 1px solid transparent;
        }
        .op-item:hover { background: rgba(255, 255, 255, 0.08); }
        .op-item.active { color: #00ff88; border-color: rgba(0, 255, 136, 0.45); background: rgba(0, 255, 136, 0.08); }
        .op-badge { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; }
        .op-item.active .op-badge { color: #00b368; }

        /* ── диалог подтверждения нового раунда ─────────────────── */
        .round-modal {
            position: fixed; inset: 0; display: none;
            align-items: center; justify-content: center;
            background: rgba(0, 0, 0, 0.72); z-index: 1000012; pointer-events: auto;
        }
        .round-modal.visible { display: flex; }
        .round-card {
            width: min(92vw, 420px); padding: 22px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.96); color: #e2e8f0; text-align: center;
            border-radius: 14px; border: 1px solid rgba(255, 255, 255, 0.15);
            box-shadow: 0 16px 48px rgba(0, 0, 0, 0.75);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
        }
        .round-title { font-size: 16px; font-weight: 800; margin-bottom: 8px; }
        .round-sub { font-size: 13px; color: #94a3b8; margin-bottom: 18px; line-height: 1.5; }
        .round-actions { display: flex; gap: 10px; justify-content: center; }
        .round-btn {
            padding: 9px 16px; border-radius: 9px; cursor: pointer; user-select: none;
            font-size: 13px; font-weight: 700; color: #e2e8f0;
            background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.15);
        }
        .round-btn.yes { background: #00ff88; color: #04120a; border-color: #00ff88; }
        .round-btn.no { background: rgba(255, 77, 77, 0.15); border-color: rgba(255, 77, 77, 0.5); color: #ff8a8a; }
        .round-btn:hover { filter: brightness(1.15); }

        /* ── кастомные токены оформления (пресеты меню) ─────────── */
        :host {
            --ca-accent: #00ff88;
            --ca-accent-rgb: 0, 255, 136;
            --ca-accent-2: #00d4ff;
            --ca-danger: #ff5c5c;
            --ca-bg: #101218;
            --ca-bg-rgb: 16, 18, 24;
            --ca-alpha: 0.92;
            --ca-text: #e2e8f0;
            --ca-muted: #94a3b8;
            --ca-border: rgba(255,255,255,0.12);
            --ca-radius: 12px;
            --ca-radius-sm: 8px;
            --ca-blur: 12px;
            --ca-glow: 0 8px 32px rgba(0,0,0,0.6);
            --ca-font: 1;
        }
        .menu-panel {
            background: rgba(var(--ca-bg-rgb), var(--ca-alpha)) !important;
            color: var(--ca-text) !important;
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius) !important;
            backdrop-filter: blur(var(--ca-blur)) !important;
            -webkit-backdrop-filter: blur(var(--ca-blur)) !important;
            box-shadow: var(--ca-glow), inset 0 1px 0 rgba(255,255,255,0.08) !important;
            font-size: calc(12px * var(--ca-font));
        }
        .gear-btn {
            background: rgba(var(--ca-bg-rgb), 0.85) !important;
            color: var(--ca-muted) !important;
            border-color: var(--ca-border) !important;
            box-shadow: var(--ca-glow) !important;
        }
        .gear-btn.open, .gear-btn:hover { color: var(--ca-accent) !important; }
        .menu-title { color: var(--ca-accent-2) !important; }
        .menu-row label, .menu-hint { color: var(--ca-muted) !important; }
        .tab {
            color: var(--ca-muted) !important;
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius-sm) !important;
        }
        .tab:hover { color: var(--ca-text) !important; border-color: var(--ca-accent-2) !important; }
        .tab.active {
            color: var(--ca-accent) !important;
            border-color: var(--ca-accent) !important;
            background: rgba(var(--ca-accent-rgb), 0.12) !important;
        }
        .op-item, .ps-item {
            border-radius: var(--ca-radius-sm) !important;
            border-color: transparent !important;
        }
        .op-item.active, .ps-item.active {
            color: var(--ca-accent) !important;
            border-color: var(--ca-accent) !important;
            background: rgba(var(--ca-accent-rgb), 0.1) !important;
        }
        .preset-card, .round-card {
            background: rgba(var(--ca-bg-rgb), 0.97) !important;
            color: var(--ca-text) !important;
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius) !important;
        }
        .preset-section { color: var(--ca-accent-2) !important; }
        .preset-btn.save, .round-btn.yes {
            background: var(--ca-accent) !important;
            color: #04120a !important;
            border-color: var(--ca-accent) !important;
        }
        .preset-btn.del, .round-btn.no {
            background: rgba(var(--ca-danger-rgb, 255, 92, 92), 0.15) !important;
            color: var(--ca-danger) !important;
            border-color: var(--ca-danger) !important;
        }
        .preset-field input, .preset-field select, .engine-settings input, .engine-settings select {
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius-sm) !important;
            color: var(--ca-text) !important;
        }
        :host([data-ui-compact="1"]) .menu-panel { gap: 6px; padding: 10px 12px; }
        :host([data-ui-compact="1"]) .tab { padding: 3px 7px; font-size: 11px; }
        :host([data-ui-compact="1"]) .op-item, :host([data-ui-compact="1"]) .ps-item { padding: 4px 7px; }
        :host([data-ui-motion="0"]) .menu-panel *, :host([data-ui-motion="0"]) .preset-modal * {
            transition: none !important; animation: none !important;
        }
        @media (prefers-reduced-motion: reduce) {
            .menu-panel *, .preset-modal * { transition: none !important; animation: none !important; }
        }
    `;
    shadow.appendChild(menuStyleEl);

    // ── темы интерфейса: переопределения через :host([data-theme]) ──
    const themeStyleEl = document.createElement('style');
    themeStyleEl.textContent = `
        :host([data-theme="midnight"]) .status-box,
        :host([data-theme="midnight"]) .menu-panel,
        :host([data-theme="midnight"]) .gear-btn,
        :host([data-theme="midnight"]) .insight-card,
        :host([data-theme="midnight"]) .alert-banner,
        :host([data-theme="midnight"]) .future-ribbon,
        :host([data-theme="midnight"]) .book-ribbon,
        :host([data-theme="midnight"]) .mood-chip,
        :host([data-theme="midnight"]) .mate-counter,
        :host([data-theme="midnight"]) .chat-bubble {
            background: rgba(10, 16, 40, 0.92); border-color: rgba(96, 165, 250, 0.35);
            color: #dbeafe; box-shadow: 0 8px 32px rgba(0,0,0,0.7), inset 0 1px 0 rgba(147,197,253,0.12);
        }
        :host([data-theme="midnight"]) .menu-title, :host([data-theme="midnight"]) .insight-sub,
        :host([data-theme="midnight"]) .mate-sub, :host([data-theme="midnight"]) .cb-tag,
        :host([data-theme="midnight"]) .fr-title { color: #60a5fa; }
        :host([data-theme="midnight"]) .move-text, :host([data-theme="midnight"]) .menu-hint { color: #93c5fd; }
        :host([data-theme="midnight"]) .menu-row label { color: #94a3b8; }
        :host([data-theme="midnight"]) .tab, :host([data-theme="midnight"]) .op-item,
        :host([data-theme="midnight"]) .menu-row select { background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.22); color: #dbeafe; }
        :host([data-theme="midnight"]) .tab.active, :host([data-theme="midnight"]) .op-item.active,
        :host([data-theme="midnight"]) .tab-preset.active { color: #60a5fa; border-color: rgba(96,165,250,0.6); background: rgba(96,165,250,0.16); }

        :host([data-theme="light"]) .status-box,
        :host([data-theme="light"]) .menu-panel,
        :host([data-theme="light"]) .gear-btn,
        :host([data-theme="light"]) .insight-card,
        :host([data-theme="light"]) .alert-banner,
        :host([data-theme="light"]) .future-ribbon,
        :host([data-theme="light"]) .book-ribbon,
        :host([data-theme="light"]) .mood-chip,
        :host([data-theme="light"]) .mate-counter,
        :host([data-theme="light"]) .chat-bubble {
            background: rgba(255, 255, 255, 0.94); border-color: rgba(15, 23, 42, 0.18);
            color: #0f172a; box-shadow: 0 8px 32px rgba(15,23,42,0.18), inset 0 1px 0 rgba(255,255,255,0.9);
        }
        :host([data-theme="light"]) .menu-title, :host([data-theme="light"]) .insight-sub,
        :host([data-theme="light"]) .mate-sub, :host([data-theme="light"]) .cb-tag,
        :host([data-theme="light"]) .fr-title, :host([data-theme="light"]) .move-text,
        :host([data-theme="light"]) .menu-hint, :host([data-theme="light"]) .menu-row label,
        :host([data-theme="light"]) .insight-stats { color: #475569; }
        :host([data-theme="light"]) .tab, :host([data-theme="light"]) .op-item,
        :host([data-theme="light"]) .menu-row select { background: rgba(15,23,42,0.05); border-color: rgba(15,23,42,0.16); color: #0f172a; }
        :host([data-theme="light"]) .tab.active, :host([data-theme="light"]) .op-item.active,
        :host([data-theme="light"]) .tab-preset.active { color: #059669; border-color: rgba(5,150,105,0.6); background: rgba(5,150,105,0.12); }

        :host([data-theme="neon"]) .status-box,
        :host([data-theme="neon"]) .menu-panel,
        :host([data-theme="neon"]) .gear-btn,
        :host([data-theme="neon"]) .insight-card,
        :host([data-theme="neon"]) .alert-banner,
        :host([data-theme="neon"]) .future-ribbon,
        :host([data-theme="neon"]) .book-ribbon,
        :host([data-theme="neon"]) .mood-chip,
        :host([data-theme="neon"]) .mate-counter,
        :host([data-theme="neon"]) .chat-bubble {
            background: rgba(4, 8, 10, 0.94); border-color: rgba(0, 255, 136, 0.45);
            color: #d1fae5; box-shadow: 0 0 24px rgba(0,255,136,0.18), inset 0 1px 0 rgba(0,255,136,0.12);
        }
        :host([data-theme="neon"]) .menu-title, :host([data-theme="neon"]) .insight-sub,
        :host([data-theme="neon"]) .mate-sub, :host([data-theme="neon"]) .cb-tag,
        :host([data-theme="neon"]) .fr-title { color: #00ff88; }
        :host([data-theme="neon"]) .tab.active, :host([data-theme="neon"]) .op-item.active,
        :host([data-theme="neon"]) .tab-preset.active { color: #00ff88; border-color: rgba(0,255,136,0.7); background: rgba(0,255,136,0.14); }

        :host([data-theme="solar"]) .status-box,
        :host([data-theme="solar"]) .menu-panel,
        :host([data-theme="solar"]) .gear-btn,
        :host([data-theme="solar"]) .insight-card,
        :host([data-theme="solar"]) .alert-banner,
        :host([data-theme="solar"]) .future-ribbon,
        :host([data-theme="solar"]) .book-ribbon,
        :host([data-theme="solar"]) .mood-chip,
        :host([data-theme="solar"]) .mate-counter,
        :host([data-theme="solar"]) .chat-bubble {
            background: rgba(36, 24, 14, 0.93); border-color: rgba(251, 191, 36, 0.38);
            color: #fef3c7; box-shadow: 0 8px 32px rgba(0,0,0,0.65), inset 0 1px 0 rgba(251,191,36,0.12);
        }
        :host([data-theme="solar"]) .menu-title, :host([data-theme="solar"]) .insight-sub,
        :host([data-theme="solar"]) .mate-sub, :host([data-theme="solar"]) .cb-tag,
        :host([data-theme="solar"]) .fr-title { color: #fbbf24; }
        :host([data-theme="solar"]) .tab.active, :host([data-theme="solar"]) .op-item.active,
        :host([data-theme="solar"]) .tab-preset.active { color: #fbbf24; border-color: rgba(251,191,36,0.7); background: rgba(251,191,36,0.14); }

        /* ── МОНОХРОМ: каждый цвет строго R=G=B ─────────────────── */
        :host([data-theme="mono"]) * {
            font-family: 'IBM Plex Sans', 'Segoe UI', Arial, sans-serif !important;
        }
        :host([data-theme="mono"]) .status-box,
        :host([data-theme="mono"]) .menu-panel,
        :host([data-theme="mono"]) .gear-btn,
        :host([data-theme="mono"]) .insight-card,
        :host([data-theme="mono"]) .alert-banner,
        :host([data-theme="mono"]) .future-ribbon,
        :host([data-theme="mono"]) .book-ribbon,
        :host([data-theme="mono"]) .mood-chip,
        :host([data-theme="mono"]) .mate-counter,
        :host([data-theme="mono"]) .chat-bubble {
            background: rgba(16,16,16,0.94) !important;
            border-color: rgba(127,127,127,0.45) !important;
            color: #f2f2f2 !important;
            box-shadow: 0 8px 32px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.08) !important;
        }
        :host([data-theme="mono"]) .menu-title,
        :host([data-theme="mono"]) .insight-sub,
        :host([data-theme="mono"]) .mate-sub,
        :host([data-theme="mono"]) .cb-tag,
        :host([data-theme="mono"]) .fr-title,
        :host([data-theme="mono"]) .move-text,
        :host([data-theme="mono"]) .menu-hint,
        :host([data-theme="mono"]) .menu-row label { color: #adadad !important; }
        :host([data-theme="mono"]) .tab,
        :host([data-theme="mono"]) .op-item,
        :host([data-theme="mono"]) .menu-row select,
        :host([data-theme="mono"]) .engine-custom input {
            background: rgba(255,255,255,0.05) !important;
            border-color: rgba(180,180,180,0.25) !important;
            color: #e6e6e6 !important;
        }
        :host([data-theme="mono"]) .tab.active,
        :host([data-theme="mono"]) .op-item.active,
        :host([data-theme="mono"]) .tab-preset.active {
            color: #ffffff !important;
            border-color: rgba(255,255,255,0.75) !important;
            background: rgba(255,255,255,0.13) !important;
        }
        :host([data-theme="mono"]) .insight-eval,
        :host([data-theme="mono"]) .mate-num,
        :host([data-theme="mono"]) .fr-chip b,
        :host([data-theme="mono"]) .pawn-badge,
        :host([data-theme="mono"]) .hang-badge,
        :host([data-theme="mono"]) .gift-badge,
        :host([data-theme="mono"]) .hl-radar-badge,
        :host([data-theme="mono"]) .coord,
        :host([data-theme="mono"]) .insight-extra,
        :host([data-theme="mono"]) .insight-movelog,
        :host([data-theme="mono"]) .ml-chip {
            font-family: 'JetBrains Mono', 'Consolas', monospace !important;
        }
        :host([data-theme="mono"]) .hl-qbadge,
        :host([data-theme="mono"]) .pawn-badge,
        :host([data-theme="mono"]) .hang-badge,
        :host([data-theme="mono"]) .gift-badge,
        :host([data-theme="mono"]) .hl-radar-badge {
            background: #d9d9d9 !important; color: #0a0a0a !important;
            border-color: rgba(0,0,0,0.45) !important;
        }
        :host([data-theme="mono"]) .q-brilliant,
        :host([data-theme="mono"]) .q-great,
        :host([data-theme="mono"]) .q-best,
        :host([data-theme="mono"]) .q-good,
        :host([data-theme="mono"]) .q-book,
        :host([data-theme="mono"]) .q-inaccuracy,
        :host([data-theme="mono"]) .q-mistake,
        :host([data-theme="mono"]) .q-blunder,
        :host([data-theme="mono"]) .q-check,
        :host([data-theme="mono"]) .q-only { background: #d9d9d9 !important; color: #0a0a0a !important; }
        :host([data-theme="mono"]) .pawn-danger,
        :host([data-theme="mono"]) .hang-sq,
        :host([data-theme="mono"]) .gift-sq,
        :host([data-theme="mono"]) .hl-check-next {
            border-color: rgba(230,230,230,0.9) !important;
            background: rgba(200,200,200,0.12) !important;
        }
        :host([data-theme="mono"]) .mate-counter.win .mate-num,
        :host([data-theme="mono"]) .mate-counter.win .mate-title { color: #ffffff !important; text-shadow: none !important; }
        :host([data-theme="mono"]) .mate-counter.lose .mate-num,
        :host([data-theme="mono"]) .mate-counter.lose .mate-title { color: #9a9a9a !important; text-shadow: none !important; }
        :host([data-theme="mono"]) .fr-chip.future { display: none; }
    `;
    shadow.appendChild(themeStyleEl);

    const gearBtn = document.createElement('div');
    gearBtn.className = 'gear-btn';
    gearBtn.textContent = '⚙';
    gearBtn.title = 'Меню (O)';
    shadow.appendChild(gearBtn);

    const menuPanel = document.createElement('div');
    menuPanel.className = 'menu-panel';
    menuPanel.innerHTML = `
        <div class="menu-title">♟ Chess Assist · v69.0</div>
        <div class="menu-row">
            <label>Стиль движка</label>
            <div class="tabs" id="ca-style-tabs">
                <div class="tab" data-v="balanced">⚖ Баланс</div>
                <div class="tab" data-v="defensive">🛡 Оборона</div>
                <div class="tab" data-v="aggressive">⚔ Атака</div>
                <div class="tab" data-v="gambit">🎲 Гамбит</div>
                <div class="tab" data-v="positional">🧱 Позиция</div>
                <div class="tab" data-v="sharp">🔥 Острый</div>
                <div class="tab" data-v="solid">🪨 Крепкий</div>
                <div class="tab" data-v="human">🙂 Человечный</div>
                <div class="tab" data-v="hunter">🎯 Охотник</div>
                <div class="tab" data-v="brilliant">💎 Бриллиант</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Режим стиля</label>
            <div class="tabs" id="ca-style-mode-tabs">
                <div class="tab" data-v="algorithm">🧠 Алгоритм</div>
                <div class="tab" data-v="contempt">📈 Contempt</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Пресеты игры (стиль, темп, задержки)</label>
            <div class="preset-list" id="ca-game-presets"></div>
            <div class="tab preset-add" id="ca-game-preset-add">+ новый пресет игры</div>
        </div>
        <div class="menu-row">
            <label>Пресеты меню (фишки и бинды)</label>
            <div class="preset-list" id="ca-menu-presets"></div>
            <div class="tab preset-add" id="ca-menu-preset-add">+ новый пресет меню</div>
            <div class="tab preset-add" id="ca-presets-json">⇅ экспорт / импорт JSON</div>
            <div class="preset-quick">
                <div class="tab" id="ca-preset-toggle-menu">O — меню</div>
                <div class="tab" id="ca-preset-hide-all">[ — скрыть всё</div>
                <div class="tab" id="ca-preset-auto-j">] — авто-J</div>
                <div class="tab" id="ca-preset-auto-move">M — авто-ход</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Оформление меню (цвета и ощущения)</label>
            <div class="ui-controls">
                <label>акцент <input type="color" id="ca-ui-accent"></label>
                <label>2-й акцент <input type="color" id="ca-ui-accent2"></label>
                <label>опасное <input type="color" id="ca-ui-danger"></label>
                <label>фон <input type="color" id="ca-ui-bg"></label>
                <label>текст <input type="color" id="ca-ui-text"></label>
                <label>приглушённый <input type="color" id="ca-ui-muted"></label>
                <label>прозрачность <input type="range" id="ca-ui-alpha" min="0.4" max="1" step="0.02"></label>
                <label>скругление <input type="range" id="ca-ui-radius" min="4" max="20" step="1"></label>
                <label>блюр <input type="range" id="ca-ui-blur" min="0" max="24" step="1"></label>
                <label>масштаб <input type="range" id="ca-ui-font" min="0.9" max="1.15" step="0.05"></label>
                <label><input type="checkbox" id="ca-ui-glow"> свечение</label>
                <label><input type="checkbox" id="ca-ui-compact"> компактно</label>
                <label><input type="checkbox" id="ca-ui-motion"> анимации</label>
                <label><input type="checkbox" id="ca-ui-stealth"> полное скрытие</label>
            </div>
        </div>
        <div class="menu-row">
            <label>Управление алгоритмом</label>
            <div class="ui-controls">
                <label>temperature <input type="range" id="ca-style-temp" min="0" max="100" step="5"></label>
                <label>агрессия <input type="range" id="ca-style-aggro" min="0" max="100" step="5"></label>
                <label>бюджет жертвы, cp <input type="number" id="ca-style-sac" min="0" max="900" step="10"></label>
            </div>
            <div class="preset-list" id="ca-alg-presets"></div>
            <div class="tab preset-add" id="ca-alg-preset-add">+ новый пресет алгоритма</div>
        </div>
        <div class="menu-row">
            <label>Темп</label>
            <div class="tabs" id="ca-tempo-tabs">
                <div class="tab" data-v="normal">🕒 Обычный</div>
                <div class="tab" data-v="blitz">⚡ Blitz · 0 мс</div>
                <div class="tab" data-v="bullet">🔥 Bullet · 0–100 мс</div>
                <div class="tab" data-v="slow">🐢 Slow · 9 с</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Сторона</label>
            <div class="tabs" id="ca-side-tabs">
                <div class="tab" data-v="w">Белые</div>
                <div class="tab" data-v="b">Чёрные</div>
                <div class="tab" data-v="auto">Авто</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Категория</label>
            <div class="tabs" id="ca-cat-tabs">
                <div class="tab" data-v="all">Все</div>
                <div class="tab" data-v="aggressive">Агрессивный</div>
                <div class="tab" data-v="trap">Ловушка</div>
                <div class="tab" data-v="mate">Мат</div>
                <div class="tab" data-v="classic">Классика</div>
                <div class="tab" data-v="positional">Позиция</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Дебют / защита (для J)</label>
            <div class="opening-list" id="ca-opening-list"></div>
        </div>
        <div class="menu-row">
            <label>Источник движка</label>
            <select id="ca-engine-src">
                <option value="github">GitHub (основной)</option>
                <option value="nnue">NNUE WASM (jsDelivr, эксперимент)</option>
                <option value="local">Локальный wasm (C:/Users/Admin/Downloads/test, резерв)</option>
            </select>
        </div>
        <div class="menu-row">
            <label>Тема интерфейса</label>
            <select id="ca-theme"></select>
        </div>
        <div class="menu-row">
            <label>Движок: время J / глубина / память</label>
            <div class="engine-settings">
                <select id="ca-time"></select>
                <select id="ca-depth"></select>
                <select id="ca-hash"></select>
            </div>
            <div class="engine-custom">
                <label>своё время, мс: <input type="number" id="ca-time-custom" min="100" max="120000" step="100"></label>
                <label>своя глубина: <input type="number" id="ca-depth-custom" min="4" max="500" step="1"></label>
            </div>
        </div>
        <div class="menu-row">
            <label>Фишки · полезные</label>
            <div class="tabs" id="ca-feature-tabs">
                <div class="tab" data-v="combo">🧠 комбо</div>
                <div class="tab" data-v="king">👑 король</div>
                <div class="tab" data-v="stale">½ пат-радар</div>
                <div class="tab" data-v="eval">📊 оценка</div>
                <div class="tab" data-v="rating">★ ходы</div>
                <div class="tab" data-v="check">+ шах</div>
                <div class="tab" data-v="graph">📈 график</div>
                <div class="tab" data-v="alerts">🚨 зевки</div>
                <div class="tab" data-v="reply">↩ ответ (R)</div>
                <div class="tab" data-v="only">★ единственный (Y)</div>
                <div class="tab" data-v="autoj">🤖 авто-J</div>
                <div class="tab" data-v="cache">💾 кэш позиций</div>
                <div class="tab" data-v="bookline">📖 линия дебюта</div>
                <div class="tab" data-v="bookall">📚 все дебюты на ход</div>
                <div class="tab tab-preset" data-v="classic">🔒 только классика: J K F1 F2 F3 [ O</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Радары</label>
            <div class="tabs" id="ca-radar-tabs">
                <div class="tab" data-v="pawn">♟ пешки</div>
                <div class="tab" data-v="threat">🎯 угрозы (T)</div>
                <div class="tab" data-v="hang">⚠️ висящие (H)</div>
                <div class="tab" data-v="gifts">🎁 подарки (G)</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Утилиты</label>
            <div class="tabs" id="ca-util-tabs">
                <div class="tab" data-v="repeat">♻️ повтор позиции</div>
                <div class="tab" data-v="clock">⏱ таймер хода</div>
                <div class="tab" data-v="material">⚖ материал</div>
                <div class="tab" data-v="random">🎲 непредсказуемость</div>
                <div class="tab" data-v="coords">📍 координаты</div>
                <div class="tab" data-v="pawnstruct">🧱 структура пешек</div>
                <div class="tab" data-v="fastrating">⚡ быстрая оценка</div>
                <div class="tab" data-v="movelog">📋 лента ходов</div>
                <div class="tab" data-v="rumble">⚔️ борьба крутяк</div>
                <div class="tab" data-v="roundask">🔁 подтверждать новый раунд</div>
                <div class="tab" data-v="automove">🤖 авто-ход (играть за меня)</div>
                <div class="tab" data-v="hiddenrun">🙈 авто-J / авто-ход при скрытом меню</div>
                <div class="tab" data-v="matehunt">♜ глубокий поиск мата</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Задержка авто-хода, с</label>
            <div class="engine-settings">
                <label>от <input type="number" id="ca-auto-delay-a" min="0" max="30" step="0.1"></label>
                <label>до <input type="number" id="ca-auto-delay-b" min="0" max="30" step="0.1" placeholder="static"></label>
            </div>
        </div>
        <div class="menu-row">
            <label>Стиль рандома между авто-ходами</label>
            <div class="tabs" id="ca-random-style-tabs">
                <div class="tab" data-v="plain">🎲 Обычный · random/static</div>
                <div class="tab" data-v="human">🧠 Человечный · по сложности хода</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Режим авто-хода</label>
            <div class="tabs" id="ca-automove-mode-tabs">
                <div class="tab" data-v="normal">🕒 Обычный</div>
                <div class="tab" data-v="pre">⚡ ПреМув · думать</div>
                <div class="tab" data-v="analysis">🔬 Анализ · оба цвета</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Развлечения</label>
            <div class="tabs" id="ca-fun-tabs">
                <div class="tab" data-v="sound">🔔 звук</div>
                <div class="tab" data-v="confetti">🎉 конфетти</div>
                <div class="tab" data-v="mood">😎 настроение</div>
                <div class="tab" data-v="chat">💬 комментатор</div>
                <div class="tab" data-v="shake">🫨 вспышка</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Безопасный режим</label>
            <div class="tabs" id="ca-bottom-tabs">
                <div class="tab" data-v="keysonly">🔑 только J K F1 F2 F3 [ O</div>
            </div>
        </div>
        <div class="menu-hint" id="ca-menu-hint"></div>
    `;
    shadow.appendChild(menuPanel);

    const presetModal = document.createElement('div');
    presetModal.className = 'preset-modal';
    presetModal.innerHTML = `
        <div class="preset-card">
            <div class="preset-title" id="ca-pm-title">Пресет</div>
            <div class="preset-sub" id="ca-pm-sub"></div>
            <div id="ca-pm-body"></div>
            <div class="preset-actions">
                <div class="preset-btn" id="ca-pm-menu">O — меню</div>
                <div class="preset-btn" id="ca-pm-hide">[ — скрыть всё</div>
                <div class="preset-btn" id="ca-pm-cancel">Отмена</div>
                <div class="preset-btn del" id="ca-pm-delete">Удалить</div>
                <div class="preset-btn" id="ca-pm-reset">⟲ Сбросить</div>
                <div class="preset-btn save" id="ca-pm-save">Сохранить</div>
            </div>
        </div>
    `;
    shadow.appendChild(presetModal);

    const STYLE_NAMES = { balanced: 'Сбалансированный', defensive: 'Оборонительный', aggressive: 'Агрессивный', gambit: 'Гамбитный', positional: 'Позиционный', sharp: 'Острый', solid: 'Крепкий', human: 'Человечный', hunter: 'Охотник', brilliant: 'Бриллиантовый' };
    const styleTabs = menuPanel.querySelector('#ca-style-tabs');
    const styleModeTabs = menuPanel.querySelector('#ca-style-mode-tabs');
    const tempoTabs = menuPanel.querySelector('#ca-tempo-tabs');
    const autoModeTabs = menuPanel.querySelector('#ca-automove-mode-tabs');
    const sideTabs = menuPanel.querySelector('#ca-side-tabs');
    const catTabs = menuPanel.querySelector('#ca-cat-tabs');
    const openingList = menuPanel.querySelector('#ca-opening-list');

    function markTabs(container, value) {
        container.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.v === value));
    }

    function renderOpeningList() {
        markTabs(styleTabs, engineStyle);
        markTabs(styleModeTabs, styleMode);
        markTabs(tempoTabs, tempoMode);
        markTabs(autoModeTabs, autoMoveMode);
        const rsTabs = menuPanel.querySelector('#ca-random-style-tabs');
        if (rsTabs) markTabs(rsTabs, randomStyle);
        markTabs(sideTabs, sideTab);
        markTabs(catTabs, catTab);

        const items = [];
        // явные пункты: движок сам + автовыбор по позиции
        if (catTab === 'all') {
            items.push({ key: 'auto', name: '🔍 Авто — лучший книжный ход', cat: 'по позиции' });
            items.push({ key: 'none', name: '— движок сам —', cat: 'без книги' });
        }
        for (const key of Object.keys(OPENING_META)) {
            const m = OPENING_META[key];
            const sideOk = sideTab === 'auto' || m.color === sideTab;
            const catOk = catTab === 'all' || m.cat === catTab;
            if (sideOk && catOk) items.push({ key, name: m.name, cat: CAT_NAMES[m.cat] });
        }

        openingList.innerHTML = items.map(it =>
            `<div class="op-item${openingChoice === it.key ? ' active' : ''}" data-k="${it.key}">` +
            `<span>${it.name}</span><span class="op-badge">${it.cat}</span></div>`
        ).join('') || '<div class="op-badge">Нет дебютов в этой категории</div>';
    }

    function toggleMenu() {
        const vis = menuPanel.classList.toggle('visible');
        gearBtn.classList.toggle('open', vis);
    }
    function openMenu() {
        if (isPanelHidden) togglePanel();
        if (!menuPanel.classList.contains('visible')) toggleMenu();
        else { gearBtn.classList.add('open'); }
    }
    gearBtn.addEventListener('click', toggleMenu);

    styleTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        engineStyle = tab.dataset.v;
        localStorage.setItem('chess_assist_style', engineStyle);
        markTabs(styleTabs, engineStyle);
        const sent = applyEngineStyle(); // движку отправлены опции (Contempt и т.д.)
        const contempt = STYLE_CONTEMPT[engineStyle];
        const modeLabel = styleMode === 'algorithm' ? 'Алгоритм' : `Contempt ${contempt > 0 ? '+' : ''}${contempt}`;
        if (!isPanelHidden) setStatus('⚙', `Стиль: ${STYLE_NAMES[engineStyle]} · ${modeLabel}${sent ? ' → SF' : ''}`, [], '#fbbf24');
    });

    styleModeTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        styleMode = tab.dataset.v === 'contempt' ? 'contempt' : 'algorithm';
        localStorage.setItem('chess_assist_style_mode', styleMode);
        markTabs(styleModeTabs, styleMode);
        applyEngineStyle();
        if (!isPanelHidden) setStatus('⚙', `Режим: ${styleMode === 'algorithm' ? 'Алгоритм' : 'Contempt'}`, [], '#fbbf24');
    });

    const styleTempInput = menuPanel.querySelector('#ca-style-temp');
    const styleAggroInput = menuPanel.querySelector('#ca-style-aggro');
    const styleSacInput = menuPanel.querySelector('#ca-style-sac');
    styleTempInput.value = String(styleTemp);
    styleAggroInput.value = String(styleAggro);
    styleSacInput.value = String(styleSac);
    styleTempInput.addEventListener('input', () => {
        styleTemp = parseFloat(styleTempInput.value) || 0;
        localStorage.setItem('chess_assist_style_temp', String(styleTemp));
    });
    styleAggroInput.addEventListener('input', () => {
        styleAggro = parseFloat(styleAggroInput.value) || 0;
        localStorage.setItem('chess_assist_style_aggro', String(styleAggro));
    });
    styleSacInput.addEventListener('change', () => {
        styleSac = Math.max(0, Math.min(900, parseFloat(styleSacInput.value) || 0));
        styleSacInput.value = String(styleSac);
        localStorage.setItem('chess_assist_style_sac', String(styleSac));
    });

    tempoTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        const next = tab.dataset.v;
        if (!TEMPO[next]) return;
        tempoMode = next;
        localStorage.setItem('chess_assist_tempo', tempoMode);
        markTabs(tempoTabs, tempoMode);
        const t = TEMPO[tempoMode];
        const detail = tempoMode === 'blitz' ? ' · без задержки, сразу после расчёта'
            : tempoMode === 'bullet' ? ' · гарантировано 0–100 мс, движок ≤100 мс'
                : tempoMode === 'slow' ? ' · 9 с на поиск, 12 линий' : '';
        if (!isPanelHidden) setStatus('⏱', `Темп: ${t.label}${detail}`, [], '#fbbf24');
    });

    autoModeTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        const next = tab.dataset.v;
        if (next !== 'normal' && next !== 'pre' && next !== 'analysis') return;
        autoMoveMode = next;
        localStorage.setItem('chess_assist_automove_mode', autoMoveMode);
        markTabs(autoModeTabs, autoMoveMode);
        cancelPreMove();
        if (!isPanelHidden) setStatus('🤖',
            autoMoveMode === 'pre' ? 'ПреМув: жду долгий расчёт серии'
                : autoMoveMode === 'analysis' ? 'Анализ: авто-ход за обе стороны'
                    : 'Авто-ход: обычный', [], '#00d4ff');
    });

    sideTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        sideTab = tab.dataset.v;
        localStorage.setItem('chess_assist_side_tab', sideTab);
        renderOpeningList();
    });

    catTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        catTab = tab.dataset.v;
        localStorage.setItem('chess_assist_cat_tab', catTab);
        renderOpeningList();
    });

    openingList.addEventListener('click', (e) => {
        const item = e.target.closest('.op-item');
        if (!item) return;
        openingChoice = item.dataset.k;
        localStorage.setItem('chess_assist_opening', openingChoice);
        renderOpeningList();
        if (!isPanelHidden) {
            const label = openingChoice === 'none'
                ? 'Дебют: движок сам'
                : openingChoice === 'auto'
                    ? 'Дебют: авто по позиции'
                    : `Дебют: ${OPENING_META[openingChoice].name}`;
            setStatus('📖', label, [], '#fbbf24');
        }
    });

    renderOpeningList();

    // ── v69: движок пресетов игры и меню ─────────────────────────
    const FLAG_LABELS = {
        combo: 'комбо', king: 'король', stale: 'пат-радар', eval: 'оценка', rating: '★ ходы',
        check: 'шах', graph: 'график', alerts: 'зевки', sound: 'звук', confetti: 'конфетти',
        mood: 'настроение', chat: 'комментатор', shake: 'вспышка', pawn: 'пешки', threat: 'угрозы',
        hang: 'висящие', reply: 'ответ', only: 'единственный', autoj: 'авто-J', cache: 'кэш',
        gifts: 'подарки', bookline: 'линия', bookall: 'все дебюты', repeat: 'повтор', clock: 'таймер',
        material: 'материал', random: 'рандом', coords: 'координаты', pawnstruct: 'структура',
        fastrating: 'быстрая оценка', movelog: 'лента', rumble: 'борьба', roundask: 'новый раунд',
        automove: 'авто-ход', keysonly: 'только бинды'
    };
    const DEFAULT_FLAG_ON = [
        'king', 'stale', 'eval', 'rating', 'check', 'graph', 'alerts', 'cache', 'gifts',
        'bookline', 'repeat', 'clock', 'material', 'pawnstruct', 'movelog', 'confetti',
        'mood', 'chat', 'shake', 'hiddenrun'
    ];
    function mkFlags(overrides) {
        const f = {};
        ALL_FLAG_KEYS.forEach(k => { f[k] = false; });
        DEFAULT_FLAG_ON.forEach(k => { f[k] = true; });
        if (overrides) Object.assign(f, overrides);
        return f;
    }
    function coreBinds() {
        const b = {};
        BIND_ACTIONS.forEach(a => { b[a.id] = a.core ? a.def : ''; });
        return b;
    }
    function baseGameData(overrides) {
        return Object.assign({
            engineStyle: 'balanced', styleMode: 'algorithm', tempoMode: 'normal',
            styleTemp: 35, styleAggro: 60, styleSac: 180,
            time: 1000, depth: 120, hash: 512, engineSource: 'github',
            side: 'auto', cat: 'all', opening: 'none', theme: 'glass',
            delayA: 0.4, delayB: null, autoMoveMode: 'normal',
            randomStyle: 'plain', randomWindow: 30, humanWeight: 100, humanJitter: 35,
            flags: mkFlags()
        }, overrides || {});
    }
    function systemGamePresets() {
        const mk = (id, name, o) => ({ id, name, system: true, data: baseGameData(o) });
        return [
            mk('game_default', '⚖ По умолчанию', {}),
            mk('game_human', '🙂 человечный', {
                engineStyle: 'human', tempoMode: 'normal', delayA: 0.6, delayB: 1.2,
                randomStyle: 'human', randomWindow: 35, humanWeight: 100, humanJitter: 40,
                flags: mkFlags({ random: true, autoj: true, fastrating: true })
            }),
            mk('game_human_blitz', '⚡ человечный блитц', {
                engineStyle: 'human', tempoMode: 'blitz', delayA: 0.12, delayB: 0.34,
                randomStyle: 'human', randomWindow: 22, humanWeight: 70, humanJitter: 55,
                flags: mkFlags({ random: true, autoj: true, fastrating: true })
            }),
            mk('game_brilliant', '💎 бриллиааант', {
                engineStyle: 'brilliant', tempoMode: 'normal', delayA: 0.5, delayB: 1.1,
                styleTemp: 70, styleAggro: 90, styleSac: 300,
                randomStyle: 'plain', randomWindow: 12, humanWeight: 40, humanJitter: 20,
                flags: mkFlags({ random: false, only: true, cache: true, bookline: true, fastrating: true, matehunt: true })
            }),
            mk('game_bullet', '🔥 пуля', {
                engineStyle: 'aggressive', tempoMode: 'bullet', delayA: 0.05, delayB: 0.1,
                randomStyle: 'plain', randomWindow: 18, humanWeight: 30, humanJitter: 20,
                flags: mkFlags({ random: true, autoj: true, fastrating: true, graph: false, sound: false, confetti: false, chat: false })
            }),
            mk('game_analyst', '🔬 аналитик', {
                engineStyle: 'positional', tempoMode: 'slow', time: 2500, depth: 120,
                delayA: 0.8, delayB: 1.6, randomStyle: 'plain', randomWindow: 10,
                flags: mkFlags({ autoj: true, rating: true, graph: true, cache: true, bookline: true, fastrating: false, sound: false, confetti: false, matehunt: true })
            }),
            mk('game_gambit', '🎲 гамбит', {
                engineStyle: 'gambit', tempoMode: 'normal', delayA: 0.4, delayB: 0.9,
                styleTemp: 60, styleAggro: 85, styleSac: 250,
                randomStyle: 'human', randomWindow: 45, humanWeight: 120, humanJitter: 55,
                opening: 'auto', flags: mkFlags({ random: true, bookall: true, bookline: true, only: false })
            }),
            mk('game_fortress', '🛡 крепость', {
                engineStyle: 'solid', tempoMode: 'normal', delayA: 0.6, delayB: 1.2,
                randomStyle: 'plain', randomWindow: 8, humanWeight: 20, humanJitter: 10,
                flags: mkFlags({ random: false, autoj: false, automove: false, only: true, rating: true, graph: true, cache: true, matehunt: true })
            })
        ];
    }
    function menuUi(o) { return Object.assign({}, DEFAULT_UI, o || {}); }
    function systemMenuPresets() {
        const all = mkFlags({ keysonly: false });
        const core = mkFlags({});
        ALL_FLAG_KEYS.forEach(k => { core[k] = false; });
        ['king', 'stale', 'eval', 'rating', 'check'].forEach(k => { core[k] = true; });
        core.keysonly = true;
        const quiet = Object.assign({}, all, { sound: false, confetti: false, mood: false, chat: false, shake: false });
        const battle = Object.assign({}, quiet, { rumble: true, autoj: true, alerts: true, graph: true, cache: true, fastrating: true, bookline: true });
        const uiFull   = menuUi({});
        const uiClassic = menuUi({ accent: '#00d4ff', accent2: '#60a5fa', danger: '#ff6b6b', bg: '#101722', radius: 10, blur: 10, glow: false });
        const uiQuiet  = menuUi({ accent: '#a78bfa', accent2: '#c4b5fd', danger: '#f43f5e', bg: '#0f0f23', radius: 16, blur: 14 });
        const uiBattle = menuUi({ accent: '#f43f5e', accent2: '#fb923c', danger: '#ef4444', bg: '#1a0f16', radius: 10, blur: 16, compact: true });
        const uiStealth = menuUi({ accent: '#64748b', accent2: '#94a3b8', danger: '#ef4444', bg: '#0b0b0f', blur: 0, glow: false, compact: true, stealth: true });
        const uiMinimal = menuUi({ accent: '#94a3b8', accent2: '#64748b', danger: '#ef4444', bg: '#0b0b0b', radius: 8, blur: 0, glow: false, compact: true });
        const uiStream = menuUi({ accent: '#e879f9', accent2: '#22d3ee', danger: '#fb7185', bg: '#12071a', radius: 16, blur: 18, font: 1.08 });
        const uiNight = menuUi({ accent: '#60a5fa', accent2: '#818cf8', danger: '#f87171', bg: '#070b18', radius: 14, blur: 14, alpha: 0.95, glow: false });
        const uiTrap = menuUi({ accent: '#fbbf24', accent2: '#f59e0b', danger: '#ef4444', bg: '#171206', radius: 10, blur: 10, compact: true });
        const none = {}; ALL_FLAG_KEYS.forEach(k => { none[k] = false; });
        const minimal = Object.assign({}, core, { keysonly: false });
        const stream = mkFlags({ sound: true, confetti: true, mood: true, chat: true, shake: true, rumble: true, autoj: true, graph: true, movelog: true, bookline: true });
        const night = Object.assign({}, all, { sound: false, confetti: false, shake: false });
        const trap = mkFlags({ bookall: true, reply: true, hang: true, threat: true, alerts: true, pawn: true, only: true, cache: true, bookline: true, sound: false, confetti: false, mood: false, chat: false, shake: false });
        return [
            { id: 'menu_full',    name: '🌟 Все фишки', system: true, data: { flags: all,   binds: defaultBinds(), ui: uiFull } },
            { id: 'menu_classic', name: '🔒 Классика',   system: true, data: { flags: core,  binds: coreBinds(),  ui: uiClassic } },
            { id: 'menu_quiet',   name: '🤫 Тихий',      system: true, data: { flags: quiet, binds: defaultBinds(), ui: uiQuiet } },
            { id: 'menu_battle',  name: '⚔️ Боевой',     system: true, data: { flags: battle, binds: defaultBinds(), ui: uiBattle } },
            { id: 'menu_stealth', name: '🕵️ Инкогнито · полное скрытие', system: true, data: { flags: none, binds: coreBinds(), ui: uiStealth } },
            { id: 'menu_minimal', name: '🧹 Минимал', system: true, data: { flags: minimal, binds: coreBinds(), ui: uiMinimal } },
            { id: 'menu_stream',  name: '📹 Стрим',    system: true, data: { flags: stream,  binds: defaultBinds(), ui: uiStream } },
            { id: 'menu_night',   name: '🌙 Ночной',   system: true, data: { flags: night,   binds: defaultBinds(), ui: uiNight } },
            { id: 'menu_trap',    name: '🕳 Ловушки',  system: true, data: { flags: trap,    binds: defaultBinds(), ui: uiTrap } }
        ];
    }
    function systemAlgPresets() {
        const mk = (id, name, t, a, s) => ({ id, name, system: true, data: { styleTemp: t, styleAggro: a, styleSac: s } });
        return [
            mk('alg_balanced', '⚖ Сбалансированный', 35, 60, 180),
            mk('alg_safe', '🛡 Осторожно', 10, 20, 60),
            mk('alg_calc', '🔬 Расчётливый', 15, 40, 120),
            mk('alg_sac', '💎 Жертвенный', 70, 90, 300),
            mk('alg_chaos', '🔥 Хаос', 100, 100, 600)
        ];
    }
    function allAlgPresets() {
        return systemAlgPresets().map(p => {
            const ov = algOverrides[p.id];
            return ov ? { id: p.id, name: ov.name || p.name, system: true, data: Object.assign({}, p.data, ov.data || {}) } : p;
        }).concat(Array.isArray(userAlgPresets) ? userAlgPresets : []);
    }
    function allGamePresets() {
        return systemGamePresets().map(p => {
            const ov = gameOverrides[p.id];
            if (!ov) return p;
            return { id: p.id, name: ov.name || p.name, system: true, data: Object.assign({}, p.data, ov.data || {}) };
        }).concat(Array.isArray(userGamePresets) ? userGamePresets : []);
    }
    function allMenuPresets() {
        return systemMenuPresets().map(p => {
            const ov = menuOverrides[p.id];
            if (!ov) return p;
            return { id: p.id, name: ov.name || p.name, system: true, data: Object.assign({}, p.data, ov.data || {}) };
        }).concat(Array.isArray(userMenuPresets) ? userMenuPresets : []);
    }
    function findPreset(kind, id) {
        const list = kind === 'game' ? allGamePresets() : (kind === 'alg' ? allAlgPresets() : allMenuPresets());
        return list.find(p => p.id === id) || null;
    }
    function gameDataFromCurrent() {
        const flags = {};
        ALL_FLAG_KEYS.forEach(k => { flags[k] = !!getFeatureFlag(k); });
        return baseGameData({
            engineStyle, styleMode, tempoMode, styleTemp, styleAggro, styleSac,
            time: engineMoveTime, depth: engineDepth, hash: engineHash,
            engineSource, side: sideTab, cat: catTab, opening: openingChoice, theme: uiTheme,
            delayA: autoDelayA, delayB: isFinite(autoDelayB) ? autoDelayB : null, autoMoveMode,
            randomStyle, randomWindow, humanWeight: humanRandomWeight, humanJitter: humanRandomJitter,
            flags
        });
    }
    function menuDataFromCurrent() {
        const flags = {};
        ALL_FLAG_KEYS.forEach(k => { flags[k] = !!getFeatureFlag(k); });
        return { flags, binds: Object.assign({}, activeBinds), ui: Object.assign({}, uiCustom) };
    }
    function esc(v) {
        return String(v === undefined || v === null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function persistSettings() {
        localStorage.setItem('chess_assist_style', engineStyle);
        localStorage.setItem('chess_assist_style_mode', styleMode);
        localStorage.setItem('chess_assist_style_temp', String(styleTemp));
        localStorage.setItem('chess_assist_style_aggro', String(styleAggro));
        localStorage.setItem('chess_assist_style_sac', String(styleSac));
        localStorage.setItem('chess_assist_tempo', tempoMode);
        localStorage.setItem('chess_assist_time_custom', timeIsCustom ? 'true' : 'false');
        localStorage.setItem('chess_assist_depth_custom', depthIsCustom ? 'true' : 'false');
        localStorage.setItem('chess_assist_time', String(engineMoveTime));
        localStorage.setItem('chess_assist_depth', String(engineDepth));
        localStorage.setItem('chess_assist_hash', String(engineHash));
        localStorage.setItem('chess_assist_engine_src', engineSource);
        localStorage.setItem('chess_assist_engine_src_v2', '1');
        localStorage.setItem('chess_assist_side_tab', sideTab);
        localStorage.setItem('chess_assist_cat_tab', catTab);
        localStorage.setItem('chess_assist_opening', openingChoice);
        localStorage.setItem('chess_assist_theme', uiTheme);
        localStorage.setItem('chess_assist_automove_delay_a', String(autoDelayA));
        if (isFinite(autoDelayB)) localStorage.setItem('chess_assist_automove_delay_b', String(autoDelayB));
        else localStorage.removeItem('chess_assist_automove_delay_b');
        localStorage.setItem('chess_assist_automove_mode', autoMoveMode);
        localStorage.setItem('chess_assist_random_style', randomStyle);
        localStorage.setItem('chess_assist_random_window', String(randomWindow));
        localStorage.setItem('chess_assist_human_random_weight', String(humanRandomWeight));
        localStorage.setItem('chess_assist_human_random_jitter', String(humanRandomJitter));
    }
    function applyFlags(flags) {
        if (!flags) return;
        if ('rating' in flags) {
            ratingManualOff = !flags.rating;
            localStorage.setItem('chess_assist_rating_manual_off', ratingManualOff ? 'true' : 'false');
        }
        ALL_FLAG_KEYS.forEach(k => {
            if (k in flags) setFeatureFlag(k, !!flags[k], true);
        });
        if (flags.rumble === true) ensureRumbleWorkers();
        else if (flags.rumble === false) stopRumbleWorkers();
        if (flags.automove === false) cancelAutoMove();
        if (flags.roundask === false) { roundModalOpen = false; roundModal.classList.remove('visible'); }
        try {
            renderInsight(); renderInsightExtra(); renderCoords();
            renderPawnRadar(); renderThreatRadar(); renderHang(); renderGifts();
            if (!flags.bookline) hideBookLine();
            if (!flags.reply) clearReply();
            if (!flags.mood) moodChip.classList.remove('visible');
            if (!flags.chat) chatBubble.classList.remove('show');
        } catch (e) {}
    }
    function applyGamePreset(p, announce) {
        if (!p || !p.data) return;
        if (featClassic) setClassicMode(false);
        const oldSource = engineSource;
        const oldHash = engineHash;
        const d = Object.assign(baseGameData(), p.data);
        if (Object.prototype.hasOwnProperty.call(STYLE_NAMES, d.engineStyle)) engineStyle = d.engineStyle;
        if (d.styleMode === 'contempt' || d.styleMode === 'algorithm') styleMode = d.styleMode;
        if (TEMPO[d.tempoMode]) tempoMode = d.tempoMode;
        const st = parseFloat(d.styleTemp); styleTemp = isFinite(st) && st >= 0 && st <= 100 ? st : 35;
        const sa = parseFloat(d.styleAggro); styleAggro = isFinite(sa) && sa >= 0 && sa <= 100 ? sa : 60;
        const ss = parseFloat(d.styleSac); styleSac = isFinite(ss) && ss >= 0 && ss <= 900 ? ss : 180;
        const t = parseInt(d.time, 10); if (isFinite(t) && t >= 100 && t <= 120000) engineMoveTime = t;
        const dp = parseInt(d.depth, 10); if (isFinite(dp) && dp >= 4 && dp <= 500) engineDepth = dp;
        const hs = parseInt(d.hash, 10); if (HASH_OPTIONS.includes(hs)) engineHash = hs;
        if (['github', 'local', 'nnue'].includes(d.engineSource)) engineSource = d.engineSource;
        if (['w', 'b', 'auto'].includes(d.side)) sideTab = d.side;
        if (['all', 'aggressive', 'trap', 'mate', 'classic', 'positional'].includes(d.cat)) catTab = d.cat;
        if (d.opening === 'auto' || d.opening === 'none' || OPENING_META[d.opening]) openingChoice = d.opening;
        if (THEMES.some(x => x.id === d.theme)) uiTheme = d.theme;
        const da = parseFloat(d.delayA); autoDelayA = isFinite(da) && da >= 0 ? da : 0.4;
        const db = parseFloat(d.delayB); autoDelayB = isFinite(db) && db > 0 ? db : NaN;
        if (['normal', 'pre', 'analysis'].includes(d.autoMoveMode)) autoMoveMode = d.autoMoveMode;
        randomStyle = d.randomStyle === 'human' ? 'human' : 'plain';
        const rw = parseFloat(d.randomWindow); randomWindow = isFinite(rw) && rw >= 0 ? rw : 30;
        const hw = parseFloat(d.humanWeight); humanRandomWeight = isFinite(hw) && hw >= 0 ? hw : 100;
        const hj = parseFloat(d.humanJitter); humanRandomJitter = isFinite(hj) && hj >= 0 ? hj : 35;
        applyFlags(d.flags);
        timeIsCustom = !TIME_OPTIONS.includes(engineMoveTime);
        depthIsCustom = !DEPTH_OPTIONS.includes(engineDepth);
        timeCustomInput.value = String(engineMoveTime);
        depthCustomInput.value = String(engineDepth);
        persistSettings();
        overlayHost.dataset.theme = uiTheme; ensureMonoFonts();
        timeSelect.value = timeIsCustom ? 'custom' : String(engineMoveTime);
        depthSelect.value = depthIsCustom ? 'custom' : String(engineDepth);
        hashSelect.value = String(engineHash);
        themeSelect.value = uiTheme;
        engineSrcSelect.value = engineSource;
        styleTempInput.value = String(styleTemp);
        styleAggroInput.value = String(styleAggro);
        styleSacInput.value = String(styleSac);
        autoDelayAInput.value = String(autoDelayA);
        autoDelayBInput.value = isFinite(autoDelayB) ? String(autoDelayB) : '';
        updateCustomBox();
        if (oldHash !== engineHash) {
            engineCache.clear(); positionSeen.clear(); lastFenKeySeen = '';
            if (engine && isEngineReady && typeof engine.postMessage === 'function') {
                engine.postMessage(`setoption name Hash value ${engineHash}`);
                if (featRumble && rumbleWorkers.length) {
                    rumbleWorkers.forEach(w => { try { w.postMessage(`setoption name Hash value ${Math.max(32, Math.floor(engineHash / RUMBLE_SIZE))}`); } catch (e) {} });
                }
            }
        }
        const sourceChanged = oldSource !== engineSource;
        markTabs(styleTabs, engineStyle); markTabs(styleModeTabs, styleMode);
        markTabs(tempoTabs, tempoMode); markTabs(autoModeTabs, autoMoveMode);
        markTabs(sideTabs, sideTab); markTabs(catTabs, catTab);
        const rsTabs = menuPanel.querySelector('#ca-random-style-tabs');
        if (rsTabs) markTabs(rsTabs, randomStyle);
        activeGamePresetId = p.id;
        localStorage.setItem('chess_assist_active_game_preset', p.id);
        markFeatureTabs(); renderOpeningList(); renderPresetLists(); applyEngineStyle(); renderMenuHint();
        if (announce && !isPanelHidden) setStatus('🎛',
            `Пресет игры: ${p.name}${sourceChanged ? ' · источник движка — перезагрузи страницу' : ''}`, [], '#00d4ff');
    }
    function applyMenuPreset(p, announce) {
        if (!p || !p.data) return;
        if (featClassic) setClassicMode(false);
        const d = p.data;
        applyFlags(d.flags);
        applyUi(d.ui, false);
        activeBinds = Object.assign(defaultBinds(), d.binds || {});
        savePresets();
        activeMenuPresetId = p.id;
        localStorage.setItem('chess_assist_active_menu_preset', p.id);
        markFeatureTabs(); redrawActiveLine(); renderPresetLists(); renderMenuHint(); refreshPresetQuick();
        if (announce && !isPanelHidden) setStatus('🎛', `Пресет меню: ${p.name}`, [], '#00d4ff');
    }
    function applyAlgPreset(p, announce) {
        if (!p || !p.data) return;
        const st = parseFloat(p.data.styleTemp); styleTemp = isFinite(st) && st >= 0 && st <= 100 ? st : 35;
        const sa = parseFloat(p.data.styleAggro); styleAggro = isFinite(sa) && sa >= 0 && sa <= 100 ? sa : 60;
        const ss = parseFloat(p.data.styleSac); styleSac = isFinite(ss) && ss >= 0 && ss <= 900 ? ss : 180;
        localStorage.setItem('chess_assist_style_temp', String(styleTemp));
        localStorage.setItem('chess_assist_style_aggro', String(styleAggro));
        localStorage.setItem('chess_assist_style_sac', String(styleSac));
        styleTempInput.value = String(styleTemp);
        styleAggroInput.value = String(styleAggro);
        styleSacInput.value = String(styleSac);
        activeAlgPresetId = p.id;
        localStorage.setItem('chess_assist_active_alg_preset', p.id);
        renderPresetLists();
        if (announce && !isPanelHidden) setStatus('🎚', `Пресет алгоритма: ${p.name}`, [], '#00d4ff');
    }
    function renderPresetLists() {
        const gl = menuPanel.querySelector('#ca-game-presets');
        const ml = menuPanel.querySelector('#ca-menu-presets');
        const al = menuPanel.querySelector('#ca-alg-presets');
        const activeId = kind => kind === 'game' ? activeGamePresetId : (kind === 'alg' ? activeAlgPresetId : activeMenuPresetId);
        const row = (p, kind) =>
            `<div class="ps-item${(activeId(kind) === p.id) ? ' active' : ''}" data-id="${esc(p.id)}">` +
            `<span class="ps-name">${esc(p.name)}</span>` +
            `<span class="ps-tag">${p.system ? 'sys' : 'user'}</span>` +
            `<span class="ps-icon" data-act="edit" title="Редактировать">✎</span>` +
            (p.system
                ? `<span class="ps-icon" data-act="reset" title="Сбросить системный">⟲</span>`
                : `<span class="ps-icon del" data-act="del" title="Удалить">🗑</span>`) +
            `</div>`;
        if (gl) gl.innerHTML = allGamePresets().map(p => row(p, 'game')).join('');
        if (ml) ml.innerHTML = allMenuPresets().map(p => row(p, 'menu')).join('');
        if (al) al.innerHTML = allAlgPresets().map(p => row(p, 'alg')).join('');
    }

    function renderMenuHint() {
        const el = menuPanel.querySelector('#ca-menu-hint');
        if (!el) return;
        const b = k => esc(bindLabel(k));
        el.innerHTML = [
            `${b('best')} — лучший ход · ${b('three')} — 3 хода вперёд`,
            `${b('forecast')} — прогноз · ${b('color')} — цвет · ${b('flip')} — переворот`,
            `${b('hide')} — скрыть всё · ${b('autoJ')} — авто-J · ${b('menu')} — меню · ${b('reset')} — сброс · ${b('forecastStop')} — стоп`,
            `${b('pawn')} — радар пешек · ${b('threat')} — угрозы · ${b('hang')} — висящие · ${b('gifts')} — подарки`,
            `${b('reply')} — ответ · ${b('only')} — единственный · ${b('combo')} — комбо`,
            `прогноз покадрово: ${b('forecastPause')} — пауза, ${b('forecastBack')} — назад, ${b('forecastNext')} — вперёд`,
            '💾 память: хэш 128–1024 МБ · кэш позиций ускоряет повторный поиск',
            '🎨 темы и «своё» время/глубина — вверху меню',
            '⚔️ борьба крутяк: 3 Stockfish с разными стилями голосуют за ход',
            '⏱ темп: blitz 0 мс, bullet 0–100 мс, slow 9 с и 12 линий',
            '🎛 пресеты: ✎ редактировать · 🗑 удалить свой · ⟲ сбросить системный',
            `🎲 рандом: ${randomStyle === 'human' ? 'человечный — по сложности хода соперника' : 'обычный — static/random'}`
        ].join('<br>');
    }
    function bindLabel(action) {
        const bs = canonBinds(activeBinds[action]);
        return bs.length ? bs.join(' / ') : 'нет';
    }
    function refreshPresetQuick() {
        const menuLabel = `Меню · ${bindLabel('menu')}`;
        const hideLabel = `Скрыть всё · ${bindLabel('hide')}`;
        const autoJLabel = `Авто-J · ${bindLabel('autoJ')}`;
        const autoMoveLabel = `Авто-ход · ${bindLabel('automove')}`;
        const menuBtn = menuPanel.querySelector('#ca-preset-toggle-menu');
        const hideBtn = menuPanel.querySelector('#ca-preset-hide-all');
        const ajBtn = menuPanel.querySelector('#ca-preset-auto-j');
        const amBtn = menuPanel.querySelector('#ca-preset-auto-move');
        if (menuBtn) menuBtn.textContent = menuLabel;
        if (hideBtn) hideBtn.textContent = hideLabel;
        if (ajBtn) ajBtn.textContent = autoJLabel;
        if (amBtn) amBtn.textContent = autoMoveLabel;
        const pmMenu = presetModal.querySelector('#ca-pm-menu');
        const pmHide = presetModal.querySelector('#ca-pm-hide');
        if (pmMenu) pmMenu.textContent = menuLabel;
        if (pmHide) pmHide.textContent = hideLabel;
    }
    menuPanel.querySelector('#ca-preset-toggle-menu').addEventListener('click', () => {
        markPresetUi();
        if (presetModal.classList.contains('visible')) closePresetEditor();
        openMenu();
    });
    menuPanel.querySelector('#ca-preset-hide-all').addEventListener('click', () => {
        markPresetUi();
        if (presetModal.classList.contains('visible')) closePresetEditor();
        togglePanel();
    });
    menuPanel.querySelector('#ca-preset-auto-j').addEventListener('click', () => {
        markPresetUi();
        featAutoJ = !featAutoJ;
        localStorage.setItem('chess_assist_feat_autoj', featAutoJ ? 'true' : 'false');
        autoJLastFen = '';
        markFeatureTabs();
        refreshPresetQuick();
        if (!isPanelHidden) setStatus('🤖', featAutoJ ? 'Авто-J вкл' : 'Авто-J выкл', [], '#00ff88');
    });
    menuPanel.querySelector('#ca-preset-auto-move').addEventListener('click', () => {
        markPresetUi();
        featAutoMove = !featAutoMove;
        localStorage.setItem('chess_assist_feat_automove', featAutoMove ? 'true' : 'false');
        if (!featAutoMove) cancelAutoMove();
        markFeatureTabs();
        refreshPresetQuick();
        if (!isPanelHidden) setStatus('🤖', featAutoMove ? 'Авто-ход вкл' : 'Авто-ход выкл', [], '#00d4ff');
    });
    refreshPresetQuick();
    renderMenuHint();

    const UI_FIELDS = [
        { k: 'accent',  label: 'Акцент',        type: 'color' },
        { k: 'accent2', label: '2-й акцент',    type: 'color' },
        { k: 'danger',  label: 'Опасное',       type: 'color' },
        { k: 'bg',      label: 'Фон',           type: 'color' },
        { k: 'text',    label: 'Текст',         type: 'color' },
        { k: 'muted',   label: 'Приглушённый',  type: 'color' },
        { k: 'alpha',   label: 'Прозрачность',  type: 'number', min: 0.4, max: 1, step: 0.02 },
        { k: 'radius',  label: 'Скругление',    type: 'number', min: 4, max: 20, step: 1 },
        { k: 'blur',    label: 'Блюр, px',      type: 'number', min: 0, max: 24, step: 1 },
        { k: 'font',    label: 'Масштаб',       type: 'number', min: 0.9, max: 1.15, step: 0.05 },
        { k: 'glow',    label: 'Свечение',      type: 'check' },
        { k: 'compact', label: 'Компактно',     type: 'check' },
        { k: 'motion',  label: 'Анимации',      type: 'check' },
        { k: 'stealth', label: 'Полное скрытие', type: 'check' }
    ];
    function applyUi(ui, announce) {
        uiCustom = Object.assign({}, DEFAULT_UI, ui || {});
        try { localStorage.setItem(UI_CUSTOM_KEY, JSON.stringify(uiCustom)); } catch (e) {}
        const st = overlayHost.style;
        const ac = hexToRgb(uiCustom.accent), ac2 = hexToRgb(uiCustom.accent2);
        const dg = hexToRgb(uiCustom.danger), bg = hexToRgb(uiCustom.bg);
        st.setProperty('--ca-accent', uiCustom.accent);
        st.setProperty('--ca-accent-rgb', ac.join(','));
        st.setProperty('--ca-accent-2', uiCustom.accent2);
        st.setProperty('--ca-danger', uiCustom.danger);
        st.setProperty('--ca-danger-rgb', dg.join(','));
        st.setProperty('--ca-bg', uiCustom.bg);
        st.setProperty('--ca-bg-rgb', bg.join(','));
        st.setProperty('--ca-alpha', String(uiCustom.alpha));
        st.setProperty('--ca-text', uiCustom.text);
        st.setProperty('--ca-muted', uiCustom.muted);
        st.setProperty('--ca-border', uiCustom.border || DEFAULT_UI.border);
        st.setProperty('--ca-radius', `${uiCustom.radius}px`);
        st.setProperty('--ca-radius-sm', `${Math.max(4, Math.round(uiCustom.radius * 0.66))}px`);
        st.setProperty('--ca-blur', `${uiCustom.blur}px`);
        st.setProperty('--ca-font', String(uiCustom.font));
        st.setProperty('--ca-glow', uiCustom.glow ? `0 8px 32px rgba(${bg[0]},${bg[1]},${bg[2]},0.75)` : 'none');
        overlayHost.dataset.uiCompact = uiCustom.compact ? '1' : '0';
        overlayHost.dataset.uiMotion = uiCustom.motion ? '1' : '0';
        setPanelHidden(uiCustom.stealth);
        refreshUiControls();
        if (announce && !isPanelHidden) setStatus('🎨', `Оформление: ${uiCustom.accent}`, [], '#00d4ff');
    }
    function refreshUiControls() {
        const map = {
            accent: ['#ca-ui-accent', 'value'], accent2: ['#ca-ui-accent2', 'value'],
            danger: ['#ca-ui-danger', 'value'], bg: ['#ca-ui-bg', 'value'],
            text: ['#ca-ui-text', 'value'], muted: ['#ca-ui-muted', 'value'],
            alpha: ['#ca-ui-alpha', 'value'], radius: ['#ca-ui-radius', 'value'],
            blur: ['#ca-ui-blur', 'value'], font: ['#ca-ui-font', 'value'],
            glow: ['#ca-ui-glow', 'checked'], compact: ['#ca-ui-compact', 'checked'],
            motion: ['#ca-ui-motion', 'checked'],
            stealth: ['#ca-ui-stealth', 'checked']
        };
        Object.keys(map).forEach(k => {
            const el = menuPanel.querySelector(map[k][0]);
            if (el) el[map[k][1]] = uiCustom[k];
        });
    }
    function saveUiToActivePreset() {
        const p = findPreset('menu', activeMenuPresetId);
        if (!p) return;
        if (p.system) {
            menuOverrides[p.id] = Object.assign({}, menuOverrides[p.id] || {}, { name: p.name, data: Object.assign({}, p.data, { ui: uiCustom }) });
        } else {
            const u = userMenuPresets.find(x => x.id === p.id);
            if (u) u.data = Object.assign({}, u.data, { ui: uiCustom });
        }
        savePresets(); renderPresetLists();
    }
    Object.keys({
        accent: 1, accent2: 1, danger: 1, bg: 1, text: 1, muted: 1,
        alpha: 1, radius: 1, blur: 1, font: 1, glow: 1, compact: 1, motion: 1, stealth: 1
    }).forEach(k => {
        const el = menuPanel.querySelector('#ca-ui-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()));
        if (!el) return;
        el.addEventListener('input', () => {
            uiCustom[k] = (el.type === 'checkbox') ? el.checked
                : (el.type === 'color' ? el.value : parseFloat(el.value));
            applyUi(uiCustom, false);
            saveUiToActivePreset();
        });
    });
    const GAME_FIELDS = [
        { k: 'engineStyle', label: 'Стиль', type: 'select', options: Object.keys(STYLE_NAMES).map(k => [k, STYLE_NAMES[k]]) },
        { k: 'styleMode', label: 'Режим стиля', type: 'select', options: [['algorithm', 'Алгоритм'], ['contempt', 'Contempt']] },
        { k: 'tempoMode', label: 'Темп', type: 'select', options: Object.keys(TEMPO).map(k => [k, TEMPO[k].label]) },
        { k: 'styleTemp', label: 'Temperature', type: 'number', min: 0, max: 100, step: 5 },
        { k: 'styleAggro', label: 'Агрессия', type: 'number', min: 0, max: 100, step: 5 },
        { k: 'styleSac', label: 'Бюджет жертвы, cp', type: 'number', min: 0, max: 900, step: 10 },
        { k: 'time', label: 'Время J, мс', type: 'number', min: 100, max: 120000, step: 100 },
        { k: 'depth', label: 'Глубина', type: 'number', min: 4, max: 500, step: 1 },
        { k: 'hash', label: 'Память, МБ', type: 'select', options: HASH_OPTIONS.map(h => [h, `${h} МБ`]) },
        { k: 'engineSource', label: 'Источник движка', type: 'select', options: [['github', 'GitHub'], ['nnue', 'NNUE'], ['local', 'Локальный']] },
        { k: 'side', label: 'Сторона', type: 'select', options: [['w', 'Белые'], ['b', 'Чёрные'], ['auto', 'Авто']] },
        { k: 'cat', label: 'Категория', type: 'select', options: [['all', 'Все'], ['aggressive', 'Агрессивный'], ['trap', 'Ловушка'], ['mate', 'Мат'], ['classic', 'Классика'], ['positional', 'Позиция']] },
        { k: 'opening', label: 'Дебют', type: 'select', options: [['auto', '🔍 Авто'], ['none', '— движок сам —']].concat(Object.keys(OPENING_META).map(k => [k, OPENING_META[k].name])) },
        { k: 'delayA', label: 'Задержка от, с', type: 'number', min: 0, max: 30, step: 0.1 },
        { k: 'delayB', label: 'Задержка до, с', type: 'number', min: 0, max: 30, step: 0.1 },
        { k: 'autoMoveMode', label: 'Режим авто', type: 'select', options: [['normal', 'Обычный'], ['pre', 'ПреМув'], ['analysis', 'Анализ']] },
        { k: 'randomStyle', label: 'Стиль рандома', type: 'select', options: [['plain', 'обычный'], ['human', 'человечный']] },
        { k: 'randomWindow', label: 'Окно рандома, cp', type: 'number', min: 0, max: 500, step: 5 },
        { k: 'humanWeight', label: 'Вес сложности, %', type: 'number', min: 0, max: 200, step: 5 },
        { k: 'humanJitter', label: 'Джиттер, %', type: 'number', min: 0, max: 100, step: 5 }
    ];
    const ALG_FIELDS = [
        { k: 'styleTemp', label: 'Temperature', type: 'number', min: 0, max: 100, step: 5 },
        { k: 'styleAggro', label: 'Агрессия', type: 'number', min: 0, max: 100, step: 5 },
        { k: 'styleSac', label: 'Бюджет жертвы, cp', type: 'number', min: 0, max: 900, step: 10 }
    ];
    const pmTitle = presetModal.querySelector('#ca-pm-title');
    const pmSub = presetModal.querySelector('#ca-pm-sub');
    const pmBody = presetModal.querySelector('#ca-pm-body');
    const pmDelete = presetModal.querySelector('#ca-pm-delete');
    const pmReset = presetModal.querySelector('#ca-pm-reset');
    let pmContext = null;

    function fieldHtml(f, value) {
        const id = `pmf_${f.k}`;
        let input;
        if (f.type === 'select') {
            input = `<select id="${id}">` + f.options.map(o =>
                `<option value="${esc(o[0])}"${String(value) === String(o[0]) ? ' selected' : ''}>${esc(o[1])}</option>`).join('') + `</select>`;
        } else if (f.type === 'check') {
            input = `<input id="${id}" type="checkbox"${value ? ' checked' : ''}>`;
        } else {
            input = `<input id="${id}" type="${f.type}" value="${esc(value)}"` +
                (f.min !== undefined ? ` min="${f.min}"` : '') +
                (f.max !== undefined ? ` max="${f.max}"` : '') +
                (f.step !== undefined ? ` step="${f.step}"` : '') + `>`;
        }
        return `<div class="preset-field"><label for="${id}">${esc(f.label)}</label>${input}</div>`;
    }
    function flagsHtml(flags) {
        return `<div class="preset-section">Фишки</div><div class="preset-flags">` +
            ALL_FLAG_KEYS.map(k =>
                `<label><input type="checkbox" data-flag="${k}"${flags && flags[k] ? ' checked' : ''}>${esc(FLAG_LABELS[k] || k)}</label>`).join('') +
            `</div>`;
    }
    function openPresetEditor(kind, id, isNew) {
        markPresetUi();
        const p = isNew ? null : findPreset(kind, id);
        if (!isNew && !p) return;
        const data = isNew
            ? (kind === 'game' ? gameDataFromCurrent() : (kind === 'alg' ? {
                styleTemp, styleAggro, styleSac
            } : menuDataFromCurrent()))
            : p.data;
        pmContext = { kind, id: isNew ? '' : id, system: !!(p && p.system), isNew };
        pmTitle.textContent = isNew ? 'Новый пресет' : `Пресет: ${p.name}`;
        pmSub.textContent = kind === 'game'
            ? 'Игровой пресет: стиль, темп, задержки и фишки.'
            : (kind === 'alg'
                ? 'Пресет алгоритма: температура, агрессия и бюджет жертвы.'
                : 'Пресет меню: фишки и кейбинды. Несколько клавиш на команду — через пробел/запятую; одну клавишу можно дать нескольким командам.');
        const newName = kind === 'game' ? 'Мой пресет' : (kind === 'alg' ? 'Мой алгоритм' : 'Моё меню');
        let html = `<div class="preset-field"><label for="pmf_name">Название</label><input id="pmf_name" type="text" value="${esc(isNew ? newName : p.name)}"></div>`;
        if (kind === 'alg') {
            html += `<div class="preset-section">Алгоритм</div><div class="preset-grid">` +
                ALG_FIELDS.map(f => fieldHtml(f, data[f.k])).join('') + `</div>`;
        } else if (kind === 'game') {
            html += `<div class="preset-section">Игра</div><div class="preset-grid">` +
                GAME_FIELDS.map(f => fieldHtml(f, data[f.k])).join('') + `</div>` + flagsHtml(data.flags);
        } else {
            html += flagsHtml(data.flags);
            html += `<div class="preset-section">Оформление</div><div class="preset-grid">` +
                UI_FIELDS.map(f => fieldHtml(f, (data.ui || uiCustom)[f.k])).join('') + `</div>`;
            html += `<div class="preset-section">Кейбинды</div><div class="preset-grid">` +
                BIND_ACTIONS.map(a => fieldHtml({ k: 'bind_' + a.id, label: a.label, type: 'text' }, (data.binds || {})[a.id] || '')).join('') + `</div>`;
        }
        pmBody.innerHTML = html;
        pmDelete.style.display = (p && !p.system) ? '' : 'none';
        pmReset.style.display = (p && p.system) ? '' : 'none';
        presetModal.classList.add('visible');
    }
    function closePresetEditor() {
        markPresetUi();
        presetModal.classList.remove('visible');
        pmContext = null;
    }
    function readEditorData() {
        const name = pmBody.querySelector('#pmf_name').value.trim() || 'Без имени';
        const flags = {};
        pmBody.querySelectorAll('[data-flag]').forEach(el => { flags[el.dataset.flag] = !!el.checked; });
        if (pmContext.kind === 'game') {
            const d = {};
            GAME_FIELDS.forEach(f => {
                const el = pmBody.querySelector('#pmf_' + f.k);
                d[f.k] = f.type === 'number' ? parseFloat(el.value) : el.value;
            });
            d.flags = flags;
            return { name, data: d };
        }
        if (pmContext.kind === 'alg') {
            const d = {};
            ALG_FIELDS.forEach(f => {
                const el = pmBody.querySelector('#pmf_' + f.k);
                d[f.k] = f.type === 'number' ? parseFloat(el.value) : el.value;
            });
            return { name, data: d };
        }
        const binds = {};
        BIND_ACTIONS.forEach(a => {
            const el = pmBody.querySelector('#pmf_bind_' + a.id);
            binds[a.id] = el ? canonBinds(el.value.slice(0, 40)).join(' ') : '';
        });
        const ui = {};
        UI_FIELDS.forEach(f => {
            const el = pmBody.querySelector('#pmf_' + f.k);
            if (!el) return;
            ui[f.k] = f.type === 'check' ? !!el.checked
                : (f.type === 'color' ? el.value : parseFloat(el.value));
        });
        return { name, data: { flags, binds, ui } };
    }
    function bindsValid(data) {
        // дубли разрешены: одна клавиша может запускать несколько команд
        return '';
    }
    function saveEditor() {
        if (!pmContext) return;
        const { name, data } = readEditorData();
        if (pmContext.kind === 'menu') {
            const err = bindsValid(data);
            if (err) { pmSub.textContent = err; return; }
        }
        const kind = pmContext.kind;
        let targetId = pmContext.id;
        if (kind === 'game') {
            if (pmContext.system) {
                gameOverrides[pmContext.id] = { name, data };
            } else if (pmContext.isNew) {
                targetId = 'g' + Date.now().toString(36);
                (userGamePresets = Array.isArray(userGamePresets) ? userGamePresets : []).push({ id: targetId, name, system: false, data });
            } else {
                const p = userGamePresets.find(x => x.id === pmContext.id);
                if (p) { p.name = name; p.data = data; }
            }
        } else if (kind === 'alg') {
            if (pmContext.system) {
                algOverrides[pmContext.id] = { name, data };
            } else if (pmContext.isNew) {
                targetId = 'a' + Date.now().toString(36);
                (userAlgPresets = Array.isArray(userAlgPresets) ? userAlgPresets : []).push({ id: targetId, name, system: false, data });
            } else {
                const p = userAlgPresets.find(x => x.id === pmContext.id);
                if (p) { p.name = name; p.data = data; }
            }
        } else {
            if (pmContext.system) {
                menuOverrides[pmContext.id] = { name, data };
            } else if (pmContext.isNew) {
                targetId = 'm' + Date.now().toString(36);
                (userMenuPresets = Array.isArray(userMenuPresets) ? userMenuPresets : []).push({ id: targetId, name, system: false, data });
            } else {
                const p = userMenuPresets.find(x => x.id === pmContext.id);
                if (p) { p.name = name; p.data = data; }
            }
        }
        savePresets();
        closePresetEditor();
        const saved = findPreset(kind, targetId);
        if (kind === 'game') applyGamePreset(saved, true);
        else if (kind === 'alg') applyAlgPreset(saved, true);
        else applyMenuPreset(saved, true);
    }
    function deleteEditor() {
        if (!pmContext || pmContext.system || pmContext.isNew) return;
        if (pmContext.kind === 'game') {
            userGamePresets = userGamePresets.filter(x => x.id !== pmContext.id);
            if (activeGamePresetId === pmContext.id) { activeGamePresetId = ''; localStorage.removeItem('chess_assist_active_game_preset'); }
        } else if (pmContext.kind === 'alg') {
            userAlgPresets = userAlgPresets.filter(x => x.id !== pmContext.id);
            if (activeAlgPresetId === pmContext.id) { activeAlgPresetId = ''; localStorage.removeItem('chess_assist_active_alg_preset'); }
        } else {
            userMenuPresets = userMenuPresets.filter(x => x.id !== pmContext.id);
            if (activeMenuPresetId === pmContext.id) { activeMenuPresetId = ''; localStorage.removeItem('chess_assist_active_menu_preset'); }
        }
        savePresets();
        closePresetEditor();
        renderPresetLists();
    }
    function resetEditor() {
        if (!pmContext || !pmContext.system) return;
        if (pmContext.kind === 'game') { delete gameOverrides[pmContext.id]; }
        else if (pmContext.kind === 'alg') { delete algOverrides[pmContext.id]; }
        else { delete menuOverrides[pmContext.id]; }
        savePresets();
        const id = pmContext.id, kind = pmContext.kind;
        closePresetEditor();
        const p = findPreset(kind, id);
        if (kind === 'game') applyGamePreset(p, true);
        else if (kind === 'alg') applyAlgPreset(p, true);
        else applyMenuPreset(p, true);
    }
    presetModal.querySelector('#ca-pm-save').addEventListener('click', saveEditor);
    presetModal.querySelector('#ca-pm-cancel').addEventListener('click', closePresetEditor);
    presetModal.querySelector('#ca-pm-menu').addEventListener('click', () => { closePresetEditor(); openMenu(); });
    presetModal.querySelector('#ca-pm-hide').addEventListener('click', () => { closePresetEditor(); togglePanel(); });
    pmDelete.addEventListener('click', deleteEditor);
    pmReset.addEventListener('click', resetEditor);
    presetModal.addEventListener('click', (e) => { if (e.target === presetModal) closePresetEditor(); });

    function hookPresetList(selector, kind) {
        const list = menuPanel.querySelector(selector);
        if (!list) return;
        list.addEventListener('click', (e) => {
            markPresetUi();
            const icon = e.target.closest('.ps-icon');
            const item = e.target.closest('.ps-item');
            if (!item) return;
            const id = item.dataset.id;
            if (icon) {
                const act = icon.dataset.act;
                if (act === 'edit') openPresetEditor(kind, id, false);
                else if (act === 'del' || act === 'reset') {
                    if (kind === 'game') {
                        if (act === 'del') { userGamePresets = userGamePresets.filter(x => x.id !== id); if (activeGamePresetId === id) { activeGamePresetId = ''; localStorage.removeItem('chess_assist_active_game_preset'); } }
                        else delete gameOverrides[id];
                    } else if (kind === 'alg') {
                        if (act === 'del') { userAlgPresets = userAlgPresets.filter(x => x.id !== id); if (activeAlgPresetId === id) { activeAlgPresetId = ''; localStorage.removeItem('chess_assist_active_alg_preset'); } }
                        else delete algOverrides[id];
                    } else {
                        if (act === 'del') { userMenuPresets = userMenuPresets.filter(x => x.id !== id); if (activeMenuPresetId === id) { activeMenuPresetId = ''; localStorage.removeItem('chess_assist_active_menu_preset'); } }
                        else delete menuOverrides[id];
                    }
                    savePresets(); renderPresetLists();
                    const p = findPreset(kind, id);
                    if (p) {
                        if (kind === 'game') applyGamePreset(p, false);
                        else if (kind === 'alg') applyAlgPreset(p, false);
                        else applyMenuPreset(p, false);
                    }
                }
                return;
            }
            const p = findPreset(kind, id);
            if (!p) return;
            if (kind === 'game') applyGamePreset(p, true);
            else if (kind === 'alg') applyAlgPreset(p, true);
            else applyMenuPreset(p, true);
        });
    }
    hookPresetList('#ca-game-presets', 'game');
    hookPresetList('#ca-menu-presets', 'menu');
    hookPresetList('#ca-alg-presets', 'alg');
    menuPanel.querySelector('#ca-game-preset-add').addEventListener('click', () => openPresetEditor('game', '', true));
    menuPanel.querySelector('#ca-menu-preset-add').addEventListener('click', () => openPresetEditor('menu', '', true));
    menuPanel.querySelector('#ca-alg-preset-add').addEventListener('click', () => openPresetEditor('alg', '', true));
    menuPanel.querySelector('#ca-presets-json').addEventListener('click', () => {
        markPresetUi();
        const payload = JSON.stringify({
            game: userGamePresets, menu: userMenuPresets, alg: userAlgPresets,
            gameOverrides, menuOverrides, algOverrides, binds: activeBinds, ui: uiCustom
        }, null, 2);
        const raw = window.prompt('Скопируй или вставь JSON пресетов', payload);
        if (raw === null) return;
        try {
            const j = JSON.parse(raw);
            if (Array.isArray(j.game)) userGamePresets = j.game;
            if (Array.isArray(j.menu)) userMenuPresets = j.menu;
            if (Array.isArray(j.alg)) userAlgPresets = j.alg;
            if (j.algOverrides && typeof j.algOverrides === 'object') algOverrides = j.algOverrides;
            if (j.gameOverrides && typeof j.gameOverrides === 'object') gameOverrides = j.gameOverrides;
            if (j.menuOverrides && typeof j.menuOverrides === 'object') menuOverrides = j.menuOverrides;
            if (j.binds && typeof j.binds === 'object') activeBinds = Object.assign(defaultBinds(), j.binds);
            if (j.ui && typeof j.ui === 'object') applyUi(j.ui, false);
            savePresets(); renderPresetLists(); renderMenuHint();
            const gp = findPreset('game', activeGamePresetId);
            const mp = findPreset('menu', activeMenuPresetId);
            const ap = findPreset('alg', activeAlgPresetId);
            if (gp) applyGamePreset(gp, false);
            if (mp) applyMenuPreset(mp, false);
            if (ap) applyAlgPreset(ap, false);
            if (!isPanelHidden) setStatus('⇅', 'Пресеты импортированы', [], '#00ff88');
        } catch (e) {
            if (!isPanelHidden) setStatus('⇅', 'JSON не распознан', [], '#ff5c5c');
        }
    });

    const randomStyleTabs = menuPanel.querySelector('#ca-random-style-tabs');
    markTabs(randomStyleTabs, randomStyle);
    randomStyleTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        randomStyle = tab.dataset.v === 'human' ? 'human' : 'plain';
        localStorage.setItem('chess_assist_random_style', randomStyle);
        markTabs(randomStyleTabs, randomStyle);
        autoDelayStatus();
    });
    renderPresetLists();

    // ── настройки движка и фишек ─────────────────────────────────
    const featureTabs = menuPanel.querySelector('#ca-feature-tabs');
    const radarTabs = menuPanel.querySelector('#ca-radar-tabs');
    const utilTabs = menuPanel.querySelector('#ca-util-tabs');
    const funTabs = menuPanel.querySelector('#ca-fun-tabs');
    const bottomTabs = menuPanel.querySelector('#ca-bottom-tabs');
    const autoDelayAInput = menuPanel.querySelector('#ca-auto-delay-a');
    const autoDelayBInput = menuPanel.querySelector('#ca-auto-delay-b');
    const timeSelect = menuPanel.querySelector('#ca-time');
    const depthSelect = menuPanel.querySelector('#ca-depth');
    const hashSelect = menuPanel.querySelector('#ca-hash');
    const themeSelect = menuPanel.querySelector('#ca-theme');
    const engineSrcSelect = menuPanel.querySelector('#ca-engine-src');
    const timeCustomInput = menuPanel.querySelector('#ca-time-custom');
    const depthCustomInput = menuPanel.querySelector('#ca-depth-custom');
    const engineCustomBox = menuPanel.querySelector('.engine-custom');

    TIME_OPTIONS.forEach(t => {
        const o = document.createElement('option');
        o.value = String(t);
        o.textContent = `${(t / 1000).toFixed(t % 1000 === 0 ? 0 : 1)} с`;
        timeSelect.appendChild(o);
    });
    DEPTH_OPTIONS.forEach(d => {
        const o = document.createElement('option');
        o.value = String(d);
        o.textContent = d === 86 ? 'глубина: авто' : `глубина d${d}`;
        depthSelect.appendChild(o);
    });
    HASH_OPTIONS.forEach(h => {
        const o = document.createElement('option');
        o.value = String(h);
        o.textContent = `${h} МБ`;
        hashSelect.appendChild(o);
    });
    timeSelect.appendChild(new Option('своё…', 'custom'));
    depthSelect.appendChild(new Option('своя…', 'custom'));
    THEMES.forEach(t => themeSelect.appendChild(new Option(t.name, t.id)));
    timeSelect.value = timeIsCustom ? 'custom' : String(engineMoveTime);
    depthSelect.value = depthIsCustom ? 'custom' : String(engineDepth);
    hashSelect.value = String(engineHash);
    themeSelect.value = uiTheme;
    engineSrcSelect.value = engineSource;
    engineSrcSelect.addEventListener('change', () => {
        engineSource = ['local', 'github', 'nnue'].includes(engineSrcSelect.value) ? engineSrcSelect.value : 'github';
        localStorage.setItem('chess_assist_engine_src', engineSource);
        localStorage.setItem('chess_assist_engine_src_v2', '1');
        if (!isPanelHidden) setStatus('🔄', `Источник: ${engineSource === 'local' ? 'локальный wasm' : 'GitHub'} · перезагрузи страницу`, [], '#fbbf24');
    });
    timeCustomInput.value = String(engineMoveTime);
    depthCustomInput.value = String(engineDepth);
    function updateCustomBox() {
        engineCustomBox.classList.toggle('visible', timeSelect.value === 'custom' || depthSelect.value === 'custom');
        timeCustomInput.parentElement.style.display = timeSelect.value === 'custom' ? '' : 'none';
        depthCustomInput.parentElement.style.display = depthSelect.value === 'custom' ? '' : 'none';
    }
    updateCustomBox();

    autoDelayAInput.value = String(autoDelayA);
    autoDelayBInput.value = isFinite(autoDelayB) ? String(autoDelayB) : '';
    function autoDelayStatus() {
        if (!isPanelHidden) setStatus('⏱',
            `${isFinite(autoDelayB) && autoDelayB > autoDelayA ? `Задержка: ${autoDelayA}–${autoDelayB} с` : `Задержка: ${autoDelayA} с`} · ${randomStyle === 'human' ? 'человечный рандом' : 'обычный рандом'}`, [], '#00d4ff');
    }
    autoDelayAInput.addEventListener('change', () => {
        const v = parseFloat(autoDelayAInput.value);
        autoDelayA = isFinite(v) && v >= 0 ? v : 0.4;
        autoDelayAInput.value = String(autoDelayA);
        localStorage.setItem('chess_assist_automove_delay_a', String(autoDelayA));
        autoDelayStatus();
    });
    autoDelayBInput.addEventListener('change', () => {
        const v = parseFloat(autoDelayBInput.value);
        if (isFinite(v) && v > 0) {
            autoDelayB = v;
            localStorage.setItem('chess_assist_automove_delay_b', String(autoDelayB));
        } else {
            autoDelayB = NaN;
            localStorage.removeItem('chess_assist_automove_delay_b');
        }
        autoDelayBInput.value = isFinite(autoDelayB) ? String(autoDelayB) : '';
        autoDelayStatus();
    });

    themeSelect.addEventListener('change', () => {
        uiTheme = themeSelect.value;
        localStorage.setItem('chess_assist_theme', uiTheme);
        overlayHost.dataset.theme = uiTheme;
        ensureMonoFonts();
        if (!isPanelHidden) setStatus('🎨', `Тема: ${(THEMES.find(t => t.id === uiTheme) || {}).name || uiTheme}`, [], '#fbbf24');
    });

    function markFeatureTabs() {
        [featureTabs, radarTabs, utilTabs, funTabs, bottomTabs].forEach(container => {
            if (!container) return;
            container.querySelectorAll('.tab').forEach(t => {
                const v = t.dataset.v;
                const featMap = {
                    combo: featCombo,
                    king: featKing, stale: featStale, eval: featEval, rating: featRating,
                    check: featNextCheck, graph: featGraph, alerts: featAlerts, sound: featSound,
                    confetti: featConfetti, mood: featMood, chat: featChat, shake: featShake,
                    pawn: featPawnRadar, threat: featThreatRadar, hang: featHang, reply: featReply, only: featOnly,
                    autoj: featAutoJ, classic: featClassic, cache: featCache,
                    gifts: featGifts, bookline: featBookLine, bookall: featBookAll,
                    repeat: featRepeat, clock: featMoveClock, material: featMaterial, random: featRandom,
                    coords: featCoords, pawnstruct: featPawnStruct, fastrating: featFastRating, movelog: featMoveLog,
                    rumble: featRumble, roundask: featRoundAsk, keysonly: featKeysOnly,
                    automove: featAutoMove, hiddenrun: featHiddenRun, matehunt: featMateHunt
                };
                const on = !!featMap[v];
                t.classList.toggle('active', on);
            });
        });
    }
    markFeatureTabs();
    if (featClassic) {
        // восстановить режим «классика» после перезагрузки страницы
        classicSnapshot = {};
        CLASSIC_NEW_KEYS.forEach(k => { classicSnapshot[k] = getFeatureFlag(k); });
        CLASSIC_NEW_KEYS.forEach(k => setFeatureFlag(k, false));
        CLASSIC_CORE_KEYS.forEach(k => setFeatureFlag(k, true));
        markFeatureTabs();
    }

    function redrawActiveLine() {
        if (!activeLine.length) return;
        refreshKingMark(lineBaseFen);
        highlightMove(activeLine, currentMode === 'k', false, false, leadsToStalemate(lineBaseFen, activeLine[0]));
    }

    function onFeatureTabClick(e) {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        const v = tab.dataset.v;
        if (v === 'combo') { setCombo(!featCombo); return; }
        if (v === 'king') {
            featKing = !featKing;
            localStorage.setItem('chess_assist_feat_king', featKing ? 'true' : 'false');
            if (!featKing) kingMark = null;
        } else if (v === 'stale') {
            featStale = !featStale;
            localStorage.setItem('chess_assist_feat_stale', featStale ? 'true' : 'false');
            if (featStale && activeLine.length) updateStaleRadar(lineBaseFen);
            else if (!featStale) { staleRadarFen = ''; staleRadarMoves = []; }
        } else if (v === 'rating') {
            featRating = !featRating;
            localStorage.setItem('chess_assist_feat_rating', featRating ? 'true' : 'false');
            ratingManualOff = !featRating;
            localStorage.setItem('chess_assist_rating_manual_off', ratingManualOff ? 'true' : 'false');
            if (!featRating) {
                clearQualityBadge();
                baselineEval = null;
                suggestBadge = null;
                queuedMoveCheck = null;
            }
        } else if (v === 'check') {
            featNextCheck = !featNextCheck;
            localStorage.setItem('chess_assist_feat_check', featNextCheck ? 'true' : 'false');
            if (!featNextCheck) nextCheckSqs = [];
            if (featNextCheck && activeLine.length) {
                nextCheckSqs = computeNextCheckSqs(lineBaseFen, activeLine.slice(0, 1));
            }
        } else if (v === 'graph') {
            featGraph = !featGraph;
            localStorage.setItem('chess_assist_feat_graph', featGraph ? 'true' : 'false');
            renderInsight();
        } else if (v === 'alerts') {
            featAlerts = !featAlerts;
            localStorage.setItem('chess_assist_feat_alerts', featAlerts ? 'true' : 'false');
            if (!featAlerts) alertBanner.classList.remove('show');
        } else if (v === 'eval') {
            featEval = !featEval;
            localStorage.setItem('chess_assist_feat_eval', featEval ? 'true' : 'false');
        } else if (v === 'sound') {
            featSound = !featSound;
            localStorage.setItem('chess_assist_feat_sound', featSound ? 'true' : 'false');
            if (featSound) { ensureAudio(); playBeep(true); }
        } else if (v === 'confetti') {
            featConfetti = !featConfetti;
            localStorage.setItem('chess_assist_feat_confetti', featConfetti ? 'true' : 'false');
            if (featConfetti) celebrate(false);
        } else if (v === 'mood') {
            featMood = !featMood;
            localStorage.setItem('chess_assist_feat_mood', featMood ? 'true' : 'false');
            renderMood();
        } else if (v === 'chat') {
            featChat = !featChat;
            localStorage.setItem('chess_assist_feat_chat', featChat ? 'true' : 'false');
            if (featChat) sayChat('myBrilliant');
            else chatBubble.classList.remove('show');
        } else if (v === 'pawn') {
            featPawnRadar = !featPawnRadar;
            localStorage.setItem('chess_assist_feat_pawn', featPawnRadar ? 'true' : 'false');
            if (featPawnRadar) { pawnRadarFen = ''; renderPawnRadar(); }
            else pawnLayer.innerHTML = '';
        } else if (v === 'threat') {
            featThreatRadar = !featThreatRadar;
            localStorage.setItem('chess_assist_feat_threat', featThreatRadar ? 'true' : 'false');
            if (featThreatRadar) { threatRadarFen = ''; renderThreatRadar(); }
            else threatLayer.innerHTML = '';
        } else if (v === 'hang') {
            featHang = !featHang;
            localStorage.setItem('chess_assist_feat_hang', featHang ? 'true' : 'false');
            if (featHang) { hangFen = ''; renderHang(); }
            else hangLayer.innerHTML = '';
        } else if (v === 'reply') {
            featReply = !featReply;
            localStorage.setItem('chess_assist_feat_reply', featReply ? 'true' : 'false');
            if (!featReply) clearReply();
        } else if (v === 'only') {
            featOnly = !featOnly;
            localStorage.setItem('chess_assist_feat_only', featOnly ? 'true' : 'false');
        } else if (v === 'autoj') {
            featAutoJ = !featAutoJ;
            localStorage.setItem('chess_assist_feat_autoj', featAutoJ ? 'true' : 'false');
            autoJLastFen = '';
            if (!isPanelHidden) setStatus('🤖', featAutoJ ? 'Авто-J вкл' : 'Авто-J выкл', [], '#00ff88');
        } else if (v === 'classic') {
            setClassicMode(!featClassic);
            return;
        } else if (v === 'cache') {
            featCache = !featCache;
            localStorage.setItem('chess_assist_feat_cache', featCache ? 'true' : 'false');
            if (!featCache) engineCache.clear();
            if (!isPanelHidden) setStatus('💾', featCache ? `Кэш вкл · ${engineCache.size} позиций` : 'Кэш выкл', [], '#fbbf24');
        } else if (v === 'gifts') {
            featGifts = !featGifts;
            localStorage.setItem('chess_assist_feat_gifts', featGifts ? 'true' : 'false');
            if (featGifts) { giftFen = ''; renderGifts(); } else giftLayer.innerHTML = '';
            if (!isPanelHidden) setStatus('🎁', featGifts ? `Подарки: ${giftCount}` : 'Подарки выкл', [], '#00ff88');
        } else if (v === 'bookline') {
            featBookLine = !featBookLine;
            localStorage.setItem('chess_assist_feat_bookline', featBookLine ? 'true' : 'false');
            if (!featBookLine) hideBookLine();
        } else if (v === 'bookall') {
            featBookAll = !featBookAll;
            localStorage.setItem('chess_assist_feat_bookall', featBookAll ? 'true' : 'false');
            if (!isPanelHidden) setStatus('📚', featBookAll ? 'Все дебюты на ход: вкл' : 'Все дебюты: выкл', [], '#f0a35e');
        } else if (v === 'roundask') {
            featRoundAsk = !featRoundAsk;
            localStorage.setItem('chess_assist_feat_roundask', featRoundAsk ? 'true' : 'false');
            if (!featRoundAsk) { roundModalOpen = false; roundModal.classList.remove('visible'); }
            if (!isPanelHidden) setStatus('🔁', featRoundAsk ? 'Новый раунд: спрашивать цвет' : 'Подтверждение раунда: выкл', [], '#fbbf24');
        } else if (v === 'automove') {
            featAutoMove = !featAutoMove;
            localStorage.setItem('chess_assist_feat_automove', featAutoMove ? 'true' : 'false');
            if (!featAutoMove) cancelAutoMove();
            if (!isPanelHidden) setStatus('🤖', featAutoMove ? 'Авто-ход: вкл (будет жать клетки)' : 'Авто-ход: выкл', [], '#00d4ff');
        } else if (v === 'matehunt') {
            featMateHunt = !featMateHunt;
            localStorage.setItem('chess_assist_feat_matehunt', featMateHunt ? 'true' : 'false');
            if (!isPanelHidden) setStatus('♜', featMateHunt ? 'Глубокий поиск мата: вкл' : 'Глубокий поиск мата: выкл', [], '#00d4ff');
        } else if (v === 'hiddenrun') {
            featHiddenRun = !featHiddenRun;
            localStorage.setItem('chess_assist_feat_hiddenrun', featHiddenRun ? 'true' : 'false');
            if (!isPanelHidden) setStatus('🙈', featHiddenRun ? 'Работа при скрытом меню: вкл' : 'Работа при скрытом меню: выкл', [], '#00d4ff');
        } else if (v === 'keysonly') {
            // безопасный режим и «классика» блокируют одни и те же клавиши —
            // снимаем классику, иначе выключение ничего не изменит
            if (featClassic) setClassicMode(false);
            featKeysOnly = !featKeysOnly;
            localStorage.setItem('chess_assist_feat_keysonly', featKeysOnly ? 'true' : 'false');
            if (!isPanelHidden) setStatus('🔑',
                featKeysOnly ? 'Только бинды J K F1 F2 F3 [ O'
                    : 'Все бинды включены' + (featRoundAsk ? ' (цвет/переворот заблокированы 🔁)' : ''), [], '#fbbf24');
        } else if (v === 'rumble') {
            featRumble = !featRumble;
            localStorage.setItem('chess_assist_feat_rumble', featRumble ? 'true' : 'false');
            if (featRumble) ensureRumbleWorkers(); else stopRumbleWorkers();
            if (!isPanelHidden) setStatus('⚔️', featRumble ? `Борьба вкл · ${RUMBLE_SIZE} движка` : 'Борьба выкл', [], '#ff9e64');
        } else if (['repeat','clock','material','random','coords','pawnstruct','fastrating','movelog'].includes(v)) {
            let val;
            switch (v) {
                case 'repeat': featRepeat = !featRepeat; val = featRepeat; break;
                case 'clock': featMoveClock = !featMoveClock; val = featMoveClock; break;
                case 'material': featMaterial = !featMaterial; val = featMaterial; break;
                case 'random': featRandom = !featRandom; val = featRandom; break;
                case 'coords': featCoords = !featCoords; val = featCoords; break;
                case 'pawnstruct': featPawnStruct = !featPawnStruct; val = featPawnStruct; break;
                case 'fastrating': featFastRating = !featFastRating; val = featFastRating; break;
                default: featMoveLog = !featMoveLog; val = featMoveLog;
            }
            localStorage.setItem(`chess_assist_feat_${v}`, val ? 'true' : 'false');
            if (v === 'coords') renderCoords();
            if (['clock','material','pawnstruct','movelog'].includes(v)) renderInsight();
        } else {
            featShake = !featShake;
            localStorage.setItem('chess_assist_feat_shake', featShake ? 'true' : 'false');
            if (featShake) flashScreen('rgba(0,220,255,0.4)');
            else fxFlash.classList.remove('show');
        }
        markFeatureTabs();
        redrawActiveLine();
        if (!isPanelHidden) {
            const on = [featCombo ? 'КОМБО' : '', featKing ? 'король' : '', featStale ? 'пат-радар' : '', featEval ? 'оценка' : '',
                featRating ? 'ходы' : '', featNextCheck ? 'шах' : '', featGraph ? 'график' : '',
                featAlerts ? 'зевки' : '', featSound ? 'звук' : '', featConfetti ? 'конфетти' : '',
                featMood ? 'настроение' : '', featChat ? 'комментатор' : '', featShake ? 'вспышка' : '',
                featPawnRadar ? 'пешки' : '', featThreatRadar ? 'угрозы' : '', featHang ? 'висящие' : '',
                featReply ? 'ответ' : '', featOnly ? 'единственный' : '', featAutoJ ? 'авто-J' : '',
                featClassic ? 'КЛАССИКА' : '', featCache ? 'кэш' : '', featGifts ? 'подарки' : '',
                featBookLine ? 'линия' : '', featBookAll ? 'все дебюты' : '',
                featRepeat ? 'повтор' : '', featMoveClock ? 'таймер' : '',
                featMaterial ? 'материал' : '', featRandom ? 'рандом' : '', featCoords ? 'координаты' : '',
                featPawnStruct ? 'пешки+' : '', featFastRating ? 'быстро' : '', featMoveLog ? 'лента' : '',
                featRumble ? 'борьба⚔️' : '', featRoundAsk ? 'новый раунд🔁' : '',
                featAutoMove ? 'авто-ход🤖' : '', featHiddenRun ? 'скрытно🙈' : '', featMateHunt ? 'мат♜' : '', featKeysOnly ? 'только бинды🔑' : ''].filter(Boolean);
            setStatus('⚙', `Фишки: ${on.length ? on.join(', ') : 'выкл'}`, [], '#fbbf24');
        }
    }
    if (featureTabs) featureTabs.addEventListener('click', onFeatureTabClick);
    if (radarTabs) radarTabs.addEventListener('click', onFeatureTabClick);
    if (utilTabs) utilTabs.addEventListener('click', onFeatureTabClick);
    if (funTabs) funTabs.addEventListener('click', onFeatureTabClick);
    if (bottomTabs) bottomTabs.addEventListener('click', onFeatureTabClick);

    function applyTimeStatus() {
        if (!isPanelHidden) setStatus('⏱',
            `J: ${(engineMoveTime / 1000).toFixed(engineMoveTime % 1000 === 0 ? 0 : 1)} с · K: ${(Math.max(3500, engineMoveTime) / 1000).toFixed(1)} с · F1: ${(Math.max(6000, engineMoveTime) / 1000).toFixed(1)} с`,
            [], '#fbbf24');
    }
    timeSelect.addEventListener('change', () => {
        updateCustomBox();
        if (timeSelect.value === 'custom') {
            timeIsCustom = true;
            localStorage.setItem('chess_assist_time_custom', 'true');
            timeCustomInput.value = String(engineMoveTime);
            if (!isPanelHidden) setStatus('⏱', `Своё время: ${engineMoveTime} мс`, [], '#fbbf24');
            return;
        }
        timeIsCustom = false;
        localStorage.setItem('chess_assist_time_custom', 'false');
        engineMoveTime = parseInt(timeSelect.value, 10) || 500;
        localStorage.setItem('chess_assist_time', String(engineMoveTime));
        applyTimeStatus();
    });
    timeCustomInput.addEventListener('change', () => {
        let v = parseInt(timeCustomInput.value, 10);
        if (!Number.isFinite(v) || v < 100) v = 100;
        if (v > 120000) v = 120000;
        timeCustomInput.value = String(v);
        engineMoveTime = v; timeIsCustom = true;
        localStorage.setItem('chess_assist_time', String(v));
        localStorage.setItem('chess_assist_time_custom', 'true');
        applyTimeStatus();
    });

    depthSelect.addEventListener('change', () => {
        updateCustomBox();
        if (depthSelect.value === 'custom') {
            depthIsCustom = true;
            localStorage.setItem('chess_assist_depth_custom', 'true');
            depthCustomInput.value = String(engineDepth);
            if (!isPanelHidden) setStatus('📏', `Своя глубина: d${engineDepth}`, [], '#fbbf24');
            return;
        }
        depthIsCustom = false;
        localStorage.setItem('chess_assist_depth_custom', 'false');
        engineDepth = parseInt(depthSelect.value, 10) || 86;
        localStorage.setItem('chess_assist_depth', String(engineDepth));
        if (!isPanelHidden) setStatus('📏', engineDepth === 86 ? 'Глубина: авто' : `Глубина: d${engineDepth}`, [], '#fbbf24');
    });
    depthCustomInput.addEventListener('change', () => {
        let v = parseInt(depthCustomInput.value, 10);
        if (!Number.isFinite(v) || v < 4) v = 4;
        if (v > 500) v = 500;
        depthCustomInput.value = String(v);
        engineDepth = v; depthIsCustom = true;
        localStorage.setItem('chess_assist_depth', String(v));
        localStorage.setItem('chess_assist_depth_custom', 'true');
        if (!isPanelHidden) setStatus('📏', `Своя глубина: d${v}`, [], '#fbbf24');
    });
    hashSelect.addEventListener('change', () => {
        engineHash = parseInt(hashSelect.value, 10) || 256;
        localStorage.setItem('chess_assist_hash', String(engineHash));
        engineCache.clear(); cacheHits = 0;
        try { engine.postMessage(`setoption name Hash value ${engineHash}`); } catch (e) {}
        if (!isPanelHidden) setStatus('💾', `Память движка: ${engineHash} МБ · кэш очищен`, [], '#fbbf24');
    });
    // ── конец настроек ───────────────────────────────────────────

    // ── КОНЕЦ ДОБАВЛЕНИЯ v44.1 (часть 2) ──────────────────────────

    const statusBox = document.createElement('div');
    statusBox.className = 'status-box';
    statusBox.innerHTML = '<span class="piece-icon">♟️</span> Init engine...';
    shadow.appendChild(statusBox);

    const highlightLayer = document.createElement('div');
    highlightLayer.className = 'highlight-layer';
    shadow.appendChild(highlightLayer);

    const qualityLayer = document.createElement('div');
    qualityLayer.className = 'quality-layer';
    shadow.appendChild(qualityLayer);

    const pawnLayer = document.createElement('div');
    pawnLayer.className = 'pawn-layer';
    shadow.appendChild(pawnLayer);

    const coordLayer = document.createElement('div');
    coordLayer.className = 'coord-layer';
    shadow.appendChild(coordLayer);

    const threatLayer = document.createElement('div');
    threatLayer.className = 'pawn-layer';
    shadow.appendChild(threatLayer);

    const hangLayer = document.createElement('div');
    hangLayer.className = 'pawn-layer';
    shadow.appendChild(hangLayer);

    const giftLayer = document.createElement('div');
    giftLayer.className = 'pawn-layer';
    shadow.appendChild(giftLayer);

    const replyLayer = document.createElement('div');
    replyLayer.className = 'reply-layer';
    shadow.appendChild(replyLayer);

    // ── карточка оценки и статистики ────────────────────────────
    const insightCard = document.createElement('div');
    insightCard.className = 'insight-card';
    insightCard.innerHTML =
        '<div class="insight-head"><span class="insight-sub">оценка</span><span class="insight-eval">0.00</span></div>' +
        '<svg class="insight-graph" viewBox="0 0 200 40" preserveAspectRatio="none"></svg>' +
        '<div class="insight-stats"></div>' +
        '<div class="insight-extra"></div>' +
        '<div class="insight-movelog"></div>';
    shadow.appendChild(insightCard);
    const insightEvalEl = insightCard.querySelector('.insight-eval');
    const insightGraphEl = insightCard.querySelector('.insight-graph');
    const insightStatsEl = insightCard.querySelector('.insight-stats');
    const insightExtraEl = insightCard.querySelector('.insight-extra');
    const insightMoveLogEl = insightCard.querySelector('.insight-movelog');

    const alertBanner = document.createElement('div');
    alertBanner.className = 'alert-banner';
    shadow.appendChild(alertBanner);

    const futureRibbon = document.createElement('div');
    futureRibbon.className = 'future-ribbon';
    shadow.appendChild(futureRibbon);

    const mateCounter = document.createElement('div');
    mateCounter.className = 'mate-counter';    mateCounter.innerHTML = '<span class="mate-num">0</span><span class="mate-txt"><span class="mate-title">—</span><span class="mate-sub">форсированный мат</span></span>';
    shadow.appendChild(mateCounter);
    const mateNumEl = mateCounter.querySelector('.mate-num');
    const mateTitleEl = mateCounter.querySelector('.mate-title');

    const bookRibbon = document.createElement('div');
    bookRibbon.className = 'book-ribbon';
    shadow.appendChild(bookRibbon);

    // ── весёлые эффекты: DOM ────────────────────────────────────
    const confettiCanvas = document.createElement('canvas');
    confettiCanvas.className = 'confetti-canvas';
    shadow.appendChild(confettiCanvas);
    const cctx = confettiCanvas.getContext('2d');

    const moodChip = document.createElement('div');
    moodChip.className = 'mood-chip';
    moodChip.innerHTML = '<span class="mood-emoji">😐</span><span class="mood-word">РОВНО</span>';
    shadow.appendChild(moodChip);
    const moodEmojiEl = moodChip.querySelector('.mood-emoji');
    const moodWordEl = moodChip.querySelector('.mood-word');

    const chatBubble = document.createElement('div');
    chatBubble.className = 'chat-bubble';
    shadow.appendChild(chatBubble);

    const fxFlash = document.createElement('div');
    fxFlash.className = 'fx-flash';
    shadow.appendChild(fxFlash);

    // ── диалог «новый раунд: вы всё ещё белый/чёрный?» ─────────────
    const roundModal = document.createElement('div');
    roundModal.className = 'round-modal';
    roundModal.innerHTML =
        '<div class="round-card">' +
        '<div class="round-title">🔁 Обнаружен новый раунд</div>' +
        '<div class="round-sub"></div>' +
        '<div class="round-actions">' +
        '<div class="round-btn yes" data-a="yes">Да</div>' +
        '<div class="round-btn no" data-a="no">Нет</div>' +
        '</div></div>';
    shadow.appendChild(roundModal);
    const roundQuestionEl = roundModal.querySelector('.round-sub');
    const roundYesBtn = roundModal.querySelector('.round-btn.yes');
    const roundNoBtn = roundModal.querySelector('.round-btn.no');

    function showRoundModal() {
        const wasWhite = myColor === 'w';
        roundQuestionEl.textContent = `Вы всё ещё ${wasWhite ? 'белый' : 'чёрный'}?`;
        roundYesBtn.textContent = `Да, ${wasWhite ? 'белый' : 'чёрный'}`;
        roundNoBtn.textContent = `Нет, я ${wasWhite ? 'чёрный' : 'белый'}`;
        roundModalOpen = true;
        roundModal.classList.add('visible');
        if (!isPanelHidden) setStatus('🔁', 'Новый раунд: подтвердите цвет', [], '#fbbf24');
    }

    function answerRound(yes) {
        roundModal.classList.remove('visible');
        roundModalOpen = false;
        if (!yes) {
            applyColorSwap();
        } else {
            syncFlipToColor();
            if (!isPanelHidden) {
                setStatus('🔁', `Цвет подтверждён: ${myColor === 'w' ? 'White' : 'Black'}`, [], '#00ff88');
            }
        }
        const fen = getFEN();
        const fm = parseInt((fen || '').split(' ')[5], 10) || 1;
        lastRoundFullmove = fm;
        saveRoundState(fm, fen ? fenKeyOf(fen) : '');
    }

    roundModal.addEventListener('click', (e) => {
        const btn = e.target.closest('.round-btn');
        if (!btn) return;
        answerRound(btn.dataset.a === 'yes');
    });

    renderInsight();

    function clearQualityBadge() {
        if (qualityTimer) { clearTimeout(qualityTimer); qualityTimer = null; }
        qualityLayer.innerHTML = '';
    }

    function makeQualityBadge(kind) {
        const info = MOVE_CLASSES[kind] || MOVE_CLASSES.good;
        const el = document.createElement('div');
        el.className = `hl-qbadge q-${kind}`;
        el.textContent = info.text;
        el.title = info.label;
        return el;
    }

    // показать метку сыгранного хода на клетке назначения
    function showMoveQuality(sq, kind, autoHide = 12000) {
        clearQualityBadge();
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode || !sq) return;
        const rect = boardNode.getBoundingClientRect();
        qualityLayer.style.left = `${rect.left + window.scrollX}px`;
        qualityLayer.style.top = `${rect.top + window.scrollY}px`;
        qualityLayer.style.width = `${rect.width}px`;
        qualityLayer.style.height = `${rect.height}px`;

        const coords = getSquareCoords(sq, boardNode);
        const holder = document.createElement('div');
        holder.style.position = 'absolute';
        holder.style.left = `${coords.col * 12.5}%`;
        holder.style.top = `${coords.row * 12.5}%`;
        holder.style.width = '12.5%';
        holder.style.height = '12.5%';
        holder.appendChild(makeQualityBadge(kind));
        qualityLayer.appendChild(holder);
        if (autoHide > 0) qualityTimer = setTimeout(clearQualityBadge, autoHide);
    }

    // ── оценка для графика (всегда с точки зрения белых) ────────
    function evalForWhite(fen, ev) {
        const cp = evalToCp(ev);
        const turn = (fen || '').split(' ')[1];
        const v = turn === 'w' ? cp : -cp;
        return Math.max(-1000, Math.min(1000, v));
    }

    function pushEvalPoint(fen, ev) {
        if (!fen || !ev) return;
        evalHistory.push(evalForWhite(fen, ev));
        if (evalHistory.length > 80) evalHistory.shift();
        renderInsight();
        renderMood();
    }

    function renderInsight() {
        if (!insightCard) return;
        const any = featGraph || featMoveClock || featMaterial || featPawnStruct || featMoveLog;
        const show = any && !isPanelHidden;
        insightCard.classList.toggle('visible', show);
        if (!show) return;

        const last = evalHistory.length ? evalHistory[evalHistory.length - 1] : 0;
        insightEvalEl.textContent = `${last > 0 ? '+' : ''}${(last / 100).toFixed(2)}`;
        insightEvalEl.style.color = tc(last > 20 ? '#00ff88' : last < -20 ? '#ff5c5c' : '#e2e8f0');

        const pts = evalHistory.slice(-40);
        const n = pts.length;
        const step = n > 1 ? 200 / (n - 1) : 0;
        let line = '';
        pts.forEach((cp, i) => {
            const x = n > 1 ? i * step : 100;
            const y = 20 - (Math.max(-800, Math.min(800, cp)) / 800) * 18;
            line += `${i ? ' L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
        });
        const area = n ? `${line} L200,20 L0,20 Z` : '';
        const good = last >= 0;
        insightGraphEl.innerHTML =
            '<line x1="0" y1="20" x2="200" y2="20" stroke="rgba(255,255,255,0.12)" stroke-dasharray="3 3"/>' +
            (n ? `<path d="${area}" fill="${tc(good ? 'rgba(0,255,136,0.12)' : 'rgba(255,92,92,0.12)')}"/>` +
                `<path d="${line}" fill="none" stroke="${tc(good ? '#00ff88' : '#ff5c5c')}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '');

        const fmt = (side) => {
            const st = qualityStats[side];
            const parts = QUALITY_KEYS.filter(k => st[k] > 0).map(k => {
                const info = MOVE_CLASSES[k];
                return `<span class="q" style="color:${tc(info.color)}"><i>${info.text}</i>${st[k]}</span>`;
            });
            return parts.length ? parts.join(' ') : '<span class="q">—</span>';
        };
        insightGraphEl.style.display = featGraph ? '' : 'none';
        insightStatsEl.style.display = featGraph ? '' : 'none';
        insightStatsEl.innerHTML = `<span>я ${fmt('me')}</span><span>он ${fmt('opp')}</span>`;
        renderInsightExtra();
    }

    function getMaterialBalance(fen) {
        const b = parseFenToBoard(fen);
        let w = 0, bl = 0;
        for (const sq in b) {
            const p = b[sq];
            const v = PIECE_VALUES[p.toLowerCase()] || 0;
            if (p === p.toUpperCase()) w += v; else bl += v;
        }
        const diff = myColor === 'w' ? w - bl : bl - w;
        return diff;
    }

    function getPawnStruct(fen) {
        const b = parseFenToBoard(fen);
        const files = [0, 0, 0, 0, 0, 0, 0, 0];
        for (const sq in b) {
            const p = b[sq];
            const mine = myColor === 'w' ? p === 'P' : p === 'p';
            if (mine) files[sq.charCodeAt(0) - 97]++;
        }
        let iso = 0, dbl = 0;
        for (let f = 0; f < 8; f++) {
            if (files[f] > 1) dbl += files[f] - 1;
            if (files[f] > 0 && (f === 0 || files[f - 1] === 0) && (f === 7 || files[f + 1] === 0)) iso++;
        }
        return { iso, dbl };
    }

    function renderInsightExtra() {
        if (!insightExtraEl) return;
        const fen = getFEN();
        const parts = [];
        if (featMoveClock && lastFenChangeAt) {
            const sec = Math.floor((Date.now() - lastFenChangeAt) / 1000);
            parts.push(`⏱ ${sec}s`);
        }
        if (featMaterial && fen) {
            const d = getMaterialBalance(fen);
            parts.push(`⚖ ${d >= 0 ? '+' : ''}${d.toFixed(1)}`);
        }
        if (featPawnStruct && fen) {
            const ps = getPawnStruct(fen);
            parts.push(`♟ iso${ps.iso}/dbl${ps.dbl}`);
        }
        insightExtraEl.innerHTML = parts.map(p => `<span>${p}</span>`).join('');
        insightMoveLogEl.innerHTML = featMoveLog
            ? moveLog.slice(-14).map(m => {
                const info = MOVE_CLASSES[m.kind] || MOVE_CLASSES.good;
                return `<span class="ml-chip" style="color:${tc(info.color)}">${info.text} ${m.uci}</span>`;
            }).join('') : '';
    }

    function renderCoords() {
        if (!coordLayer) return;
        coordLayer.innerHTML = '';
        if (!featCoords || isPanelHidden) return;
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode) return;
        const rect = boardNode.getBoundingClientRect();
        coordLayer.style.left = `${rect.left + window.scrollX}px`;
        coordLayer.style.top = `${rect.top + window.scrollY}px`;
        coordLayer.style.width = `${rect.width}px`;
        coordLayer.style.height = `${rect.height}px`;
        let html = '';
        for (let r = 1; r <= 8; r++) {
            const c = getSquareCoords('a' + r, boardNode);
            html += `<span class="coord coord-rank" style="top:${(c.row * 12.5 + 6.25).toFixed(2)}%">${r}</span>`;
        }
        for (let f = 0; f < 8; f++) {
            const sq = String.fromCharCode(97 + f) + '1';
            const c = getSquareCoords(sq, boardNode);
            html += `<span class="coord coord-file" style="left:${(c.col * 12.5 + 6.25).toFixed(2)}%">${sq[0]}</span>`;
        }
        coordLayer.innerHTML = html;
    }

    function checkRepeat(fen) {
        if (!featRepeat || !fen) return;
        const key = fenKeyOf(fen);
        if (key === lastFenKeySeen) return;
        lastFenKeySeen = key;
        const n = (positionSeen.get(key) || 0) + 1;
        positionSeen.set(key, n);
        if (n >= 3 && key !== lastRepeatKey) {
            lastRepeatKey = key;
            showAlert('ПОВТОРЕНИЕ ПОЗИЦИИ', 'ничья по троекратному повтору', '#fbbf24', 'rgba(251,191,36,0.5)');
        }
    }

    function recordMoveLog(kind, uci, isOpponent) {
        if (!featMoveLog) return;
        moveLog.push({ kind, uci, side: isOpponent ? 'opp' : 'me' });
        if (moveLog.length > 40) moveLog.shift();
        renderInsightExtra();
    }

    function recordQuality(kind, isOpponent) {
        if (!QUALITY_KEYS.includes(kind)) return;
        qualityStats[isOpponent ? 'opp' : 'me'][kind]++;
        renderInsight();
    }

    // ── звук и баннер ───────────────────────────────────────────
    function ensureAudio() {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();
        } catch (e) {}
    }

    function playBeep(good) {
        try {
            ensureAudio();
            if (!audioCtx) return;
            const t = audioCtx.currentTime;
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(good ? 880 : 220, t);
            if (good) osc.frequency.exponentialRampToValueAtTime(1320, t + 0.12);
            else osc.frequency.exponentialRampToValueAtTime(150, t + 0.18);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(t);
            osc.stop(t + 0.36);
        } catch (e) {}
    }

    function showAlert(text, sub, color, glow) {
        if (!alertBanner) return;
        alertBanner.innerHTML = `<span style="color:${tc(color)}">${text}</span><span class="alert-sub">${sub}</span>`;
        alertBanner.style.borderColor = tc(color);
        alertBanner.style.boxShadow = `0 0 30px ${tc(glow)}, 0 8px 32px rgba(0,0,0,0.6)`;
        alertBanner.classList.add('show');
        if (alertTimer) clearTimeout(alertTimer);
        alertTimer = setTimeout(() => alertBanner.classList.remove('show'), 2600);
    }

    // ── весёлые эффекты: логика ─────────────────────────────────
    let confettiParts = [], confettiRaf = null;
    let chatTimer = null, flashTimer = null, shakeTimer = null;
    let lastMateFen = '';

    function sizeConfetti() { confettiCanvas.width = window.innerWidth; confettiCanvas.height = window.innerHeight; }
    window.addEventListener('resize', sizeConfetti);
    sizeConfetti();

    function burstConfetti(cx, cy, n) {
        if (!featConfetti || isPanelHidden) return;
        const colors = ['#00d4ff', '#fbbf24', '#a855f7', '#00ff88', '#ff5c5c', '#58a6ff', '#f0a35e'];
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7;
            confettiParts.push({
                x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 5,
                g: 0.22 + Math.random() * 0.12, life: 1, decay: 0.010 + Math.random() * 0.012,
                size: 4 + Math.random() * 6, color: colors[(Math.random() * colors.length) | 0],
                rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3
            });
        }
        if (!confettiRaf) confettiRaf = requestAnimationFrame(stepConfetti);
    }
    function stepConfetti() {
        cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        confettiParts = confettiParts.filter(p => p.life > 0 && p.y < confettiCanvas.height + 40);
        for (const p of confettiParts) {
            p.vy += p.g; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.rot += p.vr; p.life -= p.decay;
            cctx.save();
            cctx.globalAlpha = Math.max(0, Math.min(1, p.life));
            cctx.translate(p.x, p.y); cctx.rotate(p.rot);
            cctx.fillStyle = p.color;
            cctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
            cctx.restore();
        }
        if (confettiParts.length) confettiRaf = requestAnimationFrame(stepConfetti);
        else { confettiRaf = null; cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height); }
    }
    function celebrate(big) { burstConfetti(window.innerWidth / 2, window.innerHeight * 0.32, big ? 140 : 70); }

    function renderMood() {
        if (!moodChip) return;
        const show = featMood && !isPanelHidden && evalHistory.length > 0;
        moodChip.classList.toggle('visible', show);
        if (!show) return;
        const last = evalHistory[evalHistory.length - 1];
        const adv = myColor === 'w' ? last : -last;
        let emoji, word, color;
        if (adv >= 900) { emoji = '🤩'; word = 'МАТ!'; color = '#00ff88'; }
        else if (adv <= -900) { emoji = '☠️'; word = 'КАПЕЦ'; color = '#ff5c5c'; }
        else if (adv > 300) { emoji = '😎'; word = 'ДОМИНИРУЕМ'; color = '#00ff88'; }
        else if (adv > 100) { emoji = '🙂'; word = 'ЛУЧШЕ'; color = '#7ee787'; }
        else if (adv > -100) { emoji = '😐'; word = 'РОВНО'; color = '#cbd5e1'; }
        else if (adv > -300) { emoji = '😬'; word = 'ТРЕВОЖНО'; color = '#f2cc60'; }
        else { emoji = '😰'; word = 'ПЛОХО'; color = '#ff9e64'; }
        moodEmojiEl.textContent = emoji;
        moodWordEl.textContent = word;
        moodWordEl.style.color = tc(color);
    }

    function updateMateCounter(ev, fen) {
        if (!mateCounter) return;
        const show = featMate && !isPanelHidden && ev && ev.isMate;
        mateCounter.classList.toggle('visible', show);
        if (!show) return;
        const plies = Math.abs(ev.mateIn);
        const moves = Math.max(1, Math.ceil(plies / 2));
        const turn = (fen || '').split(' ')[1];
        const sideIsUs = turn === myColor;
        const weWin = (ev.mateIn > 0) === sideIsUs;
        mateNumEl.textContent = String(moves);
        mateTitleEl.textContent = weWin ? 'ОН БОЛЬШЕ НЕ МОЖЕТ' : 'Я БОЛЬШЕ НЕ МОГУ';
        mateCounter.classList.toggle('win', weWin);
        mateCounter.classList.toggle('lose', !weWin);
    }

    const CHAT_LINES = {
        myBlunder: ['ой… 😅', 'это было больно', 'ну ты даёшь', 'ферзь плачет', 'бывает…'],
        myMistake: ['хм, спорно', 'не уверен…', 'так себе идея'],
        myBrilliant: ['ВАУ! 🔥', 'гениально!', 'вот это ход!', 'красиво 👌'],
        oppBlunder: ['СПАСИБО 😂', 'он зевнул!', 'подарок! 🎁', 'берём!', 'сам принёс'],
        oppMistake: ['ошибся!', 'можно наказать', 'шанс!'],
        mate: ['ШАХ И МАТ, ДЕЛО ТАБАК 😎', 'GG!', 'мат найден!'],
        check: ['шах!', 'по королю!']
    };
    function sayChat(kind) {
        if (!featChat || isPanelHidden || !chatBubble) return;
        const pool = CHAT_LINES[kind];
        if (!pool) return;
        const line = pool[(Math.random() * pool.length) | 0];
        chatBubble.innerHTML = `<span class="cb-tag">💬 комментатор</span>${line}`;
        chatBubble.classList.add('show');
        if (chatTimer) clearTimeout(chatTimer);
        chatTimer = setTimeout(() => chatBubble.classList.remove('show'), 3000);
    }

    function flashScreen(color) {
        if (!featShake || isPanelHidden || !fxFlash) return;
        fxFlash.style.background = `radial-gradient(ellipse at center, transparent 35%, ${color} 130%)`;
        fxFlash.classList.add('show');
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => fxFlash.classList.remove('show'), 120);
        if (insightCard) {
            insightCard.classList.remove('ca-shake');
            void insightCard.offsetWidth;
            insightCard.classList.add('ca-shake');
            if (shakeTimer) clearTimeout(shakeTimer);
            shakeTimer = setTimeout(() => insightCard.classList.remove('ca-shake'), 450);
        }
    }

    function playFanfare() {
        if (!featSound || isPanelHidden) return;
        try {
            ensureAudio(); if (!audioCtx) return;
            const notes = [523.25, 659.25, 783.99, 1046.5], t0 = audioCtx.currentTime;
            notes.forEach((f, i) => {
                const o = audioCtx.createOscillator(), g = audioCtx.createGain();
                o.type = 'triangle'; o.frequency.value = f;
                const t = t0 + i * 0.09;
                g.gain.setValueAtTime(0.0001, t);
                g.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
                o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 0.24);
            });
        } catch (e) {}
    }
    function playSad() {
        if (!featSound || isPanelHidden) return;
        try {
            ensureAudio(); if (!audioCtx) return;
            const notes = [392, 311, 233], t0 = audioCtx.currentTime;
            notes.forEach((f, i) => {
                const o = audioCtx.createOscillator(), g = audioCtx.createGain();
                o.type = 'sawtooth'; o.frequency.value = f;
                const t = t0 + i * 0.14;
                g.gain.setValueAtTime(0.0001, t);
                g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
                o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 0.32);
            });
        } catch (e) {}
    }

    // ── радары угроз: пешки / все фигуры соперника + висящие фигуры ──
    const RADAR_PIECE_ICONS = { 'P': '♙', 'N': '♘', 'B': '♗', 'R': '♖', 'Q': '♕', 'K': '♔', 'p': '♟', 'n': '♞', 'b': '♝', 'r': '♜', 'q': '♛', 'k': '♚' };

    function computeRadarMoves(fen, onlyPawns) {
        if (typeof Chess === 'undefined' || !fen) return [];
        const opp = myColor === 'w' ? 'b' : 'w';
        const parts = fen.split(' ');
        if (parts.length < 4) return [];
        parts[1] = opp;   // отдаём ход сопернику — все легальные ходы (с учётом связок)
        try {
            const g = new Chess(parts.join(' '));
            const mv = g.moves({ verbose: true });
            return onlyPawns ? mv.filter(m => m.piece === 'p') : mv;
        } catch (e) { return []; }
    }
    function getPawnRadarMoves(fen) { return computeRadarMoves(fen, true); }
    function getThreatRadarMoves(fen) { return computeRadarMoves(fen, false); }

    function drawRadar(layer, fen, moves) {
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode || !fen) { layer.innerHTML = ''; return 0; }
        const rect = boardNode.getBoundingClientRect();
        layer.style.left = `${rect.left + window.scrollX}px`;
        layer.style.top = `${rect.top + window.scrollY}px`;
        layer.style.width = `${rect.width}px`;
        layer.style.height = `${rect.height}px`;
        const board = parseFenToBoard(fen);
        const isOwn = ch => myColor === 'w' ? (!!ch && ch === ch.toUpperCase()) : (!!ch && ch === ch.toLowerCase());
        const seen = new Set();
        let html = '', dangers = 0;
        for (const m of moves) {
            const cap = /[ce]/.test(m.flags);
            const target = board[m.to];
            const danger = cap && isOwn(target);
            const kind = danger ? 'd' : cap ? 'c' : 'p';
            const key = m.to + kind;
            if (seen.has(key)) continue;
            seen.add(key);
            const c = getSquareCoords(m.to, boardNode);
            const style = `left:${c.col * 12.5}%;top:${c.row * 12.5}%`;
            if (danger) {
                dangers++;
                const icon = RADAR_PIECE_ICONS[target] || '♟';
                html += `<div class="pawn-sq pawn-danger" style="${style}"><span class="pawn-badge">${icon}</span></div>`;
            } else if (cap) {
                html += `<div class="pawn-sq pawn-cap" style="${style}"><span class="pawn-dot"></span></div>`;
            } else {
                html += `<div class="pawn-sq pawn-push" style="${style}"><span class="pawn-dot"></span></div>`;
            }
        }
        layer.innerHTML = html;
        return dangers;
    }

    function renderPawnRadar() {
        if (!pawnLayer) return;
        if (!featPawnRadar || isPanelHidden) { pawnLayer.innerHTML = ''; pawnRadarCount = 0; return; }
        const fen = getFEN();
        pawnRadarCount = drawRadar(pawnLayer, fen, getPawnRadarMoves(fen));
    }
    function renderThreatRadar() {
        if (!threatLayer) return;
        if (!featThreatRadar || isPanelHidden) { threatLayer.innerHTML = ''; threatRadarCount = 0; return; }
        const fen = getFEN();
        threatRadarCount = drawRadar(threatLayer, fen, getThreatRadarMoves(fen));
    }

    // висящие фигуры: наши фигуры, атакованные соперником и не защищённые нами
    function renderHang() {
        if (!hangLayer) return;
        if (!featHang || isPanelHidden) { hangLayer.innerHTML = ''; hangCount = 0; return; }
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        const fen = getFEN();
        if (!boardNode || !fen) { hangLayer.innerHTML = ''; return; }
        const rect = boardNode.getBoundingClientRect();
        hangLayer.style.left = `${rect.left + window.scrollX}px`;
        hangLayer.style.top = `${rect.top + window.scrollY}px`;
        hangLayer.style.width = `${rect.width}px`;
        hangLayer.style.height = `${rect.height}px`;
        const board = parseFenToBoard(fen);
        const myWhite = myColor === 'w';
        let html = '', n = 0;
        for (const sq in board) {
            const piece = board[sq];
            const isMine = myWhite ? piece === piece.toUpperCase() : piece === piece.toLowerCase();
            if (!isMine || piece.toLowerCase() === 'k') continue;
            if (!isSquareAttackedByEnemy(sq, !myWhite, board)) continue;   // не атакована
            if (isSquareAttackedByEnemy(sq, myWhite, board)) continue;      // защищена
            const c = getSquareCoords(sq, boardNode);
            n++;
            html += `<div class="pawn-sq hang-sq" style="left:${c.col * 12.5}%;top:${c.row * 12.5}%"><span class="hang-badge">!</span></div>`;
        }
        hangLayer.innerHTML = html;
        hangCount = n;
    }

    // «Подарки»: фигуры соперника, которые под нашим боем и не защищены
    function renderGifts() {
        if (!giftLayer) return;
        if (!featGifts || isPanelHidden) { giftLayer.innerHTML = ''; giftCount = 0; return; }
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        const fen = getFEN();
        if (!boardNode || !fen) { giftLayer.innerHTML = ''; return; }
        const rect = boardNode.getBoundingClientRect();
        giftLayer.style.left = `${rect.left + window.scrollX}px`;
        giftLayer.style.top = `${rect.top + window.scrollY}px`;
        giftLayer.style.width = `${rect.width}px`;
        giftLayer.style.height = `${rect.height}px`;
        const board = parseFenToBoard(fen);
        const myWhite = myColor === 'w';
        let html = '', n = 0;
        for (const sq in board) {
            const piece = board[sq];
            const isTheirs = myWhite ? piece === piece.toLowerCase() : piece === piece.toUpperCase();
            if (!isTheirs || piece.toLowerCase() === 'k') continue;
            if (!isSquareAttackedByEnemy(sq, myWhite, board)) continue;      // под нашим боем
            if (isSquareAttackedByEnemy(sq, !myWhite, board)) continue;     // но защищена
            const c = getSquareCoords(sq, boardNode);
            n++;
            html += `<div class="pawn-sq gift-sq" style="left:${c.col * 12.5}%;top:${c.row * 12.5}%"><span class="gift-badge">🎁</span></div>`;
        }
        giftLayer.innerHTML = html;
        giftCount = n;
    }

    // 📖 показать всю дебютную линию вперёд по книге
    function renderBookLine(fen, bookName) {
        if (!bookRibbon) return;
        if (!featBookLine || isPanelHidden || !fen || typeof Chess === 'undefined') {
            bookRibbon.classList.remove('visible'); return;
        }
        let g;
        try { g = new Chess(fen); } catch (e) { bookRibbon.classList.remove('visible'); return; }
        const items = [];
        for (let i = 0; i < 16; i++) {
            const b = getBookMove(g.fen());
            if (!b) break;
            const uci = (b.ucis || [b.uci])[0];
            let mv;
            try { mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); }
            catch (e) { break; }
            if (!mv) break;
            items.push(mv.san);
            if (g.game_over()) break;
        }
        if (!items.length) { bookRibbon.classList.remove('visible'); return; }
        const chips = items.map((san, i) =>
            `<span class="fr-chip"><b style="background:${tc('#f0a35e')};color:${tc('#1a1204')}">${i + 1}</b>${san}</span>`).join('');
        bookRibbon.innerHTML =
            `<div class="fr-title">📖 теория · ${bookName || 'дебют'} · ${items.length} ходов</div>` +
            `<div class="fr-moves">${chips}</div>`;
        bookRibbon.classList.add('visible');
    }
    function hideBookLine() { if (bookRibbon) bookRibbon.classList.remove('visible'); }

    // 📚 показать ВСЕ возможные первые ходы дебютов с подписями
    function renderAllBookLines(fen) {
        if (!bookRibbon) return;
        if (!featBookLine || isPanelHidden || !fen || typeof Chess === 'undefined') {
            bookRibbon.classList.remove('visible'); return;
        }
        const all = getAllBookMoves(fen);
        if (!all.length) { bookRibbon.classList.remove('visible'); return; }
        const groups = [];
        for (const item of all) {
            let g;
            let first;
            try {
                g = new Chess(fen);
                first = g.move({ from: item.uci.slice(0, 2), to: item.uci.slice(2, 4), promotion: item.uci[4] || undefined });
            } catch (e) { first = null; }
            if (!first) continue;
            const sans = [first.san];
            for (let i = 0; i < 8; i++) {
                const b = getBookMove(g.fen());
                if (!b) break;
                const uci = (b.ucis || [b.uci])[0];
                let mv = null;
                try { mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); } catch (e) { mv = null; }
                if (!mv) break;
                sans.push(mv.san);
                if (g.game_over()) break;
            }
            const chips = sans.map((san, i) =>
                `<span class="fr-chip"><b style="background:${tc('#f0a35e')};color:${tc('#1a1204')}">${i + 1}</b>${san}</span>`).join('');
            groups.push(`<div class="fr-group"><b>${item.names.join(' · ') || 'дебют'}</b><div class="fr-moves">${chips}</div></div>`);
        }
        if (!groups.length) { bookRibbon.classList.remove('visible'); return; }
        bookRibbon.innerHTML = `<div class="fr-title">📚 все дебюты на ход · ${groups.length} вариантов</div>` + groups.join('');
        bookRibbon.classList.add('visible');
    }

    setInterval(() => {
        const fen = getFEN();
        tickPreMove(fen);
        // confirmation раунда: состояние живёт в localStorage и переживает reload
        if (featRoundAsk && !roundModalOpen && fen) {
            const fm = parseInt(fen.split(' ')[5], 10) || 1;
            const fk = fenKeyOf(fen);
            if (fm > lastRoundFullmove) {
                lastRoundFullmove = fm;
                roundAskedKey = '';
                saveRoundState(fm, '');
            } else if (fm < lastRoundFullmove && lastRoundFullmove > 1 && roundAskedKey !== fk) {
                roundAskedKey = fk;
                showRoundModal();
            }
        }
        if (autoMovePending && fen && fen !== autoMoveBaseFen) cancelAutoMove();
        // авто-движок работает и при скрытом хелпере
        maybeAutoJ();
        if (isPanelHidden) return;
        const sig = `${fen}|${forceFlipped}|${myColor}`;
        if (fen && fen !== lastClockFen) { lastClockFen = fen; lastFenChangeAt = Date.now(); }
        checkRepeat(fen);
        if (featMoveClock || featMaterial || featPawnStruct) renderInsightExtra();
        if (featPawnRadar && sig !== pawnRadarFen) { pawnRadarFen = sig; renderPawnRadar(); }
        if (featThreatRadar && sig !== threatRadarFen) { threatRadarFen = sig; renderThreatRadar(); }
        if (featHang && sig !== hangFen) { hangFen = sig; renderHang(); }
        if (featGifts && sig !== giftFen) { giftFen = sig; renderGifts(); }
    }, 400);
    window.addEventListener('resize', () => {
        if (featPawnRadar) { pawnRadarFen = ''; renderPawnRadar(); }
        if (featThreatRadar) { threatRadarFen = ''; renderThreatRadar(); }
        if (featHang) { hangFen = ''; renderHang(); }
        if (featGifts) { giftFen = ''; renderGifts(); }
        renderCoords();
        if (featReply && replyLayer.innerHTML) { const u = replyLayer.dataset.uci; if (u) drawReply(u, getFEN()); }
    });

    // ── стрелка «ответ соперника» после нашего хода ─────────────
    function clearReply() { if (replyLayer) { replyLayer.innerHTML = ''; replyLayer.dataset.uci = ''; } }
    function drawReply(uci, fen) {
        if (!replyLayer) return;
        if (!featReply || isPanelHidden || !uci) { clearReply(); return; }
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode) { clearReply(); return; }
        const rect = boardNode.getBoundingClientRect();
        replyLayer.style.left = `${rect.left + window.scrollX}px`;
        replyLayer.style.top = `${rect.top + window.scrollY}px`;
        replyLayer.style.width = `${rect.width}px`;
        replyLayer.style.height = `${rect.height}px`;
        const from = getSquareCoords(uci.slice(0, 2), boardNode);
        const to = getSquareCoords(uci.slice(2, 4), boardNode);
        const fx = (from.col * 12.5 + 6.25) * rect.width / 100, fy = (from.row * 12.5 + 6.25) * rect.height / 100;
        const tx = (to.col * 12.5 + 6.25) * rect.width / 100, ty = (to.row * 12.5 + 6.25) * rect.height / 100;
        replyLayer.dataset.uci = uci;
        replyLayer.innerHTML =
            `<svg style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none">` +
            `<line x1="${fx}" y1="${fy}" x2="${tx}" y2="${ty}" stroke="${tc('rgba(255,120,73,0.9)')}" stroke-width="5" stroke-linecap="round" stroke-dasharray="7,5"/>` +
            `<circle cx="${tx}" cy="${ty}" r="7" fill="${tc('rgba(255,120,73,0.9)')}"/></svg>` +
            `<div class="pawn-sq" style="left:${to.col * 12.5}%;top:${to.row * 12.5}%"><span class="pawn-badge" style="background:${tc('#ff7849')}">↩</span></div>`;
    }

    function setStatus(icon, prefix, movesArray = [], color = '#e2e8f0', borderColor = 'rgba(255, 255, 255, 0.1)') {
        statusBox.style.borderColor = tc(borderColor);
        let movesHtml = '';
        if (movesArray.length > 0) {
            movesHtml = `<span class="move-text">` + movesArray.map(m => `<span style="opacity:0.9">${m}</span>`).join('<span class="arrow-sep">→</span>') + `</span>`;
        }
        statusBox.innerHTML = `<span class="piece-icon">${icon}</span> <span style="color:${tc(color)}; text-transform: uppercase; font-size: 13px; letter-spacing: 1px;">${prefix}</span> ${movesHtml}`;
    }

    function setPanelHidden(hidden) {
        if (!!hidden !== !!isPanelHidden) togglePanel();
    }
    function togglePanel() {
        isPanelHidden = !isPanelHidden;
        uiCustom.stealth = isPanelHidden;
        try { localStorage.setItem(UI_CUSTOM_KEY, JSON.stringify(uiCustom)); } catch (e) {}
        if (isPanelHidden) {
            statusBox.style.opacity = '0';
            statusBox.style.transform = 'translateY(10px)';
            statusBox.style.pointerEvents = 'none';
            // прячем вообще всё: статус, шестерёнку и открытое меню
            gearBtn.style.display = 'none';
            menuPanel.classList.remove('visible');
            gearBtn.classList.remove('open');
            alertBanner.classList.remove('show');
            roundModal.classList.remove('visible');
            roundModalOpen = false;
            moodChip.classList.remove('visible');
            mateCounter.classList.remove('visible');
            chatBubble.classList.remove('show');
            fxFlash.classList.remove('show');
            renderInsight();
            renderPawnRadar();
            renderThreatRadar();
            renderHang();
            renderGifts();
            renderCoords();
            hideBookLine();
            clearReply();
            removeHighlights();
            clearQualityBadge();
            suggestBadge = null;
            hideFutureRibbon();
            clearFuturePlayback();
        } else {
            statusBox.style.opacity = '1';
            statusBox.style.transform = 'translateY(0)';
            gearBtn.style.display = '';
            renderInsight();
            renderMood();
            pawnRadarFen = ''; threatRadarFen = ''; hangFen = ''; giftFen = '';
            renderPawnRadar();
            renderThreatRadar();
            renderHang();
            renderGifts();
            renderCoords();
        }
    }

    // ── ДОБАВЛЕНО v44.3: говорим движку, как играть (UCI-опции) ──
    // Contempt — реальная опция Stockfish: смещает оценку ничьих.
    // + : движок избегает ничьих, играет на победу, активнее идёт в осложнения
    // − : движок охотнее идёт на упрощения/ничью, играет надёжнее
    const STYLE_CONTEMPT = { balanced: 0, aggressive: 40, defensive: -35, gambit: 70, positional: -20, sharp: 55, solid: -55, human: 10, hunter: 65, brilliant: 55 };

    function applyEngineStyle() {
        if (!engine) return false;
        const mod = window.__CHESS_ASSIST_STYLES__ && window.__CHESS_ASSIST_STYLES__[engineStyle];
        const c = mod && typeof mod.contempt === 'number'
            ? mod.contempt : (STYLE_CONTEMPT[engineStyle] || 0);
        // новые сборки зовут опцию Contempt, старые — UCI_Contempt; неизвестную движок просто игнорирует
        engine.postMessage(`setoption name Contempt value ${c}`);
        engine.postMessage(`setoption name UCI_Contempt value ${c}`);
        // полная сила всегда — стиль не должен ослаблять поиск
        engine.postMessage('setoption name Skill Level value 20');
        return true;
    }

    function clearSearchWatchdog() {
        if (searchWatchdog) { clearTimeout(searchWatchdog); searchWatchdog = null; }
    }

    function armSearchWatchdog(ms) {
        clearSearchWatchdog();
        searchWatchdog = setTimeout(() => {
            searchWatchdog = null;
            clearSuggestTimer();
            discardBestmove = false;
            ratingActive = false;
            pendingRating = null;
            isCalculating = false;
            futureActive = false;
            if (!isPanelHidden) setStatus('⚠️', 'Engine timeout — сброс', [], '#ffcc00');
            setTimeout(flushQueuedRating, 0);
        }, ms);
    }

    // ── кэш позиций ──────────────────────────────────────────────
    function cacheKeyOf(fen) {
        // первые 4 поля FEN: доска, чей ход, рокировка, взятие на проходе
        return `${(fen || '').split(' ').slice(0, 4).join(' ')}|${engineStyle}`;
    }
    function storeCache(fen, lines, depth) {
        const key = cacheKeyOf(fen);
        engineCache.delete(key);
        engineCache.set(key, { lines: lines.map(m => ({ ...m })), depth: depth || 0, ts: Date.now() });
        if (engineCache.size > CACHE_LIMIT) {
            const oldest = engineCache.keys().next().value;
            if (oldest) engineCache.delete(oldest);
        }
    }
    function getCache(fen) {
        if (!featCache || featRumble) return null; // в режиме борьбы кэш обходит голосование
        return engineCache.get(cacheKeyOf(fen)) || null;
    }
    function useCache(fen) {
        const hit = getCache(fen);
        if (!hit) return false;
        multipvMoves = hit.lines.map(m => ({ ...m }));
        lastSearchDepth = hit.depth;
        cacheHits++;
        lastWasCacheHit = true;
        return true;
    }

    // единая точка запуска поиска: опции, позиция, лимиты и watchdog
    function startEngineSearch(fen, depth, movetime) {
        if (!engine) return;
        clearSuggestTimer();
        cancelPreMove();
        const tp = ratingActive ? { minTime: 0, multipv: 5 } : TEMPO[tempoMode];
        movetime = Math.max(movetime, tp.minTime);
        if (tempoMode === 'bullet' && !ratingActive && tp.movetimeMax) {
            movetime = Math.min(movetime, Math.round(1 + Math.random() * (tp.movetimeMax - 1)));
        }
        // глубокий мат-поиск: даём движку больше времени/глубины, чтобы видеть мат, как chess.com
        if (featMateHunt && !ratingActive && tempoMode !== 'bullet' && tempoMode !== 'blitz') {
            movetime = Math.max(movetime, tempoMode === 'slow' ? 4000 : 1200);
            depth = Math.max(depth, 240);
        }
        lastSearchFen = fen;
        lastSearchDepth = 0;
        if (featRumble && rumbleWorkers.length === RUMBLE_SIZE && rumbleWorkers.every(w => w && w.ready)) {
            startRumbleSearch(fen, depth, movetime);
            return;
        }
        applyEngineStyle();
        engine.postMessage(`setoption name MultiPV value ${tp.multipv}`);
        engine.postMessage(`position fen ${fen}`);
        engine.postMessage(`go depth ${depth} movetime ${movetime}`);
        armSearchWatchdog(movetime + 5000);
    }
    // ── КОНЕЦ v44.3 ─────────────────────────────────────────────

    function gmFetch(url, responseType) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET', url, responseType,
                onload: function (r) {
                    if (r.status === 200 || r.status === 0) resolve(responseType === 'arraybuffer' ? r.response : r.responseText);
                    else reject(new Error('Status ' + r.status));
                },
                onerror: function (e) { reject(e); }
            });
        });
    }

    let engineGlueCache = [];
    let engineGlueCtx = null;

    function startEngineWorker(glue, wasmUrl, label, usedLocalWasm) {
        if (engine) { try { engine.terminate(); } catch (e) {} engine = null; }
        if (engineInitTimer) { clearTimeout(engineInitTimer); engineInitTimer = null; }
        engine = new Worker(makeWorkerUrl(glue, wasmUrl));

            engine.onmessage = function (e) {
                const line = e.data;
                if (line === 'uciok') {
                    engine.postMessage(`setoption name Hash value ${engineHash}`);
                    engine.postMessage('setoption name Threads value 4');
                    engine.postMessage('setoption name MultiPV value 5');
                    engine.postMessage('isready');
                } else if (line === 'readyok') {
                    if (engineInitTimer) { clearTimeout(engineInitTimer); engineInitTimer = null; }
                    isEngineReady = true;
                    applyEngineStyle(); // применяем сохранённый стиль сразу после инициализации
                    if (featRumble) ensureRumbleWorkers();
                    setStatus('♟️', `Ready (${label})`, ['J: 1', 'K: 3', 'F2: Color', 'F3: Flip'], '#00ff88');
                } else if (line.includes('multipv')) {
                    parseMultiPVLine(line);
                } else if (line.startsWith('bestmove')) {
                    handleSearchComplete();
                }
            };
            engine.onerror = function (err) {
                clearSearchWatchdog();
                ratingActive = false;
                pendingRating = null;
                isCalculating = false;
                console.error('Engine worker error:', err);
                tryFallback('worker error');
            };
            engine.postMessage('uci');
            engineInitTimer = setTimeout(() => {
                if (isEngineReady) return;
                tryFallback('таймаут инициализации');
            }, 10000);
        }

        function tryFallback(reason) {
            if (engineInitTimer) { clearTimeout(engineInitTimer); engineInitTimer = null; }
            console.warn('Engine init problem:', reason, '| glue #' + engineGlueIndex);
            isEngineReady = false;
            if (engineGlueIndex < engineGlueCache.length - 1) {
                engineGlueIndex++;
                const next = engineGlueCache[engineGlueIndex];
                if (!isPanelHidden) setStatus('🔄', `Движок: пробую следующий glue (#${engineGlueIndex + 1})...`, [], '#ffcc00');
                startEngineWorker(next.text, engineGlueCtx.wasmUrl, next.label, engineGlueCtx.usedLocalWasm);
                return;
            }
            if (engineSource === 'nnue') {
                console.warn('[Chess Assist] NNUE engine failed, falling back to GitHub Stockfish 19');
                engineSource = 'github';
                try { localStorage.setItem('chess_assist_engine_src', 'github'); } catch (e) {}
                initEngine();
                return;
            }
            if (!isPanelHidden) setStatus('⚠️', 'Engine error — перезапусти страницу', [], '#ff5555');
        }

    // ── отложенный показ хода (задержка настраивается в TEMPO) ────
    function caAutoDebug(stage, data) {
        const o = Object.assign({ stage: stage, ts: Date.now() }, data || {});
        const s = JSON.stringify(o);
        try {
            const w = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
            w.__CA_AUTO_DEBUG__ = o;
            if (w.document) w.document.documentElement.setAttribute('data-ca-auto-debug', s);
            if (w.localStorage) w.localStorage.setItem('ca_auto_debug', s);
        } catch (e) {}
        try {
            document.documentElement.setAttribute('data-ca-auto-debug', s);
            localStorage.setItem('ca_auto_debug', s);
        } catch (e) {}
    }

    function clearSuggestTimer() {
        if (suggestTimer) { clearTimeout(suggestTimer); suggestTimer = null; }
    }

    // показываем ход из кэша тоже через задержку blitz
    function showBestMoveSoon() {
        if (!TEMPO[tempoMode].delay) { processBestMove(); return; }
        clearSuggestTimer();
        suggestTimer = setTimeout(function () {
            suggestTimer = null;
            processBestMove();
        }, TEMPO[tempoMode].delay);
    }

    // ── авто-ход: реально жмём клетки на доске chess.com ──────────
    function cancelAutoMove() {
        if (autoMoveWatchdog) { clearTimeout(autoMoveWatchdog); autoMoveWatchdog = null; }
        if (autoMoveTimer) { clearTimeout(autoMoveTimer); autoMoveTimer = null; }
        autoMovePending = false;
        autoMoveBaseFen = '';
        cancelPreMove();
    }

    // ── ПреМув: долго думаем серию ходов, потом быстро её проигрываем ──
    function cancelPreMove() {
        if (premoveTimer) { clearTimeout(premoveTimer); premoveTimer = null; }
        premoveQueue = [];
        premoveIndex = 0;
        premoveRunning = false;
        premoveLastFen = '';
    }

    function maybeStartPreMove(uci) {
        if (!featAutoMove || autoMoveMode !== 'pre' || premoveRunning) return;
        if (futureActive || roundModalOpen || featRumble || currentMode !== 'j') return;
        const fen = currentFen || getFEN();
        if (!fen || fen.split(' ')[1] !== myColor) return;
        if (typeof Chess !== 'undefined') {
            try { if (new Chess(fen).game_over()) return; } catch (e) {}
        }
        if (!isPanelHidden) setStatus('⚡', 'ПреМув: считаю серию ходов...', [], '#00d4ff');
        startWholeGame();
    }

    function startPreMovePlayback(moves) {
        cancelPreMove();
        if (!moves || !moves.length) return;
        premoveQueue = moves.slice();
        premoveIndex = 0;
        premoveRunning = true;
        premoveLastFen = currentFen || getFEN();
        if (!isPanelHidden) setStatus('⚡', `ПреМув: ${moves.length} ходов`, moves.slice(0, 6), '#00d4ff');
        playNextPreMove();
    }

    function playNextPreMove() {
        premoveTimer = null;
        if (!premoveRunning || premoveIndex >= premoveQueue.length) { cancelPreMove(); return; }
        const uci = premoveQueue[premoveIndex++];
        if (!playMoveViaBoardApi(uci)) { cancelPreMove(); return; }
        // если соперник не ответил за 8 секунд — сбрасываем серию
        premoveTimer = setTimeout(function () {
            if (premoveRunning) cancelPreMove();
        }, 8000);
    }

    function tickPreMove(fen) {
        if (!premoveRunning || !fen || fen === premoveLastFen) return;
        premoveLastFen = fen;
        if (fen.split(' ')[1] === myColor) {
            if (premoveTimer) { clearTimeout(premoveTimer); premoveTimer = null; }
            playNextPreMove();
        }
    }

    function opponentDifficulty() {
        return Math.max(0, Math.min(1, lastOppDifficulty));
    }

    function heuristicOpponentDifficulty(prevFen, fen) {
        try {
            if (typeof Chess === 'undefined') return 0.5;
            const mv = detectPlayedMove(prevFen, fen);
            if (!mv || !mv.uci || mv.uci.length < 4) return 0.5;
            const chess = new Chess(prevFen);
            const from = mv.uci.slice(0, 2), to = mv.uci.slice(2, 4);
            const captured = chess.get(to);
            const m = chess.move({ from, to, promotion: mv.uci[4] || 'q' });
            if (!m) return 0.5;
            const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
            let d = 0.42;
            if (captured) d += Math.min(0.28, (VAL[captured.type] || 0) * 0.032);
            if (/[+#]/.test(m.san)) d += 0.2;
            if (m.piece === 'k') d += 0.1;
            if (m.piece === 'q') d += 0.08;
            return Math.max(0, Math.min(1, d));
        } catch (e) { return 0.5; }
    }

    function autoMoveDelayMs() {
        const a = isFinite(autoDelayA) ? autoDelayA : 0;
        const plain = (!isFinite(autoDelayB) || autoDelayB <= a)
            ? a : a + Math.random() * (autoDelayB - a);
        if (randomStyle !== 'human') return Math.round(plain * 1000);

        // человечный стиль: сложный ход соперника → длиннее «думаем», зевок → быстрее
        const diff = opponentDifficulty();
        const weight = Math.max(0, humanRandomWeight) / 100;
        const jitter = Math.max(0, humanRandomJitter) / 100;
        const factor = Math.max(0.05, 1 + (diff - 0.5) * 2 * weight);
        const jit = jitter > 0 ? (1 + (Math.random() * 2 - 1) * jitter) : 1;
        return Math.max(0, Math.round(plain * factor * jit * 1000));
    }

    function performAutoMove(uci) {
        autoMoveTimer = null;
        playMoveViaBoardApi(uci);
        autoMoveWatchdog = setTimeout(function () {
            autoMovePending = false;
            autoMoveWatchdog = null;
        }, 3000);
    }

    // Прямой вызов внутреннего API доски: сайт сам добавляет ac-телеметрию
    // и отправляет ход через свой connection — синтетические клики не нужны.
    function playMoveViaBoardApi(uci) {
        if (!uci || uci.length < 4) return false;
        const boardNode = document.querySelector('wc-chess-board, chess-board');
        const g = boardNode && boardNode.game;
        const boardInfo = { found: !!boardNode, game: !!g, moveFn: !!(g && typeof g.move === 'function') };
        console.log('[CA auto] board', boardInfo);
        caAutoDebug('board', boardInfo);
        if (!g || typeof g.move !== 'function') return false;

        let legal = [];
        try { legal = (typeof g.getLegalMoves === 'function' ? g.getLegalMoves() : []) || []; } catch (e) { legal = []; }
        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        const promo = uci.length > 4 ? uci[4].toLowerCase() : '';
        let pick = null;
        for (const m of legal) {
            if (!m || m.from !== from || m.to !== to) continue;
            if (promo) {
                const pm = /=(qrbn)/i.exec(m.san || '');
                if (!pm || pm[1].toLowerCase() !== promo) continue;
            }
            pick = m;
            break;
        }
        const pickInfo = { legal: legal.length, from, to, promo, pick: pick && pick.san };
        console.log('[CA auto] pick', pickInfo);
        caAutoDebug('pick', pickInfo);
        try {
            // userGenerated: true — именно этот флаг заставляет сайт отправить ход на сервер.
            // Для превращений движок доски ждёт поле promotion (q/r/b/n), одного SAN недостаточно.
            if (pick) {
                const out = Object.assign({}, pick, { userGenerated: true });
                if (promo) out.promotion = promo;
                g.move(out);
            } else if (promo) {
                g.move({ from: from, to: to, promotion: promo, userGenerated: true });
            } else {
                g.move(uci); // запасной вариант: некоторые версии движка принимают UCI-строку
            }
            console.log('[CA auto] moved', pick ? pick.san : uci, promo || '');
            caAutoDebug('moved', { move: pick ? pick.san : uci, promotion: promo || null, userGenerated: true });
            return true;
        } catch (e) {
            console.warn('[Chess Assist] board.game.move failed:', e);
            caAutoDebug('error', { message: String(e && e.message || e) });
            return false;
        }
    }

    function maybeAutoMove(uci) {
        if (!featAutoMove || !uci || uci.length < 4) {
            caAutoDebug('disabled', { enabled: featAutoMove, uci: uci });
            return;
        }
        const dbgFen = currentFen || getFEN();
        const info = {
            uci: uci, mode: currentMode, rumble: featRumble, dialog: roundModalOpen,
            turn: dbgFen && dbgFen.split(' ')[1], myColor: myColor,
            pending: autoMovePending, lastKey: autoMoveKey
        };
        console.log('[CA auto] maybe', info);
        caAutoDebug('maybe', info);
        if (roundModalOpen || currentMode !== 'j') {
            caAutoDebug('guard-mode', info);
            return;
        }
        const fen = currentFen || getFEN();
        if (!fen || (autoMoveMode !== 'analysis' && fen.split(' ')[1] !== myColor)) {
            caAutoDebug('guard-turn', info);
            return;
        }
        const key = fenKeyOf(fen) + '|' + uci;
        if (autoMovePending || key === autoMoveKey) {
            caAutoDebug('guard-dup', Object.assign({}, info, { key: key }));
            return;
        }
        if (typeof Chess !== 'undefined') {
            try { if (new Chess(fen).game_over()) { caAutoDebug('guard-over', info); return; } } catch (e) {}
        }
        autoMovePending = true;
        autoMoveBaseFen = fen;
        autoMoveKey = key;
        // bullet: гарантированная задержка 0–100 мс вместо «как только движок готов»
        const wait = tempoMode === 'bullet'
            ? Math.round(Math.random() * 100)
            : autoMoveDelayMs();
        caAutoDebug('scheduled', Object.assign({}, info, { wait: wait, key: key }));
        if (!isPanelHidden) {
            setStatus('🤖', `Авто-ход: ${uci.toUpperCase()}${wait ? ` · через ${(wait / 1000).toFixed(1)} с` : ''}`, [uci], '#00d4ff');
        }
        if (wait > 0) autoMoveTimer = setTimeout(() => performAutoMove(uci), wait);
        else performAutoMove(uci);
    }

    // ── v68.0: общая точка завершения поиска (один движок или борьба) ──
    function handleSearchComplete() {
        clearSearchWatchdog();
        if (discardBestmove) {
            discardBestmove = false;
            ratingActive = false;
            isCalculating = false;
            pendingRating = null;
            clearSuggestTimer();
            return;
        }
        // держим isCalculating=true во время паузы,
        // чтобы auto-J и оценка не запустили новый поиск раньше показа хода
        if (TEMPO[tempoMode].delay && !ratingActive &&
            !(currentMode === 'f1' && futureActive)) {
            clearSuggestTimer();
            suggestTimer = setTimeout(function () {
                suggestTimer = null;
                if (discardBestmove) {
                    discardBestmove = false;
                    ratingActive = false;
                    pendingRating = null;
                    isCalculating = false;
                    return;
                }
                finishSearchNow();
            }, TEMPO[tempoMode].delay);
            return;
        }
        finishSearchNow();
    }

    function finishSearchNow() {
        let continued = false;
        try {
            if (ratingActive) finishRating();
            else if (currentMode === 'f1' && futureActive) continued = stepWholeGame();
            else processBestMove();
        } catch (err) {
            console.error('processBestMove error:', err);
            if (!isPanelHidden) setStatus('⚠️', `Ошибка разбора хода: ${(err && err.message) || err}`, [], '#ff5555');
        } finally {
            ratingActive = false;
            pendingRating = null;
            if (!continued) isCalculating = false;
        }
        if (featCache && !featRumble && lastSearchFen && multipvMoves.length) {
            storeCache(lastSearchFen, multipvMoves, lastSearchDepth);
        }
        setTimeout(flushQueuedRating, 0);
    }

    function makeWorkerUrl(glue, wasmUrl) {
        const glueUrl = URL.createObjectURL(new Blob([glue], { type: 'application/javascript' }));
        return wasmUrl ? (glueUrl + '#' + encodeURIComponent(wasmUrl)) : glueUrl;
    }

    // ── «борьба крутяк»: N воркеров, у каждого свой стиль и голос ─────
    function rumbleRoster() {
        const roster = [];
        for (let i = 0; i < RUMBLE_SIZE; i++) roster.push(RUMBLE_POOL[(rumbleCursor + i) % RUMBLE_POOL.length]);
        rumbleCursor = (rumbleCursor + 1) % RUMBLE_POOL.length;
        return roster;
    }

    function stopRumbleWorkers() {
        rumbleWorkers.forEach(w => { try { w.terminate(); } catch (e) {} });
        rumbleWorkers = [];
        rumbleResults = [];
    }

    function ensureRumbleWorkers() {
        if (rumbleWorkers.length === RUMBLE_SIZE) return;
        if (!engineGlueCache.length || !engineGlueCtx) return; // основной движок ещё грузится — вызовем позже
        stopRumbleWorkers();
        const glue = (engineGlueCache[engineGlueIndex] || engineGlueCache[0]).text;
        const wasmUrl = engineGlueCtx.wasmUrl;
        for (let i = 0; i < RUMBLE_SIZE; i++) {
            let w;
            try { w = new Worker(makeWorkerUrl(glue, wasmUrl)); }
            catch (err) { console.error('Rumble worker init:', err); break; }
            const idx = i;
            w.ready = false;
            w.onmessage = function (e) {
                const line = e.data;
                const slot = rumbleResults[idx];
                if (!slot) return;
                if (line === 'uciok') {
                    const c = STYLE_CONTEMPT[slot.style] || 0;
                    w.postMessage(`setoption name Hash value ${Math.max(32, Math.floor(engineHash / RUMBLE_SIZE))}`);
                    w.postMessage('setoption name Threads value 1');
                    w.postMessage('setoption name MultiPV value 5');
                    w.postMessage(`setoption name Contempt value ${c}`);
                    w.postMessage(`setoption name UCI_Contempt value ${c}`);
                    w.postMessage('setoption name Skill Level value 20');
                    w.postMessage('isready');
                } else if (line === 'readyok') {
                    w.ready = true;
                    if (!isPanelHidden && rumbleWorkers.length === RUMBLE_SIZE && rumbleWorkers.every(x => x.ready)) {
                        setStatus('⚔️', `Борьба готова · ${RUMBLE_SIZE} Stockfish`, [], '#ff9e64');
                    }
                } else if (line.includes('multipv')) {
                    parseMultiPVLine(line, slot.lines);
                } else if (line.startsWith('bestmove') && slot.searching) {
                    slot.searching = false;
                    if (rumbleResults.length === RUMBLE_SIZE && rumbleResults.every(s => !s.searching)) finishRumbleSearch();
                }
            };
            w.onerror = function (err) {
                console.error('Rumble worker error:', err);
                stopRumbleWorkers();
                if (!isPanelHidden) setStatus('⚠️', 'Борьба: сбой воркера — один движок', [], '#ffcc00');
            };
            rumbleWorkers.push(w);
            rumbleResults.push({ lines: [], searching: false, best: '', style: RUMBLE_POOL[(rumbleCursor + i) % RUMBLE_POOL.length] });
            w.postMessage('uci');
        }
        if (rumbleWorkers.length !== RUMBLE_SIZE) {
            stopRumbleWorkers();
            if (!isPanelHidden) setStatus('⚠️', 'Борьба: не запустить воркеры', [], '#ff5555');
        }
    }

    function startRumbleSearch(fen, depth, movetime) {
        clearSuggestTimer();
        const tp = ratingActive ? { minTime: 0, multipv: 5 } : TEMPO[tempoMode];
        movetime = Math.max(movetime, tp.minTime);
        if (tempoMode === 'bullet' && !ratingActive && tp.movetimeMax) {
            movetime = Math.min(movetime, Math.round(1 + Math.random() * (tp.movetimeMax - 1)));
        }
        rumbleRosterNow = rumbleRoster();
        rumbleWorkers.forEach((w, i) => {
            const slot = rumbleResults[i];
            slot.lines = [];
            slot.searching = true;
            slot.best = '';
            slot.style = rumbleRosterNow[i];
            const c = STYLE_CONTEMPT[slot.style] || 0;
            w.postMessage(`setoption name Contempt value ${c}`);
            w.postMessage(`setoption name UCI_Contempt value ${c}`);
            w.postMessage('setoption name Skill Level value 20');
            w.postMessage(`setoption name MultiPV value ${tp.multipv}`);
            w.postMessage(`position fen ${fen}`);
            w.postMessage(`go depth ${depth} movetime ${movetime}`);
        });
        armSearchWatchdog(movetime + 5000);
        if (!isPanelHidden) setStatus('⚔️', `Борьба: ${rumbleRosterNow.map(s => STYLE_SHORT[s] || s).join(' / ')}`, [], '#ff9e64');
    }

    function finishRumbleSearch() {
        const agg = new Map();
        rumbleResults.forEach((slot) => {
            const lines = (slot.lines || []).slice().sort((a, b) => b.score - a.score);
            lines.forEach((m, rank) => {
                const sc = Math.max(-90000, Math.min(90000, m.score || 0));
                let e = agg.get(m.move);
                if (!e) {
                    e = { move: m.move, total: 0, n: 0, votes: 0, pv: m.pv || m.move, isMate: m.isMate, mateIn: m.mateIn, topScore: -Infinity };
                    agg.set(m.move, e);
                }
                e.total += sc; e.n++;
                if (rank === 0) e.votes++;
                if (sc > e.topScore) {
                    e.topScore = sc; e.pv = m.pv || m.move;
                    e.isMate = m.isMate; e.mateIn = m.mateIn;
                }
            });
        });
        multipvMoves = Array.from(agg.values()).map(e => ({
            move: e.move,
            score: Math.round(e.total / e.n),
            isMate: e.isMate,
            mateIn: e.mateIn,
            pv: e.pv || e.move,
            votes: e.votes,
            voters: e.n
        })).sort((a, b) => (b.votes - a.votes) || (b.score - a.score));
        if (!isPanelHidden && multipvMoves.length) {
            const win = multipvMoves[0];
            setStatus('⚔️', `Борьба: ${win.move.toUpperCase()} · ${win.votes}/${RUMBLE_SIZE} голосов · ${rumbleRosterNow.map(s => STYLE_SHORT[s] || s).join('/')}`, [], '#ff9e64');
        }
        handleSearchComplete();
    }

        async function initEngine() {
            try {
                let wasmUrl = null;
                let usedLocalWasm = false;
                if (engineSource === 'nnue') {
                    wasmUrl = NNUE_WASM;
                    if (!isPanelHidden) setStatus('🧠', 'NNUE WASM (jsDelivr) — загрузка...', [], '#00d4ff');
                }
                if (engineSource === 'local') {
                    try {
                        const buf = await gmFetch(LOCAL_WASM_PATH, 'arraybuffer');
                        if (!buf || buf.byteLength < 1000000) throw new Error('bad wasm');
                        wasmObjectUrl = URL.createObjectURL(new Blob([buf], { type: 'application/wasm' }));
                        wasmUrl = wasmObjectUrl;
                        usedLocalWasm = true;
                        if (!isPanelHidden) setStatus('💾', `Локальный Stockfish 19 · ${(buf.byteLength / 1048576).toFixed(0)} МБ`, [], '#00ff88');
                    } catch (e) {
                        console.error('Local wasm failed, fallback to GitHub:', e);
                        engineSource = 'github';
                        if (!isPanelHidden) setStatus('⚠️', 'Локальный wasm недоступен — GitHub', [], '#ffcc00');
                    }
                }

                // сначала тот, что раньше считался «запасным»: на практике он рабочее
                engineGlueCache = [];
                const candidates = engineSource === 'nnue'
                    ? [{ label: 'stockfish-nnue.wasm', local: '', remote: NNUE_GLUE }]
                    : [
                        { label: 'stockfish-19-asm.js', local: LEGACY_GLUE_PATH, remote: STOCKFISH_WASM_LEGACY },
                        { label: 'stockfish-19.js', local: LOCAL_GLUE_PATH, remote: STOCKFISH_WASM_WORKER }
                    ];
                for (const c of candidates) {
                    // NNUE тянем только с CDN; остальные — GitHub сначала
                    const urls = engineSource === 'nnue'
                        ? [c.remote]
                        : (engineSource === 'github' ? [c.remote, c.local] : [c.local, c.remote]);
                    let text = null;
                    for (const url of urls) {
                        try { text = await gmFetch(url, 'text'); } catch (e) {}
                        if (text && text.length > 1000) break;
                    }
                    if (text && text.length > 1000) engineGlueCache.push({ text, label: c.label });
                }
                if (!engineGlueCache.length) throw new Error('glue unavailable');

                engineGlueIndex = 0;
                engineGlueCtx = { wasmUrl, usedLocalWasm };
                startEngineWorker(engineGlueCache[0].text, wasmUrl, engineGlueCache[0].label, usedLocalWasm);
            } catch (err) {
                console.error('Engine init error:', err);
                setStatus('⚠️', 'GitHub Error', [], '#ff5555');
            }
        }

    function parseMultiPVLine(line, target) {
        const bucket = Array.isArray(target) ? target : multipvMoves;
        const pvMatch = line.match(/pv\s+([a-h][1-8][a-h][1-8][qrbn]?.*)/);
        const cpMatch = line.match(/score\s+cp\s+(-?\d+)/);
        const mateMatch = line.match(/score\s+mate\s+(-?\d+)/);
        const depthMatch = line.match(/\bdepth\s+(\d+)/);
        if (depthMatch) lastSearchDepth = parseInt(depthMatch[1]);

        if (pvMatch) {
            const fullPv = pvMatch[1].trim();
            const move = fullPv.split(' ')[0];
            let score = 0, isMate = false, mateIn = 0;

            if (mateMatch) {
                isMate = true; mateIn = parseInt(mateMatch[1]);
                score = mateIn > 0 ? (100000 - mateIn) : (-100000 - mateIn);
            } else if (cpMatch) {
                score = parseInt(cpMatch[1]);
            }

            const idx = bucket.findIndex(m => m.move === move);
            if (idx !== -1) {
                bucket[idx] = { ...bucket[idx], score, isMate, mateIn, pv: fullPv };
            } else {
                bucket.push({ move, score, isMate, mateIn, pv: fullPv });
            }
        }
    }

    // материал-ориентированный выбор: при отставании гонимся за патом/шахами/разменами,
    // при перевесе — упрощаем позицию и меняем фигуры
    function applyMaterialTactics(styleApplied, mateFound) {
        checkerNote = '';
        if (featRumble || styleApplied || mateFound) return false;
        if (currentMode !== 'j' && currentMode !== 'k') return false;
        if (!multipvMoves.length) return false;
        const report = materialReport(currentFen);
        const ourSide = (myColor === 'w') ? report.w : report.b;
        const oppSide = (myColor === 'w') ? report.b : report.w;
        const our = (myColor === 'w') ? report.balance : -report.balance;

        // чекер(mat SaaS): K+Q / K+R против insufficient material — мат уже неизбежен
        const doomedMate = oppSide.simpleMate && ourSide.insufficient;
        if (ourSide.insufficient && oppSide.simpleMate) checkerNote = 'ЧЕКЕР: МАТ У ОПП';
        else if (ourSide.insufficient) checkerNote = 'ЧЕКЕР: НЕДОСТАТОЧНО';
        else if (oppSide.insufficient) checkerNote = 'ЧЕКЕР: ОПП НЕ МОЖЕТ';

        // пат — только при прям большом перевесе соперника или в уже проигранной чекером позиции
        const wantStalemate = doomedMate || our <= -900;
        if (!wantStalemate && our > -250 && our < 250 && !ourSide.insufficient && !oppSide.insufficient) return false;
        const bestScore = multipvMoves[0].score;
        const window = wantStalemate ? 140 : (our <= -250 ? 100 : 70);
        const pool = multipvMoves.filter(m => bestScore - m.score <= window);

        if (wantStalemate) {
            const stale = pool.find(m => leadsToStalemate(currentFen, m.move)) ||
                multipvMoves.find(m => leadsToStalemate(currentFen, m.move));
            if (stale) {
                selectedMove = stale.move; selectedPv = stale.pv || stale.move;
                tacticNote = doomedMate ? 'ПАТ-ЕДИНСТВЕННЫЙ ШАНС' : 'ПАТ-ЛОВУШКА'; return true;
            }
        }
        if (our <= -250) {
            const chk = pool.find(m => moveGivesCheck(currentFen, m.move));
            if (chk) {
                selectedMove = chk.move; selectedPv = chk.pv || chk.move;
                tacticNote = 'ШАХ-НАДЕЖДА'; return true;
            }
        }
        const caps = pool.filter(m => capturedValue(currentFen, m.move) > 0)
            .sort((a, b) => capturedValue(currentFen, b.move) - capturedValue(currentFen, a.move));
        if (caps.length && !ourSide.insufficient) {
            selectedMove = caps[0].move; selectedPv = caps[0].pv || caps[0].move;
            tacticNote = our <= -250 ? 'РАЗМЕН' : 'УПРОЩЕНИЕ'; return true;
        }
        if (ourSide.insufficient) tacticNote = 'ИЩУ ПАТ';
        return false;
    }

    // встроенный совет из трёх бриллиантов: 3 алгоритма × по 3 мнения,
    // побеждает ход, набравший больше всего голосов. Не отключается.
    function brilliantCouncil(mod, baseCtx) {
        if (!mod || typeof mod.choose !== 'function' || !baseCtx.moves || !baseCtx.moves.length) return null;
        const variants = [
            { temperature: Math.min(1, (baseCtx.temperature || 0) + 0.15), aggression: Math.min(1, (baseCtx.aggression || 0) + 0.1), sacBudget: (baseCtx.sacBudget || 0) + 60 },
            { temperature: baseCtx.temperature || 0, aggression: baseCtx.aggression || 0, sacBudget: baseCtx.sacBudget || 0 },
            { temperature: Math.max(0, (baseCtx.temperature || 0) - 0.15), aggression: Math.max(0, (baseCtx.aggression || 0) - 0.1), sacBudget: Math.max(0, (baseCtx.sacBudget || 0) - 60) }
        ];
        const isLegal = function (uci) {
            if (!uci || uci.length < 4) return false;
            if (baseCtx.moves.some(m => m.move === uci)) return true;
            if (typeof Chess === 'undefined') return false;
            try {
                const g = new Chess(baseCtx.fen);
                return !!g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
            } catch (e) { return false; }
        };
        const scoreFor = function (uci) {
            const m = baseCtx.moves.find(x => x.move === uci);
            return m ? m.score : -Infinity;
        };
        const votes = new Map();
        let brilliant = false;
        let total = 0;
        for (const v of variants) {
            const used = new Set();
            for (let round = 0; round < 3; round++) {
                const available = baseCtx.moves.filter(m => !used.has(m.move));
                if (!available.length) break;
                let pick = null;
                try {
                    pick = mod.choose(Object.assign({}, baseCtx, v, { council: true, moves: available }));
                } catch (e) { pick = null; }
                if (!pick || !pick.move || !isLegal(pick.move) || used.has(pick.move)) break;
                used.add(pick.move);
                votes.set(pick.move, (votes.get(pick.move) || 0) + 1);
                total++;
                if (pick.brilliant) brilliant = true;
            }
        }
        if (!votes.size) return null;
        let bestMove = null, bestCount = -1, bestScore = -Infinity;
        votes.forEach((count, uci) => {
            const sc = scoreFor(uci);
            if (count > bestCount || (count === bestCount && sc > bestScore)) {
                bestMove = uci; bestCount = count; bestScore = sc;
            }
        });
        const src = baseCtx.moves.find(m => m.move === bestMove);
        councilNote = `СОВЕТ ${bestCount}/${total}`;
        return { move: bestMove, pv: src ? (src.pv || src.move) : bestMove, brilliant, votes: bestCount, count: total };
    }

    function processBestMove() {
        tacticNote = '';
        checkerNote = '';
        councilNote = '';
        if (!multipvMoves.length) {
            if (!isPanelHidden) setStatus('⚠️', 'No move found', [], '#ff5555');
            return;
        }

        // в «борьбе» главный критерий — число голосов движков, оценка только на втором месте
        if (featRumble) multipvMoves.sort((a, b) => (b.votes || 0) - (a.votes || 0) || b.score - a.score);
        else multipvMoves.sort((a, b) => b.score - a.score);
        let selectedMove = multipvMoves[0].move;
        const wide = tempoMode === 'slow' ? 1.6 : 1; // slow смотрит шире

        let selectedPv = multipvMoves[0].pv || selectedMove;
        let isBrilliant = false;
        let isMate = false;
        let mateDistance = 0;

        const turnIsWhite = currentFen.split(' ')[1] === 'w';
        const isMyTurn = (turnIsWhite && myColor === 'w') || (!turnIsWhite && myColor === 'b');

        // ── ДОБАВЛЕНО v44.1 (часть 3): применение стиля движка ────
        let styleApplied = false;

        // ── режим «Алгоритм»: выбор хода модулем стиля из styles/*.js ──
        // в режиме борьбы стиль задают сами воркеры — модуль поверх голосов не накладываем
        if (styleMode === 'algorithm' && !featRumble &&
            (currentMode === 'j' || currentMode === 'f1')) {
            const styleMod = window.__CHESS_ASSIST_STYLES__ && window.__CHESS_ASSIST_STYLES__[engineStyle];
            if (styleMod && typeof styleMod.choose === 'function') {
                try {
                    const styleCtx = {
                        fen: currentFen,
                        moves: multipvMoves,
                        myColor, turnIsWhite, isMyTurn,
                        mode: currentMode,
                        temperature: styleTemp / 100,
                        aggression: styleAggro / 100,
                        sacBudget: styleSac,
                        bookMove: (typeof getBookMove === 'function' ? getBookMove(currentFen) : null)
                    };
                    const pick = engineStyle === 'brilliant'
                        ? brilliantCouncil(styleMod, styleCtx)
                        : styleMod.choose(styleCtx);
                    if (pick && pick.move) {
                        let legal = multipvMoves.some(m => m.move === pick.move);
                        if (!legal && typeof Chess !== 'undefined') {
                            try {
                                const g = new Chess(currentFen);
                                const mv = g.move({
                                    from: pick.move.slice(0, 2),
                                    to: pick.move.slice(2, 4),
                                    promotion: pick.move[4] || undefined
                                });
                                legal = !!mv;
                            } catch (e) { legal = false; }
                        }
                        if (legal) {
                            selectedMove = pick.move;
                            selectedPv = pick.pv || pick.move;
                            isBrilliant = !!pick.brilliant;
                            styleApplied = true;
                        } else {
                            console.warn('[Chess Assist] style returned illegal move:', pick.move);
                        }
                    }
                } catch (err) {
                    console.warn('[Chess Assist] style algorithm failed:', err);
                }
            }
        }

        // в режиме борьбы стиль задают сами воркеры — ручной стиль поверх голосов не накладываем
        if (!featRumble && !styleApplied && engineStyle !== 'balanced' && (currentMode === 'j' || currentMode === 'f1')) {
            const bestScore = multipvMoves[0].score;
            if (bestScore < 90000) { // не матовая позиция — стилим только нормальные ходы
                const margin = engineStyle === 'aggressive' ? 60
                    : engineStyle === 'gambit' ? 90
                        : engineStyle === 'sharp' ? 75
                            : engineStyle === 'hunter' ? 80
                                : engineStyle === 'solid' ? 20
                                    : engineStyle === 'human' ? 45
                                        : engineStyle === 'positional' ? 30
                                            : 35;
                const pool = multipvMoves.filter(m => bestScore - m.score <= margin * wide);
                if (engineStyle === 'hunter') {
                    // охотник: умная жертва или атака, когда свою атакующую фигуру прикрывают
                    const hunterRank = m => {
                        const sac = isStrictSacrifice(m.move, currentFen);
                        const cap = isCaptureUci(m.move, currentFen);
                        const guarded = (sac || cap) && attackerIsDefended(m.move, currentFen);
                        return (sac && guarded) ? 3 : guarded ? 2 : sac ? 1 : 0;
                    };
                    const smart = pool.filter(m => hunterRank(m) > 0);
                    smart.sort((a, b) => hunterRank(b) - hunterRank(a) || b.score - a.score);
                    if (smart.length) {
                        selectedMove = smart[0].move;
                        selectedPv = smart[0].pv || smart[0].move;
                        isBrilliant = isStrictSacrifice(smart[0].move, currentFen);
                        styleApplied = true;
                    }
                } else if (engineStyle === 'aggressive' || engineStyle === 'gambit' || engineStyle === 'sharp') {
                    const sac = pool.find(m => isStrictSacrifice(m.move, currentFen));
                    if (sac) {
                        selectedMove = sac.move; selectedPv = sac.pv || sac.move;
                        isBrilliant = true; styleApplied = true;
                    } else {
                        const cap = pool.find(m => isCaptureUci(m.move, currentFen));
                        if (cap) { selectedMove = cap.move; selectedPv = cap.pv || cap.move; styleApplied = true; }
                    }
                } else { // defensive
                    const safe = pool.filter(m => !isStrictSacrifice(m.move, currentFen) && !isCaptureUci(m.move, currentFen));
                    if (safe.length) {
                        selectedMove = safe[0].move; selectedPv = safe[0].pv || safe[0].move; styleApplied = true;
                    }
                }
            }
        }
        // ── КОНЕЦ ДОБАВЛЕНИЯ v44.1 (часть 3) ──────────────────────

        // 🎲 непредсказуемость: случайный ход среди равных по оценке
        if (featRandom && currentMode === 'j' && !styleApplied && !featRumble) {
            const bs = multipvMoves[0].score;
            const wCp = randomStyle === 'human'
                ? randomWindow * (1 + (1 - opponentDifficulty()) * 0.8)
                : randomWindow;
            const pool = multipvMoves.filter(m => bs - m.score <= wCp * wide);
            if (pool.length > 1) {
                const pick = pool[(Math.random() * pool.length) | 0];
                selectedMove = pick.move; selectedPv = pick.pv || pick.move;
            }
        }

        // forced mate: берём самую быструю матующую линию в любом режиме, кроме ф1/борьбы
        const forcedMate = multipvMoves.find(m => m.isMate && m.mateIn > 0 && m.mateIn <= 200);
        if (forcedMate && !featRumble && !styleApplied && currentMode !== 'f1') {
            selectedMove = forcedMate.move;
            selectedPv = forcedMate.pv || forcedMate.move;
            isMate = true;
            mateDistance = Math.max(1, Math.ceil(forcedMate.mateIn / 2));
        }
        if (!isMate) {
            try { applyMaterialTactics(styleApplied, false); }
            catch (err) { console.warn('[Chess Assist] material tactics failed:', err); }
        }

        if (currentMode === 'k') {
            const mateLine = multipvMoves.find(m => m.isMate && m.mateIn > 0 && m.mateIn <= 200);
            if (mateLine) {
                selectedMove = mateLine.move;
                selectedPv = mateLine.pv;
                isMate = true;
                mateDistance = Math.max(1, Math.ceil(mateLine.mateIn / 2));
            } else if (!tacticNote) {
                const bestScore = multipvMoves[0].score;
                for (let i = 0; i < multipvMoves.length; i++) {
                    const item = multipvMoves[i];
                    if (bestScore - item.score <= (50 + styleSac + styleTemp / 2) * wide) {
                        if (isStrictSacrifice(item.move, currentFen)) {
                            selectedMove = item.move;
                            selectedPv = item.pv;
                            isBrilliant = true;
                            break;
                        }
                    }
                }
            }
        } else if (currentMode === 'j' && !styleApplied && !featRumble && !tacticNote && !isMate) {
            const bestScore = multipvMoves[0].score;
            for (let i = 0; i < multipvMoves.length; i++) {
                const item = multipvMoves[i];
                if (bestScore - item.score <= (30 + styleSac + styleTemp / 2) * wide) {
                    if (isStrictSacrifice(item.move, currentFen)) {
                        selectedMove = item.move;
                        selectedPv = item.pv;
                        isBrilliant = true;
                        break;
                    }
                }
            }
        } else if (currentMode === 'f1' && !styleApplied) {
            selectedMove = multipvMoves[0].move;
            selectedPv = multipvMoves[0].pv;
            isMate = multipvMoves[0].isMate;
            mateDistance = multipvMoves[0].isMate ? Math.max(1, Math.ceil(Math.abs(multipvMoves[0].mateIn) / 2)) : 0;
        }

        const pvMoves = selectedPv.split(' ').filter(m => m.length >= 4);
        let ourMoves = [];

        if (currentMode === 'k' || currentMode === 'f1') {
            for (let i = 0; i < pvMoves.length; i++) {
                const isMyMoveInPv = (i % 2 === 0 && isMyTurn) || (i % 2 === 1 && !isMyTurn);
                if (isMyMoveInPv) {
                    ourMoves.push(pvMoves[i]);
                    if (ourMoves.length === (currentMode === 'k' ? 3 : futureMovesCount)) break;
                }
            }
        } else {
            ourMoves = [selectedMove];
        }

        activeLine = [...ourMoves];
        lineBaseFen = currentFen;

        const isStalemate = ourMoves.length > 0 && leadsToStalemate(currentFen, ourMoves[0]);
        lastEngineEval = multipvMoves[0];
        lastEngineFen = currentFen.split(' ').slice(0, 3).join(' ');
        pushEvalPoint(currentFen, multipvMoves[0]);
        refreshKingMark(currentFen);

        // метка качества на подсказанном ходе — по тем же линиям, что потом оценит сыгранный ход
        if (featRating && ourMoves.length) {
            const sacDelta = evalDeltaFromLines(multipvMoves, selectedMove);
            const isSacMove = isStrictSacrifice(selectedMove, currentFen);
            let kind;
            if (multipvMoves[0].isMate && multipvMoves[0].mateIn > 0) kind = 'brilliant';
            else if (isSacMove && (sacDelta === null || sacDelta >= -60)) kind = 'brilliant';
            else kind = kindForKnownMove(multipvMoves, selectedMove);
            suggestBadge = { to: ourMoves[0].slice(2, 4), kind };
        } else {
            suggestBadge = null;
        }
        nextCheckSqs = computeNextCheckSqs(currentFen, ourMoves.slice(0, 1));

        // «единственный ход»: лучший ход заметно лучше всех альтернатив
        if (featOnly && multipvMoves.length >= 2 && ourMoves.length) {
            const best = multipvMoves[0], second = multipvMoves[1];
            const gap = best.score - second.score;
            if (!best.isMate && gap >= 150 && best.score >= -80 && best.score <= 250) {
                suggestBadge = { to: ourMoves[0].slice(2, 4), kind: 'only' };
                showAlert('ЕДИНСТВЕННЫЙ ХОД', 'остальные ведут к потере · не зевай', '#fbbf24', 'rgba(251,191,36,0.5)');
                if (featSound) playBeep(true);
            }
        }

        // базовая оценка позиции перед ходом — для рейтинга сыгранного хода.
        // храним ВСЕ линии, чтобы потом брать точную дельту без повторного шумного поиска.
        // работает для любой стороны — так оцениваются и ходы соперника
        if (featRating) {
            baselineEval = {
                key: fenKeyOf(currentFen),
                bestUci: multipvMoves[0].move,
                best: { ...multipvMoves[0] },
                lines: multipvMoves.map(m => ({ ...m })),
                depth: lastSearchDepth
            };
        }

        if (ourMoves.length > 0) {
            highlightMove(ourMoves, isBrilliant, isMate, false, isStalemate);
        }

        let pieceIcon = '♟';
        if (currentFen) {
            const boardMap = parseFenToBoard(currentFen);
            const firstMove = ourMoves[0];
            if (firstMove) {
                const piece = boardMap[firstMove.slice(0, 2)];
                if (piece) {
                    const icons = {
                        'P': '♙', 'N': '♘', 'B': '♗', 'R': '♖', 'Q': '♕', 'K': '♔',
                        'p': '♟', 'n': '♞', 'b': '♝', 'r': '♜', 'q': '♛', 'k': '♚'
                    };
                    pieceIcon = icons[piece] || '♟';
                }
            }
        }

        const styleTag = { defensive: ' [DEF]', aggressive: ' [AGG]', gambit: ' [GMB]', positional: ' [POS]', sharp: ' [SHP]', solid: ' [SLD]', human: ' [HUM]', hunter: ' [HNT]', brilliant: ' [BRL]' }[engineStyle] || '';
        const ev = multipvMoves[0] || { score: 0, isMate: false, mateIn: 0 };
        const evalStr = !featEval ? '' : (ev.isMate
            ? `#${ev.mateIn < 0 ? '-' : ''}${Math.max(1, Math.ceil(Math.abs(ev.mateIn) / 2))}`
            : `${ev.score >= 0 ? '+' : ''}${(ev.score / 100).toFixed(2)}`) + (lastSearchDepth ? ` d${lastSearchDepth}` : '');
        const evMatePlies = ev.isMate ? Math.abs(ev.mateIn) : 0;
        const mateMoves = Math.max(1, Math.ceil(evMatePlies / 2));
        const turnIsUs = !!currentFen && currentFen.split(' ')[1] === myColor;
        const winningNow = featMate && ev.isMate && ((ev.mateIn > 0) === turnIsUs);
        const losingNow = featMate && ev.isMate && !winningNow;
        const verdictText = losingNow ? `ВСЁ, Я БОЛЬШЕ НЕ МОГУ · МАТ ЧЕРЕЗ ${mateMoves}`
            : winningNow ? `ОН БОЛЬШЕ НЕ МОЖЕТ · МАТ ЗА ${mateMoves}` : '';
        updateMateCounter(ev, currentFen);
        const modeText = isStalemate ? 'STALEMATE (пат)'
            : verdictText || (currentMode === 'f1' ? `${futureMovesCount}-Move Future`
                : (isMate ? `MATE IN ${mateDistance}` : (isBrilliant ? `Brilliant` : `Move`)));
        const color = (isStalemate || losingNow) ? '#ff4d4d'
            : winningNow ? '#00ff88'
                : ((isMate || isBrilliant || currentMode === 'f1') ? '#00d4ff' : '#ff6b6b');
        const extraText = staleSuffix(currentFen, ourMoves) +
            (tacticNote ? ` · ${tacticNote}` : '') + (checkerNote ? ` · ${checkerNote}` : '') +
            (councilNote ? ` · ${councilNote}` : '');
        const cacheTag = lastWasCacheHit ? '⚡КЭШ · ' : '';
        const prefixText = `${cacheTag}${modeText}${styleTag}${evalStr ? ` · ${evalStr}` : ''}${extraText}`;

        // нашли форсированный мат — праздник (один раз на позицию)
        if (ev.isMate && ev.mateIn > 0) {
            const mk = fenKeyOf(currentFen);
            if (mk !== lastMateFen) {
                lastMateFen = mk;
                // выигрыш — конфетти + зелёная вспышка + фанфары
                celebrate(true); flashScreen('rgba(0,255,136,0.6)'); sayChat('mate'); playFanfare();
            }
        }

        if (!isPanelHidden) setStatus(losingNow ? '🏳️' : (winningNow ? '👑' : (lastWasCacheHit ? '⚡' : pieceIcon)), prefixText, ourMoves, color,
            (isStalemate || losingNow) ? 'rgba(255, 64, 64, 0.55)' : (winningNow ? 'rgba(0, 255, 136, 0.45)' : 'rgba(255, 255, 255, 0.1)'));
        lastWasCacheHit = false;
        if (autoMoveMode === 'pre') maybeStartPreMove(selectedMove);
        else maybeAutoMove(selectedMove);
    }

    // ── рейтинг сыгранного хода (своего и соперника) ────────────
    function startRating(beforeFen, afterFen, mv, mover) {
        if (!engine || ratingActive || isCalculating) return;
        pendingRating = { beforeFen, afterFen, mv, mover, baseline: baselineEval };
        if (useCache(afterFen)) {
            lastWasCacheHit = false;
            finishRating();
            ratingActive = false;
            isCalculating = false;
            pendingRating = null;
            setTimeout(flushQueuedRating, 0);
            return;
        }
        multipvMoves = [];
        lastSearchDepth = 0;
        isCalculating = true;
        ratingActive = true;
        // 0.7 c и d24: заметно точнее прежних 400 мс, но всё ещё не блокирует игру
        const depth = Math.min(engineDepth || 86, 24);
        startEngineSearch(afterFen, depth, featFastRating ? 300 : 700);
    }

    function finishRating() {
        const p = pendingRating;
        pendingRating = null;
        if (!featRating) return;
        if (!p || !p.baseline || !p.baseline.lines || !p.baseline.lines.length) return;
        if (!multipvMoves.length) return;

        multipvMoves.sort((a, b) => b.score - a.score);
        const baseLines = p.baseline.lines;
        const beforeBest = evalToCp(baseLines[0]);
        const isBest = !!(p.baseline.bestUci && sameMove(p.mv.uci, p.baseline.bestUci));

        let isSac = false;
        try { isSac = isStrictSacrifice(p.mv.uci, p.beforeFen); } catch (e) {}

        // если ход был в топ-5 — берём дельту из того же поиска (без шума)
        const knownDelta = evalDeltaFromLines(baseLines, p.mv.uci);
        let delta, kind;
        if (isBest) {
            delta = 0;
            kind = (isSac && beforeBest > -300) ? 'brilliant' : 'best';
        } else if (knownDelta !== null) {
            delta = knownDelta;
            kind = classifyKnown(delta, false, isSac, beforeBest);
        } else {
            const evAfter = multipvMoves[0];
            // после хода считает соперник — разворачиваем оценку на сделавшего ход
            const afterMover = -evalToCp(evAfter);
            delta = afterMover - beforeBest;
            kind = classifyUnknown(delta, isSac, beforeBest);
        }

        const info = MOVE_CLASSES[kind] || MOVE_CLASSES.good;
        const isOpponent = p.mover && p.mover !== myColor;
        const shownDelta = isOpponent ? -delta : delta;
        const sign = shownDelta >= 0 ? '+' : '';
        const deltaText = isOpponent
            ? `тебе ${sign}${(shownDelta / 100).toFixed(2)}`
            : `${sign}${(shownDelta / 100).toFixed(2)}`;

        // сложность хода соперника для «человечного» рандома между авто-ходами
        if (isOpponent) {
            const byKind = { brilliant: 1, great: 0.85, best: 0.78, good: 0.58, inaccuracy: 0.4, mistake: 0.22, blunder: 0.06 };
            let d = byKind[kind] !== undefined ? byKind[kind] : 0.5;
            d -= Math.max(-0.25, Math.min(0.25, shownDelta / 400));
            lastOppDifficulty = Math.max(0, Math.min(1, d));
            lastOppDifficultyAt = Date.now();
        }

        showMoveQuality(p.mv.to, kind);
        recordMoveLog(kind, p.mv.uci, !!isOpponent);
        recordQuality(kind, !!isOpponent);
        pushEvalPoint(p.afterFen, multipvMoves[0]);

        if (featAlerts && (kind === 'blunder' || kind === 'mistake')) {
            if (isOpponent) {
                showAlert(kind === 'blunder' ? 'СОПЕРНИК ЗЕВНУЛ' : 'СОПЕРНИК ОШИБСЯ',
                    `${info.label} · ${deltaText}`, '#00ff88', 'rgba(0,255,136,0.55)');
            } else {
                showAlert(kind === 'blunder' ? 'ОСТОРОЖНО — ЗЕВОК' : 'НЕТОЧНЫЙ ХОД',
                    `${info.label} · ${deltaText}`, '#ff5c5c', 'rgba(255,92,92,0.5)');
            }
        }

        // весёлые эффекты: каждый чип «Развлечений» реагирует на своё событие
        if (isOpponent) {
            if (kind === 'blunder') {
                celebrate(false); sayChat('oppBlunder'); flashScreen('rgba(0,255,136,0.5)'); playFanfare();
            } else if (kind === 'mistake') { sayChat('oppMistake'); }
        } else {
            if (kind === 'blunder') { sayChat('myBlunder'); flashScreen('rgba(255,60,60,0.5)'); playSad(); }
            else if (kind === 'mistake') { sayChat('myMistake'); }
            else if (kind === 'brilliant') {
                // блестящий ход — вспышка + конфетти + фанфары
                flashScreen('rgba(34,211,238,0.55)'); celebrate(false); sayChat('myBrilliant'); playFanfare();
            } else if (kind === 'great' || kind === 'best') {
                // отличный/лучший ход — лёгкий акцент без криков
                celebrate(false);
            }
        }

        // стрелка «ответ соперника»: после нашего хода показать его лучший ответ
        if (featReply) {
            if (isOpponent) clearReply();
            else drawReply(multipvMoves[0].move, p.afterFen);
        }

        // новая базовая оценка — уже для того, кто ходит следующим
        try {
            const next = new Chess(p.afterFen);
            if (!next.game_over()) {
                baselineEval = {
                    key: fenKeyOf(p.afterFen),
                    bestUci: multipvMoves[0].move,
                    best: { ...multipvMoves[0] },
                    lines: multipvMoves.map(m => ({ ...m })),
                    depth: lastSearchDepth
                };
            }
        } catch (e) {}

        if (!isPanelHidden) {
            setStatus(info.text, `${isOpponent ? 'СОПЕРНИК: ' : ''}${info.label}: ${p.mv.uci} · ${deltaText}`, [], info.color,
                kind === 'blunder' ? 'rgba(255, 92, 92, 0.55)'
                    : kind === 'mistake' ? 'rgba(255, 158, 100, 0.45)'
                        : kind === 'inaccuracy' ? 'rgba(242, 204, 96, 0.4)'
                            : 'rgba(255, 255, 255, 0.1)');
        }
    }

    function isSquareAttackedByEnemy(targetSq, enemyIsWhite, boardMap) {
        return getMinimumAttackerValue(targetSq, enemyIsWhite, boardMap) < 999;
    }

    function getMinimumAttackerValue(targetSq, enemyIsWhite, boardMap) {
        let minVal = 999;
        const file = targetSq.charCodeAt(0) - 97;
        const rank = parseInt(targetSq[1]);
        const enemyKingPiece = enemyIsWhite ? 'K' : 'k';
        let enemyKingSq = null;
        for (let sq in boardMap) {
            if (boardMap[sq] === enemyKingPiece) { enemyKingSq = sq; break; }
        }
        function isPiecePinned(fromSq) {
            if (!enemyKingSq || fromSq === enemyKingSq) return false;
            const tempMap = { ...boardMap };
            delete tempMap[fromSq];
            return isRayAttacked(enemyKingSq, !enemyIsWhite, tempMap);
        }
        const pawnPushes = enemyIsWhite ? [[-1, -1], [1, -1]] : [[-1, 1], [1, 1]];
        const enemyPawn = enemyIsWhite ? 'P' : 'p';
        for (let [df, dr] of pawnPushes) {
            const sq = String.fromCharCode(97 + file + df) + (rank + dr);
            if (boardMap[sq] === enemyPawn && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES['p']);
        }
        const knightMoves = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        const enemyKnight = enemyIsWhite ? 'N' : 'n';
        for (let [df, dr] of knightMoves) {
            const sq = String.fromCharCode(97 + file + df) + (rank + dr);
            if (boardMap[sq] === enemyKnight && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES['n']);
        }
        const bishopDirections = [[1,1], [1,-1], [-1,1], [-1,-1]];
        const enemyBishop = enemyIsWhite ? 'B' : 'b';
        const enemyQueen = enemyIsWhite ? 'Q' : 'q';
        for (let [df, dr] of bishopDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if ((piece === enemyBishop || piece === enemyQueen) && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES[piece.toLowerCase()]);
                    break;
                }
                f += df; r += dr;
            }
        }
        const rookDirections = [[1,0], [-1,0], [0,1], [0,-1]];
        const enemyRook = enemyIsWhite ? 'R' : 'r';
        for (let [df, dr] of rookDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if ((piece === enemyRook || piece === enemyQueen) && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES[piece.toLowerCase()]);
                    break;
                }
                f += df; r += dr;
            }
        }
        const kingMoves = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        for (let [df, dr] of kingMoves) {
            const sq = String.fromCharCode(97 + file + df) + (rank + dr);
            if (boardMap[sq] === enemyKingPiece) minVal = Math.min(minVal, 0);
        }
        return minVal;
    }

    function isRayAttacked(targetSq, enemyIsWhite, boardMap) {
        const file = targetSq.charCodeAt(0) - 97;
        const rank = parseInt(targetSq[1]);
        const bishopDirections = [[1,1], [1,-1], [-1,1], [-1,-1]];
        const enemyBishop = enemyIsWhite ? 'B' : 'b';
        const enemyQueen = enemyIsWhite ? 'Q' : 'q';
        for (let [df, dr] of bishopDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if (piece === enemyBishop || piece === enemyQueen) return true;
                    break;
                }
                f += df; r += dr;
            }
        }
        const rookDirections = [[1,0], [-1,0], [0,1], [0,-1]];
        const enemyRook = enemyIsWhite ? 'R' : 'r';
        for (let [df, dr] of rookDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if (piece === enemyRook || piece === enemyQueen) return true;
                    break;
                }
                f += df; r += dr;
            }
        }
        return false;
    }

    // охотник: после хода нашу атакующую фигуру защищает своя — лезем в драку с прикрытием
    function attackerIsDefended(move, fen) {
        const boardMap = parseFenToBoard(fen);
        const from = move.slice(0, 2);
        const to = move.slice(2, 4);
        const piece = boardMap[from];
        if (!piece) return false;
        const meIsWhite = piece === piece.toUpperCase();
        const after = { ...boardMap };
        delete after[from];
        after[to] = piece;
        // сама фигура на to не защищает своё поле — значит true означает именно прикрытие своей
        return isSquareAttackedByEnemy(to, meIsWhite, after);
    }

    function isStrictSacrifice(move, fen) {
        const fromSq = move.slice(0, 2);
        const toSq = move.slice(2, 4);
        const boardMap = parseFenToBoard(fen);
        const movingPiece = boardMap[fromSq];
        const targetPiece = boardMap[toSq];
        if (!movingPiece) return false;
        const isWhite = movingPiece === movingPiece.toUpperCase();
        const movingVal = PIECE_VALUES[movingPiece.toLowerCase()];
        const targetVal = targetPiece ? PIECE_VALUES[targetPiece.toLowerCase()] : 0;
        const nextBoardMap = { ...boardMap };
        delete nextBoardMap[fromSq];
        nextBoardMap[toSq] = movingPiece;
        if (targetPiece && (movingVal - targetVal >= 1.8)) {
            const canEnemyRecapture = isSquareAttackedByEnemy(toSq, !isWhite, nextBoardMap);
            if (canEnemyRecapture) return true;
        }
        if (movingVal > 1.0 && !targetPiece) {
            const isAttackedOnTarget = isSquareAttackedByEnemy(toSq, !isWhite, nextBoardMap);
            const isDefendedOnTarget = isSquareAttackedByEnemy(toSq, isWhite, nextBoardMap);
            if (isAttackedOnTarget && (!isDefendedOnTarget || getMinimumAttackerValue(toSq, !isWhite, nextBoardMap) < movingVal)) {
                if (!isSquareAttackedByEnemy(fromSq, !isWhite, boardMap)) return true;
            }
        }
        return false;
    }

    function parseFenToBoard(fen) {
        const map = {};
        if (!fen) return map;
        const fenBoard = fen.split(' ')[0];
        const rows = fenBoard.split('/');
        for (let r = 0; r < 8; r++) {
            let c = 0;
            for (let char of rows[r]) {
                if (!isNaN(char)) { c += parseInt(char); }
                else {
                    const file = String.fromCharCode(97 + c);
                    const rank = 8 - r;
                    map[`${file}${rank}`] = char;
                    c++;
                }
            }
        }
        return map;
    }

    function detectMyColor() {
        if (manualColor) return manualColor;

        const board = document.querySelector('chess-board, wc-chess-board');
        if (!board) return 'w';
        if (board.classList.contains('flipped')) return 'b';
        const coords = document.querySelectorAll('.coordinate-light, .coordinate-dark');
        if (coords.length > 0) {
            const firstCoord = coords[0].textContent.trim();
            if (firstCoord === 'h' || firstCoord === '1') return 'b';
        }
        const fen = board.game ? board.game.getFEN() : null;
        if (fen) {
            const turn = fen.split(' ')[1];
            const boardStr = fen.split(' ')[0];
            const kingChar = turn === 'w' ? 'K' : 'k';
            let kingRow = -1;
            const rows = boardStr.split('/');
            for (let i = 0; i < 8; i++) {
                if (rows[i].includes(kingChar)) { kingRow = i; break; }
            }
            if (kingRow >= 0 && kingRow <= 2) return 'b';
            if (kingRow >= 5 && kingRow <= 7) return 'w';
        }
        return 'w';
    }

    setInterval(() => {
        const board = document.querySelector('chess-board, wc-chess-board');
        if (board) myColor = detectMyColor();
    }, 500);

    function getFEN() {
        try {
            const board = document.querySelector('chess-board, wc-chess-board');
            if (board && board.game && typeof board.game.getFEN === 'function') {
                myColor = detectMyColor();
                return board.game.getFEN();
            }
            if (board && board.controller && typeof board.controller.getFEN === 'function') {
                myColor = detectMyColor();
                return board.controller.getFEN();
            }
        } catch (e) {}
        return null;
    }

    function highlightMove(uciMoves, isBrilliant = false, isMate = false, isTrap = false, isStale = false) {
        removeHighlights();
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode) return;
        const rect = boardNode.getBoundingClientRect();
        highlightLayer.style.left = `${rect.left + window.scrollX}px`;
        highlightLayer.style.top = `${rect.top + window.scrollY}px`;
        highlightLayer.style.width = `${rect.width}px`;
        highlightLayer.style.height = `${rect.height}px`;

        let classFrom, classTo, arrowColor;
        if (isStale) {
            classFrom = 'hl-stale-from'; classTo = 'hl-stale-to';
            arrowColor = 'rgba(255, 60, 60, 0.85)';
        } else if (isTrap) {
            classFrom = 'hl-trap-from'; classTo = 'hl-trap-to';
            arrowColor = 'rgba(255, 170, 0, 0.8)';
        } else if (isBrilliant || isMate) {
            classFrom = 'hl-brilliant-from'; classTo = 'hl-brilliant-to';
            arrowColor = 'rgba(0, 220, 255, 0.8)';
        } else {
            classFrom = 'hl-std-from'; classTo = 'hl-std-to';
            arrowColor = 'rgba(255, 255, 255, 0.6)';
        }

        const cellCounts = {};
        uciMoves.forEach(move => {
            const toSq = move.slice(2, 4);
            if (!cellCounts[toSq]) cellCounts[toSq] = 0;
        });

        uciMoves.forEach((move, index) => {
            const fromSq = getSquareCoords(move.slice(0, 2), boardNode);
            const toSqStr = move.slice(2, 4);
            const toSq = getSquareCoords(toSqStr, boardNode);

            if (fromSq && toSq) {
                createSquare(fromSq, classFrom, index, index + 1, false, 0);

                const cornerIndex = cellCounts[toSqStr] || 0;
                cellCounts[toSqStr]++;

                const toEl = createSquare(toSq, classTo, index, index + 1, true, cornerIndex);
                if (toEl && index === 0 && suggestBadge && suggestBadge.to === toSqStr) {
                    toEl.appendChild(makeQualityBadge(suggestBadge.kind));
                }

                const fromCenterX = (fromSq.col * 12.5 + 6.25) * rect.width / 100;
                const fromCenterY = (fromSq.row * 12.5 + 6.25) * rect.height / 100;
                const toCenterX = (toSq.col * 12.5 + 6.25) * rect.width / 100;
                const toCenterY = (toSq.row * 12.5 + 6.25) * rect.height / 100;
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.style.position = "absolute"; svg.style.top = "0"; svg.style.left = "0";
                svg.style.width = "100%"; svg.style.height = "100%";
                svg.style.pointerEvents = "none"; svg.style.zIndex = "9998";

                let opacity, strokeWidth, strokeDash;
                if (index < 3) {
                    opacity = 0.9 - index * 0.2;
                    strokeWidth = 6 - index * 1.5;
                    strokeDash = "none";
                } else {
                    opacity = Math.max(0.12, 0.3 - (index - 3) * 0.015);
                    strokeWidth = 2;
                    strokeDash = "4,4";
                }

                svg.innerHTML = `<line x1="${fromCenterX}" y1="${fromCenterY}" x2="${toCenterX}" y2="${toCenterY}" stroke="${tc(arrowColor)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${strokeDash}" opacity="${opacity}" />`;
                highlightLayer.appendChild(svg);
            }
        });

        // ── радар пата: дополнительные ходы, ведущие к пату ──────
        if (featStale && staleRadarFen === lineBaseFen && staleRadarMoves.length) {
            staleRadarMoves.forEach(m => {
                if (uciMoves.includes(m)) return;
                const fromSq = getSquareCoords(m.slice(0, 2), boardNode);
                const toSq = getSquareCoords(m.slice(2, 4), boardNode);
                if (!fromSq || !toSq) return;
                createSquare(fromSq, 'hl-radar-from', 0, 1, false, 0);
                const toEl = createSquare(toSq, 'hl-radar-to', 0, 1, false, 0);
                if (toEl) {
                    const badge = document.createElement('div');
                    badge.className = 'hl-radar-badge';
                    badge.textContent = '½';
                    toEl.appendChild(badge);
                }
            });
        }

        if (kingMark) {
            const kingSq = getSquareCoords(kingMark.sq, boardNode);
            if (kingSq) createSquare(kingSq, kingMark.cls, 0, 1, false, 0);
        }

        // зелёная метка: после подсказанного хода будет шах
        if (featNextCheck) {
            nextCheckSqs.forEach(sq => {
                const el = createSquare(getSquareCoords(sq, boardNode), 'hl-check-next', 0, 1, false, 0);
                if (el) el.appendChild(makeQualityBadge('check'));
            });
        }
    }

    function getSquareCoords(squareStr, boardNode) {
        const file = squareStr.charCodeAt(0) - 97;
        const rank = parseInt(squareStr[1]) - 1;

        // ИСПОЛЬЗУЕМ forceFlipped ВМЕСТО ПРОВЕРКИ КЛАССА
        const isFlipped = forceFlipped;

        return {
            col: isFlipped ? 7 - file : file,
            row: isFlipped ? rank : 7 - rank
        };
    }

    function createSquare(coords, className, stepIndex = 0, moveIndex = 1, showBadge = false, cornerIndex = 0) {
        const hl = document.createElement('div');
        hl.className = `hl-sq ${className}`;
        const padding = 1.5;
        hl.style.left = `calc(${coords.col * 12.5}% + ${padding}px)`;
        hl.style.top = `calc(${coords.row * 12.5}% + ${padding}px)`;
        hl.style.width = `calc(12.5% - ${padding * 2}px)`;
        hl.style.height = `calc(12.5% - ${padding * 2}px)`;

        if (showBadge) {
            // все цифры полностью видимые, без затухания
            hl.style.opacity = '1';
            if (stepIndex >= 3) { hl.style.borderWidth = '1px'; hl.style.borderStyle = 'dotted'; }
        } else if (stepIndex >= 3) {
            hl.style.opacity = Math.max(0.1, 0.3 - (stepIndex - 3) * 0.02);
            hl.style.borderWidth = '1px';
            hl.style.borderStyle = 'dotted';
        } else {
            if (stepIndex === 1) { hl.style.opacity = '0.7'; hl.style.borderWidth = '1.5px'; }
            if (stepIndex === 2) { hl.style.opacity = '0.4'; hl.style.borderWidth = '1px'; hl.style.borderStyle = 'dashed'; }
        }

        if (showBadge && (currentMode === 'k' || currentMode === 'f1')) {
            const badge = document.createElement('div');
            badge.textContent = (currentMode === 'f1' && futurePlayIndex > 0 && futurePlayMoves.length)
                ? String(futurePlayIndex) : moveIndex;

            badge.style.position = 'absolute';
            badge.style.width = '24px';
            badge.style.height = '24px';
            badge.style.borderRadius = '50%';
            badge.style.display = 'flex';
            badge.style.alignItems = 'center';
            badge.style.justifyContent = 'center';
            badge.style.fontSize = '14px';
            badge.style.fontWeight = '900';
            badge.style.fontFamily = 'Arial, sans-serif';
            badge.style.color = '#000';
            badge.style.zIndex = '10000';
            badge.style.boxShadow = '0 4px 8px rgba(0,0,0,0.5)';

            if (cornerIndex === 0) {
                badge.style.top = '50%';
                badge.style.left = '50%';
                badge.style.transform = 'translate(-50%, -50%)';
            } else if (cornerIndex === 1) {
                badge.style.top = '2px';
                badge.style.left = '2px';
            } else if (cornerIndex === 2) {
                badge.style.top = '2px';
                badge.style.right = '2px';
            } else {
                badge.style.bottom = '2px';
                badge.style.right = '2px';
            }

            const col = (className && className.includes('stale'))
                ? { bg: '#ff4d4d', fg: '#ffffff' }
                : futureBadgeColor(moveIndex);
            badge.style.backgroundColor = tc(col.bg);
            badge.style.color = tc(col.fg);
            badge.style.border = '2px solid rgba(0, 0, 0, 0.35)';
            badge.style.opacity = '1';

            hl.appendChild(badge);
        }
        highlightLayer.appendChild(hl);
        return hl;
    }

    function isBrilliantOrTrap(cls) {
        return cls.includes('brilliant') || cls.includes('trap');
    }

    function removeHighlights() { highlightLayer.innerHTML = ''; }

    setInterval(() => {
        if (activeLine.length === 0) return;
        const fen = getFEN();
        if (!fen || fen === lineBaseFen) return;
        if (currentMode === 'f1') { lineBaseFen = fen; return; }  // прогноз живёт дальше после хода
        const oldTurn = lineBaseFen.split(' ')[1];
        const newTurn = fen.split(' ')[1];
        if (oldTurn !== newTurn) {
            activeLine.shift();
            if (activeLine.length > 0) {
                const isBrilliant = currentMode === 'k';
                const staleRemaining = leadsToStalemate(fen, activeLine[0]);
                suggestBadge = null;
                nextCheckSqs = computeNextCheckSqs(fen, activeLine.slice(0, 1));
                refreshKingMark(fen);
                highlightMove(activeLine, isBrilliant, false, false, staleRemaining);
                if (!isPanelHidden) setStatus('♟', staleRemaining ? 'Remaining · ПАТ' : 'Remaining', activeLine, staleRemaining ? '#ff4d4d' : '#00d4ff');
            } else {
                removeHighlights();
                hideFutureRibbon();
                if (!isPanelHidden) setStatus('♟️', 'Done', [], '#00ff88');
                currentMode = 'none';
            }
            lineBaseFen = fen;
        }
    }, 500);

    // ── отдельный тик: оценить только что сыгранный ход (свой и соперника) ──
    function tryRateMove(prevFen, fen) {
        if (!featRating || !engine || !isEngineReady || isCalculating || suggestTimer || premoveRunning) return;
        if (!baselineEval || baselineEval.key !== fenKeyOf(prevFen)) return;
        try {
            const chessNow = new Chess(fen);
            if (chessNow.game_over()) return;
        } catch (e) { /* без chess.js просто продолжаем */ }
        const mv = detectPlayedMove(prevFen, fen);
        if (!mv) return;
        startRating(prevFen, fen, mv, prevFen.split(' ')[1]);
    }

    function flushQueuedRating() {
        if (!queuedMoveCheck || isCalculating || ratingActive) return;
        const q = queuedMoveCheck;
        queuedMoveCheck = null;
        tryRateMove(q.prevFen, q.fen);
    }

    setInterval(() => {
        const fen = getFEN();
        if (!fen) return;
        if (!lastBoardFen) { lastBoardFen = fen; return; }
        if (fen === lastBoardFen) return;

        const prevFen = lastBoardFen;
        lastBoardFen = fen;

        // соперник только что сходил — грубая сложность хода без движка
        if (fen.split(' ')[1] === myColor && Date.now() - lastOppDifficultyAt > 8000) {
            lastOppDifficulty = heuristicOpponentDifficulty(prevFen, fen);
            lastOppDifficultyAt = Date.now();
        }
        if (!featRating) return;

        // движок занят — запомним ход, оценим сразу после bestmove
        if (isCalculating) {
            queuedMoveCheck = { prevFen, fen };
            return;
        }
        tryRateMove(prevFen, fen);
    }, 500);

    // чёрные = перевёрнутая доска, белые = обычная
    function syncFlipToColor() {
        const want = myColor === 'b';
        if (forceFlipped !== want) {
            forceFlipped = want;
            localStorage.setItem('chess_assist_flip', forceFlipped ? 'true' : 'false');
        }
        clearQualityBadge();
        if (activeLine.length > 0) {
            refreshKingMark(lineBaseFen);
            highlightMove(activeLine, currentMode === 'k', false, false, leadsToStalemate(lineBaseFen, activeLine[0]));
        }
        pawnRadarFen = ''; renderPawnRadar();
        threatRadarFen = ''; renderThreatRadar();
        hangFen = ''; renderHang();
        renderCoords();
        if (featReply && replyLayer.dataset.uci) drawReply(replyLayer.dataset.uci, getFEN());
    }

    // общая смена цвета: F2 и кнопка «Нет» в диалоге нового раунда
    function applyColorSwap() {
        cancelAutoMove();
        cancelWholeGame();
        myColor = myColor === 'w' ? 'b' : 'w';
        manualColor = myColor;
        localStorage.setItem('chess_assist_color', myColor);

        if (!isPanelHidden) setStatus('🔄', `Color: ${myColor === 'w' ? 'White' : 'Black'}`, [], '#fbbf24');
        removeHighlights(); activeLine = []; multipvMoves = []; clearQualityBadge();
        baselineEval = null; lastBoardFen = ''; suggestBadge = null; nextCheckSqs = [];
        queuedMoveCheck = null;
        clearReply(); autoJLastFen = '';
        mateCounter.classList.remove('visible');
        renderMood();
        syncFlipToColor();
    }

    const CORE_BINDS = ['hide', 'color', 'flip', 'menu', 'best', 'three', 'forecast',
        'forecastPause', 'forecastBack', 'forecastNext', 'forecastStop'];
    const CLASSIC_BINDS = CORE_BINDS.concat(['reset']);
    function bindAllowed(id) {
        if (featClassic && !CLASSIC_BINDS.includes(id)) return false;
        if (featKeysOnly && !CORE_BINDS.includes(id)) {
            const forecastOn = !!(futureActive || futureChain || futurePlayMoves.length || futurePlayTimer);
            return forecastOn && ['forecastPause', 'forecastBack', 'forecastNext', 'forecastStop'].includes(id);
        }
        return true;
    }

    window.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();
        currentKeyTokens = keyTokens(e);
        const realT = realTarget(e);
        if (isTypingTarget(realT)) return;
        const modalOpen = !!(presetModal && presetModal.classList.contains('visible'));
        const presetFocus = !!realT && inPresetUi(realT);
        if (modalOpen || presetFocus || Date.now() < presetUiUntil) {
            if (modalOpen && e.key === 'Escape') { closePresetEditor(); e.preventDefault(); }
            return;
        }

        // цифры выбирают глубину F1-прогноза — не являются биндами
        if (isChoosingFuture && /^[0-9]$/.test(key)) {
            const digit = parseInt(key);
            if (digit >= 1 && digit <= 9) {
                futureMovesCount = digit;
                isChoosingFuture = false;
                startFutureCalculation();
            } else if (key === '0' && futureMovesCount === 1) {
                futureMovesCount = 10;
                isChoosingFuture = false;
                startFutureCalculation();
            }
            e.preventDefault();
            return;
        }

        const H = {
            autoJ: function () {
                featAutoJ = !featAutoJ;
                localStorage.setItem('chess_assist_feat_autoj', featAutoJ ? 'true' : 'false');
                autoJLastFen = '';
                markFeatureTabs();
                if (!isPanelHidden) setStatus('🤖', `${featAutoJ ? 'Авто-J вкл' : 'Авто-J выкл'} (${bindLabel('autoJ')})`, [], '#00ff88');
            },
            automove: function () {
                featAutoMove = !featAutoMove;
                localStorage.setItem('chess_assist_feat_automove', featAutoMove ? 'true' : 'false');
                if (!featAutoMove) cancelAutoMove();
                markFeatureTabs();
                if (!isPanelHidden) setStatus('🤖', `${featAutoMove ? 'Авто-ход вкл' : 'Авто-ход выкл'} (${bindLabel('automove')})`, [], '#00d4ff');
            },
            hide: function () { togglePanel(); },
            pawn: function () {
                featPawnRadar = !featPawnRadar;
                localStorage.setItem('chess_assist_feat_pawn', featPawnRadar ? 'true' : 'false');
                markFeatureTabs();
                if (featPawnRadar) {
                    pawnRadarFen = '';
                    renderPawnRadar();
                    if (!isPanelHidden) setStatus('♟', `Радар пешек: ${pawnRadarCount} угроз`, [], '#fbbf24');
                } else {
                    pawnLayer.innerHTML = '';
                    if (!isPanelHidden) setStatus('♟', 'Радар пешек выкл', [], '#94a3b8');
                }
            },
            combo: function () { setCombo(!featCombo); },
            threat: function () {
                featThreatRadar = !featThreatRadar;
                localStorage.setItem('chess_assist_feat_threat', featThreatRadar ? 'true' : 'false');
                if (featThreatRadar) { threatRadarFen = ''; renderThreatRadar(); } else threatLayer.innerHTML = '';
                if (!isPanelHidden) setStatus('🎯', featThreatRadar ? `Все угрозы: ${threatRadarCount} под боем` : 'Радар угроз выкл', [], '#fbbf24');
            },
            hang: function () {
                featHang = !featHang;
                localStorage.setItem('chess_assist_feat_hang', featHang ? 'true' : 'false');
                if (featHang) { hangFen = ''; renderHang(); } else hangLayer.innerHTML = '';
                if (!isPanelHidden) setStatus('⚠️', featHang ? `Висящие фигуры: ${hangCount}` : 'Детектор висящих выкл', [], '#e879f9');
            },
            reply: function () {
                featReply = !featReply;
                localStorage.setItem('chess_assist_feat_reply', featReply ? 'true' : 'false');
                if (!featReply) clearReply();
                if (!isPanelHidden) setStatus('↩', featReply ? 'Ответ соперника: вкл (после твоего хода)' : 'Ответ соперника выкл', [], '#ff7849');
            },
            gifts: function () {
                featGifts = !featGifts;
                localStorage.setItem('chess_assist_feat_gifts', featGifts ? 'true' : 'false');
                if (featGifts) { giftFen = ''; renderGifts(); } else giftLayer.innerHTML = '';
                if (!isPanelHidden) setStatus('🎁', featGifts ? `Подарки: ${giftCount}` : 'Подарки выкл', [], '#00ff88');
            },
            only: function () {
                featOnly = !featOnly;
                localStorage.setItem('chess_assist_feat_only', featOnly ? 'true' : 'false');
                if (!isPanelHidden) setStatus('★', featOnly ? '«Единственный ход»: вкл' : '«Единственный ход» выкл', [], '#fbbf24');
            },
            color: function () { applyColorSwap(); },
            flip: function () {
                forceFlipped = !forceFlipped;
                localStorage.setItem('chess_assist_flip', forceFlipped);
                clearQualityBadge();
                if (!isPanelHidden) setStatus('🔄', `Flip: ${forceFlipped ? 'ON' : 'OFF'}`, [], '#fbbf24');
                if (activeLine.length > 0) {
                    const isBrilliant = currentMode === 'k';
                    const staleFlip = leadsToStalemate(lineBaseFen, activeLine[0]);
                    refreshKingMark(lineBaseFen);
                    highlightMove(activeLine, isBrilliant, false, false, staleFlip);
                }
                pawnRadarFen = ''; renderPawnRadar();
                threatRadarFen = ''; renderThreatRadar();
                hangFen = ''; renderHang();
                renderCoords();
                if (featReply && replyLayer.dataset.uci) drawReply(replyLayer.dataset.uci, getFEN());
            },
            menu: function () {
                if (menuPanel.contains(realT)) return;
                if (isPanelHidden) togglePanel();
                toggleMenu();
            },
            best: function () { if (featCombo) comboJ(); else doJ(); },
            three: function () {
                if (isCalculating || !isEngineReady || !engine) return;
                removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'k';
                hideFutureRibbon(); hideBookLine(); futureSans = []; futureChain = null; clearReply(); clearFuturePlayback();
                if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
                isCalculating = true;
                if (!isPanelHidden) setStatus('⏳', `Searching 3 moves ahead...${tempoTag()}`, [], '#00e5ff');
                if (useCache(currentFen)) { isCalculating = false; showBestMoveSoon(); return; }
                startEngineSearch(currentFen, engineDepth, Math.max(3500, engineMoveTime));
            },
            forecast: function () {
                if (futureActive || futurePlayMoves.length) { cancelWholeGame(); return; }
                if (isCalculating || !isEngineReady || !engine) return;
                startWholeGame();
            },
            forecastPause: function () { if (futurePlayMoves.length) toggleFuturePlayback(); },
            forecastBack: function () { if (futurePlayMoves.length) stepFuturePlayback(-1); },
            forecastNext: function () { if (futurePlayMoves.length) stepFuturePlayback(1); },
            forecastStop: function () { if (futureActive || futurePlayMoves.length) cancelWholeGame(); },
            reset: function () {
                cancelWholeGame();
                removeHighlights(); activeLine = []; isChoosingFuture = false;
                hideFutureRibbon(); hideBookLine(); futureSans = []; futureChain = null; clearReply(); clearFuturePlayback();
                clearQualityBadge(); baselineEval = null; lastBoardFen = ''; suggestBadge = null; nextCheckSqs = [];
                queuedMoveCheck = null; autoJLastFen = '';
                evalHistory = [];
                positionSeen.clear(); moveLog = []; lastFenKeySeen = ''; lastRepeatKey = '';
                qualityStats = { me: emptyQualityStats(), opp: emptyQualityStats() };
                alertBanner.classList.remove('show');
                lastMateFen = ''; confettiParts = [];
                engineCache.clear(); cacheHits = 0;
                pawnRadarFen = ''; threatRadarFen = ''; hangFen = '';
                moodChip.classList.remove('visible');
                mateCounter.classList.remove('visible');
                chatBubble.classList.remove('show');
                fxFlash.classList.remove('show');
                renderInsight();
                renderMood();
                manualColor = null;
                localStorage.removeItem('chess_assist_color');
                myColor = detectMyColor();
                if (!isPanelHidden) setStatus('♟️', 'Cleared (Auto Color)', [], '#00ff88');
            }
        };

        // одна клавиша может запускать несколько команд — выполняем все совпадения
        const hits = BIND_ACTIONS.filter(a => bound(a.id) && bindAllowed(a.id));
        let did = false;
        for (const a of hits) {
            if (featRoundAsk && (a.id === 'color' || a.id === 'flip')) continue;
            const fn = H[a.id];
            if (!fn) continue;
            try {
                fn();
                did = true;
            } catch (err) { console.warn('[CA bind]', a.id, err); }
        }
        if (hits.length) {
            ['threat','hang','reply','gifts','only'].forEach(function (id) {
                if (hits.some(a => a.id === id)) markFeatureTabs();
            });
        }
        if (did) e.preventDefault();
    });

    function startFutureCalculation() {
        removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'f1';
        if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
        isCalculating = true;
        if (!isPanelHidden) setStatus('⏳', `Looking ${futureMovesCount} moves ahead...`, [], '#00e5ff');
        startEngineSearch(currentFen, engineDepth, Math.max(6000, engineMoveTime));
    }

    // ── F1: прогноз всей партии ─────────────────────────────────
    function futureBadgeColor(i) {
        if (uiTheme === 'mono') {
            const v = 170 + (i % 5) * 17;
            return { bg: `rgb(${v},${v},${v})`, fg: '#0a0a0a' };
        }
        if (i === 1) return { bg: '#00d4ff', fg: '#04121a' };
        if (i === 2) return { bg: '#fbbf24', fg: '#1a1204' };
        if (i === 3) return { bg: '#a855f7', fg: '#ffffff' };
        const h = (i * 47) % 360;
        return { bg: `hsl(${h}, 72%, 62%)`, fg: '#0b0f14' };
    }

    function startWholeGame() {
        removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'f1';
        suggestBadge = null; nextCheckSqs = []; clearQualityBadge(); hideFutureRibbon(); hideBookLine();
        if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
        futureChain = {
            startFen: currentFen, tailFen: currentFen,
            plies: [], sans: [], seen: new Set([fenKeyOf(currentFen)]),
            searches: 0, lastReason: ''
        };
        futureSans = [];
        futureActive = true;
        isCalculating = true;
        if (!isPanelHidden) setStatus('⏳', 'Прогноз всей партии...', [], '#00e5ff');
        if (useCache(currentFen)) {
            lastWasCacheHit = false;
            const cont = stepWholeGame();
            if (!cont) isCalculating = false;
            return;
        }
        startEngineSearch(currentFen, engineDepth, Math.max(4000, engineMoveTime));
    }

    function stepWholeGame() {
        const fc = futureChain;
        if (!fc) { futureActive = false; return false; }
        if (!multipvMoves.length) {
            futureActive = false;
            hideFutureRibbon();
            if (!isPanelHidden) setStatus('⚠️', 'Прогноз: нет линии', [], '#ff5555');
            return false;
        }
        multipvMoves.sort((a, b) => b.score - a.score);
        const pv = (multipvMoves[0].pv || multipvMoves[0].move).split(' ').filter(m => m.length >= 4);

        let tail = fc.tailFen;
        let stopped = false, reason = '';
        try {
            const g = new Chess(tail);
            for (const uci of pv) {
                if (fc.plies.length >= MAX_FUTURE_PLIES) { stopped = true; reason = 'cap'; break; }
                const mover = g.turn();
                const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
                if (!mv) { stopped = true; reason = 'end'; break; }
                fc.plies.push(uci);
                if (mover === myColor) fc.sans.push(mv.san);
                tail = g.fen();
                const key = fenKeyOf(tail);
                if (fc.seen.has(key)) { stopped = true; reason = 'repeat'; break; }
                fc.seen.add(key);
                if (g.game_over()) {
                    stopped = true;
                    reason = g.in_checkmate() ? 'mate' : (g.in_stalemate() ? 'stale' : 'draw');
                    break;
                }
            }
        } catch (e) { stopped = true; reason = 'end'; }
        fc.tailFen = tail;
        fc.lastReason = reason;

        const startTurn = fc.startFen.split(' ')[1];
        const ourMoves = fc.plies.filter((m, i) => (i % 2 === 0) === (startTurn === myColor));
        activeLine = ourMoves;
        lineBaseFen = fc.startFen;
        futureSans = fc.sans.slice();

        const canContinue = !stopped && fc.plies.length < MAX_FUTURE_PLIES && fc.searches < MAX_FUTURE_SEARCHES;

        if (canContinue) {
            // промежуточный этап: показываем найденную часть без ленты
            highlightMove(ourMoves, false, false, false, false);
            if (!isPanelHidden) {
                setStatus('🔮', `Прогноз: ${ourMoves.length} ходов · поиск ${fc.searches + 1}/${MAX_FUTURE_SEARCHES}`, ourMoves.slice(0, 5), '#00e5ff');
            }
            fc.searches++;
            if (useCache(tail)) { lastWasCacheHit = false; return stepWholeGame(); }
            multipvMoves = [];
            startEngineSearch(tail, Math.min(engineDepth, 20), 300);
            return true;   // цепочка продолжается — не сбрасывать isCalculating
        }

        futureActive = false;
        if (autoMoveMode === 'pre' && featAutoMove && ourMoves.length) {
            hideFutureRibbon();
            startPreMovePlayback(ourMoves);
        } else if (featPlayback && ourMoves.length) {
            startFuturePlayback(ourMoves);
        } else {
            highlightMove(ourMoves, false, reason === 'mate', false, false);
            renderFutureRibbon();
            if (!isPanelHidden) {
                const tag = reason === 'mate' ? ' · МАТ' : reason === 'stale' ? ' · ПАТ'
                    : reason === 'repeat' ? ' · повтор' : reason === 'draw' ? ' · ничья' : '';
                setStatus('🔮', `Прогноз: ${ourMoves.length} ходов${tag}`, ourMoves.slice(0, 5), '#00e5ff');
            }
        }
        return false;
    }

    function cancelWholeGame() {
        clearSuggestTimer();
        cancelPreMove();
        if (!futureActive && !futureChain && !futurePlayMoves.length) return;
        const wasBusy = isCalculating;
        futureActive = false;
        futureChain = null;
        currentMode = 'none';
        activeLine = [];
        futureSans = [];
        clearFuturePlayback();
        removeHighlights(); hideFutureRibbon(); clearQualityBadge();
        if (wasBusy) {
            discardBestmove = true;
            isCalculating = false;
            try { engine.postMessage('stop'); } catch (e) {}
        }
        if (!isPanelHidden) setStatus('⏹', 'Прогноз остановлен', [], '#94a3b8');
    }

    function renderFutureRibbon(shownCount) {
        if (!futureRibbon) return;
        if (currentMode !== 'f1' || !futureSans.length) { futureRibbon.classList.remove('visible'); return; }
        const reason = futureChain ? futureChain.lastReason : '';
        const total = futureSans.length;
        const shown = (typeof shownCount === 'number') ? Math.max(0, Math.min(total, shownCount)) : total;
        const chips = futureSans.map((s, i) => {
            const c = futureBadgeColor(i + 1);
            const cls = 'fr-chip' + (i >= shown ? ' future' : (i === shown - 1 ? ' current' : ''));
            return `<span class="${cls}"><b style="background:${tc(c.bg)};color:${tc(c.fg)}">${i + 1}</b>${s}</span>`;
        }).join('');
        const endTag = reason === 'mate' ? '<span class="fr-end">· МАТ</span>'
            : reason === 'stale' ? '<span class="fr-end">· ПАТ</span>'
                : reason === 'repeat' ? '<span class="fr-end">· повтор</span>'
                    : reason === 'draw' ? '<span class="fr-end">· ничья</span>' : '';
        const progress = shown < total ? ` · ${shown}/${total}` : '';
        futureRibbon.innerHTML =
            `<div class="fr-title">🔮 прогноз партии · ${total} ходов${progress} ${endTag}</div>` +
            `<div class="fr-moves">${chips}</div>`;
        futureRibbon.classList.add('visible');
    }

    function hideFutureRibbon() { if (futureRibbon) futureRibbon.classList.remove('visible'); }

    // ── покадровый показ готового прогноза ───────────────────────
    function stopFuturePlayback() {
        if (futurePlayTimer) { clearTimeout(futurePlayTimer); futurePlayTimer = null; }
    }
    function clearFuturePlayback() {
        stopFuturePlayback();
        futurePlayMoves = []; futurePlayIndex = 0; futurePlayPaused = false;
    }
    function renderPlaybackFrame() {
        if (currentMode !== 'f1' || !futurePlayMoves.length) return;
        // на доске остаётся только текущий ход — предыдущий исчезает
        const currentOnly = futurePlayIndex > 0 ? [futurePlayMoves[futurePlayIndex - 1]] : [];
        highlightMove(currentOnly, false, false, false, false);
        activeLine = currentOnly;
        renderFutureRibbon(futurePlayIndex);
        if (!isPanelHidden) {
            const pause = futurePlayPaused ? ' · ПАУЗА' : '';
            setStatus('▶', `Прогноз: ход ${futurePlayIndex}/${futurePlayMoves.length}${pause}`, currentOnly, '#00e5ff');
        }
    }
    function tickFuturePlayback() {
        stopFuturePlayback();
        if (!futurePlayPaused && futurePlayIndex < futurePlayMoves.length) {
            futurePlayIndex++;
            renderPlaybackFrame();
        }
        if (!futurePlayPaused && futurePlayIndex < futurePlayMoves.length) {
            futurePlayTimer = setTimeout(tickFuturePlayback, FUTURE_PLAY_DELAY);
        }
    }
    function startFuturePlayback(moves) {
        stopFuturePlayback();
        futurePlayMoves = moves.slice();
        futurePlayIndex = 0;
        futurePlayPaused = false;
        renderPlaybackFrame();
        if (futurePlayMoves.length) futurePlayTimer = setTimeout(tickFuturePlayback, FUTURE_PLAY_DELAY);
    }
    function toggleFuturePlayback() {
        if (!futurePlayMoves.length) return;
        futurePlayPaused = !futurePlayPaused;
        if (futurePlayPaused) stopFuturePlayback();
        else tickFuturePlayback();
        renderPlaybackFrame();
        if (!isPanelHidden) setStatus(futurePlayPaused ? '⏸' : '▶',
            futurePlayPaused ? 'Прогноз на паузе · Space — продолжить' : 'Прогноз продолжается', [], '#00e5ff');
    }
    function stepFuturePlayback(dir) {
        if (!futurePlayMoves.length) return;
        stopFuturePlayback();
        futurePlayPaused = true;
        futurePlayIndex = Math.max(0, Math.min(futurePlayMoves.length, futurePlayIndex + dir));
        renderPlaybackFrame();
    }

    // ── J как функция (зовётся кейбиндом и комбо) ───────────────
    function doJ() {
        if (isCalculating || !isEngineReady || !engine) return;
        removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'j';
        suggestBadge = null; nextCheckSqs = []; clearQualityBadge();
        hideFutureRibbon(); hideBookLine(); futureSans = []; futureChain = null; clearReply(); clearFuturePlayback();
        if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
        updateStaleRadar(currentFen);
        const fenShort = currentFen.split(' ').slice(0, 3).join(' ');
        if (FAST_TRAP_DATABASE[fenShort]) {
            const trapMove = FAST_TRAP_DATABASE[fenShort];
            activeLine = [trapMove]; lineBaseFen = currentFen;
            suggestBadge = featRating ? { to: trapMove.slice(2, 4), kind: 'book' } : null;
            nextCheckSqs = computeNextCheckSqs(currentFen, [trapMove]);
            refreshKingMark(currentFen);
            highlightMove([trapMove], false, false);
            if (!isPanelHidden) setStatus('♟', `Trap${staleSuffix(currentFen, [trapMove])}`, [trapMove], '#ffaa00');
            maybeAutoMove(trapMove);
            return;
        }
        const allBook = featBookAll ? getAllBookMoves(currentFen) : [];
        if (allBook.length) {
            const allUcis = allBook.map(x => x.uci);
            const allStale = allUcis.some(m => leadsToStalemate(currentFen, m));
            activeLine = allUcis.slice(); lineBaseFen = currentFen;
            suggestBadge = featRating ? { to: allUcis[0].slice(2, 4), kind: 'book' } : null;
            nextCheckSqs = computeNextCheckSqs(currentFen, allUcis);
            refreshKingMark(currentFen);
            highlightMove(allUcis, false, false, !allStale, allStale);
            if (!isPanelHidden) setStatus('📚', `Book: все (${allUcis.length})${allStale ? ' · ПАТ' : ''}`, allUcis.slice(0, 6), '#f0a35e');
            renderAllBookLines(currentFen);
            maybeAutoMove(allUcis[0]);
            return;
        }
        const book = getBookMove(currentFen);
        if (book) {
            const bookMoves = book.ucis || [book.uci];
            const bookStale = bookMoves.some(m => leadsToStalemate(currentFen, m));
            activeLine = bookMoves.slice(); lineBaseFen = currentFen;
            suggestBadge = featRating ? { to: bookMoves[0].slice(2, 4), kind: 'book' } : null;
            nextCheckSqs = computeNextCheckSqs(currentFen, bookMoves);
            refreshKingMark(currentFen);
            highlightMove(bookMoves, false, false, !bookStale, bookStale);
            if (!isPanelHidden) setStatus('📖', `Book: ${book.name}${bookStale ? ' · ПАТ' : staleSuffix(currentFen, bookMoves)}`, bookMoves, bookStale ? '#ff4d4d' : '#ffaa00');
            renderBookLine(currentFen, book.name);
            maybeAutoMove(bookMoves[0]);
            return;
        }
        if (useCache(currentFen)) { showBestMoveSoon(); return; }
        isCalculating = true;
        if (!isPanelHidden) setStatus('⏳', `Calculating...${tempoTag()}`, [], '#00e5ff');
        startEngineSearch(currentFen, engineDepth, engineMoveTime);
    }

    // Ручное выключение «★ ходы» перебивает комбо, авто-J и пресеты
    function forceRatingOn() {
        if (ratingManualOff || featRating) return;
        featRating = true;
        localStorage.setItem('chess_assist_feat_rating', 'true');
    }

    // ── КОМБО: C — переключатель режима, J меняет поведение ─────
    function setCombo(on) {
        featCombo = on;
        localStorage.setItem('chess_assist_feat_combo', on ? 'true' : 'false');
        if (on) {
            featOnly = true; featReply = true; featHang = true;
            forceRatingOn();
            localStorage.setItem('chess_assist_feat_only', 'true');
            localStorage.setItem('chess_assist_feat_reply', 'true');
            localStorage.setItem('chess_assist_feat_hang', 'true');
            hangFen = ''; renderHang();
            markFeatureTabs();
            if (!isPanelHidden) setStatus('🧠', 'Комбо вкл — J теперь Y+R+H+ход', [], '#00ff88');
        } else {
            featOnly = false; featReply = false; featHang = false;
            localStorage.setItem('chess_assist_feat_only', 'false');
            localStorage.setItem('chess_assist_feat_reply', 'false');
            localStorage.setItem('chess_assist_feat_hang', 'false');
            hangLayer.innerHTML = ''; clearReply();
            markFeatureTabs();
            if (!isPanelHidden) setStatus('🧠', 'Комбо выкл — J быстрый ход', [], '#94a3b8');
        }
    }

    // J в режиме комбо: гарантируем Y+R+H и запускаем анализ
    function comboJ() {
        if (!featOnly) { featOnly = true; localStorage.setItem('chess_assist_feat_only', 'true'); }
        if (!featReply) { featReply = true; localStorage.setItem('chess_assist_feat_reply', 'true'); }
        if (!featHang) { featHang = true; localStorage.setItem('chess_assist_feat_hang', 'true'); hangFen = ''; renderHang(); }
        forceRatingOn();
        markFeatureTabs();
        doJ();
    }

    // ──-generic флаг по имени (для пресета) ──────────────────────
    function getFeatureFlag(k) {
        switch (k) {
            case 'king': return featKing;
            case 'stale': return featStale;
            case 'eval': return featEval;
            case 'rating': return featRating;
            case 'check': return featNextCheck;
            case 'graph': return featGraph;
            case 'alerts': return featAlerts;
            case 'sound': return featSound;
            case 'confetti': return featConfetti;
            case 'mood': return featMood;
            case 'chat': return featChat;
            case 'shake': return featShake;
            case 'pawn': return featPawnRadar;
            case 'threat': return featThreatRadar;
            case 'hang': return featHang;
            case 'reply': return featReply;
            case 'only': return featOnly;
            case 'combo': return featCombo;
            case 'autoj': return featAutoJ;
            case 'cache': return featCache;
            case 'gifts': return featGifts;
            case 'bookline': return featBookLine;
            case 'bookall': return featBookAll;
            case 'roundask': return featRoundAsk;
            case 'automove': return featAutoMove;
            case 'hiddenrun': return featHiddenRun;
            case 'matehunt': return featMateHunt;
            case 'keysonly': return featKeysOnly;
            case 'repeat': return featRepeat;
            case 'clock': return featMoveClock;
            case 'material': return featMaterial;
            case 'random': return featRandom;
            case 'coords': return featCoords;
            case 'pawnstruct': return featPawnStruct;
            case 'fastrating': return featFastRating;
            case 'movelog': return featMoveLog;
            case 'rumble': return featRumble;
            default: return false;
        }
    }
    function setFeatureFlag(k, v, force) {
        switch (k) {
            case 'king': featKing = v; break;
            case 'stale': featStale = v; break;
            case 'eval': featEval = v; break;
            case 'rating': if (v && ratingManualOff && !force) return; featRating = v; break;
            case 'check': featNextCheck = v; break;
            case 'graph': featGraph = v; break;
            case 'alerts': featAlerts = v; break;
            case 'sound': featSound = v; break;
            case 'confetti': featConfetti = v; break;
            case 'mood': featMood = v; break;
            case 'chat': featChat = v; break;
            case 'shake': featShake = v; break;
            case 'pawn': featPawnRadar = v; break;
            case 'threat': featThreatRadar = v; break;
            case 'hang': featHang = v; break;
            case 'reply': featReply = v; break;
            case 'only': featOnly = v; break;
            case 'combo': featCombo = v; break;
            case 'autoj': featAutoJ = v; break;
            case 'cache': featCache = v; break;
            case 'gifts': featGifts = v; break;
            case 'bookline': featBookLine = v; break;
            case 'bookall': featBookAll = v; break;
            case 'roundask': featRoundAsk = v; break;
            case 'automove': featAutoMove = v; break;
            case 'hiddenrun': featHiddenRun = v; break;
            case 'matehunt': featMateHunt = v; break;
            case 'keysonly': featKeysOnly = v; break;
            case 'repeat': featRepeat = v; break;
            case 'clock': featMoveClock = v; break;
            case 'material': featMaterial = v; break;
            case 'random': featRandom = v; break;
            case 'coords': featCoords = v; break;
            case 'pawnstruct': featPawnStruct = v; break;
            case 'fastrating': featFastRating = v; break;
            case 'movelog': featMoveLog = v; break;
            case 'rumble': featRumble = v; break;
            default: return;
        }
        localStorage.setItem(`chess_assist_feat_${k}`, v ? 'true' : 'false');
    }

    // ПРЕСЕТ «только классика»: пункт в самом низу списка «Фишки»
    function setClassicMode(on) {
        featClassic = on;
        localStorage.setItem('chess_assist_preset_classic', on ? 'true' : 'false');
        if (on) {
            // режимы взаимно исключают друг друга
            featKeysOnly = false;
            localStorage.setItem('chess_assist_feat_keysonly', 'false');
            classicSnapshot = {};
            CLASSIC_NEW_KEYS.forEach(k => { classicSnapshot[k] = getFeatureFlag(k); setFeatureFlag(k, false); });
            CLASSIC_CORE_KEYS.forEach(k => { setFeatureFlag(k, true); });
            pawnLayer.innerHTML = ''; threatLayer.innerHTML = ''; hangLayer.innerHTML = ''; giftLayer.innerHTML = '';
            clearReply(); alertBanner.classList.remove('show'); chatBubble.classList.remove('show');
            moodChip.classList.remove('visible'); mateCounter.classList.remove('visible'); fxFlash.classList.remove('show');
            confettiParts = []; hideFutureRibbon(); hideBookLine();
            autoJLastFen = '';
            markFeatureTabs();
            stopRumbleWorkers();
            if (!isPanelHidden) setStatus('🔒', 'Классика: только J K F1 F2 F3 [ O', [], '#00d4ff');
        } else {
            if (classicSnapshot) CLASSIC_NEW_KEYS.forEach(k => setFeatureFlag(k, !!classicSnapshot[k]));
            classicSnapshot = null;
            pawnRadarFen = ''; threatRadarFen = ''; hangFen = ''; giftFen = '';
            renderPawnRadar(); renderThreatRadar(); renderHang(); renderGifts();
            markFeatureTabs(); renderMood(); renderInsight();
            if (featRumble) ensureRumbleWorkers();
            if (!isPanelHidden) setStatus('🔓', 'Классика выкл — все фишки возвращены', [], '#94a3b8');
        }
    }

    // AUTO J: анализ на каждом нашем ходу
    function maybeAutoJ() {
        if ((!featAutoJ && !featAutoMove) || (isPanelHidden && !featHiddenRun)) return;
        if (isCalculating || ratingActive || suggestTimer || premoveRunning || !isEngineReady || !engine) return;
        if (currentMode === 'k' || currentMode === 'f1' || futureActive || isChoosingFuture) return;
        const fen = getFEN();
        if (!fen) return;
        if (autoMoveMode === 'analysis') {
            // в режиме анализа движок ходит за обе стороны
            if (typeof Chess !== 'undefined') {
                try { if (new Chess(fen).game_over()) return; } catch (e) {}
            }
        } else if (fen.split(' ')[1] !== myColor) return;
        const key = fenKeyOf(fen);
        if (key === autoJLastFen) return;
        autoJLastFen = key;
        if (featCombo) comboJ(); else doJ();
    }

    renderCoords();
    ensureMonoFonts();
    applyUi(uiCustom, false);
    if (activeGamePresetId) {
        const gp = findPreset('game', activeGamePresetId);
        if (gp) applyGamePreset(gp, false);
    }
    if (activeMenuPresetId) {
        const mp = findPreset('menu', activeMenuPresetId);
        if (mp) applyMenuPreset(mp, false);
    }
    if (activeAlgPresetId) {
        const ap = findPreset('alg', activeAlgPresetId);
        if (ap) applyAlgPreset(ap, false);
    }
    caAutoDebug('loaded', { featAutoMove: featAutoMove, tempoMode: tempoMode, engineStyle: engineStyle, randomStyle: randomStyle });
    // стили с GitHub всегда свежие: догружаем с cache-buster'ом перед стартом движка
    bootFreshStyles(function () {
        applyEngineStyle();
        initEngine();
    });
})();
// ==UserScript==
// @name         The Swaggiest Chess Helper V.69.0 — Presets & Brilliancy Edition
// @name:ru      Самый сваговый шахматный помощник V.69.0 — Пресеты и Бриллианты
// @namespace    http://tampermonkey.net/
// @version      69.0
// @updateURL    https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/main/sixseven.js
// @downloadURL  https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/main/sixseven.js
// @description  Stockfish WASM Assist: F2 color, F3 flip, Hunter style and multi-engine rumble voting.
// @description:ru Помощник для Chess.com: F2 цвет, F3 переворот, стиль «Охотник» и голосование нескольких Stockfish.
// @author       urs_ditch (patched by LO & ENI)
// @license      CC BY-NC-ND 4.0
// @match        https://www.chess.com/*
// @grant        GM_xmlhttpRequest
// @connect      raw.githubusercontent.com
// @connect      *
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/_common.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/balanced.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/defensive.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/aggressive.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/gambit.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/positional.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/sharp.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/solid.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/human.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/hunter.js
// @require      https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/styles/ok/brilliant.js
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    const STOCKFISH_WASM_WORKER = 'https://raw.githubusercontent.com/FLg1x/TEST/refs/heads/main/stockfish-19.js';
    const STOCKFISH_WASM_LEGACY = 'https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/refs/heads/main/stockfish-19-asm.js';
    const NNUE_GLUE = 'https://cdn.jsdelivr.net/npm/stockfish-nnue.wasm@1.0.0-1946a675.smolnet/stockfish.js';
    const NNUE_WASM = 'https://cdn.jsdelivr.net/npm/stockfish-nnue.wasm@1.0.0-1946a675.smolnet/stockfish.wasm';
    const LOCAL_WASM_PATH = 'file:///C:/Users/Admin/Downloads/test/stockfish-19.wasm';
    const LOCAL_GLUE_PATH = 'file:///C:/Users/Admin/Downloads/test/stockfish-19.js';
    const LEGACY_GLUE_PATH = 'file:///C:/Users/Admin/Downloads/test/stockfish-19-asm.js';
    let engineSource = localStorage.getItem('chess_assist_engine_src');
    // один раз принудительно ставим GitHub основным, дальше выбор пользователя сохраняется
    if (localStorage.getItem('chess_assist_engine_src_v2') !== '1') {
        engineSource = 'github';
        localStorage.setItem('chess_assist_engine_src', 'github');
        localStorage.setItem('chess_assist_engine_src_v2', '1');
    }
    if (engineSource !== 'local' && engineSource !== 'github' && engineSource !== 'nnue') engineSource = 'github';
    let wasmObjectUrl = null;
    let engineInitTimer = null;
    let engineGlueIndex = 0;
    const CHESS_JS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js';
    const STYLE_BASE = 'https://raw.githubusercontent.com/FLg1x/wowthatssoawesome/main/styles/ok/';
    const STYLE_FILES = ['_common', 'balanced', 'defensive', 'aggressive', 'gambit', 'positional',
        'sharp', 'solid', 'human', 'hunter', 'brilliant'];
    let stylesBooted = false;
    function bootFreshStyles(done) {
        if (stylesBooted) { done(); return; }
        stylesBooted = true;
        let finished = false;
        const finish = function () { if (!finished) { finished = true; done(); } };
        setTimeout(finish, 6000);
        if (typeof GM_xmlhttpRequest !== 'function') { finish(); return; }
        let left = STYLE_FILES.length;
        STYLE_FILES.forEach(function (name) {
            GM_xmlhttpRequest({
                method: 'GET',
                url: STYLE_BASE + name + '.js?cb=' + Date.now() + '_' + Math.random().toString(36).slice(2),
                onload: function (r) {
                    if (r && (r.status === 200 || !r.status) && r.responseText) {
                        try { window.eval(r.responseText); } catch (e) { console.warn('[CA style]', name, e); }
                    }
                    if (--left === 0) finish();
                },
                onerror: function () { if (--left === 0) finish(); },
                ontimeout: function () { if (--left === 0) finish(); }
            });
        });
    }

    const script = document.createElement('script');
    script.src = CHESS_JS_CDN;
    document.head.appendChild(script);

    let engine = null;
    let isCalculating = false;
    let isEngineReady = false;
    let currentFen = '';
    let multipvMoves = [];
    let currentMode = 'j';
    let isPanelHidden = false;

    // ── v68: «борьба крутяк» — несколько Stockfish голосуют за ход ───
    let featRumble = localStorage.getItem('chess_assist_feat_rumble') === 'true';
    const RUMBLE_SIZE = 3;
    const RUMBLE_POOL = ['aggressive', 'defensive', 'sharp', 'gambit', 'solid', 'hunter', 'balanced', 'human', 'positional'];
    const STYLE_SHORT = { balanced: 'BL', defensive: 'DEF', aggressive: 'AGG', gambit: 'GMB', positional: 'POS', sharp: 'SHP', solid: 'SLD', human: 'HUM', hunter: 'HNT' };
    let rumbleWorkers = [];
    let rumbleResults = [];
    let rumbleCursor = 0;
    let rumbleRosterNow = [];

    let activeLine = [];
    let lineBaseFen = '';

    // король, которому светит мат: { sq: 'e8', cls: 'hl-king-lost' | 'hl-king-check' }
    let kingMark = null;
    let lastEngineEval = null;
    let lastEngineFen = '';
    let lastSearchDepth = 0;

    // ── фишки: включаются/выключаются в меню ──────────────────────
    let featKing = localStorage.getItem('chess_assist_feat_king') !== 'false';
    let featStale = localStorage.getItem('chess_assist_feat_stale') !== 'false';
    let featEval = localStorage.getItem('chess_assist_feat_eval') !== 'false';
    let ratingManualOff = localStorage.getItem('chess_assist_rating_manual_off') === 'true' ||
        localStorage.getItem('chess_assist_feat_rating') === 'false';
    let featRating = !ratingManualOff && localStorage.getItem('chess_assist_feat_rating') !== 'false';
    let featNextCheck = localStorage.getItem('chess_assist_feat_check') !== 'false';
    let featGraph = localStorage.getItem('chess_assist_feat_graph') !== 'false';
    let featAlerts = localStorage.getItem('chess_assist_feat_alerts') !== 'false';
    let featSound = localStorage.getItem('chess_assist_feat_sound') === 'true';
    let featConfetti = localStorage.getItem('chess_assist_feat_confetti') !== 'false';
    let featMood = localStorage.getItem('chess_assist_feat_mood') !== 'false';
    let featChat = localStorage.getItem('chess_assist_feat_chat') !== 'false';
    let featShake = localStorage.getItem('chess_assist_feat_shake') !== 'false';
    let featPawnRadar = localStorage.getItem('chess_assist_feat_pawn') === 'true';
    let pawnRadarCount = 0;
    let pawnRadarFen = '';
    let featThreatRadar = localStorage.getItem('chess_assist_feat_threat') === 'true';
    let threatRadarCount = 0;
    let threatRadarFen = '';
    let featHang = localStorage.getItem('chess_assist_feat_hang') === 'true';
    let hangCount = 0;
    let hangFen = '';
    let featReply = localStorage.getItem('chess_assist_feat_reply') === 'true';
    let featOnly = localStorage.getItem('chess_assist_feat_only') === 'true';
    let featCombo = localStorage.getItem('chess_assist_feat_combo') === 'true';
    let featAutoJ = localStorage.getItem('chess_assist_feat_autoj') === 'true';
    let autoJLastFen = '';
    let featKeysOnly = localStorage.getItem('chess_assist_feat_keysonly') === 'true';
    let featBookAll = localStorage.getItem('chess_assist_feat_bookall') === 'true';
    let featRoundAsk = localStorage.getItem('chess_assist_feat_roundask') === 'true';
    let featAutoMove = localStorage.getItem('chess_assist_feat_automove') === 'true';
    let featHiddenRun = localStorage.getItem('chess_assist_feat_hiddenrun') !== 'false';
    let featMateHunt = localStorage.getItem('chess_assist_feat_matehunt') === 'true';
    let autoMoveMode = localStorage.getItem('chess_assist_automove_mode');
    if (autoMoveMode !== 'pre' && autoMoveMode !== 'normal' && autoMoveMode !== 'analysis') autoMoveMode = 'normal';
    let premoveQueue = [];
    let premoveIndex = 0;
    let premoveRunning = false;
    let premoveTimer = null;
    let premoveLastFen = '';
    let autoMovePending = false;
    let autoMoveBaseFen = '';
    let autoMoveKey = '';
    let autoMoveWatchdog = null;
    let autoMoveTimer = null;
    let autoDelayA = parseFloat(localStorage.getItem('chess_assist_automove_delay_a'));
    if (!isFinite(autoDelayA) || autoDelayA < 0) autoDelayA = 0.4;
    let autoDelayB = parseFloat(localStorage.getItem('chess_assist_automove_delay_b'));
    if (!isFinite(autoDelayB) || autoDelayB <= 0) autoDelayB = NaN;
    let roundModalOpen = false;
    // состояние раунда переживает перезагрузку страницы
    let roundState = null;
    try { roundState = JSON.parse(localStorage.getItem('chess_assist_round_state') || 'null'); } catch (e) { roundState = null; }
    let roundAskedKey = (roundState && roundState.fenKey) || '';
    let lastRoundFullmove = (roundState && roundState.fullmove) || 0;
    function saveRoundState(fullmove, fenKey) {
        try {
            localStorage.setItem('chess_assist_round_state', JSON.stringify({
                fullmove: fullmove || 1,
                fenKey: fenKey || '',
                color: myColor,
                ts: Date.now()
            }));
        } catch (e) {}
    }
    let featMate = true;   // мат-счётчик — всегда включён по базе
    let featClassic = localStorage.getItem('chess_assist_preset_classic') === 'true';
    let classicSnapshot = null;
    let featPlayback = true;   // покадровый прогноз — всегда включён по базе

    // покадровый показ прогноза F1
    let futurePlayMoves = [];
    let futurePlayIndex = 0;
    let futurePlayTimer = null;
    let futurePlayPaused = false;
    const FUTURE_PLAY_DELAY = 700;
    const CLASSIC_NEW_KEYS = ['combo','autoj','automove','gifts','bookline','pawn','threat','hang','reply','only','confetti','mood','chat','shake','sound','graph','alerts','repeat','clock','material','random','coords','pawnstruct','fastrating','movelog','rumble'];
    const CLASSIC_CORE_KEYS = ['king','stale','eval','rating','check'];

    // статистика качества ходов и история оценки
    const QUALITY_KEYS = ['brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];
    function emptyQualityStats() {
        const o = {};
        QUALITY_KEYS.forEach(k => { o[k] = 0; });
        return o;
    }
    let qualityStats = { me: emptyQualityStats(), opp: emptyQualityStats() };
    let evalHistory = [];
    let alertTimer = null;
    let audioCtx = null;

    // оценка сыгранных ходов: базовая позиция перед нашим ходом
    let baselineEval = null;
    let ratingActive = false;
    let pendingRating = null;
    let lastBoardFen = '';
    let queuedMoveCheck = null;   // ход, пришедший во время поиска движка — оценим после
    let suggestBadge = null;      // метка на подсказанном ходе (внутри highlightLayer)
    let tacticNote = '';          // пояснение материал-ориентированного выбора хода
    let checkerNote = '';         // диагноз чекера материала (SaaS-стиль)
    let councilNote = '';         // результат встроенного совета бриллиантов
    let nextCheckSqs = [];        // куда будет шах после подсказанного хода
    let qualityTimer = null;
    let searchWatchdog = null;
    let suggestTimer = null;      // отложенный показ хода (при задержке > 0)

    // ── память движка: хэш (МБ) + кэш позиций ───────────────────
    const HASH_OPTIONS = [128, 256, 512, 1024];
    let engineHash = parseInt(localStorage.getItem('chess_assist_hash'), 10);
    if (!HASH_OPTIONS.includes(engineHash)) engineHash = 512;
    let featCache = localStorage.getItem('chess_assist_feat_cache') !== 'false';
    let featGifts = localStorage.getItem('chess_assist_feat_gifts') !== 'false';
    let giftFen = '';
    let giftCount = 0;
    let featBookLine = localStorage.getItem('chess_assist_feat_bookline') !== 'false';
    let featRepeat = localStorage.getItem('chess_assist_feat_repeat') !== 'false';
    let featMoveClock = localStorage.getItem('chess_assist_feat_clock') !== 'false';
    let featMaterial = localStorage.getItem('chess_assist_feat_material') !== 'false';
    let featRandom = localStorage.getItem('chess_assist_feat_random') === 'true';
    let featCoords = localStorage.getItem('chess_assist_feat_coords') === 'true';
    let featPawnStruct = localStorage.getItem('chess_assist_feat_pawnstruct') !== 'false';
    let featFastRating = localStorage.getItem('chess_assist_feat_fastrating') === 'true';
    let featMoveLog = localStorage.getItem('chess_assist_feat_movelog') !== 'false';
    let positionSeen = new Map();
    let lastFenKeySeen = '';
    let lastClockFen = '';
    let lastRepeatKey = '';
    let lastFenChangeAt = Date.now();
    let moveLog = [];
    const engineCache = new Map();     // key -> { lines, depth, ts }
    const CACHE_LIMIT = 400;
    let lastSearchFen = '';
    let cacheHits = 0;
    let lastWasCacheHit = false;

    const MOVE_CLASSES = {
        brilliant:   { text: '!!', color: '#22d3ee', label: 'Brilliant' },
        great:       { text: '!',  color: '#58a6ff', label: 'Great' },
        best:        { text: '★',  color: '#7ee787', label: 'Best' },
        good:        { text: '✓',  color: '#9ece6a', label: 'Good' },
        book:        { text: '📖', color: '#f0a35e', label: 'Теория' },
        inaccuracy:  { text: '?!', color: '#f2cc60', label: 'Inaccuracy' },
        mistake:     { text: '?',  color: '#ff9e64', label: 'Mistake' },
        blunder:     { text: '??', color: '#ff5c5c', label: 'Blunder' },
        only:        { text: '★', color: '#fbbf24', label: 'Only move' },
        check:       { text: '+',  color: '#3fb950', label: 'Шах' }
    };

    // ── движок: время и глубина ──────────────────────────────────
    const TIME_OPTIONS = [300, 500, 800, 1000, 1500, 2500, 4000, 6000, 10000];
    let timeIsCustom = localStorage.getItem('chess_assist_time_custom') === 'true';
    let engineMoveTime = parseInt(localStorage.getItem('chess_assist_time'), 10);
    if (timeIsCustom) {
        if (!Number.isFinite(engineMoveTime) || engineMoveTime < 100 || engineMoveTime > 120000) { engineMoveTime = 1000; timeIsCustom = false; }
    } else if (!TIME_OPTIONS.includes(engineMoveTime)) engineMoveTime = 1000;
    const DEPTH_OPTIONS = [500, 240, 120, 86, 64, 48, 40, 32, 24, 20, 16];
    let depthIsCustom = localStorage.getItem('chess_assist_depth_custom') === 'true';
    let engineDepth = parseInt(localStorage.getItem('chess_assist_depth'), 10);
    if (depthIsCustom) {
        if (!Number.isFinite(engineDepth) || engineDepth < 4 || engineDepth > 500) { engineDepth = 120; depthIsCustom = false; }
    } else if (!DEPTH_OPTIONS.includes(engineDepth)) engineDepth = 120;

    // радар пата: ходы, которые прямо сейчас дают пат
    let staleRadarFen = '';
    let staleRadarMoves = [];

    let isChoosingFuture = false;
    let futureMovesCount = 10;

    // ── F1: прогноз всей партии (итеративное продление линии) ────
    const MAX_FUTURE_PLIES = 240;     // до ~120 наших ходов
    const MAX_FUTURE_SEARCHES = 60;   // продлений поиска
    let futureChain = null;           // { startFen, tailFen, plies, sans, seen, searches, lastReason }
    let futureActive = false;         // идёт ли цепочка прогноза прямо сейчас
    let futureSans = [];              // SAN наших ходов для ленты
    let discardBestmove = false;      // отменить прогноз — проглотить следующий bestmove

    let myColor = 'w';
    let manualColor = localStorage.getItem('chess_assist_color');
    if (manualColor !== 'w' && manualColor !== 'b') manualColor = null;

    let forceFlipped = localStorage.getItem('chess_assist_flip') === 'true';

    // ── тема интерфейса ─────────────────────────────────────────
    const THEMES = [
        { id: 'glass',    name: 'Стёкло (по умолчанию)' },
        { id: 'midnight', name: 'Полночь — синий' },
        { id: 'light',    name: 'Светлая' },
        { id: 'neon',     name: 'Неон' },
        { id: 'solar',    name: 'Солнечная' },
        { id: 'mono',     name: 'Монохром (R=G=B)' }
    ];
    let uiTheme = localStorage.getItem('chess_assist_theme') || 'glass';
    if (!THEMES.some(t => t.id === uiTheme)) uiTheme = 'glass';

    // монохром: любой цвет превращается в равные R=G=B (без единого цветного оттенка)
    function gray(color) {
        if (typeof color !== 'string') return '#808080';
        let r = 128, g = 128, b = 128, a = 1;
        let m = color.match(/^#([0-9a-f]{6})$/i);
        if (m) {
            r = parseInt(m[1].slice(0, 2), 16); g = parseInt(m[1].slice(2, 4), 16); b = parseInt(m[1].slice(4, 6), 16);
        } else {
            m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
            if (m) { r = +m[1]; g = +m[2]; b = +m[3]; if (m[4] !== undefined) a = +m[4]; }
        }
        const v = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        return a < 1 ? `rgba(${v},${v},${v},${a})` : `rgb(${v},${v},${v})`;
    }
    function tc(color) { return uiTheme === 'mono' ? gray(color) : color; }
    function ensureMonoFonts() {
        if (uiTheme !== 'mono') return;
        if (document.getElementById('ca-mono-fonts')) return;
        const st = document.createElement('style');
        st.id = 'ca-mono-fonts';
        st.textContent = '@import url("https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap");';
        (document.head || document.documentElement).appendChild(st);
    }

    // ── ДОБАВЛЕНО v44.1: стиль движка и дебют ─────────────────────
    let engineStyle = localStorage.getItem('chess_assist_style');
    if (!['balanced', 'defensive', 'aggressive', 'gambit', 'positional', 'sharp', 'solid', 'human', 'hunter', 'brilliant'].includes(engineStyle)) engineStyle = 'balanced';

    // режим стиля: старый Contempt или новый алгоритм из styles/*.js
    let styleMode = localStorage.getItem('chess_assist_style_mode');
    if (styleMode !== 'contempt' && styleMode !== 'algorithm') styleMode = 'algorithm';
    let styleTemp = parseFloat(localStorage.getItem('chess_assist_style_temp'));
    if (!isFinite(styleTemp) || styleTemp < 0 || styleTemp > 100) styleTemp = 35;
    let styleAggro = parseFloat(localStorage.getItem('chess_assist_style_aggro'));
    if (!isFinite(styleAggro) || styleAggro < 0 || styleAggro > 100) styleAggro = 60;
    let styleSac = parseFloat(localStorage.getItem('chess_assist_style_sac'));
    if (!isFinite(styleSac) || styleSac < 0 || styleSac > 900) styleSac = 180;

    // темп показа хода: задержка перед мувом и глубина поиска
    const TEMPO = {
        normal: { label: 'Обычный', delay: 0,   minTime: 0,    multipv: 5 },
        blitz:  { label: 'Blitz',   delay: 0,   minTime: 0,    multipv: 5 },
        bullet: { label: 'Bullet',  delay: 0,   minTime: 0,    multipv: 5, movetimeMax: 100 },
        slow:   { label: 'Slow',    delay: 0,   minTime: 9000, multipv: 12 }
    };
    let tempoMode = localStorage.getItem('chess_assist_tempo');
    if (!TEMPO[tempoMode]) tempoMode = 'normal';
    function tempoTag() {
        return tempoMode === 'normal' ? '' :
            (tempoMode === 'blitz' ? ' · blitz' :
                (tempoMode === 'bullet' ? ' · bullet' : ' · slow 9s'));
    }

    let openingChoice = localStorage.getItem('chess_assist_opening');

    let sideTab = localStorage.getItem('chess_assist_side_tab') || 'w';
    let catTab = localStorage.getItem('chess_assist_cat_tab') || 'all';

    // ── v69: пресеты игры/меню и стили рандома между авто-ходами ───
    const PRESET_GAME_KEY = 'chess_assist_game_presets_v1';
    const PRESET_MENU_KEY = 'chess_assist_menu_presets_v1';
    const PRESET_GAME_OVERRIDE_KEY = 'chess_assist_game_preset_overrides_v1';
    const PRESET_MENU_OVERRIDE_KEY = 'chess_assist_menu_preset_overrides_v1';
    const PRESET_BINDS_KEY = 'chess_assist_keybinds_v1';

    let randomStyle = localStorage.getItem('chess_assist_random_style');
    if (randomStyle !== 'plain' && randomStyle !== 'human') randomStyle = 'plain';
    let randomWindow = parseFloat(localStorage.getItem('chess_assist_random_window'));
    if (!isFinite(randomWindow) || randomWindow < 0) randomWindow = 30;
    let humanRandomWeight = parseFloat(localStorage.getItem('chess_assist_human_random_weight'));
    if (!isFinite(humanRandomWeight) || humanRandomWeight < 0) humanRandomWeight = 100;
    let humanRandomJitter = parseFloat(localStorage.getItem('chess_assist_human_random_jitter'));
    if (!isFinite(humanRandomJitter) || humanRandomJitter < 0) humanRandomJitter = 35;
    let lastOppDifficulty = 0.5;
    let lastOppDifficultyAt = 0;

    const ALL_FLAG_KEYS = [
        'combo', 'king', 'stale', 'eval', 'rating', 'check', 'graph', 'alerts', 'sound',
        'confetti', 'mood', 'chat', 'shake', 'pawn', 'threat', 'hang', 'reply', 'only',
        'autoj', 'cache', 'gifts', 'bookline', 'bookall', 'repeat', 'clock', 'material',
        'random', 'coords', 'pawnstruct', 'fastrating', 'movelog', 'rumble', 'roundask',
        'automove', 'keysonly', 'hiddenrun', 'matehunt'
    ];

    const BIND_ACTIONS = [
        { id: 'autoJ',          label: 'авто-J',          def: ']',    core: false },
        { id: 'automove',       label: 'авто-ход',        def: 'm',    core: false },
        { id: 'hide',           label: 'скрыть всё',      def: '[',    core: true },
        { id: 'pawn',           label: 'радар пешек',     def: 'p',    core: false },
        { id: 'combo',          label: 'комбо',           def: 'c',    core: false },
        { id: 'threat',         label: 'угрозы',          def: 't',    core: false },
        { id: 'hang',           label: 'висящие',         def: 'h',    core: false },
        { id: 'reply',          label: 'ответ',           def: 'r',    core: false },
        { id: 'gifts',          label: 'подарки',         def: 'g',    core: false },
        { id: 'only',           label: 'единственный',    def: 'y',    core: false },
        { id: 'color',          label: 'смена цвета',     def: 'f2',   core: true },
        { id: 'flip',           label: 'переворот',       def: 'f3',   core: true },
        { id: 'menu',           label: 'меню',            def: 'o',    core: true },
        { id: 'best',           label: 'J — лучший ход',  def: 'j',    core: true },
        { id: 'three',          label: 'K — 3 хода',      def: 'k',    core: true },
        { id: 'forecast',       label: 'F1 — прогноз',    def: 'f1',   core: true },
        { id: 'reset',          label: 'L — сброс',       def: 'l',    core: false },
        { id: 'forecastPause',  label: 'пауза прогноза',  def: 'space', core: true },
        { id: 'forecastBack',   label: 'назад прогноза',  def: 'q',    core: true },
        { id: 'forecastNext',   label: 'вперёд прогноза', def: 'e',    core: true },
        { id: 'forecastStop',   label: 'стоп прогноза',   def: 'escape', core: true }
    ];

    function defaultBinds() {
        const o = {};
        BIND_ACTIONS.forEach(a => { o[a.id] = a.def; });
        return o;
    }
    function loadJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const v = JSON.parse(raw);
            return v && typeof v === 'object' ? v : fallback;
        } catch (e) { return fallback; }
    }
    let userGamePresets = loadJson(PRESET_GAME_KEY, []);
    let userMenuPresets = loadJson(PRESET_MENU_KEY, []);
    let gameOverrides = loadJson(PRESET_GAME_OVERRIDE_KEY, {});
    let menuOverrides = loadJson(PRESET_MENU_OVERRIDE_KEY, {});
    let activeBinds = Object.assign(defaultBinds(), loadJson(PRESET_BINDS_KEY, {}));
    let activeGamePresetId = localStorage.getItem('chess_assist_active_game_preset') || '';
    let activeMenuPresetId = localStorage.getItem('chess_assist_active_menu_preset') || '';
    let currentKeyTokens = null;
    let presetUiUntil = 0;
    function markPresetUi() { presetUiUntil = Date.now() + 900; }
    function inPresetUi(t) {
        const sels = ['#ca-game-presets', '#ca-menu-presets', '#ca-game-preset-add',
            '#ca-menu-preset-add', '#ca-presets-json', '#ca-preset-toggle-menu',
            '#ca-preset-hide-all', '#ca-preset-auto-j', '#ca-preset-auto-move'];
        return sels.some(s => { const el = menuPanel.querySelector(s); return !!el && el.contains(t); });
    }

    const UI_CUSTOM_KEY = 'chess_assist_ui_custom_v1';
    const DEFAULT_UI = {
        accent: '#00ff88', accent2: '#00d4ff', danger: '#ff5c5c',
        bg: '#101218', alpha: 0.92, text: '#e2e8f0', muted: '#94a3b8',
        border: 'rgba(255,255,255,0.12)', radius: 12, blur: 12,
        font: 1, glow: true, compact: false, motion: true, stealth: false
    };
    let uiCustom = Object.assign({}, DEFAULT_UI, loadJson(UI_CUSTOM_KEY, {}));

    function hexToRgb(hex) {
        const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
        if (!m) return [0, 255, 136];
        return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
    }
    function rgbaOf(hex, a) {
        const r = hexToRgb(hex);
        return `rgba(${r[0]},${r[1]},${r[2]},${a})`;
    }

    function keyTokens(e) {
        const s = new Set();
        if (e.key) s.add(String(e.key).toLowerCase());
        if (e.code) {
            s.add(String(e.code).toLowerCase());
            const m = /^key([a-z])$/i.exec(e.code);
            if (m) s.add(m[1].toLowerCase());
        }
        if (e.key === ' ') s.add('space');
        if (e.code === 'Space') s.add('space');
        if (e.code === 'BracketLeft') s.add('[');
        if (e.code === 'BracketRight') s.add(']');
        return s;
    }
    function canonBind(v) {
        if (!v) return '';
        let s = String(v).trim().toLowerCase();
        if (s === ' ') s = 'space';
        if (s === '[' || s === 'bracketleft') return '[';
        if (s === ']' || s === 'bracketright') return ']';
        let m = /^key([a-z])$/.exec(s); if (m) return m[1];
        m = /^digit([0-9])$/.exec(s); if (m) return m[1];
        return s;
    }
    function canonBinds(v) {
        if (!v) return [];
        return String(v).split(/[\s,]+/).map(canonBind).filter(Boolean);
    }
    function bound(action) {
        if (!currentKeyTokens) return false;
        return canonBinds(activeBinds[action]).some(b => currentKeyTokens.has(b));
    }
    function realTarget(e) {
        return (e.composedPath && e.composedPath()[0]) || e.target;
    }
    function isTypingTarget(t) {
        return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || !!t.isContentEditable);
    }
    function savePresets() {
        try {
            localStorage.setItem(PRESET_GAME_KEY, JSON.stringify(userGamePresets));
            localStorage.setItem(PRESET_MENU_KEY, JSON.stringify(userMenuPresets));
            localStorage.setItem(PRESET_GAME_OVERRIDE_KEY, JSON.stringify(gameOverrides));
            localStorage.setItem(PRESET_MENU_OVERRIDE_KEY, JSON.stringify(menuOverrides));
            localStorage.setItem(PRESET_BINDS_KEY, JSON.stringify(activeBinds));
        } catch (e) {}
    }

    const OPENING_META = {
        london:   { name: 'Лондонская система',     color: 'w', cat: 'positional' },
        caro:     { name: 'Защита Каро-Канн',       color: 'b', cat: 'classic' },
        alien:    { name: 'Гамбит Пришельцев',      color: 'w', cat: 'aggressive' },
        evans:    { name: 'Гамбит Эванса',          color: 'w', cat: 'aggressive' },
        danish:   { name: 'Датский гамбит',         color: 'w', cat: 'aggressive' },
        scholar:  { name: 'Учебный мат (детский)',  color: 'w', cat: 'mate' },
        legal:    { name: 'Ловушка Легаля',         color: 'w', cat: 'trap' },
        englund:  { name: 'Гамбит Энглунда',        color: 'b', cat: 'trap' },
        stafford: { name: 'Гамбит Стаффорда',       color: 'b', cat: 'trap' },
        budapest: { name: 'Будапештский гамбит',    color: 'b', cat: 'aggressive' },
        cooltrap: { name: 'Гамбит крутой очень ой ловушка шах мат и тд', color: 'w', cat: 'mate' },
        // белые
        kings:    { name: 'Королевский гамбит',       color: 'w', cat: 'aggressive' },
        hamppe:   { name: 'Гамбиты Гампе и Стейница', color: 'w', cat: 'aggressive' },
        scotchg:  { name: 'Шотландский гамбит',       color: 'w', cat: 'aggressive' },
        bdg:      { name: 'Гамбит Блэкмара — Димера', color: 'w', cat: 'aggressive' },
        staunton: { name: 'Гамбит Стаунтона',         color: 'w', cat: 'aggressive' },
        krejcik:  { name: 'Гамбит Крейчика',          color: 'w', cat: 'aggressive' },
        fried:    { name: 'Атака «Жареная печень»',   color: 'w', cat: 'aggressive' },
        russian:  { name: 'Русская партия — ловушка', color: 'w', cat: 'trap' },
        greco:    { name: 'Ловушка Греко',            color: 'w', cat: 'trap' },
        qg:       { name: 'Ферзевый гамбит',          color: 'w', cat: 'classic' },
        // чёрные
        sicilian: { name: 'Сицилианская защита',       color: 'b', cat: 'classic' },
        french:   { name: 'Французская защита',        color: 'b', cat: 'classic' },
        pirc:     { name: 'Защита Пирца-Уфимцева',     color: 'b', cat: 'classic' },
        scandi:   { name: 'Скандинавская защита',      color: 'b', cat: 'classic' },
        alekhine: { name: 'Защита Алехина',            color: 'b', cat: 'aggressive' },
        owen:     { name: 'Защита Оуэна',              color: 'b', cat: 'classic' },
        nimzoe4:  { name: 'Защита Нимцовича (1...Nc6)', color: 'b', cat: 'classic' },
        nimzo:    { name: 'Защита Нимцовича',          color: 'b', cat: 'classic' },
        qid:      { name: 'Новоиндийская защита',      color: 'b', cat: 'positional' },
        kid:      { name: 'Староиндийская защита',     color: 'b', cat: 'aggressive' },
        gruenfeld:{ name: 'Защита Грюнфельда',         color: 'b', cat: 'positional' },
        benoni:   { name: 'Защита Бенони',             color: 'b', cat: 'aggressive' },
        slav:     { name: 'Славянская защита',         color: 'b', cat: 'positional' },
        dutch:    { name: 'Голландская защита',        color: 'b', cat: 'aggressive' },
        chigorin: { name: 'Защита Чигорина',           color: 'b', cat: 'classic' },
        tarrasch: { name: 'Защита Тарраша',            color: 'b', cat: 'classic' },
        volga:    { name: 'Волжский гамбит',           color: 'b', cat: 'aggressive' },
        albin:    { name: 'Контргамбит Альбина',       color: 'b', cat: 'trap' },
        from:     { name: 'Гамбит Фрома',              color: 'b', cat: 'trap' },
        blackburne:{ name: 'Гамбит Блэкберна — Шиллинга', color: 'b', cat: 'trap' },
        scotchtrap:{ name: 'Шотландская ловушка',      color: 'b', cat: 'trap' },
        foolsmate:{ name: 'Дурацкий мат',              color: 'b', cat: 'mate' },
        elephant: { name: 'Слоновья ловушка',          color: 'b', cat: 'trap' },
        noah:     { name: 'Ловушка «Ноев ковчег»',     color: 'b', cat: 'trap' },
        frenchtrap:{ name: 'Французская ловушка — мат Nc3#', color: 'w', cat: 'trap' },
        hippo:    { name: 'Гиппопотам (Hippo)',        color: 'b', cat: 'positional' },
        // вторая порция: редкие гамбиты и экзотика
        halloween:  { name: 'Гамбит Хэллоуина',          color: 'w', cat: 'aggressive' },
        morra:      { name: 'Гамбит Смита — Морра',      color: 'w', cat: 'aggressive' },
        cochrane:   { name: 'Гамбит Кохрена',            color: 'w', cat: 'aggressive' },
        retig:      { name: 'Гамбит Рети',               color: 'w', cat: 'positional' },
        belgrade:   { name: 'Белградский гамбит',        color: 'w', cat: 'aggressive' },
        wing:       { name: 'Гамбит «Птичья клетка»',    color: 'w', cat: 'aggressive' },
        nightingale:{ name: 'Гамбит Найтингейла',        color: 'w', cat: 'aggressive' },
        veresov:    { name: 'Атака Вересова',            color: 'w', cat: 'aggressive' },
        stgeorge:   { name: 'Защита Святого Георгия',    color: 'b', cat: 'classic' },
        cozio:      { name: 'Защита Коцио',              color: 'b', cat: 'classic' },
        halosar:    { name: 'Ловушка Галосара',          color: 'w', cat: 'trap' },
        fajarowicz: { name: 'Ловушка Фахаровича',        color: 'b', cat: 'trap' },
        siberian:   { name: 'Сибирская ловушка',         color: 'b', cat: 'trap' },
        fishingpole:{ name: 'Ловушка «Рыболовная удочка»', color: 'b', cat: 'trap' },
        italianmate:{ name: 'Итальянская ловушка — мат Qg5#', color: 'w', cat: 'mate' },
        berlin:   { name: 'Берлинская защита (испанская)', color: 'b', cat: 'classic' },
        // третья порция: классика
        ruy:      { name: 'Испанская партия (Руй Лопес)', color: 'w', cat: 'classic' },
        ruyex:    { name: 'Испанская — разменный вариант', color: 'w', cat: 'classic' },
        italian:  { name: 'Итальянская партия',           color: 'w', cat: 'classic' },
        scotchg2: { name: 'Шотландская партия',           color: 'w', cat: 'classic' },
        vienna:   { name: 'Венская партия',               color: 'w', cat: 'aggressive' },
        kia:      { name: 'Атака королевского индийца',   color: 'w', cat: 'positional' },
        catalan:  { name: 'Каталонское начало',           color: 'w', cat: 'positional' },
        petrov:   { name: 'Русская партия (Петров)',      color: 'b', cat: 'classic' },
        philidor: { name: 'Защита Филидора',              color: 'b', cat: 'classic' },
        modern:   { name: 'Современная защита',           color: 'b', cat: 'aggressive' },
        semislav: { name: 'Полуславянская защита',        color: 'b', cat: 'classic' },
        // четвёртая порция: системы за белых, индийские защиты, ловушки
        colle:     { name: 'Система Колле',               color: 'w', cat: 'positional' },
        trompowsky:{ name: 'Атака Тромповского',          color: 'w', cat: 'aggressive' },
        english:   { name: 'Английское начало',           color: 'w', cat: 'positional' },
        bogo:      { name: 'Бого-индийская защита',       color: 'b', cat: 'classic' },
        retitrap:  { name: 'Ловушка Рети — мат Nd6#',     color: 'w', cat: 'mate' },
        // пятая порция: редкие гамбиты и экзотика
        pyr:       { name: 'Гамбит «Пиреней» (индийская)', color: 'b', cat: 'aggressive' },
        morris:    { name: 'Контргамбит Морриса (против Лондона)', color: 'b', cat: 'aggressive' },
        ware:      { name: 'Защита Уэра (1...a5)',        color: 'b', cat: 'classic' },
        goldsmith: { name: 'Защита Голдсмита (1...g5)',   color: 'b', cat: 'aggressive' },
        barnes:    { name: 'Защита Барнса (1...f6)',      color: 'b', cat: 'classic' },
        mortimer:  { name: 'Ловушка Мортимера — мат Nd5#', color: 'w', cat: 'mate' },
        // шестая порция: надёжные и нишевые дебюты
        ponziani:  { name: 'Понциани — ловушки',          color: 'w', cat: 'trap' },
        marshall:  { name: 'Атака Маршалла (за чёрных)',  color: 'b', cat: 'aggressive' },
        rousseau:  { name: 'Гамбит Руссо (против итальянской)', color: 'b', cat: 'aggressive' },
        kamsky:    { name: 'Славянская — вариант Камского', color: 'b', cat: 'classic' },
        italianng4:{ name: 'Итальянская — мат Ng4# (19 ходов)', color: 'w', cat: 'mate' },
        // седьмая порция: редкие гамбиты Бёрда/слона/Алехина и экзотика
        tracy:     { name: 'Гамбит Джона Трейси',         color: 'w', cat: 'aggressive' },
        buntin:    { name: 'Гамбит Бунтина',              color: 'w', cat: 'aggressive' },
        osullivan: { name: 'Гамбит О’Салливана',          color: 'b', cat: 'aggressive' },
        hobbs:     { name: 'Гамбит Хоббса',               color: 'b', cat: 'aggressive' },
        sturm:     { name: 'Гамбит Штюрма',               color: 'w', cat: 'positional' },
        wagner:    { name: 'Гамбит Вагнера — Цвитерша (швейцарский)', color: 'w', cat: 'aggressive' },
        prokofiev: { name: 'Гамбит Прокофьева',           color: 'w', cat: 'aggressive' },
        grecog:    { name: 'Гамбит Греко (дебют слона)',  color: 'w', cat: 'aggressive' },
        urusov:    { name: 'Гамбит Урусова',              color: 'w', cat: 'aggressive' },
        anderssen: { name: 'Гамбит Андерсена',            color: 'b', cat: 'aggressive' },
        bogodutch: { name: 'Бого-голландская защита',     color: 'b', cat: 'positional' },
        ragozin:   { name: 'Защита Рагозина',             color: 'b', cat: 'classic' },
        carotrap:  { name: 'Каро-Канн — ловушка с Nf3',   color: 'w', cat: 'trap' },
        // восьмая порция
        sokolsky:  { name: 'Дебют Сокольского (1.b4, «Орангутанг»)', color: 'w', cat: 'positional' },
        schara:    { name: 'Гамбит Шара — Хеннига (Тарраш)', color: 'b', cat: 'aggressive' },
        romanishin:{ name: 'Понциани — вариант Романишина (3...Be7)', color: 'b', cat: 'classic' },
        // девятая порция
        dragon:    { name: 'Сицилианская — дракон', color: 'b', cat: 'aggressive' },
        najdorf:   { name: 'Сицилианская — Найдорф', color: 'b', cat: 'aggressive' },
        engrev:    { name: 'Гамбит Энглунда отклонён — обратный французский (1.d4 e5 2.e3)', color: 'w', cat: 'positional' },
        // десятая порция
        qga:       { name: 'Ферзевый гамбит принят (QGA)', color: 'w', cat: 'classic' },
        wayward:   { name: 'Атака Уэйуорд (1.e4 e5 2.Qh5)', color: 'w', cat: 'trap' },
        scotch:    { name: 'Шотландская партия', color: 'w', cat: 'classic' },
        // одиннадцатая порция
        torre:     { name: 'Атака Торре', color: 'w', cat: 'positional' },
        bird:      { name: 'Дебют Бёрда (1.f4)', color: 'w', cat: 'positional' },
        larsen:    { name: 'Атака Ларсена (1.b3)', color: 'w', cat: 'aggressive' },
        bishops:   { name: 'Дебют слона (2.Bc4)', color: 'w', cat: 'classic' },
        fourk:     { name: 'Дебют четырёх коней', color: 'w', cat: 'classic' },
        alapin:    { name: 'Сицилианская — вариант Алапина (2.c3)', color: 'w', cat: 'classic' },
        benko:     { name: 'Гамбит Бенко', color: 'b', cat: 'aggressive' },
        twok:      { name: 'Защита двух коней', color: 'b', cat: 'aggressive' },
        // двенадцатая порция: гамбиты, контргамбиты, защиты
        bishg:      { name: 'Слоновий гамбит (Королевский)', color: 'w', cat: 'aggressive' },
        muzio:      { name: 'Гамбит Музио', color: 'w', cat: 'aggressive' },
        goring:     { name: 'Гамбит Гёринга', color: 'w', cat: 'aggressive' },
        sicwing:    { name: 'Сицилианский крылатый гамбит', color: 'w', cat: 'aggressive' },
        jerome:     { name: 'Гамбит Джерома', color: 'w', cat: 'trap' },
        nakhmanson: { name: 'Гамбит Накимсона', color: 'w', cat: 'aggressive' },
        rossolimo:  { name: 'Сицилианская — Россолимо', color: 'w', cat: 'classic' },
        vienng:     { name: 'Венский гамбит', color: 'w', cat: 'aggressive' },
        latvian:    { name: 'Латышский гамбит', color: 'b', cat: 'aggressive' },
        elephantg:  { name: 'Слоновий гамбит (чёрные)', color: 'b', cat: 'aggressive' },
        falkbeer:   { name: 'Контргамбит Фалькбеера', color: 'b', cat: 'aggressive' },
        traxler:    { name: 'Контратака Тракслера', color: 'b', cat: 'trap' },
        blumenfeld: { name: 'Гамбит Блюменфельда', color: 'b', cat: 'aggressive' },
        portuguese: { name: 'Португальский гамбит', color: 'b', cat: 'aggressive' },
        // тринадцатая порция: важные системы и вариации
        reti:       { name: 'Дебют Рети (1.Nf3)', color: 'w', cat: 'positional' },
        grob:       { name: 'Атака Гроба (1.g4)', color: 'w', cat: 'aggressive' },
        closedsic:  { name: 'Закрытая сицилианская', color: 'w', cat: 'positional' },
        sveshnikov: { name: 'Сицилианская — Свешников', color: 'b', cat: 'aggressive' },
        grandprix:  { name: 'Атака Гран-при', color: 'w', cat: 'aggressive' },
        winawer:    { name: 'Французская — Винавер', color: 'b', cat: 'aggressive' },
        panov:      { name: 'Каро-Канн — атака Панова', color: 'w', cat: 'aggressive' },
        kfian:      { name: 'Королевское фианкетто', color: 'w', cat: 'positional' },
        austrian:   { name: 'Пирц — австрийская атака', color: 'w', cat: 'aggressive' },
        // четырнадцатая порция: важные системы и вариации
        kan:          { name: 'Сицилианская — Кан', color: 'b', cat: 'positional' },
        taimanov:     { name: 'Сицилианская — Тайманов', color: 'b', cat: 'positional' },
        accel:        { name: 'Сицилианская — ускоренный дракон', color: 'b', cat: 'aggressive' },
        rauzer:       { name: 'Сицилианская — Ройцен', color: 'w', cat: 'aggressive' },
        frenchadv:    { name: 'Французская — атака Адванс', color: 'w', cat: 'aggressive' },
        caroex:       { name: 'Каро-Канн — разменный вариант', color: 'w', cat: 'positional' },
        samisch:      { name: 'Староиндийская — Земиш', color: 'w', cat: 'aggressive' },
        rubinstein:   { name: 'Новоиндийская — Рубинштейн', color: 'b', cat: 'positional' },
        englishsym:   { name: 'Английский старт — симметричный', color: 'w', cat: 'positional' },
        pterod:       { name: 'Современная — птеродактиль', color: 'b', cat: 'aggressive' },
        alekfour:     { name: 'Алехин — четыре пешки', color: 'w', cat: 'aggressive' },
        scandiice:    { name: 'Скандинавская — исландская', color: 'b', cat: 'positional' },
        stonewall:    { name: 'Голландская — каменная стена', color: 'b', cat: 'aggressive' },
        czechbenoni:  { name: 'Чешский Бенони', color: 'b', cat: 'positional' },
        centergame:   { name: 'Центральный гамбит', color: 'w', cat: 'classic' },
        // пятнадцатая порция
        hungarian:      { name: 'Венгерская защита', color: 'b', cat: 'classic' },
        steinitz:       { name: 'Испанская — защита Штейница', color: 'b', cat: 'positional' },
        ruyexchange:    { name: 'Испанская — размен', color: 'w', cat: 'positional' },
        breyer:         { name: 'Испанская — защита Брейера', color: 'b', cat: 'positional' },
        lowenthal:      { name: 'Сицилианская — Лёвенталь', color: 'b', cat: 'aggressive' },
        frenchexchange: { name: 'Французская — размен', color: 'w', cat: 'positional' },
        frenchtarrasch: { name: 'Французская — Тарраш', color: 'w', cat: 'positional' },
        frenchmac:      { name: 'Французская — МакКэтчон', color: 'b', cat: 'aggressive' },
        caroclassic:    { name: 'Каро-Канн — классика', color: 'b', cat: 'classic' },
        pircclassic:    { name: 'Пирц — классическая система', color: 'w', cat: 'positional' },
        modernclassic:  { name: 'Современная — классика', color: 'b', cat: 'aggressive' },
        kidclassic:     { name: 'Староиндийская — классика', color: 'w', cat: 'classic' },
        grunfeldclassic:{ name: 'Грюнфельд — классика', color: 'b', cat: 'classic' },
        dutchclassic:   { name: 'Голландская — классика', color: 'b', cat: 'classic' },
        englishrev:     { name: 'Английский старт — реверс сицилианской', color: 'w', cat: 'classic' },
        catalanopen:    { name: 'Каталон — открытый', color: 'w', cat: 'positional' },
        jobava:         { name: 'Лондон — система Джобава', color: 'w', cat: 'aggressive' },
        moscow:         { name: 'Сицилианская — московский вариант', color: 'w', cat: 'positional' },
        qgdexchange:    { name: 'Ферзевый гамбит — размен', color: 'w', cat: 'positional' },
        allgaier:      { name: 'Гамбит Альгайера', color: 'w', cat: 'aggressive' },
        engdef:        { name: 'Английская защита (1.d4 e6 2.c4 b6)', color: 'b', cat: 'positional' },
        damiano:       { name: 'Защита Дамиано — ловушка', color: 'w', cat: 'trap' }
    };

    const CAT_NAMES = { all: 'Все', aggressive: 'Агрессивный', trap: 'Ловушка', mate: 'Мат', classic: 'Классика', positional: 'Позиция' };

    if (openingChoice !== 'auto' && openingChoice !== 'none' && !OPENING_META[openingChoice]) openingChoice = 'none';

    const OPENING_LINES = {
        // ── ЛОНДОНСКАЯ СИСТЕМА (белые): сетка вариантов ──
        london: [
            // классика против ...Nf6/e6
            ['d4','d5','Bf4','Nf6','e3','e6','Bd3','Bd6','Nf3','O-O','O-O','Nbd7','Nbd2','c5','c3','b6','Qe2','Bb7','Rfe1','Rc8'],
            ['d4','d5','Bf4','Nf6','e3','e6','Bd3','c5','Nf3','Nc6','c3','Bd6','Nbd2','O-O','O-O','b6','Qe2','Bb7','Rfe1','Ne4'],
            ['d4','d5','Bf4','Nf6','e3','e6','Nf3','Bd6','Bd3','O-O','Nbd2','Nbd7','O-O','c5','c3','b6','Qe2','Bb7','Rfe1','Rc8'],
            // раннее ...c5
            ['d4','d5','Bf4','c5','e3','Nc6','c3','Nf6','Nf3','Bg4','Bd3','e6','Nbd2','Bd6','O-O','O-O','h3','Bxf3','Qxf3','Qb6'],
            ['d4','d5','Bf4','c5','e3','Nc6','c3','e6','Nf3','Nf6','Nbd2','Bd6','Bd3','O-O','O-O','b6','Qe2','Bb7','Rfe1','Rc8'],
            // зеркальный слон ...Bf5
            ['d4','d5','Bf4','Bf5','Nf3','e6','e3','Nf6','Bd3','Bxd3','cxd3','Bd6','Nbd2','O-O','O-O','Nbd7','Qe2','c5','dxc5','Bxc5','Rab1','Qc7'],
            ['d4','d5','Bf4','Bf5','e3','Nf6','Nf3','e6','Bd3','Bxd3','cxd3','c5','Nbd2','Nc6','dxc5','Qb6','b3','Bd6'],
            // против KID-расстановки (Nf6 g6)
            ['d4','Nf6','Bf4','g6','Nc3','d5','e3','Bg7','Nf3','O-O','Bd3','Nbd7','O-O','c5','Qe2','b6','dxc5','Nxc5','Rfd1','Bb7'],
            ['d4','Nf6','Bf4','g6','Nc3','Bg7','e3','O-O','Nf3','d6','Bd3','Nbd7','O-O','e5','dxe5','dxe5','Bg5','h6','Bxf6','Nxf6','Nd5','Re8'],
            ['d4','Nf6','Bf4','g6','e3','Bg7','Nf3','O-O','Bd3','d6','O-O','Nbd7','Nbd2','e5','c3','c6','Qe2','b6','Rfe1','Bb7','Rac1','Qc7'],
            // против ...e6 (французская связка)
            ['d4','Nf6','Bf4','e6','e3','b6','Nf3','Bb7','Bd3','Bd6','Nbd2','O-O','O-O','c5','c3','Nc6','Qe2','Qc7','Rfe1','Rac8'],
            ['d4','Nf6','Bf4','e6','e3','d5','Nf3','Bd6','Bd3','O-O','Nbd2','Nbd7','c3','c5','O-O','b6','Qe2','Bb7','Rfe1','Rc8','Rac1','Re8'],
            // против ...c5 (бенони-стиль)
            ['d4','Nf6','Bf4','c5','e3','Nc6','Nf3','e6','Bd3','d5','O-O','Bd6','c3','O-O','Nbd2','b6','Qe2','Bb7','Rfe1','Rc8'],
            ['d4','Nf6','Bf4','c5','e3','g6','Nf3','Bg7','Bd3','O-O','O-O','Nc6','Nbd2','d6','c3','e5','dxe5','Nxe5','Nxe5','dxe5']
        ],
        // ── ЗАЩИТА КАРО-КАНН (чёрные): главные варианты ──
        caro: [
            // классика: 3.Nc3 dxe4 4.Nxe4 Bf5
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Bf5','Ng3','Bg6','h4','h6','Nf3','Nd7','h5','Bh7','Bd3','Bxd3','Qxd3','e6','O-O','Ngf6','Re1','Bd6','c4','c5'],
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Bf5','Ng3','Bg6','Bd3','Bxd3','Qxd3','e6','Nf3','Nf6','O-O','Bd6','Re1','O-O','c4','c5','dxc5','Bxc5'],
            // улучшенный вариант (advance): 3.e5 Bf5
            ['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','c5','c3','Nc6','O-O','cxd4','cxd4','Nge7','Nbd2','Qb6','Nb3'],
            ['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','Nd7','O-O','c5','c3','Ngf6','Nbd2','Qb6','Nb3'],
            ['e4','c6','d4','d5','e5','Bf5','Nf3','e6','Be2','Ne7','O-O','c5','c3','Nbc6','Nbd2','Qb6'],
            // размен: 3.exd5
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nc6','Nc3','Nf6','Nf3','Bg4','Qb3','Na5','Qa4+','Bd7'],
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nf6','Nc3','e6','Nf3','Be7','cxd5','Nxd5','Bd3','Nxc3','bxc3','O-O','O-O','Nc6','Bb2','Bf6','c4','Qc7','Qe2','Rd8'],
            ['e4','c6','d4','d5','exd5','cxd5','Bd3','Nc6','c3','Nf6','Bf4','Bg4','Qb3','Na5','Qa4+','Bd7','Qc2','b5','Nf3','e6','Nbd2','Bd6'],
            // 3.Nf3 Bg4
            ['e4','c6','d4','d5','Nf3','Bg4','c4','Nf6','cxd5','Nxd5','Bd3','e6','Qb3','Bxf3','gxf3','Nb6'],
            // фантазийный вариант: 3.f3
            ['e4','c6','d4','d5','f3','e5','dxe5','d4','Ne2','Nf6','Ng3','Bd6','Bd3','O-O','O-O'],
            // запасные против 2.Nf3
            ['e4','c6','Nf3','d5','exd5','cxd5','d4','Nc6','c4','Nf6','Nc3','e6','cxd5','Nxd5','Bd3','Bb4','O-O','O-O','a3','Bxc3','bxc3','Nxc3','Bb2','Re8','Re1','Ne7'],
            ['e4','c6','Nf3','d5','exd5','cxd5','d4','Nc6','c4','Nf6','Nc3','e6','cxd5','Nxd5','Bd3','Be7','O-O','O-O','Re1','b6','Qe2','Bb7']
        ],
        // ── ГАМБИТ ПРИШЕЛЬЦЕВ (белые): e4 c5 Nf3 d6 d4 cxd4 c4 ──
        alien: [
            // главная: 4...Nf6 5.Nc3 и 6.c5! dxc5 7.e5
            ['e4','c5','Nf3','d6','d4','cxd4','c4','Nf6','Nc3','Nc6','c5','dxc5','e5','Nd5','Qxd4'],
            ['e4','c5','Nf3','d6','d4','cxd4','c4','Nf6','Nc3','g6','c5','dxc5','e5','Ng4','Qxd4'],
            // 4...Nc6 5.c5! dxc5 6.e5
            ['e4','c5','Nf3','d6','d4','cxd4','c4','Nc6','c5','dxc5','e5','e6','Nc3','Be7'],
            // 4...e5?! 5.Nxe5!
            ['e4','c5','Nf3','d6','d4','cxd4','c4','e5','Nxe5','dxe5'],
            // 3...Nf6 без взятия на d4: 4.dxc5 dxc5
            ['e4','c5','Nf3','d6','d4','Nf6','dxc5','dxc5','Nc3','e5','Nxe5','Nc6','Bb5']
        ],
        // ── ГАМБИТ ЭВАНСА (белые, агрессивный) ──
        evans: [
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','b4','Bxb4','c3','Ba5','d4','exd4','O-O','d3','Qb3','Qf6','e5','Qg6','Nbd2','Nge7','Ba3'],
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','b4','Bxb4','c3','Bc5','d4','exd4','cxd4','Bb6','d5','Ne5','Qe2'],
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','b4','Bxb4','c3','Be7','d4','Na5','Bd3','exd4','cxd4','d5']
        ],
        // ── ДАТСКИЙ ГАМБИТ (белые, агрессивный) ──
        danish: [
            ['e4','e5','d4','exd4','c3','dxc3','Bc4','cxb2','Bxb2','d5','Bxd5','Nf6','Bxf7+','Kxf7','Qxd8','Bb4+','Qd2','Bxd2+','Nxd2','Re8'],
            ['e4','e5','d4','exd4','c3','dxc3','Bc4','cxb2','Bxb2','d6','Qb3','Qe7','Nc3'],
            ['e4','e5','d4','exd4','c3','d3','Bxd3','d6','Nf3','Nf6','Qb3','Qe7']
        ],
        // ── УЧЕБНЫЙ МАТ (белые, мат) ──
        scholar: [
            ['e4','e5','Bc4','Nc6','Qh5','Nf6','Qxf7#'],
            ['e4','e5','Bc4','Bc5','Qh5','Nf6','Qxf7#'],
            ['e4','e5','Bc4','Nf6','Qh5','Nc6','Qxf7#'],
            ['e4','e5','Bc4','d6','Qh5','g6','Qf3','Nf6']
        ],
        // ── ЛОВУШКА ЛЕГАЛЯ (белые, ловушка-мат) ──
        legal: [
            ['e4','e5','Nf3','d6','Bc4','Bg4','Nc3','g6','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#'],
            ['e4','e5','Nf3','d6','Bc4','h6','Nc3','Bg4','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#'],
            ['e4','e5','Nf3','d6','Bc4','Bg4','h3','Bh5','Nc3','Nf6','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#']
        ],
        // ── ГАМБИТ ЭНГЛУНДА (чёрные, ловушка) ──
        englund: [
            ['d4','e5','dxe5','Nc6','Nf3','Qe7','Bf4','Qb4+','Bd2','Qxb2','Bc3','Bb4'],
            ['d4','e5','dxe5','Nc6','Nf3','Qe7','Nc3','Qxe5','e3','Nf6','Be2'],
            ['d4','e5','dxe5','Nc6','Nf3','Qe7','e4','Qxe5','Be2','Nf6']
        ],
        // ── ГАМБИТ СТАФФОРДА (чёрные, ловушка) ──
        stafford: [
            ['e4','e5','Nf3','Nf6','Nxe5','Nc6','Nxc6','dxc6','d3','Bc5','Be2','h5','O-O','h4'],
            ['e4','e5','Nf3','Nf6','Nxe5','Nc6','Nxc6','dxc6','Bc4','Bc5','d3','h5'],
            ['e4','e5','Nf3','Nf6','Nxe5','Nc6','Nc3','Nxe5','d4','Bb4']
        ],
        // ── БУДАПЕШТСКИЙ ГАМБИТ (чёрные, агрессивный) ──
        budapest: [
            ['d4','Nf6','c4','e5','dxe5','Ng4','Bf4','Nc6','Nf3','Bb4+','Nbd2','Qe7','e3','Ngxe5','Be2','d6'],
            ['d4','Nf6','c4','e5','dxe5','Ng4','Nf3','Nc6','Bf4','Bb4+','Nbd2','Qe7'],
            ['d4','Nf6','c4','e5','dxe5','Ng4','e4','Nxe5','Nc3','Bb4']
        ],
        // ── «ГАМБИТ КРУТОЙ ОЧЕНЬ ОЙ ЛОВУШКА ШАХ МАТ И ТД» (белые, мат в 4) ──
        // 1.d4 f5 2.Bh6! gxh6 3.e4! fxe4 4.Qh5# — f7 пустая (пешка ушла на f5),
        // e7/d7 заняты своими пешками, блокировать f7 нечем
        cooltrap: [
            ['d4','f5','Bh6','gxh6','e4','fxe4','Qh5#'],
            // чёрные не берут слона — просто забираем g7 и пешку
            ['d4','f5','Bh6','Nf6','Bxg7','Rg8','Bxf8','Rxf8','e4','e6','Nf3'],
            ['d4','f5','Bh6','d5','Bxg7','Kf7','Bxh8','Nc6','e4','fxe4','Nf3'],
            // взяли, но не тем пешком — забираем f5 и давим
            ['d4','f5','Bh6','gxh6','e4','e6','exf5','exf5','Qh5+','Ke7']
        ],
        // ── БЕЛЫЕ: полный набор из списка ──
        kings: [
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ne5','Nf6','d4','d6','Nd3','Nxe4'],
            ['e4','e5','f4','exf4','Nf3','d5','exd5','Nf6','Bc4','Nxd5','O-O','Be7','d4','O-O'],
            ['e4','e5','f4','exf4','Bc4','Qh4+','Kf1','d6','Nf3','Qh5','d4','g5']
        ],
        hamppe: [
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','h4','g4','Ng5','h6','Nxf7','Kxf7','d4','d5','Bxf4'],
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','Bc4','g4','O-O','gxf3','Qxf3','Qf6','d4'],
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','d4','g4','Ne5','Nxe5','dxe5'],
            ['e4','e5','Nc3','Nc6','f4','exf4','d4','Qh4+','Ke2','b6','Nf3','Bb7']
        ],
        scotchg: [
            ['e4','e5','Nf3','Nc6','d4','exd4','Bc4','Nf6','e5','d5','Bb5','Ne4','Nxd4','Bd7','Bxc6','bxc6','O-O'],
            ['e4','e5','Nf3','Nc6','d4','exd4','Bc4','Bc5','c3','Nf6','cxd4','Bb4+','Nc3','Nxe4','O-O']
        ],
        bdg: [
            ['d4','d5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','e6','Bd3','Be7','O-O','O-O','Qe2'],
            ['d4','d5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','g6','Bc4','Bg7','O-O','O-O','Qe2']
        ],
        staunton: [
            ['d4','f5','e4','fxe4','Nc3','Nf6','Bg5','e6','f3','exf3','Nxf3','Be7','Bd3','O-O'],
            ['d4','f5','e4','fxe4','Nc3','Nf6','Bg5','c6','f3','exf3','Nxf3','d5','Bd3']
        ],
        krejcik: [
            ['d4','f5','g4','fxg4','h3','g3','Nf3','gxf2+','Kxf2','d5','e4'],
            ['d4','f5','g4','fxg4','h3','Nf6','hxg4','Nxg4','e4','d6','Be2']
        ],
        fried: [
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','d5','exd5','Nxd5','Nxf7','Kxf7','Qf3+','Ke6','Nc3','Nce7','d4','c6']
        ],
        russian: [
            ['e4','e5','Nf3','Nf6','Nxe5','Nxe4','Qe2','Qe7','Qxe4','d6','d4','Nc6']
        ],
        greco: [
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','c3','Nf6','d4','exd4','cxd4','Bb4+','Nc3','Nxe4','O-O','Bxc3','d5','Bf6','Re1']
        ],
        qg: [
            ['d4','d5','c4','e6','Nc3','Nf6','Bg5','Be7','e3','O-O','Nf3','h6','Bh4','b6','cxd5','exd5','Bd3','Bb7'],
            ['d4','d5','c4','dxc4','Nf3','Nf6','e3','e6','Bxc4','c5','O-O','a6','Qe2','b5','dxc5','Bxc5'],
            // ОФГ: 4.Bg5 Be7 5.e3 O-O 6.Nf3 h6 7.Bh4 b6 8.cxd5 Nxd5
            ['d4','d5','c4','e6','Nc3','Nf6','Bg5','Be7','e3','O-O','Nf3','h6','Bh4','b6','cxd5','Nxd5'],
            // ОФГ: 4.Nf3 Be7 5.Bf4 O-O 6.e3 c5 7.dxc5 Bxc5
            ['d4','d5','c4','e6','Nf3','Nf6','Bf4','Be7','e3','O-O','Bd3','c5','dxc5','Bxc5']
        ],
        // ── ЧЁРНЫЕ: защиты и ловушки ──
        sicilian: [
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Be3','e5','Nb3','Be6','f3','Be7'],
            ['e4','c5','Nf3','e6','d4','cxd4','Nxd4','Nc6','Nc3','Qc7','Be2','Nf6','O-O','a6','Be3','Bb4'],
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','g6','c4','Bg7','Be3','Nf6','Nc3','d6','Be2','O-O'],
            // Найдорф: 6.Bg5 e6 7.f4 Be7 8.Qf3 Qc7 9.O-O-O Nbd7
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Bg5','e6','f4','Be7','Qf3','Qc7','O-O-O','Nbd7'],
            // Дракон, югославская атака: 8.Qd2 Nc6 9.Bc4 Bd7 10.O-O-O
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','g6','Be3','Bg7','f3','O-O','Qd2','Nc6','Bc4','Bd7','O-O-O','Rc8'],
            // Свешников: 5.Nc3 e5 6.Ndb5 d6 7.Bg5 a6 8.Na3 b5 9.Bxf6 gxf6 10.Nd5 f5
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','e5','Ndb5','d6','Bg5','a6','Na3','b5','Bxf6','gxf6','Nd5','f5'],
            // опоченский вариант Найдорфа: 6.Be2 e5 7.Nb3 Be7 8.O-O O-O 9.Be3 Be6
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Be2','e5','Nb3','Be7','O-O','O-O','Be3','Be6'],
            // классика Раузера: 6.Bg5 e6 7.Qd2 a6 8.O-O-O Bd7
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','d6','Bg5','e6','Qd2','a6','O-O-O','Bd7']
        ],
        french: [
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','Qc7','Qg3','O-O'],
            ['e4','e6','d4','d5','Nc3','Nf6','e5','Nfd7','f4','c5','Nf3','Nc6','Be3','Qb6','Na4','Qa5+'],
            // разменный вариант: 3.exd5 exd5
            ['e4','e6','d4','d5','exd5','exd5','Nf3','Nf6','Bd3','Bd6','O-O','O-O','Bg5','Bg4'],
            ['e4','e6','d4','d5','exd5','exd5','c4','Nf6','Nc3','Be7','Nf3','O-O','Bd3','dxc4','Bxc4','Nc6'],
            // вариант коня: 2.Nf3 Nf6 3.Nc3
            ['e4','e6','d4','d5','Nf3','Nf6','Nc3','Nc6','e5','Ne4','Bd3','Nxc3','bxc3','Na5'],
            // вариант виноградаря (Winawer) вторая линия
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','O-O','Bd3','Nbc6'],
            // вариант Тарраша
            ['e4','e6','d4','d5','Nd2','c5','exd5','Qxd5','Ngf3','cxd4','Bc4','Qd6','O-O','Nf6'],
            // вариант продвижения (Advance)
            ['e4','e6','d4','d5','e5','c5','c3','Nc6','Nf3','Qb6','Bd3','cxd4','cxd4','Bd7'],
            // вариант Рубинштейна
            ['e4','e6','d4','d5','Nc3','dxe4','Nxe4','Nd7','Nf3','Ngf6','Nxf6+','Nxf6','Bd3','c5'],
            // Тарраш: 3.Nd2 c5 4.exd5 exd5 5.Ngf3 Nc6 6.Bb5 Bd6
            ['e4','e6','d4','d5','Nd2','c5','exd5','exd5','Ngf3','Nc6','Bb5','Bd6','dxc5','Bxc5','O-O','Ne7'],
            // Винавер: 4.e5 c5 5.a3 Bxc3+ 6.bxc3 Ne7 7.Qg4 Qc7 8.Qxg7 Rg8 9.Qxh7 cxd4
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','Qc7','Qxg7','Rg8','Qxh7','cxd4']
        ],
        pirc: [
            ['e4','d6','d4','Nf6','Nc3','g6','Nf3','Bg7','Be2','O-O','O-O','Bg4','Be3','Nc6','Qd2','e5'],
            ['e4','d6','d4','Nf6','Nc3','g6','f4','Bg7','Nf3','O-O','Bd3','Na6','O-O','c5']
        ],
        scandi: [
            ['e4','d5','exd5','Qxd5','Nc3','Qa5','d4','Nf6','Nf3','c6','Bc4','Bf5','Bd2','e6','Qe2','Bb4'],
            ['e4','d5','exd5','Qxd5','Nc3','Qd6','d4','Nf6','Nf3','a6','g3','b5','Bg2','Bb7'],
            // 3...Qa5: классика со слоном на f5
            ['e4','d5','exd5','Qxd5','Nc3','Qa5','d4','Nf6','Nf3','c6','Bc4','Bf5','Bd2','e6','Qe2','Bb4'],
            // современный вариант 2...Nf6 с ...Bg4
            ['e4','d5','exd5','Nf6','d4','Nxd5','Nf3','Bg4','Be2','e6','O-O','Be7','c4','Nb6','Nc3','O-O']
        ],
        alekhine: [
            ['e4','Nf6','e5','Nd5','d4','d6','Nf3','dxe5','Nxe5','c6','Be2','Nd7','O-O','Nxe5','dxe5','Qc7'],
            ['e4','Nf6','e5','Nd5','c4','Nb6','d4','d6','exd6','cxd6','Nc3','g6','Be3','Bg7'],
            // атака четырёх пешек
            ['e4','Nf6','e5','Nd5','d4','d6','c4','Nb6','f4','dxe5','fxe5','Nc6','Be3','Bf5','Nc3','e6'],
            // современная система
            ['e4','Nf6','e5','Nd5','d4','d6','Nf3','g6','Bc4','Nb6','Bb3','Bg7','Qe2','Nc6','O-O','O-O'],
            // разменный вариант
            ['e4','Nf6','e5','Nd5','d4','d6','exd6','cxd6','Nf3','g6','Be2','Bg7','O-O','O-O','Re1','Nc6'],
            // 5.Nxe5 c6 6.Nc3 Nd7 с разменом
            ['e4','Nf6','e5','Nd5','d4','d6','Nf3','dxe5','Nxe5','c6','Nc3','Nd7','Nxd7','Bxd7','Be2','e6'],
            // два пешечных центра: 4.c4 Nb6 5.f4
            ['e4','Nf6','e5','Nd5','c4','Nb6','Nc3','d6','f4','dxe5','fxe5','Nc6','Nf3','e6']
        ],
        owen: [
            ['e4','b6','d4','Bb7','Bd3','e6','Nf3','c5','c3','Nf6','Qe2','Be7','O-O','O-O'],
            ['e4','b6','Nf3','Bb7','Bd3','e6','O-O','d6','c4','Nd7','Nc3','g6']
        ],
        nimzoe4: [
            ['e4','Nc6','d4','d5','Nc3','dxe4','d5','Nb8','f3','exf3','Nxf3','Nf6','Bd3','g6'],
            ['e4','Nc6','d4','e5','dxe5','Nxe5','Nf3','Nxf3+','Qxf3','d6','Be2','Nf6']
        ],
        nimzo: [
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','O-O','Bd3','d5','Nf3','c5','O-O','Nc6'],
            ['d4','Nf6','c4','e6','Nc3','Bb4','Qc2','O-O','a3','Bxc3+','Qxc3','b6','Bg5','Bb7'],
            // Рубинштейн: 4.e3 O-O 5.Bd3 d5 6.Nf3 c5 7.O-O Nc6 8.a3 Bxc3 9.bxc3
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','O-O','Bd3','d5','Nf3','c5','O-O','Nc6','a3','Bxc3','bxc3'],
            // 4.Nf3 b6 5.Bg5 Bb7 6.e3 h6 7.Bh4 g5
            ['d4','Nf6','c4','e6','Nc3','Bb4','Nf3','b6','Bg5','Bb7','e3','h6','Bh4','g5','Bg3','Ne4'],
            // 4.g3 O-O 5.Bg2 d5 6.Nf3 c5
            ['d4','Nf6','c4','e6','Nc3','Bb4','g3','O-O','Bg2','d5','Nf3','c5','O-O','Nc6','dxc5','Bxc5']
        ],
        qid: [
            ['d4','Nf6','c4','e6','Nf3','b6','g3','Bb7','Bg2','Be7','O-O','O-O','Nc3','Ne4','Qc2','Nxc3'],
            ['d4','Nf6','c4','e6','Nf3','b6','g3','Ba6','b3','Bb4+','Bd2','Be7','Bg2','c6','O-O','d5']
        ],
        kid: [
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6','d5','Ne7'],
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6','Be3','Ng4'],
            // классика Мар-дель-Плата: 8.d5 Ne7 9.Ne1 Nd7 10.f3 f5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6','d5','Ne7','Ne1','Nd7','f3','f5'],
            // Земиш: 5.f3 O-O 6.Be3 c5 7.dxc5 dxc5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f3','O-O','Be3','c5','dxc5','dxc5','Qxd8','Rxd8','Bxc5','Nc6'],
            // атака четырёх пешек: 5.f4 O-O 6.Nf3 c5 7.dxc5 Qa5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f4','O-O','Nf3','c5','dxc5','Qa5','Bd3','Qxc5','Qe2','Nc6'],
            // система Авербаха: 5.Be2 O-O 6.Bg5 c5 7.d5 h6
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Be2','O-O','Bg5','c5','d5','h6','Bf4','e6']
        ],
        gruenfeld: [
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nxc3','bxc3','Bg7','Nf3','c5','Rb1','O-O','Be2','cxd4','cxd4','Qa5+'],
            ['d4','Nf6','c4','g6','Nc3','d5','Nf3','Bg7','Qb3','dxc4','Qxc4','O-O','e4','Na6'],
            // русская система: 5.Qb3 dxc4 6.Qxc4 O-O 7.e4 Na6 8.Be2 c5 9.d5
            ['d4','Nf6','c4','g6','Nc3','d5','Nf3','Bg7','Qb3','dxc4','Qxc4','O-O','e4','Na6','Be2','c5','d5','e6','O-O','exd5'],
            // классический размен с 4.cxd5 и 7.Bc4
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nxc3','bxc3','Bg7','Bc4','c5','Ne2','Nc6','Be3','O-O','O-O','Bg4'],
            // 4.Bg5 Ne4
            ['d4','Nf6','c4','g6','Nc3','d5','Bg5','Ne4','Bh4','Nxc3','bxc3','dxc4','e4','Bg7','Bxc4','c5','Ne2','Nc6']
        ],
        benoni: [
            ['d4','Nf6','c4','c5','d5','e6','Nc3','exd5','cxd5','d6','e4','g6','Nf3','Bg7','Be2','O-O'],
            ['d4','Nf6','c4','c5','d5','e6','Nc3','exd5','cxd5','d6','Nf3','g6','e4','Bg7','Be2','O-O']
        ],
        slav: [
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','dxc4','a4','Bf5','e3','e6','Bxc4','Bb4','O-O','Nbd7'],
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','Bg5','h6','Bh4','dxc4','e4','g5','Bg3','b5'],
            // меранский вариант: 6.Bd3 dxc4 7.Bxc4 b5 8.Bd3 Bb7
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','e3','Nbd7','Bd3','dxc4','Bxc4','b5','Bd3','Bb7'],
            // главная линия с ...dxc4 и ...Bf5, короткая рокировка чёрных
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','dxc4','a4','Bf5','e3','e6','Bxc4','Bb4','O-O','O-O']
        ],
        dutch: [
            ['d4','f5','g3','Nf6','Bg2','e6','Nf3','Be7','O-O','O-O','c4','d6','Nc3','Qe8','Re1','Qh5'],
            ['d4','f5','g3','Nf6','Bg2','g6','Nf3','Bg7','O-O','O-O','c4','d6','Nc3','Nc6']
        ],
        chigorin: [
            ['d4','d5','c4','Nc6','Nf3','Bg4','cxd5','Bxf3','gxf3','Qxd5','e3','e5','Nc3','Bb4','Bd2','Bxc3'],
            ['d4','d5','c4','Nc6','Nf3','e6','Nc3','Nf6','Bg5','Be7','e3','O-O','Rc1','h6','Bh4','b6']
        ],
        tarrasch: [
            ['d4','d5','c4','e6','Nc3','c5','cxd5','exd5','Nf3','Nc6','g3','Nf6','Bg2','Be7','O-O','O-O'],
            ['d4','d5','c4','e6','Nc3','c5','cxd5','exd5','dxc5','d4','Na4','b5','cxb6','axb6','b3','Bb7']
        ],
        volga: [
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','bxa6','Bxa6','Nc3','d6','e4','Bxf1','Kxf1','g6'],
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','e3','axb5','Bxb5','Qa5+','Nc3','Bb7']
        ],
        albin: [
            ['d4','d5','c4','e5','dxe5','d4','Nf3','Nc6','a3','Be6','Nbd2','Qd7','b4','O-O-O'],
            ['d4','d5','c4','e5','dxe5','d4','e3','Bb4+','Bd2','dxe3','Bxb4','exf2+','Ke2','fxg1=N+','Rxg1','Bg4+']
        ],
        from: [
            ['f4','e5','fxe5','d6','exd6','Bxd6','Nf3','g5','d4','g4','Ne5','Bxe5','dxe5','Qxd1+'],
            ['f4','e5','fxe5','d6','exd6','Bxd6','Nf3','g5','d4','g4','Ne5','Bxe5','dxe5','Qxd1+']
        ],
        blackburne: [
            ['e4','e5','Nf3','Nc6','Bc4','Nd4','Nxe5','Qg5','Nxf7','Qxg2','Rf1','Qxe4+','Be2','Nf3#']
        ],
        scotchtrap: [
            ['e4','e5','Nf3','Nc6','d4','exd4','Bc4','Bb4+','Nc3','Nf6','Ne5','Bxc3','bxc3','Nxe5','Qxd4']
        ],
        foolsmate: [
            ['f3','e5','g4','Qh4#']
        ],
        elephant: [
            ['d4','d5','c4','e6','Nc3','Nf6','Bg5','Nbd7','cxd5','exd5','Nxd5','Nxd5','Bxd8','Bb4+','Qd2','Bxd2+','Kxd2','Kxd8']
        ],
        noah: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','d6','d4','b5','Bb3','Nxd4','Nxd4','exd4','Qxd4','c5']
        ],
        // 1.e4 e6 2.Nf3 f5?! 3.exf5 Bd6?? 4.fxe6 Be5?? 5.Nxe5! — и мат в 13
        frenchtrap: [
            ['e4','e6','Nf3','f5','exf5','Bd6','fxe6','Be5','Nxe5','h6','Qh5+','Ke7','exd7','Nf6','Qf7+','Kd6','Nc4+','Kc6','Qe6+','Kc5','b4+','Kxb4','Ba3+','Kb5','Nc3#']
        ],
        // ── ГИППОПОТАМ (чёрные): пешки d6-e6-g6, фигуры на 2-3 ряду, потом ...e5/...b5 ──
        hippo: [
            ['e4','g6','d4','Bg7','Nc3','d6','Nf3','e6','Be2','Ne7','O-O','O-O','Be3','Nd7','Qd2','b6','Rad1','Bb7'],
            ['d4','g6','c4','Bg7','Nc3','d6','e4','e6','Nf3','Ne7','Be2','O-O','O-O','Nd7','Be3','b6','Qd2','Bb7','Rad1','Qe8'],
            ['Nf3','g6','c4','Bg7','Nc3','d6','d4','e6','e4','Ne7','Be2','O-O','O-O','Nd7','Be3','b6','Qd2','Bb7','Rfe1','Qe8']
        ],
        // ── ВТОРАЯ ПОРЦИЯ: редкие гамбиты ──
        halloween: [
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','Nxe5','Nxe5','d4','Ng6','e5','Ng8','Bc4','d6','Qf3','dxe5','Qxf7#'],
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','Nxe5','Nxe5','d4','Nc6','d5','Ne7','e5','Neg8','Bc4','d6','Qf3']
        ],
        morra: [
            ['e4','c5','d4','cxd4','c3','dxc3','Nxc3','Nc6','Nf3','d6','Bc4','e6','O-O','Nf6','Qe2','Be7','Rd1','a6'],
            ['e4','c5','d4','cxd4','c3','dxc3','Nxc3','d6','Nf3','Nc6','Bc4','e6','O-O','Nf6','Qe2','Be7','Rd1','O-O']
        ],
        cochrane: [
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nxf7','Kxf7','d4','Be7','Bc4+','d5','exd5','Re8+','Be2','Nxd5'],
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nxf7','Kxf7','d4','c5','dxc5','Qa5+','Nc3','Qxc5']
        ],
        retig: [
            ['Nf3','d5','c4','dxc4','e3','Nf6','Bxc4','e6','O-O','c5','Qe2','Nc6','Rd1','Be7'],
            ['Nf3','d5','c4','e6','g3','Nf6','Bg2','Be7','O-O','O-O','b3','c5','Bb2','Nc6']
        ],
        belgrade: [
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','d4','exd4','Nd5','Nxe4','Qe2','f5'],
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','d4','exd4','Nd5','Bb4+','Bd2','Bxd2+','Qxd2','Nxd5','exd5','Qe7+']
        ],
        wing: [
            ['e4','c5','b4','cxb4','a3','bxa3','Nxa3','Nc6','d4','d5','exd5','Qxd5','Nf3','e5'],
            ['e4','c5','b4','cxb4','a3','bxa3','Nxa3','Nf6','e5','Nd5','Nf3','Nc6','Bc4','e6']
        ],
        nightingale: [
            ['e4','e5','Bc4','Nf6','Nf3','Nxe4','Nc3','Nxc3','dxc3','d6','O-O','Be7','Qe2','O-O','Re1'],
            ['e4','e5','Bc4','Nf6','Nf3','Nxe4','Nc3','Nxc3','dxc3','Be7','O-O','O-O','Qd5','d6']
        ],
        veresov: [
            ['d4','d5','Nc3','Nf6','Bg5','Nbd7','Nf3','e6','e4','Be7','Bd3','c6','O-O','O-O','Qe2','Re8'],
            ['d4','d5','Nc3','Nf6','Bg5','e6','e4','Be7','e5','Nfd7','Bxe7','Qxe7','f4','c5','Nf3','Nc6']
        ],
        // ── ВТОРАЯ ПОРЦИЯ: экзотические защиты ──
        stgeorge: [
            ['e4','a6','d4','b5','Nf3','Bb7','Bd3','e6','O-O','c5','c3','Nf6','Re1','Be7'],
            ['d4','a6','c4','b5','cxb5','axb5','Nc3','Bb7','Nf3','e6','g3','Nf6','Bg2','Be7']
        ],
        cozio: [
            ['e4','e5','Nf3','Nc6','Bb5','Nge7','O-O','g6','c3','Bg7','d4','exd4','cxd4','O-O','Nc3','d6'],
            ['e4','e5','Nf3','Nc6','Bb5','Nge7','d4','exd4','Nxd4','g6','Nc3','Bg7','Be3','O-O','Be2','d6']
        ],
        // ── ВТОРАЯ ПОРЦИЯ: дополнительные ловушки ──
        halosar: [
            ['d4','d5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','Bg4','Bc4','e6','Bxe6','fxe6','Qd3','Bc5']
        ],
        fajarowicz: [
            ['d4','Nf6','c4','e5','dxe5','Ng4','Nf3','Bb4+','Bd2','Bxd2+','Qxd2','Nc6','e3','Qe7','Be2','Ngxe5'],
            ['d4','Nf6','c4','e5','dxe5','Ng4','Bf4','Nc6','Nf3','Bb4+','Nbd2','Qe7','e3','Ngxe5','Be2','d6']
        ],
        siberian: [
            ['e4','c5','d4','cxd4','c3','dxc3','Nxc3','Nc6','Nf3','e6','Bc4','Qc7','O-O','Nf6','Qe2','Nd4','Qd3','Bc5']
        ],
        fishingpole: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Ng4','h3','h5','hxg4','hxg4','Ne1','Qh4','f4','g3']
        ],
        // 1.e4 e5 2.Nf3 d6 3.Bc4 Nc6 4.d4 a5?! 5.dxe5 Qe7?! 6.Bg5! Nh6?? 7.Bxe7 Kxe7 8.exd6+ Kf6 9.Qd2 b6 10.Qg5#
        italianmate: [
            ['e4','e5','Nf3','d6','Bc4','Nc6','d4','a5','dxe5','Qe7','Bg5','Nh6','Bxe7','Kxe7','exd6+','Kf6','Qd2','b6','Qg5#']
        ],
        // ── БЕРЛИНСКАЯ ЗАЩИТА (чёрные): 1.e4 e5 2.Nf3 Nc6 3.Bb5 Nf6 ──
        berlin: [
            // главная «берлинская стена»: 4.O-O Nxe4 5.d4 Nd6 6.Bxc6 dxc6 7.dxe5 Nf5 8.Qxd8+ Kxd8
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','d4','Nd6','Bxc6','dxc6','dxe5','Nf5','Qxd8+','Kxd8','Rd1','Ke8'],
            // 4.O-O Nxe4 5.Re1 Nd6 6.Nxe5 Be7 7.Bf1 Nxe5 8.Rxe5 O-O
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','Re1','Nd6','Nxe5','Be7','Bf1','Nxe5','Rxe5','O-O','d4','Re8'],
            // анти-берлин 4.d3 Bc5 5.c3 O-O 6.O-O d6
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','d3','Bc5','c3','O-O','O-O','d6','Re1','a6','Ba4','Ba7'],
            // 4.d3 Ne7 (перевод в спокойную испанскую)
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','d3','Ne7','O-O','c6','Ba4','Ng6','c3','d5','exd5','Qxd5'],
            // берлинский эндшпиль: 4.O-O Nxe4 5.d4 Nd6 6.Bxc6 dxc6 7.dxe5 Nf5 8.Qxd8+ Kxd8
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','d4','Nd6','Bxc6','dxc6','dxe5','Nf5','Qxd8+','Kxd8'],
            // Рио-гамбит: 6.Bg5 Be7 7.Bxc6 dxc6 8.dxe5 Nf5
            ['e4','e5','Nf3','Nc6','Bb5','Nf6','O-O','Nxe4','d4','Nd6','Bg5','Be7','Bxc6','dxc6','dxe5','Nf5']
        ],
        // ── ИСПАНСКАЯ (белые) ──
        ruy: [
            // закрытый вариант Морфи: 3...a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O 9.h3 Na5
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Na5','Bc2','c5','d4','Qc7'],
            // открытый вариант: 5...Nxe4 6.d4 b5 7.Bb3 d5 8.dxe5 Be6
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Nxe4','d4','b5','Bb3','d5','dxe5','Be6','c3','Be7'],
            // атака Маршалла
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5','exd5','Nxd5','Nxe5','Nxe5','Rxe5','c6','d4','Bd6'],
            // Зайцев: 9...Bb7 10.d4 Re8 11.Nbd2 Bf8 12.a3 h6
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Bb7','d4','Re8','Nbd2','Bf8','a3','h6'],
            // Брейер: 9...Nb8 10.d4 Nbd7
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Nb8','d4','Nbd7','Nbd2','Bb7','Bc2','Re8'],
            // анти-Маршалл: 8.a4
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','a4','Bb7','d3','d6','Nbd2','Nd7'],
            // Чигорин: 9...Na5 10.Bc2 c5 11.d4 Qc7 12.Nbd2
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','O-O','h3','Na5','Bc2','c5','d4','Qc7','Nbd2','cxd4','cxd4','Nc6']
        ],
        ruyex: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','O-O','f6','d4','exd4','Nxd4','c5','Nb3','Qxd1','Rxd1','Bg4','f3','Be6'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','d4','exd4','Qxd4','Qxd4','Nxd4','Bd7','Be3','O-O-O','Nc3','Ne7']
        ],
        italian: [
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','c3','Nf6','d3','d6','O-O','O-O','Re1','a6','Bb3','Ba7','Nbd2','Ne7'],
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d3','Bc5','c3','d6','O-O','h6','Re1','O-O','Nbd2','Be6'],
            // две коня: 4.d4 exd4 5.O-O Nxe4 6.Re1 d5 7.Bxd5 Qxd5 8.Nc3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d4','exd4','O-O','Nxe4','Re1','d5','Bxd5','Qxd5','Nc3','Qa5'],
            // пианиссимо: 4.O-O Nf6 5.d3
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','O-O','Nf6','d3','O-O']
        ],
        scotchg2: [
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Nf6','Nxc6','bxc6','e5','Qe7','Qe2','Nd5','c4','Ba6','b3','O-O-O'],
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Bc5','Be3','Qf6','c3','Nge7','Bc4','Ne5','Be2','Qg6']
        ],
        vienna: [
            ['e4','e5','Nc3','Nf6','f4','d5','fxe5','Nxe4','Nf3','Be7','d4','O-O','Bd3','f5'],
            ['e4','e5','Nc3','Nc6','Bc4','Bc5','Qh5','Nf6','Qxf7#'],
            // Кракен: 3...Nxe4 4.Qh5 Nd6 5.Bb3 Nc6 6.Nb5 g6 7.Qf3 f5 8.Qd5 Qe7
            ['e4','e5','Nc3','Nf6','Bc4','Nxe4','Qh5','Nd6','Bb3','Nc6','Nb5','g6','Qf3','f5','Qd5','Qe7'],
            // гамбитная 3.f4 exf4 4.Nf3 g5 5.Bc4 Bg7 6.d4 d6 7.O-O h6
            ['e4','e5','Nc3','Nc6','f4','exf4','Nf3','g5','Bc4','Bg7','d4','d6','O-O','h6'],
            // спокойная 3.Bc4 Nf6 4.d3 Bc5 5.Be3 Bxe3 6.fxe3 d5
            ['e4','e5','Nc3','Nc6','Bc4','Nf6','d3','Bc5','Be3','Bxe3','fxe3','d5']
        ],
        kia: [
            ['Nf3','Nf6','g3','g6','Bg2','Bg7','O-O','O-O','d3','d6','e4','e5','Nbd2','Nc6','c3','Be6'],
            ['Nf3','d5','g3','Nf6','Bg2','e6','O-O','Be7','d3','O-O','Nbd2','c5','e4','Nc6']
        ],
        catalan: [
            ['d4','Nf6','c4','e6','g3','d5','Bg2','Be7','Nf3','O-O','O-O','dxc4','Qc2','a6','Qxc4','b5','Qc2','Bb7'],
            ['d4','Nf6','c4','e6','g3','d5','Bg2','Bb4+','Bd2','Be7','Nf3','O-O','O-O','Nbd7','Qc2','c6']
        ],
        // ── КЛАССИКА ЗА ЧЁРНЫХ ──
        petrov: [
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nf3','Nxe4','d4','d5','Bd3','Nc6','O-O','Be7','c4','Nb4','Be2','O-O'],
            ['e4','e5','Nf3','Nf6','Nxe5','d6','Nf3','Nxe4','Qe2','Qe7','d3','Nf6','Bg5','Qxe2+','Bxe2','Be7']
        ],
        philidor: [
            ['e4','e5','Nf3','d6','d4','Nf6','Nc3','Nbd7','Bc4','Be7','O-O','O-O','Re1','c6','a4','Qc7'],
            ['e4','e5','Nf3','d6','d4','exd4','Nxd4','Nf6','Nc3','Be7','Be2','O-O','O-O','Re8','f4','Bf8']
        ],
        modern: [
            ['e4','g6','d4','Bg7','Nc3','d6','Be3','a6','Qd2','b5','f3','Nd7','Nge2','Bb7'],
            ['d4','g6','c4','Bg7','Nc3','d6','e4','e5','Nf3','exd4','Nxd4','Nf6','Be2','O-O']
        ],
        semislav: [
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','e3','Nbd7','Bd3','dxc4','Bxc4','b5','Bd3','a6','e4','c5'],
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','e6','Bg5','h6','Bh4','dxc4','e4','g5','Bg3','b5','Be2','Bb7']
        ],
        // ── ЧЕТВЁРТАЯ ПОРЦИЯ ──
        colle: [
            // классическая система Колле: e3, Bd3, b3, Bb2, Nbd2, Ne5
            ['d4','d5','Nf3','Nf6','e3','e6','Bd3','c5','b3','Nc6','O-O','Bd6','Bb2','O-O','Nbd2','Qe7','Ne5'],
            // против ...g6 с фианкетто
            ['d4','Nf6','Nf3','g6','e3','Bg7','Bd3','O-O','O-O','d6','b3','Nbd7','Bb2','Re8','Nbd2','e5']
        ],
        trompowsky: [
            ['d4','Nf6','Bg5','e6','e4','h6','Bxf6','Qxf6','Nc3','d6','Qd2','g6','O-O-O','Bg7'],
            ['d4','Nf6','Bg5','Ne4','Bf4','d5','f3','Nf6','e4','e6','Nc3','Be7','Qd2','O-O','O-O-O','c5']
        ],
        english: [
            ['c4','e5','Nc3','Nf6','Nf3','Nc6','g3','d5','cxd5','Nxd5','Bg2','Nb6','O-O','Be7','d3','O-O'],
            ['c4','Nf6','Nc3','e6','Nf3','d5','cxd5','exd5','d4','Be7','Bg5','c6','e3','O-O','Bd3','Nbd7'],
            ['c4','c5','Nf3','Nf6','Nc3','Nc6','g3','g6','Bg2','Bg7','O-O','O-O','d4','cxd4','Nxd4','Nxd4']
        ],
        bogo: [
            ['d4','Nf6','c4','e6','Nf3','Bb4+','Nbd2','d5','e3','O-O','Bd3','c5','O-O','Nc6','a3','Bxd2','Qxd2'],
            ['d4','Nf6','c4','e6','Nf3','Bb4+','Bd2','Bxd2+','Qxd2','d5','e3','O-O','Nc3','Nbd7','Rc1','c6']
        ],
        retitrap: [
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Nd7','Qe2','Ngf6','Nd6#']
        ],
        // ── ПЯТАЯ ПОРЦИЯ: редкие гамбиты и экзотика ──
        pyr: [
            // 1.d4 Nf6 2.c4 b5 — жертва пешки b за вскрытие линий
            ['d4','Nf6','c4','b5','cxb5','a6','bxa6','Bxa6','Nc3','d5','Nf3','e6','e3','Be7'],
            ['d4','Nf6','c4','b5','cxb5','a6','e3','axb5','Bxb5','Ba6','Nc3','e6'],
            ['d4','Nf6','c4','b5','cxb5','Bb7','Nc3','a6','bxa6','Bxa6','Nf3','d5','e3','e6']
        ],
        morris: [
            // 1.d4 d5 2.Bf4 c5 3.e4 (Моррис) — чёрные принимают и держат пешку
            ['d4','d5','Bf4','c5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','Nc6','Bb5','Bd7'],
            ['d4','d5','Bf4','c5','e4','dxe4','Nc3','Nf6','f3','exf3','Nxf3','e6','Bd3','Be7']
        ],
        ware: [
            // 1.e4 a5 — защита Уэра
            ['e4','a5','d4','b5','Nf3','Bb7','Bd3','e6','O-O','Nf6','Re1','Be7'],
            ['d4','a5','c4','b5','cxb5','Bb7','Nc3','e6','Nf3','Nf6','g3','Be7']
        ],
        goldsmith: [
            // 1.e4 g5 — защита Голдсмита (она же Борга)
            ['e4','g5','d4','Bg7','Nc3','h6','Nf3','d6','Be3','Nc6','Qd2','e5'],
            ['e4','g5','d4','Bg7','c3','h6','Nf3','d6','h4','g4','Ng1','e5']
        ],
        barnes: [
            // 1.e4 f6 — защита Барнса
            ['e4','f6','d4','e6','Nf3','d5','Nc3','Bb4','Bd3','Ne7','O-O','O-O'],
            ['e4','f6','d4','e6','Nf3','d5','e5','c5','c3','Nc6','Be2','Qb6']
        ],
        mortimer: [
            // 1.e4 e5 2.Nf3 Nc6 3.Bc4 d6 4.Nc3 Bg4 5.h3 Bh5 6.Nxe5! Bxd1 7.Bxf7+ Ke7 8.Nd5#
            ['e4','e5','Nf3','Nc6','Bc4','d6','Nc3','Bg4','h3','Bh5','Nxe5','Bxd1','Bxf7+','Ke7','Nd5#']
        ],
        // ── ШЕСТАЯ ПОРЦИЯ: надёжные и нишевые дебюты ──
        ponziani: [
            // 3...Nf6 4.d4 Nxe4? 5.d5! — конь c6 в ловушке
            ['e4','e5','Nf3','Nc6','c3','Nf6','d4','Nxe4','d5','Ne7','Nxe5'],
            // 3...Nf6 4.d4 d6 5.dxe5 dxe5 6.Qxd8+ Nxd8 7.Nxe5 — белые с лишней пешкой
            ['e4','e5','Nf3','Nc6','c3','Nf6','d4','d6','dxe5','dxe5','Qxd8+','Nxd8','Nxe5']
        ],
        marshall: [
            // главная линия атаки Маршалла после 8.c3 d5
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5','exd5','Nxd5','Nxe5','Nxe5','Rxe5','c6','d4','Bd6','Re1','Qh4','g3','Qh3'],
            // та же атака с 15.Be3 Bg4 16.Qd3 Rae8
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5','exd5','Nxd5','Nxe5','Nxe5','Rxe5','c6','d4','Bd6','Re1','Qh4','g3','Qh3','Be3','Bg4','Qd3','Rae8']
        ],
        rousseau: [
            // 3...f5 — гамбит Руссо; принятие пешки
            ['e4','e5','Nf3','Nc6','Bc4','f5','d3','fxe4','dxe4','Nf6','O-O','Bc5'],
            ['e4','e5','Nf3','Nc6','Bc4','f5','d4','fxe4','Nxe5','Nxe5','dxe5','d6'],
            ['e4','e5','Nf3','Nc6','Bc4','f5','exf5','e4','Qe2','Qe7','Nh4','Nf6']
        ],
        kamsky: [
            // 1.d4 d5 2.c4 c6 3.Nf3 Nf6 4.Nc3 Qb6!? — сюрприз Камского
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','Qb6','Qb3','dxc4','Qxc4','Bf5','e3','e6','Bd3','Bxd3','Qxd3','Nbd7'],
            ['d4','d5','c4','c6','Nf3','Nf6','Nc3','Qb6','e3','Bg4','Be2','e6','O-O','Nbd7','b3','Bd6']
        ],
        italianng4: [
            // 1.e4 e5 2.Nf3 Nc6 3.Bc4 d5 4.exd5 Qd6 5.dxc6 Bh3 6.cxb7 Rd8 7.gxh3 Qh6
            // 8.Nxe5 Qd6 9.Bxf7+ Ke7 10.Qe2 Qd5 11.Bxd5 Re8 12.Qa6 g5 13.Qxa7 Nf6
            // 14.b8=Q Rxb8 15.Qxc7+ Nd7 16.Qxd7+ Kf6 17.Qe6+ Kg7 18.Qf7+ Kh6 19.Ng4#
            ['e4','e5','Nf3','Nc6','Bc4','d5','exd5','Qd6','dxc6','Bh3','cxb7','Rd8','gxh3','Qh6','Nxe5','Qd6','Bxf7+','Ke7','Qe2','Qd5','Bxd5','Re8','Qa6','g5','Qxa7','Nf6','b8=Q','Rxb8','Qxc7+','Nd7','Qxd7+','Kf6','Qe6+','Kg7','Qf7+','Kh6','Ng4#']
        ],
        // ── СЕДЬМАЯ ПОРЦИЯ: редкие гамбиты и экзотика ──
        tracy: [
            ['e4','Nf6','Nf3','Nxe4','Bc4','Nf6','Nc3','d6','d4','e6','O-O','Be7'],
            ['e4','Nf6','Nf3','Nxe4','d4','d5','Bd3','Nf6','O-O','e6','Nc3','Be7']
        ],
        buntin: [
            ['e4','Nf6','e5','Nd5','e6','fxe6','d4','d6','Nf3','g6','Bc4','Nb6','O-O','Bg7'],
            ['e4','Nf6','e5','Nd5','e6','dxe6','d4','g6','Nf3','Bg7','Bc4','Nb6']
        ],
        osullivan: [
            ['e4','Nf6','e5','Nd5','d4','b5','Nf3','Bb7','Be2','e6','O-O','Be7'],
            ['e4','Nf6','e5','Nd5','d4','b5','a4','bxa4','Bd3','e6','Qe2','c5']
        ],
        hobbs: [
            ['f4','g5','e4','gxf4','d4','Bg7','Bxf4','d6','Nf3','Nf6'],
            ['f4','g5','fxg5','e5','d4','exd4','Nf3','Nc6']
        ],
        sturm: [
            ['f4','d5','c4','dxc4','Nc3','Nf6','e4','e5','Nf3','exf4','Bxc4','Bb4'],
            ['f4','d5','c4','e6','cxd5','exd5','Nc3','Nf6','d4','Bd6']
        ],
        wagner: [
            ['f4','f5','e4','fxe4','Nc3','Nf6','g4','d5','g5','Ng8','Nxe4','dxe4']
        ],
        prokofiev: [
            ['f4','d5','e4','dxe4','d3','exd3','Bxd3','Nf6','Nf3','e6','O-O','Be7'],
            ['f4','d5','e4','dxe4','d3','Nf6','dxe4','Nxe4','Nf3','e6','Bd3','Be7']
        ],
        grecog: [
            ['e4','e5','Bc4','Nf6','f4','exf4','Nf3','d5','exd5','Nxd5','O-O','Be7'],
            ['e4','e5','Bc4','Nf6','f4','Nxe4','Nf3','d5','Bd3','Be7','O-O','O-O']
        ],
        urusov: [
            ['e4','e5','Bc4','Nf6','d4','exd4','Nf3','Nxe4','Qxd4','Nf6','Bg5','Be7','Nc3','Nc6'],
            ['e4','e5','Bc4','Nf6','d4','exd4','Nf3','Nc6','O-O','Nxe4','Qe2','d5']
        ],
        anderssen: [
            ['e4','e5','Bc4','b5','Bxb5','Nf6','Nf3','Nxe4','O-O','Be7','d4','exd4'],
            ['e4','e5','Bc4','b5','Bd3','Nf6','Nf3','Nc6','O-O','Be7']
        ],
        bogodutch: [
            ['d4','e6','c4','f5','g3','Nf6','Bg2','Be7','Nf3','O-O','O-O','d6','Nc3','Qe8'],
            ['d4','e6','c4','f5','Nc3','Nf6','g3','Bb4','Bg2','Bxc3+','bxc3','O-O']
        ],
        ragozin: [
            ['d4','d5','c4','e6','Nf3','Nf6','Nc3','Bb4','Bg5','h6','Bxf6','Qxf6','e3','O-O'],
            ['d4','d5','c4','e6','Nf3','Nf6','Nc3','Bb4','Qa4+','Nc6','e3','O-O','Bd2','dxc4']
        ],
        carotrap: [
            // 1.e4 c6 2.Nf3 d5 3.d3 dxe4 4.Ng5 exd3 5.Bxd3 Nf6?? 6.Nxf7! Kxf7 7.Bg6+ hxg6 8.Qxd8
            ['e4','c6','Nf3','d5','d3','dxe4','Ng5','exd3','Bxd3','Nf6','Nxf7','Kxf7','Bg6+','hxg6','Qxd8']
        ],
        // ── ВОСЬМАЯ ПОРЦИЯ ──
        sokolsky: [
            // 1.b4 e5 2.Bb2 Bxb4 3.Bxe5 — «орангутанг»
            ['b4','e5','Bb2','Bxb4','Bxe5','Nf6','Nf3','O-O','e3','d5','Be2','Nc6'],
            // против ...d5 с фианкетто на b2
            ['b4','d5','Bb2','Bf5','Nf3','e6','e3','Nf6','c4','c6','Be2','Nbd7']
        ],
        schara: [
            // 1.d4 d5 2.c4 e6 3.Nc3 c5 4.cxd5 cxd4!? — гамбит Шара — Хеннига
            ['d4','d5','c4','e6','Nc3','c5','cxd5','cxd4','Qa4+','Bd7','Qxd4','exd5','Qxd5','Nc6'],
            ['d4','d5','c4','e6','Nc3','c5','cxd5','cxd4','e3','dxe3','Bxe3','Nf6']
        ],
        romanishin: [
            // 1.e4 e5 2.Nf3 Nc6 3.c3 Be7 — вариант Романишина
            ['e4','e5','Nf3','Nc6','c3','Be7','d4','d6','Bd3','Nf6','O-O','O-O','Re1','Re8'],
            ['e4','e5','Nf3','Nc6','c3','Be7','d4','d5','exd5','Qxd5','Be2','Nf6','O-O','O-O']
        ],
        dragon: [
            // югославская атака, главная линия: 9.Bc4 Bd7 10.O-O-O Rc8 11.Bb3 Ne5
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','g6','Be3','Bg7','f3','O-O','Qd2','Nc6','Bc4','Bd7','O-O-O','Rc8','Bb3','Ne5'],
            // классический дракон: 6.Be2 O-O 7.O-O Nc6 8.Nb3 Be6 9.f4 Rc8
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','g6','Be2','Bg7','O-O','O-O','Nb3','Nc6','Be3','Be6','f4','Rc8']
        ],
        najdorf: [
            // английская атака: 6.Be3 e5 7.Nb3 Be6 8.f3 Be7 9.Qd2 O-O 10.O-O-O Nbd7
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Be3','e5','Nb3','Be6','f3','Be7','Qd2','O-O','O-O-O','Nbd7'],
            // отравленная пешка: 6.Bg5 e6 7.f4 Qb6 8.Qd2 Qxb2 9.Rb1 Qa3
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','a6','Bg5','e6','f4','Qb6','Qd2','Qxb2','Rb1','Qa3']
        ],
        engrev: [
            // 1.d4 e5 2.e3 exd4 3.exd4 d5 — обратный французский
            ['d4','e5','e3','exd4','exd4','d5','Nf3','Nf6','Bd3','Bd6','O-O','O-O','Re1','Re8'],
            // 2...exd4 3.exd4 Nc6 4.Nf3 d5 5.Bd3 Bd6
            ['d4','e5','e3','exd4','exd4','Nc6','Nf3','d5','Bd3','Bd6','O-O','Nge7','c3','O-O']
        ],
        qga: [
            // классика: 3.Nf3 Nf6 4.e3 e6 5.Bxc4 c5 6.O-O a6
            ['d4','d5','c4','dxc4','Nf3','Nf6','e3','e6','Bxc4','c5','O-O','a6','dxc5','Qxd1','Rxd1','Bxc5'],
            // 3.e4: центр с пешкой на e5
            ['d4','d5','c4','dxc4','e4','Nf6','e5','Nd5','Bxc4','Nb6','Bb3','Nc6','Ne2','Bf5','Nbc3','e6'],
            // 3.e3 и размен ферзей по линии d
            ['d4','d5','c4','dxc4','e3','Nf6','Bxc4','e6','Nf3','c5','O-O','a6','dxc5','Qxd1','Rxd1','Bxc5']
        ],
        wayward: [
            // 2...Nc6 3.Bc4 g6 4.Qf3 Nf6 5.Ne2 Bg7
            ['e4','e5','Qh5','Nc6','Bc4','g6','Qf3','Nf6','Ne2','Bg7','Nbc3','O-O','d3','d6'],
            // ловушка: 3...Nf6?? 4.Qxf7#
            ['e4','e5','Qh5','Nc6','Bc4','Nf6','Qxf7#'],
            // 2...Nf6 3.Qxe5+ Be7 4.Bc4 Nc6 5.Qf4
            ['e4','e5','Qh5','Nf6','Qxe5+','Be7','Bc4','Nc6','Qf4','O-O','Nf3','d6'],
            // 2...g6 3.Qf3 Nf6 4.Bc4 Bg7
            ['e4','e5','Qh5','g6','Qf3','Nf6','Bc4','Bg7','Ne2','O-O','Nbc3','Nc6']
        ],
        scotch: [
            // 4...Bc5 5.Nb3 Bb6 6.Nc3 Nf6 7.Qe2 O-O
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Bc5','Nb3','Bb6','Nc3','Nf6','Qe2','O-O','Be3','Re8'],
            // 4...Nf6 5.Nc3 Bb4 6.Nxc6 bxc6 7.Bd3 d5
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Nf6','Nc3','Bb4','Nxc6','bxc6','Bd3','d5','exd5','cxd5','O-O','O-O'],
            // 5.Nxc6 bxc6 6.e5 Qe7 7.Qe2 Nd5 8.c4 Ba6
            ['e4','e5','Nf3','Nc6','d4','exd4','Nxd4','Nf6','Nxc6','bxc6','e5','Qe7','Qe2','Nd5','c4','Ba6']
        ],
        torre: [
            // 1.d4 Nf6 2.Nf3 e6 3.Bg5 h6 4.Bh4 Be7 5.e3 O-O 6.Bd3 d6
            ['d4','Nf6','Nf3','e6','Bg5','h6','Bh4','Be7','e3','O-O','Bd3','d6','Nbd2','Nbd7','c3','b6'],
            // 3...c5 4.e3 Be7 5.c3 cxd4 6.exd4 b6
            ['d4','Nf6','Nf3','e6','Bg5','c5','e3','Be7','c3','cxd4','exd4','b6','Bd3','Bb7','O-O','O-O']
        ],
        bird: [
            // 1.f4 d5 2.Nf3 g6 3.e3 Bg7 4.Be2 Nf6 5.O-O O-O
            ['f4','d5','Nf3','g6','e3','Bg7','Be2','Nf6','O-O','O-O','d3','c5','Qe1','Nc6'],
            // 1...e5: принятый гамбит с ...Bxd6
            ['f4','e5','fxe5','d6','exd6','Bxd6','Nf3','Nf6','d4','O-O','Nc3','Nc6','e3','Re8']
        ],
        larsen: [
            // 1.b3 e5 2.Bb2 Nc6 3.e3 Nf6 4.Bb5 Bd6 5.Nf3 e4 6.Nd4 O-O
            ['b3','e5','Bb2','Nc6','e3','Nf6','Bb5','Bd6','Nf3','e4','Nd4','O-O','Be2','Re8']
        ],
        bishops: [
            // 2...Nf6 3.d3 Nc6 4.Nf3 Bc5 5.c3 d6 6.O-O O-O 7.Re1 a6
            ['e4','e5','Bc4','Nf6','d3','Nc6','Nf3','Bc5','c3','d6','O-O','O-O','Re1','a6','Bb3','Ba7','Nbd2'],
            // 2...Nf6 3.d3 c6 4.Nf3 d5 5.Bb3 Bd6 6.Nc3 O-O
            ['e4','e5','Bc4','Nf6','d3','c6','Nf3','d5','Bb3','Bd6','Nc3','O-O','O-O']
        ],
        fourk: [
            // 4.Bb5 Bb4 5.O-O O-O 6.d3 d6 7.Bg5 Bxc3 8.bxc3 Qe7
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','Bb5','Bb4','O-O','O-O','d3','d6','Bg5','Bxc3','bxc3','Qe7','Re1'],
            // шотландская линия: 4.d4 exd4 5.Nxd4 Bb4 6.Nxc6 bxc6 7.Bd3 d5
            ['e4','e5','Nf3','Nc6','Nc3','Nf6','d4','exd4','Nxd4','Bb4','Nxc6','bxc6','Bd3','d5','exd5','cxd5','O-O','O-O']
        ],
        alapin: [
            // 2...Nf6 3.e5 Nd5 4.d4 cxd4 5.Nf3 Nc6 6.cxd4 d6
            ['e4','c5','c3','Nf6','e5','Nd5','d4','cxd4','Nf3','Nc6','cxd4','d6','Bc4','Nb6','Bb5'],
            // 2...d5 3.exd5 Qxd5 4.d4 Nf6 5.Nf3 Bg4 6.Be2 e6
            ['e4','c5','c3','d5','exd5','Qxd5','d4','Nf6','Nf3','Bg4','Be2','e6','O-O','Nc6','c4','Qd6']
        ],
        benko: [
            // 3...b5 4.cxb5 a6 5.bxa6 Bxa6 6.Nc3 d6 7.e4 Bxf1
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','bxa6','Bxa6','Nc3','d6','e4','Bxf1','Kxf1','g6','Nf3','Bg7'],
            // 5...e6 6.Nc3 exd5 7.Nxd5 Bxa6 8.e4 Bxf1
            ['d4','Nf6','c4','c5','d5','b5','cxb5','a6','bxa6','e6','Nc3','exd5','Nxd5','Bxa6','e4','Bxf1','Kxf1']
        ],
        twok: [
            // 4.Ng5 d5 5.exd5 Na5 6.Bb5+ c6 7.dxc6 bxc6 8.Be2 h6
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','d5','exd5','Na5','Bb5+','c6','dxc6','bxc6','Be2','h6','Nf3','e4','Ne5','Bd6'],
            // 4.d3 Be7 5.c3 d6 6.O-O O-O 7.Re1 Na5 8.Bb3 Nxb3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d3','Be7','c3','d6','O-O','O-O','Re1','Na5','Bb3','Nxb3','axb3']
        ],
        // ── двенадцатая порция ──
        bishg: [
            // 3.Bc4 Qh4+ 4.Kf1 d6 5.Nf3 Qh5 6.d4 Bg4 7.Bxf4 Nf6 8.Nbd2 Nc6
            ['e4','e5','f4','exf4','Bc4','Qh4+','Kf1','d6','Nf3','Qh5','d4','Bg4','Bxf4','Nf6','Nbd2','Nc6'],
            // 3.Bc4 Nf6 4.Nf3 Be7 5.O-O O-O 6.d4 d6 7.Nbd2 Nc6
            ['e4','e5','f4','exf4','Bc4','Nf6','Nf3','Be7','O-O','O-O','d4','d6','Nbd2','Nc6']
        ],
        muzio: [
            // 5.O-O gxf3 6.Qxf3 Qf6 7.d3 d6 8.Nc3 Nc6
            ['e4','e5','f4','exf4','Nf3','g5','Bc4','g4','O-O','gxf3','Qxf3','Qf6','d3','d6','Nc3','Nc6'],
            // 7.e5 Qxe5 8.d3 Bh6
            ['e4','e5','f4','exf4','Nf3','g5','Bc4','g4','O-O','gxf3','Qxf3','Qf6','e5','Qxe5','d3','Bh6']
        ],
        goring: [
            // 5.Nxc3 d6 6.Bc4 Be7 7.Qe2 Nf6 8.O-O O-O
            ['e4','e5','Nf3','Nc6','d4','exd4','c3','dxc3','Nxc3','d6','Bc4','Be7','Qe2','Nf6','O-O','O-O'],
            // 4...d3 5.Bxd3 d6 6.O-O Nf6 7.Re1 Be7 8.Bf4 O-O
            ['e4','e5','Nf3','Nc6','d4','exd4','c3','d3','Bxd3','d6','O-O','Nf6','Re1','Be7','Bf4','O-O']
        ],
        sicwing: [
            // 2.b4 cxb4 3.a3 bxa3 4.Nxa3 Nf6 5.e5 Nd5 6.Nf3 Nc6 7.Bc4 e6 8.O-O Be7
            ['e4','c5','b4','cxb4','a3','bxa3','Nxa3','Nf6','e5','Nd5','Nf3','Nc6','Bc4','e6','O-O','Be7']
        ],
        jerome: [
            // 6.Bxf7+ Kxf7 7.Nxe5+ Nxe5 8.Qh5+ g6 9.Qxe5 Nf6 10.d4 Bxd4
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','Bxf7+','Kxf7','Nxe5+','Nxe5','Qh5+','g6','Qxe5','Nf6','d4','Bxd4'],
            // 8...Ke6 9.Qf5+ Kd6 10.d4 Bxd4
            ['e4','e5','Nf3','Nc6','Bc4','Bc5','Bxf7+','Kxf7','Nxe5+','Nxe5','Qh5+','Ke6','Qf5+','Kd6','d4','Bxd4']
        ],
        nakhmanson: [
            // 5.O-O Nxe4 6.Re1 d5 7.Bxd5 Qxd5 8.Nc3 dxc3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d4','exd4','O-O','Nxe4','Re1','d5','Bxd5','Qxd5','Nc3','dxc3'],
            // 8...Qh5
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','d4','exd4','O-O','Nxe4','Re1','d5','Bxd5','Qxd5','Nc3','Qh5']
        ],
        rossolimo: [
            // 3...g6 4.Bxc6 dxc6 5.d3 Bg7 6.h3 Nf6 7.Nc3 O-O 8.Be3 b6
            ['e4','c5','Nf3','Nc6','Bb5','g6','Bxc6','dxc6','d3','Bg7','h3','Nf6','Nc3','O-O','Be3','b6'],
            // 3...d6 4.d4 cxd4 5.Qxd4 Bd7 6.Bxc6 Bxc6 7.Nc3 Nf6 8.Bg5 e6
            ['e4','c5','Nf3','Nc6','Bb5','d6','d4','cxd4','Qxd4','Bd7','Bxc6','Bxc6','Nc3','Nf6','Bg5','e6']
        ],
        vienng: [
            // 5.fxe5 Nxe4 6.Nf3 Be7 7.d4 O-O 8.Bd3 f5
            ['e4','e5','Nc3','Nf6','f4','d5','fxe5','Nxe4','Nf3','Be7','d4','O-O','Bd3','f5'],
            // 6.Qf3 Nxc3 7.bxc3 Be7 8.d4 O-O
            ['e4','e5','Nc3','Nf6','f4','d5','fxe5','Nxe4','Qf3','Nxc3','bxc3','Be7','d4','O-O']
        ],
        latvian: [
            // 3.Nxe5 Qf6 4.d4 d6 5.Nc4 fxe4 6.Nc3 Qg6 7.Be3 Nf6
            ['e4','e5','Nf3','f5','Nxe5','Qf6','d4','d6','Nc4','fxe4','Nc3','Qg6','Be3','Nf6'],
            // 3.Bc4 fxe4 4.Nxe5 Qg5 5.d4 Qxg2 6.Rf1 d6 7.Nd3 Nf6
            ['e4','e5','Nf3','f5','Bc4','fxe4','Nxe5','Qg5','d4','Qxg2','Rf1','d6','Nd3','Nf6']
        ],
        elephantg: [
            // 3...Bd6 4.d4 e4 5.Ne5 Nf6 6.Bc4 O-O 7.Nc3 Bxe5
            ['e4','e5','Nf3','d5','exd5','Bd6','d4','e4','Ne5','Nf6','Bc4','O-O','Nc3','Bxe5'],
            // 3...e4 4.Qe2 Nf6 5.d3 Qxd5 6.Nc3 Qe6 7.dxe4 Nxe4
            ['e4','e5','Nf3','d5','exd5','e4','Qe2','Nf6','d3','Qxd5','Nc3','Qe6','dxe4','Nxe4']
        ],
        falkbeer: [
            // 3...e4 4.d3 Nf6 5.dxe4 Nxe4 6.Nf3 Bc5 7.Qe2 Bf5
            ['e4','e5','f4','d5','exd5','e4','d3','Nf6','dxe4','Nxe4','Nf3','Bc5','Qe2','Bf5'],
            // 3...exf4 4.Nf3 Nf6 5.Bc4 Bd6 6.O-O O-O 7.d4 Nbd7
            ['e4','e5','f4','d5','exd5','exf4','Nf3','Nf6','Bc4','Bd6','O-O','O-O','d4','Nbd7']
        ],
        traxler: [
            // 7.Nxf7 Bxf2+ 8.Kxf2 Nxe4+ 9.Kg1 Qh4 10.g3 Qxg3 11.hxg3 Nxg3
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','Bc5','Nxf7','Bxf2+','Kxf2','Nxe4+','Kg1','Qh4','g3','Qxg3','hxg3','Nxg3'],
            // 7.Bxf7+ Ke7 8.Bb3 Rf8 9.d3 d6
            ['e4','e5','Nf3','Nc6','Bc4','Nf6','Ng5','Bc5','Bxf7+','Ke7','Bb3','Rf8','d3','d6']
        ],
        blumenfeld: [
            // 5.dxe6 fxe6 6.cxb5 d5 7.e3 Bd6 8.Nc3 O-O
            ['d4','Nf6','c4','e6','Nf3','c5','d5','b5','dxe6','fxe6','cxb5','d5','e3','Bd6','Nc3','O-O'],
            // 8.g3 Be7 9.Bg2 O-O
            ['d4','Nf6','c4','e6','Nf3','c5','d5','b5','dxe6','fxe6','cxb5','d5','g3','Be7','Bg2','O-O']
        ],
        portuguese: [
            // 3...Bg4 4.Be2 Bxe2 5.Qxe2 Qxd5 6.Nf3 Nc6 7.O-O O-O-O
            ['e4','d5','exd5','Nf6','d4','Bg4','Be2','Bxe2','Qxe2','Qxd5','Nf3','Nc6','O-O','O-O-O'],
            // 4.f3 Bf5 5.c4 e6 6.dxe6 Bxe6 7.Nc3 Be7 8.Bd3 O-O
            ['e4','d5','exd5','Nf6','d4','Bg4','f3','Bf5','c4','e6','dxe6','Bxe6','Nc3','Be7','Bd3','O-O']
        ],
        // ── тринадцатая порция: важные системы и вариации ──
        reti: [
            // 1.Nf3 d5 2.c4 e6 3.g3 Nf6 4.Bg2 Be7 5.O-O O-O 6.b3 c5 7.Bb2 Nc6 8.e3 b6
            ['Nf3','d5','c4','e6','g3','Nf6','Bg2','Be7','O-O','O-O','b3','c5','Bb2','Nc6','e3','b6'],
            // 2...dxc4 3.Qa4+ Nc6 4.Qxc4 e6 5.g3 Nf6 6.Bg2 Be7 7.O-O O-O 8.b3 b6
            ['Nf3','d5','c4','dxc4','Qa4+','Nc6','Qxc4','e6','g3','Nf6','Bg2','Be7','O-O','O-O','b3','b6']
        ],
        grob: [
            // 1.g4 d5 2.Bg2 Bxg4 3.c4 d4 4.d3 Nc6 5.Nf3 e5 6.O-O Nf6
            ['g4','d5','Bg2','Bxg4','c4','d4','d3','Nc6','Nf3','e5','O-O','Nf6'],
            // 1...e5 2.Bg2 d5 3.d3 Nc6 4.h3 Be6 5.Nf3 Qd7
            ['g4','e5','Bg2','d5','d3','Nc6','h3','Be6','Nf3','Qd7']
        ],
        closedsic: [
            // 2.Nc3 Nc6 3.g3 g6 4.Bg2 Bg7 5.d3 d6 6.Nge2 e6 7.O-O Nge7 8.f4 O-O
            ['e4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','d3','d6','Nge2','e6','O-O','Nge7','f4','O-O'],
            // 5...e6 6.Be3 Nge7 7.Qd2 d5 8.Nf3 O-O
            ['e4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','d3','e6','Be3','Nge7','Qd2','d5','Nf3','O-O']
        ],
        sveshnikov: [
            // 5...e5 6.Ndb5 d6 7.Bg5 a6 8.Na3 b5
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','e5','Ndb5','d6','Bg5','a6','Na3','b5'],
            // 5...e6 6.Ndb5 d6 7.Bf4 e5 8.Bg5 a6
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','Nf6','Nc3','e6','Ndb5','d6','Bf4','e5','Bg5','a6']
        ],
        grandprix: [
            // 2.Nc3 d6 3.f4 Nc6 4.Nf3 g6 5.Bc4 Bg7 6.O-O e6 7.d3 Nge7
            ['e4','c5','Nc3','d6','f4','Nc6','Nf3','g6','Bc4','Bg7','O-O','e6','d3','Nge7'],
            // 3...Nc6 4.Nf3 g6 5.Bc4 Bg7 6.O-O Nge7 7.d3 d5
            ['e4','c5','Nc3','Nc6','f4','g6','Nf3','Bg7','Bc4','e6','O-O','Nge7','d3','d5']
        ],
        winawer: [
            // 3.Nc3 Bb4 4.e5 c5 5.a3 Bxc3+ 6.bxc3 Ne7 7.Qg4 Qc7 8.Qg3 Nbc6
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Qg4','Qc7','Qg3','Nbc6'],
            // 7.Nf3 Nbc6 8.Bd3 Qa5
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Nf3','Nbc6','Bd3','Qa5']
        ],
        panov: [
            // 3.exd5 cxd5 4.c4 Nf6 5.Nc3 e6 6.Nf3 Be7 7.cxd5 exd5 8.Bd3 O-O
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nf6','Nc3','e6','Nf3','Be7','cxd5','exd5','Bd3','O-O'],
            // 5...Nc6 6.Nf3 Bg4 7.cxd5 Nxd5 8.Be2 e6
            ['e4','c6','d4','d5','exd5','cxd5','c4','Nf6','Nc3','Nc6','Nf3','Bg4','cxd5','Nxd5','Be2','e6']
        ],
        kfian: [
            // 1.d4 Nf6 2.c4 g6 3.Nf3 Bg7 4.g3 O-O 5.Bg2 d6 6.O-O Nbd7 7.Nc3 e5 8.e4 c6
            ['d4','Nf6','c4','g6','Nf3','Bg7','g3','O-O','Bg2','d6','O-O','Nbd7','Nc3','e5','e4','c6'],
            // 6...Nc6 7.Nc3 a6 8.b3 Rb8
            ['d4','Nf6','c4','g6','Nf3','Bg7','g3','O-O','Bg2','d6','O-O','Nc6','Nc3','a6','b3','Rb8']
        ],
        austrian: [
            // 3.Nc3 g6 4.f4 Bg7 5.Nf3 O-O 6.Bd3 Nc6 7.O-O e5
            ['e4','d6','d4','Nf6','Nc3','g6','f4','Bg7','Nf3','O-O','Bd3','Nc6','O-O','e5'],
            // 5...c5 6.dxc5 Qa5 7.Bd3 Qxc5 8.Qe2 Nc6
            ['e4','d6','d4','Nf6','Nc3','g6','f4','Bg7','Nf3','c5','dxc5','Qa5','Bd3','Qxc5','Qe2','Nc6']
        ],
        // ── четырнадцатая порция ──
        kan: [
            // 2...e6 3.d4 cxd4 4.Nxd4 a6 5.Nc3 Qc7 6.Be2 b5 7.O-O Bb7 8.Bf3 d6
            ['e4','c5','Nf3','e6','d4','cxd4','Nxd4','a6','Nc3','Qc7','Be2','b5','O-O','Bb7','Bf3','d6'],
            // 5...Nf6 6.Be2 d6 7.O-O Be7 8.f4 Nc6
            ['e4','c5','Nf3','e6','d4','cxd4','Nxd4','a6','Nc3','Nf6','Be2','d6','O-O','Be7','f4','Nc6']
        ],
        taimanov: [
            // 2...Nc6 3.d4 cxd4 4.Nxd4 e6 5.Nc3 Qc7 6.Be2 a6 7.O-O Nf6 8.Be3 Be7
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e6','Nc3','Qc7','Be2','a6','O-O','Nf6','Be3','Be7'],
            // 5...a6 6.Nxc6 bxc6 7.Bd3 d5 8.O-O Nf6
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e6','Nc3','a6','Nxc6','bxc6','Bd3','d5','O-O','Nf6']
        ],
        accel: [
            // 2...Nc6 3.d4 cxd4 4.Nxd4 g6 5.c4 Bg7 6.Nc3 Nf6 7.Be2 d6 8.O-O O-O
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','g6','c4','Bg7','Nc3','Nf6','Be2','d6','O-O','O-O'],
            // 5.Be3 Bg7 6.Nc3 Nf6 7.Bc4 d6 8.O-O O-O
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','g6','Be3','Bg7','Nc3','Nf6','Bc4','d6','O-O','O-O']
        ],
        rauzer: [
            // 2...d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 Nc6 6.Bg5 e6 7.Qd2 Be7 8.O-O-O O-O
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','Nc6','Bg5','e6','Qd2','Be7','O-O-O','O-O'],
            // 6.Bg5 a6 7.Qd2 e6 8.O-O-O Bd7
            ['e4','c5','Nf3','d6','d4','cxd4','Nxd4','Nf6','Nc3','Nc6','Bg5','a6','Qd2','e6','O-O-O','Bd7']
        ],
        frenchadv: [
            // 3.e5 c5 4.c3 Nc6 5.Nf3 Qb6 6.a3 Nh6 7.b4 cxd4 8.cxd4 Nf5
            ['e4','e6','d4','d5','e5','c5','c3','Nc6','Nf3','Qb6','a3','Nh6','b4','cxd4','cxd4','Nf5'],
            // 3.e5 c5 4.c3 Nc6 5.Nf3 Bd7 6.Be2 cxd4 7.cxd4 Nge7 8.Nc3 Nf5
            ['e4','e6','d4','d5','e5','c5','c3','Nc6','Nf3','Bd7','Be2','cxd4','cxd4','Nge7','Nc3','Nf5']
        ],
        caroex: [
            // 3.exd5 cxd5 4.Nc3 Nf6 5.Bg5 Nc6 6.Bb5 e6 7.Nf3 Be7 8.O-O O-O
            ['e4','c6','d4','d5','exd5','cxd5','Nc3','Nf6','Bg5','Nc6','Bb5','e6','Nf3','Be7','O-O','O-O'],
            // 4.Bf4 Nf6 5.Nc3 Nc6 6.Bb5 e6 7.Nf3 Bd6 8.Bxd6 Qxd6
            ['e4','c6','d4','d5','exd5','cxd5','Bf4','Nf6','Nc3','Nc6','Bb5','e6','Nf3','Bd6','Bxd6','Qxd6']
        ],
        samisch: [
            // 3.Nc3 Bg7 4.e4 d6 5.f3 O-O 6.Be3 e5 7.d5 Nh5 8.Qd2 f5
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f3','O-O','Be3','e5','d5','Nh5','Qd2','f5'],
            // 5.f3 c5 6.d5 e6 7.Nge2 exd5 8.cxd5 Nbd7
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','f3','c5','d5','e6','Nge2','exd5','cxd5','Nbd7']
        ],
        rubinstein: [
            // 3.Nc3 Bb4 4.e3 O-O 5.Bd3 d5 6.Nf3 c5 7.O-O Nc6 8.a3 Bxc3
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','O-O','Bd3','d5','Nf3','c5','O-O','Nc6','a3','Bxc3'],
            // 4.e3 b6 5.Bd3 Bb7 6.Nf3 O-O 7.O-O d5 8.cxd5 Nxd5
            ['d4','Nf6','c4','e6','Nc3','Bb4','e3','b6','Bd3','Bb7','Nf3','O-O','O-O','d5','cxd5','Nxd5']
        ],
        englishsym: [
            // 1.c4 c5 2.Nc3 Nc6 3.g3 g6 4.Bg2 Bg7 5.Nf3 Nf6 6.O-O O-O 7.d4 cxd4 8.Nxd4 Nxd4
            ['c4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','Nf3','Nf6','O-O','O-O','d4','cxd4','Nxd4','Nxd4'],
            // 5...d6 6.d3 e6 7.Bd2 Nge7 8.Rb1 O-O
            ['c4','c5','Nc3','Nc6','g3','g6','Bg2','Bg7','Nf3','d6','d3','e6','Bd2','Nge7','Rb1','O-O']
        ],
        pterod: [
            // 1.e4 g6 2.d4 Bg7 3.Nc3 a6 4.f4 b5 5.Nf3 Bb7 6.Bd3 d6 7.O-O Nd7 8.Qe1 c5
            ['e4','g6','d4','Bg7','Nc3','a6','f4','b5','Nf3','Bb7','Bd3','d6','O-O','Nd7','Qe1','c5'],
            // 3.Nc3 d6 4.f4 a6 5.Nf3 b5 6.Bd3 Nd7 7.O-O Bb7 8.Qe1 e6
            ['e4','g6','d4','Bg7','Nc3','d6','f4','a6','Nf3','b5','Bd3','Nd7','O-O','Bb7','Qe1','e6']
        ],
        alekfour: [
            // 2.e5 Nd5 3.d4 d6 4.c4 Nb6 5.f4 dxe5 6.fxe5 Nc6 7.Be3 Bf5 8.Nc3 e6
            ['e4','Nf6','e5','Nd5','d4','d6','c4','Nb6','f4','dxe5','fxe5','Nc6','Be3','Bf5','Nc3','e6'],
            // 4...dxe5 5.dxe5 Nc6 6.Nf3 Bg4 7.Nc3 e6 8.Be2 Bb4
            ['e4','Nf6','e5','Nd5','d4','d6','c4','dxe5','dxe5','Nc6','Nf3','Bg4','Nc3','e6','Be2','Bb4']
        ],
        scandiice: [
            // 2.exd5 Nf6 3.d4 Nxd5 4.Nf3 g6 5.c4 Nb6 6.Nc3 Bg7 7.Be3 O-O 8.Qd2 Nc6
            ['e4','d5','exd5','Nf6','d4','Nxd5','Nf3','g6','c4','Nb6','Nc3','Bg7','Be3','O-O','Qd2','Nc6'],
            // 3...Qxd5 4.Nc3 Qa5 5.d4 c6 6.Nf3 Bg4 7.Bf4 e6 8.Be2 Bb4
            ['e4','d5','exd5','Qxd5','Nc3','Qa5','d4','c6','Nf3','Bg4','Bf4','e6','Be2','Bb4']
        ],
        stonewall: [
            // 2...e6 3.Nc3 c6 4.e3 f5 5.Nf3 Nf6 6.Bd3 Bd6 7.O-O O-O 8.b3 Nbd7
            ['d4','d5','c4','e6','Nc3','c6','e3','f5','Nf3','Nf6','Bd3','Bd6','O-O','O-O','b3','Nbd7'],
            // 4.Bf4 Nf6 5.e3 Be7 6.Nf3 O-O 7.Bd3 Ne4 8.Qc2 Nd7
            ['d4','d5','c4','e6','Nc3','c6','Bf4','Nf6','e3','Be7','Nf3','O-O','Bd3','Ne4','Qc2','Nd7']
        ],
        czechbenoni: [
            // 2...e6 3.Nc3 c5 4.d5 exd5 5.cxd5 d6 6.e4 g6 7.Nf3 Bg7 8.Be2 O-O
            ['d4','Nf6','c4','e6','Nc3','c5','d5','exd5','cxd5','d6','e4','g6','Nf3','Bg7','Be2','O-O'],
            // 5...g6 6.e4 Bg7 7.Nf3 O-O 8.Be2 Nbd7
            ['d4','Nf6','c4','e6','Nc3','c5','d5','exd5','cxd5','g6','e4','Bg7','Nf3','O-O','Be2','Nc6']
        ],
        centergame: [
            // 2...exd4 3.Qxd4 Nc6 4.Qe3 Nf6 5.Nc3 Bb4 6.Bd2 O-O 7.O-O-O Re8 8.Bc4 d6
            ['e4','e5','d4','exd4','Qxd4','Nc6','Qe3','Nf6','Nc3','Bb4','Bd2','O-O','O-O-O','Re8','Bc4','d6'],
            // 3...Nc6 4.Qe3 Nf6 5.Nc3 Be7 6.Bc4 d6 7.Nge2 O-O 8.O-O a6
            ['e4','e5','d4','exd4','Qxd4','Nc6','Qe3','Nf6','Nc3','Be7','Bc4','d6','Nge2','O-O','O-O','a6']
        ],
        // ── пятнадцатая порция ──
        hungarian: [
            ['e4','e5','Nf3','Nc6','Bc4','Be7','O-O','Nf6','Nc3','d6','d4','Bg4','h3','Bxf3','Qxf3','exd4','Nd5'],
            ['e4','e5','Nf3','Nc6','Bc4','Be7','d4','exd4','Nxd4','Nf6','Nc3','O-O','O-O','d6','Re1','Re8']
        ],
        steinitz: [
            ['e4','e5','Nf3','Nc6','Bb5','d6','d4','Bd7','O-O','Nge7','Nc3','Ng6','Be3','Be7'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','d4','b5','Bb3','d6']
        ],
        ruyexchange: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','O-O','Nf6','d4','Nxe4','Qe2','Qd5','c4','Qe6'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Bxc6','dxc6','d4','exd4','Qxd4','Qxd4','Nxd4','Bd7','Nc3','Be6','O-O']
        ],
        breyer: [
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','d6','c3','Nb8'],
            ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7','Re1','b5','Bb3','O-O','c3','d5']
        ],
        lowenthal: [
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e5','Nb5','d6','c4','Nf6','N1c3','a6','Na3','Be6'],
            ['e4','c5','Nf3','Nc6','d4','cxd4','Nxd4','e5','Nb5','a6','N5c3','Nf6','Be2','Be7','O-O','O-O']
        ],
        frenchexchange: [
            ['e4','e6','d4','d5','exd5','exd5','Nf3','Nf6','Bd3','Be7','O-O','O-O','c3','c5'],
            ['e4','e6','d4','d5','exd5','Qxd5','Nc3','Qa5','Nf3','c6','Bd3','Nf6','O-O','Be7']
        ],
        frenchtarrasch: [
            ['e4','e6','d4','d5','Nd2','c5','exd5','exd5','Ngf3','Nc6','Bb5','Bd6','O-O','Nge7'],
            ['e4','e6','d4','d5','Nd2','Nf6','e5','Nfd7','Bd3','c5','c3','Nc6','Ne2','cxd4','cxd4','f6']
        ],
        frenchmac: [
            ['e4','e6','d4','d5','Nc3','Bb4','e5','c5','a3','Bxc3+','bxc3','Ne7','Nf3','Qa5','Bd2','Nbc6'],
            ['e4','e6','d4','d5','Nc3','Bb4','e5','b6','a3','Bxc3+','bxc3','Qd7','Nf3','Ba6']
        ],
        caroclassic: [
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Bf5','Ng3','Bg6','h4','h6','Nf3','Nd7'],
            ['e4','c6','d4','d5','Nc3','dxe4','Nxe4','Nf6','Nxf6+','exf6','Nf3','Bd6']
        ],
        pircclassic: [
            ['e4','d6','d4','Nf6','Nc3','g6','Nf3','Bg7','Be2','O-O','O-O','Nc6','h3','e5'],
            ['e4','d6','d4','Nf6','Nc3','g6','Nf3','Bg7','Be2','c6','O-O','b5','e5','Nd5']
        ],
        modernclassic: [
            ['e4','g6','d4','Bg7','Nc3','d6','f4','Nf6','Nf3','O-O','Be2','c5'],
            ['e4','g6','d4','Bg7','Nc3','d6','f4','a6','Nf3','b5','Bd3','Bb7','O-O','Nd7']
        ],
        kidclassic: [
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','e5','O-O','Nc6'],
            ['d4','Nf6','c4','g6','Nc3','Bg7','e4','d6','Nf3','O-O','Be2','Nbd7','O-O','e5','d5','Nh5']
        ],
        grunfeldclassic: [
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nb6','Nf3','Bg7','Be2','O-O','O-O','Nc6'],
            ['d4','Nf6','c4','g6','Nc3','d5','cxd5','Nxd5','e4','Nxc3','bxc3','Bg7','Be3','O-O','Qd2','c5']
        ],
        dutchclassic: [
            ['d4','f5','c4','Nf6','Nc3','e6','Nf3','Be7','e3','O-O','Bd3','d6'],
            ['d4','f5','c4','Nf6','Nc3','e6','Nf3','Be7','e3','b6','Bd3','Bb7','O-O','d5']
        ],
        englishrev: [
            ['c4','e5','Nc3','Nf6','g3','d5','cxd5','Nxd5','Bg2','Be6','Nf3','Nc6','O-O','Be7'],
            ['c4','e5','Nc3','Nc6','g3','g6','Bg2','Bg7','e3','Nge7','Nge2','d6','O-O','O-O']
        ],
        catalanopen: [
            ['d4','Nf6','c4','e6','g3','d5','Bg2','dxc4','Qa4+','Nc6','Qxc4','Bd7','Nf3','Be7','O-O','O-O'],
            ['d4','Nf6','c4','e6','g3','d5','Bg2','dxc4','Nf3','c5','O-O','Nc6','Qa4','Bd7','Qxc4','b6']
        ],
        jobava: [
            ['d4','d5','Nc3','Nf6','Bf4','e6','e3','c5','Nf3','Nc6','Be2','Bd6','Bxd6','Qxd6','O-O','O-O'],
            ['d4','d5','Nc3','Nf6','Bf4','Bf5','f3','e6','e4','dxe4','fxe4','Nxe4','Nxe4','Bxe4']
        ],
        moscow: [
            ['e4','c5','Nf3','d6','Bb5+','Nd7','O-O','Ngf6','Re1','a6','Bf1','e6','c3','Be7'],
            ['e4','c5','Nf3','d6','Bb5+','Nd7','d4','cxd4','Qxd4','Ngf6','Nc3','a6','Bxd7+','Bxd7','Bg5','e6']
        ],
        qgdexchange: [
            ['d4','d5','c4','e6','Nc3','Nf6','cxd5','exd5','Bg5','Be7','e3','O-O','Bd3','h6','Bh4','c6'],
            ['d4','d5','c4','e6','Nc3','Nf6','cxd5','exd5','Nf3','c6','Bf4','Bd6','Bxd6','Qxd6','e3','O-O']
        ],
        // ── новые дебюты от агентусов ──
        allgaier: [
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','h6','Nxf7','Kxf7','Qxg4','Nf6','Qxf4','Bd6','Qxd6','cxd6'],
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','h6','Nxf7','Kxf7','Qxg4','Qxh4+','Qxh4','Nf6','d4','Bd6'],
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','Qe7','Nxf7','Qxf7','Qxg4','Nf6','Qxf4','d6','Nc3','Nc6'],
            ['e4','e5','f4','exf4','Nf3','g5','h4','g4','Ng5','Qxg5','hxg5','h6','gxh6','Rxh6','d4','Nc6','Bxf4','d5']
        ],
        engdef: [
            ['d4','e6','c4','b6','Nc3','Bb7','e4','Bb4','Bd3','f5','Qh5+','g6','Qe2','Nf6','exf5','gxf5','Nf3','O-O','O-O'],
            ['d4','e6','c4','b6','Nc3','Bb7','a3','Nf6','e4','d5','cxd5','exd5','e5','Ne4','Bd3','Nxc3','bxc3','Be7','Nf3','O-O'],
            ['Nf3','e6','c4','b6','g3','Bb7','Bg2','Nf6','O-O','Be7','Nc3','O-O','d4','d5','cxd5','Nxd5','Nxd5','Bxd5','Qc2','c5']
        ],
        damiano: [
            ['e4','e5','Nf3','f6','Nxe5','fxe5','Qh5+','g6','Qxe5+','Qe7','Qxh8','Nf6','Bc4','d6','O-O','Nbd7','d3','Kd8','Nc3','h6'],
            ['e4','e5','Nf3','f6','Nxe5','fxe5','Qh5+','g6','Qxe5+','Qe7','Qxh8','Nf6','Bc4','d6','O-O','Nbd7','d3','h6','Nc3','g5'],
            ['e4','e5','Nf3','f6','Nxe5','fxe5','Qh5+','Ke7','Qxe5+','Kf7','Bc4+','d5','Bxd5+','Kg6','Qg3+','Kh6','d4+','g5','h4','Kh5']
        ]
    };

    // openingKey -> { fenKey -> {uci, name, cat, depth} }
    let bookMaps = null;

    function ensureBook() {
        if (bookMaps) return bookMaps;
        if (typeof Chess === 'undefined') return null;
        bookMaps = {};
        for (const key of Object.keys(OPENING_LINES)) {
            const meta = OPENING_META[key];
            const map = bookMaps[key] = {};
            for (const line of OPENING_LINES[key]) {
                // запись для позиций, где ход цвета дебюта:
                const g2 = new Chess();
                let depth = 0;
                for (const san of line) {
                    depth++;
                    let mv = null;
                    if (g2.turn() === meta.color) {
                        // ключ: доска+очередь+рокировки, БЕЗ поля взятия на проходе —
                        // chess.com и chess.js записывают его по-разному после двойных ходов пешек
                        const fenKey = g2.fen().split(' ').slice(0, 3).join(' ');
                        try { mv = g2.move(san, { sloppy: true }); } catch (e) { mv = null; }
                        if (!mv) break;
                        const uci = mv.from + mv.to + (mv.promotion || '');
                        if (!map[fenKey]) map[fenKey] = { uci, name: meta.name, cat: meta.cat, depth };
                    } else {
                        try { mv = g2.move(san, { sloppy: true }); } catch (e) { mv = null; }
                        if (!mv) break;
                    }
                }
            }
        }
        return bookMaps;
    }

    const START_KEY = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq';
    const STYLE_PREF = {
        aggressive: ['aggressive', 'trap', 'classic', 'positional', 'mate'],
        defensive: ['positional', 'classic', 'trap', 'aggressive', 'mate'],
        gambit: ['trap', 'aggressive', 'mate', 'classic', 'positional'],
        positional: ['positional', 'classic', 'aggressive', 'trap', 'mate'],
        balanced: ['classic', 'positional', 'aggressive', 'trap', 'mate'],
        sharp: ['mate', 'trap', 'aggressive', 'classic', 'positional'],
        solid: ['positional', 'classic', 'trap', 'aggressive', 'mate'],
        human: ['classic', 'positional', 'aggressive', 'trap', 'mate'],
        hunter: ['trap', 'mate', 'aggressive', 'classic', 'positional'],
        brilliant: ['mate', 'trap', 'aggressive', 'classic', 'positional']
    };

    // на старте: подсветить оба первых хода и подписать по одному дебюту под стиль
    function pickStartBook(maps, key, uci) {
        const pref = STYLE_PREF[engineStyle] || STYLE_PREF.balanced;
        let best = null;
        for (const k of Object.keys(maps)) {
            const e = maps[k][key];
            if (!e || e.uci !== uci) continue;
            if (!best || pref.indexOf(e.cat) < pref.indexOf(best.cat)) best = e;
        }
        return best;
    }

    function startSuggestion(maps, key) {
        if (key !== START_KEY) return null;
        const e4 = pickStartBook(maps, key, 'e2e4');
        const d4 = pickStartBook(maps, key, 'd2d4');
        if (!e4 && !d4) return null;
        if (!e4 || !d4) {
            const only = e4 || d4;
            return { uci: only.uci, name: only.name, cat: only.cat, depth: 1 };
        }
        return {
            uci: e4.uci,
            ucis: ['e2e4', 'd2d4'],
            name: `e4: ${e4.name} · d4: ${d4.name}`,
            cat: e4.cat,
            depth: 1
        };
    }

    function getBookMove(fen) {
        if (openingChoice === 'none') return null;
        const maps = ensureBook();
        if (!maps) return null;
        // ключ без ep-поля — см. комментарий в ensureBook
        const key = fen.split(' ').slice(0, 3).join(' ');
        if (openingChoice === 'auto') {
            // стартовая позиция: сразу e4 и d4, без случайности
            const start = startSuggestion(maps, key);
            if (start) return start;
            // автовыбор: перебираем все книги и берём самый глубокий книжный ход
            // (глубже = дальше в теории, значит «стратегичнее» для текущей позиции)
            // при равной глубине — приоритет категории под выбранный стиль
            const pref = STYLE_PREF[engineStyle] || STYLE_PREF.balanced;
            let best = null;
            for (const k of Object.keys(maps)) {
                const e = maps[k][key];
                if (!e) continue;
                if (!best) { best = e; continue; }
                if (e.depth > best.depth) { best = e; continue; }
                if (e.depth === best.depth && pref.indexOf(e.cat) < pref.indexOf(best.cat)) best = e;
            }
            return best;
        }
        const e = maps[openingChoice] && maps[openingChoice][key];
        return e || null;
    }

    // все дебюты, которые имеют ход в этой позиции (без выбора по стилю)
    function getAllBookMoves(fen) {
        if (openingChoice === 'none') return [];
        const maps = ensureBook();
        if (!maps) return [];
        const key = fen.split(' ').slice(0, 3).join(' ');
        const byUci = new Map();
        for (const k of Object.keys(maps)) {
            const e = maps[k][key];
            if (!e) continue;
            if (!byUci.has(e.uci)) byUci.set(e.uci, { uci: e.uci, names: [], cat: e.cat });
            const rec = byUci.get(e.uci);
            if (rec.names.indexOf(e.name) < 0) rec.names.push(e.name);
        }
        return Array.from(byUci.values());
    }

    function isCaptureUci(move, fen) {
        const map = parseFenToBoard(fen);
        return !!map[move.slice(2, 4)];
    }

    const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    function materialBalance(fen) {
        const map = parseFenToBoard(fen || '');
        let balance = 0;
        for (const sq in map) {
            const p = map[sq];
            if (!p) continue;
            const v = PIECE_VALUE[p.toLowerCase()] || 0;
            balance += (p === p.toUpperCase()) ? v : -v;
        }
        return balance; // >0 — у белых перевес, <0 — у чёрных
    }
    // чекер материала: считает фигуры обеих сторон и определяет, хватает ли материала на мат
    function sideMaterialReport(fen, color) {
        const map = parseFenToBoard(fen || '');
        const white = color === 'w';
        const c = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
        for (const sq in map) {
            const p = map[sq];
            if (!p) continue;
            if ((p === p.toUpperCase()) !== white) continue;
            const k = p.toLowerCase();
            if (k in c) c[k]++;
        }
        const value = c.p * 100 + c.n * 320 + c.b * 330 + c.r * 500 + c.q * 900;
        const minors = c.n + c.b;
        const nonKing = c.p + minors + c.r + c.q;
        // классическая недостаточность: один конь/слон или только король
        const insufficient = nonKing === 0 || (nonKing === 1 && minors === 1 && c.p === 0);
        // K+Q / K+R против голого короля или одной лёгкой фигуры — уже матовая сеть
        const simpleMate = (c.q > 0 || c.r > 0) && c.p === 0 && minors <= 1;
        return { counts: c, value, insufficient, simpleMate };
    }
    function materialReport(fen) {
        const w = sideMaterialReport(fen, 'w');
        const b = sideMaterialReport(fen, 'b');
        return { w, b, balance: w.value - b.value };
    }
    function capturedValue(fen, uci) {
        const map = parseFenToBoard(fen || '');
        const p = map[(uci || '').slice(2, 4)];
        return p ? (PIECE_VALUE[p.toLowerCase()] || 0) : 0;
    }
    function moveGivesCheck(fen, uci) {
        if (!fen || !uci || typeof Chess === 'undefined') return false;
        try {
            const g = new Chess(fen);
            const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
            return !!m && g.in_check();
        } catch (e) { return false; }
    }

    // ход приводит ровно к пату (не мату): у соперника нет ходов и нет шаха
    function leadsToStalemate(fen, uci) {
        if (!fen || !uci || typeof Chess === 'undefined') return false;
        try {
            const g = new Chess(fen);
            const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
            if (!mv) return false;
            return g.in_stalemate();
        } catch (e) {
            return false;
        }
    }

    function findKingSquare(fen, color) {
        const map = parseFenToBoard(fen);
        const target = color === 'w' ? 'K' : 'k';
        for (const sq in map) if (map[sq] === target) return sq;
        return null;
    }

    // красное кольцо на короле, которому 100% мат; жёлтое — если просто шах
    function updateKingMark(fen, ev) {
        kingMark = null;
        if (!featKing || !fen) return;
        const side = fen.split(' ')[1];
        const other = side === 'w' ? 'b' : 'w';
        let doomed = null;
        if (ev && ev.isMate) {
            if (ev.mateIn > 0) doomed = other;        // мат ставим мы
            else if (ev.mateIn < 0) doomed = side;    // мат ставят нам
        }
        if (doomed) {
            const sq = findKingSquare(fen, doomed);
            if (sq) { kingMark = { sq, cls: 'hl-king-lost' }; return; }
        }
        if (typeof Chess !== 'undefined') {
            try {
                const g = new Chess(fen);
                if (g.in_check()) {
                    const sq = findKingSquare(fen, side);
                    if (sq) kingMark = { sq, cls: 'hl-king-check' };
                }
            } catch (e) {}
        }
    }

    // если движок уже считал ровно эту позицию — берём его оценку, иначе только шах
    function refreshKingMark(fen) {
        if (!fen) { kingMark = null; return; }
        const key = fen.split(' ').slice(0, 3).join(' ');
        updateKingMark(fen, (lastEngineEval && lastEngineFen === key) ? lastEngineEval : null);
    }

    // все ходы, которые СРАЗУ дают пат (у соперника нет ходов и нет шаха)
    function findStalemateMoves(fen) {
        if (!featStale || !fen || typeof Chess === 'undefined') return [];
        const out = [];
        try {
            const g = new Chess(fen);
            for (const mv of g.moves({ verbose: true })) {
                const g2 = new Chess(fen);
                const made = g2.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
                if (!made) continue;
                if (g2.in_stalemate()) {
                    const uci = mv.from + mv.to + (mv.promotion || '');
                    if (!out.includes(uci)) out.push(uci);
                }
            }
        } catch (e) {}
        return out;
    }

    function updateStaleRadar(fen) {
        staleRadarFen = fen || '';
        staleRadarMoves = findStalemateMoves(fen);
        return staleRadarMoves.length;
    }

    function staleSuffix(fen, shownMoves = []) {
        if (!featStale || !fen || staleRadarFen !== fen) return '';
        const extra = staleRadarMoves.filter(m => !shownMoves.includes(m));
        if (!extra.length) return '';
        return ` · ПАТ: ${extra.length}`;
    }

    // ── оценка ходов: Best / Great / Brilliant / Blunder ─────────
    function fenKeyOf(fen) {
        return (fen || '').split(' ').slice(0, 3).join(' ');
    }

    function evalToCp(ev) {
        if (!ev) return 0;
        if (ev.isMate) return (ev.mateIn > 0 ? 1 : -1) * (100000 - Math.abs(ev.mateIn) * 100);
        return ev.score || 0;
    }

    function sameMove(a, b) {
        return !!a && !!b && a.slice(0, 4) === b.slice(0, 4);
    }

    function evalDeltaFromLines(lines, uci) {
        if (!lines || !lines.length) return null;
        const found = lines.find(l => sameMove(l.move, uci));
        if (!found) return null;
        return evalToCp(found) - evalToCp(lines[0]);
    }

    // строгие пороги: оценка берётся из ТОГО ЖЕ поиска, что и лучший ход
    function classifyKnown(delta, isBest, isSacrifice, bestCp) {
        if (isSacrifice && delta >= -60 && bestCp > -300) return 'brilliant';
        if (isBest) return 'best';
        if (delta >= -25) return 'great';
        if (delta >= -60) return 'good';
        if (delta >= -120) return 'inaccuracy';
        if (delta >= -250) return 'mistake';
        return 'blunder';
    }

    // ход вне топ-5: оценка после поиска шумная, поэтому пороги мягче
    function classifyUnknown(delta, isSacrifice, bestCp) {
        if (isSacrifice && delta >= -60 && bestCp > -300) return 'brilliant';
        if (delta >= -80) return 'good';
        if (delta >= -180) return 'inaccuracy';
        if (delta >= -350) return 'mistake';
        return 'blunder';
    }

    function kindForKnownMove(lines, uci) {
        if (!lines || !lines.length) return 'good';
        if (sameMove(lines[0].move, uci)) return 'best';
        const delta = evalDeltaFromLines(lines, uci);
        if (delta === null) return 'good';
        return classifyKnown(delta, false, false, evalToCp(lines[0]));
    }

    // какой ход только что сыгран: сравниваем доску до и после
    function detectPlayedMove(prevFen, fen) {
        if (!prevFen || !fen) return null;
        try {
            const a = parseFenToBoard(prevFen);
            const b = parseFenToBoard(fen);
            const prevTurn = prevFen.split(' ')[1];
            const own = ch => prevTurn === 'w'
                ? !!ch && ch === ch.toUpperCase()
                : !!ch && ch === ch.toLowerCase();
            const changed = [];
            const all = new Set([...Object.keys(a), ...Object.keys(b)]);
            all.forEach(sq => { if ((a[sq] || '') !== (b[sq] || '')) changed.push(sq); });

            const fromCandidates = changed.filter(sq => own(a[sq]) && !own(b[sq]));
            const toCandidates = changed.filter(sq => own(b[sq]) && a[sq] !== b[sq]);
            if (!fromCandidates.length || !toCandidates.length) return null;

            let to = toCandidates[0];
            if (toCandidates.length > 1) {
                const king = prevTurn === 'w' ? 'K' : 'k';
                to = toCandidates.find(sq => b[sq] === king) || to;
            }
            const king = prevTurn === 'w' ? 'K' : 'k';
            const from = fromCandidates.find(sq => sq !== to && a[sq] === king)
                || fromCandidates.find(sq => sq !== to);
            if (!from) return null;

            let promo = '';
            const pawn = prevTurn === 'w' ? 'P' : 'p';
            if (a[from] === pawn && b[to] && b[to].toLowerCase() !== 'p') {
                promo = b[to].toLowerCase();
            }
            return { from, to, uci: from + to + promo };
        } catch (e) {
            return null;
        }
    }

    function computeNextCheckSqs(fen, ucis) {
        if (!featNextCheck || !fen || typeof Chess === 'undefined') return [];
        const out = [];
        for (const uci of ucis) {
            try {
                const g = new Chess(fen);
                const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
                if (!mv || !g.in_check()) continue;
                const sq = findKingSquare(g.fen(), g.turn());
                if (sq && !out.includes(sq)) out.push(sq);
            } catch (e) {}
        }
        return out;
    }
    // ── КОНЕЦ ДОБАВЛЕНИЯ v44.1 (часть 1) ──────────────────────────

    const PIECE_VALUES = { p: 1, n: 3.05, b: 3.33, r: 5.63, q: 9.5, k: 0 };

    const FAST_TRAP_DATABASE = {
        'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -': 'c6d4',
        'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': 'c4g8',
        'r1bqkb1r/ppp2ppp/2np1n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq -': 'f3e5',
        'r1bqk2r/pppp1ppp/2n2n2/4p3/1b2P3/2NP1N2/PPP2PPP/R1BQKB1R w KQkq -': 'f3e5',
        'rnbqk2r/ppp1bppp/4pn2/3p4/3PP3/2N2N2/PPP2PPP/R1BQKB1R w KQkq -': 'e4e5',
        'r1bqkb1r/pppp1ppp/2n5/4P3/1b6/2N2N2/PPP1PPPP/R1BQKB1R b KQkq -': 'g4e5'
    };

    const hideDefaultHighlightStyle = document.createElement('style');
    hideDefaultHighlightStyle.textContent = `
        chess-board .highlight, wc-chess-board .highlight {
            display: none !important;
            opacity: 0 !important;
        }
    `;
    (document.head || document.documentElement).appendChild(hideDefaultHighlightStyle);

    const overlayHost = document.createElement('div');
    overlayHost.id = 'app-root-' + Math.random().toString(36).substring(2, 9);
    overlayHost.dataset.theme = uiTheme;
    document.documentElement.appendChild(overlayHost);

    const shadow = overlayHost.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = `
        .status-box {
            position: fixed; bottom: 24px; right: 24px; padding: 12px 20px;
            background: rgba(16, 18, 24, 0.85);
            color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            font-size: 15px; font-weight: 600; letter-spacing: 0.5px;
            border-radius: 12px; z-index: 999999; pointer-events: none;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            transition: opacity 0.2s ease, transform 0.2s ease;
            display: flex; align-items: center; gap: 10px;
        }

        .piece-icon { font-size: 24px; line-height: 1; filter: drop-shadow(0 0 6px rgba(255,255,255,0.4)); }
        .move-text { font-weight: 500; font-size: 15px; color: #94a3b8; margin-left: 6px; }
        .arrow-sep { color: #475569; margin: 0 4px; font-weight: bold; }

        .highlight-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9998; }

        .hl-sq {
            position: absolute; width: 12.5%; height: 12.5%;
            box-sizing: border-box; border-radius: 6px;
            transition: all 0.2s ease;
        }

        .hl-std-from { border: 2px solid rgba(255, 255, 255, 0.6); background: rgba(255, 255, 255, 0.1); }
        .hl-std-to { border: 3px solid rgba(255, 255, 255, 0.9); background: rgba(255, 255, 255, 0.2); box-shadow: 0 0 12px rgba(255, 255, 255, 0.3); }

        .hl-brilliant-from { border: 2px solid rgba(0, 220, 255, 0.7); background: rgba(0, 220, 255, 0.1); }
        .hl-brilliant-to { border: 3px solid rgba(0, 220, 255, 1); background: rgba(0, 220, 255, 0.2); box-shadow: 0 0 12px rgba(0, 220, 255, 0.4); }

        .hl-trap-from { border: 2px solid rgba(255, 170, 0, 0.7); background: rgba(255, 170, 0, 0.1); }
        .hl-trap-to { border: 3px solid rgba(255, 170, 0, 1); background: rgba(255, 170, 0, 0.2); box-shadow: 0 0 12px rgba(255, 170, 0, 0.4); }

        .hl-stale-from { border: 2px solid rgba(255, 60, 60, 0.8); background: rgba(255, 0, 0, 0.12); }
        .hl-stale-to { border: 3px solid rgba(255, 40, 40, 1); background: rgba(255, 0, 0, 0.22); box-shadow: 0 0 12px rgba(255, 40, 40, 0.5); }

        @keyframes caKingPulse {
            0%, 100% { box-shadow: 0 0 6px 2px rgba(255, 40, 40, 0.85), inset 0 0 6px rgba(255, 40, 40, 0.45); }
            50% { box-shadow: 0 0 20px 7px rgba(255, 40, 40, 0.45), inset 0 0 12px rgba(255, 40, 40, 0.25); }
        }
        .hl-king-lost { border: 3px solid rgba(255, 40, 40, 0.95); border-radius: 8px; animation: caKingPulse 1.1s ease-in-out infinite; }
        .hl-king-check { border: 3px solid rgba(255, 200, 0, 0.95); border-radius: 8px; box-shadow: 0 0 14px rgba(255, 200, 0, 0.55); }

        @keyframes caStaleRadar {
            0%, 100% { opacity: 0.55; }
            50% { opacity: 1; }
        }
        .hl-radar-from { border: 2px dashed rgba(255, 90, 90, 0.85); background: rgba(255, 0, 0, 0.06); }
        .hl-radar-to { border: 3px solid rgba(255, 70, 70, 0.95); background: rgba(255, 0, 0, 0.15); box-shadow: 0 0 10px rgba(255, 50, 50, 0.45); animation: caStaleRadar 1.4s ease-in-out infinite; }
        .hl-radar-badge {
            position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
            width: 22px; height: 22px; border-radius: 50%; background: #ff4d4d; color: #000;
            font: 900 13px Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            box-shadow: 0 2px 6px rgba(0,0,0,0.5); z-index: 10000;
        }

        .quality-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 10001; }

        .hl-qbadge {
            position: absolute; top: -7px; right: -7px;
            min-width: 24px; height: 24px; padding: 0 3px; box-sizing: border-box;
            border-radius: 12px; display: flex; align-items: center; justify-content: center;
            font: 900 13px/1 Arial, sans-serif; color: #0b0f14;
            border: 2px solid rgba(0, 0, 0, 0.35);
            box-shadow: 0 3px 10px rgba(0, 0, 0, 0.65);
            z-index: 10002; white-space: nowrap;
        }
        .hl-qbadge.q-brilliant { background: #22d3ee; }
        .hl-qbadge.q-great { background: #58a6ff; }
        .hl-qbadge.q-best { background: #7ee787; }
        .hl-qbadge.q-good { background: #9ece6a; }
        .hl-qbadge.q-book { background: #f0a35e; font-size: 14px; }
        .hl-qbadge.q-inaccuracy { background: #f2cc60; }
        .hl-qbadge.q-mistake { background: #ff9e64; }
        .hl-qbadge.q-blunder { background: #ff5c5c; }
        .hl-qbadge.q-check { background: #3fb950; color: #04120a; }

        .hl-check-next { border: 3px solid rgba(70, 255, 130, 0.95); border-radius: 8px; background: rgba(0, 255, 100, 0.12); box-shadow: 0 0 14px rgba(0, 255, 100, 0.5); }

        /* ── карточка оценки и статистики ─────────────────────── */
        .insight-card {
            position: fixed; left: 24px; bottom: 24px; width: 232px;
            padding: 10px 12px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.85); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            border-radius: 12px; z-index: 999999; pointer-events: none;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            display: none; flex-direction: column; gap: 5px;
        }
        .insight-card.visible { display: flex; }
        .insight-head { display: flex; align-items: baseline; justify-content: space-between; }
        .insight-sub { font-size: 10px; letter-spacing: 1px; text-transform: uppercase; color: #64748b; font-weight: 700; }
        .insight-eval { font-size: 16px; font-weight: 800; letter-spacing: 0.5px; }
        .insight-graph { width: 100%; height: 40px; display: block; }
        .insight-stats { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; color: #64748b; }
        .insight-stats .q { color: #cbd5e1; }
        .insight-stats .q i { font-style: normal; font-weight: 800; }

        .insight-extra { display: flex; flex-wrap: wrap; gap: 5px 10px; font-size: 10px; color: #94a3b8; }
        .insight-extra span { white-space: nowrap; }
        .insight-movelog { display: flex; flex-wrap: wrap; gap: 3px; max-height: 40px; overflow: hidden; }
        .ml-chip { display: inline-flex; align-items: center; gap: 3px; padding: 1px 5px; border-radius: 6px; background: rgba(255,255,255,0.06); font-size: 10px; font-weight: 700; }
        .coord-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9997; }
        .coord {
            position: absolute; font: 800 11px/1 Arial, sans-serif;
            color: rgba(255,255,255,0.65); text-shadow: 0 1px 3px #000, 0 0 6px #000;
        }
        .coord-rank { left: 3px; transform: translateY(-50%); }
        .coord-file { bottom: 2px; transform: translateX(-50%); }

        /* ── баннер «зевок» ───────────────────────────────────── */
        .alert-banner {
            position: fixed; top: 11%; left: 50%;
            transform: translate(-50%, -12px) scale(0.95);
            display: flex; flex-direction: column; align-items: center; gap: 2px;
            padding: 10px 24px; border-radius: 12px;
            background: rgba(16, 18, 24, 0.92);
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            font-size: 15px; font-weight: 800; letter-spacing: 1px;
            border: 1px solid rgba(255, 255, 255, 0.15);
            opacity: 0; pointer-events: none; z-index: 1000002;
            transition: opacity 0.18s ease, transform 0.18s ease;
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        }
        .alert-banner.show { opacity: 1; transform: translate(-50%, 0) scale(1); }
        .alert-sub { font-size: 11px; font-weight: 600; letter-spacing: 0.5px; color: #94a3b8; text-transform: none; }

        /* ── лента прогноза партии (F1) ───────────────────────── */
        .future-ribbon {
            position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
            max-width: min(72vw, 760px); padding: 9px 12px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.88); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            border-radius: 12px; z-index: 1000000; pointer-events: none;
            border: 1px solid rgba(0, 220, 255, 0.25);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08);
            display: none; flex-direction: column; gap: 6px;
        }
        .future-ribbon.visible { display: flex; }
        .fr-title { font-size: 10px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase; color: #00d4ff; }
        .fr-moves { display: flex; flex-wrap: wrap; gap: 5px; max-height: 30vh; overflow-y: auto; padding-right: 2px; }
        .fr-moves::-webkit-scrollbar { width: 5px; }
        .fr-moves::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .fr-chip {
            display: inline-flex; align-items: center; gap: 5px;
            padding: 3px 8px 3px 3px; border-radius: 8px;
            background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.08);
            font-size: 12px; font-weight: 600; color: #cbd5e1; white-space: nowrap;
        }
        .fr-chip b {
            display: inline-flex; align-items: center; justify-content: center;
            min-width: 19px; height: 19px; padding: 0 3px; box-sizing: border-box;
            border-radius: 6px; font-size: 11px; font-weight: 900; color: #0b0f14;
        }
        .fr-chip.future { display: none; }
        .fr-chip.current { border-color: rgba(0, 220, 255, 0.7); background: rgba(0, 220, 255, 0.14); }
        .fr-end { font-size: 11px; font-weight: 700; letter-spacing: 0.5px; color: #fbbf24; }

        /* ── весёлые эффекты ──────────────────────────────────── */
        .confetti-canvas { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 1000003; }

        .mood-chip {
            position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
            display: none; align-items: center; gap: 8px; padding: 7px 16px;
            background: rgba(16, 18, 24, 0.85); border-radius: 999px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif; z-index: 999999; pointer-events: none;
        }
        .mood-chip.visible { display: flex; }
        .mood-emoji { font-size: 22px; line-height: 1; }
        .mood-word { font-size: 12px; font-weight: 800; letter-spacing: 1px; color: #cbd5e1; }

        .chat-bubble {
            position: fixed; top: 18px; left: 24px; max-width: 280px;
            padding: 9px 14px; border-radius: 14px 14px 14px 4px;
            background: rgba(16, 18, 24, 0.92); color: #e2e8f0;
            border: 1px solid rgba(0, 220, 255, 0.3);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif; font-size: 13px; font-weight: 600;
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
            opacity: 0; transform: translateY(-8px); transition: opacity 0.2s ease, transform 0.2s ease;
            z-index: 1000002; pointer-events: none;
        }
        .chat-bubble.show { opacity: 1; transform: translateY(0); }
        .chat-bubble .cb-tag { display: block; font-size: 9px; letter-spacing: 1.5px; text-transform: uppercase; color: #00d4ff; margin-bottom: 2px; }

        .fx-flash { position: fixed; inset: 0; pointer-events: none; z-index: 1000004; opacity: 0; transition: opacity 0.5s ease; }
        .fx-flash.show { opacity: 1; transition: opacity 0.05s ease; }

        @keyframes caShake {
            0%, 100% { transform: translateX(0); }
            20% { transform: translateX(-6px); }
            40% { transform: translateX(6px); }
            60% { transform: translateX(-4px); }
            80% { transform: translateX(4px); }
        }
        .ca-shake { animation: caShake 0.4s ease; }
        .mood-chip.ca-shake { animation: caShake 0.4s ease; }

        /* ── радар пешек соперника ────────────────────────────── */
        .pawn-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9999; }
        .pawn-sq { position: absolute; width: 12.5%; height: 12.5%; box-sizing: border-box; }
        .pawn-danger {
            border: 3px solid rgba(255, 70, 70, 0.95); border-radius: 8px;
            background: rgba(255, 0, 0, 0.14); animation: caStaleRadar 1.2s ease-in-out infinite;
        }
        .pawn-dot { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); border-radius: 50%; }
        .pawn-cap .pawn-dot { width: 12px; height: 12px; background: rgba(255, 170, 0, 0.85); box-shadow: 0 0 8px rgba(255, 170, 0, 0.6); }
        .pawn-push .pawn-dot { width: 8px; height: 8px; background: rgba(120, 160, 255, 0.5); }
        .pawn-badge {
            position: absolute; top: -7px; right: -7px; min-width: 22px; height: 22px; padding: 0 3px;
            box-sizing: border-box; border-radius: 11px; background: #ff5c5c; color: #0b0f14;
            font: 900 14px/1 Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            border: 2px solid rgba(0, 0, 0, 0.35); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
        }
        .hang-sq {
            border: 3px solid rgba(232, 121, 249, 0.95); border-radius: 8px;
            background: rgba(232, 121, 249, 0.14); animation: caStaleRadar 1.2s ease-in-out infinite;
        }
        .hang-badge {
            position: absolute; top: -7px; right: -7px; min-width: 22px; height: 22px;
            box-sizing: border-box; border-radius: 11px; background: #e879f9; color: #1a041a;
            font: 900 14px/1 Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            border: 2px solid rgba(0, 0, 0, 0.35); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
        }
        .gift-sq {
            border: 3px solid rgba(0, 255, 136, 0.95); border-radius: 8px;
            background: rgba(0, 255, 136, 0.14); animation: caStaleRadar 1.2s ease-in-out infinite;
        }
        .gift-badge {
            position: absolute; top: -7px; right: -7px; min-width: 22px; height: 22px;
            box-sizing: border-box; border-radius: 11px; background: #00ff88; color: #04120a;
            font: 900 14px/1 Arial, sans-serif; display: flex; align-items: center; justify-content: center;
            border: 2px solid rgba(0, 0, 0, 0.35); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.6);
        }
        .book-ribbon {
            position: fixed; top: 6px; left: 50%; transform: translateX(-50%);
            max-width: min(72vw, 760px); padding: 9px 12px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.88); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
            border-radius: 12px; z-index: 999999; pointer-events: none;
            border: 1px solid rgba(240, 163, 94, 0.35);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
            display: none; flex-direction: column; gap: 6px;
        }
        .book-ribbon.visible { display: flex; }
        .book-ribbon .fr-title { color: #f0a35e; }
        .book-ribbon .fr-group { border-top: 1px solid rgba(255,255,255,0.08); padding-top: 5px; }
        .book-ribbon .fr-group:first-of-type { border-top: none; padding-top: 0; }
        .book-ribbon .fr-group > b { font-size: 11px; color: #e2e8f0; }
        .reply-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; z-index: 9999; }
        .hl-qbadge.q-only { background: #fbbf24; color: #1a1204; }

        /* ── счётчик форсированного мата ──────────────────────── */
        .mate-counter {
            position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
            display: none; align-items: center; gap: 10px; padding: 8px 18px;
            background: rgba(16, 18, 24, 0.92); border-radius: 12px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif; z-index: 1000005; pointer-events: none;
        }
        .mate-counter.visible { display: flex; }
        .mate-counter.win { border-color: rgba(0, 255, 136, 0.5); }
        .mate-counter.lose { border-color: rgba(255, 77, 77, 0.6); }
        .mate-num { font-size: 26px; font-weight: 900; line-height: 1; letter-spacing: -1px; }
        .mate-counter.win .mate-num { color: #00ff88; text-shadow: 0 0 14px rgba(0,255,136,0.5); }
        .mate-counter.lose .mate-num { color: #ff5c5c; text-shadow: 0 0 14px rgba(255,92,92,0.5); }
        .mate-txt { display: flex; flex-direction: column; }
        .mate-title { font-size: 13px; font-weight: 800; letter-spacing: 0.5px; }
        .mate-counter.win .mate-title { color: #00ff88; }
        .mate-counter.lose .mate-title { color: #ff5c5c; }
        .mate-sub { font-size: 10px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; color: #64748b; }
    `;
    shadow.appendChild(styleEl);

    // ── ДОБАВЛЕНО v44.1 (часть 2): меню выбора стиля и дебюта ────
    // стиль — в духе существующего статус-бокса, ничего не перекрашиваем
    const menuStyleEl = document.createElement('style');
    menuStyleEl.textContent = `
        .gear-btn {
            position: fixed; bottom: 84px; right: 24px;
            width: 34px; height: 34px; border-radius: 50%;
            background: rgba(16, 18, 24, 0.85); color: #94a3b8;
            display: flex; align-items: center; justify-content: center;
            font-size: 18px; cursor: pointer; z-index: 1000000;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            transition: transform 0.25s ease, color 0.2s ease;
            user-select: none;
        }
        .gear-btn:hover { color: #e2e8f0; transform: rotate(45deg); }
        .gear-btn.open { color: #00ff88; transform: rotate(45deg); }

        .menu-panel {
            position: fixed; bottom: 128px; right: 24px; width: 280px;
            background: rgba(16, 18, 24, 0.92); color: #e2e8f0;
            font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
            border-radius: 12px; z-index: 1000001; padding: 14px 16px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
            box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.1);
            display: none; flex-direction: column; gap: 10px;
            max-height: calc(100vh - 150px); overflow-y: auto;
        }
        .menu-panel::-webkit-scrollbar { width: 6px; }
        .menu-panel::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .menu-panel.visible { display: flex; }

        .menu-title { font-size: 13px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #94a3b8; }

        .menu-row label { display: block; font-size: 11px; color: #64748b; margin-bottom: 4px; letter-spacing: 0.5px; }
        .menu-row select {
            width: 100%; padding: 6px 8px; border-radius: 8px;
            background: rgba(255, 255, 255, 0.06); color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.12);
            font-family: inherit; font-size: 13px; outline: none; cursor: pointer;
        }
        .menu-row select:focus { border-color: rgba(0, 255, 136, 0.4); }
        .engine-settings { display: flex; gap: 6px; }
        .engine-settings select, .engine-settings input {
            padding: 6px 8px; border-radius: 8px;
            background: rgba(255, 255, 255, 0.06); color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.12);
            font-family: inherit; font-size: 13px; outline: none; cursor: pointer;
        }
        .engine-settings label { font-size: 11px; color: #94a3b8; display: flex; align-items: center; gap: 5px; }
        .engine-settings input { width: 84px; cursor: text; }
        .engine-custom { display: none; flex-direction: column; gap: 5px; margin-top: 6px; }
        .engine-custom.visible { display: flex; }
        .engine-custom label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11px; color: #94a3b8; }
        .engine-custom input {
            width: 92px; padding: 5px 6px; border-radius: 7px; outline: none;
            background: rgba(255, 255, 255, 0.06); color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.12); font-family: inherit; font-size: 12px;
        }

        .menu-hint { font-size: 11px; color: #475569; line-height: 1.6; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 8px; }

        .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
        .tab {
            padding: 5px 10px; border-radius: 8px; cursor: pointer;
            font-size: 12px; color: #94a3b8; user-select: none;
            background: rgba(255, 255, 255, 0.06);
            border: 1px solid rgba(255, 255, 255, 0.12);
            transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
        }
        .tab:hover { color: #e2e8f0; border-color: rgba(255, 255, 255, 0.25); }
        .tab.active { color: #00ff88; border-color: rgba(0, 255, 136, 0.5); background: rgba(0, 255, 136, 0.1); }
        .tab-preset { flex-basis: 100%; text-align: center; font-weight: 700; letter-spacing: 0.5px; border-color: rgba(0, 220, 255, 0.3); }
        .tab-preset.active { color: #00d4ff; border-color: rgba(0, 220, 255, 0.6); background: rgba(0, 220, 255, 0.1); }

        /* ── v69: пресеты игры и меню ───────────────────────────── */
        .preset-list { display: flex; flex-direction: column; gap: 4px; max-height: 156px; overflow-y: auto; padding-right: 2px; }
        .preset-list::-webkit-scrollbar { width: 6px; }
        .preset-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .ps-item {
            display: flex; align-items: center; gap: 6px; padding: 5px 7px; border-radius: 8px;
            cursor: pointer; font-size: 12px; color: #cbd5e1; background: rgba(255,255,255,0.04);
            border: 1px solid transparent;
        }
        .ps-item:hover { background: rgba(255,255,255,0.08); }
        .ps-item.active { color: #00ff88; border-color: rgba(0,255,136,0.45); background: rgba(0,255,136,0.08); }
        .ps-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ps-tag { font-size: 9px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; }
        .ps-item.active .ps-tag { color: #00b368; }
        .ps-icon { width: 18px; flex: none; text-align: center; font-size: 11px; opacity: 0.45; cursor: pointer; }
        .ps-icon:hover { opacity: 1; color: #00ff88; }
        .ps-icon.del:hover { color: #ff6b6b; }
        .preset-add { margin-top: 4px; text-align: center; border-style: dashed; font-size: 11px; }
        .preset-quick { display: flex; gap: 6px; margin-top: 6px; }
        .preset-quick .tab { flex: 1; text-align: center; font-size: 11px; }
        .ui-controls { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 10px; }
        .ui-controls label { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 10px; color: #94a3b8; }
        .ui-controls input[type="color"] { width: 34px; height: 22px; padding: 0; border: 1px solid rgba(255,255,255,0.15); border-radius: 5px; background: none; cursor: pointer; }
        .ui-controls input[type="range"] { width: 92px; cursor: pointer; }
        .ui-controls input[type="checkbox"] { cursor: pointer; }
        .preset-modal {
            position: fixed; inset: 0; display: none; align-items: center; justify-content: center;
            background: rgba(0,0,0,0.72); z-index: 1000013; pointer-events: auto;
        }
        .preset-modal.visible { display: flex; }
        .preset-card {
            width: min(92vw, 540px); max-height: 86vh; overflow-y: auto; box-sizing: border-box;
            padding: 18px; border-radius: 14px; background: rgba(16,18,24,0.97); color: #e2e8f0;
            border: 1px solid rgba(255,255,255,0.15); box-shadow: 0 16px 48px rgba(0,0,0,0.75);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
        }
        .preset-title { font-size: 15px; font-weight: 800; margin-bottom: 4px; }
        .preset-sub { font-size: 11px; color: #94a3b8; margin-bottom: 12px; }
        .preset-section { font-size: 11px; color: #00d4ff; margin: 10px 0 6px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 7px; }
        .preset-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
        .preset-field { display: flex; flex-direction: column; gap: 3px; font-size: 10px; color: #94a3b8; }
        .preset-field input, .preset-field select {
            width: 100%; box-sizing: border-box; padding: 5px 6px; border-radius: 7px; outline: none;
            background: rgba(255,255,255,0.06); color: #e2e8f0; font-family: inherit; font-size: 12px;
            border: 1px solid rgba(255,255,255,0.12);
        }
        .preset-flags { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; }
        .preset-flags label { display: flex; align-items: center; gap: 5px; font-size: 10px; color: #cbd5e1; }
        .preset-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 14px; }
        .preset-btn {
            padding: 7px 13px; border-radius: 8px; cursor: pointer; font-size: 12px; font-weight: 700;
            color: #e2e8f0; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15);
        }
        .preset-btn.save { background: #00ff88; color: #04120a; border-color: #00ff88; }
        .preset-btn.del { background: rgba(255,77,77,0.15); color: #ff8a8a; border-color: rgba(255,77,77,0.5); }
        .preset-btn:hover { filter: brightness(1.12); }

        .opening-list { display: flex; flex-direction: column; gap: 4px; max-height: 190px; overflow-y: auto; padding-right: 2px; }
        .opening-list::-webkit-scrollbar { width: 6px; }
        .opening-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.15); border-radius: 3px; }
        .op-item {
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
            padding: 6px 9px; border-radius: 8px; cursor: pointer; font-size: 12px;
            color: #cbd5e1; background: rgba(255, 255, 255, 0.04);
            border: 1px solid transparent;
        }
        .op-item:hover { background: rgba(255, 255, 255, 0.08); }
        .op-item.active { color: #00ff88; border-color: rgba(0, 255, 136, 0.45); background: rgba(0, 255, 136, 0.08); }
        .op-badge { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; }
        .op-item.active .op-badge { color: #00b368; }

        /* ── диалог подтверждения нового раунда ─────────────────── */
        .round-modal {
            position: fixed; inset: 0; display: none;
            align-items: center; justify-content: center;
            background: rgba(0, 0, 0, 0.72); z-index: 1000012; pointer-events: auto;
        }
        .round-modal.visible { display: flex; }
        .round-card {
            width: min(92vw, 420px); padding: 22px; box-sizing: border-box;
            background: rgba(16, 18, 24, 0.96); color: #e2e8f0; text-align: center;
            border-radius: 14px; border: 1px solid rgba(255, 255, 255, 0.15);
            box-shadow: 0 16px 48px rgba(0, 0, 0, 0.75);
            font-family: 'Segoe UI', Roboto, Arial, sans-serif;
        }
        .round-title { font-size: 16px; font-weight: 800; margin-bottom: 8px; }
        .round-sub { font-size: 13px; color: #94a3b8; margin-bottom: 18px; line-height: 1.5; }
        .round-actions { display: flex; gap: 10px; justify-content: center; }
        .round-btn {
            padding: 9px 16px; border-radius: 9px; cursor: pointer; user-select: none;
            font-size: 13px; font-weight: 700; color: #e2e8f0;
            background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.15);
        }
        .round-btn.yes { background: #00ff88; color: #04120a; border-color: #00ff88; }
        .round-btn.no { background: rgba(255, 77, 77, 0.15); border-color: rgba(255, 77, 77, 0.5); color: #ff8a8a; }
        .round-btn:hover { filter: brightness(1.15); }

        /* ── кастомные токены оформления (пресеты меню) ─────────── */
        :host {
            --ca-accent: #00ff88;
            --ca-accent-rgb: 0, 255, 136;
            --ca-accent-2: #00d4ff;
            --ca-danger: #ff5c5c;
            --ca-bg: #101218;
            --ca-bg-rgb: 16, 18, 24;
            --ca-alpha: 0.92;
            --ca-text: #e2e8f0;
            --ca-muted: #94a3b8;
            --ca-border: rgba(255,255,255,0.12);
            --ca-radius: 12px;
            --ca-radius-sm: 8px;
            --ca-blur: 12px;
            --ca-glow: 0 8px 32px rgba(0,0,0,0.6);
            --ca-font: 1;
        }
        .menu-panel {
            background: rgba(var(--ca-bg-rgb), var(--ca-alpha)) !important;
            color: var(--ca-text) !important;
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius) !important;
            backdrop-filter: blur(var(--ca-blur)) !important;
            -webkit-backdrop-filter: blur(var(--ca-blur)) !important;
            box-shadow: var(--ca-glow), inset 0 1px 0 rgba(255,255,255,0.08) !important;
            font-size: calc(12px * var(--ca-font));
        }
        .gear-btn {
            background: rgba(var(--ca-bg-rgb), 0.85) !important;
            color: var(--ca-muted) !important;
            border-color: var(--ca-border) !important;
            box-shadow: var(--ca-glow) !important;
        }
        .gear-btn.open, .gear-btn:hover { color: var(--ca-accent) !important; }
        .menu-title { color: var(--ca-accent-2) !important; }
        .menu-row label, .menu-hint { color: var(--ca-muted) !important; }
        .tab {
            color: var(--ca-muted) !important;
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius-sm) !important;
        }
        .tab:hover { color: var(--ca-text) !important; border-color: var(--ca-accent-2) !important; }
        .tab.active {
            color: var(--ca-accent) !important;
            border-color: var(--ca-accent) !important;
            background: rgba(var(--ca-accent-rgb), 0.12) !important;
        }
        .op-item, .ps-item {
            border-radius: var(--ca-radius-sm) !important;
            border-color: transparent !important;
        }
        .op-item.active, .ps-item.active {
            color: var(--ca-accent) !important;
            border-color: var(--ca-accent) !important;
            background: rgba(var(--ca-accent-rgb), 0.1) !important;
        }
        .preset-card, .round-card {
            background: rgba(var(--ca-bg-rgb), 0.97) !important;
            color: var(--ca-text) !important;
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius) !important;
        }
        .preset-section { color: var(--ca-accent-2) !important; }
        .preset-btn.save, .round-btn.yes {
            background: var(--ca-accent) !important;
            color: #04120a !important;
            border-color: var(--ca-accent) !important;
        }
        .preset-btn.del, .round-btn.no {
            background: rgba(var(--ca-danger-rgb, 255, 92, 92), 0.15) !important;
            color: var(--ca-danger) !important;
            border-color: var(--ca-danger) !important;
        }
        .preset-field input, .preset-field select, .engine-settings input, .engine-settings select {
            border-color: var(--ca-border) !important;
            border-radius: var(--ca-radius-sm) !important;
            color: var(--ca-text) !important;
        }
        :host([data-ui-compact="1"]) .menu-panel { gap: 6px; padding: 10px 12px; }
        :host([data-ui-compact="1"]) .tab { padding: 3px 7px; font-size: 11px; }
        :host([data-ui-compact="1"]) .op-item, :host([data-ui-compact="1"]) .ps-item { padding: 4px 7px; }
        :host([data-ui-motion="0"]) .menu-panel *, :host([data-ui-motion="0"]) .preset-modal * {
            transition: none !important; animation: none !important;
        }
        @media (prefers-reduced-motion: reduce) {
            .menu-panel *, .preset-modal * { transition: none !important; animation: none !important; }
        }
    `;
    shadow.appendChild(menuStyleEl);

    // ── темы интерфейса: переопределения через :host([data-theme]) ──
    const themeStyleEl = document.createElement('style');
    themeStyleEl.textContent = `
        :host([data-theme="midnight"]) .status-box,
        :host([data-theme="midnight"]) .menu-panel,
        :host([data-theme="midnight"]) .gear-btn,
        :host([data-theme="midnight"]) .insight-card,
        :host([data-theme="midnight"]) .alert-banner,
        :host([data-theme="midnight"]) .future-ribbon,
        :host([data-theme="midnight"]) .book-ribbon,
        :host([data-theme="midnight"]) .mood-chip,
        :host([data-theme="midnight"]) .mate-counter,
        :host([data-theme="midnight"]) .chat-bubble {
            background: rgba(10, 16, 40, 0.92); border-color: rgba(96, 165, 250, 0.35);
            color: #dbeafe; box-shadow: 0 8px 32px rgba(0,0,0,0.7), inset 0 1px 0 rgba(147,197,253,0.12);
        }
        :host([data-theme="midnight"]) .menu-title, :host([data-theme="midnight"]) .insight-sub,
        :host([data-theme="midnight"]) .mate-sub, :host([data-theme="midnight"]) .cb-tag,
        :host([data-theme="midnight"]) .fr-title { color: #60a5fa; }
        :host([data-theme="midnight"]) .move-text, :host([data-theme="midnight"]) .menu-hint { color: #93c5fd; }
        :host([data-theme="midnight"]) .menu-row label { color: #94a3b8; }
        :host([data-theme="midnight"]) .tab, :host([data-theme="midnight"]) .op-item,
        :host([data-theme="midnight"]) .menu-row select { background: rgba(96,165,250,0.08); border-color: rgba(96,165,250,0.22); color: #dbeafe; }
        :host([data-theme="midnight"]) .tab.active, :host([data-theme="midnight"]) .op-item.active,
        :host([data-theme="midnight"]) .tab-preset.active { color: #60a5fa; border-color: rgba(96,165,250,0.6); background: rgba(96,165,250,0.16); }

        :host([data-theme="light"]) .status-box,
        :host([data-theme="light"]) .menu-panel,
        :host([data-theme="light"]) .gear-btn,
        :host([data-theme="light"]) .insight-card,
        :host([data-theme="light"]) .alert-banner,
        :host([data-theme="light"]) .future-ribbon,
        :host([data-theme="light"]) .book-ribbon,
        :host([data-theme="light"]) .mood-chip,
        :host([data-theme="light"]) .mate-counter,
        :host([data-theme="light"]) .chat-bubble {
            background: rgba(255, 255, 255, 0.94); border-color: rgba(15, 23, 42, 0.18);
            color: #0f172a; box-shadow: 0 8px 32px rgba(15,23,42,0.18), inset 0 1px 0 rgba(255,255,255,0.9);
        }
        :host([data-theme="light"]) .menu-title, :host([data-theme="light"]) .insight-sub,
        :host([data-theme="light"]) .mate-sub, :host([data-theme="light"]) .cb-tag,
        :host([data-theme="light"]) .fr-title, :host([data-theme="light"]) .move-text,
        :host([data-theme="light"]) .menu-hint, :host([data-theme="light"]) .menu-row label,
        :host([data-theme="light"]) .insight-stats { color: #475569; }
        :host([data-theme="light"]) .tab, :host([data-theme="light"]) .op-item,
        :host([data-theme="light"]) .menu-row select { background: rgba(15,23,42,0.05); border-color: rgba(15,23,42,0.16); color: #0f172a; }
        :host([data-theme="light"]) .tab.active, :host([data-theme="light"]) .op-item.active,
        :host([data-theme="light"]) .tab-preset.active { color: #059669; border-color: rgba(5,150,105,0.6); background: rgba(5,150,105,0.12); }

        :host([data-theme="neon"]) .status-box,
        :host([data-theme="neon"]) .menu-panel,
        :host([data-theme="neon"]) .gear-btn,
        :host([data-theme="neon"]) .insight-card,
        :host([data-theme="neon"]) .alert-banner,
        :host([data-theme="neon"]) .future-ribbon,
        :host([data-theme="neon"]) .book-ribbon,
        :host([data-theme="neon"]) .mood-chip,
        :host([data-theme="neon"]) .mate-counter,
        :host([data-theme="neon"]) .chat-bubble {
            background: rgba(4, 8, 10, 0.94); border-color: rgba(0, 255, 136, 0.45);
            color: #d1fae5; box-shadow: 0 0 24px rgba(0,255,136,0.18), inset 0 1px 0 rgba(0,255,136,0.12);
        }
        :host([data-theme="neon"]) .menu-title, :host([data-theme="neon"]) .insight-sub,
        :host([data-theme="neon"]) .mate-sub, :host([data-theme="neon"]) .cb-tag,
        :host([data-theme="neon"]) .fr-title { color: #00ff88; }
        :host([data-theme="neon"]) .tab.active, :host([data-theme="neon"]) .op-item.active,
        :host([data-theme="neon"]) .tab-preset.active { color: #00ff88; border-color: rgba(0,255,136,0.7); background: rgba(0,255,136,0.14); }

        :host([data-theme="solar"]) .status-box,
        :host([data-theme="solar"]) .menu-panel,
        :host([data-theme="solar"]) .gear-btn,
        :host([data-theme="solar"]) .insight-card,
        :host([data-theme="solar"]) .alert-banner,
        :host([data-theme="solar"]) .future-ribbon,
        :host([data-theme="solar"]) .book-ribbon,
        :host([data-theme="solar"]) .mood-chip,
        :host([data-theme="solar"]) .mate-counter,
        :host([data-theme="solar"]) .chat-bubble {
            background: rgba(36, 24, 14, 0.93); border-color: rgba(251, 191, 36, 0.38);
            color: #fef3c7; box-shadow: 0 8px 32px rgba(0,0,0,0.65), inset 0 1px 0 rgba(251,191,36,0.12);
        }
        :host([data-theme="solar"]) .menu-title, :host([data-theme="solar"]) .insight-sub,
        :host([data-theme="solar"]) .mate-sub, :host([data-theme="solar"]) .cb-tag,
        :host([data-theme="solar"]) .fr-title { color: #fbbf24; }
        :host([data-theme="solar"]) .tab.active, :host([data-theme="solar"]) .op-item.active,
        :host([data-theme="solar"]) .tab-preset.active { color: #fbbf24; border-color: rgba(251,191,36,0.7); background: rgba(251,191,36,0.14); }

        /* ── МОНОХРОМ: каждый цвет строго R=G=B ─────────────────── */
        :host([data-theme="mono"]) * {
            font-family: 'IBM Plex Sans', 'Segoe UI', Arial, sans-serif !important;
        }
        :host([data-theme="mono"]) .status-box,
        :host([data-theme="mono"]) .menu-panel,
        :host([data-theme="mono"]) .gear-btn,
        :host([data-theme="mono"]) .insight-card,
        :host([data-theme="mono"]) .alert-banner,
        :host([data-theme="mono"]) .future-ribbon,
        :host([data-theme="mono"]) .book-ribbon,
        :host([data-theme="mono"]) .mood-chip,
        :host([data-theme="mono"]) .mate-counter,
        :host([data-theme="mono"]) .chat-bubble {
            background: rgba(16,16,16,0.94) !important;
            border-color: rgba(127,127,127,0.45) !important;
            color: #f2f2f2 !important;
            box-shadow: 0 8px 32px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,255,255,0.08) !important;
        }
        :host([data-theme="mono"]) .menu-title,
        :host([data-theme="mono"]) .insight-sub,
        :host([data-theme="mono"]) .mate-sub,
        :host([data-theme="mono"]) .cb-tag,
        :host([data-theme="mono"]) .fr-title,
        :host([data-theme="mono"]) .move-text,
        :host([data-theme="mono"]) .menu-hint,
        :host([data-theme="mono"]) .menu-row label { color: #adadad !important; }
        :host([data-theme="mono"]) .tab,
        :host([data-theme="mono"]) .op-item,
        :host([data-theme="mono"]) .menu-row select,
        :host([data-theme="mono"]) .engine-custom input {
            background: rgba(255,255,255,0.05) !important;
            border-color: rgba(180,180,180,0.25) !important;
            color: #e6e6e6 !important;
        }
        :host([data-theme="mono"]) .tab.active,
        :host([data-theme="mono"]) .op-item.active,
        :host([data-theme="mono"]) .tab-preset.active {
            color: #ffffff !important;
            border-color: rgba(255,255,255,0.75) !important;
            background: rgba(255,255,255,0.13) !important;
        }
        :host([data-theme="mono"]) .insight-eval,
        :host([data-theme="mono"]) .mate-num,
        :host([data-theme="mono"]) .fr-chip b,
        :host([data-theme="mono"]) .pawn-badge,
        :host([data-theme="mono"]) .hang-badge,
        :host([data-theme="mono"]) .gift-badge,
        :host([data-theme="mono"]) .hl-radar-badge,
        :host([data-theme="mono"]) .coord,
        :host([data-theme="mono"]) .insight-extra,
        :host([data-theme="mono"]) .insight-movelog,
        :host([data-theme="mono"]) .ml-chip {
            font-family: 'JetBrains Mono', 'Consolas', monospace !important;
        }
        :host([data-theme="mono"]) .hl-qbadge,
        :host([data-theme="mono"]) .pawn-badge,
        :host([data-theme="mono"]) .hang-badge,
        :host([data-theme="mono"]) .gift-badge,
        :host([data-theme="mono"]) .hl-radar-badge {
            background: #d9d9d9 !important; color: #0a0a0a !important;
            border-color: rgba(0,0,0,0.45) !important;
        }
        :host([data-theme="mono"]) .q-brilliant,
        :host([data-theme="mono"]) .q-great,
        :host([data-theme="mono"]) .q-best,
        :host([data-theme="mono"]) .q-good,
        :host([data-theme="mono"]) .q-book,
        :host([data-theme="mono"]) .q-inaccuracy,
        :host([data-theme="mono"]) .q-mistake,
        :host([data-theme="mono"]) .q-blunder,
        :host([data-theme="mono"]) .q-check,
        :host([data-theme="mono"]) .q-only { background: #d9d9d9 !important; color: #0a0a0a !important; }
        :host([data-theme="mono"]) .pawn-danger,
        :host([data-theme="mono"]) .hang-sq,
        :host([data-theme="mono"]) .gift-sq,
        :host([data-theme="mono"]) .hl-check-next {
            border-color: rgba(230,230,230,0.9) !important;
            background: rgba(200,200,200,0.12) !important;
        }
        :host([data-theme="mono"]) .mate-counter.win .mate-num,
        :host([data-theme="mono"]) .mate-counter.win .mate-title { color: #ffffff !important; text-shadow: none !important; }
        :host([data-theme="mono"]) .mate-counter.lose .mate-num,
        :host([data-theme="mono"]) .mate-counter.lose .mate-title { color: #9a9a9a !important; text-shadow: none !important; }
        :host([data-theme="mono"]) .fr-chip.future { display: none; }
    `;
    shadow.appendChild(themeStyleEl);

    const gearBtn = document.createElement('div');
    gearBtn.className = 'gear-btn';
    gearBtn.textContent = '⚙';
    gearBtn.title = 'Меню (O)';
    shadow.appendChild(gearBtn);

    const menuPanel = document.createElement('div');
    menuPanel.className = 'menu-panel';
    menuPanel.innerHTML = `
        <div class="menu-title">♟ Chess Assist · v69.0</div>
        <div class="menu-row">
            <label>Стиль движка</label>
            <div class="tabs" id="ca-style-tabs">
                <div class="tab" data-v="balanced">⚖ Баланс</div>
                <div class="tab" data-v="defensive">🛡 Оборона</div>
                <div class="tab" data-v="aggressive">⚔ Атака</div>
                <div class="tab" data-v="gambit">🎲 Гамбит</div>
                <div class="tab" data-v="positional">🧱 Позиция</div>
                <div class="tab" data-v="sharp">🔥 Острый</div>
                <div class="tab" data-v="solid">🪨 Крепкий</div>
                <div class="tab" data-v="human">🙂 Человечный</div>
                <div class="tab" data-v="hunter">🎯 Охотник</div>
                <div class="tab" data-v="brilliant">💎 Бриллиант</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Режим стиля</label>
            <div class="tabs" id="ca-style-mode-tabs">
                <div class="tab" data-v="algorithm">🧠 Алгоритм</div>
                <div class="tab" data-v="contempt">📈 Contempt</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Пресеты игры (стиль, темп, задержки)</label>
            <div class="preset-list" id="ca-game-presets"></div>
            <div class="tab preset-add" id="ca-game-preset-add">+ новый пресет игры</div>
        </div>
        <div class="menu-row">
            <label>Пресеты меню (фишки и бинды)</label>
            <div class="preset-list" id="ca-menu-presets"></div>
            <div class="tab preset-add" id="ca-menu-preset-add">+ новый пресет меню</div>
            <div class="tab preset-add" id="ca-presets-json">⇅ экспорт / импорт JSON</div>
            <div class="preset-quick">
                <div class="tab" id="ca-preset-toggle-menu">O — меню</div>
                <div class="tab" id="ca-preset-hide-all">[ — скрыть всё</div>
                <div class="tab" id="ca-preset-auto-j">] — авто-J</div>
                <div class="tab" id="ca-preset-auto-move">M — авто-ход</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Оформление меню (цвета и ощущения)</label>
            <div class="ui-controls">
                <label>акцент <input type="color" id="ca-ui-accent"></label>
                <label>2-й акцент <input type="color" id="ca-ui-accent2"></label>
                <label>опасное <input type="color" id="ca-ui-danger"></label>
                <label>фон <input type="color" id="ca-ui-bg"></label>
                <label>текст <input type="color" id="ca-ui-text"></label>
                <label>приглушённый <input type="color" id="ca-ui-muted"></label>
                <label>прозрачность <input type="range" id="ca-ui-alpha" min="0.4" max="1" step="0.02"></label>
                <label>скругление <input type="range" id="ca-ui-radius" min="4" max="20" step="1"></label>
                <label>блюр <input type="range" id="ca-ui-blur" min="0" max="24" step="1"></label>
                <label>масштаб <input type="range" id="ca-ui-font" min="0.9" max="1.15" step="0.05"></label>
                <label><input type="checkbox" id="ca-ui-glow"> свечение</label>
                <label><input type="checkbox" id="ca-ui-compact"> компактно</label>
                <label><input type="checkbox" id="ca-ui-motion"> анимации</label>
                <label><input type="checkbox" id="ca-ui-stealth"> полное скрытие</label>
            </div>
        </div>
        <div class="menu-row">
            <label>Управление алгоритмом</label>
            <div class="ui-controls">
                <label>temperature <input type="range" id="ca-style-temp" min="0" max="100" step="5"></label>
                <label>агрессия <input type="range" id="ca-style-aggro" min="0" max="100" step="5"></label>
                <label>бюджет жертвы, cp <input type="number" id="ca-style-sac" min="0" max="900" step="10"></label>
            </div>
        </div>
        <div class="menu-row">
            <label>Темп</label>
            <div class="tabs" id="ca-tempo-tabs">
                <div class="tab" data-v="normal">🕒 Обычный</div>
                <div class="tab" data-v="blitz">⚡ Blitz · 0 мс</div>
                <div class="tab" data-v="bullet">🔥 Bullet · 0–100 мс</div>
                <div class="tab" data-v="slow">🐢 Slow · 9 с</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Сторона</label>
            <div class="tabs" id="ca-side-tabs">
                <div class="tab" data-v="w">Белые</div>
                <div class="tab" data-v="b">Чёрные</div>
                <div class="tab" data-v="auto">Авто</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Категория</label>
            <div class="tabs" id="ca-cat-tabs">
                <div class="tab" data-v="all">Все</div>
                <div class="tab" data-v="aggressive">Агрессивный</div>
                <div class="tab" data-v="trap">Ловушка</div>
                <div class="tab" data-v="mate">Мат</div>
                <div class="tab" data-v="classic">Классика</div>
                <div class="tab" data-v="positional">Позиция</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Дебют / защита (для J)</label>
            <div class="opening-list" id="ca-opening-list"></div>
        </div>
        <div class="menu-row">
            <label>Источник движка</label>
            <select id="ca-engine-src">
                <option value="github">GitHub (основной)</option>
                <option value="nnue">NNUE WASM (jsDelivr, эксперимент)</option>
                <option value="local">Локальный wasm (C:/Users/Admin/Downloads/test, резерв)</option>
            </select>
        </div>
        <div class="menu-row">
            <label>Тема интерфейса</label>
            <select id="ca-theme"></select>
        </div>
        <div class="menu-row">
            <label>Движок: время J / глубина / память</label>
            <div class="engine-settings">
                <select id="ca-time"></select>
                <select id="ca-depth"></select>
                <select id="ca-hash"></select>
            </div>
            <div class="engine-custom">
                <label>своё время, мс: <input type="number" id="ca-time-custom" min="100" max="120000" step="100"></label>
                <label>своя глубина: <input type="number" id="ca-depth-custom" min="4" max="500" step="1"></label>
            </div>
        </div>
        <div class="menu-row">
            <label>Фишки · полезные</label>
            <div class="tabs" id="ca-feature-tabs">
                <div class="tab" data-v="combo">🧠 комбо</div>
                <div class="tab" data-v="king">👑 король</div>
                <div class="tab" data-v="stale">½ пат-радар</div>
                <div class="tab" data-v="eval">📊 оценка</div>
                <div class="tab" data-v="rating">★ ходы</div>
                <div class="tab" data-v="check">+ шах</div>
                <div class="tab" data-v="graph">📈 график</div>
                <div class="tab" data-v="alerts">🚨 зевки</div>
                <div class="tab" data-v="reply">↩ ответ (R)</div>
                <div class="tab" data-v="only">★ единственный (Y)</div>
                <div class="tab" data-v="autoj">🤖 авто-J</div>
                <div class="tab" data-v="cache">💾 кэш позиций</div>
                <div class="tab" data-v="bookline">📖 линия дебюта</div>
                <div class="tab" data-v="bookall">📚 все дебюты на ход</div>
                <div class="tab tab-preset" data-v="classic">🔒 только классика: J K F1 F2 F3 [ O</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Радары</label>
            <div class="tabs" id="ca-radar-tabs">
                <div class="tab" data-v="pawn">♟ пешки</div>
                <div class="tab" data-v="threat">🎯 угрозы (T)</div>
                <div class="tab" data-v="hang">⚠️ висящие (H)</div>
                <div class="tab" data-v="gifts">🎁 подарки (G)</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Утилиты</label>
            <div class="tabs" id="ca-util-tabs">
                <div class="tab" data-v="repeat">♻️ повтор позиции</div>
                <div class="tab" data-v="clock">⏱ таймер хода</div>
                <div class="tab" data-v="material">⚖ материал</div>
                <div class="tab" data-v="random">🎲 непредсказуемость</div>
                <div class="tab" data-v="coords">📍 координаты</div>
                <div class="tab" data-v="pawnstruct">🧱 структура пешек</div>
                <div class="tab" data-v="fastrating">⚡ быстрая оценка</div>
                <div class="tab" data-v="movelog">📋 лента ходов</div>
                <div class="tab" data-v="rumble">⚔️ борьба крутяк</div>
                <div class="tab" data-v="roundask">🔁 подтверждать новый раунд</div>
                <div class="tab" data-v="automove">🤖 авто-ход (играть за меня)</div>
                <div class="tab" data-v="hiddenrun">🙈 авто-J / авто-ход при скрытом меню</div>
                <div class="tab" data-v="matehunt">♜ глубокий поиск мата</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Задержка авто-хода, с</label>
            <div class="engine-settings">
                <label>от <input type="number" id="ca-auto-delay-a" min="0" max="30" step="0.1"></label>
                <label>до <input type="number" id="ca-auto-delay-b" min="0" max="30" step="0.1" placeholder="static"></label>
            </div>
        </div>
        <div class="menu-row">
            <label>Стиль рандома между авто-ходами</label>
            <div class="tabs" id="ca-random-style-tabs">
                <div class="tab" data-v="plain">🎲 Обычный · random/static</div>
                <div class="tab" data-v="human">🧠 Человечный · по сложности хода</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Режим авто-хода</label>
            <div class="tabs" id="ca-automove-mode-tabs">
                <div class="tab" data-v="normal">🕒 Обычный</div>
                <div class="tab" data-v="pre">⚡ ПреМув · думать</div>
                <div class="tab" data-v="analysis">🔬 Анализ · оба цвета</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Развлечения</label>
            <div class="tabs" id="ca-fun-tabs">
                <div class="tab" data-v="sound">🔔 звук</div>
                <div class="tab" data-v="confetti">🎉 конфетти</div>
                <div class="tab" data-v="mood">😎 настроение</div>
                <div class="tab" data-v="chat">💬 комментатор</div>
                <div class="tab" data-v="shake">🫨 вспышка</div>
            </div>
        </div>
        <div class="menu-row">
            <label>Безопасный режим</label>
            <div class="tabs" id="ca-bottom-tabs">
                <div class="tab" data-v="keysonly">🔑 только J K F1 F2 F3 [ O</div>
            </div>
        </div>
        <div class="menu-hint" id="ca-menu-hint"></div>
    `;
    shadow.appendChild(menuPanel);

    const presetModal = document.createElement('div');
    presetModal.className = 'preset-modal';
    presetModal.innerHTML = `
        <div class="preset-card">
            <div class="preset-title" id="ca-pm-title">Пресет</div>
            <div class="preset-sub" id="ca-pm-sub"></div>
            <div id="ca-pm-body"></div>
            <div class="preset-actions">
                <div class="preset-btn" id="ca-pm-menu">O — меню</div>
                <div class="preset-btn" id="ca-pm-hide">[ — скрыть всё</div>
                <div class="preset-btn" id="ca-pm-cancel">Отмена</div>
                <div class="preset-btn del" id="ca-pm-delete">Удалить</div>
                <div class="preset-btn" id="ca-pm-reset">⟲ Сбросить</div>
                <div class="preset-btn save" id="ca-pm-save">Сохранить</div>
            </div>
        </div>
    `;
    shadow.appendChild(presetModal);

    const STYLE_NAMES = { balanced: 'Сбалансированный', defensive: 'Оборонительный', aggressive: 'Агрессивный', gambit: 'Гамбитный', positional: 'Позиционный', sharp: 'Острый', solid: 'Крепкий', human: 'Человечный', hunter: 'Охотник', brilliant: 'Бриллиантовый' };
    const styleTabs = menuPanel.querySelector('#ca-style-tabs');
    const styleModeTabs = menuPanel.querySelector('#ca-style-mode-tabs');
    const tempoTabs = menuPanel.querySelector('#ca-tempo-tabs');
    const autoModeTabs = menuPanel.querySelector('#ca-automove-mode-tabs');
    const sideTabs = menuPanel.querySelector('#ca-side-tabs');
    const catTabs = menuPanel.querySelector('#ca-cat-tabs');
    const openingList = menuPanel.querySelector('#ca-opening-list');

    function markTabs(container, value) {
        container.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.v === value));
    }

    function renderOpeningList() {
        markTabs(styleTabs, engineStyle);
        markTabs(styleModeTabs, styleMode);
        markTabs(tempoTabs, tempoMode);
        markTabs(autoModeTabs, autoMoveMode);
        const rsTabs = menuPanel.querySelector('#ca-random-style-tabs');
        if (rsTabs) markTabs(rsTabs, randomStyle);
        markTabs(sideTabs, sideTab);
        markTabs(catTabs, catTab);

        const items = [];
        // явные пункты: движок сам + автовыбор по позиции
        if (catTab === 'all') {
            items.push({ key: 'auto', name: '🔍 Авто — лучший книжный ход', cat: 'по позиции' });
            items.push({ key: 'none', name: '— движок сам —', cat: 'без книги' });
        }
        for (const key of Object.keys(OPENING_META)) {
            const m = OPENING_META[key];
            const sideOk = sideTab === 'auto' || m.color === sideTab;
            const catOk = catTab === 'all' || m.cat === catTab;
            if (sideOk && catOk) items.push({ key, name: m.name, cat: CAT_NAMES[m.cat] });
        }

        openingList.innerHTML = items.map(it =>
            `<div class="op-item${openingChoice === it.key ? ' active' : ''}" data-k="${it.key}">` +
            `<span>${it.name}</span><span class="op-badge">${it.cat}</span></div>`
        ).join('') || '<div class="op-badge">Нет дебютов в этой категории</div>';
    }

    function toggleMenu() {
        const vis = menuPanel.classList.toggle('visible');
        gearBtn.classList.toggle('open', vis);
    }
    function openMenu() {
        if (isPanelHidden) togglePanel();
        if (!menuPanel.classList.contains('visible')) toggleMenu();
        else { gearBtn.classList.add('open'); }
    }
    gearBtn.addEventListener('click', toggleMenu);

    styleTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        engineStyle = tab.dataset.v;
        localStorage.setItem('chess_assist_style', engineStyle);
        markTabs(styleTabs, engineStyle);
        const sent = applyEngineStyle(); // движку отправлены опции (Contempt и т.д.)
        const contempt = STYLE_CONTEMPT[engineStyle];
        const modeLabel = styleMode === 'algorithm' ? 'Алгоритм' : `Contempt ${contempt > 0 ? '+' : ''}${contempt}`;
        if (!isPanelHidden) setStatus('⚙', `Стиль: ${STYLE_NAMES[engineStyle]} · ${modeLabel}${sent ? ' → SF' : ''}`, [], '#fbbf24');
    });

    styleModeTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        styleMode = tab.dataset.v === 'contempt' ? 'contempt' : 'algorithm';
        localStorage.setItem('chess_assist_style_mode', styleMode);
        markTabs(styleModeTabs, styleMode);
        applyEngineStyle();
        if (!isPanelHidden) setStatus('⚙', `Режим: ${styleMode === 'algorithm' ? 'Алгоритм' : 'Contempt'}`, [], '#fbbf24');
    });

    const styleTempInput = menuPanel.querySelector('#ca-style-temp');
    const styleAggroInput = menuPanel.querySelector('#ca-style-aggro');
    const styleSacInput = menuPanel.querySelector('#ca-style-sac');
    styleTempInput.value = String(styleTemp);
    styleAggroInput.value = String(styleAggro);
    styleSacInput.value = String(styleSac);
    styleTempInput.addEventListener('input', () => {
        styleTemp = parseFloat(styleTempInput.value) || 0;
        localStorage.setItem('chess_assist_style_temp', String(styleTemp));
    });
    styleAggroInput.addEventListener('input', () => {
        styleAggro = parseFloat(styleAggroInput.value) || 0;
        localStorage.setItem('chess_assist_style_aggro', String(styleAggro));
    });
    styleSacInput.addEventListener('change', () => {
        styleSac = Math.max(0, Math.min(900, parseFloat(styleSacInput.value) || 0));
        styleSacInput.value = String(styleSac);
        localStorage.setItem('chess_assist_style_sac', String(styleSac));
    });

    tempoTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        const next = tab.dataset.v;
        if (!TEMPO[next]) return;
        tempoMode = next;
        localStorage.setItem('chess_assist_tempo', tempoMode);
        markTabs(tempoTabs, tempoMode);
        const t = TEMPO[tempoMode];
        const detail = tempoMode === 'blitz' ? ' · без задержки, сразу после расчёта'
            : tempoMode === 'bullet' ? ' · гарантировано 0–100 мс, движок ≤100 мс'
                : tempoMode === 'slow' ? ' · 9 с на поиск, 12 линий' : '';
        if (!isPanelHidden) setStatus('⏱', `Темп: ${t.label}${detail}`, [], '#fbbf24');
    });

    autoModeTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        const next = tab.dataset.v;
        if (next !== 'normal' && next !== 'pre' && next !== 'analysis') return;
        autoMoveMode = next;
        localStorage.setItem('chess_assist_automove_mode', autoMoveMode);
        markTabs(autoModeTabs, autoMoveMode);
        cancelPreMove();
        if (!isPanelHidden) setStatus('🤖',
            autoMoveMode === 'pre' ? 'ПреМув: жду долгий расчёт серии'
                : autoMoveMode === 'analysis' ? 'Анализ: авто-ход за обе стороны'
                    : 'Авто-ход: обычный', [], '#00d4ff');
    });

    sideTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        sideTab = tab.dataset.v;
        localStorage.setItem('chess_assist_side_tab', sideTab);
        renderOpeningList();
    });

    catTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        catTab = tab.dataset.v;
        localStorage.setItem('chess_assist_cat_tab', catTab);
        renderOpeningList();
    });

    openingList.addEventListener('click', (e) => {
        const item = e.target.closest('.op-item');
        if (!item) return;
        openingChoice = item.dataset.k;
        localStorage.setItem('chess_assist_opening', openingChoice);
        renderOpeningList();
        if (!isPanelHidden) {
            const label = openingChoice === 'none'
                ? 'Дебют: движок сам'
                : openingChoice === 'auto'
                    ? 'Дебют: авто по позиции'
                    : `Дебют: ${OPENING_META[openingChoice].name}`;
            setStatus('📖', label, [], '#fbbf24');
        }
    });

    renderOpeningList();

    // ── v69: движок пресетов игры и меню ─────────────────────────
    const FLAG_LABELS = {
        combo: 'комбо', king: 'король', stale: 'пат-радар', eval: 'оценка', rating: '★ ходы',
        check: 'шах', graph: 'график', alerts: 'зевки', sound: 'звук', confetti: 'конфетти',
        mood: 'настроение', chat: 'комментатор', shake: 'вспышка', pawn: 'пешки', threat: 'угрозы',
        hang: 'висящие', reply: 'ответ', only: 'единственный', autoj: 'авто-J', cache: 'кэш',
        gifts: 'подарки', bookline: 'линия', bookall: 'все дебюты', repeat: 'повтор', clock: 'таймер',
        material: 'материал', random: 'рандом', coords: 'координаты', pawnstruct: 'структура',
        fastrating: 'быстрая оценка', movelog: 'лента', rumble: 'борьба', roundask: 'новый раунд',
        automove: 'авто-ход', keysonly: 'только бинды'
    };
    const DEFAULT_FLAG_ON = [
        'king', 'stale', 'eval', 'rating', 'check', 'graph', 'alerts', 'cache', 'gifts',
        'bookline', 'repeat', 'clock', 'material', 'pawnstruct', 'movelog', 'confetti',
        'mood', 'chat', 'shake', 'hiddenrun'
    ];
    function mkFlags(overrides) {
        const f = {};
        ALL_FLAG_KEYS.forEach(k => { f[k] = false; });
        DEFAULT_FLAG_ON.forEach(k => { f[k] = true; });
        if (overrides) Object.assign(f, overrides);
        return f;
    }
    function coreBinds() {
        const b = {};
        BIND_ACTIONS.forEach(a => { b[a.id] = a.core ? a.def : ''; });
        return b;
    }
    function baseGameData(overrides) {
        return Object.assign({
            engineStyle: 'balanced', styleMode: 'algorithm', tempoMode: 'normal',
            styleTemp: 35, styleAggro: 60, styleSac: 180,
            time: 1000, depth: 120, hash: 512, engineSource: 'github',
            side: 'auto', cat: 'all', opening: 'none', theme: 'glass',
            delayA: 0.4, delayB: null, autoMoveMode: 'normal',
            randomStyle: 'plain', randomWindow: 30, humanWeight: 100, humanJitter: 35,
            flags: mkFlags()
        }, overrides || {});
    }
    function systemGamePresets() {
        const mk = (id, name, o) => ({ id, name, system: true, data: baseGameData(o) });
        return [
            mk('game_default', '⚖ По умолчанию', {}),
            mk('game_human', '🙂 человечный', {
                engineStyle: 'human', tempoMode: 'normal', delayA: 0.6, delayB: 1.2,
                randomStyle: 'human', randomWindow: 35, humanWeight: 100, humanJitter: 40,
                flags: mkFlags({ random: true, autoj: true, fastrating: true })
            }),
            mk('game_human_blitz', '⚡ человечный блитц', {
                engineStyle: 'human', tempoMode: 'blitz', delayA: 0.12, delayB: 0.34,
                randomStyle: 'human', randomWindow: 22, humanWeight: 70, humanJitter: 55,
                flags: mkFlags({ random: true, autoj: true, fastrating: true })
            }),
            mk('game_brilliant', '💎 бриллиааант', {
                engineStyle: 'brilliant', tempoMode: 'normal', delayA: 0.5, delayB: 1.1,
                styleTemp: 70, styleAggro: 90, styleSac: 300,
                randomStyle: 'plain', randomWindow: 12, humanWeight: 40, humanJitter: 20,
                flags: mkFlags({ random: false, only: true, cache: true, bookline: true, fastrating: true, matehunt: true })
            }),
            mk('game_bullet', '🔥 пуля', {
                engineStyle: 'aggressive', tempoMode: 'bullet', delayA: 0.05, delayB: 0.1,
                randomStyle: 'plain', randomWindow: 18, humanWeight: 30, humanJitter: 20,
                flags: mkFlags({ random: true, autoj: true, fastrating: true, graph: false, sound: false, confetti: false, chat: false })
            }),
            mk('game_analyst', '🔬 аналитик', {
                engineStyle: 'positional', tempoMode: 'slow', time: 2500, depth: 120,
                delayA: 0.8, delayB: 1.6, randomStyle: 'plain', randomWindow: 10,
                flags: mkFlags({ autoj: true, rating: true, graph: true, cache: true, bookline: true, fastrating: false, sound: false, confetti: false, matehunt: true })
            }),
            mk('game_gambit', '🎲 гамбит', {
                engineStyle: 'gambit', tempoMode: 'normal', delayA: 0.4, delayB: 0.9,
                styleTemp: 60, styleAggro: 85, styleSac: 250,
                randomStyle: 'human', randomWindow: 45, humanWeight: 120, humanJitter: 55,
                opening: 'auto', flags: mkFlags({ random: true, bookall: true, bookline: true, only: false })
            }),
            mk('game_fortress', '🛡 крепость', {
                engineStyle: 'solid', tempoMode: 'normal', delayA: 0.6, delayB: 1.2,
                randomStyle: 'plain', randomWindow: 8, humanWeight: 20, humanJitter: 10,
                flags: mkFlags({ random: false, autoj: false, automove: false, only: true, rating: true, graph: true, cache: true, matehunt: true })
            })
        ];
    }
    function menuUi(o) { return Object.assign({}, DEFAULT_UI, o || {}); }
    function systemMenuPresets() {
        const all = mkFlags({ keysonly: false });
        const core = mkFlags({});
        ALL_FLAG_KEYS.forEach(k => { core[k] = false; });
        ['king', 'stale', 'eval', 'rating', 'check'].forEach(k => { core[k] = true; });
        core.keysonly = true;
        const quiet = Object.assign({}, all, { sound: false, confetti: false, mood: false, chat: false, shake: false });
        const battle = Object.assign({}, quiet, { rumble: true, autoj: true, alerts: true, graph: true, cache: true, fastrating: true, bookline: true });
        const uiFull   = menuUi({});
        const uiClassic = menuUi({ accent: '#00d4ff', accent2: '#60a5fa', danger: '#ff6b6b', bg: '#101722', radius: 10, blur: 10, glow: false });
        const uiQuiet  = menuUi({ accent: '#a78bfa', accent2: '#c4b5fd', danger: '#f43f5e', bg: '#0f0f23', radius: 16, blur: 14 });
        const uiBattle = menuUi({ accent: '#f43f5e', accent2: '#fb923c', danger: '#ef4444', bg: '#1a0f16', radius: 10, blur: 16, compact: true });
        const uiStealth = menuUi({ accent: '#64748b', accent2: '#94a3b8', danger: '#ef4444', bg: '#0b0b0f', blur: 0, glow: false, compact: true, stealth: true });
        const uiMinimal = menuUi({ accent: '#94a3b8', accent2: '#64748b', danger: '#ef4444', bg: '#0b0b0b', radius: 8, blur: 0, glow: false, compact: true });
        const uiStream = menuUi({ accent: '#e879f9', accent2: '#22d3ee', danger: '#fb7185', bg: '#12071a', radius: 16, blur: 18, font: 1.08 });
        const uiNight = menuUi({ accent: '#60a5fa', accent2: '#818cf8', danger: '#f87171', bg: '#070b18', radius: 14, blur: 14, alpha: 0.95, glow: false });
        const uiTrap = menuUi({ accent: '#fbbf24', accent2: '#f59e0b', danger: '#ef4444', bg: '#171206', radius: 10, blur: 10, compact: true });
        const none = {}; ALL_FLAG_KEYS.forEach(k => { none[k] = false; });
        const minimal = Object.assign({}, core, { keysonly: false });
        const stream = mkFlags({ sound: true, confetti: true, mood: true, chat: true, shake: true, rumble: true, autoj: true, graph: true, movelog: true, bookline: true });
        const night = Object.assign({}, all, { sound: false, confetti: false, shake: false });
        const trap = mkFlags({ bookall: true, reply: true, hang: true, threat: true, alerts: true, pawn: true, only: true, cache: true, bookline: true, sound: false, confetti: false, mood: false, chat: false, shake: false });
        return [
            { id: 'menu_full',    name: '🌟 Все фишки', system: true, data: { flags: all,   binds: defaultBinds(), ui: uiFull } },
            { id: 'menu_classic', name: '🔒 Классика',   system: true, data: { flags: core,  binds: coreBinds(),  ui: uiClassic } },
            { id: 'menu_quiet',   name: '🤫 Тихий',      system: true, data: { flags: quiet, binds: defaultBinds(), ui: uiQuiet } },
            { id: 'menu_battle',  name: '⚔️ Боевой',     system: true, data: { flags: battle, binds: defaultBinds(), ui: uiBattle } },
            { id: 'menu_stealth', name: '🕵️ Инкогнито · полное скрытие', system: true, data: { flags: none, binds: coreBinds(), ui: uiStealth } },
            { id: 'menu_minimal', name: '🧹 Минимал', system: true, data: { flags: minimal, binds: coreBinds(), ui: uiMinimal } },
            { id: 'menu_stream',  name: '📹 Стрим',    system: true, data: { flags: stream,  binds: defaultBinds(), ui: uiStream } },
            { id: 'menu_night',   name: '🌙 Ночной',   system: true, data: { flags: night,   binds: defaultBinds(), ui: uiNight } },
            { id: 'menu_trap',    name: '🕳 Ловушки',  system: true, data: { flags: trap,    binds: defaultBinds(), ui: uiTrap } }
        ];
    }
    function allGamePresets() {
        return systemGamePresets().map(p => {
            const ov = gameOverrides[p.id];
            if (!ov) return p;
            return { id: p.id, name: ov.name || p.name, system: true, data: Object.assign({}, p.data, ov.data || {}) };
        }).concat(Array.isArray(userGamePresets) ? userGamePresets : []);
    }
    function allMenuPresets() {
        return systemMenuPresets().map(p => {
            const ov = menuOverrides[p.id];
            if (!ov) return p;
            return { id: p.id, name: ov.name || p.name, system: true, data: Object.assign({}, p.data, ov.data || {}) };
        }).concat(Array.isArray(userMenuPresets) ? userMenuPresets : []);
    }
    function findPreset(kind, id) {
        const list = kind === 'game' ? allGamePresets() : allMenuPresets();
        return list.find(p => p.id === id) || null;
    }
    function gameDataFromCurrent() {
        const flags = {};
        ALL_FLAG_KEYS.forEach(k => { flags[k] = !!getFeatureFlag(k); });
        return baseGameData({
            engineStyle, styleMode, tempoMode, styleTemp, styleAggro, styleSac,
            time: engineMoveTime, depth: engineDepth, hash: engineHash,
            engineSource, side: sideTab, cat: catTab, opening: openingChoice, theme: uiTheme,
            delayA: autoDelayA, delayB: isFinite(autoDelayB) ? autoDelayB : null, autoMoveMode,
            randomStyle, randomWindow, humanWeight: humanRandomWeight, humanJitter: humanRandomJitter,
            flags
        });
    }
    function menuDataFromCurrent() {
        const flags = {};
        ALL_FLAG_KEYS.forEach(k => { flags[k] = !!getFeatureFlag(k); });
        return { flags, binds: Object.assign({}, activeBinds), ui: Object.assign({}, uiCustom) };
    }
    function esc(v) {
        return String(v === undefined || v === null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function persistSettings() {
        localStorage.setItem('chess_assist_style', engineStyle);
        localStorage.setItem('chess_assist_style_mode', styleMode);
        localStorage.setItem('chess_assist_style_temp', String(styleTemp));
        localStorage.setItem('chess_assist_style_aggro', String(styleAggro));
        localStorage.setItem('chess_assist_style_sac', String(styleSac));
        localStorage.setItem('chess_assist_tempo', tempoMode);
        localStorage.setItem('chess_assist_time_custom', timeIsCustom ? 'true' : 'false');
        localStorage.setItem('chess_assist_depth_custom', depthIsCustom ? 'true' : 'false');
        localStorage.setItem('chess_assist_time', String(engineMoveTime));
        localStorage.setItem('chess_assist_depth', String(engineDepth));
        localStorage.setItem('chess_assist_hash', String(engineHash));
        localStorage.setItem('chess_assist_engine_src', engineSource);
        localStorage.setItem('chess_assist_engine_src_v2', '1');
        localStorage.setItem('chess_assist_side_tab', sideTab);
        localStorage.setItem('chess_assist_cat_tab', catTab);
        localStorage.setItem('chess_assist_opening', openingChoice);
        localStorage.setItem('chess_assist_theme', uiTheme);
        localStorage.setItem('chess_assist_automove_delay_a', String(autoDelayA));
        if (isFinite(autoDelayB)) localStorage.setItem('chess_assist_automove_delay_b', String(autoDelayB));
        else localStorage.removeItem('chess_assist_automove_delay_b');
        localStorage.setItem('chess_assist_automove_mode', autoMoveMode);
        localStorage.setItem('chess_assist_random_style', randomStyle);
        localStorage.setItem('chess_assist_random_window', String(randomWindow));
        localStorage.setItem('chess_assist_human_random_weight', String(humanRandomWeight));
        localStorage.setItem('chess_assist_human_random_jitter', String(humanRandomJitter));
    }
    function applyFlags(flags) {
        if (!flags) return;
        if ('rating' in flags) {
            ratingManualOff = !flags.rating;
            localStorage.setItem('chess_assist_rating_manual_off', ratingManualOff ? 'true' : 'false');
        }
        ALL_FLAG_KEYS.forEach(k => {
            if (k in flags) setFeatureFlag(k, !!flags[k], true);
        });
        if (flags.rumble === true) ensureRumbleWorkers();
        else if (flags.rumble === false) stopRumbleWorkers();
        if (flags.automove === false) cancelAutoMove();
        if (flags.roundask === false) { roundModalOpen = false; roundModal.classList.remove('visible'); }
        try {
            renderInsight(); renderInsightExtra(); renderCoords();
            renderPawnRadar(); renderThreatRadar(); renderHang(); renderGifts();
            if (!flags.bookline) hideBookLine();
            if (!flags.reply) clearReply();
            if (!flags.mood) moodChip.classList.remove('visible');
            if (!flags.chat) chatBubble.classList.remove('show');
        } catch (e) {}
    }
    function applyGamePreset(p, announce) {
        if (!p || !p.data) return;
        if (featClassic) setClassicMode(false);
        const oldSource = engineSource;
        const oldHash = engineHash;
        const d = Object.assign(baseGameData(), p.data);
        if (Object.prototype.hasOwnProperty.call(STYLE_NAMES, d.engineStyle)) engineStyle = d.engineStyle;
        if (d.styleMode === 'contempt' || d.styleMode === 'algorithm') styleMode = d.styleMode;
        if (TEMPO[d.tempoMode]) tempoMode = d.tempoMode;
        const st = parseFloat(d.styleTemp); styleTemp = isFinite(st) && st >= 0 && st <= 100 ? st : 35;
        const sa = parseFloat(d.styleAggro); styleAggro = isFinite(sa) && sa >= 0 && sa <= 100 ? sa : 60;
        const ss = parseFloat(d.styleSac); styleSac = isFinite(ss) && ss >= 0 && ss <= 900 ? ss : 180;
        const t = parseInt(d.time, 10); if (isFinite(t) && t >= 100 && t <= 120000) engineMoveTime = t;
        const dp = parseInt(d.depth, 10); if (isFinite(dp) && dp >= 4 && dp <= 500) engineDepth = dp;
        const hs = parseInt(d.hash, 10); if (HASH_OPTIONS.includes(hs)) engineHash = hs;
        if (['github', 'local', 'nnue'].includes(d.engineSource)) engineSource = d.engineSource;
        if (['w', 'b', 'auto'].includes(d.side)) sideTab = d.side;
        if (['all', 'aggressive', 'trap', 'mate', 'classic', 'positional'].includes(d.cat)) catTab = d.cat;
        if (d.opening === 'auto' || d.opening === 'none' || OPENING_META[d.opening]) openingChoice = d.opening;
        if (THEMES.some(x => x.id === d.theme)) uiTheme = d.theme;
        const da = parseFloat(d.delayA); autoDelayA = isFinite(da) && da >= 0 ? da : 0.4;
        const db = parseFloat(d.delayB); autoDelayB = isFinite(db) && db > 0 ? db : NaN;
        if (['normal', 'pre', 'analysis'].includes(d.autoMoveMode)) autoMoveMode = d.autoMoveMode;
        randomStyle = d.randomStyle === 'human' ? 'human' : 'plain';
        const rw = parseFloat(d.randomWindow); randomWindow = isFinite(rw) && rw >= 0 ? rw : 30;
        const hw = parseFloat(d.humanWeight); humanRandomWeight = isFinite(hw) && hw >= 0 ? hw : 100;
        const hj = parseFloat(d.humanJitter); humanRandomJitter = isFinite(hj) && hj >= 0 ? hj : 35;
        applyFlags(d.flags);
        timeIsCustom = !TIME_OPTIONS.includes(engineMoveTime);
        depthIsCustom = !DEPTH_OPTIONS.includes(engineDepth);
        timeCustomInput.value = String(engineMoveTime);
        depthCustomInput.value = String(engineDepth);
        persistSettings();
        overlayHost.dataset.theme = uiTheme; ensureMonoFonts();
        timeSelect.value = timeIsCustom ? 'custom' : String(engineMoveTime);
        depthSelect.value = depthIsCustom ? 'custom' : String(engineDepth);
        hashSelect.value = String(engineHash);
        themeSelect.value = uiTheme;
        engineSrcSelect.value = engineSource;
        styleTempInput.value = String(styleTemp);
        styleAggroInput.value = String(styleAggro);
        styleSacInput.value = String(styleSac);
        autoDelayAInput.value = String(autoDelayA);
        autoDelayBInput.value = isFinite(autoDelayB) ? String(autoDelayB) : '';
        updateCustomBox();
        if (oldHash !== engineHash) {
            engineCache.clear(); positionSeen.clear(); lastFenKeySeen = '';
            if (engine && isEngineReady && typeof engine.postMessage === 'function') {
                engine.postMessage(`setoption name Hash value ${engineHash}`);
                if (featRumble && rumbleWorkers.length) {
                    rumbleWorkers.forEach(w => { try { w.postMessage(`setoption name Hash value ${Math.max(32, Math.floor(engineHash / RUMBLE_SIZE))}`); } catch (e) {} });
                }
            }
        }
        const sourceChanged = oldSource !== engineSource;
        markTabs(styleTabs, engineStyle); markTabs(styleModeTabs, styleMode);
        markTabs(tempoTabs, tempoMode); markTabs(autoModeTabs, autoMoveMode);
        markTabs(sideTabs, sideTab); markTabs(catTabs, catTab);
        const rsTabs = menuPanel.querySelector('#ca-random-style-tabs');
        if (rsTabs) markTabs(rsTabs, randomStyle);
        activeGamePresetId = p.id;
        localStorage.setItem('chess_assist_active_game_preset', p.id);
        markFeatureTabs(); renderOpeningList(); renderPresetLists(); applyEngineStyle(); renderMenuHint();
        if (announce && !isPanelHidden) setStatus('🎛',
            `Пресет игры: ${p.name}${sourceChanged ? ' · источник движка — перезагрузи страницу' : ''}`, [], '#00d4ff');
    }
    function applyMenuPreset(p, announce) {
        if (!p || !p.data) return;
        if (featClassic) setClassicMode(false);
        const d = p.data;
        applyFlags(d.flags);
        applyUi(d.ui, false);
        activeBinds = Object.assign(defaultBinds(), d.binds || {});
        savePresets();
        activeMenuPresetId = p.id;
        localStorage.setItem('chess_assist_active_menu_preset', p.id);
        markFeatureTabs(); redrawActiveLine(); renderPresetLists(); renderMenuHint(); refreshPresetQuick();
        if (announce && !isPanelHidden) setStatus('🎛', `Пресет меню: ${p.name}`, [], '#00d4ff');
    }
    function renderPresetLists() {
        const gl = menuPanel.querySelector('#ca-game-presets');
        const ml = menuPanel.querySelector('#ca-menu-presets');
        const row = (p, kind) =>
            `<div class="ps-item${((kind === 'game' ? activeGamePresetId : activeMenuPresetId) === p.id) ? ' active' : ''}" data-id="${esc(p.id)}">` +
            `<span class="ps-name">${esc(p.name)}</span>` +
            `<span class="ps-tag">${p.system ? 'sys' : 'user'}</span>` +
            `<span class="ps-icon" data-act="edit" title="Редактировать">✎</span>` +
            (p.system
                ? `<span class="ps-icon" data-act="reset" title="Сбросить системный">⟲</span>`
                : `<span class="ps-icon del" data-act="del" title="Удалить">🗑</span>`) +
            `</div>`;
        if (gl) gl.innerHTML = allGamePresets().map(p => row(p, 'game')).join('');
        if (ml) ml.innerHTML = allMenuPresets().map(p => row(p, 'menu')).join('');
    }

    function renderMenuHint() {
        const el = menuPanel.querySelector('#ca-menu-hint');
        if (!el) return;
        const b = k => esc(bindLabel(k));
        el.innerHTML = [
            `${b('best')} — лучший ход · ${b('three')} — 3 хода вперёд`,
            `${b('forecast')} — прогноз · ${b('color')} — цвет · ${b('flip')} — переворот`,
            `${b('hide')} — скрыть всё · ${b('autoJ')} — авто-J · ${b('menu')} — меню · ${b('reset')} — сброс · ${b('forecastStop')} — стоп`,
            `${b('pawn')} — радар пешек · ${b('threat')} — угрозы · ${b('hang')} — висящие · ${b('gifts')} — подарки`,
            `${b('reply')} — ответ · ${b('only')} — единственный · ${b('combo')} — комбо`,
            `прогноз покадрово: ${b('forecastPause')} — пауза, ${b('forecastBack')} — назад, ${b('forecastNext')} — вперёд`,
            '💾 память: хэш 128–1024 МБ · кэш позиций ускоряет повторный поиск',
            '🎨 темы и «своё» время/глубина — вверху меню',
            '⚔️ борьба крутяк: 3 Stockfish с разными стилями голосуют за ход',
            '⏱ темп: blitz 0 мс, bullet 0–100 мс, slow 9 с и 12 линий',
            '🎛 пресеты: ✎ редактировать · 🗑 удалить свой · ⟲ сбросить системный',
            `🎲 рандом: ${randomStyle === 'human' ? 'человечный — по сложности хода соперника' : 'обычный — static/random'}`
        ].join('<br>');
    }
    function bindLabel(action) {
        const bs = canonBinds(activeBinds[action]);
        return bs.length ? bs.join(' / ') : 'нет';
    }
    function refreshPresetQuick() {
        const menuLabel = `Меню · ${bindLabel('menu')}`;
        const hideLabel = `Скрыть всё · ${bindLabel('hide')}`;
        const autoJLabel = `Авто-J · ${bindLabel('autoJ')}`;
        const autoMoveLabel = `Авто-ход · ${bindLabel('automove')}`;
        const menuBtn = menuPanel.querySelector('#ca-preset-toggle-menu');
        const hideBtn = menuPanel.querySelector('#ca-preset-hide-all');
        const ajBtn = menuPanel.querySelector('#ca-preset-auto-j');
        const amBtn = menuPanel.querySelector('#ca-preset-auto-move');
        if (menuBtn) menuBtn.textContent = menuLabel;
        if (hideBtn) hideBtn.textContent = hideLabel;
        if (ajBtn) ajBtn.textContent = autoJLabel;
        if (amBtn) amBtn.textContent = autoMoveLabel;
        const pmMenu = presetModal.querySelector('#ca-pm-menu');
        const pmHide = presetModal.querySelector('#ca-pm-hide');
        if (pmMenu) pmMenu.textContent = menuLabel;
        if (pmHide) pmHide.textContent = hideLabel;
    }
    menuPanel.querySelector('#ca-preset-toggle-menu').addEventListener('click', () => {
        markPresetUi();
        if (presetModal.classList.contains('visible')) closePresetEditor();
        openMenu();
    });
    menuPanel.querySelector('#ca-preset-hide-all').addEventListener('click', () => {
        markPresetUi();
        if (presetModal.classList.contains('visible')) closePresetEditor();
        togglePanel();
    });
    menuPanel.querySelector('#ca-preset-auto-j').addEventListener('click', () => {
        markPresetUi();
        featAutoJ = !featAutoJ;
        localStorage.setItem('chess_assist_feat_autoj', featAutoJ ? 'true' : 'false');
        autoJLastFen = '';
        markFeatureTabs();
        refreshPresetQuick();
        if (!isPanelHidden) setStatus('🤖', featAutoJ ? 'Авто-J вкл' : 'Авто-J выкл', [], '#00ff88');
    });
    menuPanel.querySelector('#ca-preset-auto-move').addEventListener('click', () => {
        markPresetUi();
        featAutoMove = !featAutoMove;
        localStorage.setItem('chess_assist_feat_automove', featAutoMove ? 'true' : 'false');
        if (!featAutoMove) cancelAutoMove();
        markFeatureTabs();
        refreshPresetQuick();
        if (!isPanelHidden) setStatus('🤖', featAutoMove ? 'Авто-ход вкл' : 'Авто-ход выкл', [], '#00d4ff');
    });
    refreshPresetQuick();
    renderMenuHint();

    const UI_FIELDS = [
        { k: 'accent',  label: 'Акцент',        type: 'color' },
        { k: 'accent2', label: '2-й акцент',    type: 'color' },
        { k: 'danger',  label: 'Опасное',       type: 'color' },
        { k: 'bg',      label: 'Фон',           type: 'color' },
        { k: 'text',    label: 'Текст',         type: 'color' },
        { k: 'muted',   label: 'Приглушённый',  type: 'color' },
        { k: 'alpha',   label: 'Прозрачность',  type: 'number', min: 0.4, max: 1, step: 0.02 },
        { k: 'radius',  label: 'Скругление',    type: 'number', min: 4, max: 20, step: 1 },
        { k: 'blur',    label: 'Блюр, px',      type: 'number', min: 0, max: 24, step: 1 },
        { k: 'font',    label: 'Масштаб',       type: 'number', min: 0.9, max: 1.15, step: 0.05 },
        { k: 'glow',    label: 'Свечение',      type: 'check' },
        { k: 'compact', label: 'Компактно',     type: 'check' },
        { k: 'motion',  label: 'Анимации',      type: 'check' },
        { k: 'stealth', label: 'Полное скрытие', type: 'check' }
    ];
    function applyUi(ui, announce) {
        uiCustom = Object.assign({}, DEFAULT_UI, ui || {});
        try { localStorage.setItem(UI_CUSTOM_KEY, JSON.stringify(uiCustom)); } catch (e) {}
        const st = overlayHost.style;
        const ac = hexToRgb(uiCustom.accent), ac2 = hexToRgb(uiCustom.accent2);
        const dg = hexToRgb(uiCustom.danger), bg = hexToRgb(uiCustom.bg);
        st.setProperty('--ca-accent', uiCustom.accent);
        st.setProperty('--ca-accent-rgb', ac.join(','));
        st.setProperty('--ca-accent-2', uiCustom.accent2);
        st.setProperty('--ca-danger', uiCustom.danger);
        st.setProperty('--ca-danger-rgb', dg.join(','));
        st.setProperty('--ca-bg', uiCustom.bg);
        st.setProperty('--ca-bg-rgb', bg.join(','));
        st.setProperty('--ca-alpha', String(uiCustom.alpha));
        st.setProperty('--ca-text', uiCustom.text);
        st.setProperty('--ca-muted', uiCustom.muted);
        st.setProperty('--ca-border', uiCustom.border || DEFAULT_UI.border);
        st.setProperty('--ca-radius', `${uiCustom.radius}px`);
        st.setProperty('--ca-radius-sm', `${Math.max(4, Math.round(uiCustom.radius * 0.66))}px`);
        st.setProperty('--ca-blur', `${uiCustom.blur}px`);
        st.setProperty('--ca-font', String(uiCustom.font));
        st.setProperty('--ca-glow', uiCustom.glow ? `0 8px 32px rgba(${bg[0]},${bg[1]},${bg[2]},0.75)` : 'none');
        overlayHost.dataset.uiCompact = uiCustom.compact ? '1' : '0';
        overlayHost.dataset.uiMotion = uiCustom.motion ? '1' : '0';
        setPanelHidden(uiCustom.stealth);
        refreshUiControls();
        if (announce && !isPanelHidden) setStatus('🎨', `Оформление: ${uiCustom.accent}`, [], '#00d4ff');
    }
    function refreshUiControls() {
        const map = {
            accent: ['#ca-ui-accent', 'value'], accent2: ['#ca-ui-accent2', 'value'],
            danger: ['#ca-ui-danger', 'value'], bg: ['#ca-ui-bg', 'value'],
            text: ['#ca-ui-text', 'value'], muted: ['#ca-ui-muted', 'value'],
            alpha: ['#ca-ui-alpha', 'value'], radius: ['#ca-ui-radius', 'value'],
            blur: ['#ca-ui-blur', 'value'], font: ['#ca-ui-font', 'value'],
            glow: ['#ca-ui-glow', 'checked'], compact: ['#ca-ui-compact', 'checked'],
            motion: ['#ca-ui-motion', 'checked'],
            stealth: ['#ca-ui-stealth', 'checked']
        };
        Object.keys(map).forEach(k => {
            const el = menuPanel.querySelector(map[k][0]);
            if (el) el[map[k][1]] = uiCustom[k];
        });
    }
    function saveUiToActivePreset() {
        const p = findPreset('menu', activeMenuPresetId);
        if (!p) return;
        if (p.system) {
            menuOverrides[p.id] = Object.assign({}, menuOverrides[p.id] || {}, { name: p.name, data: Object.assign({}, p.data, { ui: uiCustom }) });
        } else {
            const u = userMenuPresets.find(x => x.id === p.id);
            if (u) u.data = Object.assign({}, u.data, { ui: uiCustom });
        }
        savePresets(); renderPresetLists();
    }
    Object.keys({
        accent: 1, accent2: 1, danger: 1, bg: 1, text: 1, muted: 1,
        alpha: 1, radius: 1, blur: 1, font: 1, glow: 1, compact: 1, motion: 1, stealth: 1
    }).forEach(k => {
        const el = menuPanel.querySelector('#ca-ui-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase()));
        if (!el) return;
        el.addEventListener('input', () => {
            uiCustom[k] = (el.type === 'checkbox') ? el.checked
                : (el.type === 'color' ? el.value : parseFloat(el.value));
            applyUi(uiCustom, false);
            saveUiToActivePreset();
        });
    });
    const GAME_FIELDS = [
        { k: 'engineStyle', label: 'Стиль', type: 'select', options: Object.keys(STYLE_NAMES).map(k => [k, STYLE_NAMES[k]]) },
        { k: 'styleMode', label: 'Режим стиля', type: 'select', options: [['algorithm', 'Алгоритм'], ['contempt', 'Contempt']] },
        { k: 'tempoMode', label: 'Темп', type: 'select', options: Object.keys(TEMPO).map(k => [k, TEMPO[k].label]) },
        { k: 'styleTemp', label: 'Temperature', type: 'number', min: 0, max: 100, step: 5 },
        { k: 'styleAggro', label: 'Агрессия', type: 'number', min: 0, max: 100, step: 5 },
        { k: 'styleSac', label: 'Бюджет жертвы, cp', type: 'number', min: 0, max: 900, step: 10 },
        { k: 'time', label: 'Время J, мс', type: 'number', min: 100, max: 120000, step: 100 },
        { k: 'depth', label: 'Глубина', type: 'number', min: 4, max: 500, step: 1 },
        { k: 'hash', label: 'Память, МБ', type: 'select', options: HASH_OPTIONS.map(h => [h, `${h} МБ`]) },
        { k: 'engineSource', label: 'Источник движка', type: 'select', options: [['github', 'GitHub'], ['nnue', 'NNUE'], ['local', 'Локальный']] },
        { k: 'side', label: 'Сторона', type: 'select', options: [['w', 'Белые'], ['b', 'Чёрные'], ['auto', 'Авто']] },
        { k: 'cat', label: 'Категория', type: 'select', options: [['all', 'Все'], ['aggressive', 'Агрессивный'], ['trap', 'Ловушка'], ['mate', 'Мат'], ['classic', 'Классика'], ['positional', 'Позиция']] },
        { k: 'opening', label: 'Дебют', type: 'select', options: [['auto', '🔍 Авто'], ['none', '— движок сам —']].concat(Object.keys(OPENING_META).map(k => [k, OPENING_META[k].name])) },
        { k: 'delayA', label: 'Задержка от, с', type: 'number', min: 0, max: 30, step: 0.1 },
        { k: 'delayB', label: 'Задержка до, с', type: 'number', min: 0, max: 30, step: 0.1 },
        { k: 'autoMoveMode', label: 'Режим авто', type: 'select', options: [['normal', 'Обычный'], ['pre', 'ПреМув'], ['analysis', 'Анализ']] },
        { k: 'randomStyle', label: 'Стиль рандома', type: 'select', options: [['plain', 'обычный'], ['human', 'человечный']] },
        { k: 'randomWindow', label: 'Окно рандома, cp', type: 'number', min: 0, max: 500, step: 5 },
        { k: 'humanWeight', label: 'Вес сложности, %', type: 'number', min: 0, max: 200, step: 5 },
        { k: 'humanJitter', label: 'Джиттер, %', type: 'number', min: 0, max: 100, step: 5 }
    ];
    const pmTitle = presetModal.querySelector('#ca-pm-title');
    const pmSub = presetModal.querySelector('#ca-pm-sub');
    const pmBody = presetModal.querySelector('#ca-pm-body');
    const pmDelete = presetModal.querySelector('#ca-pm-delete');
    const pmReset = presetModal.querySelector('#ca-pm-reset');
    let pmContext = null;

    function fieldHtml(f, value) {
        const id = `pmf_${f.k}`;
        let input;
        if (f.type === 'select') {
            input = `<select id="${id}">` + f.options.map(o =>
                `<option value="${esc(o[0])}"${String(value) === String(o[0]) ? ' selected' : ''}>${esc(o[1])}</option>`).join('') + `</select>`;
        } else if (f.type === 'check') {
            input = `<input id="${id}" type="checkbox"${value ? ' checked' : ''}>`;
        } else {
            input = `<input id="${id}" type="${f.type}" value="${esc(value)}"` +
                (f.min !== undefined ? ` min="${f.min}"` : '') +
                (f.max !== undefined ? ` max="${f.max}"` : '') +
                (f.step !== undefined ? ` step="${f.step}"` : '') + `>`;
        }
        return `<div class="preset-field"><label for="${id}">${esc(f.label)}</label>${input}</div>`;
    }
    function flagsHtml(flags) {
        return `<div class="preset-section">Фишки</div><div class="preset-flags">` +
            ALL_FLAG_KEYS.map(k =>
                `<label><input type="checkbox" data-flag="${k}"${flags && flags[k] ? ' checked' : ''}>${esc(FLAG_LABELS[k] || k)}</label>`).join('') +
            `</div>`;
    }
    function openPresetEditor(kind, id, isNew) {
        markPresetUi();
        const p = isNew ? null : findPreset(kind, id);
        if (!isNew && !p) return;
        const data = isNew
            ? (kind === 'game' ? gameDataFromCurrent() : menuDataFromCurrent())
            : p.data;
        pmContext = { kind, id: isNew ? '' : id, system: !!(p && p.system), isNew };
        pmTitle.textContent = isNew ? 'Новый пресет' : `Пресет: ${p.name}`;
        pmSub.textContent = kind === 'game'
            ? 'Игровой пресет: стиль, темп, задержки и фишки.'
            : 'Пресет меню: фишки и кейбинды. Несколько клавиш на команду — через пробел/запятую; одну клавишу можно дать нескольким командам.';
        let html = `<div class="preset-field"><label for="pmf_name">Название</label><input id="pmf_name" type="text" value="${esc(isNew ? (kind === 'game' ? 'Мой пресет' : 'Моё меню') : p.name)}"></div>`;
        if (kind === 'game') {
            html += `<div class="preset-section">Игра</div><div class="preset-grid">` +
                GAME_FIELDS.map(f => fieldHtml(f, data[f.k])).join('') + `</div>` + flagsHtml(data.flags);
        } else {
            html += flagsHtml(data.flags);
            html += `<div class="preset-section">Оформление</div><div class="preset-grid">` +
                UI_FIELDS.map(f => fieldHtml(f, (data.ui || uiCustom)[f.k])).join('') + `</div>`;
            html += `<div class="preset-section">Кейбинды</div><div class="preset-grid">` +
                BIND_ACTIONS.map(a => fieldHtml({ k: 'bind_' + a.id, label: a.label, type: 'text' }, (data.binds || {})[a.id] || '')).join('') + `</div>`;
        }
        pmBody.innerHTML = html;
        pmDelete.style.display = (p && !p.system) ? '' : 'none';
        pmReset.style.display = (p && p.system) ? '' : 'none';
        presetModal.classList.add('visible');
    }
    function closePresetEditor() {
        markPresetUi();
        presetModal.classList.remove('visible');
        pmContext = null;
    }
    function readEditorData() {
        const name = pmBody.querySelector('#pmf_name').value.trim() || 'Без имени';
        const flags = {};
        pmBody.querySelectorAll('[data-flag]').forEach(el => { flags[el.dataset.flag] = !!el.checked; });
        if (pmContext.kind === 'game') {
            const d = {};
            GAME_FIELDS.forEach(f => {
                const el = pmBody.querySelector('#pmf_' + f.k);
                d[f.k] = f.type === 'number' ? parseFloat(el.value) : el.value;
            });
            d.flags = flags;
            return { name, data: d };
        }
        const binds = {};
        BIND_ACTIONS.forEach(a => {
            const el = pmBody.querySelector('#pmf_bind_' + a.id);
            binds[a.id] = el ? canonBinds(el.value.slice(0, 40)).join(' ') : '';
        });
        const ui = {};
        UI_FIELDS.forEach(f => {
            const el = pmBody.querySelector('#pmf_' + f.k);
            if (!el) return;
            ui[f.k] = f.type === 'check' ? !!el.checked
                : (f.type === 'color' ? el.value : parseFloat(el.value));
        });
        return { name, data: { flags, binds, ui } };
    }
    function bindsValid(data) {
        // дубли разрешены: одна клавиша может запускать несколько команд
        return '';
    }
    function saveEditor() {
        if (!pmContext) return;
        const { name, data } = readEditorData();
        if (pmContext.kind === 'menu') {
            const err = bindsValid(data);
            if (err) { pmSub.textContent = err; return; }
        }
        const kind = pmContext.kind;
        let targetId = pmContext.id;
        if (kind === 'game') {
            if (pmContext.system) {
                gameOverrides[pmContext.id] = { name, data };
            } else if (pmContext.isNew) {
                targetId = 'g' + Date.now().toString(36);
                (userGamePresets = Array.isArray(userGamePresets) ? userGamePresets : []).push({ id: targetId, name, system: false, data });
            } else {
                const p = userGamePresets.find(x => x.id === pmContext.id);
                if (p) { p.name = name; p.data = data; }
            }
        } else {
            if (pmContext.system) {
                menuOverrides[pmContext.id] = { name, data };
            } else if (pmContext.isNew) {
                targetId = 'm' + Date.now().toString(36);
                (userMenuPresets = Array.isArray(userMenuPresets) ? userMenuPresets : []).push({ id: targetId, name, system: false, data });
            } else {
                const p = userMenuPresets.find(x => x.id === pmContext.id);
                if (p) { p.name = name; p.data = data; }
            }
        }
        savePresets();
        closePresetEditor();
        const saved = findPreset(kind, targetId);
        if (kind === 'game') applyGamePreset(saved, true);
        else applyMenuPreset(saved, true);
    }
    function deleteEditor() {
        if (!pmContext || pmContext.system || pmContext.isNew) return;
        if (pmContext.kind === 'game') {
            userGamePresets = userGamePresets.filter(x => x.id !== pmContext.id);
            if (activeGamePresetId === pmContext.id) { activeGamePresetId = ''; localStorage.removeItem('chess_assist_active_game_preset'); }
        } else {
            userMenuPresets = userMenuPresets.filter(x => x.id !== pmContext.id);
            if (activeMenuPresetId === pmContext.id) { activeMenuPresetId = ''; localStorage.removeItem('chess_assist_active_menu_preset'); }
        }
        savePresets();
        closePresetEditor();
        renderPresetLists();
    }
    function resetEditor() {
        if (!pmContext || !pmContext.system) return;
        if (pmContext.kind === 'game') { delete gameOverrides[pmContext.id]; }
        else { delete menuOverrides[pmContext.id]; }
        savePresets();
        const id = pmContext.id, kind = pmContext.kind;
        closePresetEditor();
        const p = findPreset(kind, id);
        if (kind === 'game') applyGamePreset(p, true); else applyMenuPreset(p, true);
    }
    presetModal.querySelector('#ca-pm-save').addEventListener('click', saveEditor);
    presetModal.querySelector('#ca-pm-cancel').addEventListener('click', closePresetEditor);
    presetModal.querySelector('#ca-pm-menu').addEventListener('click', () => { closePresetEditor(); openMenu(); });
    presetModal.querySelector('#ca-pm-hide').addEventListener('click', () => { closePresetEditor(); togglePanel(); });
    pmDelete.addEventListener('click', deleteEditor);
    pmReset.addEventListener('click', resetEditor);
    presetModal.addEventListener('click', (e) => { if (e.target === presetModal) closePresetEditor(); });

    function hookPresetList(selector, kind) {
        const list = menuPanel.querySelector(selector);
        if (!list) return;
        list.addEventListener('click', (e) => {
            markPresetUi();
            const icon = e.target.closest('.ps-icon');
            const item = e.target.closest('.ps-item');
            if (!item) return;
            const id = item.dataset.id;
            if (icon) {
                const act = icon.dataset.act;
                if (act === 'edit') openPresetEditor(kind, id, false);
                else if (act === 'del' || act === 'reset') {
                    if (kind === 'game') {
                        if (act === 'del') { userGamePresets = userGamePresets.filter(x => x.id !== id); if (activeGamePresetId === id) { activeGamePresetId = ''; localStorage.removeItem('chess_assist_active_game_preset'); } }
                        else delete gameOverrides[id];
                    } else {
                        if (act === 'del') { userMenuPresets = userMenuPresets.filter(x => x.id !== id); if (activeMenuPresetId === id) { activeMenuPresetId = ''; localStorage.removeItem('chess_assist_active_menu_preset'); } }
                        else delete menuOverrides[id];
                    }
                    savePresets(); renderPresetLists();
                    const p = findPreset(kind, id);
                    if (p) { if (kind === 'game') applyGamePreset(p, false); else applyMenuPreset(p, false); }
                }
                return;
            }
            const p = findPreset(kind, id);
            if (!p) return;
            if (kind === 'game') applyGamePreset(p, true); else applyMenuPreset(p, true);
        });
    }
    hookPresetList('#ca-game-presets', 'game');
    hookPresetList('#ca-menu-presets', 'menu');
    menuPanel.querySelector('#ca-game-preset-add').addEventListener('click', () => openPresetEditor('game', '', true));
    menuPanel.querySelector('#ca-menu-preset-add').addEventListener('click', () => openPresetEditor('menu', '', true));
    menuPanel.querySelector('#ca-presets-json').addEventListener('click', () => {
        markPresetUi();
        const payload = JSON.stringify({
            game: userGamePresets, menu: userMenuPresets,
            gameOverrides, menuOverrides, binds: activeBinds, ui: uiCustom
        }, null, 2);
        const raw = window.prompt('Скопируй или вставь JSON пресетов', payload);
        if (raw === null) return;
        try {
            const j = JSON.parse(raw);
            if (Array.isArray(j.game)) userGamePresets = j.game;
            if (Array.isArray(j.menu)) userMenuPresets = j.menu;
            if (j.gameOverrides && typeof j.gameOverrides === 'object') gameOverrides = j.gameOverrides;
            if (j.menuOverrides && typeof j.menuOverrides === 'object') menuOverrides = j.menuOverrides;
            if (j.binds && typeof j.binds === 'object') activeBinds = Object.assign(defaultBinds(), j.binds);
            if (j.ui && typeof j.ui === 'object') applyUi(j.ui, false);
            savePresets(); renderPresetLists(); renderMenuHint();
            const gp = findPreset('game', activeGamePresetId);
            const mp = findPreset('menu', activeMenuPresetId);
            if (gp) applyGamePreset(gp, false);
            if (mp) applyMenuPreset(mp, false);
            if (!isPanelHidden) setStatus('⇅', 'Пресеты импортированы', [], '#00ff88');
        } catch (e) {
            if (!isPanelHidden) setStatus('⇅', 'JSON не распознан', [], '#ff5c5c');
        }
    });

    const randomStyleTabs = menuPanel.querySelector('#ca-random-style-tabs');
    markTabs(randomStyleTabs, randomStyle);
    randomStyleTabs.addEventListener('click', (e) => {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        randomStyle = tab.dataset.v === 'human' ? 'human' : 'plain';
        localStorage.setItem('chess_assist_random_style', randomStyle);
        markTabs(randomStyleTabs, randomStyle);
        autoDelayStatus();
    });
    renderPresetLists();

    // ── настройки движка и фишек ─────────────────────────────────
    const featureTabs = menuPanel.querySelector('#ca-feature-tabs');
    const radarTabs = menuPanel.querySelector('#ca-radar-tabs');
    const utilTabs = menuPanel.querySelector('#ca-util-tabs');
    const funTabs = menuPanel.querySelector('#ca-fun-tabs');
    const bottomTabs = menuPanel.querySelector('#ca-bottom-tabs');
    const autoDelayAInput = menuPanel.querySelector('#ca-auto-delay-a');
    const autoDelayBInput = menuPanel.querySelector('#ca-auto-delay-b');
    const timeSelect = menuPanel.querySelector('#ca-time');
    const depthSelect = menuPanel.querySelector('#ca-depth');
    const hashSelect = menuPanel.querySelector('#ca-hash');
    const themeSelect = menuPanel.querySelector('#ca-theme');
    const engineSrcSelect = menuPanel.querySelector('#ca-engine-src');
    const timeCustomInput = menuPanel.querySelector('#ca-time-custom');
    const depthCustomInput = menuPanel.querySelector('#ca-depth-custom');
    const engineCustomBox = menuPanel.querySelector('.engine-custom');

    TIME_OPTIONS.forEach(t => {
        const o = document.createElement('option');
        o.value = String(t);
        o.textContent = `${(t / 1000).toFixed(t % 1000 === 0 ? 0 : 1)} с`;
        timeSelect.appendChild(o);
    });
    DEPTH_OPTIONS.forEach(d => {
        const o = document.createElement('option');
        o.value = String(d);
        o.textContent = d === 86 ? 'глубина: авто' : `глубина d${d}`;
        depthSelect.appendChild(o);
    });
    HASH_OPTIONS.forEach(h => {
        const o = document.createElement('option');
        o.value = String(h);
        o.textContent = `${h} МБ`;
        hashSelect.appendChild(o);
    });
    timeSelect.appendChild(new Option('своё…', 'custom'));
    depthSelect.appendChild(new Option('своя…', 'custom'));
    THEMES.forEach(t => themeSelect.appendChild(new Option(t.name, t.id)));
    timeSelect.value = timeIsCustom ? 'custom' : String(engineMoveTime);
    depthSelect.value = depthIsCustom ? 'custom' : String(engineDepth);
    hashSelect.value = String(engineHash);
    themeSelect.value = uiTheme;
    engineSrcSelect.value = engineSource;
    engineSrcSelect.addEventListener('change', () => {
        engineSource = ['local', 'github', 'nnue'].includes(engineSrcSelect.value) ? engineSrcSelect.value : 'github';
        localStorage.setItem('chess_assist_engine_src', engineSource);
        localStorage.setItem('chess_assist_engine_src_v2', '1');
        if (!isPanelHidden) setStatus('🔄', `Источник: ${engineSource === 'local' ? 'локальный wasm' : 'GitHub'} · перезагрузи страницу`, [], '#fbbf24');
    });
    timeCustomInput.value = String(engineMoveTime);
    depthCustomInput.value = String(engineDepth);
    function updateCustomBox() {
        engineCustomBox.classList.toggle('visible', timeSelect.value === 'custom' || depthSelect.value === 'custom');
        timeCustomInput.parentElement.style.display = timeSelect.value === 'custom' ? '' : 'none';
        depthCustomInput.parentElement.style.display = depthSelect.value === 'custom' ? '' : 'none';
    }
    updateCustomBox();

    autoDelayAInput.value = String(autoDelayA);
    autoDelayBInput.value = isFinite(autoDelayB) ? String(autoDelayB) : '';
    function autoDelayStatus() {
        if (!isPanelHidden) setStatus('⏱',
            `${isFinite(autoDelayB) && autoDelayB > autoDelayA ? `Задержка: ${autoDelayA}–${autoDelayB} с` : `Задержка: ${autoDelayA} с`} · ${randomStyle === 'human' ? 'человечный рандом' : 'обычный рандом'}`, [], '#00d4ff');
    }
    autoDelayAInput.addEventListener('change', () => {
        const v = parseFloat(autoDelayAInput.value);
        autoDelayA = isFinite(v) && v >= 0 ? v : 0.4;
        autoDelayAInput.value = String(autoDelayA);
        localStorage.setItem('chess_assist_automove_delay_a', String(autoDelayA));
        autoDelayStatus();
    });
    autoDelayBInput.addEventListener('change', () => {
        const v = parseFloat(autoDelayBInput.value);
        if (isFinite(v) && v > 0) {
            autoDelayB = v;
            localStorage.setItem('chess_assist_automove_delay_b', String(autoDelayB));
        } else {
            autoDelayB = NaN;
            localStorage.removeItem('chess_assist_automove_delay_b');
        }
        autoDelayBInput.value = isFinite(autoDelayB) ? String(autoDelayB) : '';
        autoDelayStatus();
    });

    themeSelect.addEventListener('change', () => {
        uiTheme = themeSelect.value;
        localStorage.setItem('chess_assist_theme', uiTheme);
        overlayHost.dataset.theme = uiTheme;
        ensureMonoFonts();
        if (!isPanelHidden) setStatus('🎨', `Тема: ${(THEMES.find(t => t.id === uiTheme) || {}).name || uiTheme}`, [], '#fbbf24');
    });

    function markFeatureTabs() {
        [featureTabs, radarTabs, utilTabs, funTabs, bottomTabs].forEach(container => {
            if (!container) return;
            container.querySelectorAll('.tab').forEach(t => {
                const v = t.dataset.v;
                const featMap = {
                    combo: featCombo,
                    king: featKing, stale: featStale, eval: featEval, rating: featRating,
                    check: featNextCheck, graph: featGraph, alerts: featAlerts, sound: featSound,
                    confetti: featConfetti, mood: featMood, chat: featChat, shake: featShake,
                    pawn: featPawnRadar, threat: featThreatRadar, hang: featHang, reply: featReply, only: featOnly,
                    autoj: featAutoJ, classic: featClassic, cache: featCache,
                    gifts: featGifts, bookline: featBookLine, bookall: featBookAll,
                    repeat: featRepeat, clock: featMoveClock, material: featMaterial, random: featRandom,
                    coords: featCoords, pawnstruct: featPawnStruct, fastrating: featFastRating, movelog: featMoveLog,
                    rumble: featRumble, roundask: featRoundAsk, keysonly: featKeysOnly,
                    automove: featAutoMove, hiddenrun: featHiddenRun, matehunt: featMateHunt
                };
                const on = !!featMap[v];
                t.classList.toggle('active', on);
            });
        });
    }
    markFeatureTabs();
    if (featClassic) {
        // восстановить режим «классика» после перезагрузки страницы
        classicSnapshot = {};
        CLASSIC_NEW_KEYS.forEach(k => { classicSnapshot[k] = getFeatureFlag(k); });
        CLASSIC_NEW_KEYS.forEach(k => setFeatureFlag(k, false));
        CLASSIC_CORE_KEYS.forEach(k => setFeatureFlag(k, true));
        markFeatureTabs();
    }

    function redrawActiveLine() {
        if (!activeLine.length) return;
        refreshKingMark(lineBaseFen);
        highlightMove(activeLine, currentMode === 'k', false, false, leadsToStalemate(lineBaseFen, activeLine[0]));
    }

    function onFeatureTabClick(e) {
        const tab = e.target.closest('.tab');
        if (!tab) return;
        const v = tab.dataset.v;
        if (v === 'combo') { setCombo(!featCombo); return; }
        if (v === 'king') {
            featKing = !featKing;
            localStorage.setItem('chess_assist_feat_king', featKing ? 'true' : 'false');
            if (!featKing) kingMark = null;
        } else if (v === 'stale') {
            featStale = !featStale;
            localStorage.setItem('chess_assist_feat_stale', featStale ? 'true' : 'false');
            if (featStale && activeLine.length) updateStaleRadar(lineBaseFen);
            else if (!featStale) { staleRadarFen = ''; staleRadarMoves = []; }
        } else if (v === 'rating') {
            featRating = !featRating;
            localStorage.setItem('chess_assist_feat_rating', featRating ? 'true' : 'false');
            ratingManualOff = !featRating;
            localStorage.setItem('chess_assist_rating_manual_off', ratingManualOff ? 'true' : 'false');
            if (!featRating) {
                clearQualityBadge();
                baselineEval = null;
                suggestBadge = null;
                queuedMoveCheck = null;
            }
        } else if (v === 'check') {
            featNextCheck = !featNextCheck;
            localStorage.setItem('chess_assist_feat_check', featNextCheck ? 'true' : 'false');
            if (!featNextCheck) nextCheckSqs = [];
            if (featNextCheck && activeLine.length) {
                nextCheckSqs = computeNextCheckSqs(lineBaseFen, activeLine.slice(0, 1));
            }
        } else if (v === 'graph') {
            featGraph = !featGraph;
            localStorage.setItem('chess_assist_feat_graph', featGraph ? 'true' : 'false');
            renderInsight();
        } else if (v === 'alerts') {
            featAlerts = !featAlerts;
            localStorage.setItem('chess_assist_feat_alerts', featAlerts ? 'true' : 'false');
            if (!featAlerts) alertBanner.classList.remove('show');
        } else if (v === 'eval') {
            featEval = !featEval;
            localStorage.setItem('chess_assist_feat_eval', featEval ? 'true' : 'false');
        } else if (v === 'sound') {
            featSound = !featSound;
            localStorage.setItem('chess_assist_feat_sound', featSound ? 'true' : 'false');
            if (featSound) { ensureAudio(); playBeep(true); }
        } else if (v === 'confetti') {
            featConfetti = !featConfetti;
            localStorage.setItem('chess_assist_feat_confetti', featConfetti ? 'true' : 'false');
            if (featConfetti) celebrate(false);
        } else if (v === 'mood') {
            featMood = !featMood;
            localStorage.setItem('chess_assist_feat_mood', featMood ? 'true' : 'false');
            renderMood();
        } else if (v === 'chat') {
            featChat = !featChat;
            localStorage.setItem('chess_assist_feat_chat', featChat ? 'true' : 'false');
            if (featChat) sayChat('myBrilliant');
            else chatBubble.classList.remove('show');
        } else if (v === 'pawn') {
            featPawnRadar = !featPawnRadar;
            localStorage.setItem('chess_assist_feat_pawn', featPawnRadar ? 'true' : 'false');
            if (featPawnRadar) { pawnRadarFen = ''; renderPawnRadar(); }
            else pawnLayer.innerHTML = '';
        } else if (v === 'threat') {
            featThreatRadar = !featThreatRadar;
            localStorage.setItem('chess_assist_feat_threat', featThreatRadar ? 'true' : 'false');
            if (featThreatRadar) { threatRadarFen = ''; renderThreatRadar(); }
            else threatLayer.innerHTML = '';
        } else if (v === 'hang') {
            featHang = !featHang;
            localStorage.setItem('chess_assist_feat_hang', featHang ? 'true' : 'false');
            if (featHang) { hangFen = ''; renderHang(); }
            else hangLayer.innerHTML = '';
        } else if (v === 'reply') {
            featReply = !featReply;
            localStorage.setItem('chess_assist_feat_reply', featReply ? 'true' : 'false');
            if (!featReply) clearReply();
        } else if (v === 'only') {
            featOnly = !featOnly;
            localStorage.setItem('chess_assist_feat_only', featOnly ? 'true' : 'false');
        } else if (v === 'autoj') {
            featAutoJ = !featAutoJ;
            localStorage.setItem('chess_assist_feat_autoj', featAutoJ ? 'true' : 'false');
            autoJLastFen = '';
            if (!isPanelHidden) setStatus('🤖', featAutoJ ? 'Авто-J вкл' : 'Авто-J выкл', [], '#00ff88');
        } else if (v === 'classic') {
            setClassicMode(!featClassic);
            return;
        } else if (v === 'cache') {
            featCache = !featCache;
            localStorage.setItem('chess_assist_feat_cache', featCache ? 'true' : 'false');
            if (!featCache) engineCache.clear();
            if (!isPanelHidden) setStatus('💾', featCache ? `Кэш вкл · ${engineCache.size} позиций` : 'Кэш выкл', [], '#fbbf24');
        } else if (v === 'gifts') {
            featGifts = !featGifts;
            localStorage.setItem('chess_assist_feat_gifts', featGifts ? 'true' : 'false');
            if (featGifts) { giftFen = ''; renderGifts(); } else giftLayer.innerHTML = '';
            if (!isPanelHidden) setStatus('🎁', featGifts ? `Подарки: ${giftCount}` : 'Подарки выкл', [], '#00ff88');
        } else if (v === 'bookline') {
            featBookLine = !featBookLine;
            localStorage.setItem('chess_assist_feat_bookline', featBookLine ? 'true' : 'false');
            if (!featBookLine) hideBookLine();
        } else if (v === 'bookall') {
            featBookAll = !featBookAll;
            localStorage.setItem('chess_assist_feat_bookall', featBookAll ? 'true' : 'false');
            if (!isPanelHidden) setStatus('📚', featBookAll ? 'Все дебюты на ход: вкл' : 'Все дебюты: выкл', [], '#f0a35e');
        } else if (v === 'roundask') {
            featRoundAsk = !featRoundAsk;
            localStorage.setItem('chess_assist_feat_roundask', featRoundAsk ? 'true' : 'false');
            if (!featRoundAsk) { roundModalOpen = false; roundModal.classList.remove('visible'); }
            if (!isPanelHidden) setStatus('🔁', featRoundAsk ? 'Новый раунд: спрашивать цвет' : 'Подтверждение раунда: выкл', [], '#fbbf24');
        } else if (v === 'automove') {
            featAutoMove = !featAutoMove;
            localStorage.setItem('chess_assist_feat_automove', featAutoMove ? 'true' : 'false');
            if (!featAutoMove) cancelAutoMove();
            if (!isPanelHidden) setStatus('🤖', featAutoMove ? 'Авто-ход: вкл (будет жать клетки)' : 'Авто-ход: выкл', [], '#00d4ff');
        } else if (v === 'matehunt') {
            featMateHunt = !featMateHunt;
            localStorage.setItem('chess_assist_feat_matehunt', featMateHunt ? 'true' : 'false');
            if (!isPanelHidden) setStatus('♜', featMateHunt ? 'Глубокий поиск мата: вкл' : 'Глубокий поиск мата: выкл', [], '#00d4ff');
        } else if (v === 'hiddenrun') {
            featHiddenRun = !featHiddenRun;
            localStorage.setItem('chess_assist_feat_hiddenrun', featHiddenRun ? 'true' : 'false');
            if (!isPanelHidden) setStatus('🙈', featHiddenRun ? 'Работа при скрытом меню: вкл' : 'Работа при скрытом меню: выкл', [], '#00d4ff');
        } else if (v === 'keysonly') {
            // безопасный режим и «классика» блокируют одни и те же клавиши —
            // снимаем классику, иначе выключение ничего не изменит
            if (featClassic) setClassicMode(false);
            featKeysOnly = !featKeysOnly;
            localStorage.setItem('chess_assist_feat_keysonly', featKeysOnly ? 'true' : 'false');
            if (!isPanelHidden) setStatus('🔑',
                featKeysOnly ? 'Только бинды J K F1 F2 F3 [ O'
                    : 'Все бинды включены' + (featRoundAsk ? ' (цвет/переворот заблокированы 🔁)' : ''), [], '#fbbf24');
        } else if (v === 'rumble') {
            featRumble = !featRumble;
            localStorage.setItem('chess_assist_feat_rumble', featRumble ? 'true' : 'false');
            if (featRumble) ensureRumbleWorkers(); else stopRumbleWorkers();
            if (!isPanelHidden) setStatus('⚔️', featRumble ? `Борьба вкл · ${RUMBLE_SIZE} движка` : 'Борьба выкл', [], '#ff9e64');
        } else if (['repeat','clock','material','random','coords','pawnstruct','fastrating','movelog'].includes(v)) {
            let val;
            switch (v) {
                case 'repeat': featRepeat = !featRepeat; val = featRepeat; break;
                case 'clock': featMoveClock = !featMoveClock; val = featMoveClock; break;
                case 'material': featMaterial = !featMaterial; val = featMaterial; break;
                case 'random': featRandom = !featRandom; val = featRandom; break;
                case 'coords': featCoords = !featCoords; val = featCoords; break;
                case 'pawnstruct': featPawnStruct = !featPawnStruct; val = featPawnStruct; break;
                case 'fastrating': featFastRating = !featFastRating; val = featFastRating; break;
                default: featMoveLog = !featMoveLog; val = featMoveLog;
            }
            localStorage.setItem(`chess_assist_feat_${v}`, val ? 'true' : 'false');
            if (v === 'coords') renderCoords();
            if (['clock','material','pawnstruct','movelog'].includes(v)) renderInsight();
        } else {
            featShake = !featShake;
            localStorage.setItem('chess_assist_feat_shake', featShake ? 'true' : 'false');
            if (featShake) flashScreen('rgba(0,220,255,0.4)');
            else fxFlash.classList.remove('show');
        }
        markFeatureTabs();
        redrawActiveLine();
        if (!isPanelHidden) {
            const on = [featCombo ? 'КОМБО' : '', featKing ? 'король' : '', featStale ? 'пат-радар' : '', featEval ? 'оценка' : '',
                featRating ? 'ходы' : '', featNextCheck ? 'шах' : '', featGraph ? 'график' : '',
                featAlerts ? 'зевки' : '', featSound ? 'звук' : '', featConfetti ? 'конфетти' : '',
                featMood ? 'настроение' : '', featChat ? 'комментатор' : '', featShake ? 'вспышка' : '',
                featPawnRadar ? 'пешки' : '', featThreatRadar ? 'угрозы' : '', featHang ? 'висящие' : '',
                featReply ? 'ответ' : '', featOnly ? 'единственный' : '', featAutoJ ? 'авто-J' : '',
                featClassic ? 'КЛАССИКА' : '', featCache ? 'кэш' : '', featGifts ? 'подарки' : '',
                featBookLine ? 'линия' : '', featBookAll ? 'все дебюты' : '',
                featRepeat ? 'повтор' : '', featMoveClock ? 'таймер' : '',
                featMaterial ? 'материал' : '', featRandom ? 'рандом' : '', featCoords ? 'координаты' : '',
                featPawnStruct ? 'пешки+' : '', featFastRating ? 'быстро' : '', featMoveLog ? 'лента' : '',
                featRumble ? 'борьба⚔️' : '', featRoundAsk ? 'новый раунд🔁' : '',
                featAutoMove ? 'авто-ход🤖' : '', featHiddenRun ? 'скрытно🙈' : '', featMateHunt ? 'мат♜' : '', featKeysOnly ? 'только бинды🔑' : ''].filter(Boolean);
            setStatus('⚙', `Фишки: ${on.length ? on.join(', ') : 'выкл'}`, [], '#fbbf24');
        }
    }
    if (featureTabs) featureTabs.addEventListener('click', onFeatureTabClick);
    if (radarTabs) radarTabs.addEventListener('click', onFeatureTabClick);
    if (utilTabs) utilTabs.addEventListener('click', onFeatureTabClick);
    if (funTabs) funTabs.addEventListener('click', onFeatureTabClick);
    if (bottomTabs) bottomTabs.addEventListener('click', onFeatureTabClick);

    function applyTimeStatus() {
        if (!isPanelHidden) setStatus('⏱',
            `J: ${(engineMoveTime / 1000).toFixed(engineMoveTime % 1000 === 0 ? 0 : 1)} с · K: ${(Math.max(3500, engineMoveTime) / 1000).toFixed(1)} с · F1: ${(Math.max(6000, engineMoveTime) / 1000).toFixed(1)} с`,
            [], '#fbbf24');
    }
    timeSelect.addEventListener('change', () => {
        updateCustomBox();
        if (timeSelect.value === 'custom') {
            timeIsCustom = true;
            localStorage.setItem('chess_assist_time_custom', 'true');
            timeCustomInput.value = String(engineMoveTime);
            if (!isPanelHidden) setStatus('⏱', `Своё время: ${engineMoveTime} мс`, [], '#fbbf24');
            return;
        }
        timeIsCustom = false;
        localStorage.setItem('chess_assist_time_custom', 'false');
        engineMoveTime = parseInt(timeSelect.value, 10) || 500;
        localStorage.setItem('chess_assist_time', String(engineMoveTime));
        applyTimeStatus();
    });
    timeCustomInput.addEventListener('change', () => {
        let v = parseInt(timeCustomInput.value, 10);
        if (!Number.isFinite(v) || v < 100) v = 100;
        if (v > 120000) v = 120000;
        timeCustomInput.value = String(v);
        engineMoveTime = v; timeIsCustom = true;
        localStorage.setItem('chess_assist_time', String(v));
        localStorage.setItem('chess_assist_time_custom', 'true');
        applyTimeStatus();
    });

    depthSelect.addEventListener('change', () => {
        updateCustomBox();
        if (depthSelect.value === 'custom') {
            depthIsCustom = true;
            localStorage.setItem('chess_assist_depth_custom', 'true');
            depthCustomInput.value = String(engineDepth);
            if (!isPanelHidden) setStatus('📏', `Своя глубина: d${engineDepth}`, [], '#fbbf24');
            return;
        }
        depthIsCustom = false;
        localStorage.setItem('chess_assist_depth_custom', 'false');
        engineDepth = parseInt(depthSelect.value, 10) || 86;
        localStorage.setItem('chess_assist_depth', String(engineDepth));
        if (!isPanelHidden) setStatus('📏', engineDepth === 86 ? 'Глубина: авто' : `Глубина: d${engineDepth}`, [], '#fbbf24');
    });
    depthCustomInput.addEventListener('change', () => {
        let v = parseInt(depthCustomInput.value, 10);
        if (!Number.isFinite(v) || v < 4) v = 4;
        if (v > 500) v = 500;
        depthCustomInput.value = String(v);
        engineDepth = v; depthIsCustom = true;
        localStorage.setItem('chess_assist_depth', String(v));
        localStorage.setItem('chess_assist_depth_custom', 'true');
        if (!isPanelHidden) setStatus('📏', `Своя глубина: d${v}`, [], '#fbbf24');
    });
    hashSelect.addEventListener('change', () => {
        engineHash = parseInt(hashSelect.value, 10) || 256;
        localStorage.setItem('chess_assist_hash', String(engineHash));
        engineCache.clear(); cacheHits = 0;
        try { engine.postMessage(`setoption name Hash value ${engineHash}`); } catch (e) {}
        if (!isPanelHidden) setStatus('💾', `Память движка: ${engineHash} МБ · кэш очищен`, [], '#fbbf24');
    });
    // ── конец настроек ───────────────────────────────────────────

    // ── КОНЕЦ ДОБАВЛЕНИЯ v44.1 (часть 2) ──────────────────────────

    const statusBox = document.createElement('div');
    statusBox.className = 'status-box';
    statusBox.innerHTML = '<span class="piece-icon">♟️</span> Init engine...';
    shadow.appendChild(statusBox);

    const highlightLayer = document.createElement('div');
    highlightLayer.className = 'highlight-layer';
    shadow.appendChild(highlightLayer);

    const qualityLayer = document.createElement('div');
    qualityLayer.className = 'quality-layer';
    shadow.appendChild(qualityLayer);

    const pawnLayer = document.createElement('div');
    pawnLayer.className = 'pawn-layer';
    shadow.appendChild(pawnLayer);

    const coordLayer = document.createElement('div');
    coordLayer.className = 'coord-layer';
    shadow.appendChild(coordLayer);

    const threatLayer = document.createElement('div');
    threatLayer.className = 'pawn-layer';
    shadow.appendChild(threatLayer);

    const hangLayer = document.createElement('div');
    hangLayer.className = 'pawn-layer';
    shadow.appendChild(hangLayer);

    const giftLayer = document.createElement('div');
    giftLayer.className = 'pawn-layer';
    shadow.appendChild(giftLayer);

    const replyLayer = document.createElement('div');
    replyLayer.className = 'reply-layer';
    shadow.appendChild(replyLayer);

    // ── карточка оценки и статистики ────────────────────────────
    const insightCard = document.createElement('div');
    insightCard.className = 'insight-card';
    insightCard.innerHTML =
        '<div class="insight-head"><span class="insight-sub">оценка</span><span class="insight-eval">0.00</span></div>' +
        '<svg class="insight-graph" viewBox="0 0 200 40" preserveAspectRatio="none"></svg>' +
        '<div class="insight-stats"></div>' +
        '<div class="insight-extra"></div>' +
        '<div class="insight-movelog"></div>';
    shadow.appendChild(insightCard);
    const insightEvalEl = insightCard.querySelector('.insight-eval');
    const insightGraphEl = insightCard.querySelector('.insight-graph');
    const insightStatsEl = insightCard.querySelector('.insight-stats');
    const insightExtraEl = insightCard.querySelector('.insight-extra');
    const insightMoveLogEl = insightCard.querySelector('.insight-movelog');

    const alertBanner = document.createElement('div');
    alertBanner.className = 'alert-banner';
    shadow.appendChild(alertBanner);

    const futureRibbon = document.createElement('div');
    futureRibbon.className = 'future-ribbon';
    shadow.appendChild(futureRibbon);

    const mateCounter = document.createElement('div');
    mateCounter.className = 'mate-counter';    mateCounter.innerHTML = '<span class="mate-num">0</span><span class="mate-txt"><span class="mate-title">—</span><span class="mate-sub">форсированный мат</span></span>';
    shadow.appendChild(mateCounter);
    const mateNumEl = mateCounter.querySelector('.mate-num');
    const mateTitleEl = mateCounter.querySelector('.mate-title');

    const bookRibbon = document.createElement('div');
    bookRibbon.className = 'book-ribbon';
    shadow.appendChild(bookRibbon);

    // ── весёлые эффекты: DOM ────────────────────────────────────
    const confettiCanvas = document.createElement('canvas');
    confettiCanvas.className = 'confetti-canvas';
    shadow.appendChild(confettiCanvas);
    const cctx = confettiCanvas.getContext('2d');

    const moodChip = document.createElement('div');
    moodChip.className = 'mood-chip';
    moodChip.innerHTML = '<span class="mood-emoji">😐</span><span class="mood-word">РОВНО</span>';
    shadow.appendChild(moodChip);
    const moodEmojiEl = moodChip.querySelector('.mood-emoji');
    const moodWordEl = moodChip.querySelector('.mood-word');

    const chatBubble = document.createElement('div');
    chatBubble.className = 'chat-bubble';
    shadow.appendChild(chatBubble);

    const fxFlash = document.createElement('div');
    fxFlash.className = 'fx-flash';
    shadow.appendChild(fxFlash);

    // ── диалог «новый раунд: вы всё ещё белый/чёрный?» ─────────────
    const roundModal = document.createElement('div');
    roundModal.className = 'round-modal';
    roundModal.innerHTML =
        '<div class="round-card">' +
        '<div class="round-title">🔁 Обнаружен новый раунд</div>' +
        '<div class="round-sub"></div>' +
        '<div class="round-actions">' +
        '<div class="round-btn yes" data-a="yes">Да</div>' +
        '<div class="round-btn no" data-a="no">Нет</div>' +
        '</div></div>';
    shadow.appendChild(roundModal);
    const roundQuestionEl = roundModal.querySelector('.round-sub');
    const roundYesBtn = roundModal.querySelector('.round-btn.yes');
    const roundNoBtn = roundModal.querySelector('.round-btn.no');

    function showRoundModal() {
        const wasWhite = myColor === 'w';
        roundQuestionEl.textContent = `Вы всё ещё ${wasWhite ? 'белый' : 'чёрный'}?`;
        roundYesBtn.textContent = `Да, ${wasWhite ? 'белый' : 'чёрный'}`;
        roundNoBtn.textContent = `Нет, я ${wasWhite ? 'чёрный' : 'белый'}`;
        roundModalOpen = true;
        roundModal.classList.add('visible');
        if (!isPanelHidden) setStatus('🔁', 'Новый раунд: подтвердите цвет', [], '#fbbf24');
    }

    function answerRound(yes) {
        roundModal.classList.remove('visible');
        roundModalOpen = false;
        if (!yes) {
            applyColorSwap();
        } else {
            syncFlipToColor();
            if (!isPanelHidden) {
                setStatus('🔁', `Цвет подтверждён: ${myColor === 'w' ? 'White' : 'Black'}`, [], '#00ff88');
            }
        }
        const fen = getFEN();
        const fm = parseInt((fen || '').split(' ')[5], 10) || 1;
        lastRoundFullmove = fm;
        saveRoundState(fm, fen ? fenKeyOf(fen) : '');
    }

    roundModal.addEventListener('click', (e) => {
        const btn = e.target.closest('.round-btn');
        if (!btn) return;
        answerRound(btn.dataset.a === 'yes');
    });

    renderInsight();

    function clearQualityBadge() {
        if (qualityTimer) { clearTimeout(qualityTimer); qualityTimer = null; }
        qualityLayer.innerHTML = '';
    }

    function makeQualityBadge(kind) {
        const info = MOVE_CLASSES[kind] || MOVE_CLASSES.good;
        const el = document.createElement('div');
        el.className = `hl-qbadge q-${kind}`;
        el.textContent = info.text;
        el.title = info.label;
        return el;
    }

    // показать метку сыгранного хода на клетке назначения
    function showMoveQuality(sq, kind, autoHide = 12000) {
        clearQualityBadge();
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode || !sq) return;
        const rect = boardNode.getBoundingClientRect();
        qualityLayer.style.left = `${rect.left + window.scrollX}px`;
        qualityLayer.style.top = `${rect.top + window.scrollY}px`;
        qualityLayer.style.width = `${rect.width}px`;
        qualityLayer.style.height = `${rect.height}px`;

        const coords = getSquareCoords(sq, boardNode);
        const holder = document.createElement('div');
        holder.style.position = 'absolute';
        holder.style.left = `${coords.col * 12.5}%`;
        holder.style.top = `${coords.row * 12.5}%`;
        holder.style.width = '12.5%';
        holder.style.height = '12.5%';
        holder.appendChild(makeQualityBadge(kind));
        qualityLayer.appendChild(holder);
        if (autoHide > 0) qualityTimer = setTimeout(clearQualityBadge, autoHide);
    }

    // ── оценка для графика (всегда с точки зрения белых) ────────
    function evalForWhite(fen, ev) {
        const cp = evalToCp(ev);
        const turn = (fen || '').split(' ')[1];
        const v = turn === 'w' ? cp : -cp;
        return Math.max(-1000, Math.min(1000, v));
    }

    function pushEvalPoint(fen, ev) {
        if (!fen || !ev) return;
        evalHistory.push(evalForWhite(fen, ev));
        if (evalHistory.length > 80) evalHistory.shift();
        renderInsight();
        renderMood();
    }

    function renderInsight() {
        if (!insightCard) return;
        const any = featGraph || featMoveClock || featMaterial || featPawnStruct || featMoveLog;
        const show = any && !isPanelHidden;
        insightCard.classList.toggle('visible', show);
        if (!show) return;

        const last = evalHistory.length ? evalHistory[evalHistory.length - 1] : 0;
        insightEvalEl.textContent = `${last > 0 ? '+' : ''}${(last / 100).toFixed(2)}`;
        insightEvalEl.style.color = tc(last > 20 ? '#00ff88' : last < -20 ? '#ff5c5c' : '#e2e8f0');

        const pts = evalHistory.slice(-40);
        const n = pts.length;
        const step = n > 1 ? 200 / (n - 1) : 0;
        let line = '';
        pts.forEach((cp, i) => {
            const x = n > 1 ? i * step : 100;
            const y = 20 - (Math.max(-800, Math.min(800, cp)) / 800) * 18;
            line += `${i ? ' L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
        });
        const area = n ? `${line} L200,20 L0,20 Z` : '';
        const good = last >= 0;
        insightGraphEl.innerHTML =
            '<line x1="0" y1="20" x2="200" y2="20" stroke="rgba(255,255,255,0.12)" stroke-dasharray="3 3"/>' +
            (n ? `<path d="${area}" fill="${tc(good ? 'rgba(0,255,136,0.12)' : 'rgba(255,92,92,0.12)')}"/>` +
                `<path d="${line}" fill="none" stroke="${tc(good ? '#00ff88' : '#ff5c5c')}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '');

        const fmt = (side) => {
            const st = qualityStats[side];
            const parts = QUALITY_KEYS.filter(k => st[k] > 0).map(k => {
                const info = MOVE_CLASSES[k];
                return `<span class="q" style="color:${tc(info.color)}"><i>${info.text}</i>${st[k]}</span>`;
            });
            return parts.length ? parts.join(' ') : '<span class="q">—</span>';
        };
        insightGraphEl.style.display = featGraph ? '' : 'none';
        insightStatsEl.style.display = featGraph ? '' : 'none';
        insightStatsEl.innerHTML = `<span>я ${fmt('me')}</span><span>он ${fmt('opp')}</span>`;
        renderInsightExtra();
    }

    function getMaterialBalance(fen) {
        const b = parseFenToBoard(fen);
        let w = 0, bl = 0;
        for (const sq in b) {
            const p = b[sq];
            const v = PIECE_VALUES[p.toLowerCase()] || 0;
            if (p === p.toUpperCase()) w += v; else bl += v;
        }
        const diff = myColor === 'w' ? w - bl : bl - w;
        return diff;
    }

    function getPawnStruct(fen) {
        const b = parseFenToBoard(fen);
        const files = [0, 0, 0, 0, 0, 0, 0, 0];
        for (const sq in b) {
            const p = b[sq];
            const mine = myColor === 'w' ? p === 'P' : p === 'p';
            if (mine) files[sq.charCodeAt(0) - 97]++;
        }
        let iso = 0, dbl = 0;
        for (let f = 0; f < 8; f++) {
            if (files[f] > 1) dbl += files[f] - 1;
            if (files[f] > 0 && (f === 0 || files[f - 1] === 0) && (f === 7 || files[f + 1] === 0)) iso++;
        }
        return { iso, dbl };
    }

    function renderInsightExtra() {
        if (!insightExtraEl) return;
        const fen = getFEN();
        const parts = [];
        if (featMoveClock && lastFenChangeAt) {
            const sec = Math.floor((Date.now() - lastFenChangeAt) / 1000);
            parts.push(`⏱ ${sec}s`);
        }
        if (featMaterial && fen) {
            const d = getMaterialBalance(fen);
            parts.push(`⚖ ${d >= 0 ? '+' : ''}${d.toFixed(1)}`);
        }
        if (featPawnStruct && fen) {
            const ps = getPawnStruct(fen);
            parts.push(`♟ iso${ps.iso}/dbl${ps.dbl}`);
        }
        insightExtraEl.innerHTML = parts.map(p => `<span>${p}</span>`).join('');
        insightMoveLogEl.innerHTML = featMoveLog
            ? moveLog.slice(-14).map(m => {
                const info = MOVE_CLASSES[m.kind] || MOVE_CLASSES.good;
                return `<span class="ml-chip" style="color:${tc(info.color)}">${info.text} ${m.uci}</span>`;
            }).join('') : '';
    }

    function renderCoords() {
        if (!coordLayer) return;
        coordLayer.innerHTML = '';
        if (!featCoords || isPanelHidden) return;
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode) return;
        const rect = boardNode.getBoundingClientRect();
        coordLayer.style.left = `${rect.left + window.scrollX}px`;
        coordLayer.style.top = `${rect.top + window.scrollY}px`;
        coordLayer.style.width = `${rect.width}px`;
        coordLayer.style.height = `${rect.height}px`;
        let html = '';
        for (let r = 1; r <= 8; r++) {
            const c = getSquareCoords('a' + r, boardNode);
            html += `<span class="coord coord-rank" style="top:${(c.row * 12.5 + 6.25).toFixed(2)}%">${r}</span>`;
        }
        for (let f = 0; f < 8; f++) {
            const sq = String.fromCharCode(97 + f) + '1';
            const c = getSquareCoords(sq, boardNode);
            html += `<span class="coord coord-file" style="left:${(c.col * 12.5 + 6.25).toFixed(2)}%">${sq[0]}</span>`;
        }
        coordLayer.innerHTML = html;
    }

    function checkRepeat(fen) {
        if (!featRepeat || !fen) return;
        const key = fenKeyOf(fen);
        if (key === lastFenKeySeen) return;
        lastFenKeySeen = key;
        const n = (positionSeen.get(key) || 0) + 1;
        positionSeen.set(key, n);
        if (n >= 3 && key !== lastRepeatKey) {
            lastRepeatKey = key;
            showAlert('ПОВТОРЕНИЕ ПОЗИЦИИ', 'ничья по троекратному повтору', '#fbbf24', 'rgba(251,191,36,0.5)');
        }
    }

    function recordMoveLog(kind, uci, isOpponent) {
        if (!featMoveLog) return;
        moveLog.push({ kind, uci, side: isOpponent ? 'opp' : 'me' });
        if (moveLog.length > 40) moveLog.shift();
        renderInsightExtra();
    }

    function recordQuality(kind, isOpponent) {
        if (!QUALITY_KEYS.includes(kind)) return;
        qualityStats[isOpponent ? 'opp' : 'me'][kind]++;
        renderInsight();
    }

    // ── звук и баннер ───────────────────────────────────────────
    function ensureAudio() {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === 'suspended') audioCtx.resume();
        } catch (e) {}
    }

    function playBeep(good) {
        try {
            ensureAudio();
            if (!audioCtx) return;
            const t = audioCtx.currentTime;
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(good ? 880 : 220, t);
            if (good) osc.frequency.exponentialRampToValueAtTime(1320, t + 0.12);
            else osc.frequency.exponentialRampToValueAtTime(150, t + 0.18);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(t);
            osc.stop(t + 0.36);
        } catch (e) {}
    }

    function showAlert(text, sub, color, glow) {
        if (!alertBanner) return;
        alertBanner.innerHTML = `<span style="color:${tc(color)}">${text}</span><span class="alert-sub">${sub}</span>`;
        alertBanner.style.borderColor = tc(color);
        alertBanner.style.boxShadow = `0 0 30px ${tc(glow)}, 0 8px 32px rgba(0,0,0,0.6)`;
        alertBanner.classList.add('show');
        if (alertTimer) clearTimeout(alertTimer);
        alertTimer = setTimeout(() => alertBanner.classList.remove('show'), 2600);
    }

    // ── весёлые эффекты: логика ─────────────────────────────────
    let confettiParts = [], confettiRaf = null;
    let chatTimer = null, flashTimer = null, shakeTimer = null;
    let lastMateFen = '';

    function sizeConfetti() { confettiCanvas.width = window.innerWidth; confettiCanvas.height = window.innerHeight; }
    window.addEventListener('resize', sizeConfetti);
    sizeConfetti();

    function burstConfetti(cx, cy, n) {
        if (!featConfetti || isPanelHidden) return;
        const colors = ['#00d4ff', '#fbbf24', '#a855f7', '#00ff88', '#ff5c5c', '#58a6ff', '#f0a35e'];
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 7;
            confettiParts.push({
                x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 5,
                g: 0.22 + Math.random() * 0.12, life: 1, decay: 0.010 + Math.random() * 0.012,
                size: 4 + Math.random() * 6, color: colors[(Math.random() * colors.length) | 0],
                rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3
            });
        }
        if (!confettiRaf) confettiRaf = requestAnimationFrame(stepConfetti);
    }
    function stepConfetti() {
        cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        confettiParts = confettiParts.filter(p => p.life > 0 && p.y < confettiCanvas.height + 40);
        for (const p of confettiParts) {
            p.vy += p.g; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.rot += p.vr; p.life -= p.decay;
            cctx.save();
            cctx.globalAlpha = Math.max(0, Math.min(1, p.life));
            cctx.translate(p.x, p.y); cctx.rotate(p.rot);
            cctx.fillStyle = p.color;
            cctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
            cctx.restore();
        }
        if (confettiParts.length) confettiRaf = requestAnimationFrame(stepConfetti);
        else { confettiRaf = null; cctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height); }
    }
    function celebrate(big) { burstConfetti(window.innerWidth / 2, window.innerHeight * 0.32, big ? 140 : 70); }

    function renderMood() {
        if (!moodChip) return;
        const show = featMood && !isPanelHidden && evalHistory.length > 0;
        moodChip.classList.toggle('visible', show);
        if (!show) return;
        const last = evalHistory[evalHistory.length - 1];
        const adv = myColor === 'w' ? last : -last;
        let emoji, word, color;
        if (adv >= 900) { emoji = '🤩'; word = 'МАТ!'; color = '#00ff88'; }
        else if (adv <= -900) { emoji = '☠️'; word = 'КАПЕЦ'; color = '#ff5c5c'; }
        else if (adv > 300) { emoji = '😎'; word = 'ДОМИНИРУЕМ'; color = '#00ff88'; }
        else if (adv > 100) { emoji = '🙂'; word = 'ЛУЧШЕ'; color = '#7ee787'; }
        else if (adv > -100) { emoji = '😐'; word = 'РОВНО'; color = '#cbd5e1'; }
        else if (adv > -300) { emoji = '😬'; word = 'ТРЕВОЖНО'; color = '#f2cc60'; }
        else { emoji = '😰'; word = 'ПЛОХО'; color = '#ff9e64'; }
        moodEmojiEl.textContent = emoji;
        moodWordEl.textContent = word;
        moodWordEl.style.color = tc(color);
    }

    function updateMateCounter(ev, fen) {
        if (!mateCounter) return;
        const show = featMate && !isPanelHidden && ev && ev.isMate;
        mateCounter.classList.toggle('visible', show);
        if (!show) return;
        const plies = Math.abs(ev.mateIn);
        const moves = Math.max(1, Math.ceil(plies / 2));
        const turn = (fen || '').split(' ')[1];
        const sideIsUs = turn === myColor;
        const weWin = (ev.mateIn > 0) === sideIsUs;
        mateNumEl.textContent = String(moves);
        mateTitleEl.textContent = weWin ? 'ОН БОЛЬШЕ НЕ МОЖЕТ' : 'Я БОЛЬШЕ НЕ МОГУ';
        mateCounter.classList.toggle('win', weWin);
        mateCounter.classList.toggle('lose', !weWin);
    }

    const CHAT_LINES = {
        myBlunder: ['ой… 😅', 'это было больно', 'ну ты даёшь', 'ферзь плачет', 'бывает…'],
        myMistake: ['хм, спорно', 'не уверен…', 'так себе идея'],
        myBrilliant: ['ВАУ! 🔥', 'гениально!', 'вот это ход!', 'красиво 👌'],
        oppBlunder: ['СПАСИБО 😂', 'он зевнул!', 'подарок! 🎁', 'берём!', 'сам принёс'],
        oppMistake: ['ошибся!', 'можно наказать', 'шанс!'],
        mate: ['ШАХ И МАТ, ДЕЛО ТАБАК 😎', 'GG!', 'мат найден!'],
        check: ['шах!', 'по королю!']
    };
    function sayChat(kind) {
        if (!featChat || isPanelHidden || !chatBubble) return;
        const pool = CHAT_LINES[kind];
        if (!pool) return;
        const line = pool[(Math.random() * pool.length) | 0];
        chatBubble.innerHTML = `<span class="cb-tag">💬 комментатор</span>${line}`;
        chatBubble.classList.add('show');
        if (chatTimer) clearTimeout(chatTimer);
        chatTimer = setTimeout(() => chatBubble.classList.remove('show'), 3000);
    }

    function flashScreen(color) {
        if (!featShake || isPanelHidden || !fxFlash) return;
        fxFlash.style.background = `radial-gradient(ellipse at center, transparent 35%, ${color} 130%)`;
        fxFlash.classList.add('show');
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => fxFlash.classList.remove('show'), 120);
        if (insightCard) {
            insightCard.classList.remove('ca-shake');
            void insightCard.offsetWidth;
            insightCard.classList.add('ca-shake');
            if (shakeTimer) clearTimeout(shakeTimer);
            shakeTimer = setTimeout(() => insightCard.classList.remove('ca-shake'), 450);
        }
    }

    function playFanfare() {
        if (!featSound || isPanelHidden) return;
        try {
            ensureAudio(); if (!audioCtx) return;
            const notes = [523.25, 659.25, 783.99, 1046.5], t0 = audioCtx.currentTime;
            notes.forEach((f, i) => {
                const o = audioCtx.createOscillator(), g = audioCtx.createGain();
                o.type = 'triangle'; o.frequency.value = f;
                const t = t0 + i * 0.09;
                g.gain.setValueAtTime(0.0001, t);
                g.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
                o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 0.24);
            });
        } catch (e) {}
    }
    function playSad() {
        if (!featSound || isPanelHidden) return;
        try {
            ensureAudio(); if (!audioCtx) return;
            const notes = [392, 311, 233], t0 = audioCtx.currentTime;
            notes.forEach((f, i) => {
                const o = audioCtx.createOscillator(), g = audioCtx.createGain();
                o.type = 'sawtooth'; o.frequency.value = f;
                const t = t0 + i * 0.14;
                g.gain.setValueAtTime(0.0001, t);
                g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
                o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + 0.32);
            });
        } catch (e) {}
    }

    // ── радары угроз: пешки / все фигуры соперника + висящие фигуры ──
    const RADAR_PIECE_ICONS = { 'P': '♙', 'N': '♘', 'B': '♗', 'R': '♖', 'Q': '♕', 'K': '♔', 'p': '♟', 'n': '♞', 'b': '♝', 'r': '♜', 'q': '♛', 'k': '♚' };

    function computeRadarMoves(fen, onlyPawns) {
        if (typeof Chess === 'undefined' || !fen) return [];
        const opp = myColor === 'w' ? 'b' : 'w';
        const parts = fen.split(' ');
        if (parts.length < 4) return [];
        parts[1] = opp;   // отдаём ход сопернику — все легальные ходы (с учётом связок)
        try {
            const g = new Chess(parts.join(' '));
            const mv = g.moves({ verbose: true });
            return onlyPawns ? mv.filter(m => m.piece === 'p') : mv;
        } catch (e) { return []; }
    }
    function getPawnRadarMoves(fen) { return computeRadarMoves(fen, true); }
    function getThreatRadarMoves(fen) { return computeRadarMoves(fen, false); }

    function drawRadar(layer, fen, moves) {
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode || !fen) { layer.innerHTML = ''; return 0; }
        const rect = boardNode.getBoundingClientRect();
        layer.style.left = `${rect.left + window.scrollX}px`;
        layer.style.top = `${rect.top + window.scrollY}px`;
        layer.style.width = `${rect.width}px`;
        layer.style.height = `${rect.height}px`;
        const board = parseFenToBoard(fen);
        const isOwn = ch => myColor === 'w' ? (!!ch && ch === ch.toUpperCase()) : (!!ch && ch === ch.toLowerCase());
        const seen = new Set();
        let html = '', dangers = 0;
        for (const m of moves) {
            const cap = /[ce]/.test(m.flags);
            const target = board[m.to];
            const danger = cap && isOwn(target);
            const kind = danger ? 'd' : cap ? 'c' : 'p';
            const key = m.to + kind;
            if (seen.has(key)) continue;
            seen.add(key);
            const c = getSquareCoords(m.to, boardNode);
            const style = `left:${c.col * 12.5}%;top:${c.row * 12.5}%`;
            if (danger) {
                dangers++;
                const icon = RADAR_PIECE_ICONS[target] || '♟';
                html += `<div class="pawn-sq pawn-danger" style="${style}"><span class="pawn-badge">${icon}</span></div>`;
            } else if (cap) {
                html += `<div class="pawn-sq pawn-cap" style="${style}"><span class="pawn-dot"></span></div>`;
            } else {
                html += `<div class="pawn-sq pawn-push" style="${style}"><span class="pawn-dot"></span></div>`;
            }
        }
        layer.innerHTML = html;
        return dangers;
    }

    function renderPawnRadar() {
        if (!pawnLayer) return;
        if (!featPawnRadar || isPanelHidden) { pawnLayer.innerHTML = ''; pawnRadarCount = 0; return; }
        const fen = getFEN();
        pawnRadarCount = drawRadar(pawnLayer, fen, getPawnRadarMoves(fen));
    }
    function renderThreatRadar() {
        if (!threatLayer) return;
        if (!featThreatRadar || isPanelHidden) { threatLayer.innerHTML = ''; threatRadarCount = 0; return; }
        const fen = getFEN();
        threatRadarCount = drawRadar(threatLayer, fen, getThreatRadarMoves(fen));
    }

    // висящие фигуры: наши фигуры, атакованные соперником и не защищённые нами
    function renderHang() {
        if (!hangLayer) return;
        if (!featHang || isPanelHidden) { hangLayer.innerHTML = ''; hangCount = 0; return; }
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        const fen = getFEN();
        if (!boardNode || !fen) { hangLayer.innerHTML = ''; return; }
        const rect = boardNode.getBoundingClientRect();
        hangLayer.style.left = `${rect.left + window.scrollX}px`;
        hangLayer.style.top = `${rect.top + window.scrollY}px`;
        hangLayer.style.width = `${rect.width}px`;
        hangLayer.style.height = `${rect.height}px`;
        const board = parseFenToBoard(fen);
        const myWhite = myColor === 'w';
        let html = '', n = 0;
        for (const sq in board) {
            const piece = board[sq];
            const isMine = myWhite ? piece === piece.toUpperCase() : piece === piece.toLowerCase();
            if (!isMine || piece.toLowerCase() === 'k') continue;
            if (!isSquareAttackedByEnemy(sq, !myWhite, board)) continue;   // не атакована
            if (isSquareAttackedByEnemy(sq, myWhite, board)) continue;      // защищена
            const c = getSquareCoords(sq, boardNode);
            n++;
            html += `<div class="pawn-sq hang-sq" style="left:${c.col * 12.5}%;top:${c.row * 12.5}%"><span class="hang-badge">!</span></div>`;
        }
        hangLayer.innerHTML = html;
        hangCount = n;
    }

    // «Подарки»: фигуры соперника, которые под нашим боем и не защищены
    function renderGifts() {
        if (!giftLayer) return;
        if (!featGifts || isPanelHidden) { giftLayer.innerHTML = ''; giftCount = 0; return; }
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        const fen = getFEN();
        if (!boardNode || !fen) { giftLayer.innerHTML = ''; return; }
        const rect = boardNode.getBoundingClientRect();
        giftLayer.style.left = `${rect.left + window.scrollX}px`;
        giftLayer.style.top = `${rect.top + window.scrollY}px`;
        giftLayer.style.width = `${rect.width}px`;
        giftLayer.style.height = `${rect.height}px`;
        const board = parseFenToBoard(fen);
        const myWhite = myColor === 'w';
        let html = '', n = 0;
        for (const sq in board) {
            const piece = board[sq];
            const isTheirs = myWhite ? piece === piece.toLowerCase() : piece === piece.toUpperCase();
            if (!isTheirs || piece.toLowerCase() === 'k') continue;
            if (!isSquareAttackedByEnemy(sq, myWhite, board)) continue;      // под нашим боем
            if (isSquareAttackedByEnemy(sq, !myWhite, board)) continue;     // но защищена
            const c = getSquareCoords(sq, boardNode);
            n++;
            html += `<div class="pawn-sq gift-sq" style="left:${c.col * 12.5}%;top:${c.row * 12.5}%"><span class="gift-badge">🎁</span></div>`;
        }
        giftLayer.innerHTML = html;
        giftCount = n;
    }

    // 📖 показать всю дебютную линию вперёд по книге
    function renderBookLine(fen, bookName) {
        if (!bookRibbon) return;
        if (!featBookLine || isPanelHidden || !fen || typeof Chess === 'undefined') {
            bookRibbon.classList.remove('visible'); return;
        }
        let g;
        try { g = new Chess(fen); } catch (e) { bookRibbon.classList.remove('visible'); return; }
        const items = [];
        for (let i = 0; i < 16; i++) {
            const b = getBookMove(g.fen());
            if (!b) break;
            const uci = (b.ucis || [b.uci])[0];
            let mv;
            try { mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); }
            catch (e) { break; }
            if (!mv) break;
            items.push(mv.san);
            if (g.game_over()) break;
        }
        if (!items.length) { bookRibbon.classList.remove('visible'); return; }
        const chips = items.map((san, i) =>
            `<span class="fr-chip"><b style="background:${tc('#f0a35e')};color:${tc('#1a1204')}">${i + 1}</b>${san}</span>`).join('');
        bookRibbon.innerHTML =
            `<div class="fr-title">📖 теория · ${bookName || 'дебют'} · ${items.length} ходов</div>` +
            `<div class="fr-moves">${chips}</div>`;
        bookRibbon.classList.add('visible');
    }
    function hideBookLine() { if (bookRibbon) bookRibbon.classList.remove('visible'); }

    // 📚 показать ВСЕ возможные первые ходы дебютов с подписями
    function renderAllBookLines(fen) {
        if (!bookRibbon) return;
        if (!featBookLine || isPanelHidden || !fen || typeof Chess === 'undefined') {
            bookRibbon.classList.remove('visible'); return;
        }
        const all = getAllBookMoves(fen);
        if (!all.length) { bookRibbon.classList.remove('visible'); return; }
        const groups = [];
        for (const item of all) {
            let g;
            let first;
            try {
                g = new Chess(fen);
                first = g.move({ from: item.uci.slice(0, 2), to: item.uci.slice(2, 4), promotion: item.uci[4] || undefined });
            } catch (e) { first = null; }
            if (!first) continue;
            const sans = [first.san];
            for (let i = 0; i < 8; i++) {
                const b = getBookMove(g.fen());
                if (!b) break;
                const uci = (b.ucis || [b.uci])[0];
                let mv = null;
                try { mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); } catch (e) { mv = null; }
                if (!mv) break;
                sans.push(mv.san);
                if (g.game_over()) break;
            }
            const chips = sans.map((san, i) =>
                `<span class="fr-chip"><b style="background:${tc('#f0a35e')};color:${tc('#1a1204')}">${i + 1}</b>${san}</span>`).join('');
            groups.push(`<div class="fr-group"><b>${item.names.join(' · ') || 'дебют'}</b><div class="fr-moves">${chips}</div></div>`);
        }
        if (!groups.length) { bookRibbon.classList.remove('visible'); return; }
        bookRibbon.innerHTML = `<div class="fr-title">📚 все дебюты на ход · ${groups.length} вариантов</div>` + groups.join('');
        bookRibbon.classList.add('visible');
    }

    setInterval(() => {
        const fen = getFEN();
        tickPreMove(fen);
        // confirmation раунда: состояние живёт в localStorage и переживает reload
        if (featRoundAsk && !roundModalOpen && fen) {
            const fm = parseInt(fen.split(' ')[5], 10) || 1;
            const fk = fenKeyOf(fen);
            if (fm > lastRoundFullmove) {
                lastRoundFullmove = fm;
                roundAskedKey = '';
                saveRoundState(fm, '');
            } else if (fm < lastRoundFullmove && lastRoundFullmove > 1 && roundAskedKey !== fk) {
                roundAskedKey = fk;
                showRoundModal();
            }
        }
        if (autoMovePending && fen && fen !== autoMoveBaseFen) cancelAutoMove();
        // авто-движок работает и при скрытом хелпере
        maybeAutoJ();
        if (isPanelHidden) return;
        const sig = `${fen}|${forceFlipped}|${myColor}`;
        if (fen && fen !== lastClockFen) { lastClockFen = fen; lastFenChangeAt = Date.now(); }
        checkRepeat(fen);
        if (featMoveClock || featMaterial || featPawnStruct) renderInsightExtra();
        if (featPawnRadar && sig !== pawnRadarFen) { pawnRadarFen = sig; renderPawnRadar(); }
        if (featThreatRadar && sig !== threatRadarFen) { threatRadarFen = sig; renderThreatRadar(); }
        if (featHang && sig !== hangFen) { hangFen = sig; renderHang(); }
        if (featGifts && sig !== giftFen) { giftFen = sig; renderGifts(); }
    }, 400);
    window.addEventListener('resize', () => {
        if (featPawnRadar) { pawnRadarFen = ''; renderPawnRadar(); }
        if (featThreatRadar) { threatRadarFen = ''; renderThreatRadar(); }
        if (featHang) { hangFen = ''; renderHang(); }
        if (featGifts) { giftFen = ''; renderGifts(); }
        renderCoords();
        if (featReply && replyLayer.innerHTML) { const u = replyLayer.dataset.uci; if (u) drawReply(u, getFEN()); }
    });

    // ── стрелка «ответ соперника» после нашего хода ─────────────
    function clearReply() { if (replyLayer) { replyLayer.innerHTML = ''; replyLayer.dataset.uci = ''; } }
    function drawReply(uci, fen) {
        if (!replyLayer) return;
        if (!featReply || isPanelHidden || !uci) { clearReply(); return; }
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode) { clearReply(); return; }
        const rect = boardNode.getBoundingClientRect();
        replyLayer.style.left = `${rect.left + window.scrollX}px`;
        replyLayer.style.top = `${rect.top + window.scrollY}px`;
        replyLayer.style.width = `${rect.width}px`;
        replyLayer.style.height = `${rect.height}px`;
        const from = getSquareCoords(uci.slice(0, 2), boardNode);
        const to = getSquareCoords(uci.slice(2, 4), boardNode);
        const fx = (from.col * 12.5 + 6.25) * rect.width / 100, fy = (from.row * 12.5 + 6.25) * rect.height / 100;
        const tx = (to.col * 12.5 + 6.25) * rect.width / 100, ty = (to.row * 12.5 + 6.25) * rect.height / 100;
        replyLayer.dataset.uci = uci;
        replyLayer.innerHTML =
            `<svg style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none">` +
            `<line x1="${fx}" y1="${fy}" x2="${tx}" y2="${ty}" stroke="${tc('rgba(255,120,73,0.9)')}" stroke-width="5" stroke-linecap="round" stroke-dasharray="7,5"/>` +
            `<circle cx="${tx}" cy="${ty}" r="7" fill="${tc('rgba(255,120,73,0.9)')}"/></svg>` +
            `<div class="pawn-sq" style="left:${to.col * 12.5}%;top:${to.row * 12.5}%"><span class="pawn-badge" style="background:${tc('#ff7849')}">↩</span></div>`;
    }

    function setStatus(icon, prefix, movesArray = [], color = '#e2e8f0', borderColor = 'rgba(255, 255, 255, 0.1)') {
        statusBox.style.borderColor = tc(borderColor);
        let movesHtml = '';
        if (movesArray.length > 0) {
            movesHtml = `<span class="move-text">` + movesArray.map(m => `<span style="opacity:0.9">${m}</span>`).join('<span class="arrow-sep">→</span>') + `</span>`;
        }
        statusBox.innerHTML = `<span class="piece-icon">${icon}</span> <span style="color:${tc(color)}; text-transform: uppercase; font-size: 13px; letter-spacing: 1px;">${prefix}</span> ${movesHtml}`;
    }

    function setPanelHidden(hidden) {
        if (!!hidden !== !!isPanelHidden) togglePanel();
    }
    function togglePanel() {
        isPanelHidden = !isPanelHidden;
        uiCustom.stealth = isPanelHidden;
        try { localStorage.setItem(UI_CUSTOM_KEY, JSON.stringify(uiCustom)); } catch (e) {}
        if (isPanelHidden) {
            statusBox.style.opacity = '0';
            statusBox.style.transform = 'translateY(10px)';
            statusBox.style.pointerEvents = 'none';
            // прячем вообще всё: статус, шестерёнку и открытое меню
            gearBtn.style.display = 'none';
            menuPanel.classList.remove('visible');
            gearBtn.classList.remove('open');
            alertBanner.classList.remove('show');
            roundModal.classList.remove('visible');
            roundModalOpen = false;
            moodChip.classList.remove('visible');
            mateCounter.classList.remove('visible');
            chatBubble.classList.remove('show');
            fxFlash.classList.remove('show');
            renderInsight();
            renderPawnRadar();
            renderThreatRadar();
            renderHang();
            renderGifts();
            renderCoords();
            hideBookLine();
            clearReply();
            removeHighlights();
            clearQualityBadge();
            suggestBadge = null;
            hideFutureRibbon();
            clearFuturePlayback();
        } else {
            statusBox.style.opacity = '1';
            statusBox.style.transform = 'translateY(0)';
            gearBtn.style.display = '';
            renderInsight();
            renderMood();
            pawnRadarFen = ''; threatRadarFen = ''; hangFen = ''; giftFen = '';
            renderPawnRadar();
            renderThreatRadar();
            renderHang();
            renderGifts();
            renderCoords();
        }
    }

    // ── ДОБАВЛЕНО v44.3: говорим движку, как играть (UCI-опции) ──
    // Contempt — реальная опция Stockfish: смещает оценку ничьих.
    // + : движок избегает ничьих, играет на победу, активнее идёт в осложнения
    // − : движок охотнее идёт на упрощения/ничью, играет надёжнее
    const STYLE_CONTEMPT = { balanced: 0, aggressive: 40, defensive: -35, gambit: 70, positional: -20, sharp: 55, solid: -55, human: 10, hunter: 65, brilliant: 55 };

    function applyEngineStyle() {
        if (!engine) return false;
        const mod = window.__CHESS_ASSIST_STYLES__ && window.__CHESS_ASSIST_STYLES__[engineStyle];
        const c = mod && typeof mod.contempt === 'number'
            ? mod.contempt : (STYLE_CONTEMPT[engineStyle] || 0);
        // новые сборки зовут опцию Contempt, старые — UCI_Contempt; неизвестную движок просто игнорирует
        engine.postMessage(`setoption name Contempt value ${c}`);
        engine.postMessage(`setoption name UCI_Contempt value ${c}`);
        // полная сила всегда — стиль не должен ослаблять поиск
        engine.postMessage('setoption name Skill Level value 20');
        return true;
    }

    function clearSearchWatchdog() {
        if (searchWatchdog) { clearTimeout(searchWatchdog); searchWatchdog = null; }
    }

    function armSearchWatchdog(ms) {
        clearSearchWatchdog();
        searchWatchdog = setTimeout(() => {
            searchWatchdog = null;
            clearSuggestTimer();
            discardBestmove = false;
            ratingActive = false;
            pendingRating = null;
            isCalculating = false;
            futureActive = false;
            if (!isPanelHidden) setStatus('⚠️', 'Engine timeout — сброс', [], '#ffcc00');
            setTimeout(flushQueuedRating, 0);
        }, ms);
    }

    // ── кэш позиций ──────────────────────────────────────────────
    function cacheKeyOf(fen) {
        // первые 4 поля FEN: доска, чей ход, рокировка, взятие на проходе
        return `${(fen || '').split(' ').slice(0, 4).join(' ')}|${engineStyle}`;
    }
    function storeCache(fen, lines, depth) {
        const key = cacheKeyOf(fen);
        engineCache.delete(key);
        engineCache.set(key, { lines: lines.map(m => ({ ...m })), depth: depth || 0, ts: Date.now() });
        if (engineCache.size > CACHE_LIMIT) {
            const oldest = engineCache.keys().next().value;
            if (oldest) engineCache.delete(oldest);
        }
    }
    function getCache(fen) {
        if (!featCache || featRumble) return null; // в режиме борьбы кэш обходит голосование
        return engineCache.get(cacheKeyOf(fen)) || null;
    }
    function useCache(fen) {
        const hit = getCache(fen);
        if (!hit) return false;
        multipvMoves = hit.lines.map(m => ({ ...m }));
        lastSearchDepth = hit.depth;
        cacheHits++;
        lastWasCacheHit = true;
        return true;
    }

    // единая точка запуска поиска: опции, позиция, лимиты и watchdog
    function startEngineSearch(fen, depth, movetime) {
        if (!engine) return;
        clearSuggestTimer();
        cancelPreMove();
        const tp = ratingActive ? { minTime: 0, multipv: 5 } : TEMPO[tempoMode];
        movetime = Math.max(movetime, tp.minTime);
        if (tempoMode === 'bullet' && !ratingActive && tp.movetimeMax) {
            movetime = Math.min(movetime, Math.round(1 + Math.random() * (tp.movetimeMax - 1)));
        }
        // глубокий мат-поиск: даём движку больше времени/глубины, чтобы видеть мат, как chess.com
        if (featMateHunt && !ratingActive && tempoMode !== 'bullet' && tempoMode !== 'blitz') {
            movetime = Math.max(movetime, tempoMode === 'slow' ? 4000 : 1200);
            depth = Math.max(depth, 240);
        }
        lastSearchFen = fen;
        lastSearchDepth = 0;
        if (featRumble && rumbleWorkers.length === RUMBLE_SIZE && rumbleWorkers.every(w => w && w.ready)) {
            startRumbleSearch(fen, depth, movetime);
            return;
        }
        applyEngineStyle();
        engine.postMessage(`setoption name MultiPV value ${tp.multipv}`);
        engine.postMessage(`position fen ${fen}`);
        engine.postMessage(`go depth ${depth} movetime ${movetime}`);
        armSearchWatchdog(movetime + 5000);
    }
    // ── КОНЕЦ v44.3 ─────────────────────────────────────────────

    function gmFetch(url, responseType) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET', url, responseType,
                onload: function (r) {
                    if (r.status === 200 || r.status === 0) resolve(responseType === 'arraybuffer' ? r.response : r.responseText);
                    else reject(new Error('Status ' + r.status));
                },
                onerror: function (e) { reject(e); }
            });
        });
    }

    let engineGlueCache = [];
    let engineGlueCtx = null;

    function startEngineWorker(glue, wasmUrl, label, usedLocalWasm) {
        if (engine) { try { engine.terminate(); } catch (e) {} engine = null; }
        if (engineInitTimer) { clearTimeout(engineInitTimer); engineInitTimer = null; }
        engine = new Worker(makeWorkerUrl(glue, wasmUrl));

            engine.onmessage = function (e) {
                const line = e.data;
                if (line === 'uciok') {
                    engine.postMessage(`setoption name Hash value ${engineHash}`);
                    engine.postMessage('setoption name Threads value 4');
                    engine.postMessage('setoption name MultiPV value 5');
                    engine.postMessage('isready');
                } else if (line === 'readyok') {
                    if (engineInitTimer) { clearTimeout(engineInitTimer); engineInitTimer = null; }
                    isEngineReady = true;
                    applyEngineStyle(); // применяем сохранённый стиль сразу после инициализации
                    if (featRumble) ensureRumbleWorkers();
                    setStatus('♟️', `Ready (${label})`, ['J: 1', 'K: 3', 'F2: Color', 'F3: Flip'], '#00ff88');
                } else if (line.includes('multipv')) {
                    parseMultiPVLine(line);
                } else if (line.startsWith('bestmove')) {
                    handleSearchComplete();
                }
            };
            engine.onerror = function (err) {
                clearSearchWatchdog();
                ratingActive = false;
                pendingRating = null;
                isCalculating = false;
                console.error('Engine worker error:', err);
                tryFallback('worker error');
            };
            engine.postMessage('uci');
            engineInitTimer = setTimeout(() => {
                if (isEngineReady) return;
                tryFallback('таймаут инициализации');
            }, 10000);
        }

        function tryFallback(reason) {
            if (engineInitTimer) { clearTimeout(engineInitTimer); engineInitTimer = null; }
            console.warn('Engine init problem:', reason, '| glue #' + engineGlueIndex);
            isEngineReady = false;
            if (engineGlueIndex < engineGlueCache.length - 1) {
                engineGlueIndex++;
                const next = engineGlueCache[engineGlueIndex];
                if (!isPanelHidden) setStatus('🔄', `Движок: пробую следующий glue (#${engineGlueIndex + 1})...`, [], '#ffcc00');
                startEngineWorker(next.text, engineGlueCtx.wasmUrl, next.label, engineGlueCtx.usedLocalWasm);
                return;
            }
            if (engineSource === 'nnue') {
                console.warn('[Chess Assist] NNUE engine failed, falling back to GitHub Stockfish 19');
                engineSource = 'github';
                try { localStorage.setItem('chess_assist_engine_src', 'github'); } catch (e) {}
                initEngine();
                return;
            }
            if (!isPanelHidden) setStatus('⚠️', 'Engine error — перезапусти страницу', [], '#ff5555');
        }

    // ── отложенный показ хода (задержка настраивается в TEMPO) ────
    function caAutoDebug(stage, data) {
        const o = Object.assign({ stage: stage, ts: Date.now() }, data || {});
        const s = JSON.stringify(o);
        try {
            const w = (typeof unsafeWindow !== 'undefined') ? unsafeWindow : window;
            w.__CA_AUTO_DEBUG__ = o;
            if (w.document) w.document.documentElement.setAttribute('data-ca-auto-debug', s);
            if (w.localStorage) w.localStorage.setItem('ca_auto_debug', s);
        } catch (e) {}
        try {
            document.documentElement.setAttribute('data-ca-auto-debug', s);
            localStorage.setItem('ca_auto_debug', s);
        } catch (e) {}
    }

    function clearSuggestTimer() {
        if (suggestTimer) { clearTimeout(suggestTimer); suggestTimer = null; }
    }

    // показываем ход из кэша тоже через задержку blitz
    function showBestMoveSoon() {
        if (!TEMPO[tempoMode].delay) { processBestMove(); return; }
        clearSuggestTimer();
        suggestTimer = setTimeout(function () {
            suggestTimer = null;
            processBestMove();
        }, TEMPO[tempoMode].delay);
    }

    // ── авто-ход: реально жмём клетки на доске chess.com ──────────
    function cancelAutoMove() {
        if (autoMoveWatchdog) { clearTimeout(autoMoveWatchdog); autoMoveWatchdog = null; }
        if (autoMoveTimer) { clearTimeout(autoMoveTimer); autoMoveTimer = null; }
        autoMovePending = false;
        autoMoveBaseFen = '';
        cancelPreMove();
    }

    // ── ПреМув: долго думаем серию ходов, потом быстро её проигрываем ──
    function cancelPreMove() {
        if (premoveTimer) { clearTimeout(premoveTimer); premoveTimer = null; }
        premoveQueue = [];
        premoveIndex = 0;
        premoveRunning = false;
        premoveLastFen = '';
    }

    function maybeStartPreMove(uci) {
        if (!featAutoMove || autoMoveMode !== 'pre' || premoveRunning) return;
        if (futureActive || roundModalOpen || featRumble || currentMode !== 'j') return;
        const fen = currentFen || getFEN();
        if (!fen || fen.split(' ')[1] !== myColor) return;
        if (typeof Chess !== 'undefined') {
            try { if (new Chess(fen).game_over()) return; } catch (e) {}
        }
        if (!isPanelHidden) setStatus('⚡', 'ПреМув: считаю серию ходов...', [], '#00d4ff');
        startWholeGame();
    }

    function startPreMovePlayback(moves) {
        cancelPreMove();
        if (!moves || !moves.length) return;
        premoveQueue = moves.slice();
        premoveIndex = 0;
        premoveRunning = true;
        premoveLastFen = currentFen || getFEN();
        if (!isPanelHidden) setStatus('⚡', `ПреМув: ${moves.length} ходов`, moves.slice(0, 6), '#00d4ff');
        playNextPreMove();
    }

    function playNextPreMove() {
        premoveTimer = null;
        if (!premoveRunning || premoveIndex >= premoveQueue.length) { cancelPreMove(); return; }
        const uci = premoveQueue[premoveIndex++];
        if (!playMoveViaBoardApi(uci)) { cancelPreMove(); return; }
        // если соперник не ответил за 8 секунд — сбрасываем серию
        premoveTimer = setTimeout(function () {
            if (premoveRunning) cancelPreMove();
        }, 8000);
    }

    function tickPreMove(fen) {
        if (!premoveRunning || !fen || fen === premoveLastFen) return;
        premoveLastFen = fen;
        if (fen.split(' ')[1] === myColor) {
            if (premoveTimer) { clearTimeout(premoveTimer); premoveTimer = null; }
            playNextPreMove();
        }
    }

    function opponentDifficulty() {
        return Math.max(0, Math.min(1, lastOppDifficulty));
    }

    function heuristicOpponentDifficulty(prevFen, fen) {
        try {
            if (typeof Chess === 'undefined') return 0.5;
            const mv = detectPlayedMove(prevFen, fen);
            if (!mv || !mv.uci || mv.uci.length < 4) return 0.5;
            const chess = new Chess(prevFen);
            const from = mv.uci.slice(0, 2), to = mv.uci.slice(2, 4);
            const captured = chess.get(to);
            const m = chess.move({ from, to, promotion: mv.uci[4] || 'q' });
            if (!m) return 0.5;
            const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
            let d = 0.42;
            if (captured) d += Math.min(0.28, (VAL[captured.type] || 0) * 0.032);
            if (/[+#]/.test(m.san)) d += 0.2;
            if (m.piece === 'k') d += 0.1;
            if (m.piece === 'q') d += 0.08;
            return Math.max(0, Math.min(1, d));
        } catch (e) { return 0.5; }
    }

    function autoMoveDelayMs() {
        const a = isFinite(autoDelayA) ? autoDelayA : 0;
        const plain = (!isFinite(autoDelayB) || autoDelayB <= a)
            ? a : a + Math.random() * (autoDelayB - a);
        if (randomStyle !== 'human') return Math.round(plain * 1000);

        // человечный стиль: сложный ход соперника → длиннее «думаем», зевок → быстрее
        const diff = opponentDifficulty();
        const weight = Math.max(0, humanRandomWeight) / 100;
        const jitter = Math.max(0, humanRandomJitter) / 100;
        const factor = Math.max(0.05, 1 + (diff - 0.5) * 2 * weight);
        const jit = jitter > 0 ? (1 + (Math.random() * 2 - 1) * jitter) : 1;
        return Math.max(0, Math.round(plain * factor * jit * 1000));
    }

    function performAutoMove(uci) {
        autoMoveTimer = null;
        playMoveViaBoardApi(uci);
        autoMoveWatchdog = setTimeout(function () {
            autoMovePending = false;
            autoMoveWatchdog = null;
        }, 3000);
    }

    // Прямой вызов внутреннего API доски: сайт сам добавляет ac-телеметрию
    // и отправляет ход через свой connection — синтетические клики не нужны.
    function playMoveViaBoardApi(uci) {
        if (!uci || uci.length < 4) return false;
        const boardNode = document.querySelector('wc-chess-board, chess-board');
        const g = boardNode && boardNode.game;
        const boardInfo = { found: !!boardNode, game: !!g, moveFn: !!(g && typeof g.move === 'function') };
        console.log('[CA auto] board', boardInfo);
        caAutoDebug('board', boardInfo);
        if (!g || typeof g.move !== 'function') return false;

        let legal = [];
        try { legal = (typeof g.getLegalMoves === 'function' ? g.getLegalMoves() : []) || []; } catch (e) { legal = []; }
        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        const promo = uci.length > 4 ? uci[4].toLowerCase() : '';
        let pick = null;
        for (const m of legal) {
            if (!m || m.from !== from || m.to !== to) continue;
            if (promo) {
                const pm = /=(qrbn)/i.exec(m.san || '');
                if (!pm || pm[1].toLowerCase() !== promo) continue;
            }
            pick = m;
            break;
        }
        const pickInfo = { legal: legal.length, from, to, promo, pick: pick && pick.san };
        console.log('[CA auto] pick', pickInfo);
        caAutoDebug('pick', pickInfo);
        try {
            // userGenerated: true — именно этот флаг заставляет сайт отправить ход на сервер.
            // Для превращений движок доски ждёт поле promotion (q/r/b/n), одного SAN недостаточно.
            if (pick) {
                const out = Object.assign({}, pick, { userGenerated: true });
                if (promo) out.promotion = promo;
                g.move(out);
            } else if (promo) {
                g.move({ from: from, to: to, promotion: promo, userGenerated: true });
            } else {
                g.move(uci); // запасной вариант: некоторые версии движка принимают UCI-строку
            }
            console.log('[CA auto] moved', pick ? pick.san : uci, promo || '');
            caAutoDebug('moved', { move: pick ? pick.san : uci, promotion: promo || null, userGenerated: true });
            return true;
        } catch (e) {
            console.warn('[Chess Assist] board.game.move failed:', e);
            caAutoDebug('error', { message: String(e && e.message || e) });
            return false;
        }
    }

    function maybeAutoMove(uci) {
        if (!featAutoMove || !uci || uci.length < 4) {
            caAutoDebug('disabled', { enabled: featAutoMove, uci: uci });
            return;
        }
        const dbgFen = currentFen || getFEN();
        const info = {
            uci: uci, mode: currentMode, rumble: featRumble, dialog: roundModalOpen,
            turn: dbgFen && dbgFen.split(' ')[1], myColor: myColor,
            pending: autoMovePending, lastKey: autoMoveKey
        };
        console.log('[CA auto] maybe', info);
        caAutoDebug('maybe', info);
        if (roundModalOpen || currentMode !== 'j') {
            caAutoDebug('guard-mode', info);
            return;
        }
        const fen = currentFen || getFEN();
        if (!fen || (autoMoveMode !== 'analysis' && fen.split(' ')[1] !== myColor)) {
            caAutoDebug('guard-turn', info);
            return;
        }
        const key = fenKeyOf(fen) + '|' + uci;
        if (autoMovePending || key === autoMoveKey) {
            caAutoDebug('guard-dup', Object.assign({}, info, { key: key }));
            return;
        }
        if (typeof Chess !== 'undefined') {
            try { if (new Chess(fen).game_over()) { caAutoDebug('guard-over', info); return; } } catch (e) {}
        }
        autoMovePending = true;
        autoMoveBaseFen = fen;
        autoMoveKey = key;
        // bullet: гарантированная задержка 0–100 мс вместо «как только движок готов»
        const wait = tempoMode === 'bullet'
            ? Math.round(Math.random() * 100)
            : autoMoveDelayMs();
        caAutoDebug('scheduled', Object.assign({}, info, { wait: wait, key: key }));
        if (!isPanelHidden) {
            setStatus('🤖', `Авто-ход: ${uci.toUpperCase()}${wait ? ` · через ${(wait / 1000).toFixed(1)} с` : ''}`, [uci], '#00d4ff');
        }
        if (wait > 0) autoMoveTimer = setTimeout(() => performAutoMove(uci), wait);
        else performAutoMove(uci);
    }

    // ── v68.0: общая точка завершения поиска (один движок или борьба) ──
    function handleSearchComplete() {
        clearSearchWatchdog();
        if (discardBestmove) {
            discardBestmove = false;
            ratingActive = false;
            isCalculating = false;
            pendingRating = null;
            clearSuggestTimer();
            return;
        }
        // держим isCalculating=true во время паузы,
        // чтобы auto-J и оценка не запустили новый поиск раньше показа хода
        if (TEMPO[tempoMode].delay && !ratingActive &&
            !(currentMode === 'f1' && futureActive)) {
            clearSuggestTimer();
            suggestTimer = setTimeout(function () {
                suggestTimer = null;
                if (discardBestmove) {
                    discardBestmove = false;
                    ratingActive = false;
                    pendingRating = null;
                    isCalculating = false;
                    return;
                }
                finishSearchNow();
            }, TEMPO[tempoMode].delay);
            return;
        }
        finishSearchNow();
    }

    function finishSearchNow() {
        let continued = false;
        try {
            if (ratingActive) finishRating();
            else if (currentMode === 'f1' && futureActive) continued = stepWholeGame();
            else processBestMove();
        } catch (err) {
            console.error('processBestMove error:', err);
            if (!isPanelHidden) setStatus('⚠️', `Ошибка разбора хода: ${(err && err.message) || err}`, [], '#ff5555');
        } finally {
            ratingActive = false;
            pendingRating = null;
            if (!continued) isCalculating = false;
        }
        if (featCache && !featRumble && lastSearchFen && multipvMoves.length) {
            storeCache(lastSearchFen, multipvMoves, lastSearchDepth);
        }
        setTimeout(flushQueuedRating, 0);
    }

    function makeWorkerUrl(glue, wasmUrl) {
        const glueUrl = URL.createObjectURL(new Blob([glue], { type: 'application/javascript' }));
        return wasmUrl ? (glueUrl + '#' + encodeURIComponent(wasmUrl)) : glueUrl;
    }

    // ── «борьба крутяк»: N воркеров, у каждого свой стиль и голос ─────
    function rumbleRoster() {
        const roster = [];
        for (let i = 0; i < RUMBLE_SIZE; i++) roster.push(RUMBLE_POOL[(rumbleCursor + i) % RUMBLE_POOL.length]);
        rumbleCursor = (rumbleCursor + 1) % RUMBLE_POOL.length;
        return roster;
    }

    function stopRumbleWorkers() {
        rumbleWorkers.forEach(w => { try { w.terminate(); } catch (e) {} });
        rumbleWorkers = [];
        rumbleResults = [];
    }

    function ensureRumbleWorkers() {
        if (rumbleWorkers.length === RUMBLE_SIZE) return;
        if (!engineGlueCache.length || !engineGlueCtx) return; // основной движок ещё грузится — вызовем позже
        stopRumbleWorkers();
        const glue = (engineGlueCache[engineGlueIndex] || engineGlueCache[0]).text;
        const wasmUrl = engineGlueCtx.wasmUrl;
        for (let i = 0; i < RUMBLE_SIZE; i++) {
            let w;
            try { w = new Worker(makeWorkerUrl(glue, wasmUrl)); }
            catch (err) { console.error('Rumble worker init:', err); break; }
            const idx = i;
            w.ready = false;
            w.onmessage = function (e) {
                const line = e.data;
                const slot = rumbleResults[idx];
                if (!slot) return;
                if (line === 'uciok') {
                    const c = STYLE_CONTEMPT[slot.style] || 0;
                    w.postMessage(`setoption name Hash value ${Math.max(32, Math.floor(engineHash / RUMBLE_SIZE))}`);
                    w.postMessage('setoption name Threads value 1');
                    w.postMessage('setoption name MultiPV value 5');
                    w.postMessage(`setoption name Contempt value ${c}`);
                    w.postMessage(`setoption name UCI_Contempt value ${c}`);
                    w.postMessage('setoption name Skill Level value 20');
                    w.postMessage('isready');
                } else if (line === 'readyok') {
                    w.ready = true;
                    if (!isPanelHidden && rumbleWorkers.length === RUMBLE_SIZE && rumbleWorkers.every(x => x.ready)) {
                        setStatus('⚔️', `Борьба готова · ${RUMBLE_SIZE} Stockfish`, [], '#ff9e64');
                    }
                } else if (line.includes('multipv')) {
                    parseMultiPVLine(line, slot.lines);
                } else if (line.startsWith('bestmove') && slot.searching) {
                    slot.searching = false;
                    if (rumbleResults.length === RUMBLE_SIZE && rumbleResults.every(s => !s.searching)) finishRumbleSearch();
                }
            };
            w.onerror = function (err) {
                console.error('Rumble worker error:', err);
                stopRumbleWorkers();
                if (!isPanelHidden) setStatus('⚠️', 'Борьба: сбой воркера — один движок', [], '#ffcc00');
            };
            rumbleWorkers.push(w);
            rumbleResults.push({ lines: [], searching: false, best: '', style: RUMBLE_POOL[(rumbleCursor + i) % RUMBLE_POOL.length] });
            w.postMessage('uci');
        }
        if (rumbleWorkers.length !== RUMBLE_SIZE) {
            stopRumbleWorkers();
            if (!isPanelHidden) setStatus('⚠️', 'Борьба: не запустить воркеры', [], '#ff5555');
        }
    }

    function startRumbleSearch(fen, depth, movetime) {
        clearSuggestTimer();
        const tp = ratingActive ? { minTime: 0, multipv: 5 } : TEMPO[tempoMode];
        movetime = Math.max(movetime, tp.minTime);
        if (tempoMode === 'bullet' && !ratingActive && tp.movetimeMax) {
            movetime = Math.min(movetime, Math.round(1 + Math.random() * (tp.movetimeMax - 1)));
        }
        rumbleRosterNow = rumbleRoster();
        rumbleWorkers.forEach((w, i) => {
            const slot = rumbleResults[i];
            slot.lines = [];
            slot.searching = true;
            slot.best = '';
            slot.style = rumbleRosterNow[i];
            const c = STYLE_CONTEMPT[slot.style] || 0;
            w.postMessage(`setoption name Contempt value ${c}`);
            w.postMessage(`setoption name UCI_Contempt value ${c}`);
            w.postMessage('setoption name Skill Level value 20');
            w.postMessage(`setoption name MultiPV value ${tp.multipv}`);
            w.postMessage(`position fen ${fen}`);
            w.postMessage(`go depth ${depth} movetime ${movetime}`);
        });
        armSearchWatchdog(movetime + 5000);
        if (!isPanelHidden) setStatus('⚔️', `Борьба: ${rumbleRosterNow.map(s => STYLE_SHORT[s] || s).join(' / ')}`, [], '#ff9e64');
    }

    function finishRumbleSearch() {
        const agg = new Map();
        rumbleResults.forEach((slot) => {
            const lines = (slot.lines || []).slice().sort((a, b) => b.score - a.score);
            lines.forEach((m, rank) => {
                const sc = Math.max(-90000, Math.min(90000, m.score || 0));
                let e = agg.get(m.move);
                if (!e) {
                    e = { move: m.move, total: 0, n: 0, votes: 0, pv: m.pv || m.move, isMate: m.isMate, mateIn: m.mateIn, topScore: -Infinity };
                    agg.set(m.move, e);
                }
                e.total += sc; e.n++;
                if (rank === 0) e.votes++;
                if (sc > e.topScore) {
                    e.topScore = sc; e.pv = m.pv || m.move;
                    e.isMate = m.isMate; e.mateIn = m.mateIn;
                }
            });
        });
        multipvMoves = Array.from(agg.values()).map(e => ({
            move: e.move,
            score: Math.round(e.total / e.n),
            isMate: e.isMate,
            mateIn: e.mateIn,
            pv: e.pv || e.move,
            votes: e.votes,
            voters: e.n
        })).sort((a, b) => (b.votes - a.votes) || (b.score - a.score));
        if (!isPanelHidden && multipvMoves.length) {
            const win = multipvMoves[0];
            setStatus('⚔️', `Борьба: ${win.move.toUpperCase()} · ${win.votes}/${RUMBLE_SIZE} голосов · ${rumbleRosterNow.map(s => STYLE_SHORT[s] || s).join('/')}`, [], '#ff9e64');
        }
        handleSearchComplete();
    }

        async function initEngine() {
            try {
                let wasmUrl = null;
                let usedLocalWasm = false;
                if (engineSource === 'nnue') {
                    wasmUrl = NNUE_WASM;
                    if (!isPanelHidden) setStatus('🧠', 'NNUE WASM (jsDelivr) — загрузка...', [], '#00d4ff');
                }
                if (engineSource === 'local') {
                    try {
                        const buf = await gmFetch(LOCAL_WASM_PATH, 'arraybuffer');
                        if (!buf || buf.byteLength < 1000000) throw new Error('bad wasm');
                        wasmObjectUrl = URL.createObjectURL(new Blob([buf], { type: 'application/wasm' }));
                        wasmUrl = wasmObjectUrl;
                        usedLocalWasm = true;
                        if (!isPanelHidden) setStatus('💾', `Локальный Stockfish 19 · ${(buf.byteLength / 1048576).toFixed(0)} МБ`, [], '#00ff88');
                    } catch (e) {
                        console.error('Local wasm failed, fallback to GitHub:', e);
                        engineSource = 'github';
                        if (!isPanelHidden) setStatus('⚠️', 'Локальный wasm недоступен — GitHub', [], '#ffcc00');
                    }
                }

                // сначала тот, что раньше считался «запасным»: на практике он рабочее
                engineGlueCache = [];
                const candidates = engineSource === 'nnue'
                    ? [{ label: 'stockfish-nnue.wasm', local: '', remote: NNUE_GLUE }]
                    : [
                        { label: 'stockfish-19-asm.js', local: LEGACY_GLUE_PATH, remote: STOCKFISH_WASM_LEGACY },
                        { label: 'stockfish-19.js', local: LOCAL_GLUE_PATH, remote: STOCKFISH_WASM_WORKER }
                    ];
                for (const c of candidates) {
                    // NNUE тянем только с CDN; остальные — GitHub сначала
                    const urls = engineSource === 'nnue'
                        ? [c.remote]
                        : (engineSource === 'github' ? [c.remote, c.local] : [c.local, c.remote]);
                    let text = null;
                    for (const url of urls) {
                        try { text = await gmFetch(url, 'text'); } catch (e) {}
                        if (text && text.length > 1000) break;
                    }
                    if (text && text.length > 1000) engineGlueCache.push({ text, label: c.label });
                }
                if (!engineGlueCache.length) throw new Error('glue unavailable');

                engineGlueIndex = 0;
                engineGlueCtx = { wasmUrl, usedLocalWasm };
                startEngineWorker(engineGlueCache[0].text, wasmUrl, engineGlueCache[0].label, usedLocalWasm);
            } catch (err) {
                console.error('Engine init error:', err);
                setStatus('⚠️', 'GitHub Error', [], '#ff5555');
            }
        }

    function parseMultiPVLine(line, target) {
        const bucket = Array.isArray(target) ? target : multipvMoves;
        const pvMatch = line.match(/pv\s+([a-h][1-8][a-h][1-8][qrbn]?.*)/);
        const cpMatch = line.match(/score\s+cp\s+(-?\d+)/);
        const mateMatch = line.match(/score\s+mate\s+(-?\d+)/);
        const depthMatch = line.match(/\bdepth\s+(\d+)/);
        if (depthMatch) lastSearchDepth = parseInt(depthMatch[1]);

        if (pvMatch) {
            const fullPv = pvMatch[1].trim();
            const move = fullPv.split(' ')[0];
            let score = 0, isMate = false, mateIn = 0;

            if (mateMatch) {
                isMate = true; mateIn = parseInt(mateMatch[1]);
                score = mateIn > 0 ? (100000 - mateIn) : (-100000 - mateIn);
            } else if (cpMatch) {
                score = parseInt(cpMatch[1]);
            }

            const idx = bucket.findIndex(m => m.move === move);
            if (idx !== -1) {
                bucket[idx] = { ...bucket[idx], score, isMate, mateIn, pv: fullPv };
            } else {
                bucket.push({ move, score, isMate, mateIn, pv: fullPv });
            }
        }
    }

    // материал-ориентированный выбор: при отставании гонимся за патом/шахами/разменами,
    // при перевесе — упрощаем позицию и меняем фигуры
    function applyMaterialTactics(styleApplied, mateFound) {
        checkerNote = '';
        if (featRumble || styleApplied || mateFound) return false;
        if (currentMode !== 'j' && currentMode !== 'k') return false;
        if (!multipvMoves.length) return false;
        const report = materialReport(currentFen);
        const ourSide = (myColor === 'w') ? report.w : report.b;
        const oppSide = (myColor === 'w') ? report.b : report.w;
        const our = (myColor === 'w') ? report.balance : -report.balance;

        // чекер(mat SaaS): K+Q / K+R против insufficient material — мат уже неизбежен
        const doomedMate = oppSide.simpleMate && ourSide.insufficient;
        if (ourSide.insufficient && oppSide.simpleMate) checkerNote = 'ЧЕКЕР: МАТ У ОПП';
        else if (ourSide.insufficient) checkerNote = 'ЧЕКЕР: НЕДОСТАТОЧНО';
        else if (oppSide.insufficient) checkerNote = 'ЧЕКЕР: ОПП НЕ МОЖЕТ';

        // пат — только при прям большом перевесе соперника или в уже проигранной чекером позиции
        const wantStalemate = doomedMate || our <= -900;
        if (!wantStalemate && our > -250 && our < 250 && !ourSide.insufficient && !oppSide.insufficient) return false;
        const bestScore = multipvMoves[0].score;
        const window = wantStalemate ? 140 : (our <= -250 ? 100 : 70);
        const pool = multipvMoves.filter(m => bestScore - m.score <= window);

        if (wantStalemate) {
            const stale = pool.find(m => leadsToStalemate(currentFen, m.move)) ||
                multipvMoves.find(m => leadsToStalemate(currentFen, m.move));
            if (stale) {
                selectedMove = stale.move; selectedPv = stale.pv || stale.move;
                tacticNote = doomedMate ? 'ПАТ-ЕДИНСТВЕННЫЙ ШАНС' : 'ПАТ-ЛОВУШКА'; return true;
            }
        }
        if (our <= -250) {
            const chk = pool.find(m => moveGivesCheck(currentFen, m.move));
            if (chk) {
                selectedMove = chk.move; selectedPv = chk.pv || chk.move;
                tacticNote = 'ШАХ-НАДЕЖДА'; return true;
            }
        }
        const caps = pool.filter(m => capturedValue(currentFen, m.move) > 0)
            .sort((a, b) => capturedValue(currentFen, b.move) - capturedValue(currentFen, a.move));
        if (caps.length && !ourSide.insufficient) {
            selectedMove = caps[0].move; selectedPv = caps[0].pv || caps[0].move;
            tacticNote = our <= -250 ? 'РАЗМЕН' : 'УПРОЩЕНИЕ'; return true;
        }
        if (ourSide.insufficient) tacticNote = 'ИЩУ ПАТ';
        return false;
    }

    // встроенный совет из трёх бриллиантов: 3 алгоритма × по 3 мнения,
    // побеждает ход, набравший больше всего голосов. Не отключается.
    function brilliantCouncil(mod, baseCtx) {
        if (!mod || typeof mod.choose !== 'function' || !baseCtx.moves || !baseCtx.moves.length) return null;
        const variants = [
            { temperature: Math.min(1, (baseCtx.temperature || 0) + 0.15), aggression: Math.min(1, (baseCtx.aggression || 0) + 0.1), sacBudget: (baseCtx.sacBudget || 0) + 60 },
            { temperature: baseCtx.temperature || 0, aggression: baseCtx.aggression || 0, sacBudget: baseCtx.sacBudget || 0 },
            { temperature: Math.max(0, (baseCtx.temperature || 0) - 0.15), aggression: Math.max(0, (baseCtx.aggression || 0) - 0.1), sacBudget: Math.max(0, (baseCtx.sacBudget || 0) - 60) }
        ];
        const isLegal = function (uci) {
            if (!uci || uci.length < 4) return false;
            if (baseCtx.moves.some(m => m.move === uci)) return true;
            if (typeof Chess === 'undefined') return false;
            try {
                const g = new Chess(baseCtx.fen);
                return !!g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
            } catch (e) { return false; }
        };
        const scoreFor = function (uci) {
            const m = baseCtx.moves.find(x => x.move === uci);
            return m ? m.score : -Infinity;
        };
        const votes = new Map();
        let brilliant = false;
        let total = 0;
        for (const v of variants) {
            const used = new Set();
            for (let round = 0; round < 3; round++) {
                const available = baseCtx.moves.filter(m => !used.has(m.move));
                if (!available.length) break;
                let pick = null;
                try {
                    pick = mod.choose(Object.assign({}, baseCtx, v, { council: true, moves: available }));
                } catch (e) { pick = null; }
                if (!pick || !pick.move || !isLegal(pick.move) || used.has(pick.move)) break;
                used.add(pick.move);
                votes.set(pick.move, (votes.get(pick.move) || 0) + 1);
                total++;
                if (pick.brilliant) brilliant = true;
            }
        }
        if (!votes.size) return null;
        let bestMove = null, bestCount = -1, bestScore = -Infinity;
        votes.forEach((count, uci) => {
            const sc = scoreFor(uci);
            if (count > bestCount || (count === bestCount && sc > bestScore)) {
                bestMove = uci; bestCount = count; bestScore = sc;
            }
        });
        const src = baseCtx.moves.find(m => m.move === bestMove);
        councilNote = `СОВЕТ ${bestCount}/${total}`;
        return { move: bestMove, pv: src ? (src.pv || src.move) : bestMove, brilliant, votes: bestCount, count: total };
    }

    function processBestMove() {
        tacticNote = '';
        checkerNote = '';
        councilNote = '';
        if (!multipvMoves.length) {
            if (!isPanelHidden) setStatus('⚠️', 'No move found', [], '#ff5555');
            return;
        }

        // в «борьбе» главный критерий — число голосов движков, оценка только на втором месте
        if (featRumble) multipvMoves.sort((a, b) => (b.votes || 0) - (a.votes || 0) || b.score - a.score);
        else multipvMoves.sort((a, b) => b.score - a.score);
        let selectedMove = multipvMoves[0].move;
        const wide = tempoMode === 'slow' ? 1.6 : 1; // slow смотрит шире

        let selectedPv = multipvMoves[0].pv || selectedMove;
        let isBrilliant = false;
        let isMate = false;
        let mateDistance = 0;

        const turnIsWhite = currentFen.split(' ')[1] === 'w';
        const isMyTurn = (turnIsWhite && myColor === 'w') || (!turnIsWhite && myColor === 'b');

        // ── ДОБАВЛЕНО v44.1 (часть 3): применение стиля движка ────
        let styleApplied = false;

        // ── режим «Алгоритм»: выбор хода модулем стиля из styles/*.js ──
        // в режиме борьбы стиль задают сами воркеры — модуль поверх голосов не накладываем
        if (styleMode === 'algorithm' && !featRumble &&
            (currentMode === 'j' || currentMode === 'f1')) {
            const styleMod = window.__CHESS_ASSIST_STYLES__ && window.__CHESS_ASSIST_STYLES__[engineStyle];
            if (styleMod && typeof styleMod.choose === 'function') {
                try {
                    const styleCtx = {
                        fen: currentFen,
                        moves: multipvMoves,
                        myColor, turnIsWhite, isMyTurn,
                        mode: currentMode,
                        temperature: styleTemp / 100,
                        aggression: styleAggro / 100,
                        sacBudget: styleSac,
                        bookMove: (typeof getBookMove === 'function' ? getBookMove(currentFen) : null)
                    };
                    const pick = engineStyle === 'brilliant'
                        ? brilliantCouncil(styleMod, styleCtx)
                        : styleMod.choose(styleCtx);
                    if (pick && pick.move) {
                        let legal = multipvMoves.some(m => m.move === pick.move);
                        if (!legal && typeof Chess !== 'undefined') {
                            try {
                                const g = new Chess(currentFen);
                                const mv = g.move({
                                    from: pick.move.slice(0, 2),
                                    to: pick.move.slice(2, 4),
                                    promotion: pick.move[4] || undefined
                                });
                                legal = !!mv;
                            } catch (e) { legal = false; }
                        }
                        if (legal) {
                            selectedMove = pick.move;
                            selectedPv = pick.pv || pick.move;
                            isBrilliant = !!pick.brilliant;
                            styleApplied = true;
                        } else {
                            console.warn('[Chess Assist] style returned illegal move:', pick.move);
                        }
                    }
                } catch (err) {
                    console.warn('[Chess Assist] style algorithm failed:', err);
                }
            }
        }

        // в режиме борьбы стиль задают сами воркеры — ручной стиль поверх голосов не накладываем
        if (!featRumble && !styleApplied && engineStyle !== 'balanced' && (currentMode === 'j' || currentMode === 'f1')) {
            const bestScore = multipvMoves[0].score;
            if (bestScore < 90000) { // не матовая позиция — стилим только нормальные ходы
                const margin = engineStyle === 'aggressive' ? 60
                    : engineStyle === 'gambit' ? 90
                        : engineStyle === 'sharp' ? 75
                            : engineStyle === 'hunter' ? 80
                                : engineStyle === 'solid' ? 20
                                    : engineStyle === 'human' ? 45
                                        : engineStyle === 'positional' ? 30
                                            : 35;
                const pool = multipvMoves.filter(m => bestScore - m.score <= margin * wide);
                if (engineStyle === 'hunter') {
                    // охотник: умная жертва или атака, когда свою атакующую фигуру прикрывают
                    const hunterRank = m => {
                        const sac = isStrictSacrifice(m.move, currentFen);
                        const cap = isCaptureUci(m.move, currentFen);
                        const guarded = (sac || cap) && attackerIsDefended(m.move, currentFen);
                        return (sac && guarded) ? 3 : guarded ? 2 : sac ? 1 : 0;
                    };
                    const smart = pool.filter(m => hunterRank(m) > 0);
                    smart.sort((a, b) => hunterRank(b) - hunterRank(a) || b.score - a.score);
                    if (smart.length) {
                        selectedMove = smart[0].move;
                        selectedPv = smart[0].pv || smart[0].move;
                        isBrilliant = isStrictSacrifice(smart[0].move, currentFen);
                        styleApplied = true;
                    }
                } else if (engineStyle === 'aggressive' || engineStyle === 'gambit' || engineStyle === 'sharp') {
                    const sac = pool.find(m => isStrictSacrifice(m.move, currentFen));
                    if (sac) {
                        selectedMove = sac.move; selectedPv = sac.pv || sac.move;
                        isBrilliant = true; styleApplied = true;
                    } else {
                        const cap = pool.find(m => isCaptureUci(m.move, currentFen));
                        if (cap) { selectedMove = cap.move; selectedPv = cap.pv || cap.move; styleApplied = true; }
                    }
                } else { // defensive
                    const safe = pool.filter(m => !isStrictSacrifice(m.move, currentFen) && !isCaptureUci(m.move, currentFen));
                    if (safe.length) {
                        selectedMove = safe[0].move; selectedPv = safe[0].pv || safe[0].move; styleApplied = true;
                    }
                }
            }
        }
        // ── КОНЕЦ ДОБАВЛЕНИЯ v44.1 (часть 3) ──────────────────────

        // 🎲 непредсказуемость: случайный ход среди равных по оценке
        if (featRandom && currentMode === 'j' && !styleApplied && !featRumble) {
            const bs = multipvMoves[0].score;
            const wCp = randomStyle === 'human'
                ? randomWindow * (1 + (1 - opponentDifficulty()) * 0.8)
                : randomWindow;
            const pool = multipvMoves.filter(m => bs - m.score <= wCp * wide);
            if (pool.length > 1) {
                const pick = pool[(Math.random() * pool.length) | 0];
                selectedMove = pick.move; selectedPv = pick.pv || pick.move;
            }
        }

        // forced mate: берём самую быструю матующую линию в любом режиме, кроме ф1/борьбы
        const forcedMate = multipvMoves.find(m => m.isMate && m.mateIn > 0 && m.mateIn <= 200);
        if (forcedMate && !featRumble && !styleApplied && currentMode !== 'f1') {
            selectedMove = forcedMate.move;
            selectedPv = forcedMate.pv || forcedMate.move;
            isMate = true;
            mateDistance = Math.max(1, Math.ceil(forcedMate.mateIn / 2));
        }
        if (!isMate) {
            try { applyMaterialTactics(styleApplied, false); }
            catch (err) { console.warn('[Chess Assist] material tactics failed:', err); }
        }

        if (currentMode === 'k') {
            const mateLine = multipvMoves.find(m => m.isMate && m.mateIn > 0 && m.mateIn <= 200);
            if (mateLine) {
                selectedMove = mateLine.move;
                selectedPv = mateLine.pv;
                isMate = true;
                mateDistance = Math.max(1, Math.ceil(mateLine.mateIn / 2));
            } else if (!tacticNote) {
                const bestScore = multipvMoves[0].score;
                for (let i = 0; i < multipvMoves.length; i++) {
                    const item = multipvMoves[i];
                    if (bestScore - item.score <= (50 + styleSac + styleTemp / 2) * wide) {
                        if (isStrictSacrifice(item.move, currentFen)) {
                            selectedMove = item.move;
                            selectedPv = item.pv;
                            isBrilliant = true;
                            break;
                        }
                    }
                }
            }
        } else if (currentMode === 'j' && !styleApplied && !featRumble && !tacticNote && !isMate) {
            const bestScore = multipvMoves[0].score;
            for (let i = 0; i < multipvMoves.length; i++) {
                const item = multipvMoves[i];
                if (bestScore - item.score <= (30 + styleSac + styleTemp / 2) * wide) {
                    if (isStrictSacrifice(item.move, currentFen)) {
                        selectedMove = item.move;
                        selectedPv = item.pv;
                        isBrilliant = true;
                        break;
                    }
                }
            }
        } else if (currentMode === 'f1' && !styleApplied) {
            selectedMove = multipvMoves[0].move;
            selectedPv = multipvMoves[0].pv;
            isMate = multipvMoves[0].isMate;
            mateDistance = multipvMoves[0].isMate ? Math.max(1, Math.ceil(Math.abs(multipvMoves[0].mateIn) / 2)) : 0;
        }

        const pvMoves = selectedPv.split(' ').filter(m => m.length >= 4);
        let ourMoves = [];

        if (currentMode === 'k' || currentMode === 'f1') {
            for (let i = 0; i < pvMoves.length; i++) {
                const isMyMoveInPv = (i % 2 === 0 && isMyTurn) || (i % 2 === 1 && !isMyTurn);
                if (isMyMoveInPv) {
                    ourMoves.push(pvMoves[i]);
                    if (ourMoves.length === (currentMode === 'k' ? 3 : futureMovesCount)) break;
                }
            }
        } else {
            ourMoves = [selectedMove];
        }

        activeLine = [...ourMoves];
        lineBaseFen = currentFen;

        const isStalemate = ourMoves.length > 0 && leadsToStalemate(currentFen, ourMoves[0]);
        lastEngineEval = multipvMoves[0];
        lastEngineFen = currentFen.split(' ').slice(0, 3).join(' ');
        pushEvalPoint(currentFen, multipvMoves[0]);
        refreshKingMark(currentFen);

        // метка качества на подсказанном ходе — по тем же линиям, что потом оценит сыгранный ход
        if (featRating && ourMoves.length) {
            const sacDelta = evalDeltaFromLines(multipvMoves, selectedMove);
            const isSacMove = isStrictSacrifice(selectedMove, currentFen);
            let kind;
            if (multipvMoves[0].isMate && multipvMoves[0].mateIn > 0) kind = 'brilliant';
            else if (isSacMove && (sacDelta === null || sacDelta >= -60)) kind = 'brilliant';
            else kind = kindForKnownMove(multipvMoves, selectedMove);
            suggestBadge = { to: ourMoves[0].slice(2, 4), kind };
        } else {
            suggestBadge = null;
        }
        nextCheckSqs = computeNextCheckSqs(currentFen, ourMoves.slice(0, 1));

        // «единственный ход»: лучший ход заметно лучше всех альтернатив
        if (featOnly && multipvMoves.length >= 2 && ourMoves.length) {
            const best = multipvMoves[0], second = multipvMoves[1];
            const gap = best.score - second.score;
            if (!best.isMate && gap >= 150 && best.score >= -80 && best.score <= 250) {
                suggestBadge = { to: ourMoves[0].slice(2, 4), kind: 'only' };
                showAlert('ЕДИНСТВЕННЫЙ ХОД', 'остальные ведут к потере · не зевай', '#fbbf24', 'rgba(251,191,36,0.5)');
                if (featSound) playBeep(true);
            }
        }

        // базовая оценка позиции перед ходом — для рейтинга сыгранного хода.
        // храним ВСЕ линии, чтобы потом брать точную дельту без повторного шумного поиска.
        // работает для любой стороны — так оцениваются и ходы соперника
        if (featRating) {
            baselineEval = {
                key: fenKeyOf(currentFen),
                bestUci: multipvMoves[0].move,
                best: { ...multipvMoves[0] },
                lines: multipvMoves.map(m => ({ ...m })),
                depth: lastSearchDepth
            };
        }

        if (ourMoves.length > 0) {
            highlightMove(ourMoves, isBrilliant, isMate, false, isStalemate);
        }

        let pieceIcon = '♟';
        if (currentFen) {
            const boardMap = parseFenToBoard(currentFen);
            const firstMove = ourMoves[0];
            if (firstMove) {
                const piece = boardMap[firstMove.slice(0, 2)];
                if (piece) {
                    const icons = {
                        'P': '♙', 'N': '♘', 'B': '♗', 'R': '♖', 'Q': '♕', 'K': '♔',
                        'p': '♟', 'n': '♞', 'b': '♝', 'r': '♜', 'q': '♛', 'k': '♚'
                    };
                    pieceIcon = icons[piece] || '♟';
                }
            }
        }

        const styleTag = { defensive: ' [DEF]', aggressive: ' [AGG]', gambit: ' [GMB]', positional: ' [POS]', sharp: ' [SHP]', solid: ' [SLD]', human: ' [HUM]', hunter: ' [HNT]', brilliant: ' [BRL]' }[engineStyle] || '';
        const ev = multipvMoves[0] || { score: 0, isMate: false, mateIn: 0 };
        const evalStr = !featEval ? '' : (ev.isMate
            ? `#${ev.mateIn < 0 ? '-' : ''}${Math.max(1, Math.ceil(Math.abs(ev.mateIn) / 2))}`
            : `${ev.score >= 0 ? '+' : ''}${(ev.score / 100).toFixed(2)}`) + (lastSearchDepth ? ` d${lastSearchDepth}` : '');
        const evMatePlies = ev.isMate ? Math.abs(ev.mateIn) : 0;
        const mateMoves = Math.max(1, Math.ceil(evMatePlies / 2));
        const turnIsUs = !!currentFen && currentFen.split(' ')[1] === myColor;
        const winningNow = featMate && ev.isMate && ((ev.mateIn > 0) === turnIsUs);
        const losingNow = featMate && ev.isMate && !winningNow;
        const verdictText = losingNow ? `ВСЁ, Я БОЛЬШЕ НЕ МОГУ · МАТ ЧЕРЕЗ ${mateMoves}`
            : winningNow ? `ОН БОЛЬШЕ НЕ МОЖЕТ · МАТ ЗА ${mateMoves}` : '';
        updateMateCounter(ev, currentFen);
        const modeText = isStalemate ? 'STALEMATE (пат)'
            : verdictText || (currentMode === 'f1' ? `${futureMovesCount}-Move Future`
                : (isMate ? `MATE IN ${mateDistance}` : (isBrilliant ? `Brilliant` : `Move`)));
        const color = (isStalemate || losingNow) ? '#ff4d4d'
            : winningNow ? '#00ff88'
                : ((isMate || isBrilliant || currentMode === 'f1') ? '#00d4ff' : '#ff6b6b');
        const extraText = staleSuffix(currentFen, ourMoves) +
            (tacticNote ? ` · ${tacticNote}` : '') + (checkerNote ? ` · ${checkerNote}` : '') +
            (councilNote ? ` · ${councilNote}` : '');
        const cacheTag = lastWasCacheHit ? '⚡КЭШ · ' : '';
        const prefixText = `${cacheTag}${modeText}${styleTag}${evalStr ? ` · ${evalStr}` : ''}${extraText}`;

        // нашли форсированный мат — праздник (один раз на позицию)
        if (ev.isMate && ev.mateIn > 0) {
            const mk = fenKeyOf(currentFen);
            if (mk !== lastMateFen) {
                lastMateFen = mk;
                // выигрыш — конфетти + зелёная вспышка + фанфары
                celebrate(true); flashScreen('rgba(0,255,136,0.6)'); sayChat('mate'); playFanfare();
            }
        }

        if (!isPanelHidden) setStatus(losingNow ? '🏳️' : (winningNow ? '👑' : (lastWasCacheHit ? '⚡' : pieceIcon)), prefixText, ourMoves, color,
            (isStalemate || losingNow) ? 'rgba(255, 64, 64, 0.55)' : (winningNow ? 'rgba(0, 255, 136, 0.45)' : 'rgba(255, 255, 255, 0.1)'));
        lastWasCacheHit = false;
        if (autoMoveMode === 'pre') maybeStartPreMove(selectedMove);
        else maybeAutoMove(selectedMove);
    }

    // ── рейтинг сыгранного хода (своего и соперника) ────────────
    function startRating(beforeFen, afterFen, mv, mover) {
        if (!engine || ratingActive || isCalculating) return;
        pendingRating = { beforeFen, afterFen, mv, mover, baseline: baselineEval };
        if (useCache(afterFen)) {
            lastWasCacheHit = false;
            finishRating();
            ratingActive = false;
            isCalculating = false;
            pendingRating = null;
            setTimeout(flushQueuedRating, 0);
            return;
        }
        multipvMoves = [];
        lastSearchDepth = 0;
        isCalculating = true;
        ratingActive = true;
        // 0.7 c и d24: заметно точнее прежних 400 мс, но всё ещё не блокирует игру
        const depth = Math.min(engineDepth || 86, 24);
        startEngineSearch(afterFen, depth, featFastRating ? 300 : 700);
    }

    function finishRating() {
        const p = pendingRating;
        pendingRating = null;
        if (!featRating) return;
        if (!p || !p.baseline || !p.baseline.lines || !p.baseline.lines.length) return;
        if (!multipvMoves.length) return;

        multipvMoves.sort((a, b) => b.score - a.score);
        const baseLines = p.baseline.lines;
        const beforeBest = evalToCp(baseLines[0]);
        const isBest = !!(p.baseline.bestUci && sameMove(p.mv.uci, p.baseline.bestUci));

        let isSac = false;
        try { isSac = isStrictSacrifice(p.mv.uci, p.beforeFen); } catch (e) {}

        // если ход был в топ-5 — берём дельту из того же поиска (без шума)
        const knownDelta = evalDeltaFromLines(baseLines, p.mv.uci);
        let delta, kind;
        if (isBest) {
            delta = 0;
            kind = (isSac && beforeBest > -300) ? 'brilliant' : 'best';
        } else if (knownDelta !== null) {
            delta = knownDelta;
            kind = classifyKnown(delta, false, isSac, beforeBest);
        } else {
            const evAfter = multipvMoves[0];
            // после хода считает соперник — разворачиваем оценку на сделавшего ход
            const afterMover = -evalToCp(evAfter);
            delta = afterMover - beforeBest;
            kind = classifyUnknown(delta, isSac, beforeBest);
        }

        const info = MOVE_CLASSES[kind] || MOVE_CLASSES.good;
        const isOpponent = p.mover && p.mover !== myColor;
        const shownDelta = isOpponent ? -delta : delta;
        const sign = shownDelta >= 0 ? '+' : '';
        const deltaText = isOpponent
            ? `тебе ${sign}${(shownDelta / 100).toFixed(2)}`
            : `${sign}${(shownDelta / 100).toFixed(2)}`;

        // сложность хода соперника для «человечного» рандома между авто-ходами
        if (isOpponent) {
            const byKind = { brilliant: 1, great: 0.85, best: 0.78, good: 0.58, inaccuracy: 0.4, mistake: 0.22, blunder: 0.06 };
            let d = byKind[kind] !== undefined ? byKind[kind] : 0.5;
            d -= Math.max(-0.25, Math.min(0.25, shownDelta / 400));
            lastOppDifficulty = Math.max(0, Math.min(1, d));
            lastOppDifficultyAt = Date.now();
        }

        showMoveQuality(p.mv.to, kind);
        recordMoveLog(kind, p.mv.uci, !!isOpponent);
        recordQuality(kind, !!isOpponent);
        pushEvalPoint(p.afterFen, multipvMoves[0]);

        if (featAlerts && (kind === 'blunder' || kind === 'mistake')) {
            if (isOpponent) {
                showAlert(kind === 'blunder' ? 'СОПЕРНИК ЗЕВНУЛ' : 'СОПЕРНИК ОШИБСЯ',
                    `${info.label} · ${deltaText}`, '#00ff88', 'rgba(0,255,136,0.55)');
            } else {
                showAlert(kind === 'blunder' ? 'ОСТОРОЖНО — ЗЕВОК' : 'НЕТОЧНЫЙ ХОД',
                    `${info.label} · ${deltaText}`, '#ff5c5c', 'rgba(255,92,92,0.5)');
            }
        }

        // весёлые эффекты: каждый чип «Развлечений» реагирует на своё событие
        if (isOpponent) {
            if (kind === 'blunder') {
                celebrate(false); sayChat('oppBlunder'); flashScreen('rgba(0,255,136,0.5)'); playFanfare();
            } else if (kind === 'mistake') { sayChat('oppMistake'); }
        } else {
            if (kind === 'blunder') { sayChat('myBlunder'); flashScreen('rgba(255,60,60,0.5)'); playSad(); }
            else if (kind === 'mistake') { sayChat('myMistake'); }
            else if (kind === 'brilliant') {
                // блестящий ход — вспышка + конфетти + фанфары
                flashScreen('rgba(34,211,238,0.55)'); celebrate(false); sayChat('myBrilliant'); playFanfare();
            } else if (kind === 'great' || kind === 'best') {
                // отличный/лучший ход — лёгкий акцент без криков
                celebrate(false);
            }
        }

        // стрелка «ответ соперника»: после нашего хода показать его лучший ответ
        if (featReply) {
            if (isOpponent) clearReply();
            else drawReply(multipvMoves[0].move, p.afterFen);
        }

        // новая базовая оценка — уже для того, кто ходит следующим
        try {
            const next = new Chess(p.afterFen);
            if (!next.game_over()) {
                baselineEval = {
                    key: fenKeyOf(p.afterFen),
                    bestUci: multipvMoves[0].move,
                    best: { ...multipvMoves[0] },
                    lines: multipvMoves.map(m => ({ ...m })),
                    depth: lastSearchDepth
                };
            }
        } catch (e) {}

        if (!isPanelHidden) {
            setStatus(info.text, `${isOpponent ? 'СОПЕРНИК: ' : ''}${info.label}: ${p.mv.uci} · ${deltaText}`, [], info.color,
                kind === 'blunder' ? 'rgba(255, 92, 92, 0.55)'
                    : kind === 'mistake' ? 'rgba(255, 158, 100, 0.45)'
                        : kind === 'inaccuracy' ? 'rgba(242, 204, 96, 0.4)'
                            : 'rgba(255, 255, 255, 0.1)');
        }
    }

    function isSquareAttackedByEnemy(targetSq, enemyIsWhite, boardMap) {
        return getMinimumAttackerValue(targetSq, enemyIsWhite, boardMap) < 999;
    }

    function getMinimumAttackerValue(targetSq, enemyIsWhite, boardMap) {
        let minVal = 999;
        const file = targetSq.charCodeAt(0) - 97;
        const rank = parseInt(targetSq[1]);
        const enemyKingPiece = enemyIsWhite ? 'K' : 'k';
        let enemyKingSq = null;
        for (let sq in boardMap) {
            if (boardMap[sq] === enemyKingPiece) { enemyKingSq = sq; break; }
        }
        function isPiecePinned(fromSq) {
            if (!enemyKingSq || fromSq === enemyKingSq) return false;
            const tempMap = { ...boardMap };
            delete tempMap[fromSq];
            return isRayAttacked(enemyKingSq, !enemyIsWhite, tempMap);
        }
        const pawnPushes = enemyIsWhite ? [[-1, -1], [1, -1]] : [[-1, 1], [1, 1]];
        const enemyPawn = enemyIsWhite ? 'P' : 'p';
        for (let [df, dr] of pawnPushes) {
            const sq = String.fromCharCode(97 + file + df) + (rank + dr);
            if (boardMap[sq] === enemyPawn && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES['p']);
        }
        const knightMoves = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        const enemyKnight = enemyIsWhite ? 'N' : 'n';
        for (let [df, dr] of knightMoves) {
            const sq = String.fromCharCode(97 + file + df) + (rank + dr);
            if (boardMap[sq] === enemyKnight && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES['n']);
        }
        const bishopDirections = [[1,1], [1,-1], [-1,1], [-1,-1]];
        const enemyBishop = enemyIsWhite ? 'B' : 'b';
        const enemyQueen = enemyIsWhite ? 'Q' : 'q';
        for (let [df, dr] of bishopDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if ((piece === enemyBishop || piece === enemyQueen) && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES[piece.toLowerCase()]);
                    break;
                }
                f += df; r += dr;
            }
        }
        const rookDirections = [[1,0], [-1,0], [0,1], [0,-1]];
        const enemyRook = enemyIsWhite ? 'R' : 'r';
        for (let [df, dr] of rookDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if ((piece === enemyRook || piece === enemyQueen) && !isPiecePinned(sq)) minVal = Math.min(minVal, PIECE_VALUES[piece.toLowerCase()]);
                    break;
                }
                f += df; r += dr;
            }
        }
        const kingMoves = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        for (let [df, dr] of kingMoves) {
            const sq = String.fromCharCode(97 + file + df) + (rank + dr);
            if (boardMap[sq] === enemyKingPiece) minVal = Math.min(minVal, 0);
        }
        return minVal;
    }

    function isRayAttacked(targetSq, enemyIsWhite, boardMap) {
        const file = targetSq.charCodeAt(0) - 97;
        const rank = parseInt(targetSq[1]);
        const bishopDirections = [[1,1], [1,-1], [-1,1], [-1,-1]];
        const enemyBishop = enemyIsWhite ? 'B' : 'b';
        const enemyQueen = enemyIsWhite ? 'Q' : 'q';
        for (let [df, dr] of bishopDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if (piece === enemyBishop || piece === enemyQueen) return true;
                    break;
                }
                f += df; r += dr;
            }
        }
        const rookDirections = [[1,0], [-1,0], [0,1], [0,-1]];
        const enemyRook = enemyIsWhite ? 'R' : 'r';
        for (let [df, dr] of rookDirections) {
            let f = file + df, r = rank + dr;
            while (f >= 0 && f < 8 && r >= 1 && r <= 8) {
                const sq = String.fromCharCode(97 + f) + r;
                const piece = boardMap[sq];
                if (piece) {
                    if (piece === enemyRook || piece === enemyQueen) return true;
                    break;
                }
                f += df; r += dr;
            }
        }
        return false;
    }

    // охотник: после хода нашу атакующую фигуру защищает своя — лезем в драку с прикрытием
    function attackerIsDefended(move, fen) {
        const boardMap = parseFenToBoard(fen);
        const from = move.slice(0, 2);
        const to = move.slice(2, 4);
        const piece = boardMap[from];
        if (!piece) return false;
        const meIsWhite = piece === piece.toUpperCase();
        const after = { ...boardMap };
        delete after[from];
        after[to] = piece;
        // сама фигура на to не защищает своё поле — значит true означает именно прикрытие своей
        return isSquareAttackedByEnemy(to, meIsWhite, after);
    }

    function isStrictSacrifice(move, fen) {
        const fromSq = move.slice(0, 2);
        const toSq = move.slice(2, 4);
        const boardMap = parseFenToBoard(fen);
        const movingPiece = boardMap[fromSq];
        const targetPiece = boardMap[toSq];
        if (!movingPiece) return false;
        const isWhite = movingPiece === movingPiece.toUpperCase();
        const movingVal = PIECE_VALUES[movingPiece.toLowerCase()];
        const targetVal = targetPiece ? PIECE_VALUES[targetPiece.toLowerCase()] : 0;
        const nextBoardMap = { ...boardMap };
        delete nextBoardMap[fromSq];
        nextBoardMap[toSq] = movingPiece;
        if (targetPiece && (movingVal - targetVal >= 1.8)) {
            const canEnemyRecapture = isSquareAttackedByEnemy(toSq, !isWhite, nextBoardMap);
            if (canEnemyRecapture) return true;
        }
        if (movingVal > 1.0 && !targetPiece) {
            const isAttackedOnTarget = isSquareAttackedByEnemy(toSq, !isWhite, nextBoardMap);
            const isDefendedOnTarget = isSquareAttackedByEnemy(toSq, isWhite, nextBoardMap);
            if (isAttackedOnTarget && (!isDefendedOnTarget || getMinimumAttackerValue(toSq, !isWhite, nextBoardMap) < movingVal)) {
                if (!isSquareAttackedByEnemy(fromSq, !isWhite, boardMap)) return true;
            }
        }
        return false;
    }

    function parseFenToBoard(fen) {
        const map = {};
        if (!fen) return map;
        const fenBoard = fen.split(' ')[0];
        const rows = fenBoard.split('/');
        for (let r = 0; r < 8; r++) {
            let c = 0;
            for (let char of rows[r]) {
                if (!isNaN(char)) { c += parseInt(char); }
                else {
                    const file = String.fromCharCode(97 + c);
                    const rank = 8 - r;
                    map[`${file}${rank}`] = char;
                    c++;
                }
            }
        }
        return map;
    }

    function detectMyColor() {
        if (manualColor) return manualColor;

        const board = document.querySelector('chess-board, wc-chess-board');
        if (!board) return 'w';
        if (board.classList.contains('flipped')) return 'b';
        const coords = document.querySelectorAll('.coordinate-light, .coordinate-dark');
        if (coords.length > 0) {
            const firstCoord = coords[0].textContent.trim();
            if (firstCoord === 'h' || firstCoord === '1') return 'b';
        }
        const fen = board.game ? board.game.getFEN() : null;
        if (fen) {
            const turn = fen.split(' ')[1];
            const boardStr = fen.split(' ')[0];
            const kingChar = turn === 'w' ? 'K' : 'k';
            let kingRow = -1;
            const rows = boardStr.split('/');
            for (let i = 0; i < 8; i++) {
                if (rows[i].includes(kingChar)) { kingRow = i; break; }
            }
            if (kingRow >= 0 && kingRow <= 2) return 'b';
            if (kingRow >= 5 && kingRow <= 7) return 'w';
        }
        return 'w';
    }

    setInterval(() => {
        const board = document.querySelector('chess-board, wc-chess-board');
        if (board) myColor = detectMyColor();
    }, 500);

    function getFEN() {
        try {
            const board = document.querySelector('chess-board, wc-chess-board');
            if (board && board.game && typeof board.game.getFEN === 'function') {
                myColor = detectMyColor();
                return board.game.getFEN();
            }
            if (board && board.controller && typeof board.controller.getFEN === 'function') {
                myColor = detectMyColor();
                return board.controller.getFEN();
            }
        } catch (e) {}
        return null;
    }

    function highlightMove(uciMoves, isBrilliant = false, isMate = false, isTrap = false, isStale = false) {
        removeHighlights();
        const boardNode = document.querySelector('chess-board, wc-chess-board');
        if (!boardNode) return;
        const rect = boardNode.getBoundingClientRect();
        highlightLayer.style.left = `${rect.left + window.scrollX}px`;
        highlightLayer.style.top = `${rect.top + window.scrollY}px`;
        highlightLayer.style.width = `${rect.width}px`;
        highlightLayer.style.height = `${rect.height}px`;

        let classFrom, classTo, arrowColor;
        if (isStale) {
            classFrom = 'hl-stale-from'; classTo = 'hl-stale-to';
            arrowColor = 'rgba(255, 60, 60, 0.85)';
        } else if (isTrap) {
            classFrom = 'hl-trap-from'; classTo = 'hl-trap-to';
            arrowColor = 'rgba(255, 170, 0, 0.8)';
        } else if (isBrilliant || isMate) {
            classFrom = 'hl-brilliant-from'; classTo = 'hl-brilliant-to';
            arrowColor = 'rgba(0, 220, 255, 0.8)';
        } else {
            classFrom = 'hl-std-from'; classTo = 'hl-std-to';
            arrowColor = 'rgba(255, 255, 255, 0.6)';
        }

        const cellCounts = {};
        uciMoves.forEach(move => {
            const toSq = move.slice(2, 4);
            if (!cellCounts[toSq]) cellCounts[toSq] = 0;
        });

        uciMoves.forEach((move, index) => {
            const fromSq = getSquareCoords(move.slice(0, 2), boardNode);
            const toSqStr = move.slice(2, 4);
            const toSq = getSquareCoords(toSqStr, boardNode);

            if (fromSq && toSq) {
                createSquare(fromSq, classFrom, index, index + 1, false, 0);

                const cornerIndex = cellCounts[toSqStr] || 0;
                cellCounts[toSqStr]++;

                const toEl = createSquare(toSq, classTo, index, index + 1, true, cornerIndex);
                if (toEl && index === 0 && suggestBadge && suggestBadge.to === toSqStr) {
                    toEl.appendChild(makeQualityBadge(suggestBadge.kind));
                }

                const fromCenterX = (fromSq.col * 12.5 + 6.25) * rect.width / 100;
                const fromCenterY = (fromSq.row * 12.5 + 6.25) * rect.height / 100;
                const toCenterX = (toSq.col * 12.5 + 6.25) * rect.width / 100;
                const toCenterY = (toSq.row * 12.5 + 6.25) * rect.height / 100;
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.style.position = "absolute"; svg.style.top = "0"; svg.style.left = "0";
                svg.style.width = "100%"; svg.style.height = "100%";
                svg.style.pointerEvents = "none"; svg.style.zIndex = "9998";

                let opacity, strokeWidth, strokeDash;
                if (index < 3) {
                    opacity = 0.9 - index * 0.2;
                    strokeWidth = 6 - index * 1.5;
                    strokeDash = "none";
                } else {
                    opacity = Math.max(0.12, 0.3 - (index - 3) * 0.015);
                    strokeWidth = 2;
                    strokeDash = "4,4";
                }

                svg.innerHTML = `<line x1="${fromCenterX}" y1="${fromCenterY}" x2="${toCenterX}" y2="${toCenterY}" stroke="${tc(arrowColor)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${strokeDash}" opacity="${opacity}" />`;
                highlightLayer.appendChild(svg);
            }
        });

        // ── радар пата: дополнительные ходы, ведущие к пату ──────
        if (featStale && staleRadarFen === lineBaseFen && staleRadarMoves.length) {
            staleRadarMoves.forEach(m => {
                if (uciMoves.includes(m)) return;
                const fromSq = getSquareCoords(m.slice(0, 2), boardNode);
                const toSq = getSquareCoords(m.slice(2, 4), boardNode);
                if (!fromSq || !toSq) return;
                createSquare(fromSq, 'hl-radar-from', 0, 1, false, 0);
                const toEl = createSquare(toSq, 'hl-radar-to', 0, 1, false, 0);
                if (toEl) {
                    const badge = document.createElement('div');
                    badge.className = 'hl-radar-badge';
                    badge.textContent = '½';
                    toEl.appendChild(badge);
                }
            });
        }

        if (kingMark) {
            const kingSq = getSquareCoords(kingMark.sq, boardNode);
            if (kingSq) createSquare(kingSq, kingMark.cls, 0, 1, false, 0);
        }

        // зелёная метка: после подсказанного хода будет шах
        if (featNextCheck) {
            nextCheckSqs.forEach(sq => {
                const el = createSquare(getSquareCoords(sq, boardNode), 'hl-check-next', 0, 1, false, 0);
                if (el) el.appendChild(makeQualityBadge('check'));
            });
        }
    }

    function getSquareCoords(squareStr, boardNode) {
        const file = squareStr.charCodeAt(0) - 97;
        const rank = parseInt(squareStr[1]) - 1;

        // ИСПОЛЬЗУЕМ forceFlipped ВМЕСТО ПРОВЕРКИ КЛАССА
        const isFlipped = forceFlipped;

        return {
            col: isFlipped ? 7 - file : file,
            row: isFlipped ? rank : 7 - rank
        };
    }

    function createSquare(coords, className, stepIndex = 0, moveIndex = 1, showBadge = false, cornerIndex = 0) {
        const hl = document.createElement('div');
        hl.className = `hl-sq ${className}`;
        const padding = 1.5;
        hl.style.left = `calc(${coords.col * 12.5}% + ${padding}px)`;
        hl.style.top = `calc(${coords.row * 12.5}% + ${padding}px)`;
        hl.style.width = `calc(12.5% - ${padding * 2}px)`;
        hl.style.height = `calc(12.5% - ${padding * 2}px)`;

        if (showBadge) {
            // все цифры полностью видимые, без затухания
            hl.style.opacity = '1';
            if (stepIndex >= 3) { hl.style.borderWidth = '1px'; hl.style.borderStyle = 'dotted'; }
        } else if (stepIndex >= 3) {
            hl.style.opacity = Math.max(0.1, 0.3 - (stepIndex - 3) * 0.02);
            hl.style.borderWidth = '1px';
            hl.style.borderStyle = 'dotted';
        } else {
            if (stepIndex === 1) { hl.style.opacity = '0.7'; hl.style.borderWidth = '1.5px'; }
            if (stepIndex === 2) { hl.style.opacity = '0.4'; hl.style.borderWidth = '1px'; hl.style.borderStyle = 'dashed'; }
        }

        if (showBadge && (currentMode === 'k' || currentMode === 'f1')) {
            const badge = document.createElement('div');
            badge.textContent = (currentMode === 'f1' && futurePlayIndex > 0 && futurePlayMoves.length)
                ? String(futurePlayIndex) : moveIndex;

            badge.style.position = 'absolute';
            badge.style.width = '24px';
            badge.style.height = '24px';
            badge.style.borderRadius = '50%';
            badge.style.display = 'flex';
            badge.style.alignItems = 'center';
            badge.style.justifyContent = 'center';
            badge.style.fontSize = '14px';
            badge.style.fontWeight = '900';
            badge.style.fontFamily = 'Arial, sans-serif';
            badge.style.color = '#000';
            badge.style.zIndex = '10000';
            badge.style.boxShadow = '0 4px 8px rgba(0,0,0,0.5)';

            if (cornerIndex === 0) {
                badge.style.top = '50%';
                badge.style.left = '50%';
                badge.style.transform = 'translate(-50%, -50%)';
            } else if (cornerIndex === 1) {
                badge.style.top = '2px';
                badge.style.left = '2px';
            } else if (cornerIndex === 2) {
                badge.style.top = '2px';
                badge.style.right = '2px';
            } else {
                badge.style.bottom = '2px';
                badge.style.right = '2px';
            }

            const col = (className && className.includes('stale'))
                ? { bg: '#ff4d4d', fg: '#ffffff' }
                : futureBadgeColor(moveIndex);
            badge.style.backgroundColor = tc(col.bg);
            badge.style.color = tc(col.fg);
            badge.style.border = '2px solid rgba(0, 0, 0, 0.35)';
            badge.style.opacity = '1';

            hl.appendChild(badge);
        }
        highlightLayer.appendChild(hl);
        return hl;
    }

    function isBrilliantOrTrap(cls) {
        return cls.includes('brilliant') || cls.includes('trap');
    }

    function removeHighlights() { highlightLayer.innerHTML = ''; }

    setInterval(() => {
        if (activeLine.length === 0) return;
        const fen = getFEN();
        if (!fen || fen === lineBaseFen) return;
        if (currentMode === 'f1') { lineBaseFen = fen; return; }  // прогноз живёт дальше после хода
        const oldTurn = lineBaseFen.split(' ')[1];
        const newTurn = fen.split(' ')[1];
        if (oldTurn !== newTurn) {
            activeLine.shift();
            if (activeLine.length > 0) {
                const isBrilliant = currentMode === 'k';
                const staleRemaining = leadsToStalemate(fen, activeLine[0]);
                suggestBadge = null;
                nextCheckSqs = computeNextCheckSqs(fen, activeLine.slice(0, 1));
                refreshKingMark(fen);
                highlightMove(activeLine, isBrilliant, false, false, staleRemaining);
                if (!isPanelHidden) setStatus('♟', staleRemaining ? 'Remaining · ПАТ' : 'Remaining', activeLine, staleRemaining ? '#ff4d4d' : '#00d4ff');
            } else {
                removeHighlights();
                hideFutureRibbon();
                if (!isPanelHidden) setStatus('♟️', 'Done', [], '#00ff88');
                currentMode = 'none';
            }
            lineBaseFen = fen;
        }
    }, 500);

    // ── отдельный тик: оценить только что сыгранный ход (свой и соперника) ──
    function tryRateMove(prevFen, fen) {
        if (!featRating || !engine || !isEngineReady || isCalculating || suggestTimer || premoveRunning) return;
        if (!baselineEval || baselineEval.key !== fenKeyOf(prevFen)) return;
        try {
            const chessNow = new Chess(fen);
            if (chessNow.game_over()) return;
        } catch (e) { /* без chess.js просто продолжаем */ }
        const mv = detectPlayedMove(prevFen, fen);
        if (!mv) return;
        startRating(prevFen, fen, mv, prevFen.split(' ')[1]);
    }

    function flushQueuedRating() {
        if (!queuedMoveCheck || isCalculating || ratingActive) return;
        const q = queuedMoveCheck;
        queuedMoveCheck = null;
        tryRateMove(q.prevFen, q.fen);
    }

    setInterval(() => {
        const fen = getFEN();
        if (!fen) return;
        if (!lastBoardFen) { lastBoardFen = fen; return; }
        if (fen === lastBoardFen) return;

        const prevFen = lastBoardFen;
        lastBoardFen = fen;

        // соперник только что сходил — грубая сложность хода без движка
        if (fen.split(' ')[1] === myColor && Date.now() - lastOppDifficultyAt > 8000) {
            lastOppDifficulty = heuristicOpponentDifficulty(prevFen, fen);
            lastOppDifficultyAt = Date.now();
        }
        if (!featRating) return;

        // движок занят — запомним ход, оценим сразу после bestmove
        if (isCalculating) {
            queuedMoveCheck = { prevFen, fen };
            return;
        }
        tryRateMove(prevFen, fen);
    }, 500);

    // чёрные = перевёрнутая доска, белые = обычная
    function syncFlipToColor() {
        const want = myColor === 'b';
        if (forceFlipped !== want) {
            forceFlipped = want;
            localStorage.setItem('chess_assist_flip', forceFlipped ? 'true' : 'false');
        }
        clearQualityBadge();
        if (activeLine.length > 0) {
            refreshKingMark(lineBaseFen);
            highlightMove(activeLine, currentMode === 'k', false, false, leadsToStalemate(lineBaseFen, activeLine[0]));
        }
        pawnRadarFen = ''; renderPawnRadar();
        threatRadarFen = ''; renderThreatRadar();
        hangFen = ''; renderHang();
        renderCoords();
        if (featReply && replyLayer.dataset.uci) drawReply(replyLayer.dataset.uci, getFEN());
    }

    // общая смена цвета: F2 и кнопка «Нет» в диалоге нового раунда
    function applyColorSwap() {
        cancelAutoMove();
        cancelWholeGame();
        myColor = myColor === 'w' ? 'b' : 'w';
        manualColor = myColor;
        localStorage.setItem('chess_assist_color', myColor);

        if (!isPanelHidden) setStatus('🔄', `Color: ${myColor === 'w' ? 'White' : 'Black'}`, [], '#fbbf24');
        removeHighlights(); activeLine = []; multipvMoves = []; clearQualityBadge();
        baselineEval = null; lastBoardFen = ''; suggestBadge = null; nextCheckSqs = [];
        queuedMoveCheck = null;
        clearReply(); autoJLastFen = '';
        mateCounter.classList.remove('visible');
        renderMood();
        syncFlipToColor();
    }

    const CORE_BINDS = ['hide', 'color', 'flip', 'menu', 'best', 'three', 'forecast',
        'forecastPause', 'forecastBack', 'forecastNext', 'forecastStop'];
    const CLASSIC_BINDS = CORE_BINDS.concat(['reset']);
    function bindAllowed(id) {
        if (featClassic && !CLASSIC_BINDS.includes(id)) return false;
        if (featKeysOnly && !CORE_BINDS.includes(id)) {
            const forecastOn = !!(futureActive || futureChain || futurePlayMoves.length || futurePlayTimer);
            return forecastOn && ['forecastPause', 'forecastBack', 'forecastNext', 'forecastStop'].includes(id);
        }
        return true;
    }

    window.addEventListener('keydown', (e) => {
        const key = e.key.toLowerCase();
        currentKeyTokens = keyTokens(e);
        const realT = realTarget(e);
        if (isTypingTarget(realT)) return;
        const modalOpen = !!(presetModal && presetModal.classList.contains('visible'));
        const presetFocus = !!realT && inPresetUi(realT);
        if (modalOpen || presetFocus || Date.now() < presetUiUntil) {
            if (modalOpen && e.key === 'Escape') { closePresetEditor(); e.preventDefault(); }
            return;
        }

        // цифры выбирают глубину F1-прогноза — не являются биндами
        if (isChoosingFuture && /^[0-9]$/.test(key)) {
            const digit = parseInt(key);
            if (digit >= 1 && digit <= 9) {
                futureMovesCount = digit;
                isChoosingFuture = false;
                startFutureCalculation();
            } else if (key === '0' && futureMovesCount === 1) {
                futureMovesCount = 10;
                isChoosingFuture = false;
                startFutureCalculation();
            }
            e.preventDefault();
            return;
        }

        const H = {
            autoJ: function () {
                featAutoJ = !featAutoJ;
                localStorage.setItem('chess_assist_feat_autoj', featAutoJ ? 'true' : 'false');
                autoJLastFen = '';
                markFeatureTabs();
                if (!isPanelHidden) setStatus('🤖', `${featAutoJ ? 'Авто-J вкл' : 'Авто-J выкл'} (${bindLabel('autoJ')})`, [], '#00ff88');
            },
            automove: function () {
                featAutoMove = !featAutoMove;
                localStorage.setItem('chess_assist_feat_automove', featAutoMove ? 'true' : 'false');
                if (!featAutoMove) cancelAutoMove();
                markFeatureTabs();
                if (!isPanelHidden) setStatus('🤖', `${featAutoMove ? 'Авто-ход вкл' : 'Авто-ход выкл'} (${bindLabel('automove')})`, [], '#00d4ff');
            },
            hide: function () { togglePanel(); },
            pawn: function () {
                featPawnRadar = !featPawnRadar;
                localStorage.setItem('chess_assist_feat_pawn', featPawnRadar ? 'true' : 'false');
                markFeatureTabs();
                if (featPawnRadar) {
                    pawnRadarFen = '';
                    renderPawnRadar();
                    if (!isPanelHidden) setStatus('♟', `Радар пешек: ${pawnRadarCount} угроз`, [], '#fbbf24');
                } else {
                    pawnLayer.innerHTML = '';
                    if (!isPanelHidden) setStatus('♟', 'Радар пешек выкл', [], '#94a3b8');
                }
            },
            combo: function () { setCombo(!featCombo); },
            threat: function () {
                featThreatRadar = !featThreatRadar;
                localStorage.setItem('chess_assist_feat_threat', featThreatRadar ? 'true' : 'false');
                if (featThreatRadar) { threatRadarFen = ''; renderThreatRadar(); } else threatLayer.innerHTML = '';
                if (!isPanelHidden) setStatus('🎯', featThreatRadar ? `Все угрозы: ${threatRadarCount} под боем` : 'Радар угроз выкл', [], '#fbbf24');
            },
            hang: function () {
                featHang = !featHang;
                localStorage.setItem('chess_assist_feat_hang', featHang ? 'true' : 'false');
                if (featHang) { hangFen = ''; renderHang(); } else hangLayer.innerHTML = '';
                if (!isPanelHidden) setStatus('⚠️', featHang ? `Висящие фигуры: ${hangCount}` : 'Детектор висящих выкл', [], '#e879f9');
            },
            reply: function () {
                featReply = !featReply;
                localStorage.setItem('chess_assist_feat_reply', featReply ? 'true' : 'false');
                if (!featReply) clearReply();
                if (!isPanelHidden) setStatus('↩', featReply ? 'Ответ соперника: вкл (после твоего хода)' : 'Ответ соперника выкл', [], '#ff7849');
            },
            gifts: function () {
                featGifts = !featGifts;
                localStorage.setItem('chess_assist_feat_gifts', featGifts ? 'true' : 'false');
                if (featGifts) { giftFen = ''; renderGifts(); } else giftLayer.innerHTML = '';
                if (!isPanelHidden) setStatus('🎁', featGifts ? `Подарки: ${giftCount}` : 'Подарки выкл', [], '#00ff88');
            },
            only: function () {
                featOnly = !featOnly;
                localStorage.setItem('chess_assist_feat_only', featOnly ? 'true' : 'false');
                if (!isPanelHidden) setStatus('★', featOnly ? '«Единственный ход»: вкл' : '«Единственный ход» выкл', [], '#fbbf24');
            },
            color: function () { applyColorSwap(); },
            flip: function () {
                forceFlipped = !forceFlipped;
                localStorage.setItem('chess_assist_flip', forceFlipped);
                clearQualityBadge();
                if (!isPanelHidden) setStatus('🔄', `Flip: ${forceFlipped ? 'ON' : 'OFF'}`, [], '#fbbf24');
                if (activeLine.length > 0) {
                    const isBrilliant = currentMode === 'k';
                    const staleFlip = leadsToStalemate(lineBaseFen, activeLine[0]);
                    refreshKingMark(lineBaseFen);
                    highlightMove(activeLine, isBrilliant, false, false, staleFlip);
                }
                pawnRadarFen = ''; renderPawnRadar();
                threatRadarFen = ''; renderThreatRadar();
                hangFen = ''; renderHang();
                renderCoords();
                if (featReply && replyLayer.dataset.uci) drawReply(replyLayer.dataset.uci, getFEN());
            },
            menu: function () {
                if (menuPanel.contains(realT)) return;
                if (isPanelHidden) togglePanel();
                toggleMenu();
            },
            best: function () { if (featCombo) comboJ(); else doJ(); },
            three: function () {
                if (isCalculating || !isEngineReady || !engine) return;
                removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'k';
                hideFutureRibbon(); hideBookLine(); futureSans = []; futureChain = null; clearReply(); clearFuturePlayback();
                if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
                isCalculating = true;
                if (!isPanelHidden) setStatus('⏳', `Searching 3 moves ahead...${tempoTag()}`, [], '#00e5ff');
                if (useCache(currentFen)) { isCalculating = false; showBestMoveSoon(); return; }
                startEngineSearch(currentFen, engineDepth, Math.max(3500, engineMoveTime));
            },
            forecast: function () {
                if (futureActive || futurePlayMoves.length) { cancelWholeGame(); return; }
                if (isCalculating || !isEngineReady || !engine) return;
                startWholeGame();
            },
            forecastPause: function () { if (futurePlayMoves.length) toggleFuturePlayback(); },
            forecastBack: function () { if (futurePlayMoves.length) stepFuturePlayback(-1); },
            forecastNext: function () { if (futurePlayMoves.length) stepFuturePlayback(1); },
            forecastStop: function () { if (futureActive || futurePlayMoves.length) cancelWholeGame(); },
            reset: function () {
                cancelWholeGame();
                removeHighlights(); activeLine = []; isChoosingFuture = false;
                hideFutureRibbon(); hideBookLine(); futureSans = []; futureChain = null; clearReply(); clearFuturePlayback();
                clearQualityBadge(); baselineEval = null; lastBoardFen = ''; suggestBadge = null; nextCheckSqs = [];
                queuedMoveCheck = null; autoJLastFen = '';
                evalHistory = [];
                positionSeen.clear(); moveLog = []; lastFenKeySeen = ''; lastRepeatKey = '';
                qualityStats = { me: emptyQualityStats(), opp: emptyQualityStats() };
                alertBanner.classList.remove('show');
                lastMateFen = ''; confettiParts = [];
                engineCache.clear(); cacheHits = 0;
                pawnRadarFen = ''; threatRadarFen = ''; hangFen = '';
                moodChip.classList.remove('visible');
                mateCounter.classList.remove('visible');
                chatBubble.classList.remove('show');
                fxFlash.classList.remove('show');
                renderInsight();
                renderMood();
                manualColor = null;
                localStorage.removeItem('chess_assist_color');
                myColor = detectMyColor();
                if (!isPanelHidden) setStatus('♟️', 'Cleared (Auto Color)', [], '#00ff88');
            }
        };

        // одна клавиша может запускать несколько команд — выполняем все совпадения
        const hits = BIND_ACTIONS.filter(a => bound(a.id) && bindAllowed(a.id));
        let did = false;
        for (const a of hits) {
            if (featRoundAsk && (a.id === 'color' || a.id === 'flip')) continue;
            const fn = H[a.id];
            if (!fn) continue;
            try {
                fn();
                did = true;
            } catch (err) { console.warn('[CA bind]', a.id, err); }
        }
        if (hits.length) {
            ['threat','hang','reply','gifts','only'].forEach(function (id) {
                if (hits.some(a => a.id === id)) markFeatureTabs();
            });
        }
        if (did) e.preventDefault();
    });

    function startFutureCalculation() {
        removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'f1';
        if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
        isCalculating = true;
        if (!isPanelHidden) setStatus('⏳', `Looking ${futureMovesCount} moves ahead...`, [], '#00e5ff');
        startEngineSearch(currentFen, engineDepth, Math.max(6000, engineMoveTime));
    }

    // ── F1: прогноз всей партии ─────────────────────────────────
    function futureBadgeColor(i) {
        if (uiTheme === 'mono') {
            const v = 170 + (i % 5) * 17;
            return { bg: `rgb(${v},${v},${v})`, fg: '#0a0a0a' };
        }
        if (i === 1) return { bg: '#00d4ff', fg: '#04121a' };
        if (i === 2) return { bg: '#fbbf24', fg: '#1a1204' };
        if (i === 3) return { bg: '#a855f7', fg: '#ffffff' };
        const h = (i * 47) % 360;
        return { bg: `hsl(${h}, 72%, 62%)`, fg: '#0b0f14' };
    }

    function startWholeGame() {
        removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'f1';
        suggestBadge = null; nextCheckSqs = []; clearQualityBadge(); hideFutureRibbon(); hideBookLine();
        if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
        futureChain = {
            startFen: currentFen, tailFen: currentFen,
            plies: [], sans: [], seen: new Set([fenKeyOf(currentFen)]),
            searches: 0, lastReason: ''
        };
        futureSans = [];
        futureActive = true;
        isCalculating = true;
        if (!isPanelHidden) setStatus('⏳', 'Прогноз всей партии...', [], '#00e5ff');
        if (useCache(currentFen)) {
            lastWasCacheHit = false;
            const cont = stepWholeGame();
            if (!cont) isCalculating = false;
            return;
        }
        startEngineSearch(currentFen, engineDepth, Math.max(4000, engineMoveTime));
    }

    function stepWholeGame() {
        const fc = futureChain;
        if (!fc) { futureActive = false; return false; }
        if (!multipvMoves.length) {
            futureActive = false;
            hideFutureRibbon();
            if (!isPanelHidden) setStatus('⚠️', 'Прогноз: нет линии', [], '#ff5555');
            return false;
        }
        multipvMoves.sort((a, b) => b.score - a.score);
        const pv = (multipvMoves[0].pv || multipvMoves[0].move).split(' ').filter(m => m.length >= 4);

        let tail = fc.tailFen;
        let stopped = false, reason = '';
        try {
            const g = new Chess(tail);
            for (const uci of pv) {
                if (fc.plies.length >= MAX_FUTURE_PLIES) { stopped = true; reason = 'cap'; break; }
                const mover = g.turn();
                const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
                if (!mv) { stopped = true; reason = 'end'; break; }
                fc.plies.push(uci);
                if (mover === myColor) fc.sans.push(mv.san);
                tail = g.fen();
                const key = fenKeyOf(tail);
                if (fc.seen.has(key)) { stopped = true; reason = 'repeat'; break; }
                fc.seen.add(key);
                if (g.game_over()) {
                    stopped = true;
                    reason = g.in_checkmate() ? 'mate' : (g.in_stalemate() ? 'stale' : 'draw');
                    break;
                }
            }
        } catch (e) { stopped = true; reason = 'end'; }
        fc.tailFen = tail;
        fc.lastReason = reason;

        const startTurn = fc.startFen.split(' ')[1];
        const ourMoves = fc.plies.filter((m, i) => (i % 2 === 0) === (startTurn === myColor));
        activeLine = ourMoves;
        lineBaseFen = fc.startFen;
        futureSans = fc.sans.slice();

        const canContinue = !stopped && fc.plies.length < MAX_FUTURE_PLIES && fc.searches < MAX_FUTURE_SEARCHES;

        if (canContinue) {
            // промежуточный этап: показываем найденную часть без ленты
            highlightMove(ourMoves, false, false, false, false);
            if (!isPanelHidden) {
                setStatus('🔮', `Прогноз: ${ourMoves.length} ходов · поиск ${fc.searches + 1}/${MAX_FUTURE_SEARCHES}`, ourMoves.slice(0, 5), '#00e5ff');
            }
            fc.searches++;
            if (useCache(tail)) { lastWasCacheHit = false; return stepWholeGame(); }
            multipvMoves = [];
            startEngineSearch(tail, Math.min(engineDepth, 20), 300);
            return true;   // цепочка продолжается — не сбрасывать isCalculating
        }

        futureActive = false;
        if (autoMoveMode === 'pre' && featAutoMove && ourMoves.length) {
            hideFutureRibbon();
            startPreMovePlayback(ourMoves);
        } else if (featPlayback && ourMoves.length) {
            startFuturePlayback(ourMoves);
        } else {
            highlightMove(ourMoves, false, reason === 'mate', false, false);
            renderFutureRibbon();
            if (!isPanelHidden) {
                const tag = reason === 'mate' ? ' · МАТ' : reason === 'stale' ? ' · ПАТ'
                    : reason === 'repeat' ? ' · повтор' : reason === 'draw' ? ' · ничья' : '';
                setStatus('🔮', `Прогноз: ${ourMoves.length} ходов${tag}`, ourMoves.slice(0, 5), '#00e5ff');
            }
        }
        return false;
    }

    function cancelWholeGame() {
        clearSuggestTimer();
        cancelPreMove();
        if (!futureActive && !futureChain && !futurePlayMoves.length) return;
        const wasBusy = isCalculating;
        futureActive = false;
        futureChain = null;
        currentMode = 'none';
        activeLine = [];
        futureSans = [];
        clearFuturePlayback();
        removeHighlights(); hideFutureRibbon(); clearQualityBadge();
        if (wasBusy) {
            discardBestmove = true;
            isCalculating = false;
            try { engine.postMessage('stop'); } catch (e) {}
        }
        if (!isPanelHidden) setStatus('⏹', 'Прогноз остановлен', [], '#94a3b8');
    }

    function renderFutureRibbon(shownCount) {
        if (!futureRibbon) return;
        if (currentMode !== 'f1' || !futureSans.length) { futureRibbon.classList.remove('visible'); return; }
        const reason = futureChain ? futureChain.lastReason : '';
        const total = futureSans.length;
        const shown = (typeof shownCount === 'number') ? Math.max(0, Math.min(total, shownCount)) : total;
        const chips = futureSans.map((s, i) => {
            const c = futureBadgeColor(i + 1);
            const cls = 'fr-chip' + (i >= shown ? ' future' : (i === shown - 1 ? ' current' : ''));
            return `<span class="${cls}"><b style="background:${tc(c.bg)};color:${tc(c.fg)}">${i + 1}</b>${s}</span>`;
        }).join('');
        const endTag = reason === 'mate' ? '<span class="fr-end">· МАТ</span>'
            : reason === 'stale' ? '<span class="fr-end">· ПАТ</span>'
                : reason === 'repeat' ? '<span class="fr-end">· повтор</span>'
                    : reason === 'draw' ? '<span class="fr-end">· ничья</span>' : '';
        const progress = shown < total ? ` · ${shown}/${total}` : '';
        futureRibbon.innerHTML =
            `<div class="fr-title">🔮 прогноз партии · ${total} ходов${progress} ${endTag}</div>` +
            `<div class="fr-moves">${chips}</div>`;
        futureRibbon.classList.add('visible');
    }

    function hideFutureRibbon() { if (futureRibbon) futureRibbon.classList.remove('visible'); }

    // ── покадровый показ готового прогноза ───────────────────────
    function stopFuturePlayback() {
        if (futurePlayTimer) { clearTimeout(futurePlayTimer); futurePlayTimer = null; }
    }
    function clearFuturePlayback() {
        stopFuturePlayback();
        futurePlayMoves = []; futurePlayIndex = 0; futurePlayPaused = false;
    }
    function renderPlaybackFrame() {
        if (currentMode !== 'f1' || !futurePlayMoves.length) return;
        // на доске остаётся только текущий ход — предыдущий исчезает
        const currentOnly = futurePlayIndex > 0 ? [futurePlayMoves[futurePlayIndex - 1]] : [];
        highlightMove(currentOnly, false, false, false, false);
        activeLine = currentOnly;
        renderFutureRibbon(futurePlayIndex);
        if (!isPanelHidden) {
            const pause = futurePlayPaused ? ' · ПАУЗА' : '';
            setStatus('▶', `Прогноз: ход ${futurePlayIndex}/${futurePlayMoves.length}${pause}`, currentOnly, '#00e5ff');
        }
    }
    function tickFuturePlayback() {
        stopFuturePlayback();
        if (!futurePlayPaused && futurePlayIndex < futurePlayMoves.length) {
            futurePlayIndex++;
            renderPlaybackFrame();
        }
        if (!futurePlayPaused && futurePlayIndex < futurePlayMoves.length) {
            futurePlayTimer = setTimeout(tickFuturePlayback, FUTURE_PLAY_DELAY);
        }
    }
    function startFuturePlayback(moves) {
        stopFuturePlayback();
        futurePlayMoves = moves.slice();
        futurePlayIndex = 0;
        futurePlayPaused = false;
        renderPlaybackFrame();
        if (futurePlayMoves.length) futurePlayTimer = setTimeout(tickFuturePlayback, FUTURE_PLAY_DELAY);
    }
    function toggleFuturePlayback() {
        if (!futurePlayMoves.length) return;
        futurePlayPaused = !futurePlayPaused;
        if (futurePlayPaused) stopFuturePlayback();
        else tickFuturePlayback();
        renderPlaybackFrame();
        if (!isPanelHidden) setStatus(futurePlayPaused ? '⏸' : '▶',
            futurePlayPaused ? 'Прогноз на паузе · Space — продолжить' : 'Прогноз продолжается', [], '#00e5ff');
    }
    function stepFuturePlayback(dir) {
        if (!futurePlayMoves.length) return;
        stopFuturePlayback();
        futurePlayPaused = true;
        futurePlayIndex = Math.max(0, Math.min(futurePlayMoves.length, futurePlayIndex + dir));
        renderPlaybackFrame();
    }

    // ── J как функция (зовётся кейбиндом и комбо) ───────────────
    function doJ() {
        if (isCalculating || !isEngineReady || !engine) return;
        removeHighlights(); activeLine = []; multipvMoves = []; currentFen = getFEN(); currentMode = 'j';
        suggestBadge = null; nextCheckSqs = []; clearQualityBadge();
        hideFutureRibbon(); hideBookLine(); futureSans = []; futureChain = null; clearReply(); clearFuturePlayback();
        if (!currentFen) { if (!isPanelHidden) setStatus('⚠️', 'FEN unavailable', [], '#ff5555'); return; }
        updateStaleRadar(currentFen);
        const fenShort = currentFen.split(' ').slice(0, 3).join(' ');
        if (FAST_TRAP_DATABASE[fenShort]) {
            const trapMove = FAST_TRAP_DATABASE[fenShort];
            activeLine = [trapMove]; lineBaseFen = currentFen;
            suggestBadge = featRating ? { to: trapMove.slice(2, 4), kind: 'book' } : null;
            nextCheckSqs = computeNextCheckSqs(currentFen, [trapMove]);
            refreshKingMark(currentFen);
            highlightMove([trapMove], false, false);
            if (!isPanelHidden) setStatus('♟', `Trap${staleSuffix(currentFen, [trapMove])}`, [trapMove], '#ffaa00');
            maybeAutoMove(trapMove);
            return;
        }
        const allBook = featBookAll ? getAllBookMoves(currentFen) : [];
        if (allBook.length) {
            const allUcis = allBook.map(x => x.uci);
            const allStale = allUcis.some(m => leadsToStalemate(currentFen, m));
            activeLine = allUcis.slice(); lineBaseFen = currentFen;
            suggestBadge = featRating ? { to: allUcis[0].slice(2, 4), kind: 'book' } : null;
            nextCheckSqs = computeNextCheckSqs(currentFen, allUcis);
            refreshKingMark(currentFen);
            highlightMove(allUcis, false, false, !allStale, allStale);
            if (!isPanelHidden) setStatus('📚', `Book: все (${allUcis.length})${allStale ? ' · ПАТ' : ''}`, allUcis.slice(0, 6), '#f0a35e');
            renderAllBookLines(currentFen);
            maybeAutoMove(allUcis[0]);
            return;
        }
        const book = getBookMove(currentFen);
        if (book) {
            const bookMoves = book.ucis || [book.uci];
            const bookStale = bookMoves.some(m => leadsToStalemate(currentFen, m));
            activeLine = bookMoves.slice(); lineBaseFen = currentFen;
            suggestBadge = featRating ? { to: bookMoves[0].slice(2, 4), kind: 'book' } : null;
            nextCheckSqs = computeNextCheckSqs(currentFen, bookMoves);
            refreshKingMark(currentFen);
            highlightMove(bookMoves, false, false, !bookStale, bookStale);
            if (!isPanelHidden) setStatus('📖', `Book: ${book.name}${bookStale ? ' · ПАТ' : staleSuffix(currentFen, bookMoves)}`, bookMoves, bookStale ? '#ff4d4d' : '#ffaa00');
            renderBookLine(currentFen, book.name);
            maybeAutoMove(bookMoves[0]);
            return;
        }
        if (useCache(currentFen)) { showBestMoveSoon(); return; }
        isCalculating = true;
        if (!isPanelHidden) setStatus('⏳', `Calculating...${tempoTag()}`, [], '#00e5ff');
        startEngineSearch(currentFen, engineDepth, engineMoveTime);
    }

    // Ручное выключение «★ ходы» перебивает комбо, авто-J и пресеты
    function forceRatingOn() {
        if (ratingManualOff || featRating) return;
        featRating = true;
        localStorage.setItem('chess_assist_feat_rating', 'true');
    }

    // ── КОМБО: C — переключатель режима, J меняет поведение ─────
    function setCombo(on) {
        featCombo = on;
        localStorage.setItem('chess_assist_feat_combo', on ? 'true' : 'false');
        if (on) {
            featOnly = true; featReply = true; featHang = true;
            forceRatingOn();
            localStorage.setItem('chess_assist_feat_only', 'true');
            localStorage.setItem('chess_assist_feat_reply', 'true');
            localStorage.setItem('chess_assist_feat_hang', 'true');
            hangFen = ''; renderHang();
            markFeatureTabs();
            if (!isPanelHidden) setStatus('🧠', 'Комбо вкл — J теперь Y+R+H+ход', [], '#00ff88');
        } else {
            featOnly = false; featReply = false; featHang = false;
            localStorage.setItem('chess_assist_feat_only', 'false');
            localStorage.setItem('chess_assist_feat_reply', 'false');
            localStorage.setItem('chess_assist_feat_hang', 'false');
            hangLayer.innerHTML = ''; clearReply();
            markFeatureTabs();
            if (!isPanelHidden) setStatus('🧠', 'Комбо выкл — J быстрый ход', [], '#94a3b8');
        }
    }

    // J в режиме комбо: гарантируем Y+R+H и запускаем анализ
    function comboJ() {
        if (!featOnly) { featOnly = true; localStorage.setItem('chess_assist_feat_only', 'true'); }
        if (!featReply) { featReply = true; localStorage.setItem('chess_assist_feat_reply', 'true'); }
        if (!featHang) { featHang = true; localStorage.setItem('chess_assist_feat_hang', 'true'); hangFen = ''; renderHang(); }
        forceRatingOn();
        markFeatureTabs();
        doJ();
    }

    // ──-generic флаг по имени (для пресета) ──────────────────────
    function getFeatureFlag(k) {
        switch (k) {
            case 'king': return featKing;
            case 'stale': return featStale;
            case 'eval': return featEval;
            case 'rating': return featRating;
            case 'check': return featNextCheck;
            case 'graph': return featGraph;
            case 'alerts': return featAlerts;
            case 'sound': return featSound;
            case 'confetti': return featConfetti;
            case 'mood': return featMood;
            case 'chat': return featChat;
            case 'shake': return featShake;
            case 'pawn': return featPawnRadar;
            case 'threat': return featThreatRadar;
            case 'hang': return featHang;
            case 'reply': return featReply;
            case 'only': return featOnly;
            case 'combo': return featCombo;
            case 'autoj': return featAutoJ;
            case 'cache': return featCache;
            case 'gifts': return featGifts;
            case 'bookline': return featBookLine;
            case 'bookall': return featBookAll;
            case 'roundask': return featRoundAsk;
            case 'automove': return featAutoMove;
            case 'hiddenrun': return featHiddenRun;
            case 'matehunt': return featMateHunt;
            case 'keysonly': return featKeysOnly;
            case 'repeat': return featRepeat;
            case 'clock': return featMoveClock;
            case 'material': return featMaterial;
            case 'random': return featRandom;
            case 'coords': return featCoords;
            case 'pawnstruct': return featPawnStruct;
            case 'fastrating': return featFastRating;
            case 'movelog': return featMoveLog;
            case 'rumble': return featRumble;
            default: return false;
        }
    }
    function setFeatureFlag(k, v, force) {
        switch (k) {
            case 'king': featKing = v; break;
            case 'stale': featStale = v; break;
            case 'eval': featEval = v; break;
            case 'rating': if (v && ratingManualOff && !force) return; featRating = v; break;
            case 'check': featNextCheck = v; break;
            case 'graph': featGraph = v; break;
            case 'alerts': featAlerts = v; break;
            case 'sound': featSound = v; break;
            case 'confetti': featConfetti = v; break;
            case 'mood': featMood = v; break;
            case 'chat': featChat = v; break;
            case 'shake': featShake = v; break;
            case 'pawn': featPawnRadar = v; break;
            case 'threat': featThreatRadar = v; break;
            case 'hang': featHang = v; break;
            case 'reply': featReply = v; break;
            case 'only': featOnly = v; break;
            case 'combo': featCombo = v; break;
            case 'autoj': featAutoJ = v; break;
            case 'cache': featCache = v; break;
            case 'gifts': featGifts = v; break;
            case 'bookline': featBookLine = v; break;
            case 'bookall': featBookAll = v; break;
            case 'roundask': featRoundAsk = v; break;
            case 'automove': featAutoMove = v; break;
            case 'hiddenrun': featHiddenRun = v; break;
            case 'matehunt': featMateHunt = v; break;
            case 'keysonly': featKeysOnly = v; break;
            case 'repeat': featRepeat = v; break;
            case 'clock': featMoveClock = v; break;
            case 'material': featMaterial = v; break;
            case 'random': featRandom = v; break;
            case 'coords': featCoords = v; break;
            case 'pawnstruct': featPawnStruct = v; break;
            case 'fastrating': featFastRating = v; break;
            case 'movelog': featMoveLog = v; break;
            case 'rumble': featRumble = v; break;
            default: return;
        }
        localStorage.setItem(`chess_assist_feat_${k}`, v ? 'true' : 'false');
    }

    // ПРЕСЕТ «только классика»: пункт в самом низу списка «Фишки»
    function setClassicMode(on) {
        featClassic = on;
        localStorage.setItem('chess_assist_preset_classic', on ? 'true' : 'false');
        if (on) {
            // режимы взаимно исключают друг друга
            featKeysOnly = false;
            localStorage.setItem('chess_assist_feat_keysonly', 'false');
            classicSnapshot = {};
            CLASSIC_NEW_KEYS.forEach(k => { classicSnapshot[k] = getFeatureFlag(k); setFeatureFlag(k, false); });
            CLASSIC_CORE_KEYS.forEach(k => { setFeatureFlag(k, true); });
            pawnLayer.innerHTML = ''; threatLayer.innerHTML = ''; hangLayer.innerHTML = ''; giftLayer.innerHTML = '';
            clearReply(); alertBanner.classList.remove('show'); chatBubble.classList.remove('show');
            moodChip.classList.remove('visible'); mateCounter.classList.remove('visible'); fxFlash.classList.remove('show');
            confettiParts = []; hideFutureRibbon(); hideBookLine();
            autoJLastFen = '';
            markFeatureTabs();
            stopRumbleWorkers();
            if (!isPanelHidden) setStatus('🔒', 'Классика: только J K F1 F2 F3 [ O', [], '#00d4ff');
        } else {
            if (classicSnapshot) CLASSIC_NEW_KEYS.forEach(k => setFeatureFlag(k, !!classicSnapshot[k]));
            classicSnapshot = null;
            pawnRadarFen = ''; threatRadarFen = ''; hangFen = ''; giftFen = '';
            renderPawnRadar(); renderThreatRadar(); renderHang(); renderGifts();
            markFeatureTabs(); renderMood(); renderInsight();
            if (featRumble) ensureRumbleWorkers();
            if (!isPanelHidden) setStatus('🔓', 'Классика выкл — все фишки возвращены', [], '#94a3b8');
        }
    }

    // AUTO J: анализ на каждом нашем ходу
    function maybeAutoJ() {
        if ((!featAutoJ && !featAutoMove) || (isPanelHidden && !featHiddenRun)) return;
        if (isCalculating || ratingActive || suggestTimer || premoveRunning || !isEngineReady || !engine) return;
        if (currentMode === 'k' || currentMode === 'f1' || futureActive || isChoosingFuture) return;
        const fen = getFEN();
        if (!fen) return;
        if (autoMoveMode === 'analysis') {
            // в режиме анализа движок ходит за обе стороны
            if (typeof Chess !== 'undefined') {
                try { if (new Chess(fen).game_over()) return; } catch (e) {}
            }
        } else if (fen.split(' ')[1] !== myColor) return;
        const key = fenKeyOf(fen);
        if (key === autoJLastFen) return;
        autoJLastFen = key;
        if (featCombo) comboJ(); else doJ();
    }

    renderCoords();
    ensureMonoFonts();
    applyUi(uiCustom, false);
    if (activeGamePresetId) {
        const gp = findPreset('game', activeGamePresetId);
        if (gp) applyGamePreset(gp, false);
    }
    if (activeMenuPresetId) {
        const mp = findPreset('menu', activeMenuPresetId);
        if (mp) applyMenuPreset(mp, false);
    }
    caAutoDebug('loaded', { featAutoMove: featAutoMove, tempoMode: tempoMode, engineStyle: engineStyle, randomStyle: randomStyle });
    // стили с GitHub всегда свежие: догружаем с cache-buster'ом перед стартом движка
    bootFreshStyles(function () {
        applyEngineStyle();
        initEngine();
    });
})();
