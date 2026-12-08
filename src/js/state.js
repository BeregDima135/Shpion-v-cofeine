/**
 * Состояние приложения, настройки, правила баллов и сохранение в localStorage.
 */
(function (global) {
  'use strict';

  const DEFAULT_SCORING = {
    locSpyWin: 6, locCivWin: 1,
    easySpyWin: 6, easyCivWin: 1,
    mediumSpyWin: 6, mediumCivWin: 1,
    hardSpyWin: 6, hardCivWin: 1,
    hintHalfSpyWin: 3, hintHalfCivWin: 2,
    hint5SpyWin: 1, hint5CivWin: 4,
    hint3SpyWin: 0, hint3CivWin: 6,
    voteSpyCaught: 1, voteWrongPerson: 6,
    customSpyWin: 6, customCivWin: 1,
    customVoteCaught: 1, customVoteWrong: 6
  };

  const LANE_COLORS = [
    '#45c7b5', '#e5b869', '#e05252', '#b97bf5',
    '#49c785', '#4ea8de', '#f59e0b', '#fb7185',
    '#94d14f', '#818cf8', '#fb923c', '#2dd4bf'
  ];

  const state = {
    settings: {
      sound: true,
      music: true,
      haptics: true,
      theme: 'espresso',
      revealMode: 'tap',
      harshPhrases: true,
      voting: true,
      showCategoryHint: true,
      showWordNumber: false,
      showBoard: true,
      showScore: true,
      targetScore: 6,
      discussTimerSec: 300,
      noRepeatWords: false
    },
    playerCount: 4,
    players: [
      { name: 'Агент 1', score: 0 },
      { name: 'Агент 2', score: 0 },
      { name: 'Агент 3', score: 0 },
      { name: 'Агент 4', score: 0 }
    ],
    mode: 'classic',
    difficulty: 'easy',
    category: 'food',
    mixedCounts: {
      easy: { food: 15, animals: 15, plants: 15, professions: 15, items: 15, diseases: 15 },
      medium: { food: 8, animals: 8, plants: 8, professions: 8, items: 8, diseases: 8 },
      hard: { food: 3, animals: 3, plants: 3, professions: 3, items: 3, diseases: 3 }
    },
    custom: {
      spyCount: 1,
      word: '',
      hint: '',
      hideWord: false
    },
    customPresets: [],
    usedWords: [],
    matchStats: { rounds: 0, spyPicked: {}, spyWins: {}, civCatches: 0 },
    scoring: Object.assign({}, DEFAULT_SCORING),
    boardCurves: [],
    boardZoom: null,
    roundStartScores: [],
    round: {
      pool: [],
      secret: '',
      secretIndex: 0,
      spyIndex: 0,
      spyIndices: [0],
      customHint: '',
      dealIndex: 0,
      cardOpened: false,
      firstAskerIndex: 0,
      usedHint: null,
      pointsAwarded: false,
      afterResultAction: null
    },
    voting: {
      voterIndex: 0,
      selectedCandidate: null,
      votes: {}
    },
    pendingPassAction: null,
    currentScreen: 'screen-home'
  };

  function loadAllAppSettings() {
    try {
      const raw = localStorage.getItem('spy_app_state');
      if (raw) {
        const d = JSON.parse(raw);
        if (typeof d.sound === 'boolean') state.settings.sound = d.sound;
        if (typeof d.music === 'boolean') state.settings.music = d.music;
        if (typeof d.haptics === 'boolean') state.settings.haptics = d.haptics;
        if (d.theme === 'espresso' || d.theme === 'latte') state.settings.theme = d.theme;
        if (d.revealMode === 'hold' || d.revealMode === 'tap') state.settings.revealMode = d.revealMode;
        if (typeof d.harshPhrases === 'boolean') state.settings.harshPhrases = d.harshPhrases;
        if (typeof d.voting === 'boolean') state.settings.voting = d.voting;
        if (typeof d.showCategoryHint === 'boolean') state.settings.showCategoryHint = d.showCategoryHint;
        if (typeof d.showWordNumber === 'boolean') state.settings.showWordNumber = d.showWordNumber;
        if (typeof d.showBoard === 'boolean') state.settings.showBoard = d.showBoard;
        if (typeof d.showScore === 'boolean') state.settings.showScore = d.showScore;
        if (typeof d.targetScore === 'number') state.settings.targetScore = d.targetScore;
        if (typeof d.discussTimerSec === 'number') state.settings.discussTimerSec = d.discussTimerSec;
        if (typeof d.noRepeatWords === 'boolean') state.settings.noRepeatWords = d.noRepeatWords;
        if (d.custom && typeof d.custom === 'object') {
          if (typeof d.custom.spyCount === 'number') state.custom.spyCount = d.custom.spyCount;
          if (typeof d.custom.word === 'string') state.custom.word = d.custom.word;
          if (typeof d.custom.hint === 'string') state.custom.hint = d.custom.hint;
        }
        if (Array.isArray(d.customPresets)) state.customPresets = d.customPresets.slice(0, 15);
        if (Array.isArray(d.usedWords)) state.usedWords = d.usedWords;
        if (d.matchStats && typeof d.matchStats === 'object') {
          state.matchStats = Object.assign({ rounds: 0, spyPicked: {}, spyWins: {}, civCatches: 0 }, d.matchStats);
        }
        if (typeof d.playerCount === 'number' && d.playerCount >= 2 && d.playerCount <= 50) {
          state.playerCount = d.playerCount;
        }
        if (Array.isArray(d.players) && d.players.length > 0) {
          state.players = d.players.map(function (p) {
            if (p && typeof p.name === 'string' && /^Игрок\s+(\d+)$/.test(p.name)) {
              return { name: p.name.replace(/^Игрок\s+/, 'Агент '), score: p.score || 0 };
            }
            return p;
          });
        }
        if (d.mixedCounts && typeof d.mixedCounts === 'object') {
          Object.assign(state.mixedCounts, d.mixedCounts);
        }
      }
    } catch (e) {}

    try {
      const savedSc = JSON.parse(localStorage.getItem('spy_custom_scoring') || '{}');
      Object.assign(state.scoring, savedSc);
    } catch (e) {}

    while (state.players.length < state.playerCount) {
      state.players.push({ name: 'Агент ' + (state.players.length + 1), score: 0 });
    }
  }

  function saveAllAppSettings() {
    try {
      localStorage.setItem('spy_app_state', JSON.stringify({
        sound: state.settings.sound,
        music: state.settings.music,
        haptics: state.settings.haptics !== false,
        theme: state.settings.theme,
        revealMode: state.settings.revealMode,
        harshPhrases: state.settings.harshPhrases,
        voting: state.settings.voting,
        showCategoryHint: state.settings.showCategoryHint,
        showWordNumber: state.settings.showWordNumber,
        showBoard: state.settings.showBoard,
        showScore: state.settings.showScore !== false,
        targetScore: state.settings.targetScore,
        discussTimerSec: state.settings.discussTimerSec,
        noRepeatWords: state.settings.noRepeatWords,
        custom: { spyCount: state.custom.spyCount, word: state.custom.word, hint: state.custom.hint },
        customPresets: state.customPresets,
        usedWords: state.usedWords,
        matchStats: state.matchStats,
        playerCount: state.playerCount,
        players: state.players,
        mixedCounts: state.mixedCounts
      }));
    } catch (e) {}
  }

  function saveCustomScoring() {
    try {
      localStorage.setItem('spy_custom_scoring', JSON.stringify(state.scoring));
    } catch (e) {}
  }

  function resetCustomScoring() {
    state.scoring = Object.assign({}, DEFAULT_SCORING);
    saveCustomScoring();
  }

  global.DEFAULT_SCORING = DEFAULT_SCORING;
  global.LANE_COLORS = LANE_COLORS;
  global.state = state;
  global.loadAllAppSettings = loadAllAppSettings;
  global.saveAllAppSettings = saveAllAppSettings;
  global.saveCustomScoring = saveCustomScoring;
  global.resetCustomScoring = resetCustomScoring;
})(window);
