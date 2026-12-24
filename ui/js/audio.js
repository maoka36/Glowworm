/* -*- coding: utf-8 -*-
 * Multi-pack Web Audio API Procedural Sound Engine (Zero external audio files)
 * Packs: minimal (清脆极简), pixel (8-bit 像素), cute (软萌气泡), scifi (星铁/鸣潮空灵科幻)
 */
(function () {
  "use strict";

  let ctx = null;
  let currentPack = "minimal";
  let isMuted = false;
  let focusMinimal = false;

  function ensureCtx() {
    if (isMuted || focusMinimal) return null;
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
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = opts.cutoff || 2600;
    osc.type = opts.type || "sine";
    const t0 = ac.currentTime + (opts.delay || 0);
    const dur = opts.dur || 0.12;
    osc.frequency.setValueAtTime(opts.freq || 440, t0);
    if (opts.endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), t0 + dur);
    }
    const vol = opts.vol || 0.065;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.018, dur * 0.22));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.025);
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

  /* ==========================================================================
   * 20 位角色独立人设微音效库（柔和低通、不刺耳不尴尬、纯 Web Audio API 零体积）
   * ========================================================================== */
  const MASCOT_SYNTH_PROFILES = {
    cat: (ac, ev) => {
      if (ev === "shake") {
        [0, 0.075, 0.15].forEach((d, i) => tone(ac, { type: "sine", freq: 540 + i * 55, endFreq: 760 + i * 45, dur: 0.07, delay: d, vol: 0.048, cutoff: 2000 }));
      } else if (ev === "wrong") {
        tone(ac, { type: "sine", freq: 510, endFreq: 380, dur: 0.16, vol: 0.048, cutoff: 1800 });
      } else if (ev === "correct" || ev === "celebrate") {
        tone(ac, { type: "sine", freq: 523, endFreq: 698, dur: 0.10, vol: 0.052, cutoff: 2100 });
        tone(ac, { type: "sine", freq: 659, endFreq: 880, dur: 0.13, delay: 0.08, vol: 0.055, cutoff: 2200 });
      } else {
        tone(ac, { type: "sine", freq: 520, endFreq: 730, dur: 0.12, vol: 0.052, cutoff: 2000 });
      }
    },
    shiba: (ac, ev) => {
      const seq = ev === "wrong" ? [392, 330] : ev === "shake" ? [392, 466, 392] : [392, 523];
      seq.forEach((f, i) => tone(ac, { type: "triangle", freq: f, endFreq: f * 1.04, dur: 0.085, delay: i * 0.07, vol: 0.055, cutoff: 1800 }));
    },
    bunny: (ac, ev) => {
      const seq = ev === "wrong" ? [659, 554] : ev === "shake" ? [698, 784, 880] : [698, 932];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, dur: 0.08, delay: i * 0.06, vol: 0.045, cutoff: 2200 }));
    },
    ghost: (ac, ev) => {
      const seq = ev === "wrong" ? [494, 415] : ev === "shake" ? [587, 659, 587, 740] : [523, 659, 784];
      seq.forEach((f, i) => tone(ac, { type: "triangle", freq: f, dur: 0.075, delay: i * 0.055, vol: 0.048, cutoff: 1700 }));
    },
    owl: (ac, ev) => {
      if (ev === "wrong") {
        tone(ac, { type: "sine", freq: 311, endFreq: 262, dur: 0.18, vol: 0.055, cutoff: 1300 });
      } else {
        tone(ac, { type: "sine", freq: 330, endFreq: 294, dur: 0.11, vol: 0.055, cutoff: 1400 });
        tone(ac, { type: "sine", freq: 294, endFreq: 247, dur: 0.16, delay: 0.11, vol: 0.052, cutoff: 1300 });
      }
    },
    whale: (ac, ev) => {
      if (ev === "wrong") {
        tone(ac, { type: "sine", freq: 349, endFreq: 262, dur: 0.20, vol: 0.052, cutoff: 1500 });
      } else {
        tone(ac, { type: "sine", freq: 294, endFreq: 440, dur: 0.17, vol: 0.054, cutoff: 1600 });
        tone(ac, { type: "sine", freq: 440, endFreq: 587, dur: 0.14, delay: 0.10, vol: 0.042, cutoff: 1800 });
      }
    },
    orb: (ac, ev) => {
      const seq = ev === "wrong" ? [659, 523] : [659, 880, 1175];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, dur: 0.17, delay: i * 0.06, vol: 0.042, cutoff: 2600 }));
    },
    fnuonuo: (ac, ev) => {
      const seq = ev === "wrong" ? [440, 392] : ev === "shake" ? [523, 494, 440] : [440, 523.25, 659.25];
      seq.forEach((f, i) => tone(ac, { type: "triangle", freq: f, dur: 0.13, delay: i * 0.075, vol: 0.05, cutoff: 1900 }));
    },
    phoebe: (ac, ev) => {
      const seq = ev === "wrong" ? [587, 494] : ev === "shake" ? [659, 740, 659] : [587.33, 739.99, 880];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, dur: 0.15, delay: i * 0.055, vol: 0.046, cutoff: 2400 }));
    },
    aemeath: (ac, ev) => {
      const seq = ev === "wrong" ? [587, 523] : [523.25, 659.25, 783.99, 1046.5];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, dur: 0.14, delay: i * 0.048, vol: 0.042, cutoff: 2600 }));
    },
    maodie: (ac, ev) => {
      if (ev === "correct" || ev === "celebrate") {
        tone(ac, { type: "triangle", freq: 310, endFreq: 420, dur: 0.09, vol: 0.058, cutoff: 1500 });
        tone(ac, { type: "triangle", freq: 440, endFreq: 520, dur: 0.10, delay: 0.08, vol: 0.052, cutoff: 1600 });
      } else {
        tone(ac, { type: "triangle", freq: 320, endFreq: 210, dur: 0.09, vol: 0.06, cutoff: 1300 });
        tone(ac, { type: "triangle", freq: 270, endFreq: 190, dur: 0.08, delay: 0.085, vol: 0.052, cutoff: 1200 });
      }
    },
    mambo: (ac, ev) => {
      const seq = ev === "wrong" ? [[440, 0], [392, 0.09]] : [[440, 0], [523.25, 0.065], [659.25, 0.145]];
      seq.forEach(([f, d], i) => tone(ac, { type: "triangle", freq: f, dur: i === 2 ? 0.13 : 0.07, delay: d, vol: 0.054, cutoff: 2100 }));
    },
    tomori: (ac, ev) => {
      const seq = ev === "wrong" ? [523, 440] : [587.33, 493.88, 659.25];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, endFreq: f * 0.99, dur: 0.16, delay: i * 0.08, vol: 0.044, cutoff: 2100 }));
    },
    qianyu: (ac, ev) => {
      const seq = ev === "wrong" ? [494, 440] : [554.37, 830.61];
      seq.forEach((f, i) => tone(ac, { type: "triangle", freq: f, endFreq: f * 1.03, dur: 0.11, delay: i * 0.055, vol: 0.05, cutoff: 2300 }));
    },
    naiwa: (ac, ev) => {
      if (ev === "wrong") {
        tone(ac, { type: "sine", freq: 340, endFreq: 210, dur: 0.16, vol: 0.06, cutoff: 1400 });
      } else {
        tone(ac, { type: "sine", freq: 230, endFreq: 420, dur: 0.11, vol: 0.062, cutoff: 1500 });
        tone(ac, { type: "sine", freq: 360, endFreq: 510, dur: 0.10, delay: 0.085, vol: 0.05, cutoff: 1600 });
      }
    },
    zani: (ac, ev) => {
      if (ev === "correct" || ev === "celebrate") {
        tone(ac, { type: "sine", freq: 440, dur: 0.07, vol: 0.048, cutoff: 1800 });
        tone(ac, { type: "sine", freq: 587.33, dur: 0.12, delay: 0.08, vol: 0.048, cutoff: 1900 });
      } else {
        tone(ac, { type: "triangle", freq: 370, endFreq: 340, dur: 0.06, vol: 0.048, cutoff: 1500 });
        tone(ac, { type: "sine", freq: 311, dur: 0.10, delay: 0.08, vol: 0.044, cutoff: 1400 });
      }
    },
    admin: (ac, ev) => {
      const seq = ev === "wrong" ? [466, 392] : [523.25, 783.99];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, dur: 0.10, delay: i * 0.065, vol: 0.046, cutoff: 2300 }));
    },
    doro: (ac, ev) => {
      const seq = ev === "wrong" ? [587, 466, 392] : [659, 523, 784];
      seq.forEach((f, i) => tone(ac, { type: "triangle", freq: f, dur: 0.075, delay: i * 0.055, vol: 0.05, cutoff: 2100 }));
    },
    deepseek: (ac, ev) => {
      if (ev === "wrong") {
        tone(ac, { type: "sine", freq: 494, endFreq: 392, dur: 0.14, vol: 0.048, cutoff: 2000 });
      } else {
        tone(ac, { type: "sine", freq: 415, endFreq: 622, dur: 0.10, vol: 0.048, cutoff: 2100 });
        tone(ac, { type: "sine", freq: 784, dur: 0.14, delay: 0.08, vol: 0.042, cutoff: 2400 });
      }
    },
    claude: (ac, ev) => {
      const seq = ev === "wrong" ? [440, 392] : [440, 554.37, 659.25];
      seq.forEach((f, i) => tone(ac, { type: "sine", freq: f, dur: 0.18, delay: i * 0.055, vol: 0.042, cutoff: 2000 }));
    }
  };

  function playSynthProfile(profileKey, eventType) {
    const ac = ensureCtx();
    if (!ac) return;
    const fn = MASCOT_SYNTH_PROFILES[profileKey] || MASCOT_SYNTH_PROFILES.cat;
    try { fn(ac, eventType || "poke"); } catch (_) {}
  }

  /**
   * 播放玩偶交互程序化音效（纯 Web Audio API 零语音纯净版）：
   * - 开启静音或简洁专注模式 -> 静默
   * - 根据玩偶 synthProfile 与交互事件（poke/drag/shake/correct/wrong/celebrate）实时合成清脆拟声特效
   */
  function playMascotSound(mascotId, eventType, opts) {
    if (isMuted || focusMinimal) return "";
    const reg = window.ReviewGachaRegistry;
    const meta = reg && reg.findMascotMeta ? reg.findMascotMeta(mascotId) : null;
    const profile = (meta && meta.synthProfile) || "cat";
    playSynthProfile(profile, eventType || "poke");
    return "";
  }

  function play(eventName) {
    if (isMuted || focusMinimal) return;
    const ac = ensureCtx();
    if (!ac) return;
    if (eventName === "gacha_open") {
      // 盲盒摇晃蓄力 -> 盒盖弹开爆闪音效
      [0, 0.14, 0.27, 0.39].forEach((d, i) =>
        tone(ac, { type: "triangle", freq: 340 + i * 75, endFreq: 420 + i * 90, dur: 0.08, delay: d, vol: 0.048 })
      );
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(ac, { type: "sine", freq: f, dur: 0.24, delay: 0.58 + i * 0.05, vol: 0.068 })
      );
      return;
    }
    if (eventName === "gacha_hidden") {
      // 隐藏款专属七彩星辉琶音
      [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 2093].forEach((f, i) => {
        tone(ac, { type: "sine", freq: f, dur: 0.34, delay: i * 0.055, vol: 0.065 });
        tone(ac, { type: "triangle", freq: f * 1.5, dur: 0.22, delay: i * 0.055 + 0.015, vol: 0.024 });
      });
      return;
    }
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
    playMascotSound,
    MASCOT_SYNTH_PROFILES,
    setPack(packName) {
      if (PACKS[packName]) currentPack = packName;
    },
    setMuted(flag) {
      isMuted = !!flag;
    },
    setFocusMinimal(flag) {
      focusMinimal = !!flag;
    },
    getState() {
      return { pack: currentPack, muted: isMuted, focusMinimal };
    }
  };
})();
