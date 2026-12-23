/* -*- coding: utf-8 -*-
 * Multi-pack Web Audio API Procedural Sound Engine (Zero external audio files)
 * Packs: minimal (清脆极简), pixel (8-bit 像素), cute (软萌气泡), scifi (星铁/鸣潮空灵科幻)
 */
(function () {
  "use strict";

  let ctx = null;
  let currentPack = "minimal";
  let isMuted = false;

  function ensureCtx() {
    if (isMuted) return null;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(ac, opts) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = opts.type || "sine";
    const t0 = ac.currentTime + (opts.delay || 0);
    const dur = opts.dur || 0.12;
    osc.frequency.setValueAtTime(opts.freq || 440, t0);
    if (opts.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t0 + dur);
    }
    const vol = opts.vol || 0.08;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.015, dur * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  const PACKS = {
    minimal: {
      click: (ac) => tone(ac, { type: "sine", freq: 620, endFreq: 740, dur: 0.045, vol: 0.045 }),
      poke: (ac) => {
        tone(ac, { type: "sine", freq: 520, endFreq: 680, dur: 0.07, vol: 0.05 });
        tone(ac, { type: "sine", freq: 760, dur: 0.07, delay: 0.06, vol: 0.045 });
      },
      correct: (ac) => {
        tone(ac, { type: "sine", freq: 523.25, dur: 0.11, vol: 0.07 });
        tone(ac, { type: "sine", freq: 659.25, dur: 0.16, delay: 0.08, vol: 0.075 });
      },
      wrong: (ac) => {
        tone(ac, { type: "triangle", freq: 340, endFreq: 280, dur: 0.18, vol: 0.055 });
      },
      pass: (ac) => {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
          tone(ac, { type: "sine", freq: f, dur: 0.18, delay: i * 0.07, vol: 0.07 })
        );
      },
      gacha_gold: (ac) => {
        [587.33, 739.99, 880, 1174.66].forEach((f, i) =>
          tone(ac, { type: "triangle", freq: f, dur: 0.25, delay: i * 0.08, vol: 0.075 })
        );
      }
    },

    pixel: {
      click: (ac) => tone(ac, { type: "square", freq: 880, dur: 0.035, vol: 0.03 }),
      poke: (ac) => {
        tone(ac, { type: "square", freq: 660, dur: 0.05, vol: 0.035 });
        tone(ac, { type: "square", freq: 990, dur: 0.06, delay: 0.05, vol: 0.035 });
      },
      correct: (ac) => {
        [523, 659, 784, 1046].forEach((f, i) =>
          tone(ac, { type: "square", freq: f, dur: 0.07, delay: i * 0.055, vol: 0.035 })
        );
      },
      wrong: (ac) => {
        tone(ac, { type: "sawtooth", freq: 240, dur: 0.09, vol: 0.04 });
        tone(ac, { type: "sawtooth", freq: 185, dur: 0.14, delay: 0.09, vol: 0.04 });
      },
      pass: (ac) => {
        [523, 587, 659, 784, 1046].forEach((f, i) =>
          tone(ac, { type: "square", freq: f, dur: 0.09, delay: i * 0.065, vol: 0.04 })
        );
      },
      gacha_gold: (ac) => {
        [440, 554, 659, 880, 1108, 1318].forEach((f, i) =>
          tone(ac, { type: "square", freq: f, dur: 0.1, delay: i * 0.06, vol: 0.04 })
        );
      }
    },

    cute: {
      click: (ac) => tone(ac, { type: "sine", freq: 480, endFreq: 760, dur: 0.06, vol: 0.055 }),
      poke: (ac) => {
        tone(ac, { type: "sine", freq: 440, endFreq: 790, dur: 0.09, vol: 0.065 });
        tone(ac, { type: "sine", freq: 700, endFreq: 980, dur: 0.08, delay: 0.08, vol: 0.05 });
      },
      correct: (ac) => {
        tone(ac, { type: "sine", freq: 587, endFreq: 660, dur: 0.1, vol: 0.07 });
        tone(ac, { type: "sine", freq: 784, endFreq: 987, dur: 0.16, delay: 0.08, vol: 0.075 });
      },
      wrong: (ac) => {
        tone(ac, { type: "sine", freq: 420, endFreq: 350, dur: 0.15, vol: 0.055 });
        tone(ac, { type: "sine", freq: 370, endFreq: 340, dur: 0.15, delay: 0.12, vol: 0.045 });
      },
      pass: (ac) => {
        [587.33, 783.99, 987.77, 1174.66].forEach((f, i) =>
          tone(ac, { type: "sine", freq: f, endFreq: f * 1.04, dur: 0.18, delay: i * 0.075, vol: 0.075 })
        );
      },
      gacha_gold: (ac) => {
        [659, 784, 988, 1318, 1568].forEach((f, i) =>
          tone(ac, { type: "sine", freq: f, dur: 0.22, delay: i * 0.07, vol: 0.07 })
        );
      }
    },

    scifi: {
      // Inspired by Star Rail / Wuthering Waves crystalline astral UI chimes
      click: (ac) => {
        tone(ac, { type: "sine", freq: 1046.5, endFreq: 1318.5, dur: 0.055, vol: 0.04 });
        tone(ac, { type: "triangle", freq: 2093, dur: 0.04, vol: 0.018 });
      },
      poke: (ac) => {
        tone(ac, { type: "sine", freq: 880, endFreq: 1174, dur: 0.11, vol: 0.05 });
        tone(ac, { type: "triangle", freq: 1760, dur: 0.14, delay: 0.05, vol: 0.025 });
      },
      correct: (ac) => {
        [659.25, 987.77, 1318.51].forEach((f, i) => {
          tone(ac, { type: "sine", freq: f, dur: 0.24, delay: i * 0.055, vol: 0.06 });
          tone(ac, { type: "triangle", freq: f * 2, dur: 0.18, delay: i * 0.055 + 0.01, vol: 0.02 });
        });
      },
      wrong: (ac) => {
        tone(ac, { type: "sine", freq: 392, endFreq: 311.13, dur: 0.22, vol: 0.055 });
        tone(ac, { type: "triangle", freq: 196, dur: 0.24, vol: 0.035 });
      },
      pass: (ac) => {
        [587.33, 880, 1108.73, 1479.98, 1760].forEach((f, i) => {
          tone(ac, { type: "sine", freq: f, dur: 0.32, delay: i * 0.065, vol: 0.065 });
          tone(ac, { type: "triangle", freq: f * 1.5, dur: 0.22, delay: i * 0.065, vol: 0.02 });
        });
      },
      gacha_gold: (ac) => {
        [440, 659.25, 880, 1108.73, 1318.51, 1760, 2217.46].forEach((f, i) => {
          tone(ac, { type: "sine", freq: f, dur: 0.42, delay: i * 0.075, vol: 0.07 });
          tone(ac, { type: "triangle", freq: f * 2, dur: 0.28, delay: i * 0.075 + 0.02, vol: 0.022 });
        });
      }
    }
  };

  function play(eventName) {
    if (isMuted) return;
    const ac = ensureCtx();
    if (!ac) return;
    const pack = PACKS[currentPack] || PACKS.minimal;
    const fn = pack[eventName] || PACKS.minimal[eventName];
    if (fn) {
      try {
        fn(ac);
      } catch (_) {}
    }
  }

  window.ReviewAudio = {
    play,
    setPack(packName) {
      if (PACKS[packName]) currentPack = packName;
    },
    setMuted(flag) {
      isMuted = !!flag;
    },
    getState() {
      return { pack: currentPack, muted: isMuted };
    }
  };
})();
