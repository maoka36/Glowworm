/* -*- coding: utf-8 -*-
 * Chapter/final card banks, rarity faces, album, achievement poster.
 * Front: question + short hint. Back: explanation only.
 */
(function () {
  "use strict";

  let activeFilter = "ALL";
  let lastDrawKey = "";
  let albumFlipId = "";
  const escapeText = (value) => String(value ?? "").replace(/&/g, "&amp;")
    .replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const LOOKS = ["aurora", "gilt", "nova", "lacquer", "enamel", "cobalt", "botanical", "silk", "amber", "linen", "kraft", "paper", "plain", "newsprint", "slate"];

  function fmtText(s) {
    return window.ReviewMath ? window.ReviewMath.renderInlineText(s || "") : escapeText(s);
  }

  function lookOf(card, idx) {
    return (card && card.look) || LOOKS[idx % LOOKS.length];
  }

  function cardFromQuestion(q, course, idx) {
    const cards = (course && course.cards) || [];
    const found = cards.find((c) => c.question_id === q.id);

    const topic = ((course && course.topics) || []).find((t) => t.id === q.topic_id) || {};
    return {
      card_id: `CARD-${String(idx + 1).padStart(2, "0")}`,
      question_id: q.id,
      topic_id: q.topic_id,
      title: topic.title || q.id,
      look: LOOKS[idx % LOOKS.length],
      stem: q.stem,
      hint: q.hint,
      answer: q.answer,
      explanation: q.explanation,
      steps: q.steps || [],
      options: q.options || [],
      type: q.type,
      rarity: topic.rarity || "SSR",
      rank_badge: topic.rarity || "SSR",
      collected: false,
      ...found,
      artwork: q.artwork || topic.artwork || window.ReviewCardArt?.selectPlate(topic.title, q.type, course.course_title)
    };
  }

  const TYPE_META = {
    choice: { label: "选择题", hint: "思路提示", placeholder: "" },
    fill: { label: "填空题", hint: "填空提示", placeholder: "填写空缺…" },
    preposition: { label: "介词题", hint: "介词提示", placeholder: "填写介词或词尾…" },
    pattern: { label: "句型题", hint: "句型提示", placeholder: "写出完整句子…" }
  };

  function questionType(q, card) {
    const raw = String((q && q.type) || (card && card.type) || "fill").toLowerCase();
    if (raw === "open" || raw === "blank") return "fill";
    if (raw === "prep") return "preposition";
    if (raw === "sentence" || raw === "sentence_pattern") return "pattern";
    return TYPE_META[raw] ? raw : "fill";
  }

  function safeHint(q, card) {
    const hint = String((q && q.hint) || (card && card.hint) || "").trim();
    const answer = String((q && q.answer) || (card && card.answer) || "").trim();
    const type = questionType(q, card);
    const fallback = {
      choice: "先读题干条件，再比较各选项的差别。不要先看哪个最眼熟。",
      fill: "先看空格前后的词，再判断空缺该怎么填。",
      preposition: "先找句子里的介词和后面的名词，再判断空缺。不要先猜词尾。",
      pattern: "先抓住句型骨架和要表达的意思，再组织完整句子。"
    };
    if (!hint) return fallback[type];
    const alternatives = Array.isArray(q?.accepted_answers) ? q.accepted_answers : [];
    if ([answer, ...alternatives].some(a => String(a).length >= 2 &&
      hint.toLowerCase().includes(String(a).toLowerCase()))) return fallback[type];
    return hint;
  }

  function faceFrontHtml(card, q, fb, interactive, compact) {
    const options = (q && q.options) || card.options || [];
    const hasOptions = !compact && options.length > 0;
    const qtype = questionType(q, card);
    const meta = TYPE_META[qtype] || TYPE_META.fill;
    const optionsHtml = hasOptions
      ? `<div class="play-card-options">
          ${options.map((opt, i) => {
            const raw = String(opt).trim();
            const match = raw.match(/^([A-Z])[.、:：)）．]\s*/i);
            const key = match ? match[1].toUpperCase() : String.fromCharCode(65+i);
            const label = match ? raw : key + ". " + raw;
            const ref = String(q?.answer || card.answer || "").trim().toUpperCase();
            const correct = fb && [key,raw.toUpperCase(),raw.slice(match?.[0].length || 0).toUpperCase()].includes(ref);
            const chosen = fb && String(fb.user_answer).toUpperCase() === key;
            const cls = "option-btn" + (correct ? " is-correct" : chosen && !fb.correct ? " is-wrong" : "");
            return interactive
              ? `<button class="${cls}" data-opt-idx="${i}" data-key="${escapeText(key)}" ${fb?"disabled":""}>${fmtText(label)}</button>`
              : `<div class="${cls}">${fmtText(label)}</div>`;
          }).join("")}
        </div>`
      : (interactive
        ? `<div class="open-answer-box">
            <label class="answer-label" for="openAnswerInput">${qtype === "pattern" ? "写出句子" : "填写空缺"}</label>
            <input id="openAnswerInput" class="clean-input" type="text" placeholder="${meta.placeholder}" value="${escapeText(fb?.user_answer)}" ${fb ? "readonly" : ""} />
            ${!fb ? `<button id="submitOpenLocalBtn" class="btn-primary">提交答案</button>` : ""}
          </div>`
        : "");

    return `
      <div class="play-card-kicker">
        <span class="rarity-badge rarity-${escapeText(card.rarity || "S")}">${escapeText(card.rarity || card.rank_badge || "S")}</span>
        <span class="type-badge">${meta.label}</span>
        <span class="card-topic">${escapeText(card.title || card.topic_id)}</span>
      </div>
      <div class="play-card-stem reading-zone">${fmtText((q && q.stem) || card.stem || "")}</div>
      ${optionsHtml}
      ${compact && options.length ? `<div class="play-card-mini-opts">${options.length} 个选项</div>` : ""}
      <div class="play-card-hint">
        <span>${meta.hint}</span>
        <p>${fmtText(safeHint(q, card))}</p>
      </div>
    `;
  }

  function faceBackHtml(card, q) {
    const explanation = (q && q.explanation) || card.explanation || "";
    const steps = (q && q.steps) || card.steps || [];
    return `
      <div class="play-card-kicker">
        <span>卡背 · 解析</span>
        <span class="rarity-badge rarity-${escapeText(card.rarity || "S")}">${escapeText(card.rarity || "S")}</span>
      </div>
      <div class="play-card-explain reading-zone">${fmtText(explanation)}</div>
      ${steps.map((s, i) => `<div class="play-card-step"><strong>Step ${i + 1}.</strong> ${fmtText(s)}</div>`).join("")}
    `;
  }

  function playCardHtml(card, idx, opts) {
    const look = lookOf(card, idx);
    return `
      <article class="play-card ${opts.flipped ? "is-flipped" : ""} ${card.foil_plus ? "foil" : ""} ${opts.mini ? "is-mini" : ""}"
        data-look="${escapeText(look)}" data-rarity="${escapeText(card.rarity || "S")}" data-card-id="${escapeText(card.card_id)}" data-question-id="${escapeText(card.question_id)}">
        <div class="play-card-cast" aria-hidden="true"></div>
        <div class="play-card-inner">
          <div class="play-card-edge" aria-hidden="true"></div>
          <div class="play-card-face play-card-front" ${opts.flipped ? "inert" : ""}>
            <div class="play-card-print">${opts.frontHtml}</div>
          </div>
          <div class="play-card-face play-card-back" ${opts.flipped ? "" : "inert"}>
            <div class="play-card-print">${opts.backHtml}</div>
          </div>
          <div class="play-card-gloss" aria-hidden="true"></div>
        </div>
      </article>
    `;
  }

  // Only one model may own the canvas. Leaving the question cancels the
  // animation and releases its observers, handlers and completion callback.
  let activeModel = null;
  function closeModel() { activeModel?.(); }

  function presentModel(container, card, helpers, auto) {
    closeModel();
    const arena = container.querySelector(".draw-arena");
    const slot = arena.querySelector(".draw-card-slot");
    const inspect = container.querySelector("#inspectModel");
    const panel = document.createElement("section");
    panel.className = "model-panel";
    panel.setAttribute("aria-label", "题卡外观");
    panel.innerHTML = `
      <div class="model-space"></div>
      <div class="model-actions">
        ${auto ? '<button id="skipAlways">以后直接答题</button><button id="skipDrawBtn">跳过动画</button>' :
        '<button id="modelFlip">翻面</button><button id="modelReset">复位</button><button id="modelBack">返回题卡</button>'}
      </div>`;
    arena.appendChild(panel);
    arena.classList.add("is-viewing");
    slot.inert = true;
    inspect.disabled = true;
    let model, timer;
    function onEscape(e) { if (e.key === "Escape") finish(); }
    function finish() {
      if (activeModel !== finish) return;
      const restoreFocus = panel.contains(document.activeElement);
      activeModel = null;
      clearTimeout(timer);
      document.removeEventListener("keydown", onEscape);
      model?.destroy();
      panel.remove();
      slot.inert = false;
      inspect.disabled = false;
      arena.classList.remove("is-viewing");
      if (restoreFocus) inspect.focus({preventScroll:true});
    }
    activeModel = finish;
    document.addEventListener("keydown", onEscape);
    try {
      const host = panel.querySelector(".model-space");
      const pattern = window.ReviewCardArt.mix(card.printId || card.question_id, card.artwork, helpers.deckStyle?.());
      model = window.ReviewCard3D.mount(host, card.rarity, {...pattern, onLoss:finish});
      if (auto) {
        if (model.flat) { finish(); return; }
        host.inert = true;
        panel.querySelector("#skipDrawBtn").onclick = finish;
        panel.querySelector("#skipAlways").onclick = () => {
          finish();
          helpers.setSkipDraw(true);
        };
        // Also end a suspended draw after the window has been backgrounded.
        timer = setTimeout(finish, 2600);
        model.show(card.rarity, true, () => {
          clearTimeout(timer);
          timer = setTimeout(finish, 320);
        });
        window.ReviewAudio?.play("gacha_gold");
      } else {
        panel.querySelector("#modelFlip").onclick = model.flip;
        panel.querySelector("#modelReset").onclick = model.reset;
        panel.querySelector("#modelBack").onclick = finish;
        const note = document.createElement("span");
        note.className = "model-note";
        note.textContent = model.flat ? "平面预览" : "拖动卡片旋转";
        panel.prepend(note);
        host.querySelector("canvas").focus({preventScroll:true});
      }
    } catch (error) {
      finish();
      if (!auto) helpers.toast("暂时无法预览，仍可继续答题");
      console.warn(error);
    }
  }

  function bindDrawControls(container, fb, helpers) {
    let sending = false;
    async function submit(answer) {
      if (fb || activeModel || sending) return;
      sending = true;
      try {
        const res = await helpers.localInteract({ type: "grade_local", user_answer: answer,
          question_id: container.querySelector(".play-card").dataset.questionId });
        if (!res?.ok) sending = false;
      } catch (error) {
        sending = false;
        helpers.toast("提交失败，请重试");
      }
    }
    container.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        submit(btn.dataset.key);
      });
    });

    const submitOpenAnswer = () => {
      const ans = ((document.getElementById("openAnswerInput") || {}).value || "").trim();
      if (!ans) {
        helpers.toast("请先填写答案");
        return;
      }
      submit(ans);
    };
    const openLocalBtn = document.getElementById("submitOpenLocalBtn");
    if (openLocalBtn) openLocalBtn.onclick = submitOpenAnswer;
    const openInput = document.getElementById("openAnswerInput");
    if (openInput && !fb) {
      openInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          submitOpenAnswer();
        }
      });
    }

    const flipBtn = document.getElementById("flipCardBtn");
    const playCard = container.querySelector(".play-card");
    if (flipBtn && playCard) {
      flipBtn.onclick = () => {
        const back = playCard.classList.toggle("is-flipped");
        playCard.querySelector(".play-card-front").inert = back;
        playCard.querySelector(".play-card-back").inert = !back;
        flipBtn.textContent = playCard.classList.contains("is-flipped") ? "看正面" : "翻到背面";
        if (window.ReviewAudio) window.ReviewAudio.play("click");
      };
    }

    const nextBtn = document.getElementById("nextLinearBtn");
    if (nextBtn) nextBtn.onclick = () => helpers.localInteract({ type: "next_bank_question" });
  }

  function renderDrawStage(container, state, helpers) {
    closeModel();
    const course = state.course || {};
    const runtime = state.runtime || {};
    const q = runtime.current_question;
    const fb = runtime.feedback;
    const isFinal = runtime.stage === "mixed_quiz";
    const queue = isFinal
      ? (runtime.mixed_queue || [])
      : ((runtime.chapter_queue && runtime.chapter_queue.length)
        ? runtime.chapter_queue
        : ((course.questions || []).filter((item) => item.topic_id === runtime.active_topic_id && !item.teaching && item.role !== "teaching")));
    const idx = isFinal
      ? (runtime.mixed_index || 0)
      : Math.max(0, queue.findIndex((item) => item.id === (q && q.id)));
    const isLast = idx + 1 >= queue.length;
    const remain = Math.max(0, queue.length - idx - 1);
    const drawTotal = course.draw_total || ((course.chapter_bank_count || (course.questions || []).length) + (course.final_bank_count || (course.final_questions || []).length));
    const drawCount = course.draw_count || 0;

    if (!q) {
      container.innerHTML = `<div style="padding:18px 0;text-align:center;color:var(--text-muted)">这一库暂无题卡。</div>`;
      return;
    }

    const card = cardFromQuestion(q, course, idx);
    card.printId = [state.course_slug, q.id].join("/");
    const drawKey = JSON.stringify([state.course_slug, runtime.stage, q.id, idx]);
    const flipped = !!fb;
    const playEntrance = drawKey !== lastDrawKey && !fb && !state.prefs?.skip_draw &&
      window.ReviewCard3D && !window.ReviewCard3D.reduced();
    lastDrawKey = drawKey;
    const title = isFinal
      ? `终章抽卡 · 第 ${idx + 1} / ${Math.max(1, queue.length)} 张`
      : `章节抽卡 · 第 ${idx + 1} / ${Math.max(1, queue.length)} 张`;

    container.innerHTML = `
      <div class="final-draw">
        <div class="topic-headline">
          <span style="font-size:15px;font-weight:700;color:var(--text-main)">${title}</span>
          <button class="btn-ghost inspect-model" id="inspectModel" type="button">✧ 查看 3D 卡</button>
        </div>
        <div class="draw-arena">
          <div class="draw-card-slot">
            ${playCardHtml(card, idx, {
              flipped,
              frontHtml: faceFrontHtml(card, q, fb, true),
              backHtml: fb ? faceBackHtml(card, q) : ""
            })}
          </div>
        </div>
        ${fb ? `<div class="feedback-banner ${fb.correct ? "ok" : "err"} reading-zone">
          <div style="font-weight:650">${fb.correct ? "✓ 回答正确，卡片已翻面" : "✗ 关键易错点定位："}</div>
          ${!fb.correct && fb.error_spot ? `<div class="error-spot-highlight">${fmtText(fb.error_spot)}</div>` : ""}
        </div>` : ""}
        <div class="action-row">
          <span style="font-size:12px;color:var(--text-muted)">已收集 ${drawCount} / ${drawTotal} 张 · ${remain ? "剩余 " + remain + " 张" : "本轮最后一张"}</span>
          <div style="display:flex;gap:8px;align-items:center">
            ${fb ? `<button id="flipCardBtn" class="btn-ghost">${flipped ? "看正面" : "翻到背面"}</button>` : ""}
            ${fb ? `<button id="nextLinearBtn" class="btn-primary">${isFinal && isLast ? "完成抽卡 · 打开卡册 ✦" : (isLast && !isFinal ? "本节抽卡完成" : "收入并抽下一张 →")}</button>` : ""}
          </div>
        </div>
      </div>
    `;

    const inspect = container.querySelector("#inspectModel");
    inspect.hidden = !window.ReviewCard3D;
    inspect.onclick = () => presentModel(container, card, helpers, false);
    if (playEntrance) presentModel(container, card, helpers, true);
    bindDrawControls(container, fb, helpers);

    const nextBtn = document.getElementById("nextLinearBtn");
    if (nextBtn && !isFinal && isLast && fb) {
      nextBtn.onclick = () => helpers.localInteract({
        type: "select_topic",
        topic_id: runtime.active_topic_id,
        stage: "teach_ai",
        reset_teach: true
      });
    }
  }

  function raritySummaryHtml(course) {
    const counts = course.rarity_counts || {};
    return `
      <div class="achievement-strip">
        <strong>抽卡成就</strong>
        <span>UR ${counts.UR || 0}</span>
        <span>SSR ${counts.SSR || 0}</span>
        <span>SR ${counts.SR || 0}</span>
        <span>S ${counts.S || 0}</span>
        <span>普通 ${counts.R || 0}</span>
      </div>
    `;
  }

  function renderAlbumStage(container, state, helpers) {
    const course = state.course || {};
    closeModel();
    const shown = (course.cards || []).filter((c) => c.collected !== false);

    const filtered = shown.filter((c) => {
      if (activeFilter === "CORE") return c.rarity === "UR" || c.rarity === "SSR";
      if (activeFilter === "KEY") return c.rarity === "SR";
      if (activeFilter === "BASE") return c.rarity === "S" || c.rarity === "R";
      return true;
    });

    container.innerHTML = `
      <div>
        <div class="topic-headline">
          <span style="font-weight:650;color:var(--text-main)">✦ 已收集题卡 · ${escapeText(course.course_title)}</span>
          <button id="celebrateCardsBtn" class="btn-link-muted">🎉 庆祝通关</button>
        </div>
        ${course.achievement_unlocked ? raritySummaryHtml(course) : ""}
        <p class="album-lead">卡册里是已抽到并收入的题卡。点一张可翻面：正面题目和短提示，背面只看解析。</p>
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin:8px 0 12px">
          <div class="chip-grid">
            <button class="choice-chip ${activeFilter === "ALL" ? "active" : ""}" data-cfilter="ALL">全部 (${shown.length})</button>
            <button class="choice-chip ${activeFilter === "CORE" ? "active" : ""}" data-cfilter="CORE">核心 UR/SSR</button>
            <button class="choice-chip ${activeFilter === "KEY" ? "active" : ""}" data-cfilter="KEY">重点 SR</button>
            <button class="choice-chip ${activeFilter === "BASE" ? "active" : ""}" data-cfilter="BASE">S / 普通</button>
          </div>
        </div>
        <div class="album-grid reading-zone">
          ${filtered.map((c, idx) => playCardHtml(c, idx, {
            mini: true,
            flipped: albumFlipId === c.card_id,
            frontHtml: faceFrontHtml(c, c, null, false, true),
            backHtml: faceBackHtml(c, c)
          })).join("")}
        </div>
        <div class="action-row">
          <button id="remixedQuizBtn" class="btn-ghost">再抽一轮终章题卡</button>
          <button id="exportPosterBtn" class="btn-primary">导出海报图片</button>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-cfilter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.getAttribute("data-cfilter") || "ALL";
        if (window.ReviewAudio) window.ReviewAudio.play("click");
        renderAlbumStage(container, state, helpers);
      });
    });

    container.querySelectorAll(".play-card.is-mini").forEach((el) => {
      el.addEventListener("click", () => {
        const id = el.getAttribute("data-card-id") || "";
        albumFlipId = albumFlipId === id ? "" : id;
        if (window.ReviewAudio) window.ReviewAudio.play("click");
        renderAlbumStage(container, state, helpers);
      });
    });

    const celBtn = document.getElementById("celebrateCardsBtn");
    if (celBtn) {
      celBtn.addEventListener("click", () => {
        if (window.ReviewAudio) window.ReviewAudio.play("gacha_gold");
        if (window.ReviewMascotController) {
          window.ReviewMascotController.react("celebrate", "题卡都收进卡册了！期末稳稳拿下 🎉");
        }
      });
    }

    const remixBtn = document.getElementById("remixedQuizBtn");
    if (remixBtn) {
      remixBtn.addEventListener("click", () => helpers.closeAlbumAndRun({ type: "set_stage", stage: "mixed_quiz" }));
    }

    const posterBtn = document.getElementById("exportPosterBtn");
    if (posterBtn) {
      posterBtn.addEventListener("click", async () => {
        const res = await helpers.postJSON("/api/export-poster", {});
        if (res && res.ok) {
          helpers.toast(`已导出海报：${res.path}`);
          window.open("/api/download-poster", "_blank");
        }
      });
    }
  }

  window.ReviewCardsView = {
    closeModel,
    renderAlbumStage,
    renderDrawStage
  };
})();
