/**
 * Основная логика игры «Шпион в кофейне».
 * Все экраны, модальные окна, 3D-досье (Hold / Tap), передача телефона,
 * живой поиск слов, подсказки с анимацией, голосование, счёт и перехват кнопки «Назад».
 */
(function (global) {
  'use strict';

  let boardAutoTimer = null;
  let boardAutoInnerTimer = null;
  let screenLeaveTimer = null;
  let discussTimerInterval = null;
  let discussSecondsLeft = 0;
  let discussTimerPaused = false;
  let holdTimer = null;
  let holdInterval = null;
  let holdStart = 0;
  let dialogConfirmCb = null;

  function setMood(moodName) {
    const classes = ['mood-spy', 'mood-civil', 'mood-easy', 'mood-medium', 'mood-hard', 'mood-vote', 'mood-win', 'mood-lose'];
    classes.forEach(function (c) { document.body.classList.remove(c); });
    if (moodName) document.body.classList.add('mood-' + moodName);
  }

  function applyTheme(themeName) {
    document.documentElement.setAttribute('data-theme', themeName === 'latte' ? 'latte' : 'espresso');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* Кастомный диалог вместо системных alert / confirm */
  function showAppDialog(opts) {
    const ov = document.getElementById('modal-dialog');
    const titleEl = document.getElementById('dialog-title');
    const msgEl = document.getElementById('dialog-message');
    const cancelBtn = document.getElementById('dialog-cancel-btn');
    const okBtn = document.getElementById('dialog-confirm-btn');
    if (!ov) return;

    titleEl.textContent = opts.title || 'Внимание';
    msgEl.innerHTML = opts.message || '';
    dialogConfirmCb = typeof opts.onConfirm === 'function' ? opts.onConfirm : null;

    if (opts.isConfirm) {
      cancelBtn.style.display = 'inline-block';
      cancelBtn.textContent = opts.cancelText || 'Отмена';
      okBtn.textContent = opts.confirmText || 'Подтвердить';
      if (opts.danger) {
        okBtn.style.background = 'linear-gradient(135deg, #f07d7d 0%, #c84343 100%)';
        okBtn.style.color = '#ffffff';
      } else {
        okBtn.style.background = '';
        okBtn.style.color = '';
      }
    } else {
      cancelBtn.style.display = 'none';
      okBtn.textContent = opts.confirmText || 'Понятно';
      okBtn.style.background = '';
      okBtn.style.color = '';
    }
    ov.classList.add('active');
  }

  function closeAppDialog(confirmed) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const ov = document.getElementById('modal-dialog');
    if (ov) ov.classList.remove('active');
    const cb = dialogConfirmCb;
    dialogConfirmCb = null;
    if (confirmed && typeof cb === 'function') cb();
  }

  /* Навигация и перехват кнопки Назад */
  function goScreen(id, skipHistory) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    if (boardAutoTimer) {
      clearTimeout(boardAutoTimer);
      boardAutoTimer = null;
    }
    if (boardAutoInnerTimer) {
      clearTimeout(boardAutoInnerTimer);
      boardAutoInnerTimer = null;
    }
    if (screenLeaveTimer) {
      clearTimeout(screenLeaveTimer);
      screenLeaveTimer = null;
    }
    if (id !== 'screen-discuss') stopDiscussTimer();
    const prevScreen = document.querySelector('.screen.active');
    const isBack = !!skipHistory || id === 'screen-home' || (prevScreen && prevScreen.id === 'screen-modes' && id === 'screen-players');
    document.querySelectorAll('.screen').forEach(function (s) {
      s.classList.remove('active', 'leaving', 'enter-back', 'leave-back');
    });
    if (prevScreen && prevScreen.id !== id) {
      prevScreen.classList.add('leaving');
      if (isBack) prevScreen.classList.add('leave-back');
      screenLeaveTimer = setTimeout(function () {
        prevScreen.classList.remove('leaving', 'leave-back');
        screenLeaveTimer = null;
      }, 230);
    }
    const target = document.getElementById(id);
    if (target) {
      target.classList.add('active');
      if (isBack) target.classList.add('enter-back');
    }
    global.state.currentScreen = id;

    if (id === 'screen-home') {
      updateHomeMatchStrip();
      setMood(null);
    } else if (id === 'screen-players') {
      renderPlayerInputs();
      setMood(null);
    } else if (id === 'screen-modes') {
      setMood(global.state.mode === 'classic' ? global.state.difficulty : null);
      updateClassicSummary();
      renderLocationsPreview();
      const sb = document.getElementById('btn-start-round');
      if (sb) sb.textContent = global.state.mode === 'custom' ? 'СМОТРЕТЬ РЕКЛАМУ И ИГРАТЬ' : 'РАЗДАТЬ РОЛИ';
      syncCustomInputsUI();
    } else if (id === 'screen-vote') {
      setMood('vote');
    } else if (id === 'screen-home' || id === 'screen-discuss' || id === 'screen-pass') {
      setMood(null);
    }

    if (!skipHistory && window.history && window.history.pushState) {
      try {
        window.history.pushState({ screen: id }, '', '');
      } catch (e) {}
    }

    if (typeof maybeShowScreenTour === 'function') {
      maybeShowScreenTour(id);
    }
  }

  function handleBackNavigation() {
    const tourOv = document.getElementById('scb-tour-overlay');
    if (tourOv && tourOv.classList.contains('open')) {
      dismissTourOverlay();
      return true;
    }
    const onbOv = document.getElementById('scb-onboarding');
    if (onbOv && onbOv.classList.contains('open')) {
      finishOnboarding(true);
      return true;
    }
    const champ = document.getElementById('champion-overlay');
    if (champ && champ.classList.contains('active')) {
      global.endMatchAndReset();
      return true;
    }
    const board = document.getElementById('modal-board');
    if (board && board.classList.contains('active')) {
      global.closeGameBoard();
      return true;
    }
    const activeModals = Array.from(document.querySelectorAll('.modal-overlay.active'));
    if (activeModals.length > 0) {
      const top = activeModals[activeModals.length - 1];
      if (top.id === 'modal-result') closeResultModal();
      else if (top.id === 'modal-dialog') closeAppDialog(false);
      else closeModal(top.id);
      return true;
    }

    const cur = global.state.currentScreen;
    if (cur === 'screen-players') {
      goScreen('screen-home', true);
      return true;
    }
    if (cur === 'screen-modes') {
      handleBackFromModes();
      return true;
    }
    if (cur === 'screen-deal' || cur === 'screen-pass' || cur === 'screen-discuss') {
      confirmAbortRound();
      return true;
    }
    if (cur === 'screen-vote') {
      goScreen('screen-discuss', true);
      return true;
    }
    if (cur === 'screen-reveal') {
      goScreen('screen-modes', true);
      return true;
    }
    return false;
  }

  function initBackButtonInterception() {
    if (window.history && window.history.replaceState) {
      try {
        window.history.replaceState({ screen: 'screen-home' }, '', '');
      } catch (e) {}
    }
    window.addEventListener('popstate', function () {
      const handled = handleBackNavigation();
      if (handled && window.history && window.history.pushState) {
        try {
          window.history.pushState({ screen: global.state.currentScreen }, '', '');
        } catch (e) {}
      }
    });

    try {
      if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
        window.Capacitor.Plugins.App.addListener('backButton', function () {
          const handled = handleBackNavigation();
          if (!handled && window.Capacitor.Plugins.App.exitApp) {
            window.Capacitor.Plugins.App.exitApp();
          }
        });
      }
    } catch (e) {}
  }

  function openModal(id) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const el = document.getElementById(id);
    if (el) el.classList.add('active');
    if (id === 'modal-db') renderDbWords();
    if (id === 'modal-settings') syncSettingsUI();
  }

  function closeModal(id) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    if (id === 'modal-ad-gate' && scbAdTimer) {
      clearInterval(scbAdTimer);
      scbAdTimer = null;
    }
    const el = document.getElementById(id);
    if (el) el.classList.remove('active');
  }

  /* Настройки */
  function syncSettingsUI() {
    const s = global.state.settings;
    const setBadge = function (id, text) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    const setSwitch = function (id, val) {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('on', !!val);
      el.setAttribute('aria-checked', val ? 'true' : 'false');
    };
    setSwitch('badge-sound', s.sound);
    setSwitch('badge-music', s.music);
    setSwitch('badge-haptics', s.haptics !== false);
    setBadge('badge-theme', s.theme === 'latte' ? 'Латте' : 'Эспрессо');
    setBadge('badge-timer', s.discussTimerSec > 0 ? (Math.round(s.discussTimerSec / 60) + ' мин') : 'Выкл');
    setSwitch('badge-norepeat', !!s.noRepeatWords);
    setBadge('badge-reveal', s.revealMode === 'hold' ? 'Удержание' : 'Нажатие');
    setSwitch('badge-harsh', s.harshPhrases);
    setSwitch('badge-vote', s.voting);
    setSwitch('badge-cathint', s.showCategoryHint);
    setSwitch('badge-wordnum', s.showWordNumber);
    setSwitch('badge-board', s.showBoard);
    setSwitch('badge-score', s.showScore !== false);

    const ts = document.getElementById('target-score-display');
    if (ts) ts.textContent = s.targetScore;

    const homeThemeLbl = document.getElementById('home-theme-label');
    if (homeThemeLbl) homeThemeLbl.textContent = s.theme === 'latte' ? 'Латте' : 'Эспрессо';
    updateHomeMatchStrip();
    updateBoardButtonsVisibility();
    if (typeof updateDiscussVoteButtonUI === 'function') updateDiscussVoteButtonUI();
  }

  const HOME_BRIEFS = [
    'Напоминаю: это моя внеплановая проверка. Кто ляпнет слово в лоб — пойдёт на переаттестацию без кофе.',
    'Тот, кого я назначил кротом, может назвать слово в любой момент. Не выкладывайте все козыри в первом же вопросе.',
    'В «Локациях» 50 мест для легенды. Спрашивайте про обстановку и привычки — посмотрю, как вы держите легенду.',
    'Крот, если тебя прижали — бери подсказку в финале. Но за каждую подсказку я лично срежу тебе баллы за экзамен.',
    'Поставили в «Своём» режиме несколько кротов? Я специально их не знакомлю — пусть сами друг друга подозревают.',
    'Слушаю ваши допросы: кто льёт воду и повторяет чужие ответы, того я первым занесу в список на увольнение.',
    'На моей проверке голосование тайное: никакой круговой поруки, каждый сдаёт подозреваемого лично мне.',
    'Поглядывайте на «Поле» — там видно, кто реально сдаёт экзамен на отлично, а кто просто просиживает стул.',
    'Если вас за столом трое — права на ошибку нет. Один промах по мирному, и зачёт получает крот.',
    'Если хихикаешь, глядя в своё досье, — всё, провал явки. У меня в отделе работают с каменным лицом.',
    'Вопросы «Какого это цвета?» оставьте для детского сада. Спрашивайте про риск, ощущения и детали.',
    'Подозревают тебя, а ты мирный? Не оправдывайся как стажёр — отвечай чётко и переводи внимание на болтунов.',
    'Хардкор-слова я добавил специально для тех, кто хвастался, что знает всё. Там даже свои попотеют.',
    'Кто первым доберётся до цели по баллам — получает звание лучшего агента смены. Остальные моют турку.',
    'Не знаете, с кого начать допрос? Спрашивайте того, кто слишком старательно делает вид, что пьёт кофе.'
  ];
  let homeBriefIdx = 0;

  function cycleHomeBrief() {
    if (global.AudioEngine) global.AudioEngine.play('flip');
    homeBriefIdx = (homeBriefIdx + 1) % HOME_BRIEFS.length;
    const btn = document.getElementById('home-folder-brief');
    const txt = document.getElementById('home-brief-text');
    const cnt = document.getElementById('home-brief-count');
    if (btn) {
      btn.classList.add('is-swapping');
      setTimeout(function () {
        if (txt) txt.textContent = HOME_BRIEFS[homeBriefIdx];
        if (cnt) cnt.textContent = (homeBriefIdx + 1) + ' / ' + HOME_BRIEFS.length;
        btn.classList.remove('is-swapping');
      }, 120);
    }
  }

  function updateHomeMatchStrip() {
    const rPlayers = document.getElementById('home-receipt-players');
    if (rPlayers) {
      var pc = global.state.playerCount;
      var pWord = (pc % 10 === 1 && pc % 100 !== 11) ? ' агент' : (pc % 10 >= 2 && pc % 10 <= 4 && (pc % 100 < 10 || pc % 100 >= 20) ? ' агента' : ' агентов');
      rPlayers.textContent = pc + pWord;
    }
    const rWords = document.getElementById('home-receipt-words');
    if (rWords && global.SPY_WORDS_DB) {
      let total = global.SPY_WORDS_DB.locations.length;
      Object.keys(global.SPY_WORDS_DB.categories).forEach(function (k) {
        const c = global.SPY_WORDS_DB.categories[k];
        total += c.easy.length + c.medium.length + c.hard.length;
      });
      var wWord = (total % 10 === 1 && total % 100 !== 11) ? ' слово' : (total % 10 >= 2 && total % 10 <= 4 && (total % 100 < 10 || total % 100 >= 20) ? ' слова' : ' слов');
      rWords.textContent = total + wWord + ' в перечне';
    }
    const strip = document.getElementById('home-match-strip');
    const info = document.getElementById('home-match-info');
    if (!strip || !info) return;
    const active = global.state.players.slice(0, global.state.playerCount);
    const maxScore = Math.max.apply(null, active.map(function (p) { return p.score; }).concat([0]));
    if ((global.state.settings.showScore !== false || global.state.settings.showBoard) && maxScore > 0) {
      const leaders = active.filter(function (p) { return p.score === maxScore; }).map(function (p) { return p.name; });
      info.textContent = 'Лидер: ' + leaders.join(', ') + ' (' + maxScore + ' б.)';
      strip.classList.add('visible');
    } else {
      strip.classList.remove('visible');
    }
  }

  function toggleSetting(key) {
    const s = global.state.settings;
    if (key === 'theme') {
      s.theme = s.theme === 'espresso' ? 'latte' : 'espresso';
      applyTheme(s.theme);
    } else if (key === 'discussTimerSec') {
      const opts = [0, 180, 300, 420, 600];
      const curIdx = opts.indexOf(s.discussTimerSec);
      s.discussTimerSec = opts[(curIdx + 1) % opts.length];
    } else if (key === 'revealMode') {
      s.revealMode = s.revealMode === 'hold' ? 'tap' : 'hold';
    } else if (key === 'haptics') {
      s.haptics = s.haptics === undefined ? false : !s.haptics;
      if (s.haptics && navigator.vibrate) navigator.vibrate(14);
    } else if (key === 'showScore') {
      const currentlyOn = s.showScore !== false;
      if (currentlyOn) {
        if (global.AudioEngine) global.AudioEngine.play('click');
        showAppDialog({
          title: 'Отключить счёт и очки?',
          message: 'Шеф предупреждает: без счёта моя проверка превращается в обычную болтовню — пропадёт азарт, цена подсказок и борьба за зачёт, что сильно испортит удовольствие от игры. Всё равно отключить?',
          confirmText: 'Отключить',
          cancelText: 'Оставить',
          danger: true,
          onConfirm: function () {
            s.showScore = false;
            syncSettingsUI();
            global.saveAllAppSettings();
          }
        });
        return;
      }
      s.showScore = true;
    } else {
      s[key] = !s[key];
      if (key === 'showBoard' && s.showBoard && s.targetScore === 0) s.targetScore = 6;
    }

    if (key === 'music' && global.AudioEngine) {
      if (s.music) global.AudioEngine.startMusic();
      else global.AudioEngine.stopMusic();
    }
    if (global.AudioEngine) global.AudioEngine.play('click');
    syncSettingsUI();
    global.saveAllAppSettings();
  }

  function changeTargetScore(delta) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.settings.targetScore = Math.max(0, global.state.settings.targetScore + delta);
    syncSettingsUI();
    global.saveAllAppSettings();
  }

  function resetAllScores() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    showAppDialog({
      title: 'Сброс счёта',
      message: 'Обнулить набранные баллы у всех агентов и перестроить карту?',
      isConfirm: true,
      danger: true,
      confirmText: 'Да, обнулить',
      onConfirm: function () {
        global.state.players.forEach(function (p) { p.score = 0; });
        global.state.roundStartScores = [];
        global.state.usedWords = [];
        global.state.matchStats = { rounds: 0, spyPicked: {}, spyWins: {}, civCatches: 0 };
        global.generateBoardCurves();
        global.saveAllAppSettings();
        updateHomeMatchStrip();
        showAppDialog({ title: 'Готово', message: 'Счёт всех агентов сброшен до 0.' });
      }
    });
  }

  function factoryReset() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    showAppDialog({
      title: 'Заводские настройки',
      message: 'Сбросить все настройки, правила начисления баллов, имена агентов и счёт?',
      isConfirm: true,
      danger: true,
      confirmText: 'Сбросить всё',
      onConfirm: function () {
        try {
          localStorage.removeItem('spy_app_state');
          localStorage.removeItem('spy_custom_scoring');
          localStorage.removeItem('scb_onboarded_v1');
        } catch (e) {}
        location.reload();
      }
    });
  }

  function updateBoardButtonsVisibility() {
    const showBoard = global.state.settings.showBoard;
    const showScore = global.state.settings.showScore !== false;
    ['btn-open-board-home', 'btn-open-board-modes', 'btn-open-board-reveal'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.style.display = showBoard ? 'inline-flex' : 'none';
    });
    ['btn-open-score-home', 'btn-open-score-modes', 'btn-open-score-reveal'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) el.style.display = showScore ? 'inline-flex' : 'none';
    });
  }

  /* Агенты */
  function changePlayerCount(delta) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const next = global.state.playerCount + delta;
    if (next < 3 || next > 12) return;
    global.state.playerCount = next;
    while (global.state.players.length < global.state.playerCount) {
      global.state.players.push({ name: 'Агент ' + (global.state.players.length + 1), score: 0 });
    }
    document.getElementById('player-count-display').textContent = global.state.playerCount;
    renderPlayerInputs();
    global.saveAllAppSettings();
  }

  function renderPlayersCoasters() {
    const box = document.getElementById('players-tabletop-coasters');
    if (!box) return;
    const colors = global.LANE_COLORS || ['#45c7b5', '#e5b869'];
    let html = '';
    for (let i = 0; i < global.state.playerCount; i++) {
      const p = global.state.players[i];
      const color = colors[i % colors.length];
      const initials = p.name.slice(0, 2).toUpperCase();
      html += '<button type="button" class="coaster-chip" style="--coaster-color:' + color + ';" onclick="focusPlayerInput(' + i + ')">' +
        '<div class="coaster-disc">' + escapeHtml(initials) + '</div>' +
        '<div class="coaster-name">' + escapeHtml(p.name) + '</div>' +
        '</button>';
    }
    box.innerHTML = html;
  }

  function focusPlayerInput(idx) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const inp = document.getElementById('player-input-' + idx);
    if (inp) {
      inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      inp.focus();
    }
  }

  function renderPlayerInputs() {
    const list = document.getElementById('players-inputs-list');
    if (!list) return;
    list.innerHTML = '';
    for (let i = 0; i < global.state.playerCount; i++) {
      const row = document.createElement('div');
      row.className = 'player-row';
      const defName = 'Агент ' + (i + 1);
      const currentVal = global.state.players[i].name === defName ? '' : global.state.players[i].name;
      row.innerHTML = '<label>Агент ' + (i + 1) + ':</label>' +
        '<input id="player-input-' + i + '" type="text" placeholder="Имя агента ' + (i + 1) + '" value="' + escapeHtml(currentVal) + '" oninput="updatePlayerName(' + i + ', this.value)">';
      list.appendChild(row);
    }
    const disp = document.getElementById('player-count-display');
    if (disp) disp.textContent = global.state.playerCount;
    renderPlayersCoasters();
  }

  function updatePlayerName(idx, val) {
    const trimmed = val.trim();
    global.state.players[idx].name = trimmed ? trimmed : ('Агент ' + (idx + 1));
    renderPlayersCoasters();
    global.saveAllAppSettings();
  }

  function resetPlayerNames() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    for (let i = 0; i < global.state.players.length; i++) {
      global.state.players[i].name = 'Агент ' + (i + 1);
    }
    renderPlayerInputs();
    global.saveAllAppSettings();
  }

  function proceedToModes() {
    if (!global.state.boardCurves || global.state.boardCurves.length === 0) {
      global.generateBoardCurves();
    }
    goScreen('screen-modes');
  }

  function handleBackFromModes() {
    const hasAnyScore = global.state.players.some(function (p) { return p.score > 0; });
    if (hasAnyScore) {
      showAppDialog({
        title: 'Сбросить очки?',
        message: 'При переходе к редактированию участников <strong style="color:var(--gold);">очки всех агентов сбросятся</strong>, а игровое поле будет сформировано заново.',
        isConfirm: true,
        danger: true,
        confirmText: 'Да, сбросить',
        onConfirm: function () {
          global.state.players.forEach(function (p) { p.score = 0; });
          global.state.boardCurves = [];
          global.state.roundStartScores = [];
          global.saveAllAppSettings();
          goScreen('screen-players');
        }
      });
    } else {
      global.state.boardCurves = [];
      goScreen('screen-players');
    }
  }

  /* Режимы, сложность, категории и Свой режим */

  function renderLocationsPreview() {
    const grid = document.getElementById('locations-preview-grid');
    if (!grid || !global.SPY_WORDS_DB || !global.SPY_WORDS_DB.locations) return;
    const locs = global.SPY_WORDS_DB.locations;
    grid.innerHTML = locs.map(function (loc, idx) {
      return '<div class="loc-chip"><span class="loc-chip-num">' + String(idx + 1).padStart(2, '0') + '</span><span>' + escapeHtml(loc) + '</span></div>';
    }).join('');
  }

  function updateClassicSummary() {
    const el = document.getElementById('classic-summary-text');
    if (!el || !global.SPY_WORDS_DB) return;
    const st = global.state;
    const diffNames = { easy: 'Лёгкие', medium: 'Средние', hard: 'Хардкорные' };
    let catText = '';
    if (st.category === 'mixed') {
      const cnt = Object.values(st.mixedCounts[st.difficulty] || {}).reduce(function (a, b) { return a + b; }, 0);
      catText = 'Смешанные (' + cnt + ' слов)';
    } else if (global.SPY_WORDS_DB.categories[st.category]) {
      const c = global.SPY_WORDS_DB.categories[st.category];
      catText = c.name + ' (' + c[st.difficulty].length + ' слов)';
    }
    const hintText = st.settings.showCategoryHint ? 'подсказка вкл' : 'без подсказки';
    el.textContent = (diffNames[st.difficulty] || 'Лёгкие') + ' · ' + catText + ' · ' + hintText;
  }

  function selectGameMode(mode) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.mode = mode;
    document.getElementById('mode-btn-locations').classList.toggle('active', mode === 'locations');
    document.getElementById('mode-btn-classic').classList.toggle('active', mode === 'classic');
    document.getElementById('mode-btn-custom').classList.toggle('active', mode === 'custom');

    document.getElementById('classic-settings-area').style.display = mode === 'classic' ? 'block' : 'none';
    document.getElementById('locations-settings-area').style.display = mode === 'locations' ? 'block' : 'none';
    document.getElementById('custom-settings-area').style.display = mode === 'custom' ? 'block' : 'none';

    const startBtn = document.getElementById('btn-start-round');
    if (startBtn) {
      startBtn.textContent = mode === 'custom' ? 'СМОТРЕТЬ РЕКЛАМУ И ИГРАТЬ' : 'РАЗДАТЬ РОЛИ';
    }

    if (mode === 'custom') {
      if (global.state.custom.spyCount > global.state.playerCount) {
        global.state.custom.spyCount = global.state.playerCount;
      }
      document.getElementById('custom-players-val').textContent = global.state.playerCount;
      document.getElementById('custom-spies-val').textContent = global.state.custom.spyCount;
      syncCustomInputsUI();
      setMood(null);
    } else if (mode === 'classic') {
      setMood(global.state.difficulty);
      updateClassicSummary();
    } else {
      setMood(null);
      renderLocationsPreview();
    }
  }

  function selectDifficulty(diff) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.difficulty = diff;
    document.querySelectorAll('.diff-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.diff === diff);
    });
    document.getElementById('category-grid').className = 'cat-grid theme-' + diff;
    if (global.state.mode === 'classic') setMood(diff);
    updateClassicSummary();
  }

  function selectCategory(cat) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.category = cat;
    document.querySelectorAll('.cat-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.cat === cat);
    });
    updateClassicSummary();
  }

  function openMixedModal() {
    selectCategory('mixed');
    const diffNames = { easy: 'ЛЁГКИЕ', medium: 'СРЕДНИЕ', hard: 'ХАРДКОРНЫЕ' };
    const maxByDiff = { easy: 100, medium: 50, hard: 10 };
    const maxVal = maxByDiff[global.state.difficulty];
    document.getElementById('mixed-modal-title').textContent = 'СМЕШАННЫЕ: ' + diffNames[global.state.difficulty];

    const container = document.getElementById('mixed-sliders-container');
    container.innerHTML = '';
    Object.keys(global.SPY_WORDS_DB.categories).forEach(function (cKey) {
      const cObj = global.SPY_WORDS_DB.categories[cKey];
      const current = global.state.mixedCounts[global.state.difficulty][cKey];
      const row = document.createElement('div');
      row.className = 'slider-row';
      row.innerHTML = '<div class="slider-top"><span>' + cObj.name + '</span><span id="slider-val-' + cKey + '">' + current + ' / ' + maxVal + '</span></div>' +
        '<input type="range" min="0" max="' + maxVal + '" value="' + current + '" id="slider-inp-' + cKey + '" oninput="updateMixedSlider(\'' + cKey + '\', this.value, ' + maxVal + ')">';
      container.appendChild(row);
    });
    openModal('modal-mixed');
  }

  function updateMixedSlider(cKey, val, maxVal) {
    global.state.mixedCounts[global.state.difficulty][cKey] = parseInt(val, 10);
    document.getElementById('slider-val-' + cKey).textContent = val + ' / ' + maxVal;
  }

  function randomizeMixedSliders() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const maxByDiff = { easy: 100, medium: 50, hard: 10 };
    const maxVal = maxByDiff[global.state.difficulty];
    Object.keys(global.SPY_WORDS_DB.categories).forEach(function (cKey) {
      const rnd = Math.floor(Math.random() * (maxVal + 1));
      global.state.mixedCounts[global.state.difficulty][cKey] = rnd;
      document.getElementById('slider-inp-' + cKey).value = rnd;
      document.getElementById('slider-val-' + cKey).textContent = rnd + ' / ' + maxVal;
    });
  }

  function saveMixedSelection() {
    const total = Object.values(global.state.mixedCounts[global.state.difficulty]).reduce(function (a, b) { return a + b; }, 0);
    if (total === 0) {
      showAppDialog({ title: 'Пустая подборка', message: 'Выберите хотя бы 1 слово в любой из категорий!' });
      return;
    }
    global.saveAllAppSettings();
    closeModal('modal-mixed');
    updateClassicSummary();
  }

  function changeCustomPlayers(d) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const next = global.state.playerCount + d;
    if (next < 2 || next > 50) return;
    global.state.playerCount = next;
    while (global.state.players.length < global.state.playerCount) {
      global.state.players.push({ name: 'Агент ' + (global.state.players.length + 1), score: 0 });
    }
    if (global.state.custom.spyCount > global.state.playerCount) {
      global.state.custom.spyCount = global.state.playerCount;
    }
    document.getElementById('custom-players-val').textContent = global.state.playerCount;
    document.getElementById('custom-spies-val').textContent = global.state.custom.spyCount;
    global.saveAllAppSettings();
  }

  function changeCustomSpies(d) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const next = global.state.custom.spyCount + d;
    if (next < 0 || next > global.state.playerCount) return;
    global.state.custom.spyCount = next;
    document.getElementById('custom-spies-val').textContent = next;
  }

  function toggleCustomWordVisibility() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.custom.hideWord = !global.state.custom.hideWord;
    document.getElementById('custom-word-input').type = global.state.custom.hideWord ? 'password' : 'text';
  }

  /* База слов + Печать */
  function getDbFilteredWords() {
    const diff = document.getElementById('db-diff-select').value;
    const cat = document.getElementById('db-cat-select').value;
    const diffEl = document.getElementById('db-diff-select');
    let words = [];
    let title = '';

    if (cat === 'locations') {
      diffEl.disabled = true;
      words = global.SPY_WORDS_DB.locations.slice().sort(function (a, b) { return a.localeCompare(b, 'ru'); });
      title = 'Локации (' + words.length + ' мест)';
    } else if (cat === 'mixed') {
      diffEl.disabled = false;
      Object.keys(global.SPY_WORDS_DB.categories).forEach(function (k) {
        words.push.apply(words, global.SPY_WORDS_DB.categories[k][diff]);
      });
      words = Array.from(new Set(words)).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
      const diffLabel = diff === 'easy' ? 'Лёгкие' : diff === 'medium' ? 'Средние' : 'Хардкорные';
      title = 'Смешанные · ' + diffLabel + ' (' + words.length + ' слов)';
    } else {
      diffEl.disabled = false;
      words = global.SPY_WORDS_DB.categories[cat][diff].slice().sort(function (a, b) { return a.localeCompare(b, 'ru'); });
      const diffLabel = diff === 'easy' ? 'Лёгкие' : diff === 'medium' ? 'Средние' : 'Хардкорные';
      title = global.SPY_WORDS_DB.categories[cat].name + ' · ' + diffLabel + ' (' + words.length + ' слов)';
    }
    return { words: words, title: title, cat: cat };
  }

  function renderDbWords() {
    const res = getDbFilteredWords();
    const info = document.getElementById('db-info-line');
    const grid = document.getElementById('db-words-container');
    if (res.cat === 'mixed') {
      info.textContent = res.words.length + ' слов · Все слова выбранной сложности';
    } else if (res.cat === 'locations') {
      info.textContent = res.words.length + ' локаций · По алфавиту';
    } else {
      info.textContent = res.words.length + ' слов · По алфавиту';
    }
    grid.innerHTML = res.words.map(function (w, idx) {
      return '<div class="db-word-item">' + (idx + 1) + '. ' + escapeHtml(w) + '</div>';
    }).join('');
  }


  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /* Запуск раунда — чистый рандом (без истории антиповторов по требованию пользователя) */
  function startRound() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;
    st.roundStartScores = st.players.slice(0, st.playerCount).map(function (p) { return p.score; });

    if (st.mode === 'custom' && !st._adGateCleared) {
      const word = (st.custom.word || '').trim();
      if (!word) {
        showAppDialog({ title: 'Нет слова', message: 'Введите секретное слово для режима «Свой»!' });
        return;
      }
      openScbAdGateModal();
      return;
    }
    st._adGateCleared = false;

    if (st.mode === 'custom') {
      const word = (st.custom.word || '').trim();
      if (!word) {
        showAppDialog({ title: 'Нет слова', message: 'Введите секретное слово для режима «Свой»!' });
        return;
      }
      const indices = Array.from({ length: st.playerCount }, function (_, i) { return i; });
      const spies = shuffleArray(indices).slice(0, st.custom.spyCount);
      st.round.pool = [word];
      st.round.secret = word;
      st.round.secretIndex = 0;
      st.round.spyIndices = spies;
      st.round.spyIndex = spies.length > 0 ? spies[0] : -1;
      st.round.customHint = (st.custom.hint || '').trim();
      st.round.secretCategory = '';
    } else {
      let pool = [];
      const wordCatMap = {};
      if (st.mode === 'locations') {
        pool = global.SPY_WORDS_DB.locations.slice().sort(function (a, b) { return a.localeCompare(b, 'ru'); });
      } else if (st.category === 'mixed') {
        const counts = st.mixedCounts[st.difficulty];
        Object.keys(global.SPY_WORDS_DB.categories).forEach(function (cKey) {
          if (counts[cKey] > 0) {
            const catObj = global.SPY_WORDS_DB.categories[cKey];
            const picked = shuffleArray(catObj[st.difficulty]).slice(0, counts[cKey]);
            picked.forEach(function (w) { if (!wordCatMap[w]) wordCatMap[w] = catObj.name; else if (wordCatMap[w].indexOf(catObj.name) === -1) wordCatMap[w] += ' / ' + catObj.name; });
            pool.push.apply(pool, picked);
          }
        });
        if (pool.length === 0) {
          const fallbackCat = global.SPY_WORDS_DB.categories.food;
          pool = fallbackCat[st.difficulty].slice();
          pool.forEach(function (w) { wordCatMap[w] = fallbackCat.name; });
        }
        pool = Array.from(new Set(pool)).sort(function (a, b) { return a.localeCompare(b, 'ru'); });
      } else {
        const catObj = global.SPY_WORDS_DB.categories[st.category];
        pool = catObj[st.difficulty].slice().sort(function (a, b) { return a.localeCompare(b, 'ru'); });
        pool.forEach(function (w) { wordCatMap[w] = catObj.name; });
      }
      let pickPool = pool;
      if (st.settings.noRepeatWords && pool.length > 1) {
        const used = st.usedWords || [];
        const fresh = pool.filter(function (w) { return used.indexOf(w) === -1; });
        if (fresh.length > 0) {
          pickPool = fresh;
        } else {
          st.usedWords = used.filter(function (w) { return pool.indexOf(w) === -1; });
        }
      }
      const chosenWord = pickPool[Math.floor(Math.random() * pickPool.length)];
      const idx = pool.indexOf(chosenWord);
      st.round.pool = pool;
      st.round.secret = chosenWord;
      st.round.secretIndex = idx >= 0 ? idx : 0;
      if (st.settings.noRepeatWords) {
        if (!Array.isArray(st.usedWords)) st.usedWords = [];
        if (st.usedWords.indexOf(chosenWord) === -1) st.usedWords.push(chosenWord);
        global.saveAllAppSettings();
      }
      st.round.secretCategory = st.mode === 'locations' ? '' : (wordCatMap[st.round.secret] || '');
      const spyIdx = Math.floor(Math.random() * st.playerCount);
      st.round.spyIndex = spyIdx;
      st.round.spyIndices = [spyIdx];
      st.round.customHint = '';
    }

    st.round.dealIndex = 0;
    st.round.cardOpened = false;
    st.round.firstAskerIndex = Math.floor(Math.random() * st.playerCount);
    st.round.usedHint = null;
    st.round.pointsAwarded = false;
    st.round.afterResultAction = null;

    showPassPhoneScreen(st.players[0].name, 'Только для ваших глаз.', function () {
      updateDealUI();
      goScreen('screen-deal');
    });
  }

  function showPassPhoneScreen(playerName, descText, onReady) {
    const st = global.state;
    const colors = global.LANE_COLORS || ['#45c7b5', '#e5b869', '#e05252', '#b97bf5'];
    let pIdx = 0;
    for (let i = 0; i < st.playerCount; i++) {
      if (st.players[i] && st.players[i].name === playerName) { pIdx = i; break; }
    }
    const col = colors[pIdx % colors.length];
    const sealBg = document.getElementById('pass-seal-bg');
    if (sealBg) {
      sealBg.setAttribute('fill', col);
    }
    document.getElementById('pass-player-name').textContent = playerName;
    document.getElementById('pass-desc-text').textContent = descText;
    global.state.pendingPassAction = onReady;
    goScreen('screen-pass');
  }

  function confirmPassPhone() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const fn = global.state.pendingPassAction;
    global.state.pendingPassAction = null;
    if (typeof fn === 'function') fn();
  }

  /* 3D Карточка досье (Hold-to-Reveal или Tap) */
  function updateDealUI() {
    const st = global.state;
    const idx = st.round.dealIndex;
    const player = st.players[idx];
    const spies = st.round.spyIndices || [st.round.spyIndex];
    const isSpy = spies.indexOf(idx) !== -1;
    const isLoc = st.mode === 'locations';
    const isHold = st.settings.revealMode === 'hold';

    document.getElementById('deal-progress').textContent = player.name.toUpperCase() + ' (' + (idx + 1) + ' ИЗ ' + st.playerCount + ')';
    document.getElementById('card-player-name-front').textContent = player.name.toUpperCase();
    document.getElementById('card-player-name-back').textContent = player.name.toUpperCase();
    document.getElementById('card-tap-hint-front').textContent = isHold ? 'УДЕРЖИВАЙТЕ КАРТУ, ЧТОБЫ ОТКРЫТЬ' : 'НАЖМИТЕ, ЧТОБЫ ОТКРЫТЬ';
    document.getElementById('card-tap-hint-back').textContent = isHold ? 'ОТПУСТИТЕ, ЧТОБЫ СКРЫТЬ' : 'НАЖМИТЕ, ЧТОБЫ СКРЫТЬ';
    document.getElementById('hold-progress-track').style.display = isHold ? 'block' : 'none';
    document.getElementById('hold-progress-fill').style.width = '0%';

    const card = document.getElementById('dossier-card');
    const backFace = document.getElementById('dossier-back-face');
    const backBody = document.getElementById('card-opened-body');
    const nextBtn = document.getElementById('deal-next-btn');

    backFace.classList.toggle('is-spy', isSpy);

    if (isSpy) {
      let hintText = '';
      if (st.mode === 'custom') hintText = st.round.customHint;
      else if (st.settings.showCategoryHint) {
        const catName = st.round.secretCategory || (st.category !== 'mixed' && global.SPY_WORDS_DB.categories[st.category] ? global.SPY_WORDS_DB.categories[st.category].name : '');
        hintText = isLoc ? 'Режим: Локации' : (catName ? ('Категория: ' + catName) : 'Категория: Смешанные');
      }
      const hintHtml = hintText ? '<div class="spy-hint-badge">' + escapeHtml(hintText) + '</div>' : '';
      let alliesHtml = '';
      if (spies.length > 1) {
        const others = spies.filter(function (i) { return i !== idx; }).map(function (i) { return st.players[i].name; });
        if (others.length > 0) {
          alliesHtml = '<div class="spy-team-badge">Напарники: ' + escapeHtml(others.join(', ')) + '</div>';
        }
      }
      backBody.innerHTML = '<div class="spy-role-title">ШПИОН</div>' +
        '<div class="spy-role-desc">' + (isLoc ? 'Секретная локация неизвестна! Выведайте её у других.' : 'Секретное слово неизвестно! Выведайте его у других.') + '</div>' +
        hintHtml + alliesHtml;
    } else {
      const showNum = st.settings.showWordNumber && st.mode !== 'custom';
      const numHtml = showNum ? '<div class="secret-word-num">№ ' + (st.round.secretIndex + 1) + ' в списке</div>' : '';
      backBody.innerHTML = '<div class="secret-word-label">' + (isLoc ? 'СЕКРЕТНАЯ ЛОКАЦИЯ' : 'СЕКРЕТНОЕ СЛОВО') + '</div>' +
        '<div class="secret-word-value">' + escapeHtml(st.round.secret) + '</div>' + numHtml;
    }

    card.classList.remove('is-flipped');
    nextBtn.disabled = !st.round.cardOpened;
    if (st.round.cardOpened) {
      nextBtn.textContent = (idx === st.playerCount - 1) ? 'К ОБСУЖДЕНИЮ' : 'ПЕРЕДАТЬ ТЕЛЕФОН';
    } else {
      nextBtn.textContent = 'СНАЧАЛА ПРОСМОТРИТЕ КАРТУ';
    }
  }

  function revealDossierFace() {
    const st = global.state;
    const spies = st.round.spyIndices || [st.round.spyIndex];
    const isSpy = spies.indexOf(st.round.dealIndex) !== -1;
    setMood(isSpy ? 'spy' : 'civil');

    if (global.AudioEngine) global.AudioEngine.play('flip');
    document.getElementById('dossier-card').classList.add('is-flipped');
    if (!st.round.cardOpened) {
      st.round.cardOpened = true;
      const nextBtn = document.getElementById('deal-next-btn');
      nextBtn.disabled = false;
      nextBtn.textContent = (st.round.dealIndex === st.playerCount - 1) ? 'К ОБСУЖДЕНИЮ' : 'ПЕРЕДАТЬ ТЕЛЕФОН';
    }
  }

  function hideDossierFace() {
    setMood(null);
    document.getElementById('dossier-card').classList.remove('is-flipped');
  }

  function clearHoldTimers() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (holdInterval) { clearInterval(holdInterval); holdInterval = null; }
    const fill = document.getElementById('hold-progress-fill');
    if (fill) fill.style.width = '0%';
  }

  function initDossierInteractions() {
    const card = document.getElementById('dossier-card');
    if (!card) return;

    card.addEventListener('pointerdown', function (e) {
      if (global.state.settings.revealMode !== 'hold') return;
      e.preventDefault();
      clearHoldTimers();
      holdStart = Date.now();
      const fill = document.getElementById('hold-progress-fill');
      holdInterval = setInterval(function () {
        const pct = Math.min(100, ((Date.now() - holdStart) / 220) * 100);
        if (fill) fill.style.width = pct + '%';
      }, 25);
      holdTimer = setTimeout(function () {
        clearHoldTimers();
        revealDossierFace();
      }, 220);
    });

    const releaseHandler = function () {
      if (global.state.settings.revealMode !== 'hold') return;
      clearHoldTimers();
      if (card.classList.contains('is-flipped')) {
        hideDossierFace();
      }
    };

    card.addEventListener('pointerup', releaseHandler);
    card.addEventListener('pointercancel', releaseHandler);
    card.addEventListener('pointerleave', releaseHandler);

    card.addEventListener('click', function () {
      if (global.state.settings.revealMode !== 'tap') return;
      if (card.classList.contains('is-flipped')) {
        if (global.AudioEngine) global.AudioEngine.play('click');
        hideDossierFace();
      } else {
        revealDossierFace();
      }
    });
  }

  function nextDealPlayer() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;
    if (st.round.dealIndex < st.playerCount - 1) {
      st.round.dealIndex++;
      st.round.cardOpened = false;
      showPassPhoneScreen(st.players[st.round.dealIndex].name, 'Только для ваших глаз.', function () {
        updateDealUI();
        goScreen('screen-deal');
      });
    } else {
      enterDiscussionScreen();
    }
  }

  function confirmAbortRound() {
    showAppDialog({
      title: 'Прервать раунд?',
      message: 'Текущий раунд будет остановлен, и вы вернётесь к выбору режима.',
      isConfirm: true,
      danger: true,
      confirmText: 'Прервать',
      onConfirm: function () { goScreen('screen-modes'); }
    });
  }

  /* Обсуждение и "Кто спрашивает первым" */
  function updateDiscussVoteButtonUI() {
    const enabled = global.state.settings.voting;
    const btn = document.getElementById('btn-start-vote');
    const note = document.getElementById('discuss-vote-note');
    if (btn) {
      btn.style.display = 'block';
      btn.disabled = !enabled;
      btn.classList.toggle('is-disabled-crossed', !enabled);
      btn.classList.toggle('btn-shimmer', !!enabled);
    }
    if (note) {
      note.textContent = enabled
        ? 'Все скрытно выбирают подозреваемого. Вычислите крота — раунд сразу ваш без шанса на угадывание; ошибётесь — очки уйдут шпиону.'
        : 'Тайное голосование отключено в настройках — вычисляйте и выгоняйте крота устно.';
    }
  }

  function enterDiscussionScreen() {
    updateDiscussVoteButtonUI();
    updateFirstAskerUI();
    startDiscussTimer();
    goScreen('screen-discuss');
  }

  function setFirstAsker(idx) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.round.firstAskerIndex = idx;
    updateFirstAskerUI();
  }

  function updateFirstAskerUI() {
    const st = global.state;
    const el = document.getElementById('first-asker-name');
    if (el && st.players[st.round.firstAskerIndex]) {
      el.textContent = st.players[st.round.firstAskerIndex].name;
    }
    const box = document.getElementById('discuss-tabletop-coasters');
    if (box) {
      const colors = global.LANE_COLORS || ['#45c7b5', '#e5b869'];
      let html = '';
      for (let i = 0; i < st.playerCount; i++) {
        const p = st.players[i];
        const color = colors[i % colors.length];
        const isAsker = i === st.round.firstAskerIndex;
        const initials = p.name.slice(0, 2).toUpperCase();
        html += '<button type="button" class="coaster-chip' + (isAsker ? ' is-asker' : '') + '" style="--coaster-color:' + color + ';" onclick="setFirstAsker(' + i + ')">' +
          (isAsker ? '<span class="coaster-asker-dot">1-й</span>' : '') +
          '<div class="coaster-disc">' + escapeHtml(initials) + '</div>' +
          '<div class="coaster-name">' + escapeHtml(p.name) + '</div>' +
          '</button>';
      }
      box.innerHTML = html;
    }
  }

  function rerollFirstAsker() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;
    if (st.playerCount > 1) {
      let next = Math.floor(Math.random() * st.playerCount);
      if (next === st.round.firstAskerIndex) next = (next + 1) % st.playerCount;
      st.round.firstAskerIndex = next;
    }
    updateFirstAskerUI();
  }

  function openRoundWordsModal() {
    const showNum = global.state.settings.showWordNumber && global.state.mode !== 'custom';
    document.getElementById('round-words-grid').innerHTML = global.state.round.pool.map(function (w, idx) {
      const prefix = showNum ? ((idx + 1) + '. ') : '';
      return '<div class="db-word-item">' + prefix + escapeHtml(w) + '</div>';
    }).join('');
    openModal('modal-round-words');
  }

  /* Голосование */
  function startSecretVote() {
    if (!global.state.settings.voting) return;
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;
    if (st.playerCount < 3) {
      showAppDialog({
        title: 'Нужно 3+ игрока',
        message: 'Тайное голосование доступно от 3 агентов. При 2 игроках завершите раунд кнопкой «Угадать слово / Завершить».'
      });
      return;
    }
    st.voting = { voterIndex: 0, selectedCandidate: null, votes: {} };
    showPassPhoneScreen(st.players[0].name, 'Тайное голосование.', function () {
      renderVoteScreen();
      goScreen('screen-vote');
    });
  }

  function renderVoteScreen() {
    const st = global.state;
    const vIdx = st.voting.voterIndex;
    const voter = st.players[vIdx];
    document.getElementById('vote-progress').textContent = 'ГОЛОС: ' + (vIdx + 1) + ' ИЗ ' + st.playerCount;
    document.getElementById('voter-title').textContent = voter.name.toUpperCase() + ', ВАШ ГОЛОС';
    st.voting.selectedCandidate = null;
    const confirmBtn = document.getElementById('vote-confirm-btn');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'ВЫБЕРИТЕ ПОДОЗРЕВАЕМОГО';

    const grid = document.getElementById('vote-candidates-grid');
    grid.innerHTML = '';
    const colors = global.LANE_COLORS || ['#45c7b5', '#e5b869', '#e05252', '#b97bf5'];
    for (let i = 0; i < st.playerCount; i++) {
      if (i === vIdx) continue;
      const btn = document.createElement('button');
      btn.className = 'vote-candidate vote-card-rich';
      const pName = st.players[i].name;
      const initials = pName.slice(0, 2).toUpperCase();
      const col = colors[i % colors.length];
      btn.innerHTML = '<span class="vote-avatar" style="border-color:' + col + ';color:' + col + ';">' + escapeHtml(initials) + '</span>' +
        '<span class="vote-info"><span class="vote-name">' + escapeHtml(pName) + '</span><span class="vote-role-hint">Подозреваемый</span></span>' +
        '<span class="vote-radio"></span>';
      btn.onclick = function () { selectVoteCandidate(i, btn); };
      grid.appendChild(btn);
    }
  }

  function selectVoteCandidate(candidateIdx, btnEl) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.voting.selectedCandidate = candidateIdx;
    document.querySelectorAll('.vote-candidate').forEach(function (b) { b.classList.remove('selected'); });
    btnEl.classList.add('selected');
    const confirmBtn = document.getElementById('vote-confirm-btn');
    confirmBtn.disabled = false;
    confirmBtn.textContent = 'ПОДТВЕРДИТЬ ГОЛОС';
  }

  function submitSingleVote() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;
    const cand = st.voting.selectedCandidate;
    if (cand === null) return;
    st.voting.votes[cand] = (st.voting.votes[cand] || 0) + 1;

    if (st.voting.voterIndex < st.playerCount - 1) {
      st.voting.voterIndex++;
      const nextVoter = st.players[st.voting.voterIndex];
      showPassPhoneScreen(nextVoter.name, 'Тайное голосование.', function () {
        renderVoteScreen();
        goScreen('screen-vote');
      });
    } else {
      tallyVotes();
    }
  }

  function getSpyNamesList() {
    const spies = global.state.round.spyIndices || [global.state.round.spyIndex];
    return spies.filter(function (i) { return i >= 0 && global.state.players[i]; }).map(function (i) {
      return global.state.players[i].name;
    });
  }

  function getSpyNamesText() {
    const spies = global.state.round.spyIndices || [global.state.round.spyIndex];
    if (spies.length === 0) return 'Шпионов не было';
    if (spies.length === global.state.playerCount) return 'Все агенты были шпионами';
    return getSpyNamesList().join(', ');
  }

  function tallyVotes() {
    const st = global.state;
    let maxVotes = 0;
    let leaders = [];
    Object.keys(st.voting.votes).forEach(function (pIdxStr) {
      const pIdx = parseInt(pIdxStr, 10);
      const cnt = st.voting.votes[pIdxStr];
      if (cnt > maxVotes) { maxVotes = cnt; leaders = [pIdx]; }
      else if (cnt === maxVotes) leaders.push(pIdx);
    });

    const isHarsh = st.settings.harshPhrases;
    if (leaders.length !== 1) {
      const msg = global.SPY_PHRASES ? global.SPY_PHRASES.pickOutcomePhrase('voteTie', {}, isHarsh) : 'Ничья! Возвращаемся к обсуждению.';
      showResultModal('neutral', 'НИЧЬЯ!', msg, function () { goScreen('screen-discuss'); });
      return;
    }

    const accusedIdx = leaders[0];
    const accusedName = st.players[accusedIdx].name;
    const spies = st.round.spyIndices || [st.round.spyIndex];
    const s = st.scoring;

    if (spies.length === 0) {
      showResultModal('neutral', 'РАУНД ЗАВЕРШЁН', 'В этом раунде не было ни одного шпиона!', function () { openFinalRevealOnly(); });
      return;
    }
    if (spies.length >= st.playerCount) {
      showResultModal('neutral', 'ВСЕ БЫЛИ ШПИОНАМИ!', 'В этом раунде все агенты оказались шпионами (' + accusedName + ' тоже шпион).', function () { openFinalRevealOnly(); });
      return;
    }

    if (spies.indexOf(accusedIdx) !== -1) {
      const pts = st.mode === 'custom' ? s.customVoteCaught : s.voteSpyCaught;
      if (!st.round.pointsAwarded) {
        st.round.pointsAwarded = true;
        for (let i = 0; i < st.playerCount; i++) {
          if (spies.indexOf(i) === -1) st.players[i].score += pts;
        }
        recordRoundStats(false);
        global.saveAllAppSettings();
      }
      if (global.AudioEngine) global.AudioEngine.play('win');
      const msg = global.SPY_PHRASES
        ? global.SPY_PHRASES.pickOutcomePhrase('voteCaught', { spy: accusedName, pts: pts, word: st.round.secret }, isHarsh)
        : ('Выгнали шпиона ' + accusedName + '! Мирным +' + pts + ' б.');
      showResultModal('win', 'ШПИОН РАСКРЫТ!', msg, function () { openFinalRevealOnly(); });
    } else {
      const pts = st.mode === 'custom' ? s.customVoteWrong : s.voteWrongPerson;
      if (!st.round.pointsAwarded) {
        st.round.pointsAwarded = true;
        spies.forEach(function (i) { if (st.players[i]) st.players[i].score += pts; });
        recordRoundStats(true);
        global.saveAllAppSettings();
      }
      if (global.AudioEngine) global.AudioEngine.play('lose');
      const spyNames = getSpyNamesList();
      const msg = global.SPY_PHRASES
        ? global.SPY_PHRASES.pickOutcomePhrase('voteWrong', { accused: accusedName, spy: spyNames.join(', '), pts: pts, word: st.round.secret }, isHarsh)
        : ('Выгнали мирного (' + accusedName + '). Победа шпиона (+' + pts + ' б.)!');
      showResultModal('lose', 'ОШИБКА ОТДЕЛА!', msg, function () { openFinalRevealOnly(); });
    }
  }

  /* Угадывание слова шпионом + живой поиск + подсказки */
  function openSpyGuessScreen() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;

    const s = st.scoring;

    const againGuessBtn = document.getElementById('btn-play-again');
    if (againGuessBtn) {
      againGuessBtn.textContent = st.mode === 'custom' ? 'ЕЩЁ РАЗ (ЗА РЕКЛАМУ)' : 'ИГРАТЬ СНОВА';
    }

    if (st.mode === 'custom') {
      const spies = st.round.spyIndices || [];
      if (spies.length === 0) {
        showResultModal('neutral', 'РАУНД ЗАВЕРШЁН', 'В этом раунде не было ни одного шпиона!', function () { openFinalRevealOnly(); });
        return;
      }
      document.getElementById('reveal-spy-name').textContent = getSpyNamesText();
      document.getElementById('spy-guess-section').style.display = 'none';
      document.getElementById('final-secret-card').style.display = 'none';
      const customStakesEl = document.getElementById('custom-stakes-text');
      if (customStakesEl) {
        customStakesEl.innerHTML = 'Угадали: <strong>+' + s.customSpyWin + ' б.</strong> · Ошибка: мирным <strong>+' + s.customCivWin + ' б.</strong>';
      }
      document.getElementById('custom-guess-controls').style.display = 'flex';
      goScreen('screen-reveal');
      return;
    }

    document.getElementById('custom-guess-controls').style.display = 'none';
    const isLoc = st.mode === 'locations';
    document.getElementById('reveal-spy-name').textContent = getSpyNamesText();
    document.getElementById('spy-guess-section').style.display = 'flex';
    document.getElementById('final-secret-card').style.display = 'none';
    document.getElementById('guess-prompt-label').textContent = isLoc ? 'ВЫБЕРИТЕ ЛОКАЦИЮ' : 'ВЫБЕРИТЕ СЛОВО';
    document.getElementById('letter-jump-input').value = '';

    updateGuessStakesUI(null);
    const halfEl = document.getElementById('hint-half-stakes');
    const h5El = document.getElementById('hint-5-stakes');
    const h3El = document.getElementById('hint-3-stakes');
    if (halfEl) halfEl.textContent = '+' + s.hintHalfSpyWin + ' / +' + s.hintHalfCivWin;
    if (h5El) h5El.textContent = '+' + s.hint5SpyWin + ' / +' + s.hint5CivWin;
    if (h3El) h3El.textContent = '+' + s.hint3SpyWin + ' / +' + s.hint3CivWin;

    ['hint-half', 'hint-5', 'hint-3'].forEach(function (id) {
      const b = document.getElementById(id);
      b.disabled = false;
      b.classList.remove('used');
    });

    const listEl = document.getElementById('guess-words-list');
    listEl.innerHTML = st.round.pool.map(function (word, idx) {
      const num = String(idx + 1).padStart(2, '0');
      return '<button class="guess-word-card" data-word="' + escapeHtml(word.toLowerCase()) + '" data-num="' + (idx + 1) + '" onclick="evaluateSpyGuess(\'' + word.replace(/'/g, "\\'") + '\')"><span>' + num + ' ·</span> ' + escapeHtml(word) + '</button>';
    }).join('');
    goScreen('screen-reveal');
  }

  function updateGuessStakesUI(hintType) {
    const st = global.state;
    const s = st.scoring;
    const isLoc = st.mode === 'locations';
    let label = 'БЕЗ ПОДСКАЗКИ';
    let spyPts = isLoc ? s.locSpyWin : s[st.difficulty + 'SpyWin'];
    let civPts = isLoc ? s.locCivWin : s[st.difficulty + 'CivWin'];

    if (hintType === 'half') {
      label = 'ПОДСКАЗКА · ПОЛОВИНА';
      spyPts = s.hintHalfSpyWin;
      civPts = s.hintHalfCivWin;
    } else if (hintType === '5') {
      label = 'ПОДСКАЗКА · 5 СЛОВ';
      spyPts = s.hint5SpyWin;
      civPts = s.hint5CivWin;
    } else if (hintType === '3') {
      label = 'ПОДСКАЗКА · 3 СЛОВА';
      spyPts = s.hint3SpyWin;
      civPts = s.hint3CivWin;
    }

    const bar = document.getElementById('guess-stakes-bar');
    const modeEl = document.getElementById('guess-stakes-mode');
    const textEl = document.getElementById('guess-stakes-text');
    if (bar) bar.classList.toggle('is-hinted', !!hintType);
    if (modeEl) modeEl.textContent = label;
    if (textEl) {
      textEl.innerHTML = 'Шпион <strong>+' + spyPts + ' б.</strong> · Промах: мирным <strong>+' + civPts + ' б.</strong>';
    }
  }

  function filterGuessWords(query) {
    const q = (query || '').trim().toLowerCase();
    const cards = document.querySelectorAll('#guess-words-list .guess-word-card');
    cards.forEach(function (card) {
      const w = card.dataset.word || '';
      const num = card.dataset.num || '';
      const match = !q || w.indexOf(q) !== -1 || num.indexOf(q) !== -1;
      card.style.display = match ? '' : 'none';
    });
  }

  function clearGuessSearch() {
    const inp = document.getElementById('letter-jump-input');
    if (inp) {
      inp.value = '';
      filterGuessWords('');
      inp.focus();
    }
  }

  function useSpyHint(type) {
    const st = global.state;
    if (st.round.usedHint) return;
    if (global.AudioEngine) global.AudioEngine.play('click');
    st.round.usedHint = type;
    updateGuessStakesUI(type);

    ['hint-half', 'hint-5', 'hint-3'].forEach(function (id) {
      const btn = document.getElementById(id);
      if (id === 'hint-' + type) btn.classList.add('used');
      else btn.disabled = true;
    });

    const secret = st.round.secret;
    const others = shuffleArray(st.round.pool.filter(function (w) { return w !== secret; }));
    const count = type === 'half'
      ? Math.max(2, Math.ceil(st.round.pool.length / 2))
      : type === '5'
        ? Math.min(5, st.round.pool.length)
        : Math.min(3, st.round.pool.length);

    const subset = [secret].concat(others.slice(0, count - 1));
    const subsetLower = subset.map(function (w) { return w.toLowerCase(); });

    // Сбрасываем фильтр поиска, чтобы все слова (включая зачёркнутые) были видны в списке
    const searchInp = document.getElementById('letter-jump-input');
    if (searchInp && searchInp.value) {
      searchInp.value = '';
      filterGuessWords('');
    }

    // Зачёркиваем случайные лишние слова прямо в списке
    const cards = document.querySelectorAll('#guess-words-list .guess-word-card');
    cards.forEach(function (card) {
      const w = card.dataset.word || '';
      if (subsetLower.indexOf(w) === -1) {
        card.classList.add('eliminated');
        card.disabled = true;
      }
    });
  }

  function evaluateSpyGuess(chosenWord) {
    const st = global.state;
    const isCorrect = chosenWord === st.round.secret;
    const hint = st.round.usedHint;
    const isLoc = st.mode === 'locations';
    const s = st.scoring;
    let spyPts = 0;
    let civPts = 0;

    if (hint === null) {
      spyPts = isLoc ? s.locSpyWin : s[st.difficulty + 'SpyWin'];
      civPts = isLoc ? s.locCivWin : s[st.difficulty + 'CivWin'];
    } else if (hint === 'half') {
      spyPts = s.hintHalfSpyWin;
      civPts = s.hintHalfCivWin;
    } else if (hint === '5') {
      spyPts = s.hint5SpyWin;
      civPts = s.hint5CivWin;
    } else {
      spyPts = s.hint3SpyWin;
      civPts = s.hint3CivWin;
    }

    const hintKey = hint === null ? 'none' : hint;
    const isHarsh = st.settings.harshPhrases;
    const spyName = getSpyNamesText();

    if (isCorrect) {
      if (!st.round.pointsAwarded) {
        st.round.pointsAwarded = true;
        (st.round.spyIndices || [st.round.spyIndex]).forEach(function (i) {
          if (st.players[i]) st.players[i].score += spyPts;
        });
        recordRoundStats(true);
        global.saveAllAppSettings();
      }
      if (global.AudioEngine) global.AudioEngine.play('win');
      const msg = global.SPY_PHRASES
        ? global.SPY_PHRASES.pickOutcomePhrase('spyWin_' + hintKey, { spy: spyName, word: st.round.secret, pts: spyPts }, isHarsh)
        : ('Шпион угадал слово «' + st.round.secret + '» (+' + spyPts + ' б.)!');
      showResultModal('win', 'ПОБЕДА ШПИОНА!', msg, function () { openFinalRevealOnly(); });
    } else {
      if (!st.round.pointsAwarded) {
        st.round.pointsAwarded = true;
        const spies = st.round.spyIndices || [st.round.spyIndex];
        for (let i = 0; i < st.playerCount; i++) {
          if (spies.indexOf(i) === -1) st.players[i].score += civPts;
        }
        recordRoundStats(false);
        global.saveAllAppSettings();
      }
      if (global.AudioEngine) global.AudioEngine.play('lose');
      const msg = global.SPY_PHRASES
        ? global.SPY_PHRASES.pickOutcomePhrase('spyLose_' + hintKey, { spy: spyName, word: st.round.secret, pts: civPts }, isHarsh)
        : ('Ошибка! Правильный ответ: ' + st.round.secret + '. Мирным +' + civPts + ' б.');
      showResultModal('lose', 'ПОРАЖЕНИЕ ШПИОНА!', msg, function () { openFinalRevealOnly(); });
    }
  }

  function resolveCustomGuess(isCorrect) {
    const st = global.state;
    const spies = st.round.spyIndices || [];
    const s = st.scoring;
    document.getElementById('custom-guess-controls').style.display = 'none';
    const isHarsh = st.settings.harshPhrases;
    const spyNames = getSpyNamesText();

    if (isCorrect) {
      if (!st.round.pointsAwarded) {
        st.round.pointsAwarded = true;
        spies.forEach(function (i) { if (st.players[i]) st.players[i].score += s.customSpyWin; });
        recordRoundStats(true);
        global.saveAllAppSettings();
      }
      if (global.AudioEngine) global.AudioEngine.play('win');
      const msg = global.SPY_PHRASES
        ? global.SPY_PHRASES.pickOutcomePhrase('spyWin_none', { spy: spyNames, word: st.round.secret, pts: s.customSpyWin }, isHarsh)
        : ('Шпионы (' + spyNames + ') угадали (+' + s.customSpyWin + ' б.)!');
      showResultModal('win', 'ПОБЕДА ШПИОНОВ!', msg, function () { openFinalRevealOnly(); });
    } else {
      if (!st.round.pointsAwarded) {
        st.round.pointsAwarded = true;
        for (let i = 0; i < st.playerCount; i++) {
          if (spies.indexOf(i) === -1) st.players[i].score += s.customCivWin;
        }
        recordRoundStats(false);
        global.saveAllAppSettings();
      }
      if (global.AudioEngine) global.AudioEngine.play('lose');
      const msg = global.SPY_PHRASES
        ? global.SPY_PHRASES.pickOutcomePhrase('spyLose_none', { spy: spyNames, word: st.round.secret, pts: s.customCivWin }, isHarsh)
        : ('Шпионы ошиблись! Слово: ' + st.round.secret + '. Мирным +' + s.customCivWin + ' б.');
      showResultModal('lose', 'ПОРАЖЕНИЕ ШПИОНОВ!', msg, function () { openFinalRevealOnly(); });
    }
  }

  function openFinalRevealOnly() {
    const st = global.state;
    if (boardAutoTimer) {
      clearTimeout(boardAutoTimer);
      boardAutoTimer = null;
    }
    if (boardAutoInnerTimer) {
      clearTimeout(boardAutoInnerTimer);
      boardAutoInnerTimer = null;
    }

    document.getElementById('custom-guess-controls').style.display = 'none';
    document.getElementById('reveal-spy-name').textContent = getSpyNamesText();
    document.getElementById('spy-guess-section').style.display = 'none';
    document.getElementById('final-secret-card').style.display = 'flex';
    document.getElementById('final-secret-label').textContent = st.mode === 'locations' ? 'СЕКРЕТНАЯ ЛОКАЦИЯ' : 'ЗАГАДАННОЕ СЛОВО';
    document.getElementById('final-secret-value').textContent = st.round.secret;
    const againBtn = document.getElementById('btn-play-again');
    if (againBtn) {
      againBtn.textContent = st.mode === 'custom' ? 'ЕЩЁ РАЗ (ЗА РЕКЛАМУ)' : 'ИГРАТЬ СНОВА';
    }
    goScreen('screen-reveal');

    const target = st.settings.targetScore;
    const activePlayers = st.players.slice(0, st.playerCount);

    if (!st.settings.showBoard) {
      if (st.settings.showScore === false) return;
      if (target > 0) {
        const winners = activePlayers.filter(function (p) { return p.score >= target; });
        if (winners.length > 0 && global.showChampionVictoryScreen) {
          setTimeout(function () { global.showChampionVictoryScreen(winners, target); }, 1800);
        }
      }
      return;
    }

    const startScores = (st.roundStartScores && st.roundStartScores.length === activePlayers.length)
      ? st.roundStartScores
      : activePlayers.map(function () { return 0; });

    const hasGain = activePlayers.some(function (p, i) { return p.score > startScores[i]; });
    if (!hasGain) return;

    const fill = document.getElementById('reveal-auto-fill');
    if (fill) {
      fill.style.transition = 'none';
      fill.style.width = '0%';
      requestAnimationFrame(function () {
        fill.style.transition = 'width 1.6s linear';
        fill.style.width = '100%';
      });
    }

    boardAutoTimer = setTimeout(function () {
      const revScreen = document.getElementById('screen-reveal');
      if (revScreen) revScreen.classList.add('blur-out');
      boardAutoInnerTimer = setTimeout(function () {
        boardAutoInnerTimer = null;
        if (global.state.currentScreen === 'screen-reveal') {
          global.openGameBoard(true);
        }
        if (revScreen) revScreen.classList.remove('blur-out');
      }, 350);
    }, 1650);
  }

  /* Счёт с ручной корректировкой (+1 / -1) */
  function openScoreModal() {
    const st = global.state;
    const target = st.settings.targetScore;
    document.getElementById('score-target-subtitle').textContent = target > 0 ? ('Цель игры: ' + target + ' баллов') : 'Цель игры: Без лимита';
    renderScoreList();
    openModal('modal-score');
    if (typeof maybeShowScreenTour === 'function') maybeShowScreenTour('modal-score');
  }

  function renderScoreList() {
    const st = global.state;
    document.getElementById('score-list-container').innerHTML = st.players.slice(0, st.playerCount).map(function (p, idx) {
      return '<div class="score-item">' +
        '<span>' + escapeHtml(p.name) + '</span>' +
        '<div class="mini-counter" style="gap:6px;">' +
        '<button class="mini-btn" style="width:30px;height:30px;font-size:16px;" onclick="adjustPlayerScore(' + idx + ', -1)">−</button>' +
        '<span class="score-val-badge" id="player-score-' + idx + '">' + p.score + ' Б.</span>' +
        '<button class="mini-btn" style="width:30px;height:30px;font-size:16px;" onclick="adjustPlayerScore(' + idx + ', 1)">+</button>' +
        '</div></div>';
    }).join('');
  }

  function adjustPlayerScore(idx, delta) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const p = global.state.players[idx];
    if (!p) return;
    p.score = Math.max(0, p.score + delta);
    const el = document.getElementById('player-score-' + idx);
    if (el) el.textContent = p.score + ' Б.';
    global.saveAllAppSettings();
  }

  /* Редактор правил баллов */
  function openScoringEditor() {
    renderScoringEditor();
    openModal('modal-scoring');
  }

  function renderScoringEditor() {
    const groups = [
      {
        title: 'Без подсказок',
        items: [
          ['locSpyWin', 'Локации: Шпион угадал'], ['locCivWin', 'Локации: Ошибка (мирным)'],
          ['easySpyWin', 'Лёгкие: Шпион угадал'], ['easyCivWin', 'Лёгкие: Ошибка (мирным)'],
          ['mediumSpyWin', 'Средние: Шпион угадал'], ['mediumCivWin', 'Средние: Ошибка (мирным)'],
          ['hardSpyWin', 'Хардкор: Шпион угадал'], ['hardCivWin', 'Хардкор: Ошибка (мирным)']
        ]
      },
      {
        title: 'Подсказки шпиона',
        items: [
          ['hintHalfSpyWin', 'Половина: Угадал'], ['hintHalfCivWin', 'Половина: Ошибка'],
          ['hint5SpyWin', '5 слов: Угадал'], ['hint5CivWin', '5 слов: Ошибка'],
          ['hint3SpyWin', '3 слова: Угадал'], ['hint3CivWin', '3 слова: Ошибка']
        ]
      },
      {
        title: 'Голосование и Свой режим',
        items: [
          ['voteSpyCaught', 'Выгнали шпиона (мирным)'], ['voteWrongPerson', 'Выгнали мирного (шпиону)'],
          ['customSpyWin', 'Свой: Шпионы угадали'], ['customCivWin', 'Свой: Ошибка (мирным)'],
          ['customVoteCaught', 'Свой голос.: Поймали'], ['customVoteWrong', 'Свой голос.: Ошибка']
        ]
      }
    ];

    document.getElementById('scoring-editor-list').innerHTML = groups.map(function (g) {
      return '<div style="margin-bottom:12px;">' +
        '<div style="font-size:11px;color:var(--teal);font-weight:800;text-transform:uppercase;margin-bottom:6px;">' + g.title + '</div>' +
        g.items.map(function (pair) {
          const k = pair[0];
          const l = pair[1];
          return '<div class="score-item" style="padding:8px 10px;margin-bottom:6px;">' +
            '<span style="font-size:13px;">' + l + '</span>' +
            '<div class="mini-counter" style="gap:8px;">' +
            '<button class="mini-btn" style="width:28px;height:28px;" onclick="adjustScoreRule(\'' + k + '\', -1)">−</button>' +
            '<span id="rule-val-' + k + '" style="min-width:20px;text-align:center;color:var(--gold);">' + global.state.scoring[k] + '</span>' +
            '<button class="mini-btn" style="width:28px;height:28px;" onclick="adjustScoreRule(\'' + k + '\', 1)">+</button>' +
            '</div></div>';
        }).join('') +
        '</div>';
    }).join('');
  }

  function adjustScoreRule(k, d) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.scoring[k] = Math.max(0, (global.state.scoring[k] || 0) + d);
    const el = document.getElementById('rule-val-' + k);
    if (el) el.textContent = global.state.scoring[k];
    global.saveCustomScoring();
  }

  function resetScoringDefaults() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.resetCustomScoring();
    renderScoringEditor();
  }

  /* Модалка результата раунда */
  function showResultModal(type, title, text, onClose) {
    if (type === 'win') setMood('win');
    else if (type === 'lose') setMood('lose');
    else setMood(null);

    document.getElementById('result-modal-box').className = 'modal-box result-card ' + type;
    document.getElementById('result-modal-title').textContent = title;
    document.getElementById('result-modal-text').textContent = text;
    global.state.round.afterResultAction = onClose;
    document.getElementById('modal-result').classList.add('active');
  }

  function closeResultModal() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    setMood(null);
    document.getElementById('modal-result').classList.remove('active');
    if (typeof global.state.round.afterResultAction === 'function') {
      const fn = global.state.round.afterResultAction;
      global.state.round.afterResultAction = null;
      fn();
    }
  }

  /* Инициализация */
  function initApp() {
    global.loadAllAppSettings();
    applyTheme(global.state.settings.theme);
    syncSettingsUI();
    initDossierInteractions();
    initBackButtonInterception();

    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }

  document.addEventListener('DOMContentLoaded', initApp);

  /* Экспорт в window для обработчиков */
  global.cycleHomeBrief = cycleHomeBrief;
  global.goScreen = goScreen;
  global.openModal = openModal;
  global.closeModal = closeModal;
  global.closeAppDialog = closeAppDialog;
  global.toggleSetting = toggleSetting;
  global.changeTargetScore = changeTargetScore;
  global.resetAllScores = resetAllScores;
  global.factoryReset = factoryReset;
  global.changePlayerCount = changePlayerCount;
  global.updatePlayerName = updatePlayerName;
  global.resetPlayerNames = resetPlayerNames;
  global.proceedToModes = proceedToModes;
  global.handleBackFromModes = handleBackFromModes;
  global.selectGameMode = selectGameMode;
  global.selectDifficulty = selectDifficulty;
  global.selectCategory = selectCategory;
  global.openMixedModal = openMixedModal;
  global.updateMixedSlider = updateMixedSlider;
  global.randomizeMixedSliders = randomizeMixedSliders;
  global.saveMixedSelection = saveMixedSelection;
  global.changeCustomPlayers = changeCustomPlayers;
  global.changeCustomSpies = changeCustomSpies;
  global.toggleCustomWordVisibility = toggleCustomWordVisibility;
  global.renderDbWords = renderDbWords;
  global.startRound = startRound;
  global.confirmPassPhone = confirmPassPhone;
  global.nextDealPlayer = nextDealPlayer;
  global.confirmAbortRound = confirmAbortRound;
  global.focusPlayerInput = focusPlayerInput;
  global.setFirstAsker = setFirstAsker;
  global.rerollFirstAsker = rerollFirstAsker;
  global.openRoundWordsModal = openRoundWordsModal;
  global.startSecretVote = startSecretVote;
  global.submitSingleVote = submitSingleVote;
  global.openSpyGuessScreen = openSpyGuessScreen;
  global.filterGuessWords = filterGuessWords;
  global.clearGuessSearch = clearGuessSearch;
  global.useSpyHint = useSpyHint;
  global.evaluateSpyGuess = evaluateSpyGuess;
  global.resolveCustomGuess = resolveCustomGuess;
  global.openScoreModal = openScoreModal;
  global.adjustPlayerScore = adjustPlayerScore;
  global.openScoringEditor = openScoringEditor;
  global.adjustScoreRule = adjustScoreRule;
  global.resetScoringDefaults = resetScoringDefaults;
  global.closeResultModal = closeResultModal;

  let scbAdTimer = null;
  function openScbAdGateModal() {
    const timerEl = document.getElementById('scb-ad-gate-timer');
    const btn = document.getElementById('scb-ad-gate-btn');
    if (scbAdTimer) clearInterval(scbAdTimer);
    let left = 3;
    if (timerEl) timerEl.textContent = left;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Реклама (' + left + 'с)…';
    }
    openModal('modal-ad-gate');
    scbAdTimer = setInterval(function () {
      left--;
      if (timerEl) timerEl.textContent = Math.max(0, left);
      if (left <= 0) {
        clearInterval(scbAdTimer);
        scbAdTimer = null;
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Смотреть и начать →';
        }
      } else if (btn) {
        btn.textContent = 'Реклама (' + left + 'с)…';
      }
    }, 1000);
  }

  function confirmScbAdGate() {
    closeModal('modal-ad-gate');
    global.state._adGateCleared = true;
    startRound();
  }

  function openPlaceholderSetting(title, body) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    showAppDialog({ title: title, message: body });
  }

  function runScbSplash() {
    const splash = document.getElementById('scb-splash');
    const fill = document.getElementById('scb-splash-fill');
    const status = document.getElementById('scb-splash-status');
    if (!splash) return;
    setTimeout(function () {
      if (fill) fill.style.width = '45%';
      if (status) status.textContent = 'Сверка перечня слов…';
    }, 260);
    setTimeout(function () {
      if (fill) fill.style.width = '88%';
      if (status) status.textContent = 'Настройка кофейни…';
    }, 950);
    setTimeout(function () {
      if (fill) fill.style.width = '100%';
      if (status) status.textContent = 'Готово';
    }, 1450);
    setTimeout(function () {
      splash.classList.add('is-done');
      startOnboardingIfNeeded();
    }, 1780);
  }


  const SCB_ONB_KEY = 'scb_onboarded_v1';
  let scbOnbSlide = 0;

  function renderOnbSlide() {
    const slides = document.querySelectorAll('#scb-onb-body .scb-onb-slide');
    const dots = document.querySelectorAll('#scb-onb-dots span');
    slides.forEach(function (s, idx) { s.classList.toggle('active', idx === scbOnbSlide); });
    dots.forEach(function (d, idx) { d.classList.toggle('active', idx === scbOnbSlide); });
    const pVal = document.getElementById('onb-players-val');
    if (pVal) pVal.textContent = global.state.playerCount;
  }

  function startOnboardingIfNeeded() {
    try {
      if (localStorage.getItem(SCB_ONB_KEY) === '1') return;
    } catch (e) {}
    scbOnbSlide = 0;
    renderOnbSlide();
    const ov = document.getElementById('scb-onboarding');
    if (ov) ov.classList.add('open');
  }

  function replayOnboarding() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    closeModal('modal-settings');
    scbOnbSlide = 0;
    renderOnbSlide();
    const ov = document.getElementById('scb-onboarding');
    if (ov) ov.classList.add('open');
  }

  function onbNext() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    if (scbOnbSlide < 5) {
      scbOnbSlide++;
      renderOnbSlide();
    } else {
      finishOnboarding();
    }
  }

  function onbChangePlayers(delta) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const st = global.state;
    st.playerCount = Math.max(3, Math.min(12, st.playerCount + delta));
    while (st.players.length < st.playerCount) {
      st.players.push({ name: 'Агент ' + (st.players.length + 1), score: 0 });
    }
    const pVal = document.getElementById('onb-players-val');
    if (pVal) pVal.textContent = st.playerCount;
    if (typeof renderPlayerInputs === 'function') renderPlayerInputs();
    if (typeof renderPlayersCoasters === 'function') renderPlayersCoasters();
    updateHomeMatchStrip();
    global.saveAllAppSettings();
  }

  function onbSetChoice(key, val) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    global.state.settings[key] = val;
    if (key === 'showBoard' && val && global.state.settings.targetScore === 0) {
      global.state.settings.targetScore = 6;
    }
    syncSettingsUI();
    global.saveAllAppSettings();
    onbNext();
  }

  function finishOnboarding(skipTour) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    try { localStorage.setItem(SCB_ONB_KEY, '1'); } catch (e) {}
    const ov = document.getElementById('scb-onboarding');
    if (ov) ov.classList.remove('open');
    syncSettingsUI();
    global.saveAllAppSettings();
    if (!skipTour) {
      goScreen('screen-home');
      setTimeout(startHomeTour, 260);
    }
  }

  const HOME_TOUR_STEPS = [
    {
      sel: '.lounge-play-btn',
      title: 'Начинаем мою проверку',
      desc: 'Слушай сюда, отдел: жмёшь сюда — собираешь коллег за стол, выбираешь формат и начинаете экзамен. Не тяните время!'
    },
    {
      sel: '[onclick="openModal(\'modal-db\')"]',
      title: 'База слов для проверки',
      desc: 'Тут все 960 слов и 50 локаций, по которым я буду вас гонять. Можете подглядеть заранее — я не против, всё равно перепутаете.'
    },
    {
      sel: '[onclick="openModal(\'modal-settings\')"]',
      title: 'Условия экзамена',
      desc: 'Здесь настраиваются баллы, лимит победы, подсказки и жёсткость правил. Хотите послабление — крутите здесь, но я всё вижу.'
    },
    {
      sel: '#home-folder-brief',
      title: 'Мои заметки на полях',
      desc: 'Тыкай под вывеской, если хочешь услышать ещё пару моих советов, как не провалить проверку за пять минут.'
    },
    {
      sel: '.lounge-topbar > div',
      title: 'Повторный инструктаж и свет',
      desc: 'Забыли, что делать — жмите «Гид», я проведу перекличку заново. Рядом тема кофейни: тёмный Эспрессо или светлый Латте.'
    }
  ];
  const SCREEN_TOUR_STEPS = {
    'screen-players': [
      {
        sel: '.counter-card',
        title: 'Перекличка состава',
        desc: 'На проверку принимаю от 3 до 12 сотрудников. Жмите плюс или минус — втроём тоже тестирую, там вообще никому не спрятаться.'
      },
      {
        sel: '#players-tabletop-coasters',
        title: 'Кто за моим столом?',
        desc: 'Нажмите на подставку или строку ниже и впишите имена. Мне нужно точно знать, кого хвалить, а кого отправлять на пересдачу.'
      }
    ],
    'screen-modes': [
      {
        sel: '#screen-modes .top-actions',
        title: 'Контроль: «Поле» и «Счёт»',
        getDesc: function () {
          const s = global.state.settings;
          const showScore = s.showScore !== false;
          const lim = s.targetScore > 0 ? ('до ' + s.targetScore + ' баллов') : 'без лимита (0)';
          if (s.showBoard && showScore) {
            return 'Сверху «Поле» (ваш маршрут ' + lim + ') и «Счёт» (табель баллов). В «Настройках» можно поменять, до скольки баллов длится проверка — если поставить 0, игра пойдёт без лимита.';
          }
          if (s.showBoard && !showScore) {
            return 'Сверху кнопка «Поле» (ваш маршрут ' + lim + '). Табель «Счёт» сейчас отключён — при желании вернёте его в «Настройках».';
          }
          return 'Сейчас «Поле» отключено, но «Счёт» под рукой. В «Настройках» можно снова включить «Поле», отключить сам счёт или поменять лимит баллов (0 — без лимита).';
        }
      },
      {
        sel: '.mode-switch',
        title: 'Формат испытания',
        desc: '«Локации» — 50 мест с ролями, «Классика» — 960 слов по темам, «Свой» — придумываете слово сами. Выбирайте, на чём вас проверять!'
      },
      {
        sel: '[onclick="startRound()"]',
        title: 'Начинаем раздачу',
        desc: 'Выбрали тему, сложность и число кротов — жмите сюда. Сейчас я сам распределю, кто сегодня свой, а кто проверяющий крот.'
      }
    ],
    'screen-pass': [
      {
        sel: '.pass-box',
        title: 'Передача досье пофамильно',
        desc: 'Отдайте телефон именно тому сотруднику, чьё имя на конверте! Остальные отвернулись — за подглядывание сразу незачёт.'
      }
    ],
    'screen-deal': [
      {
        sel: '#dossier-card',
        title: 'Твоё задание на раунд',
        getDesc: function () {
          return global.state && global.state.settings && global.state.settings.revealMode === 'hold'
            ? 'Удерживай карту пальцем, чтобы увидеть пароль или роль крота. Отпустил — она сразу закроется, никто не подсмотрит!'
            : 'Коснись карты, чтобы увидеть мой пароль или узнать, что я назначил тебя кротом. Запомнил — коснись ещё раз, скрой и передай телефон.';
        }
      }
    ],
    'screen-discuss': [
      {
        sel: '#discuss-tabletop-coasters',
        title: 'Допрос на моих глазах',
        desc: 'Задавайте вопросы по кругу, смотрите кто начинает. Не мямлите и не сливайте пароль первому встречному!'
      },
      {
        sel: '#discuss-actions-wrap',
        title: 'Вердикт или рывок крота',
        desc: 'Поняли, кого я подсадил кротом — жмите «Тайное голосование». А если крот сам раскусил пароль, пусть рискнёт нижней кнопкой.'
      }
    ],
    'screen-vote': [
      {
        sel: '#vote-candidates-grid',
        title: 'Сдаём подозреваемого тайно',
        desc: 'Выбирай того, кто ведёт себя подозрительно, и подтверждай голос. Ошибётесь с мирным коллегой — я отдам очки кроту!'
      }
    ],
    'screen-reveal': [
      {
        sel: '.traitor-header',
        title: 'Проверка вскрыта',
        desc: 'Вот кого я сегодня назначил кротом. Посмотрите друг другу в глаза и запомните, как он вам врал!'
      },
      {
        sel: '.hints-panel',
        title: 'Подсказки за счёт ставки',
        desc: 'Когда крот сам вскрылся и угадывает слово, он может урезать список кнопками здесь — но каждая поблажка снизит его баллы и подарит очки остальным.'
      },
      {
        sel: '#screen-reveal [onclick="startRound()"]',
        title: 'Следующий заход',
        desc: 'Разбор окончен. Жмите «Играть снова», чтобы я раздал новые роли, или вернитесь к выбору режима.'
      }
    ],
    'modal-board': [
      {
        sel: '#board-canvas-wrap',
        title: 'Маршрут моей проверки',
        getDesc: function () {
          const t = global.state.settings.targetScore;
          return t > 0
            ? 'Кто первым дотащит фишку до ' + t + ' баллов — сдал мою проверку на отлично! Лимит меняется в «Настройках» (0 — игра без финиша).'
            : 'Сейчас лимит в настройках равен 0 — проверяю вас до победного конца без ограничений. В «Настройках» можно задать цель по баллам.';
        }
      }
    ],
    'modal-score': [
      {
        sel: '#score-list-container',
        title: 'Табель баллов и ручная правка',
        desc: 'Тут ваши баллы за проверку. Кнопками «−» и «+» можно вручную поправить очки при случайной ошибке, а награды за действия в раунде меняются в «Настройках».'
      }
    ]
  };

  let tourIdx = 0;
  let tourMode = 'home';
  let activeTourSteps = HOME_TOUR_STEPS;
  let scbGuidedTourActive = false;
  let tourSeenScreens = {};
  let screenTourTimer = null;

  function startHomeTour() {
    scbGuidedTourActive = true;
    tourSeenScreens = {};
    tourMode = 'home';
    activeTourSteps = HOME_TOUR_STEPS;
    tourIdx = 0;
    const ov = document.getElementById('scb-tour-overlay');
    if (!ov) return;
    ov.classList.add('open');
    renderTourStep();
  }

  function maybeShowScreenTour(screenId) {
    if (!scbGuidedTourActive) return;
    const rawSteps = SCREEN_TOUR_STEPS[screenId];
    if (!rawSteps || tourSeenScreens[screenId]) return;
    tourSeenScreens[screenId] = true;
    if (screenTourTimer) clearTimeout(screenTourTimer);
    screenTourTimer = setTimeout(function () {
      if (!scbGuidedTourActive) return;
      if (screenId !== 'modal-board' && screenId !== 'modal-score' && global.state.currentScreen !== screenId) return;
      const visibleSteps = rawSteps.filter(function (s) {
        const el = document.querySelector(s.sel);
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (!visibleSteps.length) return;
      tourMode = 'screen';
      activeTourSteps = visibleSteps;
      tourIdx = 0;
      const ov = document.getElementById('scb-tour-overlay');
      if (!ov) return;
      ov.classList.add('open');
      renderTourStep();
    }, 320);
  }

  global.maybeShowScreenTour = maybeShowScreenTour;

  function renderTourStep() {
    const step = activeTourSteps[tourIdx];
    if (!step) { dismissTourOverlay(); return; }
    const target = document.querySelector(step.sel);
    const ring = document.getElementById('scb-tour-ring');
    const card = document.getElementById('scb-tour-card');
    const skipBtn = document.querySelector('.scb-tour-skip');
    const kicker = document.getElementById('scb-tour-step');

    if (kicker) {
      kicker.textContent = tourMode === 'home'
        ? 'ШЕФ БЮРО · ' + (tourIdx + 1) + ' / ' + activeTourSteps.length
        : 'ПРИКАЗ ШЕФА' + (activeTourSteps.length > 1 ? ' · ' + (tourIdx + 1) + ' / ' + activeTourSteps.length : '');
    }
    if (skipBtn) {
      skipBtn.textContent = tourMode === 'home' ? 'Пропустить' : 'Отключить гид';
    }
    document.getElementById('scb-tour-title').textContent = step.title;
    document.getElementById('scb-tour-desc').textContent = typeof step.getDesc === 'function' ? step.getDesc() : step.desc;
    document.getElementById('scb-tour-next-btn').textContent =
      tourIdx === activeTourSteps.length - 1
        ? (tourMode === 'home' ? 'Ясно, шеф! Начинаем →' : 'Принято, шеф! →')
        : 'Дальше →';

    if (target && ring && card) {
      let r = target.getBoundingClientRect();
      const vhInit = window.innerHeight || 700;
      if (r.top < 12 || r.bottom > vhInit - 12) {
        try {
          target.scrollIntoView({ block: 'center', behavior: 'auto' });
        } catch (e) {
          target.scrollIntoView(true);
        }
        r = target.getBoundingClientRect();
      }
      const vh = window.innerHeight || 700;
      const vw = window.innerWidth || 380;
      if (r.width > 0 && r.height > 0) {
        const pad = 6;
        const rLeft = Math.max(4, r.left - pad);
        const rTop = Math.max(4, r.top - pad);
        const rWidth = Math.min(vw - rLeft - 4, r.width + pad * 2);
        const rHeight = Math.min(vh - rTop - 4, r.height + pad * 2);
        ring.style.display = '';
        ring.style.left = rLeft + 'px';
        ring.style.top = rTop + 'px';
        ring.style.width = Math.max(24, rWidth) + 'px';
        ring.style.height = Math.max(24, rHeight) + 'px';

        const cardH = card.offsetHeight || 195;
        let desiredTop;
        if (rTop > vh * 0.48) {
          desiredTop = rTop - cardH - 14;
        } else {
          desiredTop = rTop + rHeight + 14;
        }
        const clampedTop = Math.max(16, Math.min(vh - cardH - 16, desiredTop));
        card.style.top = clampedTop + 'px';
      } else {
        ring.style.display = 'none';
        card.style.top = '30%';
      }
    }
  }

  function dismissTourOverlay() {
    const ov = document.getElementById('scb-tour-overlay');
    if (ov) ov.classList.remove('open');
    if (window.scrollY > 0) window.scrollTo(0, 0);
  }

  function nextTourStep() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    tourIdx++;
    if (tourIdx >= activeTourSteps.length) {
      dismissTourOverlay();
    } else {
      renderTourStep();
    }
  }

  function closeHomeTour() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    scbGuidedTourActive = false;
    if (screenTourTimer) {
      clearTimeout(screenTourTimer);
      screenTourTimer = null;
    }
    dismissTourOverlay();
  }

  global.nextTourStep = nextTourStep;
  global.closeHomeTour = closeHomeTour;

  global.onbNext = onbNext;
  global.onbChangePlayers = onbChangePlayers;
  global.onbSetChoice = onbSetChoice;
  global.finishOnboarding = finishOnboarding;
  global.replayOnboarding = replayOnboarding;

  global.confirmScbAdGate = confirmScbAdGate;

  function recordRoundStats(spyWon) {
    const st = global.state;
    if (!st.matchStats) st.matchStats = { rounds: 0, spyPicked: {}, spyWins: {}, civCatches: 0 };
    const ms = st.matchStats;
    ms.rounds = (ms.rounds || 0) + 1;
    if (!spyWon) ms.civCatches = (ms.civCatches || 0) + 1;
    const spies = st.round.spyIndices || [st.round.spyIndex];
    spies.forEach(function (i) {
      if (i >= 0 && st.players[i]) {
        const name = st.players[i].name;
        ms.spyPicked[name] = (ms.spyPicked[name] || 0) + 1;
        if (spyWon) ms.spyWins[name] = (ms.spyWins[name] || 0) + 1;
      }
    });
  }

  function formatTimer(sec) {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function renderDiscussTimer() {
    const bar = document.getElementById('discuss-timer-bar');
    const val = document.getElementById('discuss-timer-val');
    const tgl = document.getElementById('discuss-timer-toggle');
    if (!bar || !val) return;
    const total = global.state.settings.discussTimerSec || 0;
    if (total <= 0) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'flex';
    bar.classList.toggle('is-expired', discussSecondsLeft <= 0);
    val.textContent = discussSecondsLeft <= 0 ? '00:00 · Время!' : formatTimer(discussSecondsLeft);
    if (tgl) tgl.textContent = discussTimerPaused ? 'Старт' : 'Пауза';
  }

  function stopDiscussTimer() {
    if (discussTimerInterval) {
      clearInterval(discussTimerInterval);
      discussTimerInterval = null;
    }
  }

  function startDiscussTimer() {
    stopDiscussTimer();
    const total = global.state.settings.discussTimerSec || 0;
    discussSecondsLeft = total;
    discussTimerPaused = false;
    renderDiscussTimer();
    if (total <= 0) return;
    discussTimerInterval = setInterval(function () {
      if (discussTimerPaused || global.state.currentScreen !== 'screen-discuss') return;
      if (discussSecondsLeft > 0) {
        discussSecondsLeft--;
        renderDiscussTimer();
        if (discussSecondsLeft === 0) {
          if (global.AudioEngine) global.AudioEngine.play('lose');
          if (global.triggerHaptic) global.triggerHaptic([140, 60, 140]);
        }
      }
    }, 1000);
  }

  function toggleDiscussTimer() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    discussTimerPaused = !discussTimerPaused;
    renderDiscussTimer();
  }

  function addDiscussTimerMinute() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    discussSecondsLeft += 60;
    renderDiscussTimer();
  }

  function resetDiscussTimer() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    discussSecondsLeft = global.state.settings.discussTimerSec || 0;
    discussTimerPaused = false;
    renderDiscussTimer();
  }

  function onCustomInputChange() {
    const wEl = document.getElementById('custom-word-input');
    const hEl = document.getElementById('custom-hint-input');
    if (wEl) global.state.custom.word = wEl.value;
    if (hEl) global.state.custom.hint = hEl.value;
    global.saveAllAppSettings();
  }

  function syncCustomInputsUI() {
    const wEl = document.getElementById('custom-word-input');
    const hEl = document.getElementById('custom-hint-input');
    if (wEl && wEl.value !== (global.state.custom.word || '')) wEl.value = global.state.custom.word || '';
    if (hEl && hEl.value !== (global.state.custom.hint || '')) hEl.value = global.state.custom.hint || '';
    renderCustomPresets();
  }

  function renderCustomPresets() {
    const box = document.getElementById('custom-presets-list');
    if (!box) return;
    const list = global.state.customPresets || [];
    if (list.length === 0) {
      box.innerHTML = '<div class="custom-presets-empty">Пока нет заготовок — введите слово и нажмите «+ Сохранить».</div>';
      return;
    }
    box.innerHTML = list.map(function (item, idx) {
      return '<div class="custom-preset-chip">' +
        '<button type="button" class="custom-preset-pick" onclick="applyCustomPreset(' + idx + ')">' + escapeHtml(item.word) + '</button>' +
        '<button type="button" class="custom-preset-del" onclick="deleteCustomPreset(' + idx + ')" aria-label="Удалить">×</button>' +
        '</div>';
    }).join('');
  }

  function saveCustomPreset() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const word = (global.state.custom.word || '').trim();
    const hint = (global.state.custom.hint || '').trim();
    if (!word) {
      showAppDialog({ title: 'Пустое слово', message: 'Введите слово в поле выше, чтобы сохранить его в заготовки.' });
      return;
    }
    if (!Array.isArray(global.state.customPresets)) global.state.customPresets = [];
    const exists = global.state.customPresets.some(function (p) { return p.word.toLowerCase() === word.toLowerCase(); });
    if (!exists) {
      global.state.customPresets.unshift({ word: word, hint: hint });
      if (global.state.customPresets.length > 15) global.state.customPresets.length = 15;
      global.saveAllAppSettings();
    }
    renderCustomPresets();
  }

  function applyCustomPreset(idx) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    const item = (global.state.customPresets || [])[idx];
    if (!item) return;
    global.state.custom.word = item.word || '';
    global.state.custom.hint = item.hint || '';
    syncCustomInputsUI();
    global.saveAllAppSettings();
  }

  function deleteCustomPreset(idx) {
    if (global.AudioEngine) global.AudioEngine.play('click');
    if (!Array.isArray(global.state.customPresets)) return;
    global.state.customPresets.splice(idx, 1);
    global.saveAllAppSettings();
    renderCustomPresets();
  }

  global.toggleDiscussTimer = toggleDiscussTimer;
  global.addDiscussTimerMinute = addDiscussTimerMinute;
  global.resetDiscussTimer = resetDiscussTimer;
  global.onCustomInputChange = onCustomInputChange;
  global.saveCustomPreset = saveCustomPreset;
  global.applyCustomPreset = applyCustomPreset;
  global.deleteCustomPreset = deleteCustomPreset;

  global.openPlaceholderSetting = openPlaceholderSetting;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runScbSplash);
  } else {
    runScbSplash();
  }
})(window);
