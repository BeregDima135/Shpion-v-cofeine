/**
 * Модуль «Поле агентов»: многодорожечная синусоидальная трасса, прыжки фишек,
 * масштабирование (кнопки + pinch-to-zoom) и 60fps <canvas> салют экрана Чемпиона.
 */
(function (global) {
  'use strict';

  const fieldTimers = [];
  let boardZoomControlsReady = false;
  let fireworksRaf = null;
  let fireworksBurstTimers = [];

  function clearFieldTimers() {
    while (fieldTimers.length > 0) {
      clearInterval(fieldTimers.pop());
    }
  }

  function stopChampionFireworks() {
    if (fireworksRaf) {
      cancelAnimationFrame(fireworksRaf);
      fireworksRaf = null;
    }
    while (fireworksBurstTimers.length > 0) {
      clearTimeout(fireworksBurstTimers.pop());
    }
    const cvs = document.getElementById('champ-fireworks-canvas');
    if (cvs) {
      const ctx = cvs.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, cvs.width, cvs.height);
    }
  }

  function generateBoardCurves() {
    const curves = [];
    for (let i = 0; i < 50; i++) {
      curves.push({
        phase: Math.random() * Math.PI * 2,
        freq: 0.55 + Math.random() * 0.45,
        amp: 12 + Math.random() * 7
      });
    }
    global.state.boardCurves = curves;
  }

  function spawnLandingRipple(canvas, x, y, color) {
    const rip = document.createElement('div');
    rip.className = 'land-ripple';
    rip.style.left = x + 'px';
    rip.style.top = y + 'px';
    rip.style.setProperty('--ripple-color', color);
    canvas.appendChild(rip);
    setTimeout(function () { rip.remove(); }, 600);
  }

  function applyBoardZoom(newZoom) {
    const canvas = document.getElementById('board-canvas');
    const sizer = document.getElementById('board-sizer');
    const label = document.getElementById('zoom-reset-btn');
    if (!canvas || !sizer) return;

    global.state.boardZoom = Math.max(0.32, Math.min(1.6, newZoom));
    const rawW = parseFloat(canvas.style.width) || canvas.offsetWidth || 600;
    const rawH = parseFloat(canvas.style.height) || canvas.offsetHeight || 400;

    canvas.style.transform = 'scale(' + global.state.boardZoom + ')';
    sizer.style.width = Math.round(rawW * global.state.boardZoom) + 'px';
    sizer.style.height = Math.round(rawH * global.state.boardZoom) + 'px';

    if (label) {
      label.textContent = Math.round(global.state.boardZoom * 100) + '% · Вся карта';
    }
  }

  function fitEntireBoard(silent) {
    if (!silent && global.AudioEngine) global.AudioEngine.play('click');
    const viewport = document.getElementById('board-viewport');
    const canvas = document.getElementById('board-canvas');
    if (!viewport || !canvas) return;
    const rawW = parseFloat(canvas.style.width) || canvas.offsetWidth || 600;
    const fitScale = (viewport.clientWidth - 12) / rawW;
    applyBoardZoom(fitScale < 1 ? fitScale : 1);
    viewport.scrollLeft = 0;
  }

  function initBoardZoomControls() {
    if (boardZoomControlsReady) return;
    const viewport = document.getElementById('board-viewport');
    if (!viewport) return;
    boardZoomControlsReady = true;

    let initialDist = 0;
    let initialZoom = 1;
    viewport.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        initialDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        initialZoom = global.state.boardZoom;
      }
    }, { passive: true });

    viewport.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2 && initialDist > 0) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        applyBoardZoom(initialZoom * (dist / initialDist));
      }
    }, { passive: true });
  }

  /* 60fps Canvas салют без лагов в Android WebView */
  function startChampionFireworks() {
    stopChampionFireworks();
    const cvs = document.getElementById('champ-fireworks-canvas');
    if (!cvs) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    cvs.width = Math.floor(w * dpr);
    cvs.height = Math.floor(h * dpr);

    const ctx = cvs.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ['#e5b869', '#45c7b5', '#ffffff', '#e05252', '#f7d794'];
    const particles = [];

    function spawnSalvo(cx, cy, count) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 2.5 + Math.random() * 7.2;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 2.2,
          w: 6 + Math.random() * 5,
          h: 4 + Math.random() * 4,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          spinPhase: Math.random() * Math.PI * 2,
          color: colors[i % colors.length],
          alpha: 1,
          decay: 0.011 + Math.random() * 0.008
        });
      }
    }

    let pendingBursts = 3;
    spawnSalvo(w * 0.5, h * 0.38, 70);
    fireworksBurstTimers.push(setTimeout(function () { pendingBursts--; spawnSalvo(w * 0.28, h * 0.32, 48); }, 420));
    fireworksBurstTimers.push(setTimeout(function () { pendingBursts--; spawnSalvo(w * 0.72, h * 0.32, 48); }, 860));
    fireworksBurstTimers.push(setTimeout(function () { pendingBursts--; spawnSalvo(w * 0.5, h * 0.28, 60); }, 1350));

    function frame() {
      ctx.clearRect(0, 0, w, h);
      let anyAlive = false;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.13;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        p.spinPhase += 0.18;
        p.alpha -= p.decay;

        if (p.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }
        anyAlive = true;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const scaleX = Math.max(0.25, Math.abs(Math.cos(p.spinPhase)));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w * 0.5 * scaleX, -p.h * 0.5, p.w * scaleX, p.h);
        ctx.restore();
      }
      if (anyAlive || pendingBursts > 0) {
        fireworksRaf = requestAnimationFrame(frame);
      } else {
        fireworksRaf = null;
      }
    }
    fireworksRaf = requestAnimationFrame(frame);
  }

  function showChampionVictoryScreen(winnersList, targetScore) {
    const overlay = document.getElementById('champion-overlay');
    if (!overlay) return;

    const list = Array.isArray(winnersList) ? winnersList : [winnersList];
    const isMulti = list.length > 1;
    const kicker = document.getElementById('champ-kicker-text');
    if (kicker) kicker.textContent = isMulti ? 'Абсолютные победители' : 'Абсолютный победитель';

    const names = list.map(function (p) { return p.name; });
    const topScore = Math.max.apply(null, list.map(function (p) { return p.score; }));

    document.getElementById('champ-winner-name').textContent = names.join(' · ');
    document.getElementById('champ-winner-score').textContent = 'ФИНИШ ДОСТИГНУТ: ' + topScore + ' / ' + targetScore + ' Б.';

    const statsEl = document.getElementById('champ-stats-row');
    if (statsEl && global.state && global.state.matchStats) {
      const ms = global.state.matchStats;
      let topSpy = '—', topSpyCnt = 0;
      Object.keys(ms.spyPicked || {}).forEach(function (name) {
        if (ms.spyPicked[name] > topSpyCnt) { topSpyCnt = ms.spyPicked[name]; topSpy = name; }
      });
      let topSpyWin = '—', topSpyWinCnt = 0;
      Object.keys(ms.spyWins || {}).forEach(function (name) {
        if (ms.spyWins[name] > topSpyWinCnt) { topSpyWinCnt = ms.spyWins[name]; topSpyWin = name; }
      });
      statsEl.innerHTML =
        '<div class="champ-stat-pill"><span>Раундов</span><strong>' + (ms.rounds || 0) + '</strong></div>' +
        '<div class="champ-stat-pill"><span>Чаще крот</span><strong>' + (topSpyCnt > 0 ? (topSpy + ' (' + topSpyCnt + ')') : '—') + '</strong></div>' +
        '<div class="champ-stat-pill"><span>Побед кротом</span><strong>' + (topSpyWinCnt > 0 ? (topSpyWin + ' (' + topSpyWinCnt + ')') : '0') + '</strong></div>';
    }
    const phraseEl = document.getElementById('champ-phrase-text');
    if (phraseEl && global.SPY_PHRASES) {
      const isHarsh = global.state.settings.harshPhrases;
      const bucket = isMulti ? 'championMulti' : 'championSingle';
      phraseEl.textContent = global.SPY_PHRASES.pickOutcomePhrase(bucket, {
        winner: names[0],
        winners: names,
        pts: topScore,
        target: targetScore
      }, isHarsh);
    }

    overlay.classList.add('active');
    if (global.AudioEngine) global.AudioEngine.playVictoryFanfare();
    if (global.triggerHaptic) global.triggerHaptic([80, 50, 120, 50, 250]);
    startChampionFireworks();
  }

  function closeGameBoard() {
    clearFieldTimers();
    if (global.AudioEngine) global.AudioEngine.play('click');
    const ov = document.getElementById('modal-board');
    if (ov) ov.classList.remove('active');
  }

  function endMatchAndReset() {
    if (global.AudioEngine) global.AudioEngine.play('click');
    stopChampionFireworks();
    const champ = document.getElementById('champion-overlay');
    if (champ) champ.classList.remove('active');
    closeGameBoard();
    global.state.players.forEach(function (p) { p.score = 0; });
    global.state.roundStartScores = [];
    global.state.matchStats = { rounds: 0, spyPicked: {}, spyWins: {}, civCatches: 0 };
    generateBoardCurves();
    if (global.saveAllAppSettings) global.saveAllAppSettings();
    if (global.goScreen) global.goScreen('screen-home');
  }

  function openGameBoard(animateJump) {
    clearFieldTimers();
    initBoardZoomControls();
    if (global.AudioEngine) global.AudioEngine.play('flip');

    if (typeof global.maybeShowScreenTour === 'function') global.maybeShowScreenTour('modal-board');
    const st = global.state;
    if (!st.boardCurves || st.boardCurves.length === 0) generateBoardCurves();

    const overlay = document.getElementById('modal-board');
    const canvas = document.getElementById('board-canvas');
    const viewport = document.getElementById('board-viewport');
    const goalLabel = document.getElementById('board-goal-label');
    if (!overlay || !canvas || !viewport) return;

    const count = st.playerCount;
    const players = st.players.slice(0, count);
    const startScores = (animateJump && st.roundStartScores && st.roundStartScores.length === count)
      ? st.roundStartScores
      : players.map(function (p) { return p.score; });

    const target = st.settings.targetScore;
    const hasFinish = target > 0;
    const maxCurrentScore = Math.max.apply(null, players.map(function (p) { return p.score; }).concat([0]));
    const totalSteps = hasFinish ? target : Math.max(12, maxCurrentScore + 5);
    if (goalLabel) {
      goalLabel.textContent = hasFinish ? ('ФИНИШ: ' + target + ' Б.') : 'РЕЖИМ: БЕЗ ЛИМИТА';
    }

    const stepWidth = 62;
    const leftPad = 52;
    const rightPad = 76;
    const laneHeight = 108;
    const totalWidth = leftPad + totalSteps * stepWidth + rightPad;
    const totalHeight = count * laneHeight + 30;

    canvas.style.width = totalWidth + 'px';
    canvas.style.height = totalHeight + 'px';

    let svgHtml = '<svg width="' + totalWidth + '" height="' + totalHeight + '" style="position:absolute;top:0;left:0;overflow:visible;">' +
      '<defs>' +
      '<filter id="neonGlow" x="-50%" y="-50%" width="200%" height="200%">' +
      '<feGaussianBlur stdDeviation="4" result="blur"/>' +
      '<feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>' +
      '</filter>' +
      '<radialGradient id="finishReactor" cx="50%" cy="50%" r="50%">' +
      '<stop offset="0%" stop-color="#ffffff"/>' +
      '<stop offset="35%" stop-color="#f7d07a"/>' +
      '<stop offset="75%" stop-color="#c89643"/>' +
      '<stop offset="100%" stop-color="#45c7b5"/>' +
      '</radialGradient>' +
      '</defs>';

    let labelsHtml = '';
    let tokensHtml = '';
    const laneCoords = [];

    for (let pIdx = 0; pIdx < count; pIdx++) {
      const color = global.LANE_COLORS[pIdx % global.LANE_COLORS.length];
      const baseY = 66 + pIdx * laneHeight;
      const oldScore = Math.min(startScores[pIdx] != null ? startScores[pIdx] : players[pIdx].score, totalSteps);
      const newScore = Math.min(players[pIdx].score, totalSteps);

      const curve = st.boardCurves[pIdx] || { phase: pIdx, freq: 0.7, amp: 13 };
      const pts = [];
      for (let s = 0; s <= totalSteps; s++) {
        const x = leftPad + s * stepWidth;
        const wave = s === 0 ? 0 : Math.sin(s * curve.freq + curve.phase) * curve.amp;
        pts.push({ x: x, y: Math.round(baseY + wave) });
      }
      laneCoords.push({ pts: pts, oldScore: oldScore, newScore: newScore, color: color, pIdx: pIdx });

      const firstPt = pts[0];
      let d = 'M ' + firstPt.x + ' ' + firstPt.y;
      for (let s = 0; s < pts.length - 1; s++) {
        const p1 = pts[s];
        const p2 = pts[s + 1];
        const midX = (p1.x + p2.x) / 2;
        d += ' C ' + midX + ' ' + p1.y + ', ' + midX + ' ' + p2.y + ', ' + p2.x + ' ' + p2.y;
      }

      svgHtml += '<path d="' + d + '" fill="none" stroke="var(--board-track-base)" stroke-width="11" stroke-linecap="round"/>';
      svgHtml += '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-opacity="0.32" stroke-width="6" stroke-linecap="round"/>';
      svgHtml += '<path class="track-energy-flow" d="' + d + '" fill="none" stroke="' + color + '" stroke-opacity="0.82" stroke-width="2" stroke-dasharray="6 6" stroke-linecap="round"/>';

      for (let s = 0; s <= totalSteps; s++) {
        const pt = pts[s];
        const isFinishNode = hasFinish && s === target;
        const isPassed = s <= oldScore;

        if (isFinishNode) {
          svgHtml += '<g id="node-' + pIdx + '-' + s + '">' +
            '<circle class="finish-aura" cx="' + pt.x + '" cy="' + pt.y + '" r="28" fill="rgba(229,184,105,0.2)" filter="url(#neonGlow)"/>' +
            '<circle class="finish-orbit-cw" cx="' + pt.x + '" cy="' + pt.y + '" r="24" fill="none" stroke="#e5b869" stroke-width="1.8" stroke-dasharray="5 4"/>' +
            '<circle class="finish-orbit-ccw" cx="' + pt.x + '" cy="' + pt.y + '" r="19" fill="none" stroke="#45c7b5" stroke-width="2" stroke-dasharray="8 4"/>' +
            '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="14" fill="url(#finishReactor)" stroke="#ffffff" stroke-width="2"/>' +
            '<path d="M' + (pt.x - 6) + ' ' + (pt.y + 4) + ' L' + (pt.x - 7) + ' ' + (pt.y - 3) + ' L' + (pt.x - 3) + ' ' + (pt.y + 1) + ' L' + pt.x + ' ' + (pt.y - 5) + ' L' + (pt.x + 3) + ' ' + (pt.y + 1) + ' L' + (pt.x + 7) + ' ' + (pt.y - 3) + ' L' + (pt.x + 6) + ' ' + (pt.y + 4) + ' Z" fill="#1a120b"/>' +
            '</g>';
        } else {
          const r = s === 0 ? 12 : 11;
          const fill = isPassed ? color : 'var(--board-node-bg)';
          const stroke = isPassed ? '#ffffff' : 'rgba(229,184,105,0.32)';
          const txtColor = isPassed ? '#0e0906' : 'var(--board-node-text)';
          svgHtml += '<g id="node-' + pIdx + '-' + s + '">' +
            '<circle cx="' + pt.x + '" cy="' + pt.y + '" r="' + (r + 4) + '" fill="none" stroke="' + color + '" stroke-opacity="' + (isPassed ? '0.45' : '0.14') + '" stroke-width="1" stroke-dasharray="2 2"/>' +
            '<circle class="node-core" cx="' + pt.x + '" cy="' + pt.y + '" r="' + r + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="2"/>' +
            '<text x="' + pt.x + '" y="' + (pt.y + 3.5) + '" text-anchor="middle" fill="' + txtColor + '" font-size="9" font-weight="900">' + (s === 0 ? 'S' : s) + '</text>' +
            '</g>';
        }
      }

      const pName = String(players[pIdx].name || '');
      const pScore = players[pIdx].score;
      const escapeBoardHtml = function (s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      };
      const safeName = escapeBoardHtml(pName);
      labelsHtml += '<div class="lane-label-tag" style="position:absolute;top:' + (pIdx * laneHeight + 6) + 'px;border-color:' + color + '66;color:' + color + ';">' +
        '<span class="lane-dot" style="background:' + color + ';box-shadow:0 0 8px ' + color + ';"></span>' +
        safeName + ' · ' + pScore + ' б.</div>';

      const startPt = pts[oldScore];
      const initials = escapeBoardHtml(pName.slice(0, 2).toUpperCase());
      tokensHtml += '<div class="player-token" id="token-' + pIdx + '" data-name="' + safeName + '" style="left:' + startPt.x + 'px;top:' + startPt.y + 'px;--token-color:' + color + ';">' + initials + '</div>';
    }

    svgHtml += '</svg>';
    canvas.innerHTML = svgHtml + labelsHtml + tokensHtml;
    overlay.classList.add('active');
    if (st.boardZoom == null) {
      fitEntireBoard(true);
    } else {
      applyBoardZoom(st.boardZoom);
    }

    const minStart = Math.min.apply(null, laneCoords.map(function (l) { return l.oldScore; }));
    viewport.scrollLeft = Math.max(0, minStart * stepWidth * (st.boardZoom || 0.32) - 80);

    if (!animateJump) return;

    const jumpers = laneCoords.filter(function (l) { return l.newScore > l.oldScore; });
    if (jumpers.length === 0) return;

    let activeJumpers = jumpers.length;
    const winnersReached = [];

    setTimeout(function () {
      jumpers.forEach(function (lane) {
        let step = lane.oldScore;
        let hopCount = 0;

        const hopTimer = setInterval(function () {
          step++;
          hopCount++;
          const pt = lane.pts[step];
          const tok = document.getElementById('token-' + lane.pIdx);

          if (tok && pt) {
            tok.style.left = pt.x + 'px';
            tok.style.top = pt.y + 'px';
            tok.classList.remove('hopping');
            void tok.offsetWidth;
            tok.classList.add('hopping');

            spawnLandingRipple(canvas, pt.x, pt.y, lane.color);

            const nodeG = document.getElementById('node-' + lane.pIdx + '-' + step);
            if (nodeG && !(hasFinish && step === target)) {
              const c = nodeG.querySelector('.node-core');
              const t = nodeG.querySelector('text');
              if (c) { c.setAttribute('fill', lane.color); c.setAttribute('stroke', '#ffffff'); }
              if (t) { t.setAttribute('fill', '#0e0906'); }
            }

            if (global.AudioEngine) global.AudioEngine.playHopTone(hopCount);
            if (global.triggerHaptic) global.triggerHaptic(22);

            const zoom = st.boardZoom || 0.32;
            viewport.scrollTo({
              left: Math.max(0, pt.x * zoom - viewport.clientWidth * 0.65),
              behavior: 'smooth'
            });
          }

          if (step >= lane.newScore) {
            clearInterval(hopTimer);

            if (hasFinish && step >= target) {
              winnersReached.push(players[lane.pIdx]);
              if (global.spawnNeonBurst) global.spawnNeonBurst('#e5b869');
            }

            activeJumpers--;

            if (activeJumpers === 0 && winnersReached.length > 0) {
              if (global.AudioEngine) global.AudioEngine.play('win');
              if (global.spawnNeonBurst) {
                setTimeout(function () { global.spawnNeonBurst('#45c7b5'); }, 400);
                setTimeout(function () { global.spawnNeonBurst('#e5b869'); }, 900);
              }
              setTimeout(function () {
                showChampionVictoryScreen(winnersReached, target);
              }, 2300);
            }
          }
        }, 380);

        fieldTimers.push(hopTimer);
      });
    }, 600);
  }

  global.generateBoardCurves = generateBoardCurves;
  global.openGameBoard = openGameBoard;
  global.closeGameBoard = closeGameBoard;
  global.applyBoardZoom = applyBoardZoom;
  global.fitEntireBoard = fitEntireBoard;
  global.showChampionVictoryScreen = showChampionVictoryScreen;
  global.endMatchAndReset = endMatchAndReset;
})(window);
