/**
 * Студийный звуковой движок (WebAudio API, 100% офлайн).
 * - Мастер-шина: DynamicsCompressor + импульсный ревербератор «Кофейня»
 * - Фоновая музыка: Lo-Fi / Noir Jazz (Rhodes электропиано, контрабас, щётки ударных)
 * - Foley SFX: бумажный шелест досье, деревянный клик, маримба для поля, фанфары
 */
(function (global) {
  'use strict';

  function triggerHaptic(pattern) {
    try {
      if (global.state && global.state.settings && global.state.settings.haptics === false) return;
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (e) {}
  }

  // Лёгкая вспышка частиц на одном <canvas> вместо десятков DOM-элементов
  function spawnNeonBurst(color) {
    const cvs = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    cvs.width = Math.floor(w * dpr);
    cvs.height = Math.floor(h * dpr);
    cvs.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:10090;';
    document.body.appendChild(cvs);

    const ctx = cvs.getContext('2d');
    ctx.scale(dpr, dpr);
    const cx = w / 2;
    const cy = h / 2;
    const particles = [];
    for (let i = 0; i < 34; i++) {
      const angle = (Math.PI * 2 * i) / 34 + (Math.random() - 0.5) * 0.15;
      const speed = 3.2 + Math.random() * 5.5;
      particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 2.5 + Math.random() * 3.5,
        color: i % 2 === 0 ? color : '#e5b869',
        life: 1
      });
    }

    function tick() {
      ctx.clearRect(0, 0, w, h);
      let alive = false;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.life -= 0.028;
        if (p.life > 0) {
          alive = true;
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (alive) requestAnimationFrame(tick);
      else cvs.remove();
    }
    requestAnimationFrame(tick);
  }

  const PENTATONIC_SCALE = [
    261.63, 293.66, 329.63, 392.00, 440.00,
    523.25, 587.33, 659.25, 783.99, 880.00, 1046.50
  ];

  // Джаз-нуар прогрессия для кофейни: Dm9 -> G13 -> Cmaj9 -> A7alt
  const CHORD_PROGRESSION = [
    { bass: 73.42, notes: [293.66, 349.23, 440.00, 523.25, 659.25] }, // Dm9
    { bass: 98.00, notes: [293.66, 329.63, 392.00, 440.00, 587.33] }, // G13
    { bass: 65.41, notes: [261.63, 329.63, 392.00, 493.88, 587.33] }, // Cmaj9
    { bass: 110.00, notes: [277.18, 349.23, 392.00, 466.16, 622.25] } // A7alt
  ];

  const AudioEngine = {
    ctx: null,
    masterGain: null,
    dryGain: null,
    wetGain: null,
    reverbNode: null,
    noiseBuffer: null,
    musicTimer: null,
    step: 0,

    init: function () {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();

        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.005;
        comp.release.value = 0.16;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.88;
        comp.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.dryGain = this.ctx.createGain();
        this.dryGain.gain.value = 0.85;
        this.dryGain.connect(comp);

        this.wetGain = this.ctx.createGain();
        this.wetGain.gain.value = 0.28;
        this.wetGain.connect(comp);

        this._buildReverbImpulse();
        this._buildNoiseBuffer();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
    },

    _buildReverbImpulse: function () {
      try {
        // Лёгкий тёплый room-delay без нагрузки ConvolverNode (без лагов на Android WebView)
        const d1 = this.ctx.createDelay(0.5);
        d1.delayTime.value = 0.095;
        const d2 = this.ctx.createDelay(0.5);
        d2.delayTime.value = 0.165;
        const lpf = this.ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.value = 1400;
        const fb = this.ctx.createGain();
        fb.gain.value = 0.24;

        this.reverbNode = this.ctx.createGain();
        this.reverbNode.gain.value = 1.0;
        this.reverbNode.connect(d1);
        d1.connect(lpf);
        lpf.connect(d2);
        d2.connect(fb);
        fb.connect(d1);
        lpf.connect(this.wetGain);
        d2.connect(this.wetGain);
      } catch (e) {}
    },

    _buildNoiseBuffer: function () {
      try {
        const rate = this.ctx.sampleRate;
        const len = rate * 2;
        const buf = this.ctx.createBuffer(1, len, rate);
        const data = buf.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99765 * b0 + white * 0.0990460;
          b1 = 0.96300 * b1 + white * 0.2965164;
          b2 = 0.57000 * b2 + white * 1.0526913;
          data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
        }
        this.noiseBuffer = buf;
      } catch (e) {}
    },

    _routeToRoom: function (node, wetAmount) {
      if (!this.dryGain) return;
      node.connect(this.dryGain);
      if (this.reverbNode && wetAmount > 0) {
        const send = this.ctx.createGain();
        send.gain.value = wetAmount;
        node.connect(send);
        send.connect(this.reverbNode);
      }
    },

    _playRhodesNote: function (freq, startTime, duration, vel) {
      const ctx = this.ctx;
      const out = ctx.createGain();
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(1900, startTime);
      lpf.frequency.exponentialRampToValueAtTime(520, startTime + duration);

      // Основной тон + мягкий колокольчик обертона
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, startTime);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2, startTime);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.18, startTime);
      g2.gain.exponentialRampToValueAtTime(0.001, startTime + Math.min(0.22, duration));

      out.gain.setValueAtTime(0.0001, startTime);
      out.gain.linearRampToValueAtTime(vel, startTime + 0.014);
      out.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc1.connect(lpf);
      osc2.connect(g2);
      g2.connect(lpf);
      lpf.connect(out);
      this._routeToRoom(out, 0.45);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(startTime + duration + 0.03);
      osc2.stop(startTime + duration + 0.03);
    },

    _playUprightBass: function (freq, startTime, duration, vel) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(440, startTime);
      lpf.frequency.exponentialRampToValueAtTime(135, startTime + duration);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(vel, startTime + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(lpf);
      lpf.connect(g);
      this._routeToRoom(g, 0.12);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    },

    _playBrushHat: function (startTime, vel) {
      if (!this.noiseBuffer) return;
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hpf = ctx.createBiquadFilter();
      hpf.type = 'bandpass';
      hpf.frequency.setValueAtTime(6200, startTime);
      hpf.Q.value = 1.4;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(vel, startTime + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.09);

      src.connect(hpf);
      hpf.connect(g);
      this._routeToRoom(g, 0.2);

      src.start(startTime, Math.random() * 1.2, 0.11);
    },

    _playSoftKick: function (startTime, vel) {
      const ctx = this.ctx;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(98, startTime);
      osc.frequency.exponentialRampToValueAtTime(44, startTime + 0.12);

      const g = ctx.createGain();
      g.gain.setValueAtTime(vel, startTime);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.16);

      osc.connect(g);
      this._routeToRoom(g, 0.08);
      osc.start(startTime);
      osc.stop(startTime + 0.18);
    },

    play: function (type) {
      if (type === 'click') triggerHaptic(16);
      if (type === 'flip') triggerHaptic([22, 26, 22]);
      if (type === 'win') {
        triggerHaptic([40, 40, 90]);
        spawnNeonBurst('#45c7b5');
      }
      if (type === 'lose') {
        triggerHaptic([120, 50, 120]);
        spawnNeonBurst('#e05252');
      }

      if (!global.state || !global.state.settings.sound) return;
      try {
        this.init();
        if (!this.ctx) return;
        const ctx = this.ctx;
        const now = ctx.currentTime;

        if (type === 'click') {
          // Тактильный деревянный щелчок
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(420, now);
          osc.frequency.exponentialRampToValueAtTime(140, now + 0.032);
          g.gain.setValueAtTime(0.11, now);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
          osc.connect(g);
          this._routeToRoom(g, 0.15);
          osc.start(now);
          osc.stop(now + 0.04);
        } else if (type === 'flip') {
          // Бумажный шелест переворота досье
          if (this.noiseBuffer) {
            const src = ctx.createBufferSource();
            src.buffer = this.noiseBuffer;
            const bpf = ctx.createBiquadFilter();
            bpf.type = 'bandpass';
            bpf.frequency.setValueAtTime(800, now);
            bpf.frequency.exponentialRampToValueAtTime(2400, now + 0.08);
            bpf.frequency.exponentialRampToValueAtTime(950, now + 0.16);
            bpf.Q.value = 1.6;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.001, now);
            g.gain.linearRampToValueAtTime(0.22, now + 0.035);
            g.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
            src.connect(bpf);
            bpf.connect(g);
            this._routeToRoom(g, 0.25);
            src.start(now, Math.random() * 0.8, 0.19);
          }
          this._playRhodesNote(523.25, now + 0.02, 0.18, 0.05);
        } else if (type === 'win') {
          // Тёплый мажор-9 аккорд победы
          const notes = [392.00, 493.88, 587.33, 739.99, 880.00];
          const self = this;
          notes.forEach(function (f, i) {
            self._playRhodesNote(f, now + i * 0.065, 0.75, 0.085);
          });
        } else if (type === 'lose') {
          // Нуарный тревожный аккорд + саб-бас
          this._playUprightBass(55.0, now, 0.55, 0.18);
          this._playRhodesNote(174.61, now, 0.52, 0.08);
          this._playRhodesNote(246.94, now + 0.03, 0.52, 0.075);
          this._playRhodesNote(329.63, now + 0.06, 0.52, 0.07);
        }
      } catch (e) {}
    },

    playHopTone: function (stepIndex) {
      if (!global.state || !global.state.settings.sound) return;
      try {
        this.init();
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const freq = PENTATONIC_SCALE[Math.max(0, stepIndex - 1) % PENTATONIC_SCALE.length];
        // Маримба / вибрафон
        this._playRhodesNote(freq, now, 0.28, 0.11);
      } catch (e) {}
    },

    playVictoryFanfare: function () {
      if (!global.state || !global.state.settings.sound) return;
      try {
        this.init();
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const self = this;
        const fanfare = [
          { f: 523.25, t: 0.00, d: 0.45 },
          { f: 659.25, t: 0.10, d: 0.45 },
          { f: 783.99, t: 0.20, d: 0.50 },
          { f: 1046.50, t: 0.32, d: 1.15 },
          { f: 987.77, t: 0.32, d: 1.05 },
          { f: 1174.66, t: 0.44, d: 1.25 }
        ];
        this._playUprightBass(65.41, now + 0.30, 1.1, 0.22);
        fanfare.forEach(function (n) {
          self._playRhodesNote(n.f, now + n.t, n.d, 0.11);
        });
      } catch (e) {}
    },

    nextNoteTime: 0,
    startMusic: function () {
      if (!global.state || !global.state.settings.music || this.musicTimer) return;
      this.init();
      if (!this.ctx) return;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(function () {});
      const self = this;
      self.nextNoteTime = self.ctx.currentTime + 0.06;

      // Точный WebAudio lookahead-планировщик (нулевой джиттер на мобильных устройствах)
      this.musicTimer = setInterval(function () {
        if (!global.state || !global.state.settings.music || document.hidden || !self.ctx) return;
        if (self.ctx.state === 'suspended') {
          self.ctx.resume().catch(function () {});
          return;
        }
        try {
          // Если вкладка была на паузе и отстала — мягко догоняем
          if (self.nextNoteTime < self.ctx.currentTime - 0.25) {
            self.nextNoteTime = self.ctx.currentTime + 0.05;
          }
          while (self.nextNoteTime < self.ctx.currentTime + 0.18) {
            const stepInBar = self.step % 8;
            const chordIdx = Math.floor(self.step / 8) % CHORD_PROGRESSION.length;
            const chord = CHORD_PROGRESSION[chordIdx];
            const swingOffset = (stepInBar % 2 === 1) ? 0.028 : 0;
            const t = self.nextNoteTime + swingOffset;

            self._playBrushHat(t, stepInBar % 2 === 0 ? 0.038 : 0.020);
            if (stepInBar === 0 || stepInBar === 4) {
              self._playSoftKick(t, 0.10);
            }
            if (stepInBar === 0) {
              self._playUprightBass(chord.bass, t, 0.85, 0.12);
            } else if (stepInBar === 3) {
              self._playUprightBass(chord.bass * 1.5, t, 0.42, 0.085);
            } else if (stepInBar === 6) {
              self._playUprightBass(chord.bass * 1.33, t, 0.36, 0.075);
            }
            if (stepInBar === 0) {
              chord.notes.slice(0, 4).forEach(function (n, idx) {
                self._playRhodesNote(n, t + idx * 0.026, 1.35, 0.034);
              });
            } else if (stepInBar === 5) {
              self._playRhodesNote(chord.notes[2], t, 0.50, 0.022);
              self._playRhodesNote(chord.notes[3], t + 0.055, 0.50, 0.020);
            }

            self.step++;
            self.nextNoteTime += 0.39;
          }
        } catch (e) {}
      }, 50);
    },

    stopMusic: function () {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }
  };

  document.addEventListener('pointerdown', function () {
    if (global.state && global.state.settings.music) AudioEngine.startMusic();
  }, { once: true });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) AudioEngine.stopMusic();
    else if (global.state && global.state.settings.music) AudioEngine.startMusic();
  });

  global.AudioEngine = AudioEngine;
  global.triggerHaptic = triggerHaptic;
  global.spawnNeonBurst = spawnNeonBurst;
})(window);
