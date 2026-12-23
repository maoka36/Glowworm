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
  let reactionTimer = null;
  let bubbleTimer = null;
  let onSavePrefs = null;

  function els() {
    return {
      root: document.getElementById("mascotWidget"),
      body: document.getElementById("mascotSvgBox"),
      bubble: document.getElementById("mascotBubble"),
      fallbackBubble: document.getElementById("fallbackEncourageBubble"),
      stageCard: document.getElementById("stageCard")
    };
  }

  function render() {
    const { root, body } = els();
    if (!root || !body) return;

    if (mascotId === "none" || tempHidden) {
      root.classList.add("is-hidden");
      return;
    }
    root.classList.remove("is-hidden");

    const def = (window.ReviewMascots && window.ReviewMascots.MASCOTS[mascotId]) ||
                (window.ReviewMascots && window.ReviewMascots.MASCOTS["mochi-cat"]);
    if (!def) return;

    const effectiveMood = (mood === "idle" && posState.mode === "perch") ? "perch" : mood;
    body.innerHTML = def.render(effectiveMood);
    root.setAttribute("data-mood", effectiveMood);
    applyPosition();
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
    mood = newMood || "idle";
    render();
    const line = customText || (window.ReviewMascots ? window.ReviewMascots.randomLine(mood) : "");
    if (line) say(line, newMood === "comfort" ? 5000 : 3600);

    clearTimeout(reactionTimer);
    if (newMood === "happy" || newMood === "comfort" || newMood === "celebrate") {
      reactionTimer = setTimeout(() => {
        mood = posState.mode === "perch" ? "perch" : "idle";
        render();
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
    body.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      lastMoveX = e.clientX;
      const r = root.getBoundingClientRect();
      origLeft = r.left;
      origTop = r.top;
      body.setPointerCapture(e.pointerId);
      root.classList.add("is-dragging");
    });

    body.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      if (!moved) return;

      const vx = Math.max(-14, Math.min(14, (e.clientX - lastMoveX) * 0.85));
      lastMoveX = e.clientX;
      body.style.transform = `scale(1.06) rotate(${vx.toFixed(1)}deg)`;

      const nx = Math.max(8, Math.min(window.innerWidth - 72, origLeft + dx));
      const ny = Math.max(38, Math.min(window.innerHeight - 64, origTop + dy));
      posState = { mode: "free", x: nx, y: ny };
      root.classList.remove("is-perched");
      root.style.left = `${Math.round(nx)}px`;
      root.style.top = `${Math.round(ny)}px`;
    });

    body.addEventListener("pointerup", (e) => {
      if (!dragging) return;
      dragging = false;
      body.style.transform = "";
      root.classList.remove("is-dragging");
      try { body.releasePointerCapture(e.pointerId); } catch (_) {}

      if (!moved) {
        // Clicked / poked!
        if (window.ReviewAudio) window.ReviewAudio.play("poke");
        root.classList.remove("poke-bounce");
        void root.offsetWidth;
        root.classList.add("poke-bounce");
        const m = posState.mode === "perch" ? "perch" : "idle";
        say(window.ReviewMascots ? window.ReviewMascots.randomLine(m) : "加油加油！");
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
          mood = "perch";
          render();
          say("趴好啦～我在这儿陪你审题！");
        }
      }

      checkOverlapWithReadingZone();
      if (onSavePrefs) onSavePrefs({ mascot_pos: posState });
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
      bindEvents();
      render();
    },
    setMascot(id) {
      tempHidden = false;
      mascotId = id || "none";
      render();
      if (mascotId !== "none") {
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
