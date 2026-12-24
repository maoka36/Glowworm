/* -*- coding: utf-8 -*-
 * Interactive Mascot Controller:
 * - Free drag & drop
 * - Magnetic top-edge snapping onto #stageCard ("趴在题目文字上沿")
 * - Anti-occlusion auto-fade when hovering text/formulas or pressing 'H'
 * - Encouragement bubble fallback when mascot_id === "none"
 */
(function () {
  "use strict";

  let mascotId = "mochi-cat";
  let mood = "perch";
  let posState = { mode: "perch", x: null, y: null };
  let tempHidden = false;
  let focusMinimal = false;
  let equippedAccessoryId = "";
  let equippedVoiceId = "";
  let isDraggingNow = false;
  let reactionTimer = null;
  let bubbleTimer = null;
  let onSavePrefs = null;
  const preloadedUrls = new Set();

  function preloadMascotImages(id) {
    const reg = window.ReviewGachaRegistry;
    const meta = reg && reg.findMascotMeta ? reg.findMascotMeta(id) : null;
    const imgs = meta && meta.images;
    if (!imgs || typeof imgs !== "object") return;
    Object.values(imgs).forEach((url) => {
      if (url && !preloadedUrls.has(url)) {
        preloadedUrls.add(url);
        const im = new Image();
        im.src = url;
      }
    });
  }

  function els() {
    return {
      root: document.getElementById("mascotWidget"),
      body: document.getElementById("mascotSvgBox"),
      bubble: document.getElementById("mascotBubble"),
      fallbackBubble: document.getElementById("fallbackEncourageBubble"),
      stageCard: document.getElementById("stageCard")
    };
  }

  function pickVoiceLine(eventKey, fallbackMood) {
    const reg = window.ReviewGachaRegistry;
    // 1) 优先使用已装备语音包的台词
    const vp = (reg && equippedVoiceId && reg.findVoicePack) ? reg.findVoicePack(equippedVoiceId) : null;
    const vpPool = vp && vp.lines && vp.lines[eventKey];
    if (Array.isArray(vpPool) && vpPool.length) {
      return vpPool[Math.floor(Math.random() * vpPool.length)];
    }
    // 2) 其次使用当前玩偶自身的专属角色台词（如弗糯糯 / 菲比啾比 / 爱弥斯）
    const meta = (reg && reg.findMascotMeta) ? reg.findMascotMeta(mascotId) : null;
    const charPool = meta && meta.lines && (meta.lines[eventKey] || meta.lines[fallbackMood]);
    if (Array.isArray(charPool) && charPool.length) {
      return charPool[Math.floor(Math.random() * charPool.length)];
    }
    // 3) 兜底使用通用台词
    return window.ReviewMascots ? window.ReviewMascots.randomLine(fallbackMood || eventKey) : "";
  }

  function renderAccessoryOverlay() {
    if (!equippedAccessoryId || !window.ReviewGachaRegistry) return "";
    const acc = window.ReviewGachaRegistry.findAccessory(equippedAccessoryId);
    if (!acc) return "";
    if (acc.overlayUrl) {
      return `<span class="mascot-acc-overlay acc-anchor-${acc.anchor || "head"}"><img src="${acc.overlayUrl}" alt="${acc.name}" /></span>`;
    }
    if (acc.overlaySvg) {
      return `<span class="mascot-acc-overlay acc-anchor-${acc.anchor || "head"}">${acc.overlaySvg}</span>`;
    }
    return "";
  }

  function render(opts) {
    const { root, body, bubble, fallbackBubble } = els();
    if (!root || !body) return;

    if (focusMinimal || mascotId === "none" || tempHidden) {
      root.classList.add("is-hidden");
      if (focusMinimal) {
        if (bubble) bubble.classList.remove("visible");
        if (fallbackBubble) fallbackBubble.classList.remove("visible");
      }
      return;
    }
    root.classList.remove("is-hidden");
    preloadMascotImages(mascotId);

    const def = (window.ReviewMascots && window.ReviewMascots.MASCOTS[mascotId]) ||
                (window.ReviewMascots && window.ReviewMascots.MASCOTS["mochi-cat"]);
    if (!def) return;

    const effectiveMood = (mood === "idle" && posState.mode === "perch") ? "perch" : mood;
    const keepDom = Boolean(opts && opts.keepDom);
    const existingImg = keepDom ? body.querySelector("img.mascot-custom-img") : null;
    const reg = window.ReviewGachaRegistry;
    const meta = reg && reg.findMascotMeta ? reg.findMascotMeta(mascotId) : null;

    // 拖动/摇晃期间若为图片玩偶，直接原地切换 src，绝不销毁 DOM 节点导致指针丢失或模型消失！
    if (existingImg && meta && meta.images) {
      const nextSrc = (effectiveMood === "happy" || effectiveMood === "celebrate")
        ? (meta.images.happy || meta.images.perch)
        : effectiveMood === "comfort"
          ? (meta.images.comfort || meta.images.perch)
          : effectiveMood === "dizzy"
            ? (meta.images.dizzy || meta.images.comfort || meta.images.perch)
            : (meta.images.perch || meta.images.happy);
      if (nextSrc && existingImg.getAttribute("src") !== nextSrc) {
        existingImg.onerror = () => {
          if (meta.images.perch && existingImg.getAttribute("src") !== meta.images.perch) {
            existingImg.src = meta.images.perch;
          }
        };
        existingImg.src = nextSrc;
      }
    } else {
      body.innerHTML = `<span class="mascot-base-layer">${def.render(effectiveMood)}</span>${renderAccessoryOverlay()}`;
      const img = body.querySelector("img.mascot-custom-img");
      if (img && meta && meta.images && meta.images.perch) {
        img.onerror = () => {
          if (img.getAttribute("src") !== meta.images.perch) img.src = meta.images.perch;
        };
      }
    }

    root.setAttribute("data-mood", effectiveMood);
    // 正在拖动时切勿用 perch 坐标覆盖当前自由拖动位置！
    if (isDraggingNow) {
      root.style.visibility = "";
    } else {
      applyPosition();
    }
  }

  function applyPosition() {
    const { root, stageCard } = els();
    if (!root || root.classList.contains("is-hidden")) return;

    if (posState.mode === "perch" && stageCard) {
      const rect = stageCard.getBoundingClientRect();
      if (rect.width > 60) {
        const targetX = Math.max(16, Math.min(window.innerWidth - 84, rect.right - 104));
        const targetY = rect.top - 49;
        root.style.visibility = targetY < 4 ? "hidden" : "";
        root.style.left = `${Math.round(targetX)}px`;
        root.style.top = `${Math.round(targetY)}px`;
        root.classList.add("is-perched");
        return;
      }
    }

    root.classList.remove("is-perched");
    root.style.visibility = "";
    const x = posState.x != null ? posState.x : window.innerWidth - 92;
    const y = posState.y != null ? posState.y : window.innerHeight - 104;
    const clampedX = Math.max(8, Math.min(window.innerWidth - 76, x));
    const clampedY = Math.max(42, Math.min(window.innerHeight - 72, y));
    root.style.left = `${Math.round(clampedX)}px`;
    root.style.top = `${Math.round(clampedY)}px`;
  }

  function say(text, durationMs) {
    if (focusMinimal) return;
    const { bubble, fallbackBubble } = els();
    clearTimeout(bubbleTimer);

    if (mascotId === "none") {
      if (fallbackBubble && text) {
        fallbackBubble.textContent = text;
        fallbackBubble.classList.add("visible");
        bubbleTimer = setTimeout(() => fallbackBubble.classList.remove("visible"), durationMs || 3800);
      }
      return;
    }

    if (!bubble || !text) return;
    bubble.textContent = text;
    bubble.classList.add("visible");
    bubbleTimer = setTimeout(() => bubble.classList.remove("visible"), durationMs || 3600);
  }

  function react(newMood, customText) {
    if (focusMinimal) return;
    mood = newMood || "idle";
    render({ keepDom: isDraggingNow });
    const soundEv = newMood === "happy" ? "correct" : newMood === "comfort" ? "wrong" : newMood === "celebrate" ? "celebrate" : "poke";
    let line = customText || pickVoiceLine(soundEv, mood);
    if (mascotId !== "none" && window.ReviewAudio && window.ReviewAudio.playMascotSound) {
      const spokenQuote = window.ReviewAudio.playMascotSound(mascotId, soundEv, { voicePackId: equippedVoiceId, line });
      if (!customText && spokenQuote) line = spokenQuote;
    }
    if (line) say(line, newMood === "comfort" ? 5000 : 3600);

    clearTimeout(reactionTimer);
    if (newMood === "happy" || newMood === "comfort" || newMood === "celebrate" || newMood === "dizzy") {
      reactionTimer = setTimeout(() => {
        mood = posState.mode === "perch" ? "perch" : "idle";
        render({ keepDom: isDraggingNow });
      }, 4200);
    }
  }

  function checkOverlapWithReadingZone() {
    const { root } = els();
    if (!root || root.classList.contains("is-hidden") || posState.mode === "perch") {
      if (root) root.classList.remove("reading-avoid");
      return;
    }
    const mRect = root.getBoundingClientRect();
    const zones = document.querySelectorAll(".reading-zone");
    let overlaps = false;
    zones.forEach((z) => {
      const zr = z.getBoundingClientRect();
      if (
        mRect.right > zr.left + 8 &&
        mRect.left < zr.right - 8 &&
        mRect.bottom > zr.top + 8 &&
        mRect.top < zr.bottom - 8
      ) {
        overlaps = true;
      }
    });
    root.classList.toggle("reading-avoid", overlaps);
  }

  function bindEvents() {
    const { root, body } = els();
    if (!root || !body) return;

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    let lastMoveX = 0;
    let dragAnnounced = false;
    let lastDir = 0;
    let shakeTurns = [];
    let lastShakeAt = 0;

    body.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      dragging = true;
      isDraggingNow = true;
      moved = false;
      dragAnnounced = false;
      lastDir = 0;
      shakeTurns = [];
      startX = e.clientX;
      startY = e.clientY;
      lastMoveX = e.clientX;
      const r = root.getBoundingClientRect();
      origLeft = r.left;
      origTop = r.top;
      try { body.setPointerCapture(e.pointerId); } catch (_) {}
      root.classList.add("is-dragging");
      root.style.visibility = "";
    });

    body.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      if (!moved) return;

      // 必须先更新自由坐标并清除 perch，防止摇晃触发 render 时被误判为 perch 越界隐藏！
      const nx = Math.max(8, Math.min(window.innerWidth - 72, origLeft + dx));
      const ny = Math.max(38, Math.min(window.innerHeight - 64, origTop + dy));
      posState = { mode: "free", x: nx, y: ny };
      root.classList.remove("is-perched");
      root.style.visibility = "";
      root.style.left = `${Math.round(nx)}px`;
      root.style.top = `${Math.round(ny)}px`;

      // 拖动开始瞬间触发拎起音效与气泡反馈
      if (!dragAnnounced) {
        dragAnnounced = true;
        const dragLine = pickVoiceLine("drag", "drag");
        window.ReviewAudio?.playMascotSound?.(mascotId, "drag", { voicePackId: equippedVoiceId, line: dragLine });
        say(dragLine, 2200);
      }

      const stepX = e.clientX - lastMoveX;
      const vx = Math.max(-18, Math.min(18, stepX * 0.9));
      lastMoveX = e.clientX;
      body.style.transform = `scale(1.06) rotate(${vx.toFixed(1)}deg)`;

      // 实时晃动检测：550ms 内水平方向快速折返 >= 3 次即触发「被晃晕」交互反馈与专属音效
      if (Math.abs(stepX) >= 6) {
        const dir = stepX > 0 ? 1 : -1;
        const now = Date.now();
        if (lastDir && dir !== lastDir) {
          shakeTurns = shakeTurns.filter((t) => now - t < 550);
          shakeTurns.push(now);
          if (shakeTurns.length >= 3 && now - lastShakeAt > 1200) {
            lastShakeAt = now;
            shakeTurns = [];
            mood = "dizzy";
            render({ keepDom: true });
            const shakeLine = pickVoiceLine("shake", "shake");
            window.ReviewAudio?.playMascotSound?.(mascotId, "shake", { voicePackId: equippedVoiceId, line: shakeLine });
            say(shakeLine, 3200);
            clearTimeout(reactionTimer);
            reactionTimer = setTimeout(() => {
              mood = posState.mode === "perch" ? "perch" : "idle";
              render({ keepDom: isDraggingNow });
            }, 2600);
          }
        }
        lastDir = dir;
      }
    });

    function finishDrag(e, cancelled) {
      if (!dragging) return;
      dragging = false;
      isDraggingNow = false;
      body.style.transform = "";
      root.classList.remove("is-dragging");
      root.style.visibility = "";
      if (e && e.pointerId != null) {
        try { body.releasePointerCapture(e.pointerId); } catch (_) {}
      }

      if (cancelled) {
        applyPosition();
        return;
      }

      if (!moved) {
        // 点击 / 戳一戳：触发角色专属拟声/语音 + 果冻弹跳（若命中隐藏语音或单曲独播，气泡同步展示该台词）
        const m = posState.mode === "perch" ? "perch" : "idle";
        let pokeLine = pickVoiceLine("poke", m) || "加油加油！";
        if (window.ReviewAudio && window.ReviewAudio.playMascotSound) {
          const spokenQuote = window.ReviewAudio.playMascotSound(mascotId, "poke", { voicePackId: equippedVoiceId, line: pokeLine });
          if (spokenQuote) pokeLine = spokenQuote;
        } else if (window.ReviewAudio) {
          window.ReviewAudio.play("poke");
        }
        root.classList.remove("poke-bounce");
        void root.offsetWidth;
        root.classList.add("poke-bounce");
        say(pokeLine);
        return;
      }

      // Check magnetic snap to top edge of #stageCard ("趴在题目文字框上沿")
      const { stageCard } = els();
      if (stageCard) {
        const sr = stageCard.getBoundingClientRect();
        const mr = root.getBoundingClientRect();
        const nearTopEdge = Math.abs(mr.bottom - sr.top) < 34 && mr.right > sr.left + 20 && mr.left < sr.right - 20;
        if (nearTopEdge) {
          posState = { mode: "perch", x: null, y: null };
          if (mood !== "dizzy") mood = "perch";
          render();
          say("趴好啦～我在这儿陪你审题！");
        }
      }

      checkOverlapWithReadingZone();
      if (onSavePrefs) onSavePrefs({ mascot_pos: posState });
    }

    body.addEventListener("pointerup", (e) => finishDrag(e, false));
    body.addEventListener("pointercancel", (e) => finishDrag(e, true));
    body.addEventListener("lostpointercapture", () => {
      if (dragging) finishDrag(null, true);
    });

    window.addEventListener("resize", () => applyPosition());
    window.addEventListener("scroll", () => {
      if (posState.mode === "perch") applyPosition();
    }, true);

    // Lively pupil eye-tracking + reading-zone anti-occlusion
    let gazeFrame = 0;
    document.addEventListener("mousemove", (e) => {
      if (gazeFrame || document.documentElement.classList.contains("no-motion") ||
          matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      gazeFrame = requestAnimationFrame(() => {
        gazeFrame = 0;
      const { root: r, body: b } = els();
      if (!r || r.classList.contains("is-hidden")) return;

      const pupils = b && b.querySelector(".mascot-pupils");
      if (pupils && !dragging) {
        const mr = r.getBoundingClientRect();
        const cx = mr.left + mr.width / 2;
        const cy = mr.top + mr.height / 2;
        const ang = Math.atan2(e.clientY - cy, e.clientX - cx);
        const dist = Math.min(2.2, Math.hypot(e.clientX - cx, e.clientY - cy) / 90);
        pupils.setAttribute("transform", `translate(${(Math.cos(ang) * dist).toFixed(2)}, ${(Math.sin(ang) * dist).toFixed(2)})`);
      }

      if (posState.mode === "perch" || dragging) return;
      const inReading = e.target && e.target.closest && e.target.closest(".reading-zone");
      if (inReading) checkOverlapWithReadingZone();
      else r.classList.remove("reading-avoid");
      });
    });
  }

  window.ReviewMascotController = {
    init(prefs, saveCallback) {
      onSavePrefs = saveCallback;
      mascotId = (prefs && prefs.mascot_id) || "mochi-cat";
      posState = (prefs && prefs.mascot_pos) || { mode: "perch", x: null, y: null };
      focusMinimal = !!(prefs && prefs.focus_minimal);
      equippedAccessoryId = (prefs && prefs.gacha_wallet && prefs.gacha_wallet.equipped_accessory) || "";
      equippedVoiceId = (prefs && prefs.gacha_wallet && prefs.gacha_wallet.equipped_voice) || "";
      bindEvents();
      render();
    },
    syncPrefs(prefs) {
      if (!prefs) return;
      focusMinimal = !!prefs.focus_minimal;
      equippedAccessoryId = (prefs.gacha_wallet && prefs.gacha_wallet.equipped_accessory) || "";
      equippedVoiceId = (prefs.gacha_wallet && prefs.gacha_wallet.equipped_voice) || "";
      if (prefs.mascot_id) mascotId = prefs.mascot_id;
      render();
    },
    setMascot(id) {
      tempHidden = false;
      mascotId = id || "none";
      render();
      if (mascotId !== "none" && !focusMinimal) {
        say(`嗨！我是${(window.ReviewMascots.MASCOTS[mascotId] || {}).name || "陪学伙伴"}～`);
      }
    },
    resetPerch() {
      posState = { mode: "perch", x: null, y: null };
      mood = "perch";
      render();
      if (onSavePrefs) onSavePrefs({ mascot_pos: posState });
    },
    toggleTempHide() {
      if (focusMinimal) return true;
      tempHidden = !tempHidden;
      render();
      return tempHidden;
    },
    refreshPosition() {
      requestAnimationFrame(() => applyPosition());
    },
    react,
    say
  };
})();
