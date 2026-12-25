/* -*- coding: utf-8 -*-
 * Single-Track Linear Unlocking Controller + Zero-Threshold First-Time Onboarding
 * - Compatible with Antigravity (local CLI), Dify (HTTP API), and Doubao/Web AI (1-click paste JSON block)
 * - No top stage-tab bar; progresses linearly:
 *   Chapter Questions -> Unlocks "模拟教 AI" -> Unlocks Next Topic -> Unlocks Final Mixed Quiz -> Unlocks Card Album!
 * - Typographic font-size hierarchy instead of printing "权重" words.
 */
(function () {
  "use strict";

  if (window.__NATIVE_MAC_WINDOW__) {
    document.documentElement.classList.add("native-mac");
  }

  let appState = null;
  let lastFeedbackKey = "";
  let lastModalKey = "";
  let lastRewardKey = "";
  let selectedIntent = "practice_variant";
  let selectedOutlineTopicId = "";
  let toastTimer = null;
  let albumOverrideOpen = false;
  let onboardingOverrideOpen = false;
  let courseDraft = "";
  let buildLang = "";
  let clozeDraft = { qid: "", vals: [] }; // 多空题填到一半的内容，页面重绘后保留
  let multiPick = { qid: "", keys: new Set() }; // 多选题的勾选状态，页面重绘后保留
  let mapSelection = { slug: "", id: "" };
  let startUploadChosen = false;
  let genShownCells = 0;
  let genCellTimer = null;
  let genScreenOpen = false;
  const collapsedExplainQids = new Set();

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (s) => (window.ReviewMath ? window.ReviewMath.renderInlineText(s || "") : String(s || ""));

  // 正文维护在 references/bootstrap-prompt.md，服务端会填入当前档位
  async function fetchBootstrapPrompt(lang) {
    try {
      const res = await (await fetch(`/api/bootstrap-prompt?lang=${encodeURIComponent(lang || "")}`)).json();
      return (res && res.prompt) || "";
    } catch (_) {
      return "";
    }
  }

  async function postJSON(url, data) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data || {})
      });
      return await r.json();
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  }

  function toast(msg, ms) {
    const el = document.getElementById("toastMsg");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms || 2800);
  }

  async function copyToClipboard(text) {
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nativeHost) {
      try {
        window.webkit.messageHandlers.nativeHost.postMessage({ type: "copyText", text });
        return true;
      } catch (_) {}
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) {}
    ta.remove();
    return ok;
  }

  async function savePrefs(partial) {
    if (appState?.prefs) Object.assign(appState.prefs, partial);
    const res = await postJSON("/api/prefs", partial);

    return res;
  }

  async function setSkipDraw(value) {
    const skipEl = document.getElementById("skipDrawToggle");
    if (skipEl) skipEl.checked = value;
    if (appState?.prefs) appState.prefs.skip_draw = value;
    if (value) window.ReviewCardsView.closeModel();
    const result = await savePrefs({skip_draw: value});
    if (!result?.prefs) toast("暂时无法保存偏好，本次仍可继续答题");
    else toast(value ? "已跳过后续抽卡动画，可在设置中恢复" : "已恢复抽卡动画");
  }

  async function localInteract(payload) {
    const res = await postJSON("/api/local-interact", payload);
    if (res && res.ok === false && res.error) {
      toast(res.error, 3400);
      if (window.ReviewAudio) window.ReviewAudio.play("wrong");
    }
    return res;
  }

  function shareResult(res) {
    if (!res?.ok) return toast(res?.error || "导出失败");
    const names = [res.skill_zip, res.course_md, res.course_zip].filter(Boolean)
      .map(path => path.replaceAll(String.fromCharCode(92), "/").split("/").pop());
    toast("已导出 " + names.join("、") + (res.course_md ? "" : "（当前没有课程包）"), 5200);
  }

  async function queueAgentPrompt(kind, promptText, extra) {
    const copied = await copyToClipboard(promptText);
    await postJSON("/api/action", {
      kind,
      course: appState && appState.course_slug,
      topic_id: appState && appState.runtime && appState.runtime.active_topic_id,
      prompt: promptText,
      ...(extra || {})
    });
    if (!copied) return toast("未能写入剪贴板，请直接在对话里说明需求");
    toast(kind === "start_upload" ? "说明已复制。请在对话里粘贴并附上讲义或笔记。" :
      kind === "start_shared" ? "说明已复制。请在对话里粘贴并附上课程日志或压缩包。" :
      "指令已复制，请粘贴到对话里");
  }

  function buildFullOutlineAndSummaryText(course) {
    const topics = (course && course.topics) || [];
    const lines = [`# ${course.course_title} · 完整考纲与个人通关总结`, ""];
    topics.forEach((t, idx) => {
      lines.push(`## ${idx + 1}. [${t.id}] ${t.title}`);
      if (t.key_formula) lines.push(`- 核心公式/母题：$${t.key_formula}$`);
      (t.core_points || []).forEach((p) => lines.push(`- ${p}`));
      if (t.last_error_spot) lines.push(`- 易错提醒：${t.last_error_spot}`);
      else if (t.pitfalls) lines.push(`- 常见避坑：${t.pitfalls}`);
      if (t.user_summary) lines.push(`- 我的讲清总结：${t.user_summary}`);
      lines.push("");
    });
    return lines.join("\n");
  }

  /* Typographic font-size weight hierarchy (NO "权重" words displayed!) */
  function applyPrefsToUI(prefs, course) {
    if (!prefs) return;
    const theme = prefs.theme || "minimal-bw";
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.classList.toggle("no-motion", !!prefs.no_motion);

    const noMotionEl = document.getElementById("noMotionToggle");
    if (noMotionEl) noMotionEl.checked = !!prefs.no_motion;

    const focusMinimal = !!prefs.focus_minimal;
    document.documentElement.classList.toggle("focus-minimal", focusMinimal);
    const focusEl = document.getElementById("focusMinimalToggle");
    if (focusEl) focusEl.checked = focusMinimal;

    const freePreview = !!prefs.free_preview_gacha;
    const freeEl = document.getElementById("freePreviewToggle");
    if (freeEl) freeEl.checked = freePreview;

    const tolerantLang = prefs.tolerant_lang_match !== undefined ? !!prefs.tolerant_lang_match : true;
    const tolEl = document.getElementById("tolerantLangToggle");
    if (tolEl) tolEl.checked = tolerantLang;

    const deckEl = document.getElementById("deckStyle");
    if (deckEl) deckEl.value = prefs.deck_style || "auto";
    const fBorder = prefs.formula_border !== undefined ? !!prefs.formula_border : true;
    document.body.classList.toggle("formula-bordered", fBorder);
    const fbEl = document.getElementById("formulaBorderToggle");
    if (fbEl) fbEl.checked = fBorder;

    let effectiveTypo = prefs.typography_mode || "auto";
    if (effectiveTypo === "auto") {
      effectiveTypo = (course && course.subject_mode === "humanities") ? "humanities" : "stem";
    }
    document.body.setAttribute("data-typo", effectiveTypo);
    document.documentElement.setAttribute("data-course-lang", (course && course.language) || "");

    if (window.ReviewAudio) {
      window.ReviewAudio.setPack(prefs.sound_pack || "minimal");
      window.ReviewAudio.setMuted(!!prefs.muted);
      window.ReviewAudio.setFocusMinimal(focusMinimal);
    }
    if (window.ReviewMascotController && window.ReviewMascotController.syncPrefs) {
      window.ReviewMascotController.syncPrefs(prefs);
    }
    const muteEl = document.getElementById("muteToggle");
    if (muteEl) muteEl.checked = !!prefs.muted;

    const pinBtn = document.getElementById("pinWindowBtn");
    if (pinBtn) pinBtn.classList.toggle("active", !!prefs.pinned);

    document.querySelectorAll("[data-theme-val]").forEach((b) =>
      b.classList.toggle("active", b.getAttribute("data-theme-val") === theme)
    );
    document.querySelectorAll("[data-typo-val]").forEach((b) =>
      b.classList.toggle("active", b.getAttribute("data-typo-val") === (prefs.typography_mode || "auto"))
    );
    const wallet = prefs.gacha_wallet || {};
    const reg = window.ReviewGachaRegistry;
    document.querySelectorAll("[data-mascot-val]").forEach((b) => {
      const mid = b.getAttribute("data-mascot-val");
      b.classList.toggle("active", mid === (prefs.mascot_id || "mochi-cat"));
      if (mid !== "none" && reg) {
        const meta = reg.findMascotMeta(mid);
        const unlocked = !meta || reg.isItemUnlocked(meta, wallet, freePreview);
        b.classList.toggle("is-locked", !unlocked);
        b.classList.remove("is-secret-chip");
        const labelNode = b.lastChild;
        if (labelNode && labelNode.nodeType === 3) {
          labelNode.textContent = (meta && meta.name) || mid;
        }
        b.title = unlocked ? (meta ? meta.name : mid) : "需在「盲盒」抽取解锁（或进「展柜」领首次免费名额 / 开启自由预览）";
      }
    });
    document.querySelectorAll("[data-sound-val]").forEach((b) =>
      b.classList.toggle("active", b.getAttribute("data-sound-val") === (prefs.sound_pack || "minimal"))
    );
    if (window.ReviewGachaBox) {
      window.ReviewGachaBox.syncTopBadge({ prefs });
      window.ReviewGachaBox.render();
    }
    if (window.ReviewShowcase) {
      window.ReviewShowcase.syncVisibility({ prefs });
    }
  }

  function getActiveTopic(course, runtime) {
    const topics = (course && course.topics) || [];
    const tid = runtime && runtime.active_topic_id;
    return topics.find((t) => t.id === tid) || topics[0] || null;
  }

  /* ---------------- Main Render Router ---------------- */
  function renderAll(state) {
    appState = state;
    applyPrefsToUI(state.prefs, state.course);

    const stageBody = document.getElementById("stageBody");
    const albumBtn = document.getElementById("albumQuickBtn");
    const progressZone = document.getElementById("progressZone");

    const generation = state.generation || {};
    if (generation.active || onboardingOverrideOpen || albumOverrideOpen || !state.has_course ||
        !["practice","mixed_quiz","placement"].includes(state.runtime?.stage)) window.ReviewCardsView.closeModel();
    if (generation.active) {
      document.body.classList.remove("is-draw-stage");
      document.getElementById("topCourseLabel").textContent = "首次生成中";
      albumBtn.classList.add("hidden");
      progressZone.style.visibility = "hidden";
      renderGenerationStage(stageBody, generation);
      if (window.ReviewMascotController) window.ReviewMascotController.refreshPosition();
      return;
    }
    genScreenOpen = false;
    if (genCellTimer) {
      clearTimeout(genCellTimer);
      genCellTimer = null;
    }

    if (!state.has_course || onboardingOverrideOpen) {
      document.body.classList.remove("is-draw-stage");
      document.getElementById("topCourseLabel").textContent = state.has_course
        ? `返回 · ${state.course.course_title}`
        : "等待上传复习资料";
      albumBtn.classList.add("hidden");
      progressZone.style.visibility = state.has_course ? "visible" : "hidden";
      renderOnboardingStage(stageBody, state.has_course, previousCourseFromState(state));
      if (window.ReviewMascotController) window.ReviewMascotController.refreshPosition();
      return;
    }

    progressZone.style.visibility = "visible";
    const course = state.course;
    const runtime = state.runtime || {};
    const streak = state.streak || {};
    const activeTopic = getActiveTopic(course, runtime);

    // Topbar label
    const topicIdx = activeTopic ? course.topics.findIndex((t) => t.id === activeTopic.id) + 1 : 1;
    document.getElementById("topCourseLabel").textContent = activeTopic
      ? `${course.course_title} · 第${topicIdx}节`
      : course.course_title;

    const pct = course.total_topics ? Math.round((course.passed_topics / course.total_topics) * 100) : 0;
    document.getElementById("topProgressFill").style.width = `${pct}%`;
    document.getElementById("topProgressText").textContent = `${course.passed_topics}/${course.total_topics}`;

    const weakBtn = document.getElementById("weakBadgeBtn");
    const weakCnt = (course.weak_topic_ids || []).length;
    if (weakCnt > 0) {
      weakBtn.textContent = `● ${weakCnt} 薄弱`;
      weakBtn.classList.remove("hidden");
    } else {
      weakBtn.classList.add("hidden");
    }

    const reviewBtn = document.getElementById("reviewQueueBtn");
    if (reviewBtn) {
      const dr = course.due_reviews || {};
      const rqTotal = Number(dr.total_count || 0);
      const rqDue = Number(dr.due_count || 0);
      if (rqTotal > 0) {
        reviewBtn.textContent = rqDue > 0 ? `↻ 回炉 ${rqDue}` : `↻ 待回炉 ${rqTotal}`;
        reviewBtn.classList.remove("hidden");
      } else {
        reviewBtn.classList.add("hidden");
      }
    }

    // Card Album button ONLY appears once everything is unlocked!
    const cardsUnlocked = !!(course.mixed_quiz_completed || course.achievement_unlocked);
    albumBtn.classList.toggle("hidden", !cardsUnlocked);

    let currentStage = runtime.stage || "practice";
    if (albumOverrideOpen && cardsUnlocked) currentStage = "gacha_album";
    document.body.classList.toggle("is-draw-stage", currentStage === "gacha_album");

    if (currentStage === "gacha_album" && cardsUnlocked) {
      window.ReviewCardsView.renderAlbumStage(stageBody, state, {
        postJSON,
        toast,
        copyToClipboard,
        buildFullOutlineAndSummaryText,
        closeAlbumAndRun(payload) {
          albumOverrideOpen = false;
          localInteract(payload);
        }
      });
    } else if (currentStage === "overview" || currentStage === "syllabus") {
      renderOverviewStage(stageBody, course);
    } else if (currentStage === "teach_ai") {
      renderTeachAIStage(stageBody, course, runtime, activeTopic);
    } else if (currentStage === "review_queue") {
      renderPracticeStage(stageBody, course, runtime, activeTopic, streak, "review_queue");
    } else if (currentStage === "placement") {
      if (runtime.current_question) renderPracticeStage(stageBody, course, runtime, activeTopic, streak, "placement");
      else renderPlacementResult(stageBody, course);
    } else if (currentStage === "mixed_quiz") {
      // 终章检验同样直接出题，零打断；完成后解锁知识卡册与盲盒终章大奖
      renderPracticeStage(stageBody, course, runtime, activeTopic, streak, "mixed_quiz");
    } else {
      // 已移除章节抽卡：平时章节刷题直接出题，学习里程碑发放盲盒抽卡机会
      renderPracticeStage(stageBody, course, runtime, activeTopic, streak, "practice");
    }

    // 盲盒发券里程碑通知（简洁专注模式下自动静默屏蔽）
    if (runtime.gacha_reward_notice && !(state.prefs && state.prefs.focus_minimal)) {
      const rn = runtime.gacha_reward_notice;
      const rKey = `${rn.event_key}_${rn.ts}`;
      if (rKey !== lastRewardKey) {
        lastRewardKey = rKey;
        toast(`✦ ${rn.reason}`, 3800);
      }
    }

    // Audio + Mascot feedback sync
    if (runtime.feedback) {
      const fbKey = `${runtime.updated_at}_${runtime.feedback.correct}_${runtime.feedback.user_answer}`;
      if (fbKey !== lastFeedbackKey) {
        lastFeedbackKey = fbKey;
        if (window.ReviewAudio) window.ReviewAudio.play(runtime.feedback.correct ? "correct" : "wrong");
        if (window.ReviewMascotController) {
          window.ReviewMascotController.react(
            runtime.feedback.mascot_mood || (runtime.feedback.correct ? "happy" : "comfort"),
            runtime.feedback.encouragement
          );
        }
      }
    }

    renderScoreModalIfAny(runtime.score_modal, runtime.updated_at);
    if (window.ReviewMascotController) window.ReviewMascotController.refreshPosition();
  }

  function previousCourseFromState(state) {
    const courses = (state && state.courses) || [];
    if (!courses.length) return null;
    const slug = state.previous_course_slug;
    return courses.find((c) => c.slug === slug) || courses[0];
  }

  /* ---------------- View 0: Wait for chat reply; do not load a course on startup ---------------- */
  function renderOnboardingStage(container, hasExistingCourse, previousCourse) {
    const packDir = (appState && (appState.course_pack_dir || appState.share_dir)) || "share/";
    container.innerHTML = `
      <div>
        <header class="brand-hero" aria-label="萤窗 Glowworm">
          <div class="brand-hero-row">
            <svg class="brand-mark" viewBox="0 0 44 44" fill="none" aria-hidden="true">
              <defs>
                <radialGradient id="gwGlow" cx="63%" cy="38%" r="48%">
                  <stop offset="0%" stop-color="#ffe598" stop-opacity="0.72" />
                  <stop offset="55%" stop-color="#f2be5c" stop-opacity="0.22" />
                  <stop offset="100%" stop-color="#f2be5c" stop-opacity="0" />
                </radialGradient>
              </defs>
              <path d="M9 35V19A13 13 0 0 1 35 19V35Z" fill="url(#gwGlow)" />
              <path d="M9 35V19A13 13 0 0 1 35 19V35M6.5 35.5H37.5" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M22 6.5V35M9.5 23.5H34.5" stroke="currentColor" stroke-width="0.95" opacity="0.42" />
              <path class="brand-firefly" d="M27.5 11.4L28.6 15.3L32.5 16.4L28.6 17.5L27.5 21.4L26.4 17.5L22.5 16.4L26.4 15.3Z" />
              <circle class="brand-firefly" cx="16.2" cy="14.5" r="1.15" opacity="0.78" />
              <circle class="brand-firefly" cx="18.6" cy="28.6" r="0.9" opacity="0.58" />
            </svg>
            <div class="brand-lockup">
              <div class="brand-wordmark">
                <span class="brand-zh">萤窗</span>
                <span class="brand-spark" aria-hidden="true">✦</span>
                <span class="brand-en">Glowworm</span>
              </div>
              <p class="brand-tagline-zh">陪你<span class="brand-hl">划重点</span>的期末复习小窗</p>
              <p class="brand-tagline-en">Your exam-week study buddy</p>
            </div>
          </div>
        </header>
        <div class="topic-headline">
          <span class="headline-title">选择开始方式</span>
          ${hasExistingCourse ? `<button id="closeOnboardingBtn" class="btn-link-muted">返回继续刷题 →</button>` : ""}
        </div>
        <div class="tier-setup-card">
          <div class="tier-row">
            <span class="tier-label">学习模式</span>
            <div class="tier-pills" id="onboardStudyModePills">
              <button type="button" class="choice-chip ${(appState && appState.profile && appState.profile.study_mode === "zero_base") ? "active" : ""}" data-ob-smode="zero_base">零基础精讲</button>
              <button type="button" class="choice-chip ${!(appState && appState.profile && appState.profile.study_mode === "zero_base") ? "active" : ""}" data-ob-smode="exam_review">考前复习速刷</button>
            </div>
          </div>
          <div class="tier-row">
            <span class="tier-label">目标分数</span>
            <div class="tier-pills" id="onboardTargetScorePills">
              <button type="button" class="choice-chip ${(appState && appState.profile && Number(appState.profile.target_score) === 60) ? "active" : ""}" data-ob-tscore="60">60 分 · 及格</button>
              <button type="button" class="choice-chip ${!(appState && appState.profile && [60, 90].includes(Number(appState.profile.target_score))) ? "active" : ""}" data-ob-tscore="75">75–80 分</button>
              <button type="button" class="choice-chip ${(appState && appState.profile && Number(appState.profile.target_score) === 90) ? "active" : ""}" data-ob-tscore="90">90 分以上</button>
            </div>
          </div>
        </div>
        <p class="agent-limit-note" id="agentLimitNote">选好上方档位后复制说明，连同复习文件一起发到对话里。</p>
        <div class="start-mode-list">
          <section class="start-mode-card">
            <strong>用本地 Agent 建课</strong>
            <p>用 Claude Code、Codex、Cursor 等能运行命令的 Agent：把说明和 PDF、笔记或 ZIP 一起发给它，它会自动导入。</p>
            <button id="startUploadBtn" class="btn-primary">复制上传说明</button>
          </section>
          <section class="start-mode-card web-ai-build">
            <strong>用网页 AI 建课</strong>
            <p>用豆包、ChatGPT、Kimi 等网页版：先复制提示词，连同资料发给它；再把它回复的全部内容粘贴到下面，多段会自动合并。</p>
            <div class="build-kind">
              <select id="buildLangSelect" class="clean-input" aria-label="科目类型">
                ${[["", "一般科目"], ["de", "德语"], ["en", "英语"], ["other", "其他外语"]].map(([v, n]) => `<option value="${v}" ${v === buildLang ? "selected" : ""}>${n}</option>`).join("")}
              </select>
              <button id="copyBootstrapBtn" class="btn-ghost">复制建课提示词</button>
            </div>
            <textarea id="courseJsonPaste" class="clean-textarea" aria-label="粘贴 AI 的回复" placeholder="粘贴 AI 的回复，多条回复按顺序接着粘贴">${esc(courseDraft)}</textarea>
            <button id="importCourseJsonBtn" class="btn-primary">检查并导入</button>
            <div id="packReport" class="pack-report" aria-live="polite"></div>
          </section>
          <section class="start-mode-card">
            <strong>继续上次进度</strong>
            <p>${previousCourse ? `接着上次课程「${previousCourse.course_title || previousCourse.slug}」。` : "还没有可继续的课程。"}</p>
            <button id="startContinueBtn" class="btn-primary" ${previousCourse ? "" : "disabled"}>继续上次进度</button>
          </section>
          <section class="start-mode-card">
            <strong>从共享课程日志开始</strong>
            <p>使用导出的 Markdown 课程日志或 ZIP 课程包。</p>
            <button id="startSharedBtn" class="btn-primary">复制共享导入说明</button>
          </section>
        </div>
        <div class="onboarding-step-box" style="margin-top:10px">
          <div style="font-weight:600;font-size:var(--fs-base);margin-bottom:4px">课程包位置</div>
          <details><summary class="course-pack-path">查看保存位置</summary><div class="course-pack-path" id="coursePackPath"></div></details>
          <div class="action-row" style="margin-top:8px">
            <button id="openCourseFolderBtn" class="btn-primary">打开课程包文件夹</button>
            <button id="exportShareBtn" class="btn-ghost">导出技能包和课程包</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById("coursePackPath").textContent = packDir;
    const closeBtn = document.getElementById("closeOnboardingBtn");
    if (closeBtn) {
      closeBtn.onclick = () => {
        onboardingOverrideOpen = false;
        renderAll(appState);
      };
    }
    container.querySelectorAll("[data-ob-smode]").forEach((btn) => {
      btn.onclick = async () => {
        const val = btn.getAttribute("data-ob-smode") || "exam_review";
        container.querySelectorAll("[data-ob-smode]").forEach((b) => b.classList.toggle("active", b === btn));
        if (appState && appState.profile) appState.profile.study_mode = val;
        await postJSON("/api/profile", { study_mode: val });
        toast(val === "zero_base" ? "已切换：零基础保姆精讲模式" : "已切换：考前复习速刷模式", 1800);
      };
    });
    container.querySelectorAll("[data-ob-tscore]").forEach((btn) => {
      btn.onclick = async () => {
        const val = Number(btn.getAttribute("data-ob-tscore") || 75);
        container.querySelectorAll("[data-ob-tscore]").forEach((b) => b.classList.toggle("active", b === btn));
        if (appState && appState.profile) appState.profile.target_score = val;
        await postJSON("/api/profile", { target_score: val });
        toast(`已设定目标档位：${val === 60 ? "60分及格保底" : val === 90 ? "90+冲刺高分" : "75-80分稳过良好"}`, 1800);
      };
    });

    const uploadBtn = document.getElementById("startUploadBtn");
    if (uploadBtn) {
      uploadBtn.onclick = () => {
        const prof = (appState && appState.profile) || {};
        const sm = prof.study_mode === "zero_base" ? "零基础精讲（开篇讲透、多基础例题）" : "考前复习速刷（精简开篇、直奔易错与高频变式）";
        const ts = Number(prof.target_score || 75);
        const tsLabel = ts <= 60 ? "60分及格保底（聚焦核心高频母题）" : ts >= 90 ? "90+冲刺高分（全覆盖含漏划考点与综合变式）" : "75-80分稳过良好（核心+中频全覆盖）";
        queueAgentPrompt(
          "start_upload",
          `我选择上传课程文件。本次档位：【${sm}】｜【目标：${tsLabel}】。接下来会把 zip、PDF、Markdown、PPT 或照片发给你，请按本技能 SKILL.md 的「建新课」分支处理：先读 references/bootstrap-prompt.md 的出题标准（外语课再读 references/exam-modes/language-grammar.md 和 references/languages/ 下对应语种的专项），题目写完后逐题盲做复核，用 scripts/cli.py check 质检到没有错误，再用 scripts/cli.py import 导入小窗。`
        );
      };
    }
    setupWebAiBuild();
    const continueBtn = document.getElementById("startContinueBtn");
    if (continueBtn) {
      continueBtn.onclick = async () => {
        if (!previousCourse) return;
        const res = await postJSON("/api/switch-course", { course_slug: previousCourse.slug });
        if (!res || res.ok === false) toast((res && res.error) || "无法继续上次课程");
      };
    }
    const sharedBtn = document.getElementById("startSharedBtn");
    if (sharedBtn) {
      sharedBtn.onclick = () => queueAgentPrompt(
        "start_shared",
        "我选择从共享课程日志快速开始。接下来会发 Markdown 课程日志，或在课程包较大时发 zip。请导入；我会按自己的需要告诉你要怎么调整。"
      );
    }
    const openBtn = document.getElementById("openCourseFolderBtn");
    if (openBtn) {
      openBtn.onclick = async () => {
        const res = await postJSON("/api/open-course-folder", { share: true });
        if (res && res.ok) toast(`已打开课程包文件夹：${res.path || ""}`);
        else toast([res?.error || "无法打开课程包文件夹", res?.path].filter(Boolean).join(" · "), 5000);
      };
    }
    const shareBtn = document.getElementById("exportShareBtn");
    if (shareBtn) {
      shareBtn.onclick = async () => {
        const res = await postJSON("/api/export-share", {});
        if (res && res.ok) {
          const pathEl = document.getElementById("coursePackPath");
          if (pathEl) pathEl.textContent = res.share_dir || res.course_pack_dir || packDir;
          shareResult(res);
        } else {
          toast((res && res.error) || "导出失败");
        }
      };
    }
  }

  function setupWebAiBuild() {
    const box = document.getElementById("courseJsonPaste");
    const report = document.getElementById("packReport");
    if (!box) return;
    const kind = document.getElementById("buildLangSelect");
    kind.onchange = () => { buildLang = kind.value; };
    box.oninput = () => { courseDraft = box.value; };
    document.getElementById("copyBootstrapBtn").onclick = async () => {
      const text = await fetchBootstrapPrompt(buildLang);
      if (!text) return toast("没有读到提示词，请确认小窗服务还在运行");
      toast(await copyToClipboard(text) ? "建课提示词已复制，连同资料一起发给网页 AI" : "未能写入剪贴板，请打开 references/bootstrap-prompt.md 手动复制", 3600);
    };
    const importBtn = document.getElementById("importCourseJsonBtn");
    const issues = (rows) => `<ul>${rows.map((r) => `<li>${esc(r.message)}${r.where && r.where.length ? ` <small>${esc(r.where.join("、"))}${r.count > r.where.length ? ` 等 ${r.count} 处` : ""}</small>` : ""}</li>`).join("")}</ul>`;
    const send = async (force) => {
      if (!box.value.trim()) return toast("请先粘贴 AI 的回复");
      importBtn.disabled = true;
      const res = await postJSON("/api/paste-ai-output", { raw_text: box.value, force });
      importBtn.disabled = false;
      const q = (res && res.quality) || {};
      if (res && res.ok) {
        courseDraft = "";
        onboardingOverrideOpen = false;
        if (appState) renderAll(appState);
        const n = (q.warnings || []).length;
        toast(n ? `已导入。还有 ${n} 类可以改进的地方，可让 AI 用 cli.py check 查看` : "已导入，质检全部通过", 3600);
        return;
      }
      const errors = q.errors || [];
      if (!errors.length) {
        report.textContent = (res && res.error) || "导入失败";
        return;
      }
      const blocked = errors.some((e) => ["topics_missing", "questions_missing"].includes(e.code));
      report.innerHTML = `<strong>还不能导入，有 ${errors.length} 类错误：</strong>${issues(errors)}
        <button type="button" id="copyFixBtn" class="btn-primary">复制返工说明给 AI</button>
        ${blocked ? "" : `<button type="button" id="forceImportBtn" class="btn-link-muted">仍然导入</button>`}`;
      document.getElementById("copyFixBtn").onclick = async () => {
        const lines = [...errors, ...(q.warnings || [])].map((r) => `- ${r.message}${r.where && r.where.length ? `（${r.where.join("、")}）` : ""}`);
        const ok = await copyToClipboard(`课程 JSON 没有通过质检，请修改下面的问题，然后只重新输出改动过的那几段完整 JSON（id 保持不变，小窗会用新的覆盖旧的）：\n${lines.join("\n")}`);
        toast(ok ? "已复制。把 AI 新的回复接着粘贴在后面，再点检查" : "未能写入剪贴板", 3600);
      };
      const force_ = document.getElementById("forceImportBtn");
      if (force_) force_.onclick = () => send(true);
    };
    importBtn.onclick = () => send(false);
  }

  function fallbackKnowledgeSystem(course) {
    const topics = (course && course.topics) || [];
    return {
      summary: "先看这门课的主干，再进入分段要点。上传材料是参考，体系按整门课来排。",
      table: {
        columns: ["板块", "要掌握什么", "和前后知识的关系"],
        rows: topics.map((t, idx) => [
          t.title || `板块 ${idx + 1}`,
          t.brief || t.key_formula || ((t.core_points || [])[0] || t.title || ""),
          idx === 0 ? "作为开篇主干" : `接在「${topics[idx - 1].title || "上一点"}」之后`
        ])
      },
      map: {
        nodes: topics.map((t, idx) => ({ id: t.id || `N${idx + 1}`, label: t.title || `点 ${idx + 1}`, group: idx < Math.ceil(topics.length / 2) ? "主干" : "展开" })),
        edges: topics.slice(1).map((t, idx) => ({ from: topics[idx].id || `N${idx + 1}`, to: t.id || `N${idx + 2}`, label: "接着" }))
      }
    };
  }

  function knowledgeSystemOf(course) {
    const raw = (course && course.knowledge_system) || {};
    if (raw.summary || (raw.table && (raw.table.rows || []).length) || (raw.map && (raw.map.nodes || []).length)) {
      return raw;
    }
    return fallbackKnowledgeSystem(course);
  }

  function renderKnowledgeTable(table) {
    const columns = (table && table.columns) || [];
    const rows = (table && table.rows) || [];
    if (!columns.length || !rows.length) return "";
    return `
      <div class="ks-table-wrap">
        <table class="ks-table">
          <thead>
            <tr>${columns.map((c) => `<th>${fmt(c)}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${rows.map((row) => `<tr>${columns.map((_, i) => `<td>${fmt((row && row[i]) || "")}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function fillPixelCells(target) {
    const cells = Array.from(document.querySelectorAll(".pixel-cell"));
    if (!cells.length) return;
    if (document.documentElement.classList.contains("no-motion")) {
      cells.forEach((cell, idx) => cell.classList.toggle("is-on", idx < target));
      genShownCells = target;
      return;
    }
    if (genCellTimer) {
      clearTimeout(genCellTimer);
      genCellTimer = null;
    }
    const step = () => {
      if (genShownCells >= target) return;
      const stepBy = (target - genShownCells >= 5) ? 2 : 1;
      for (let k = 0; k < stepBy && genShownCells < target; k++) {
        const cell = cells[genShownCells];
        if (cell) cell.classList.add("is-on");
        genShownCells += 1;
      }
      if (genShownCells < target) {
        genCellTimer = setTimeout(step, 36);
      }
    };
    if (genShownCells > target) {
      cells.forEach((cell, idx) => cell.classList.toggle("is-on", idx < target));
      genShownCells = target;
      return;
    }
    step();
  }

  function renderGenerationStage(container, generation) {
    const total = generation.cell_total || 16;
    const target = Math.max(0, Math.min(total, Number(generation.cells) || 0));
    const percent = Math.max(0, Math.min(100, Number(generation.percent) || 0));
    if (!genScreenOpen || !container.querySelector(".gen-wait")) {
      genShownCells = 0;
      genScreenOpen = true;
      container.innerHTML = `
        <div class="gen-wait">
          <div class="topic-headline">
            <span class="headline-title">正在首次生成</span>
            <span id="genPercentText">大约 ${percent}%</span>
          </div>
          <p class="gen-wait-msg">${generation.message || "首次生成需要一点时间。"}</p>
          <div class="pixel-bar" id="pixelBar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}">
            ${Array.from({ length: total }, (_, idx) => `<span class="pixel-cell" data-idx="${idx}"></span>`).join("")}
          </div>
          <p class="gen-status" id="genStatusText">${generation.status || "正在建立知识体系"}</p>
        </div>
      `;
    } else {
      const pctEl = document.getElementById("genPercentText");
      const statusEl = document.getElementById("genStatusText");
      const bar = document.getElementById("pixelBar");
      if (pctEl) pctEl.textContent = `大约 ${percent}%`;
      if (statusEl) statusEl.textContent = generation.status || "正在建立知识体系";
      if (bar) bar.setAttribute("aria-valuenow", String(percent));
    }
    fillPixelCells(target);
  }

  function glossaryMap(course) {
    const map = {};
    ((course && course.glossary) || []).forEach((item) => {
      const term = String((item && (item.term || item.name)) || "").trim();
      const meaning = String((item && (item.meaning || item.explain || item.definition)) || "").trim();
      if (term && meaning) map[term] = meaning;
    });
    return map;
  }

  function teachingExamplesOf(point) {
    const items = [];
    if (!point || typeof point === "string") return items;
    (point.teaching_examples || []).forEach((raw) => {
      if (typeof raw === "string" && raw.trim()) {
        items.push({ prompt: raw.trim(), answer: "", explanation: "" });
        return;
      }
      if (!raw || typeof raw !== "object") return;
      const prompt = String(raw.prompt || raw.example || raw.stem || "").trim();
      if (!prompt) return;
      items.push({
        prompt,
        answer: String(raw.answer || "").trim(),
        explanation: String(raw.explanation || raw.explain || "").trim()
      });
    });
    if (!items.length && point.example) {
      items.push({
        prompt: String(point.example || "").trim(),
        answer: String(point.answer || "").trim(),
        explanation: String(point.explanation || "").trim()
      });
    }
    return items;
  }

  function teachingExampleCount(course) {
    if (course && typeof course.teaching_example_count === "number") return course.teaching_example_count;
    let total = 0;
    ((course && course.study_segments) || []).forEach((seg) => {
      (seg.points || []).forEach((point) => {
        total += teachingExamplesOf(point).length;
      });
    });
    return total;
  }

  function pointHtml(point) {
    if (!point) return "";
    if (typeof point === "string") return `<li class="study-point">${fmt(point)}</li>`;
    const text = point.text || point.title || "";
    const examples = teachingExamplesOf(point);
    return `
      <li class="study-point">
        ${text ? `<div class="study-point-text">${fmt(text)}</div>` : ""}
        ${point.basic ? `<div class="study-point-basic"><span>基础</span><p>${fmt(point.basic)}</p></div>` : ""}
        ${examples.length ? `
          <div class="study-teach">
            <span>讲解例题 · 不计入抽卡</span>
            <ol>
              ${examples.map((item) => `
                <li class="study-teach-item">
                  <p class="study-teach-prompt">${fmt(item.prompt)}</p>
                  ${item.answer ? `<p class="study-teach-answer">答案：${fmt(item.answer)}</p>` : ""}
                  ${item.explanation ? `<p class="study-teach-explain">${fmt(item.explanation)}</p>` : ""}
                </li>
              `).join("")}
            </ol>
          </div>
        ` : ""}
      </li>
    `;
  }

  let termPopoverPinned = false;

  function hideTermPopover(force) {
    if (termPopoverPinned && !force) return;
    termPopoverPinned = false;
    const pop = document.getElementById("termPopover");
    if (pop) pop.classList.add("hidden");
  }

  function showTermPopover(link, course) {
    const pop = document.getElementById("termPopover");
    if (!pop || !link) return;
    const term = link.getAttribute("data-term") || link.textContent || "";
    const meaning = glossaryMap(course)[term] || "这条术语还没有解释。";
    pop.innerHTML = `<strong>${fmt(term)}</strong><p>${fmt(meaning)}</p>`;
    pop.classList.remove("hidden");
    const rect = link.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth - 24);
    let left = rect.left;
    if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
    let top = rect.bottom + 8;
    pop.style.width = `${width}px`;
    pop.style.left = `${Math.max(12, left)}px`;
    pop.style.top = `${Math.max(12, top)}px`;
    const box = pop.getBoundingClientRect();
    if (box.bottom > window.innerHeight - 8) {
      pop.style.top = `${Math.max(12, rect.top - box.height - 8)}px`;
    }
  }

  function bindTermLinks(container, course) {
    container.querySelectorAll(".term-link").forEach((link) => {
      link.addEventListener("mouseenter", () => showTermPopover(link, course));
      link.addEventListener("focus", () => showTermPopover(link, course));
      link.addEventListener("mouseleave", () => hideTermPopover(false));
      link.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        termPopoverPinned = true;
        showTermPopover(link, course);
      });
    });
  }

  function renderOverviewStage(container, course) {
    const topics = (course && course.topics) || [];
    const system = knowledgeSystemOf(course);
    const segments = (course && course.study_segments && course.study_segments.length)
      ? course.study_segments
      : topics.map((t) => ({
          title: t.title,
          points: [t.brief || t.key_formula || t.title, ...(t.core_points || []).slice(0, 2), t.pitfalls ? `!!${t.pitfalls}!!` : ""].filter(Boolean)
        }));
    const auditList = (course && Array.isArray(course.focus_audit)) ? course.focus_audit : [];
    const auditLabel = { verified: "有据", single_source: "孤证", missed: "漏划" };
    const focusAuditHtml = auditList.length
      ? `<section class="ks-block">
          <h3>重点交叉核对（有据 / 孤证 / 漏划）</h3>
          <div class="focus-audit-list">
            ${auditList.map((a) => {
              const st = ["verified", "single_source", "missed"].includes(a.status) ? a.status : "verified";
              return `<div class="focus-audit-item">
                <div><span class="audit-pill audit-${st}">${auditLabel[st]}</span><strong>${fmt(a.point || "")}</strong></div>
                ${a.evidence ? `<div style="margin-top:4px;font-size:var(--fs-sm);color:var(--text-muted)">依据：${fmt(a.evidence)}</div>` : ""}
                ${a.note ? `<div style="margin-top:2px;font-size:var(--fs-sm);color:var(--text-main)">建议：${fmt(a.note)}</div>` : ""}
              </div>`;
            }).join("")}
          </div>
        </section>`
      : "";
    const materialNotesHtml = (course && course.material_notes)
      ? `<p class="study-bank-note" style="margin-top:4px">材料核对说明：${fmt(course.material_notes)}</p>`
      : "";
    const ts = appState && appState.time_state;
    const plan = appState && appState.daily_review_plan;
    const today = plan && plan.today;
    const todayLine = today ? [
      today.review_left ? `回炉 ${today.review_left} 题` : (today.review_done ? `回炉已完成 ${today.review_done} 题` : ""),
      today.new_target ? `新题 ${today.new_done}/${today.new_target}` : "",
      today.next.kind === "teach" ? `讲给 AI 听：${fmt(today.next.title)}` : today.next.kind === "practice" ? `学到：${fmt(today.next.title)}` : ""
    ].filter(Boolean).join(" · ") : "";
    const timeBannerHtml = ts
      ? `<div class="time-state-strip" style="margin:6px 0 8px">
          <div class="time-state-meta">
            <div><strong>${ts.summary_line || ""}</strong></div>
            <div class="time-state-rec">${(plan && plan.headline) || ts.recommended_action || ""}</div>
            ${todayLine ? `<div class="time-state-rec"><strong>今日任务</strong> ${todayLine}</div>` : ""}
            ${today && today.over_capacity ? `<div class="time-state-rec">剩余题目超过每天能消化的量，已按重点从高到低安排。</div>` : ""}
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            ${today
              ? `<button type="button" id="overviewTodayBtn" class="choice-chip active">${today.done ? "今日已完成，继续学" : "开始今天的复习"}</button>`
              : ""}
            ${!ts.exam_date
              ? `<button type="button" id="overviewSetExamDateBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">设考试日</button>`
              : ""}
          </div>
        </div>`
      : "";
    const optionalCount = (course.chapter_bank_count || 0) - (course.required_count || 0);
    const bankQs = course.questions || [];
    const hardShare = bankQs.filter((x) => x.level === 3).length / Math.max(1, bankQs.length);
    const targetNote = !optionalCount ? "" : `目标 ${course.target_score} 分：章节题必做 ${course.required_count} 道，另外 ${optionalCount} 道${course.target_score >= 90 ? "基础题" : "综合题"}选做。改目标分数会重新安排。${course.target_score >= 90 && hardShare < 0.25 ? "这门课的综合题偏少，可以让 AI 再补一些。" : ""}`;
    const pl = course.placement || {};
    const placementOffer = pl.offer ? `
      <div class="time-state-strip placement-offer">
        <div class="time-state-meta">
          <div><strong>${pl.started ? "起点测试还没做完" : "先测一下起点"}</strong></div>
          <div class="time-state-rec">每节 2～3 题，全会就跳过这节的刷题，答错一题就换下一节。最多 ${pl.offer} 题。</div>
        </div>
        <button type="button" id="startPlacementBtn" class="choice-chip">${pl.started ? "接着测" : "开始测试"}</button>
      </div>` : "";
    container.innerHTML = `
      <div class="study-board">
        <div class="topic-headline">
          <span class="headline-title">开篇 · 知识体系</span>
          <span>${topics.length} 个大主题</span>
        </div>
        ${timeBannerHtml}
        ${placementOffer}
        <p class="study-lead">先看整门课怎么连起来。蓝色术语可悬停或点击查看解释。下面每个知识点都补了基础内容和讲解例题。讲解例题只用来讲清这个点，不进入章节库或终章库。</p>
        <p class="study-bank-note">章节库 ${course.chapter_bank_count || (course.questions || []).length} 题 · 终章库 ${course.final_bank_count || (course.final_questions || []).length} 题 · 讲解例题 ${teachingExampleCount(course)} 道，不计入抽卡</p>
        ${targetNote ? `<p class="study-bank-note">${targetNote}</p>` : ""}
        ${materialNotesHtml}
        ${system.summary ? `<p class="ks-summary reading-zone">${fmt(system.summary)}</p>` : ""}
        ${focusAuditHtml}
        <section class="ks-block">
          <h3>知识导图</h3>
          <div id="knowledgeMapHost"></div>
        </section>
        <section class="ks-block">
          <h3>体系表</h3>
          ${renderKnowledgeTable(system.table || {})}
        </section>
        <div class="topic-headline" style="margin-top:6px">
          <span class="section-title">分段要点</span>
          <span>${segments.length} 段</span>
        </div>
        <div class="study-segments">
          ${segments.map((seg, idx) => `
            <section class="study-segment">
              <header>
                <span class="study-index">${String(idx + 1).padStart(2, "0")}</span>
                <strong>${fmt(seg.title || "")}</strong>
              </header>
              <ul>
                ${(seg.points || []).map((p) => pointHtml(p)).join("")}
              </ul>
            </section>
          `).join("")}
        </div>
        <div class="action-row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
          <button id="openExportFromOverviewBtn" class="btn-ghost" style="padding:8px 16px;font-size:var(--fs-sm)">导出 / 打印讲义</button>
          <button id="overviewMixedBtn" class="btn-ghost" style="padding:8px 16px;font-size:var(--fs-sm)">直接综合刷题</button>
          <button id="startPracticeFromOverviewBtn" class="btn-primary">开始刷题 →</button>
        </div>
      </div>
    `;
    window.ReviewKnowledgeMap.render(document.getElementById("knowledgeMapHost"), {
      map: system.map,
      topics,
      fmt,
      activeTopicId: (appState.runtime || {}).active_topic_id,
      selectedId: mapSelection.slug === appState.course_slug ? mapSelection.id : "",
      onSelect: (id) => { mapSelection = { slug: appState.course_slug, id }; },
      onOpenTopic: (id) => localInteract({ type: "select_topic", topic_id: id, stage: "practice" })
    });
    const expOvBtn = document.getElementById("openExportFromOverviewBtn");
    if (expOvBtn) {
      expOvBtn.onclick = () => openExportCenterModal();
    }
    const startBtn = document.getElementById("startPracticeFromOverviewBtn");
    if (startBtn) {
      startBtn.onclick = () => localInteract({ type: "set_stage", stage: "practice" });
    }
    const ovTodayBtn = document.getElementById("overviewTodayBtn");
    if (ovTodayBtn) ovTodayBtn.onclick = () => localInteract({ type: "start_today" });
    const plBtn = document.getElementById("startPlacementBtn");
    if (plBtn) plBtn.onclick = () => localInteract({ type: "start_placement" });
    const ovMixedBtn = document.getElementById("overviewMixedBtn");
    if (ovMixedBtn) ovMixedBtn.onclick = () => localInteract({ type: "set_stage", stage: "mixed_quiz" });
    const ovSetDateBtn = document.getElementById("overviewSetExamDateBtn");
    if (ovSetDateBtn) {
      ovSetDateBtn.onclick = () => { if (typeof window.__openProfileModal === "function") window.__openProfileModal(); };
    }
    bindTermLinks(container, course);
  }

  /* ---------------- 起点测试结果 ---------------- */
  function renderPlacementResult(container, course) {
    const topics = course.topics || [];
    const rowOf = Object.fromEntries((course.placement.plan || []).map((r) => [r.topic_id, r]));
    const known = topics.filter((t) => rowOf[t.id] && t.placement === "known");
    const learn = topics.filter((t) => rowOf[t.id] && t.placement === "learn");
    const rest = topics.filter((t) => !known.includes(t) && !learn.includes(t) && !t.teach_ai_passed);
    const group = (title, note, items) => items.length ? `
      <section class="placement-group">
        <h3>${title}</h3>
        <p>${note}</p>
        <ul>${items.map((t) => `<li>${fmt(t.title)}</li>`).join("")}</ul>
      </section>` : "";
    const nextTitle = ((((appState.daily_review_plan || {}).today || {}).next) || {}).title;
    container.innerHTML = `
      <div>
        <div class="topic-headline"><span class="headline-title">起点测好了</span></div>
        ${group("从这里开始学", "测试里有不会的题，按正常顺序练。", learn)}
        ${group("已经会了", "跳过刷题，最后各讲一遍确认。之后做错，会自动排回练习。", known)}
        ${group("还没测", "照常学习。", rest)}
        <div class="action-row">
          <button id="placementOverviewBtn" class="btn-ghost">先看知识体系</button>
          <button id="placementGoBtn" class="btn-primary">${nextTitle ? "开始学" : "继续"} →</button>
        </div>
      </div>`;
    document.getElementById("placementOverviewBtn").onclick = () => localInteract({ type: "set_stage", stage: "overview" });
    document.getElementById("placementGoBtn").onclick = () => localInteract({ type: "start_today" });
  }

  function resolveQuestionImage(src) {
    const s = String(src || "").trim();
    if (!s) return "";
    if (/^data:image\/svg\+xml/i.test(s) && !/;base64,/i.test(s)) {
      const idx = s.indexOf(",");
      if (idx !== -1) {
        return s.slice(0, idx + 1) + s.slice(idx + 1).replace(/#/g, "%23").replace(/[\r\n]+/g, " ");
      }
    }
    if (/^(data:|https?:\/\/|\/)/i.test(s)) return s;
    return "/api/course-asset/" + s.split("/").map(encodeURIComponent).join("/");
  }

  /* ---------------- View 1: Single-Track Practice, Review Queue & Final Mixed Quiz ---------------- */
  function renderPracticeStage(container, course, runtime, activeTopic, streak, modeArg) {
    const mode = modeArg === true ? "mixed_quiz" : modeArg === false ? "practice" : (modeArg || "practice");
    const isMixed = mode === "mixed_quiz";
    const isReviewQueue = mode === "review_queue";
    const isPlacement = mode === "placement";
    const plan = (course.placement && course.placement.plan) || [];
    const planIdx = plan.findIndex((r) => (r.qids || []).includes((runtime.current_question || {}).id)) + 1;
    const q = runtime.current_question;
    const fb = runtime.feedback;
    const pending = (!fb && q && runtime.pending_grade && runtime.pending_grade.qid === q.id) ? runtime.pending_grade : null;
    const escHtml = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    if (!q) {
      container.innerHTML = `
        <div style="padding:18px 0;text-align:center">
          <p style="color:var(--text-muted)">本节暂无题目，把资料发到对话里后会自动生成并加载。</p>
          <button id="askGenQBtn" class="btn-primary">复制出题指令给 AI</button>
        </div>
      `;
      document.getElementById("askGenQBtn").onclick = () => queueAgentPrompt(
        "practice_variant",
        `[课程：${course.course_title}] [当前小节：${activeTopic ? activeTopic.title : "第1节"}] 请围绕核心重点出 2 道基础与变式题同步到小窗口。`
      );
      return;
    }

    const mq = runtime.mixed_queue || [];
    const mixedIdx = runtime.mixed_index || 0;
    const isLastMixed = isMixed && (mixedIdx + 1 >= mq.length);
    const rq = runtime.review_play_queue || [];
    const rqIdx = runtime.review_play_index || 0;

    const topicIdx = activeTopic ? course.topics.findIndex((t) => t.id === activeTopic.id) + 1 : 1;
    const levelTag = { 1: "基础 · ", 2: "变式 · ", 3: "综合 · " }[q.level] || "";
    const headlineLeft = isPlacement
      ? `<span class="headline-title">起点测试 · ${activeTopic ? fmt(activeTopic.title) : ""}</span>`
      : isReviewQueue
      ? `<span class="headline-title">错题间隔回炉 · 第 ${rqIdx + 1} / ${Math.max(1, rq.length)} 题</span>`
      : isMixed
        ? `<span class="headline-title">${runtime.mixed_early ? "综合刷题" : "终章综合检验"} · 第 ${mixedIdx + 1} / ${Math.max(1, mq.length)} 题</span>`
        : `<span class="headline-title">第 ${topicIdx} 节 · ${activeTopic ? activeTopic.title : ""}</span>`;

    const headlineRight = isPlacement
      ? `<span>第 ${planIdx} / ${plan.length} 节</span>`
      : isReviewQueue
      ? `<span>不看提示做对才拉长间隔</span>`
      : isMixed
        ? `<span>${runtime.mixed_early ? "临考直刷 · 各节讲通后再来解锁卡册" : "全部完成后解锁卡册"}</span>`
        : `<span>${activeTopic ? `${levelTag}本节练习 ${Math.min(activeTopic.topic_q_total || 1, (activeTopic.topic_q_done || 0) + (fb ? 0 : 1))}/${Math.max(1, activeTopic.topic_q_total || 1)}` : ""}</span>`;

    const options = q.options || [];
    const hasOptions = options.length > 0;
    const imgUrl = resolveQuestionImage(q.image);
    const isOcclusion = q.type === "occlusion" && imgUrl && Array.isArray(q.boxes) && q.boxes.length > 0;
    const openPlaceholder = "填写答案…";
    const isCloze = Array.isArray(q.blanks) && q.blanks.length > 0;
    if (isCloze && clozeDraft.qid !== q.id) clozeDraft = { qid: q.id, vals: [] };
    const clozeStem = () => {
      // 先用占位符换掉空格再排版，避免下划线被当成标记
      let n = 0;
      const width = Math.min(12, Math.max(3, ...q.blanks.map((b) => String(b.answer || "").length)) + 2);
      return fmt(String(q.stem).replace(/_{2,}/g, "\ue000")).replace(/\ue000/g, () => {
        const i = n++;
        const r = fb && (fb.blanks || [])[i];
        if (r) return r.ok
          ? `<span class="cloze-done is-correct">${esc(r.given)}</span>`
          : `<span class="cloze-done is-wrong"><s>${esc(r.given || "空")}</s><b>${esc(r.answer)}</b></span>`;
        return `<input class="cloze-blank" data-blank="${i}" style="width:${width}ch" value="${esc(clozeDraft.vals[i] || "")}" aria-label="第 ${i + 1} 空" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" />`;
      });
    };
    const multiMatch = String(q.answer || "").replace(/[\s,，、;；/]+/g, "").toUpperCase();
    const multiKeys = hasOptions && /^[A-H]{2,}$/.test(multiMatch) && new Set(multiMatch).size === multiMatch.length
      && !options.some((o) => String(o).replace(/^[A-H][.、:：)）．]\s*/i, "").trim().toUpperCase() === multiMatch) ? [...multiMatch] : null;

    let optionsHtml = "";
    if (isOcclusion) {
      optionsHtml = `
        <div class="occ-stage" id="occStage">
          <img src="${imgUrl}" alt="${String(q.image_alt || "识图盲测示意图").replace(/"/g, "&quot;")}" />
          ${q.boxes.map((b, i) => `
            <button type="button" class="occ-box" data-occ-idx="${i}"
              style="left:${(b.x || 0) * 100}%;top:${(b.y || 0) * 100}%;width:${(b.w || 0.2) * 100}%;height:${(b.h || 0.1) * 100}%">
              ${i + 1}
            </button>
          `).join("")}
        </div>
        <div class="occ-actions">
          <button type="button" id="occShowAllBtn" class="choice-chip">显示全部标注</button>
          <button type="button" id="occHideAllBtn" class="choice-chip">全部盖住重测</button>
          ${!fb ? `
            <button type="button" id="occPassBtn" class="btn-primary">全部记住 ✓</button>
            <button type="button" id="occFailBtn" class="btn-ghost">有模糊处 · 进回炉队列</button>
          ` : ""}
        </div>`;
    } else if (isCloze) {
      optionsHtml = `
        ${imgUrl ? `<div class="question-img-wrap"><img src="${imgUrl}" alt="${esc(q.image_alt || "题目配图")}" /></div>` : ""}
        ${fb ? "" : `<div class="cloze-actions"><button id="submitClozeBtn" class="btn-primary">提交答案</button>${/词尾|不用加/.test(q.stem) ? "<span>不用加词尾的空写 –</span>" : ""}</div>`}`;
    } else if (hasOptions) {
      optionsHtml = `
        ${imgUrl ? `<div class="question-img-wrap"><img src="${imgUrl}" alt="${String(q.image_alt || "题目配图").replace(/"/g, "&quot;")}" /></div>` : ""}
        <div class="options-list reading-zone">
          ${options.map((opt, idx) => {
            const raw = String(opt).trim();
            const match = raw.match(/^([A-Z])[.、:：)）．]\s*/i);
            const key = match ? match[1].toUpperCase() : String.fromCharCode(65 + idx);
            const label = match ? raw.slice(match[0].length) : raw;
            let cls = "option-btn";
            if (fb) {
              const ref = String(q.answer || "").trim().toUpperCase();
              const picked = String(fb.user_answer || "").trim().toUpperCase();
              const isRef = multiKeys ? multiKeys.includes(key) : ref && [key, raw.toUpperCase(), raw.slice(match ? match[0].length : 0).toUpperCase()].includes(ref);
              const isChosen = multiKeys ? picked.includes(key) : picked === key;
              if (isRef) cls += " is-correct";
              else if (isChosen && !fb.correct) cls += " is-wrong";
            }
            return `<button class="${cls}" data-opt-idx="${idx}" data-key="${key}" ${multiKeys ? 'aria-pressed="false"' : ""} ${fb ? "disabled" : ""}><span class="option-key">${key}</span><span>${fmt(label)}</span></button>`;
          }).join("")}
          ${multiKeys && !fb ? `<button id="submitMultiBtn" class="btn-primary" disabled>多选 · 选好后提交</button>` : ""}
        </div>`;
    } else {
      optionsHtml = `
        ${imgUrl ? `<div class="question-img-wrap"><img src="${imgUrl}" alt="${String(q.image_alt || "题目配图").replace(/"/g, "&quot;")}" /></div>` : ""}
        <div class="open-answer-box">
          ${q.type === "short"
            ? `<textarea id="openAnswerInput" class="clean-textarea" rows="4" placeholder="用自己的话写，按意思批改，不要求和答案一字不差…" ${fb || pending ? "readonly" : ""}>${escHtml((fb || pending || {}).user_answer)}</textarea>`
            : `<input id="openAnswerInput" class="clean-input" type="text" placeholder="${openPlaceholder}" value="${escHtml((fb || {}).user_answer)}" ${fb ? "readonly" : ""} />`}
          ${!fb && !pending ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button id="submitOpenLocalBtn" class="btn-primary">提交答案</button>
            </div>
          ` : ""}
          ${pending ? `
            <div class="self-grade-box reading-zone">
              <strong>参考答案</strong>
              <div>${fmt(q.answer || "")}</div>
              ${(q.rubric && q.rubric.length) ? `<strong>得分点</strong><ul>${q.rubric.map((r) => `<li>${fmt(r)}</li>`).join("")}</ul>` : ""}
              <div class="self-grade-tip">逐条对照后，按闭卷时的真实水平判定。也可以在对话里让 AI 批改。</div>
              <div class="self-grade-actions">
                ${(appState && appState.llm_ready) ? `<button type="button" id="aiGradeBtn" class="btn-primary">AI 批改</button>` : ""}
                <button type="button" class="btn-ghost" data-self-grade="pass">会了</button>
                <button type="button" class="btn-ghost" data-self-grade="partial">模糊</button>
                <button type="button" class="btn-ghost" data-self-grade="fail">不会</button>
              </div>
            </div>
          ` : ""}
        </div>`;
    }

    const verdictTitle = fb
      ? (fb.correct
          ? "✓ 回答正确"
          : `✗ ${fb.verdict && fb.verdict !== "错" ? fb.verdict : "这次错在哪"}：`)
      : "";

    const feedbackHtml = fb
      ? `<div class="feedback-banner ${fb.correct ? "ok" : "err"} reading-zone">
          <div style="font-weight:600">${verdictTitle}</div>
          ${fb.note ? `<div class="error-spot-highlight">${fmt(fb.note)}</div>` : ""}
          ${!fb.correct && fb.error_spot ? `<div class="error-spot-highlight">${fmt(fb.error_spot)}</div>` : ""}
          ${(fb.missing && fb.missing.length) ? `<ul style="margin:6px 0 0;padding-left:18px">${fb.missing.map((m) => `<li>${fmt(m)}</li>`).join("")}</ul>` : ""}
          ${fb.topic_pitfall ? `<div style="margin-top:6px;font-size:var(--fs-sm)">本节常见易错：${fmt(fb.topic_pitfall)}</div>` : ""}
          ${fb.encouragement ? `<div style="margin-top:5px;font-size:var(--fs-sm);opacity:0.9">${fmt(fb.encouragement)}</div>` : ""}
        </div>`
      : "";

    const hintDrawer = (q.hint && !fb && !pending && !isPlacement)
      ? `<details id="hintDrawer" class="fold-drawer">
          <summary>看一眼思路提示</summary>
          <div class="fold-body reading-zone">${fmt(q.hint)}</div>
        </details>`
      : "";

    const gradingDrawer = (fb && q.grading)
      ? `<details id="gradingDrawer" class="fold-drawer" open>
          <summary>批改思路</summary>
          <div class="fold-body reading-zone">${fmt(q.grading)}</div>
        </details>`
      : "";

    const stepsDrawer = (fb && (q.explanation || (q.steps && q.steps.length)))
      ? `<details id="stepsDrawer" class="fold-drawer" open>
          <summary>整体解析 ${q.answer ? `（答案：${q.answer}）` : ""}</summary>
          <div class="fold-body reading-zone">
            ${q.explanation ? `<div class="step-item">${fmt(q.explanation)}</div>` : ""}
            ${(q.steps || []).map((s, i) => `<div class="step-item"><strong>Step ${i + 1}.</strong> ${fmt(s)}</div>`).join("")}
          </div>
        </details>`
      : "";

    const srcObj = q.source && typeof q.source === "object" ? q.source : null;
    const srcFileStr = srcObj && srcObj.file ? String(srcObj.file) : "";
    const showPage = srcObj && srcObj.page && !new RegExp(`P\\.?\\s*${srcObj.page}\\b`, "i").test(srcFileStr);
    const sourceHtml = srcObj
      ? `<div class="source-provenance">
          <span>出处：${fmt(srcObj.from || "自编")}${srcFileStr ? ` · ${fmt(srcFileStr)}` : ""}${showPage ? ` P.${srcObj.page}` : ""}</span>
          ${srcObj.checked === false ? `<span class="source-unverified">⚠ 未核原页，请对照原资料</span>` : ""}
        </div>`
      : "";

    const renderKeyFormulaHtml = (rawKf) => {
      const kf = String(rawKf || "").trim();
      if (!kf) return "";
      const hasCJK = /[\u4e00-\u9fff]/.test(kf);
      const isPureTex = !hasCJK && /[\\^_{}]/.test(kf);
      if (isPureTex && window.ReviewMath) {
        return `<div class="key-formula-box">${window.ReviewMath.renderTex(kf, true)}</div>`;
      }
      return `<div class="key-formula-box is-prose-rule">${fmt(kf)}</div>`;
    };

    const matchedSeg = (course.study_segments || []).find((s) => activeTopic && (s.topic_id === activeTopic.id || (s.title && activeTopic.title && s.title.includes(activeTopic.title.slice(0, 4)))));
    const inlineKnowledgeHtml = activeTopic
      ? `<div id="inlineKnowledgeCard" class="inline-knowledge-card hidden reading-zone">
          <div class="ai-direct-box-head">
            <strong>知识卡片速查 · ${fmt(activeTopic.title)}</strong>
            <button id="goFullOverviewBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">打开完整知识体系 →</button>
          </div>
          ${renderKeyFormulaHtml(activeTopic.key_formula)}
          <ul style="margin:6px 0;padding-left:18px">
            ${(activeTopic.core_points || []).map((p) => `<li>${fmt(p)}</li>`).join("")}
          </ul>
          ${activeTopic.pitfalls ? `<div style="font-size:var(--fs-sm);color:var(--err-text)">易错提醒：${fmt(activeTopic.pitfalls)}</div>` : ""}
          ${(activeTopic.acceptance_criteria && activeTopic.acceptance_criteria.length)
            ? `<div class="acceptance-box" style="margin-top:8px"><strong>本节过关验收标准</strong><ul>${activeTopic.acceptance_criteria.map((c) => `<li>${fmt(c)}</li>`).join("")}</ul></div>`
            : ""}
          ${matchedSeg && matchedSeg.points && matchedSeg.points.length ? `<div style="margin-top:6px;font-size:var(--fs-sm);color:var(--text-muted)">对应开篇分段：${fmt(matchedSeg.title || "")}</div>` : ""}
        </div>`
      : "";

    const llmReady = !!(appState && appState.llm_ready);
    const aiMode = ((appState && appState.prefs && appState.prefs.ai_assist_mode) === "copy") ? "copy" : "api";
    const ctxLayers = (appState && appState.prefs && appState.prefs.llm_context_layers) || { topic_card: true, weak_profile: true, multi_turn: true };
    const storedCtx = (appState && appState.current_llm_context && appState.current_llm_context.qid === q.id && Array.isArray(appState.current_llm_context.turns) && appState.current_llm_context.turns.length)
      ? appState.current_llm_context
      : null;

    // Linear step-by-step unlocking bottom bar!
    const chapterReadyForTeach = !isMixed && !isReviewQueue && !isPlacement && activeTopic && (activeTopic.chapter_practice_done || streak.fast_track_85);
    let primaryNextHtml = "";
    if (pending) {
      primaryNextHtml = "";
    } else if (isPlacement) {
      primaryNextHtml = fb
        ? `<button id="nextLinearBtn" class="btn-primary">下一题 →</button>`
        : `<button id="placementUnknownBtn" class="btn-ghost">不会，下一题</button>`;
    } else if (isReviewQueue) {
      primaryNextHtml = `<button id="nextLinearBtn" class="btn-primary">${rqIdx + 1 >= rq.length ? "完成本轮回炉 →" : "下一道回炉题 →"}</button>`;
    } else if (isMixed) {
      primaryNextHtml = `<button id="nextLinearBtn" class="btn-primary">${isLastMixed ? (runtime.mixed_early ? "完成综合刷题 →" : "完成终章 · 解锁知识卡册 ✦") : "下一道终章题 →"}</button>`;
    } else if (chapterReadyForTeach && fb) {
      primaryNextHtml = `<button id="unlockTeachBtn" class="btn-primary">本节刷题完成 · 解锁「模拟教 AI」→</button>`;
    } else {
      primaryNextHtml = `<button id="nextLinearBtn" class="btn-primary">${fb ? "下一题 →" : "换一题"}</button>`;
    }

    const leftStatusHint = isPlacement
      ? `<button id="finishPlacementBtn" class="btn-link-muted">先测到这里</button>`
      : isReviewQueue
      ? `<button id="exitReviewQueueBtn" class="btn-ghost">← 返回章节刷题</button>`
      : isMixed
        ? `<span style="font-size:var(--fs-sm);color:var(--text-muted)">跨章节打乱抽题巩固记忆</span>`
        : (chapterReadyForTeach
            ? `<button id="morePracticeBtn" class="btn-ghost">再巩固一题</button>`
            : pending ? "" : `<span style="font-size:var(--fs-sm);color:var(--text-muted)">完成本节题目后解锁反解问答</span>`);

    container.innerHTML = `
      <div>
        <div class="topic-headline">
          ${headlineLeft}
          ${headlineRight}
        </div>

        ${q.passage && q.passage.text ? `<details class="passage-box reading-zone" open><summary>${fmt(q.passage.title || "短文")}</summary><div class="passage-text">${fmt(q.passage.text)}</div></details>` : ""}
        <div class="question-stem reading-zone ${isCloze ? "is-cloze" : ""}">${isCloze ? clozeStem() : fmt(q.stem)}</div>

        ${optionsHtml}
        ${feedbackHtml}
        ${hintDrawer}
        ${gradingDrawer}
        ${stepsDrawer}
        ${sourceHtml}
        <div class="quick-mode-bar ${isPlacement && !fb ? "hidden" : ""}">
          ${activeTopic ? `<button id="toggleKnowledgeCardBtn" class="btn-ghost">回看知识卡片</button>` : ""}
          <div class="explain-action-group">
            <button id="plainExplainBtn" class="btn-ghost">大白话讲解</button>
            <span class="ai-mode-wrap" title="记住你的调用方式：选 API 将始终在小窗内直接生成，选 复制 则复制提示词">
              <span class="ai-mode-label">使用</span>
              <span class="ai-mode-mini" role="group" aria-label="大白话讲解调用方式">
                <button type="button" class="ai-mode-opt ${aiMode === "api" ? "active" : ""}" data-ai-mode="api" aria-pressed="${aiMode === "api"}">API</button>
                <button type="button" class="ai-mode-opt ${aiMode === "copy" ? "active" : ""}" data-ai-mode="copy" aria-pressed="${aiMode === "copy"}">复制</button>
              </span>
            </span>
          </div>
        </div>
        ${inlineKnowledgeHtml}
        <div id="aiDirectExplainBox" class="ai-direct-box ${(storedCtx && !collapsedExplainQids.has(q.id)) ? "" : "hidden"} reading-zone"></div>

        <div class="action-row">
          <div>${leftStatusHint}</div>
          <div style="display:flex;gap:8px;align-items:center">
            ${!isMixed && !isReviewQueue && !isPlacement && activeTopic && !activeTopic.teach_ai_passed
              ? `<button id="deferTopicBtn" class="btn-link-muted" title="时间紧急时先暂挂跳过看下一节">暂挂跳过</button>`
              : ""
            }
            ${primaryNextHtml}
          </div>
        </div>
      </div>
    `;

    // 作答前看过提示 / 知识卡 / 讲解，答对后仍会再考一次
    const markAided = () => {
      if (!fb && !pending) localInteract({ type: "mark_aided", question_id: q.id });
    };
    const hintEl = document.getElementById("hintDrawer");
    if (hintEl) hintEl.addEventListener("toggle", () => { if (hintEl.open) markAided(); });

    container.querySelectorAll("[data-self-grade]").forEach((btn) => {
      btn.onclick = () => localInteract({ type: "grade_local", self_grade: btn.getAttribute("data-self-grade"), question_id: q.id });
    });
    const aiGradeBtn = document.getElementById("aiGradeBtn");
    if (aiGradeBtn) {
      aiGradeBtn.onclick = async () => {
        aiGradeBtn.disabled = true;
        aiGradeBtn.textContent = "批改中…";
        const res = await postJSON("/api/llm/assist", { mode: "grade_short" });
        if (!res || !res.ok) {
          aiGradeBtn.disabled = false;
          aiGradeBtn.textContent = "AI 批改";
          toast((res && res.error) || "批改失败，可以先自评", 3600);
        }
      };
    }

    // Bind occlusion mask boxes if present
    if (isOcclusion) {
      container.querySelectorAll("[data-occ-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.getAttribute("data-occ-idx"));
          const rev = btn.classList.toggle("revealed");
          btn.textContent = rev ? ((q.boxes[i] && q.boxes[i].label) || String(i + 1)) : String(i + 1);
        });
      });
      const showAll = document.getElementById("occShowAllBtn");
      if (showAll) showAll.onclick = () => {
        container.querySelectorAll("[data-occ-idx]").forEach((btn) => {
          const i = Number(btn.getAttribute("data-occ-idx"));
          btn.classList.add("revealed");
          btn.textContent = (q.boxes[i] && q.boxes[i].label) || String(i + 1);
        });
      };
      const hideAll = document.getElementById("occHideAllBtn");
      if (hideAll) hideAll.onclick = () => {
        container.querySelectorAll("[data-occ-idx]").forEach((btn) => {
          const i = Number(btn.getAttribute("data-occ-idx"));
          btn.classList.remove("revealed");
          btn.textContent = String(i + 1);
        });
      };
      const passBtn = document.getElementById("occPassBtn");
      if (passBtn) passBtn.onclick = () => localInteract({ type: "grade_local", self_grade: "pass", question_id: q.id });
      const failBtn = document.getElementById("occFailBtn");
      if (failBtn) failBtn.onclick = () => localInteract({ type: "grade_local", self_grade: "fail", question_id: q.id });
    }

    container.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (fb) return;
        const key = btn.getAttribute("data-key") || "";
        if (multiKeys) {
          if (multiPick.keys.has(key)) multiPick.keys.delete(key); else multiPick.keys.add(key);
          syncMultiPick();
          return;
        }
        localInteract({ type: "grade_local", user_answer: key, question_id: q.id });
      });
    });
    const submitMultiBtn = document.getElementById("submitMultiBtn");
    const syncMultiPick = () => {
      container.querySelectorAll(".option-btn").forEach((b) => {
        const on = multiPick.keys.has(b.getAttribute("data-key"));
        b.classList.toggle("is-picked", on);
        b.setAttribute("aria-pressed", String(on));
      });
      submitMultiBtn.disabled = !multiPick.keys.size;
    };
    if (submitMultiBtn) {
      if (multiPick.qid !== q.id) multiPick = { qid: q.id, keys: new Set() };
      syncMultiPick();
      submitMultiBtn.onclick = () => localInteract({ type: "grade_local", user_answer: [...multiPick.keys].sort().join(""), question_id: q.id });
    }

    const blankInputs = [...container.querySelectorAll("[data-blank]")];
    const submitCloze = () => {
      const vals = blankInputs.map((x) => x.value.replace(/\|/g, "").trim());
      const miss = vals.findIndex((v) => !v);
      if (miss >= 0) {
        toast(`第 ${miss + 1} 空还没填${/词尾|不用加/.test(q.stem) ? "；不用加词尾就写 –" : ""}`);
        blankInputs[miss].focus();
        return;
      }
      localInteract({ type: "grade_local", user_answer: vals.join("|"), question_id: q.id });
    };
    blankInputs.forEach((x, i) => {
      x.addEventListener("input", () => { clozeDraft.vals[i] = x.value; });
      x.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        if (blankInputs[i + 1]) blankInputs[i + 1].focus(); else submitCloze();
      });
    });
    const submitClozeBtn = document.getElementById("submitClozeBtn");
    if (submitClozeBtn) submitClozeBtn.onclick = submitCloze;

    const submitOpenAnswer = () => {
      if (fb || pending) return;
      const ans = ((document.getElementById("openAnswerInput") || {}).value || "").trim();
      if (!ans) {
        toast("请先填写答案");
        return;
      }
      localInteract({ type: "grade_local", user_answer: ans, question_id: q.id });
    };
    const openLocalBtn = document.getElementById("submitOpenLocalBtn");
    if (openLocalBtn) openLocalBtn.onclick = submitOpenAnswer;
    const openInput = document.getElementById("openAnswerInput");
    if (openInput && !fb) {
      openInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing && (q.type !== "short" || e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          submitOpenAnswer();
        }
      });
    }

    const toggleKcBtn = document.getElementById("toggleKnowledgeCardBtn");
    if (toggleKcBtn) {
      toggleKcBtn.onclick = () => {
        const card = document.getElementById("inlineKnowledgeCard");
        if (card && !card.classList.toggle("hidden")) markAided();
      };
    }
    const goFullOv = document.getElementById("goFullOverviewBtn");
    if (goFullOv) {
      goFullOv.onclick = () => localInteract({ type: "set_stage", stage: "overview" });
    }

    const copyExplainPrompt = async () => {
      const ans = ((document.getElementById("openAnswerInput") || {}).value || "").trim() || (fb && fb.user_answer) || "";
      markAided();
      const prompt = [
        `请用通俗大白话重讲这道题：先给直觉画面 → 再拆 2~3 步核心做法 → 点破最容易翻车的 1 个陷阱。`,
        `课程：${course.course_title}`,
        activeTopic ? `考点：${activeTopic.title}` : "",
        `题目：${q.stem}`,
        ans ? `我的作答：${ans}` : ""
      ].filter(Boolean).join("\n");
      await copyToClipboard(prompt);
      toast("大白话讲解提示词已复制到剪贴板", 2800);
    };

    const renderExplainContextBox = (ctxObj, opts = {}) => {
      const box = document.getElementById("aiDirectExplainBox");
      if (!box) return;
      box.classList.remove("hidden");

      if (opts.loading) {
        const layersHint = [
          "当前题目",
          ctxLayers.topic_card !== false ? "考点知识卡" : "",
          ctxLayers.weak_profile !== false ? "薄弱点档案" : "",
          ctxLayers.multi_turn !== false ? "多轮记忆" : ""
        ].filter(Boolean).join(" · ");
        box.innerHTML = `
          <div class="ai-direct-box-head">
            <strong>${opts.loadingText || "正在调用模型 API 生成大白话讲解…"}</strong>
          </div>
          <div class="ai-ctx-bar">挂载上下文：<span>${layersHint}</span></div>
        `;
        return;
      }

      if (opts.needKey) {
        box.innerHTML = `
          <div class="ai-direct-box-head">
            <strong>AI 大白话讲解（API 直出框）</strong>
            <button type="button" id="aiBoxCloseBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">收起</button>
          </div>
          <div class="ai-setup-callout">
            <div>你已开启 <strong>API 直出</strong> 模式，目前尚未填写模型 API Key。填入 Key 后，点击「大白话讲解」会直接在此框生成讲解，并支持带上下文连续追问。</div>
            <div class="ai-setup-callout-actions">
              <button type="button" id="aiBoxGoConfigBtn" class="btn-primary" style="padding:6px 12px;font-size:var(--fs-sm)">去填 API Key →</button>
              <button type="button" id="aiBoxTempCopyBtn" class="btn-ghost" style="padding:5px 10px;font-size:var(--fs-sm)">临时复制讲解词</button>
            </div>
          </div>
        `;
        const goBtn = document.getElementById("aiBoxGoConfigBtn");
        if (goBtn) goBtn.onclick = () => { if (typeof window.__openApiConfigPanel === "function") window.__openApiConfigPanel(); };
        const tmpBtn = document.getElementById("aiBoxTempCopyBtn");
        if (tmpBtn) tmpBtn.onclick = copyExplainPrompt;
        const closeBtn = document.getElementById("aiBoxCloseBtn");
        if (closeBtn) closeBtn.onclick = () => box.classList.add("hidden");
        return;
      }

      if (opts.error) {
        box.innerHTML = `
          <div class="ai-direct-box-head">
            <strong>AI 大白话讲解</strong>
            <div class="ai-direct-head-actions">
              <button type="button" id="aiBoxGoConfigBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">检查 API 配置</button>
              <button type="button" id="aiBoxCloseBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">收起</button>
            </div>
          </div>
          <div style="color:var(--err-text);margin-bottom:6px">调用失败：${fmt(opts.error)}</div>
        `;
        const goBtn = document.getElementById("aiBoxGoConfigBtn");
        if (goBtn) goBtn.onclick = () => { if (typeof window.__openApiConfigPanel === "function") window.__openApiConfigPanel(); };
        const closeBtn = document.getElementById("aiBoxCloseBtn");
        if (closeBtn) closeBtn.onclick = () => box.classList.add("hidden");
        return;
      }

      const entry = ctxObj || {};
      const turns = Array.isArray(entry.turns) ? entry.turns : [];
      const layers = Array.isArray(entry.layers_active) && entry.layers_active.length
        ? entry.layers_active
        : ["当前题目", "考点知识卡"];
      const estTok = Number(entry.est_tokens || 0);
      const trimmed = Number(entry.trimmed_turns || 0);
      const metaLabel = [entry.model || "", entry.latency_ms ? `${entry.latency_ms}ms` : ""].filter(Boolean).join(" · ");

      const threadHtml = turns.map((t, idx) => {
        if (t.role === "user" && idx === 0 && t.content === "请用大白话重讲这道题") return "";
        const isUser = t.role === "user";
        return `
          <div class="ai-explain-turn ${isUser ? "user" : "assistant"}">
            ${idx > 1 || isUser ? `<div class="ai-explain-turn-role">${isUser ? "我的追问" : "AI 助教"}</div>` : ""}
            <div>${fmt(t.content || "").replace(/\n/g, "<br/>")}</div>
          </div>
        `;
      }).join("");

      box.innerHTML = `
        <div class="ai-direct-box-head">
          <strong>AI 大白话讲解${metaLabel ? `（${metaLabel}）` : ""}</strong>
          <div class="ai-direct-head-actions">
            <button type="button" id="aiBoxRegenBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">重新生成</button>
            <button type="button" id="aiBoxClearCtxBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">清空上下文</button>
            <button type="button" id="aiBoxCloseBtn" class="btn-link-muted" style="font-size:var(--fs-xs)">收起</button>
          </div>
        </div>
        <div class="ai-ctx-bar" title="自动按滑动窗口控制上下文体积，省 Token 且不跑偏">
          <span>上下文</span>
          ${layers.map((l) => `<span class="ai-ctx-tag">${l}</span>`).join("")}
          ${estTok ? `<span style="margin-left:auto">约 ~${estTok} tok${trimmed > 0 ? ` · 已压缩 ${trimmed} 条旧轮` : ""}</span>` : ""}
        </div>
        <div id="aiExplainThread" class="ai-explain-thread">${threadHtml}</div>
        <div class="ai-followup-row">
          <input id="aiFollowupInput" class="clean-input" type="text" placeholder="没听懂哪一步？直接追问（自动带入本题上下文）…" />
          <button type="button" id="aiFollowupSendBtn" class="btn-primary">追问</button>
        </div>
      `;

      const threadEl = document.getElementById("aiExplainThread");
      if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;

      const closeBtn = document.getElementById("aiBoxCloseBtn");
      if (closeBtn) closeBtn.onclick = () => {
        collapsedExplainQids.add(q.id);
        box.classList.add("hidden");
      };
      const regenBtn = document.getElementById("aiBoxRegenBtn");
      if (regenBtn) regenBtn.onclick = () => runDirectExplain(true);
      const clearBtn = document.getElementById("aiBoxClearCtxBtn");
      if (clearBtn) {
        clearBtn.onclick = async () => {
          await postJSON("/api/llm/context/clear", { qid: q.id });
          box.classList.add("hidden");
          toast("已清空本题上下文记忆");
        };
      }

      const sendFollowup = async () => {
        const inp = document.getElementById("aiFollowupInput");
        const sendBtn = document.getElementById("aiFollowupSendBtn");
        const text = ((inp && inp.value) || "").trim();
        if (!text) return;
        if (!(appState && appState.llm_ready)) {
          renderExplainContextBox(null, { needKey: true });
          return;
        }
        const ans = ((document.getElementById("openAnswerInput") || {}).value || "").trim() || (fb && fb.user_answer) || "";
        if (inp) inp.disabled = true;
        if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = "思考中…"; }
        const res = await postJSON("/api/llm/assist", {
          mode: "explain_followup",
          question: q,
          user_answer: ans,
          prompt: text
        });
        if (res && res.ok) {
          const nextCtx = res.context || {
            qid: q.id,
            turns: turns.concat([{ role: "user", content: text }, { role: "assistant", content: res.text || "" }]),
            model: res.model,
            latency_ms: res.latency_ms,
            layers_active: layers,
            est_tokens: estTok
          };
          renderExplainContextBox(nextCtx);
        } else {
          if (inp) inp.disabled = false;
          if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = "追问"; }
          toast((res && res.error) || "追问失败，请检查模型 API 设置", 3400);
        }
      };

      const sendBtn = document.getElementById("aiFollowupSendBtn");
      if (sendBtn) sendBtn.onclick = sendFollowup;
      const fInp = document.getElementById("aiFollowupInput");
      if (fInp) {
        fInp.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            sendFollowup();
          }
        });
      }
    };

    const runDirectExplain = async (forceRegen = false) => {
      collapsedExplainQids.delete(q.id);
      if (!forceRegen && storedCtx && storedCtx.turns && storedCtx.turns.length) {
        renderExplainContextBox(storedCtx);
        return;
      }
      if (!(appState && appState.llm_ready)) {
        renderExplainContextBox(null, { needKey: true });
        return;
      }
      const ans = ((document.getElementById("openAnswerInput") || {}).value || "").trim() || (fb && fb.user_answer) || "";
      renderExplainContextBox(null, { loading: true });
      const btn = document.getElementById("plainExplainBtn");
      if (btn) btn.disabled = true;
      const res = await postJSON("/api/llm/assist", { mode: "explain_plain", question: q, user_answer: ans });
      if (btn) btn.disabled = false;
      if (res && res.ok) {
        const ctxEntry = res.context || {
          qid: q.id,
          turns: [{ role: "assistant", content: res.text || "" }],
          model: res.model,
          latency_ms: res.latency_ms,
          layers_active: ["当前题目", "考点知识卡"],
          est_tokens: 0
        };
        renderExplainContextBox(ctxEntry);
      } else {
        renderExplainContextBox(null, { error: (res && res.error) || "请检查模型 API 设置" });
      }
    };

    if (storedCtx && !collapsedExplainQids.has(q.id)) {
      renderExplainContextBox(storedCtx);
    }

    container.querySelectorAll("[data-ai-mode]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextMode = btn.getAttribute("data-ai-mode") === "copy" ? "copy" : "api";
        if (appState && appState.prefs) appState.prefs.ai_assist_mode = nextMode;
        container.querySelectorAll("[data-ai-mode]").forEach((b) => {
          const isAct = b.getAttribute("data-ai-mode") === nextMode;
          b.classList.toggle("active", isAct);
          b.setAttribute("aria-pressed", String(isAct));
        });
        if (typeof window.__syncApiPrefsControls === "function") window.__syncApiPrefsControls();
        await savePrefs({ ai_assist_mode: nextMode });
        toast(nextMode === "api" ? "已切换为 API 直出（已记住）" : "已切换为复制提示词", 2200);
      });
    });

    const plainExplainBtn = document.getElementById("plainExplainBtn");
    if (plainExplainBtn) {
      plainExplainBtn.onclick = async () => {
        const curMode = ((appState && appState.prefs && appState.prefs.ai_assist_mode) === "copy") ? "copy" : "api";
        if (curMode === "copy") {
          await copyExplainPrompt();
          return;
        }
        await runDirectExplain();
      };
    }

    const exitRqBtn = document.getElementById("exitReviewQueueBtn");
    if (exitRqBtn) exitRqBtn.onclick = () => localInteract({ type: "set_stage", stage: "practice" });

    const nextBtn = document.getElementById("nextLinearBtn");
    if (nextBtn) nextBtn.onclick = () => localInteract({ type: "next_bank_question" });

    const plUnknownBtn = document.getElementById("placementUnknownBtn");
    if (plUnknownBtn) plUnknownBtn.onclick = () => localInteract({ type: "placement_unknown", question_id: q.id });
    const plFinishBtn = document.getElementById("finishPlacementBtn");
    if (plFinishBtn) plFinishBtn.onclick = () => localInteract({ type: "finish_placement" });

    const moreBtn = document.getElementById("morePracticeBtn");
    if (moreBtn) moreBtn.onclick = () => localInteract({ type: "next_bank_question" });

    const unlockTeachBtn = document.getElementById("unlockTeachBtn");
    if (unlockTeachBtn && activeTopic) {
      unlockTeachBtn.onclick = () => {
        if (window.ReviewAudio) window.ReviewAudio.play("click");
        localInteract({ type: "select_topic", topic_id: activeTopic.id, stage: "teach_ai", strict_gate: false, reset_teach: true });
      };
    }

    const deferBtn = document.getElementById("deferTopicBtn");
    if (deferBtn && activeTopic) {
      deferBtn.onclick = () => {
        localInteract({ type: "defer_topic", topic_id: activeTopic.id });
        toast("已暂挂本节，先进入下一核心考点");
      };
    }
  }

  /* ---------------- View 2: Unlocked Reverse-Explanation Gate ("模拟教 AI") ---------------- */
  function renderTeachAIStage(container, course, runtime, activeTopic) {
    if (!activeTopic) return;
    const dialogue = runtime.teach_dialogue || [];
    const passLine = activeTopic.pass_line || 60;

    const acList = Array.isArray(activeTopic.acceptance_criteria) ? activeTopic.acceptance_criteria : [];
    const acHtml = acList.length
      ? `<div class="acceptance-box">
          <strong>本节硬性验收标准（讲透以下要点即达标过关）</strong>
          <ul>${acList.map((c) => `<li>${fmt(c)}</li>`).join("")}</ul>
        </div>`
      : "";

    container.innerHTML = `
      <div>
        <div class="topic-headline">
          <span class="headline-title">反解检验：讲给 AI 听 · ${activeTopic.title}</span>
          <span>达标线 ${passLine} 分</span>
        </div>
        ${acHtml}

        <div id="teachChatStream" class="chat-stream reading-zone">
          ${dialogue.map((turn) => `
            <div class="chat-bubble ${turn.role === "user" ? "user" : "ai"}">
              <div class="chat-role-label" style="${turn.role === "user" ? "color:inherit;opacity:0.75" : ""}">
                ${turn.role === "user" ? "我的讲解" : "AI 同桌提问"}
              </div>
              <div>${fmt(turn.text)}</div>
            </div>
          `).join("")}
        </div>

        <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px">
          <textarea id="teachReplyBox" class="clean-textarea" rows="3" placeholder="用自己的大白话把核心条件和易错点讲清楚（或直接在 Agent 对话框按内置语音键口述）…"></textarea>

          <details class="fold-drawer">
            <summary>使用豆包 / 外部网页 AI？点击粘贴它的评分回复同步过关</summary>
            <div class="fold-body">
              <textarea id="externalEvalPasteBox" class="clean-textarea" rows="2" placeholder="把外部 AI 输出的评分 JSON 粘贴到这里即可弹出过关窗口…" style="font-size:var(--fs-sm)"></textarea>
              <button id="applyExternalEvalBtn" class="choice-chip active" style="margin-top:6px">同步评分结果</button>
            </div>
          </details>

          <div class="action-row" style="margin-top:4px;flex-wrap:wrap;gap:8px">
            <button id="backToPracticeBtn" class="btn-ghost">← 回去做题</button>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${((appState && appState.prefs && appState.prefs.ai_assist_mode) !== "copy" || (appState && appState.llm_ready)) ? `<button id="directTeachEvalBtn" class="btn-ghost">AI 直接点评评分</button>` : ""}
              <button id="sendTeachReplyBtn" class="btn-primary">复制讲解给 AI →</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const stream = document.getElementById("teachChatStream");
    if (stream) stream.scrollTop = stream.scrollHeight;

    document.getElementById("backToPracticeBtn").onclick = () => {
      localInteract({ type: "set_stage", stage: "practice" });
    };

    const directTeachBtn = document.getElementById("directTeachEvalBtn");
    if (directTeachBtn) {
      directTeachBtn.onclick = async () => {
        if (!(appState && appState.llm_ready)) {
          toast("请先在「设置 → 模型 API」填写 API Key 即可直接点评评分", 3200);
          if (typeof window.__openApiConfigPanel === "function") window.__openApiConfigPanel();
          return;
        }
        const text = (document.getElementById("teachReplyBox").value || "").trim();
        if (!text) {
          toast("请先写下你的讲解再点评～");
          return;
        }
        directTeachBtn.disabled = true;
        directTeachBtn.textContent = "点评中…";
        document.getElementById("teachReplyBox").value = "";
        const res = await postJSON("/api/llm/assist", { mode: "teach_evaluate", topic_id: activeTopic.id, user_input: text });
        directTeachBtn.disabled = false;
        directTeachBtn.textContent = "AI 直接点评评分";
        if (!res || !res.ok) {
          toast((res && res.error) || "直调评分失败，可点右侧复制给外部 Agent", 3600);
        }
      };
    }

    document.getElementById("sendTeachReplyBtn").onclick = async () => {
      const text = (document.getElementById("teachReplyBox").value || "").trim();
      if (!text) {
        toast("请先写下讲解，或直接在对话框按语音按钮口述～");
        return;
      }
      document.getElementById("teachReplyBox").value = "";
      const lastQuestion = dialogue.length ? dialogue[dialogue.length - 1].text : activeTopic.title;
      const acPromptPart = acList.length ? `\n本节硬性验收标准：${acList.map((c, i) => `${i + 1}) ${c}`).join("；")}（请逐条核验，按四档判分不放水）。` : "";
      const dualPrompt = `[课程：${course.course_title}] [模拟教AI · ${activeTopic.id} ${activeTopic.title}（达标线${passLine}分）]${acPromptPart}
针对提问“${lastQuestion}”，我的讲解是：“${text}”（请对语音同音学术词自动容错）。
- 如果你是本地 Agent，请判断是否需追问，若已讲清请用 scripts/cli.py score --topic-id "${activeTopic.id}" --score <分数> --feedback "<点评>" --summary "<总结>" 同步评分；
- 如果你是豆包/网页 AI，请评价我的讲解并在回复末尾附上代码块：
\`\`\`json
{"action":"teach_score","topic_id":"${activeTopic.id}","raw_score":88,"feedback":"简短点评","user_summary":"提炼我刚才讲解的一句话精华"}
\`\`\``;
      await queueAgentPrompt("teach_reply", dualPrompt, { user_input: text });
    };

    const extBtn = document.getElementById("applyExternalEvalBtn");
    if (extBtn) {
      extBtn.onclick = async () => {
        const raw = (document.getElementById("externalEvalPasteBox").value || "").trim();
        const res = await postJSON("/api/paste-ai-output", { raw_text: raw });
        if (!res || !res.ok) {
          toast((res && res.error) || "未识别到评分数据", 3000);
        }
      };
    }
  }

  /* ---------------- 100-Point Score Modal ---------------- */
  function renderScoreModalIfAny(modal, updatedAt) {
    const backdrop = document.getElementById("scoreModal");
    if (!modal) {
      backdrop.classList.add("hidden");
      return;
    }
    backdrop.classList.remove("hidden");

    const mKey = `${updatedAt}_${modal.topic_id}_${modal.score}`;
    if (mKey !== lastModalKey) {
      lastModalKey = mKey;
      if (window.ReviewAudio) window.ReviewAudio.play(modal.passed ? "pass" : "wrong");
      if (window.ReviewMascotController) {
        window.ReviewMascotController.react(
          modal.passed ? "celebrate" : "comfort",
          modal.passed ? `漂亮！${modal.score} 分过关，解锁下一步啦！` : `离 ${modal.pass_line} 分只差一点点，补上漏掉的细节再来一次！`
        );
      }
    }

    document.getElementById("scoreTopicLabel").textContent = `${modal.topic_title}（过关线 ${modal.pass_line} 分）`;
    const circle = document.getElementById("scoreCircle");
    circle.className = `score-circle ${modal.passed ? "pass" : "retry"}`;
    document.getElementById("scoreNumber").textContent = modal.score;
    document.getElementById("scoreStatusBadge").textContent = modal.passed
      ? (modal.all_completed ? "🏆 全章节过关！解锁终章综合题" : "🎉 顺利过关！解锁下一小节")
      : "🌱 差一点点，回看要点后再试一轮";
    document.getElementById("scoreFeedbackText").innerHTML = fmt(modal.feedback || "");
    const sumBox = document.getElementById("scoreSummaryBox");
    if (modal.user_summary) {
      sumBox.style.display = "block";
      sumBox.innerHTML = `<strong>已记入通关卡片总结：</strong><br/>${fmt(modal.user_summary)}`;
    } else {
      sumBox.style.display = "none";
    }

    const confirmBtn = document.getElementById("scoreModalConfirmBtn");
    confirmBtn.textContent = modal.passed
      ? (modal.all_completed ? "开启终章综合题 →" : "进入下一节刷题 →")
      : "继续补充讲解";
    confirmBtn.onclick = () => localInteract({ type: "close_score_modal" });
  }

  /* ---------------- Course Document & Searchable Outline Modal ---------------- */
  function openSelectorModal(presetIntent, preselectWeak) {
    if (!appState) return;
    if (presetIntent) selectedIntent = presetIntent;

    const modal = document.getElementById("selectorModal");
    modal.classList.remove("hidden");

    const folderBox = document.getElementById("courseFolderChips");
    const courses = appState.courses || [];
    folderBox.innerHTML = courses.length
      ? courses.map((c) => `
          <button class="course-row" data-switch-slug="${esc(c.slug)}" aria-current="${c.slug === appState.course_slug}">
            <strong>${esc(c.course_title)}</strong>
            <small>讲通 ${c.passed_topics} / ${c.total_topics} 节</small>
            <span class="slim-track"><span class="slim-fill" style="display:block;width:${c.total_topics ? (c.passed_topics / c.total_topics) * 100 : 0}%"></span></span>
          </button>
        `).join("")
      : "";
    document.getElementById("outlineGroup").classList.toggle("hidden", !appState.course);

    folderBox.querySelectorAll("[data-switch-slug]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        onboardingOverrideOpen = false;
        startUploadChosen = false;
        albumOverrideOpen = false;
        await postJSON("/api/switch-course", { course_slug: btn.getAttribute("data-switch-slug") });
        setTimeout(() => openSelectorModal(selectedIntent, false), 140);
      });
    });

    const topics = (appState.course && appState.course.topics) || [];
    const curTid = appState.runtime && appState.runtime.active_topic_id;
    selectedOutlineTopicId = (preselectWeak && appState.course && (appState.course.weak_topic_ids || [])[0])
      || curTid
      || (topics[0] && topics[0].id)
      || "";

    document.getElementById("outlineSearchInput").value = "";
    renderOutlineItems("");

    const selRow = document.querySelector("#outlineListBox .outline-row.selected");
    if (selRow) selRow.scrollIntoView({ block: "nearest" });
    document.querySelector("#selectorModal .ai-actions").open = !!presetIntent || !appState.course;

    document.querySelectorAll("#intentChips [data-intent]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-intent") === selectedIntent);
    });
    const directVarBtn = document.getElementById("directLlmVariantBtn");
    const modalAiMode = ((appState && appState.prefs && appState.prefs.ai_assist_mode) === "copy") ? "copy" : "api";
    if (directVarBtn) directVarBtn.classList.toggle("hidden", !(appState && appState.has_course && (modalAiMode === "api" || appState.llm_ready)));
    refreshGeneratedPrompt();
  }

  function renderOutlineItems(keyword) {
    const box = document.getElementById("outlineListBox");
    const topics = (appState && appState.course && appState.course.topics) || [];
    const kw = (keyword || "").trim().toLowerCase();
    const list = topics.filter((t) => {
      if (!kw) return true;
      const hay = `${t.id} ${t.title} ${(t.core_points || []).join(" ")}`.toLowerCase();
      return hay.includes(kw);
    });

    if (!list.length) {
      box.innerHTML = `<div style="padding:10px;font-size:var(--fs-sm);color:var(--text-muted)">未找到匹配考点</div>`;
      return;
    }

    box.innerHTML = list.map((t) => `
      <div class="outline-row ${t.id === selectedOutlineTopicId ? "selected" : ""}" data-oid="${esc(t.id)}">
        <span class="outline-name"><i class="kmap-dot" data-level="${esc((t.mastery || {}).level || "new")}"></i><span>${fmt(t.title)}</span></span>
        <span class="outline-status">${t.mastery ? esc(t.mastery.label) : ""}</span>
        <button type="button" class="outline-go" data-go="${esc(t.id)}">去练</button>
      </div>`).join("");

    box.querySelectorAll(".outline-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        const tid = row.getAttribute("data-oid") || "";
        if (e.target.closest("[data-go]")) {
          document.getElementById("selectorModal").classList.add("hidden");
          onboardingOverrideOpen = false;
          albumOverrideOpen = false;
          localInteract({ type: "select_topic", topic_id: tid, stage: "practice" });
          return;
        }
        selectedOutlineTopicId = tid;
        renderOutlineItems(document.getElementById("outlineSearchInput").value);
        refreshGeneratedPrompt();
      });
    });
  }

  function refreshGeneratedPrompt() {
    if (!appState || !appState.course) {
      fetchBootstrapPrompt().then((text) => { document.getElementById("generatedPromptBox").value = text; });
      return;
    }
    const cTitle = appState.course.course_title;
    const topics = appState.course.topics || [];
    const tObj = topics.find((t) => t.id === selectedOutlineTopicId) || topics[0];
    const tName = tObj ? `${tObj.id} ${tObj.title}` : cTitle;

    const profWps = ((appState.profile && appState.profile.weak_points) || []).slice(0, 2);
    const profHint = profWps.length ? `（参考我的薄弱点档案：${profWps.map((w) => `${w.topic}-${w.reason}`).join("；")}）` : "";
    let text = "";
    if (selectedIntent === "practice_variant") {
      text = `[课程：${cTitle}] [针对内容：${tName}] 请围绕这一节的核心考法再给我生成 2 道基础变式题同步到复习小窗口${profHint}。`;
    } else if (selectedIntent === "fix_weakness") {
      const errNote = (tObj && tObj.last_error_spot) ? `（我之前卡在：${tObj.last_error_spot}）` : profHint;
      text = `[课程：${cTitle}] [薄弱点拆解：${tName}] 我在这部分容易出错${errNote}，请帮我通俗讲透易错边界，并补一道温和同类新题。`;
    } else {
      text = `[课程：${cTitle}] 我想补充老师重点划的核心内容，请帮我交叉核对（有据/孤证/漏划）后加入课程题库并排入刷题队列：`;
    }
    document.getElementById("generatedPromptBox").value = text;
  }

  /* ---------------- Text-Selection "问 AI 这一步" Micro-Chip ---------------- */
  function setupSelectionAskChip() {
    const chip = document.getElementById("selectionAskChip");
    let capturedText = "";

    function updateChip() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        chip.classList.add("hidden");
        return;
      }
      const txt = sel.toString().trim();
      if (txt.length < 2 || txt.length > 260) {
        chip.classList.add("hidden");
        return;
      }
      const anchor = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
      if (!anchor || !anchor.closest || !anchor.closest(".reading-zone")) {
        chip.classList.add("hidden");
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        chip.classList.add("hidden");
        return;
      }
      capturedText = txt;
      chip.style.left = `${Math.round(Math.max(12, Math.min(window.innerWidth - 135, rect.left + rect.width / 2 - 55)))}px`;
      chip.style.top = `${Math.round(Math.max(12, rect.top - 36))}px`;
      chip.classList.remove("hidden");
    }

    document.addEventListener("mouseup", () => setTimeout(updateChip, 20));
    document.addEventListener("keyup", () => setTimeout(updateChip, 20));
    document.addEventListener("scroll", () => {
      chip.classList.add("hidden");
      hideTermPopover(true);
    }, true);
    document.addEventListener("click", (e) => {
      const pop = document.getElementById("termPopover");
      if (!pop || pop.classList.contains("hidden")) return;
      if (e.target && (e.target.closest(".term-link") || e.target.closest("#termPopover"))) return;
      hideTermPopover(true);
    });
    chip.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });

    chip.addEventListener("click", async () => {
      if (!capturedText || !appState || !appState.course) return;
      const activeT = getActiveTopic(appState.course, appState.runtime);
      const prompt = `[课程：${appState.course.course_title}] [小节：${activeT ? activeT.title : ""}] 我没看懂这一处：“${capturedText}”，请用通俗的话帮我讲一下！`;
      chip.classList.add("hidden");
      try { window.getSelection().removeAllRanges(); } catch (_) {}
      await queueAgentPrompt("ask_selection", prompt, { selected_text: capturedText });
    });
  }

  /* ---------------- Global Controls & Silent Keyboard Flow ---------------- */
  function openExportCenterModal() {
    const m = document.getElementById("exportCenterModal");
    if (m) m.classList.remove("hidden");
  }

  function bindGlobalControls() {
    document.getElementById("onboardingHelpBtn").addEventListener("click", () => {
      if (window.ReviewAudio) window.ReviewAudio.play("click");
      albumOverrideOpen = false;
      onboardingOverrideOpen = !onboardingOverrideOpen;
      if (appState) renderAll(appState);
    });

    document.getElementById("albumQuickBtn").addEventListener("click", () => {
      if (window.ReviewAudio) window.ReviewAudio.play("click");
      onboardingOverrideOpen = false;
      albumOverrideOpen = !albumOverrideOpen;
      if (appState) renderAll(appState);
    });

    const settingsBtn = document.getElementById("settingsBtn");
    const settingsPop = document.getElementById("settingsPopover");
    function setPanel(open) {
      if (open) ensureMascotChips();
      settingsPop.classList.toggle("hidden", !open);
      settingsBtn.setAttribute("aria-expanded", String(open));
      if (open) settingsPop.scrollTop = 0;
    }
    settingsBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      window.ReviewAudio?.play("click");
      setPanel(settingsPop.classList.contains("hidden"));
    });
    document.getElementById("closePrefs").onclick = () => { setPanel(false); settingsBtn.focus(); };
    document.addEventListener("click", e => {
      if (!settingsPop.contains(e.target) && !settingsBtn.contains(e.target)) setPanel(false);
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !settingsPop.classList.contains("hidden")) {
        setPanel(false); settingsBtn.focus(); e.stopImmediatePropagation();
      }
    });
    const tabs = settingsPop.querySelectorAll("[data-page]");
    const switchSettingsTab = (pageId) => {
      tabs.forEach(btn => {
        const isTarget = btn.dataset.page === pageId;
        btn.setAttribute("aria-pressed", String(isTarget));
        document.getElementById(btn.dataset.page).hidden = !isTarget;
      });
      if (pageId === "apiConfig") {
        ensureApiConfigLoaded();
        if (typeof window.__syncApiPrefsControls === "function") window.__syncApiPrefsControls();
      }
      settingsPop.scrollTop = 0;
    };
    tabs.forEach(tab => tab.onclick = () => switchSettingsTab(tab.dataset.page));
    window.__openApiConfigPanel = () => {
      setPanel(true);
      switchSettingsTab("apiConfig");
      const keyEl = document.getElementById("apiKeyInput");
      if (keyEl) setTimeout(() => keyEl.focus(), 60);
    };
    document.querySelectorAll("[data-theme-val]").forEach(btn => {
      const sample = document.createElement("div");
      sample.dataset.theme = btn.dataset.themeVal;
      document.body.append(sample);
      const style = getComputedStyle(sample);
      for (const [key, token] of [["ink","--accent"], ["bg","--bg-app"], ["paper","--bg-subtle"]]) {
        btn.style.setProperty("--chip-"+key, style.getPropertyValue(token));
      }
      sample.remove();
    });
    // 懒加载设置弹窗内的玩偶缩略图：冷启动零额外图片请求，首次打开设置时才渲染！
    let mascotChipsBuilt = false;
    const ensureMascotChips = () => {
      if (mascotChipsBuilt) return;
      mascotChipsBuilt = true;
      const host = document.getElementById("mascotChips");
      if (!host) return;
      const pets = window.ReviewMascots.MASCOTS;
      for (const id of [...Object.keys(pets), "none"]) {
        const btn = document.createElement("button");
        btn.className = "choice-chip";
        btn.dataset.mascotVal = id;
        btn.innerHTML = pets[id]?.render("perch") ||
          '<svg viewBox="0 0 44 36" fill="none" stroke="currentColor" opacity=".52"><circle cx="22" cy="18" r="11"/><path d="M14 26L30 10"/></svg>';
        btn.append(pets[id]?.name || "无玩偶");
        btn.addEventListener("click", () => {
          if (id !== "none" && window.ReviewGachaRegistry && appState && appState.prefs) {
            const meta = window.ReviewGachaRegistry.findMascotMeta(id);
            const unlocked = !meta || window.ReviewGachaRegistry.isItemUnlocked(meta, appState.prefs.gacha_wallet, !!appState.prefs.free_preview_gacha);
            if (!unlocked) {
              toast("该玩偶尚未解锁：可在「盲盒」抽取，或进「展柜」使用首次免费名额");
              return;
            }
          }
          if (window.ReviewMascotController) window.ReviewMascotController.setMascot(id);
          if (id !== "none") window.ReviewAudio?.playMascotSound?.(id, "poke");
          if (appState && appState.prefs) appState.prefs.mascot_id = id;
          applyPrefsToUI(appState ? appState.prefs : {}, appState && appState.course);
          savePrefs({ mascot_id: id });
        });
        host.append(btn);
      }
      if (appState && appState.prefs) applyPrefsToUI(appState.prefs, appState.course);
    };
    document.getElementById("deckStyle").onchange = e => {
      window.ReviewCardsView.closeModel();
      savePrefs({deck_style:e.target.value});
      toast("已更新图案，点「查看 3D 卡」即可预览");
    };

    document.querySelectorAll("[data-theme-val]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-theme-val");
        document.documentElement.setAttribute("data-theme", val);
        if (window.ReviewAudio) window.ReviewAudio.play("click");
        savePrefs({ theme: val });
        if (appState && appState.prefs) {
          appState.prefs.theme = val;
          applyPrefsToUI(appState.prefs, appState.course);
        }
      });
    });

    const skipDrawEl = document.getElementById("skipDrawToggle");
    if (skipDrawEl) skipDrawEl.addEventListener("change", e => setSkipDraw(e.target.checked));
    document.getElementById("noMotionToggle").addEventListener("change", (e) => {
      if (e.target.checked) window.ReviewCardsView.closeModel();
      document.documentElement.classList.toggle("no-motion", e.target.checked);
      savePrefs({ no_motion: e.target.checked });
    });

    document.getElementById("formulaBorderToggle").addEventListener("change", (e) => {
      document.body.classList.toggle("formula-bordered", e.target.checked);
      savePrefs({ formula_border: e.target.checked });
    });

    document.querySelectorAll("[data-typo-val]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-typo-val");
        if (appState && appState.prefs) appState.prefs.typography_mode = val;
        applyPrefsToUI(appState ? appState.prefs : { typography_mode: val }, appState && appState.course);
        savePrefs({ typography_mode: val });
      });
    });

    const focusToggle = document.getElementById("focusMinimalToggle");
    if (focusToggle) {
      focusToggle.addEventListener("change", async (e) => {
        const val = !!e.target.checked;
        if (appState && appState.prefs) appState.prefs.focus_minimal = val;
        applyPrefsToUI(appState ? appState.prefs : { focus_minimal: val }, appState && appState.course);
        await savePrefs({ focus_minimal: val });
        toast(val ? "已开启简洁专注模式：已屏蔽盲盒、展柜、玩偶与全部音效" : "已关闭简洁专注模式，欢迎回来～");
      });
    }

    const freePrevToggle = document.getElementById("freePreviewToggle");
    if (freePrevToggle) {
      freePrevToggle.addEventListener("change", async (e) => {
        const val = !!e.target.checked;
        if (appState && appState.prefs) appState.prefs.free_preview_gacha = val;
        applyPrefsToUI(appState ? appState.prefs : { free_preview_gacha: val }, appState && appState.course);
        await savePrefs({ free_preview_gacha: val });
        toast(val ? "已开启自由预览：全部玩偶与挂饰可试用" : "已切回盲盒解锁模式");
      });
    }

    const tolerantLangEl = document.getElementById("tolerantLangToggle");
    if (tolerantLangEl) {
      tolerantLangEl.addEventListener("change", async (e) => {
        const val = !!e.target.checked;
        if (appState && appState.prefs) appState.prefs.tolerant_lang_match = val;
        await savePrefs({ tolerant_lang_match: val });
        toast(val ? "已开启多语言容错（忽略重音与全半角差异）" : "已切换为严格多语言字符匹配");
      });
    }

    const openGachaPrefsBtn = document.getElementById("openGachaFromPrefsBtn");
    if (openGachaPrefsBtn) {
      openGachaPrefsBtn.addEventListener("click", () => {
        setPanel(false);
        window.ReviewGachaBox?.open();
      });
    }

    document.getElementById("resetPerchBtn").addEventListener("click", () => {
      if (window.ReviewMascotController) window.ReviewMascotController.resetPerch();
    });

    document.querySelectorAll("[data-sound-val]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-sound-val");
        if (window.ReviewAudio) {
          window.ReviewAudio.setPack(val);
          window.ReviewAudio.play("correct");
        }
        if (appState && appState.prefs) appState.prefs.sound_pack = val;
        applyPrefsToUI(appState ? appState.prefs : {}, appState && appState.course);
        savePrefs({ sound_pack: val });
      });
    });

    document.getElementById("muteToggle").addEventListener("change", (e) => {
      if (window.ReviewAudio) window.ReviewAudio.setMuted(e.target.checked);
      savePrefs({ muted: e.target.checked });
    });

    document.getElementById("pinWindowBtn").addEventListener("click", async (e) => {
      const nextPin = !e.currentTarget.classList.contains("active");
      e.currentTarget.classList.toggle("active", nextPin);
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nativeHost) {
        window.webkit.messageHandlers.nativeHost.postMessage({ type: "setPin", pinned: nextPin });
      }
      await postJSON("/api/pin-window", { pinned: nextPin });
      toast(nextPin ? "已置顶小窗口" : "已取消置顶");
    });

    // Course selector & searchable outline
    document.getElementById("courseSelectorBtn").addEventListener("click", () => {
      if (onboardingOverrideOpen && appState && appState.has_course) {
        onboardingOverrideOpen = false;
        renderAll(appState);
        return;
      }
      openSelectorModal("", false);
    });
    document.getElementById("weakBadgeBtn").addEventListener("click", () => openSelectorModal("fix_weakness", true));
    const reviewQueueBtn = document.getElementById("reviewQueueBtn");
    if (reviewQueueBtn) {
      reviewQueueBtn.addEventListener("click", async () => {
        await localInteract({ type: "start_review_queue" });
      });
    }
    const directVarBtn = document.getElementById("directLlmVariantBtn");
    if (directVarBtn) {
      directVarBtn.addEventListener("click", async () => {
        if (!(appState && appState.llm_ready)) {
          document.getElementById("selectorModal").classList.add("hidden");
          toast("请先填写模型 API Key 即可直接出变式题", 3000);
          if (typeof window.__openApiConfigPanel === "function") window.__openApiConfigPanel();
          return;
        }
        directVarBtn.disabled = true;
        directVarBtn.textContent = "正在生成变式题…";
        const res = await postJSON("/api/llm/assist", {
          mode: "generate_variants",
          topic_id: selectedOutlineTopicId,
          intent: selectedIntent
        });
        directVarBtn.disabled = false;
        directVarBtn.textContent = "直接出 2 道变式";
        if (res && res.ok) {
          document.getElementById("selectorModal").classList.add("hidden");
          toast(`已直调生成 ${res.added_count || 2} 道新变式题并切入练习！`, 3000);
        } else {
          toast((res && res.error) || "生成失败，请检查模型 API 配置", 3600);
        }
      });
    }

    // ---------------- Export & Print Center Modal Bindings ----------------
    const closeExpBtn = document.getElementById("closeExportCenterBtn");
    if (closeExpBtn) closeExpBtn.onclick = () => document.getElementById("exportCenterModal").classList.add("hidden");
    const openExpPrefs = document.getElementById("openExportCenterFromPrefsBtn");
    if (openExpPrefs) openExpPrefs.onclick = () => { setPanel(false); openExportCenterModal(); };
    const openExpModal = document.getElementById("openExportCenterFromModalBtn");
    if (openExpModal) openExpModal.onclick = () => { document.getElementById("selectorModal").classList.add("hidden"); openExportCenterModal(); };

    const triggerDownload = (url, filename) => {
      const a = document.createElement("a");
      a.href = url;
      if (filename) a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    const expQuiz = document.getElementById("expPortableQuizBtn");
    if (expQuiz) {
      expQuiz.onclick = async () => {
        const res = await postJSON("/api/export-portable-quiz", {});
        if (res && res.ok) {
          toast(`已导出手机离线刷题包：${res.filename}`, 3400);
          triggerDownload(res.download_url || "/api/download-portable-quiz", res.filename);
        } else {
          toast((res && res.error) || "请先导入课程再导出", 2800);
        }
      };
    }
    const expCompact = document.getElementById("expCompactHandoutBtn");
    if (expCompact) {
      expCompact.onclick = async () => {
        const res = await postJSON("/api/export-handout", { layout: "compact" });
        if (res && res.ok) {
          toast("已生成紧凑省纸版讲义（已存至 share/，新页可直接打印或另存 PDF）", 3600);
          window.open(res.preview_url || "/api/print-handout?layout=compact", "_blank");
        } else {
          toast((res && res.error) || "请先导入课程再导出", 2800);
        }
      };
    }
    const expSpacious = document.getElementById("expSpaciousHandoutBtn");
    if (expSpacious) {
      expSpacious.onclick = async () => {
        const res = await postJSON("/api/export-handout", { layout: "spacious" });
        if (res && res.ok) {
          toast("已生成留白手写版讲义（适合打印或 iPad 手写，新页可另存 PDF）", 3600);
          window.open(res.preview_url || "/api/print-handout?layout=spacious", "_blank");
        } else {
          toast((res && res.error) || "请先导入课程再导出", 2800);
        }
      };
    }
    const expMindmap = document.getElementById("expMindmapSvgBtn");
    if (expMindmap) {
      expMindmap.onclick = async () => {
        const res = await postJSON("/api/export-mindmap-svg", {});
        if (res && res.ok) {
          toast(`已导出高清矢量复盘导图：${res.filename}`, 3400);
          triggerDownload(res.download_url || "/api/download-mindmap-svg", res.filename);
        } else {
          toast((res && res.error) || "请先导入课程再导出", 2800);
        }
      };
    }
    const expShareZip = document.getElementById("expShareZipBtn");
    if (expShareZip) {
      expShareZip.onclick = async () => {
        const res = await postJSON("/api/export-share", {});
        shareResult(res);
      };
    }
    const expOpenDir = document.getElementById("expOpenShareDirBtn");
    if (expOpenDir) {
      expOpenDir.onclick = async () => {
        const res = await postJSON("/api/open-course-folder", { share: true });
        if (res && res.ok) toast(`已打开分享文件夹：${res.path || ""}`);
        else toast((res && res.error) || "无法打开分享文件夹");
      };
    }

    // ---------------- Learner Profile Modal (2-3 Week ZPD Memory + Time State) ----------------
    let draftProfile = { goal: "", exam_date: "", study_mode: "exam_review", target_score: 75, explain_depth: "standard", out_of_scope: "", teaching_notes: "", mastered_floor: [], weak_points: [] };
    function renderProfileMasteredList() {
      const box = document.getElementById("profileMasteredList");
      const cnt = document.getElementById("profileMasteredCount");
      if (!box) return;
      const items = Array.isArray(draftProfile.mastered_floor) ? draftProfile.mastered_floor : [];
      if (cnt) cnt.textContent = `${items.length} 项`;
      if (!items.length) {
        box.innerHTML = `<span style="font-size:var(--fs-xs);color:var(--text-muted)">暂无（通过模拟教 AI 或手动声明后自动记录，后续不再重复讲基础）</span>`;
        return;
      }
      box.innerHTML = items.map((m, idx) => `
        <span class="mastered-chip" title="${String(m.evidence || "已掌握").replace(/"/g, "&quot;")}">
          ✓ ${fmt(m.topic || "")}
          <button type="button" data-del-mastered="${idx}" aria-label="移除">×</button>
        </span>
      `).join("");
      box.querySelectorAll("[data-del-mastered]").forEach((btn) => {
        btn.onclick = () => {
          draftProfile.mastered_floor.splice(Number(btn.getAttribute("data-del-mastered")), 1);
          renderProfileMasteredList();
        };
      });
    }
    function renderProfileWeakList() {
      const listEl = document.getElementById("profileWeakList");
      const cntEl = document.getElementById("profileWeakCount");
      if (!listEl) return;
      const items = draftProfile.weak_points || [];
      const activeCnt = items.filter((w) => w.status !== "resolved").length;
      if (cntEl) cntEl.textContent = `${activeCnt} 待攻克 / 共 ${items.length} 条`;
      if (!items.length) {
        listEl.innerHTML = `<div style="font-size:var(--fs-sm);color:var(--text-muted);padding:10px;text-align:center">暂无记录，刷题出错会自动归集，也可在下方手动添加。</div>`;
        return;
      }
      listEl.innerHTML = items.map((w, idx) => {
        const isRes = w.status === "resolved";
        return `
        <div class="profile-weak-item ${isRes ? "is-resolved" : ""}" data-wp-idx="${idx}">
          <div class="profile-weak-head">
            <span><strong>${fmt(w.topic || "未命名考点")}</strong> ${w.course ? `<span style="font-size:var(--fs-xs);color:var(--text-muted)">· ${fmt(w.course)}</span>` : ""}</span>
            <span style="display:inline-flex;gap:6px;align-items:center">
              <span style="font-size:var(--fs-xs);color:var(--text-muted)">${isRes ? "已纠偏" : (w.source === "manual" ? "手动" : `错 ${w.count || 1} 次`)}</span>
              <button type="button" class="choice-chip ${isRes ? "active" : ""}" data-resolve-wp="${idx}" style="font-size:var(--fs-micro);padding:1px 7px">${isRes ? "✓ 已攻克" : "标已攻克"}</button>
              <button type="button" class="btn-link-muted" data-del-wp="${idx}" style="font-size:var(--fs-xs)">删除</button>
            </span>
          </div>
          <input class="clean-input" data-edit-wp="${idx}" type="text" value="${String(w.reason || "").replace(/"/g, "&quot;")}" style="font-size:var(--fs-sm);padding:5px 8px" />
        </div>`;
      }).join("");
      listEl.querySelectorAll("[data-resolve-wp]").forEach((btn) => {
        btn.onclick = () => {
          const i = Number(btn.getAttribute("data-resolve-wp"));
          const w = draftProfile.weak_points[i];
          if (!w) return;
          w.status = w.status === "resolved" ? "active" : "resolved";
          renderProfileWeakList();
        };
      });
      listEl.querySelectorAll("[data-del-wp]").forEach((btn) => {
        btn.onclick = () => {
          draftProfile.weak_points.splice(Number(btn.getAttribute("data-del-wp")), 1);
          renderProfileWeakList();
        };
      });
      listEl.querySelectorAll("[data-edit-wp]").forEach((inp) => {
        inp.oninput = () => {
          const i = Number(inp.getAttribute("data-edit-wp"));
          if (draftProfile.weak_points[i]) {
            draftProfile.weak_points[i].reason = inp.value;
            draftProfile.weak_points[i].source = "manual";
          }
        };
      });
    }
    async function openProfileModal() {
      const modal = document.getElementById("profileModal");
      if (!modal) return;
      try {
        const r = await fetch("/api/profile");
        draftProfile = await r.json();
      } catch (_) {
        draftProfile = (appState && appState.profile) ? JSON.parse(JSON.stringify(appState.profile)) : { goal: "", explain_depth: "standard", weak_points: [], mastered_floor: [] };
      }
      if (!Array.isArray(draftProfile.weak_points)) draftProfile.weak_points = [];
      if (!Array.isArray(draftProfile.mastered_floor)) draftProfile.mastered_floor = [];
      const tsEl = document.getElementById("profileTimeSummary");
      const tsObj = draftProfile.time_state || (appState && appState.time_state);
      if (tsEl && tsObj && tsObj.summary_line) {
        tsEl.style.display = "flex";
        tsEl.innerHTML = `<div class="time-state-meta"><div><strong>${tsObj.summary_line}</strong></div><div class="time-state-rec">${tsObj.recommended_action || ""}</div></div>`;
      } else if (tsEl) {
        tsEl.style.display = "none";
      }
      const dateEl = document.getElementById("profileExamDateInput");
      if (dateEl) dateEl.value = draftProfile.exam_date || "";
      const goalEl = document.getElementById("profileGoalInput");
      if (goalEl) goalEl.value = draftProfile.goal || "";
      const notesEl = document.getElementById("profileTeachingNotesInput");
      if (notesEl) notesEl.value = draftProfile.teaching_notes || draftProfile.notes || "";
      const oosEl = document.getElementById("profileOutOfScopeInput");
      if (oosEl) oosEl.value = draftProfile.out_of_scope || "";
      document.querySelectorAll("#profileStudyModeChips [data-smode-val]").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-smode-val") === (draftProfile.study_mode || "exam_review"));
      });
      document.querySelectorAll("#profileTargetScoreChips [data-tscore-val]").forEach((b) => {
        b.classList.toggle("active", Number(b.getAttribute("data-tscore-val")) === Number(draftProfile.target_score || 75));
      });
      document.querySelectorAll("#profileDepthChips [data-depth-val]").forEach((b) => {
        b.classList.toggle("active", b.getAttribute("data-depth-val") === (draftProfile.explain_depth || "standard"));
      });
      renderProfileMasteredList();
      renderProfileWeakList();
      modal.classList.remove("hidden");
    }
    window.__openProfileModal = openProfileModal;
    const addMasteredBtn = document.getElementById("addMasteredBtn");
    if (addMasteredBtn) {
      addMasteredBtn.onclick = () => {
        const inp = document.getElementById("newMasteredTopicInput");
        const val = ((inp && inp.value) || "").trim();
        if (!val) { toast("请填写已稳会的知识点"); return; }
        draftProfile.mastered_floor.unshift({
          course: (appState && appState.course && appState.course.course_title) || "",
          topic: val,
          evidence: "用户声明已会"
        });
        if (inp) inp.value = "";
        renderProfileMasteredList();
      };
    }
    const openProfPrefs = document.getElementById("openProfileFromPrefsBtn");
    if (openProfPrefs) openProfPrefs.onclick = () => { setPanel(false); openProfileModal(); };
    const openProfModal = document.getElementById("openProfileFromModalBtn");
    if (openProfModal) openProfModal.onclick = () => { document.getElementById("selectorModal").classList.add("hidden"); openProfileModal(); };
    const closeProfBtn = document.getElementById("closeProfileBtn");
    if (closeProfBtn) closeProfBtn.onclick = () => document.getElementById("profileModal").classList.add("hidden");
    document.querySelectorAll("#profileStudyModeChips [data-smode-val]").forEach((b) => {
      b.onclick = () => {
        draftProfile.study_mode = b.getAttribute("data-smode-val") || "exam_review";
        document.querySelectorAll("#profileStudyModeChips [data-smode-val]").forEach((x) => x.classList.toggle("active", x === b));
      };
    });
    document.querySelectorAll("#profileTargetScoreChips [data-tscore-val]").forEach((b) => {
      b.onclick = () => {
        draftProfile.target_score = Number(b.getAttribute("data-tscore-val") || 75);
        document.querySelectorAll("#profileTargetScoreChips [data-tscore-val]").forEach((x) => x.classList.toggle("active", x === b));
      };
    });
    document.querySelectorAll("#profileDepthChips [data-depth-val]").forEach((b) => {
      b.onclick = () => {
        draftProfile.explain_depth = b.getAttribute("data-depth-val") || "standard";
        document.querySelectorAll("#profileDepthChips [data-depth-val]").forEach((x) => x.classList.toggle("active", x === b));
      };
    });
    const addWpBtn = document.getElementById("addWeakPointBtn");
    if (addWpBtn) {
      addWpBtn.onclick = () => {
        const t = ((document.getElementById("newWeakTopicInput") || {}).value || "").trim();
        const r = ((document.getElementById("newWeakReasonInput") || {}).value || "").trim();
        if (!t && !r) { toast("请填写考点或常错点"); return; }
        draftProfile.weak_points.unshift({
          id: `wp-${Date.now()}`,
          course: (appState && appState.course && appState.course.course_title) || "",
          topic: t || "自定义薄弱点",
          reason: r || "需重点巩固",
          error_type: "手动标记",
          count: 1,
          source: "manual"
        });
        document.getElementById("newWeakTopicInput").value = "";
        document.getElementById("newWeakReasonInput").value = "";
        renderProfileWeakList();
      };
    }
    const saveProfBtn = document.getElementById("saveProfileBtn");
    if (saveProfBtn) {
      saveProfBtn.onclick = async () => {
        draftProfile.exam_date = ((document.getElementById("profileExamDateInput") || {}).value || "").trim();
        draftProfile.goal = ((document.getElementById("profileGoalInput") || {}).value || "").trim();
        draftProfile.teaching_notes = ((document.getElementById("profileTeachingNotesInput") || {}).value || "").trim();
        draftProfile.out_of_scope = ((document.getElementById("profileOutOfScopeInput") || {}).value || "").trim();
        const res = await postJSON("/api/profile", draftProfile);
        if (res && res.ok) {
          if (appState) appState.profile = res.profile;
          document.getElementById("profileModal").classList.add("hidden");
          toast("学习档案已保存，跨天续学、建课与 API 讲解会自动参考");
        }
      };
    }

    // ---------------- Portable Single-File Offline Quiz Export ----------------
    const exportQuizBtn = document.getElementById("settingsExportQuizBtn");
    if (exportQuizBtn) {
      exportQuizBtn.onclick = async () => {
        const res = await postJSON("/api/export-portable-quiz", {});
        if (res && res.ok) {
          toast(`已导出手机离线刷题包：${res.filename}（已保存至 share/ 文件夹）`, 3600);
          const a = document.createElement("a");
          a.href = res.download_url || "/api/download-portable-quiz";
          a.download = res.filename || "手机离线刷题包.html";
          document.body.appendChild(a);
          a.click();
          a.remove();
        } else {
          toast((res && res.error) || "请先导入课程再导出离线刷题包", 3000);
        }
      };
    }

    // ---------------- Multi-Provider API Key Configuration Panel ----------------
    let apiProvidersMap = {};
    function renderApiModelChips(models) {
      const box = document.getElementById("apiModelQuickChips");
      if (!box) return;
      box.innerHTML = (models || []).map((m) => `<button type="button" class="choice-chip" data-quick-model="${esc(m)}" style="font-size:var(--fs-xs);padding:3px 8px">${esc(m)}</button>`).join("");
      box.querySelectorAll("[data-quick-model]").forEach((b) => {
        b.onclick = () => {
          const inp = document.getElementById("apiModelInput");
          if (inp) inp.value = b.getAttribute("data-quick-model") || "";
        };
      });
    }
    // 切换厂商时整组替换，避免把上一家的模型名或地址留给下一家
    function applyApiPreset(provKey) {
      const meta = apiProvidersMap[provKey];
      if (!meta) return;
      document.getElementById("apiBaseUrlInput").value = meta.base_url || "";
      document.getElementById("apiModelInput").value = meta.default_model || "";
      document.getElementById("apiModelNotice").classList.add("hidden");
      renderApiModelChips(meta.models);
    }
    function applyApiCfgToForm(cfg) {
      if (!cfg) return;
      apiProvidersMap = cfg.providers || apiProvidersMap;
      const sel = document.getElementById("apiProviderSelect");
      if (sel && !sel.options.length) {
        sel.innerHTML = Object.entries(apiProvidersMap).map(([k, v]) => `<option value="${k}">${v.label || k}</option>`).join("");
      }
      if (sel) sel.value = cfg.provider || "deepseek";
      const baseInp = document.getElementById("apiBaseUrlInput");
      if (baseInp) baseInp.value = cfg.base_url || "";
      const modInp = document.getElementById("apiModelInput");
      if (modInp) modInp.value = cfg.model || "";
      const keyInp = document.getElementById("apiKeyInput");
      if (keyInp) {
        keyInp.value = "";
        keyInp.placeholder = cfg.has_key ? `已保存：${cfg.api_key_masked}（留空保持不变，输入新 Key 覆盖）` : "粘贴 sk-... / sk-ant-... / AIza...（本地 Ollama 可留空）";
      }
      const pill = document.getElementById("apiStatusPill");
      if (pill) {
        pill.textContent = cfg.ready ? `已就绪 · ${cfg.model}` : "未配置";
        pill.classList.toggle("ready", !!cfg.ready);
      }
      syncApiPrefsControls();
      const notice = document.getElementById("apiModelNotice");
      if (notice) {
        notice.textContent = cfg.suggested_model ? `${cfg.model} 已被厂商停用或不再向新用户开放，建议改成 ${cfg.suggested_model}，然后测试连接。` : "";
        notice.classList.toggle("hidden", !cfg.suggested_model);
      }
      renderApiModelChips((apiProvidersMap[cfg.provider || "deepseek"] || {}).models);
    }
    function syncApiPrefsControls() {
      const prefs = (appState && appState.prefs) || {};
      const curMode = prefs.ai_assist_mode === "copy" ? "copy" : "api";
      document.querySelectorAll("[data-settings-ai-mode]").forEach((b) => {
        const isAct = b.getAttribute("data-settings-ai-mode") === curMode;
        b.classList.toggle("active", isAct);
        b.setAttribute("aria-pressed", String(isAct));
      });
      const layers = prefs.llm_context_layers || { topic_card: true, weak_profile: true, multi_turn: true };
      const cTopic = document.getElementById("ctxLayerTopic");
      const cProf = document.getElementById("ctxLayerProfile");
      const cMulti = document.getElementById("ctxLayerMulti");
      if (cTopic) cTopic.checked = layers.topic_card !== false;
      if (cProf) cProf.checked = layers.weak_profile !== false;
      if (cMulti) cMulti.checked = layers.multi_turn !== false;
    }
    window.__syncApiPrefsControls = syncApiPrefsControls;
    document.querySelectorAll("[data-settings-ai-mode]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextMode = btn.getAttribute("data-settings-ai-mode") === "copy" ? "copy" : "api";
        if (appState && appState.prefs) appState.prefs.ai_assist_mode = nextMode;
        syncApiPrefsControls();
        if (appState) renderAll(appState);
        await savePrefs({ ai_assist_mode: nextMode });
        toast(nextMode === "api" ? "小窗已设为默认 API 直出" : "小窗已设为复制提示词模式", 2400);
      });
    });
    ["ctxLayerTopic", "ctxLayerProfile", "ctxLayerMulti"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("change", async () => {
        const nextLayers = {
          topic_card: !!(document.getElementById("ctxLayerTopic") && document.getElementById("ctxLayerTopic").checked),
          weak_profile: !!(document.getElementById("ctxLayerProfile") && document.getElementById("ctxLayerProfile").checked),
          multi_turn: !!(document.getElementById("ctxLayerMulti") && document.getElementById("ctxLayerMulti").checked),
        };
        await savePrefs({ llm_context_layers: nextLayers });
        toast("API 上下文注入层已更新", 2000);
      });
    });
    let apiConfigLoaded = false;
    async function ensureApiConfigLoaded() {
      if (apiConfigLoaded) return;
      apiConfigLoaded = true;
      try {
        const r = await fetch("/api/llm/config");
        applyApiCfgToForm(await r.json());
      } catch (_) {}
    }
    const provSel = document.getElementById("apiProviderSelect");
    if (provSel) {
      provSel.onchange = () => applyApiPreset(provSel.value);
    }
    const apiKeyInp = document.getElementById("apiKeyInput");
    if (apiKeyInp) {
      apiKeyInp.addEventListener("input", () => {
        const v = apiKeyInp.value.trim();
        let detected = "";
        if (v.startsWith("sk-ant-")) detected = "anthropic";
        else if (v.startsWith("AIza")) detected = "gemini";
        else if (v.startsWith("sk-or-")) detected = "openrouter";
        else if (v.startsWith("sk-proj-")) detected = "openai";
        if (detected && apiProvidersMap[detected] && provSel && provSel.value !== detected) {
          provSel.value = detected;
          applyApiPreset(detected);
          toast(`已自动识别为 ${apiProvidersMap[detected].label}，可直接测试连接`);
        }
      });
    }
    const collectApiPayload = () => ({
      provider: (document.getElementById("apiProviderSelect") || {}).value || "deepseek",
      base_url: ((document.getElementById("apiBaseUrlInput") || {}).value || "").trim(),
      model: ((document.getElementById("apiModelInput") || {}).value || "").trim(),
      api_key: ((document.getElementById("apiKeyInput") || {}).value || "").trim(),
      auto_detect: true
    });
    const apiSaveBtn = document.getElementById("apiSaveBtn");
    if (apiSaveBtn) {
      apiSaveBtn.onclick = async () => {
        const res = await postJSON("/api/llm/config", collectApiPayload());
        if (res && res.ok) {
          applyApiCfgToForm(res.config);
          if (appState) appState.llm_ready = !!(res.config && res.config.ready);
          toast(res.config && res.config.ready ? "模型 API 已保存并就绪！" : "配置已保存（填写 API Key 后生效）");
        }
      };
    }
    const apiModelsBtn = document.getElementById("apiModelsBtn");
    if (apiModelsBtn) {
      apiModelsBtn.onclick = async () => {
        const box = document.getElementById("apiTestResult");
        box.className = "api-test-result";
        box.textContent = "正在向厂商查询可用模型…";
        apiModelsBtn.disabled = true;
        const res = await postJSON("/api/llm/models", collectApiPayload());
        apiModelsBtn.disabled = false;
        if (!res || !res.ok) {
          box.className = "api-test-result err";
          box.textContent = `✗ ${(res && res.error) || "查询失败"}`;
          return;
        }
        renderApiModelChips(res.models);
        const cur = document.getElementById("apiModelInput").value.trim();
        const missing = cur && !res.current_available;
        box.className = `api-test-result ${missing ? "err" : "ok"}`;
        box.textContent = missing ? `列表里没有 ${cur}，请从上方 ${res.models.length} 个模型里选一个` : `✓ 可用模型 ${res.models.length} 个，点选后测试连接`;
      };
    }
    const apiTestBtn = document.getElementById("apiTestBtn");
    if (apiTestBtn) {
      apiTestBtn.onclick = async () => {
        const box = document.getElementById("apiTestResult");
        if (box) { box.className = "api-test-result"; box.textContent = "正在测试模型连通性…"; }
        apiTestBtn.disabled = true;
        const res = await postJSON("/api/llm/test", collectApiPayload());
        apiTestBtn.disabled = false;
        if (res && res.ok) {
          if (box) { box.className = "api-test-result ok"; box.textContent = `✓ 连接成功！模型 ${res.model} · 延迟 ${res.latency_ms}ms`; }
          try { const r = await fetch("/api/llm/config"); applyApiCfgToForm(await r.json()); } catch (_) {}
        } else {
          if (box) { box.className = "api-test-result err"; box.textContent = `✗ ${(res && res.error) || "连接失败，请核对 Key / Base URL / 模型名"}`; }
        }
      };
    }
    const apiClearBtn = document.getElementById("apiClearBtn");
    if (apiClearBtn) {
      apiClearBtn.onclick = async () => {
        const res = await postJSON("/api/llm/config", { clear_key: true });
        if (res && res.ok) {
          applyApiCfgToForm(res.config);
          if (appState) appState.llm_ready = false;
          const box = document.getElementById("apiTestResult");
          if (box) box.classList.add("hidden");
          toast("已清除本机 API Key");
        }
      };
    }
    document.getElementById("closeSelectorBtn").addEventListener("click", () => {
      document.getElementById("selectorModal").classList.add("hidden");
    });
    document.getElementById("openNewCourseGuideBtn").addEventListener("click", () => {
      document.getElementById("selectorModal").classList.add("hidden");
      albumOverrideOpen = false;
      onboardingOverrideOpen = true;
      if (appState) renderAll(appState);
    });
    document.getElementById("outlineSearchInput").addEventListener("input", (e) => {
      renderOutlineItems(e.target.value);
    });
    document.getElementById("copyFullOutlineBtn").addEventListener("click", async () => {
      if (!appState || !appState.course) return;
      await copyToClipboard(buildFullOutlineAndSummaryText(appState.course));
      toast("完整考纲与总结已复制到剪贴板！");
    });

    document.querySelectorAll("#intentChips [data-intent]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedIntent = btn.getAttribute("data-intent");
        document.querySelectorAll("#intentChips [data-intent]").forEach((b) =>
          b.classList.toggle("active", b === btn)
        );
        refreshGeneratedPrompt();
      });
    });

    document.getElementById("copyAndQueuePromptBtn").addEventListener("click", async () => {
      const prompt = document.getElementById("generatedPromptBox").value.trim();
      document.getElementById("selectorModal").classList.add("hidden");
      onboardingOverrideOpen = false;
      albumOverrideOpen = false;
      if (selectedOutlineTopicId) {
        await localInteract({ type: "select_topic", topic_id: selectedOutlineTopicId, stage: "practice", strict_gate: false });
      }
      await queueAgentPrompt("auto_prompt", prompt, { selected_topic: selectedOutlineTopicId, intent: selectedIntent });
    });

    const bindOpenFolder = (id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("click", async () => {
        const res = await postJSON("/api/open-course-folder", {share:true});
        if (res && res.ok) toast(`已打开课程包文件夹：${res.path || ""}`);
        else toast([res?.error || "无法打开课程包文件夹", res?.path].filter(Boolean).join(" · "), 5000);
      });
    };
    bindOpenFolder("settingsOpenFolderBtn");
    const settingsShareBtn = document.getElementById("settingsShareBtn");
    if (settingsShareBtn) {
      settingsShareBtn.addEventListener("click", async () => {
        const res = await postJSON("/api/export-share", {});
        shareResult(res);
      });
    }

    // Silent Keyboard Flow (+ Cmd/Ctrl+R instant reload in native WKWebView)
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "r") {
        e.preventDefault();
        window.location.reload();
        return;
      }
      if (!settingsPop.classList.contains("hidden")) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (["1", "2", "3", "4"].includes(e.key) && !document.querySelector(".model-panel, .modal-backdrop:not(.hidden)")) {
        const optBtn = document.querySelector(`.option-btn[data-opt-idx="${Number(e.key) - 1}"]`);
        if (optBtn) { e.preventDefault(); optBtn.click(); }
      } else if (e.key === " ") {
        const drawer = document.getElementById("hintDrawer") || document.getElementById("stepsDrawer");
        if (drawer) { e.preventDefault(); drawer.open = !drawer.open; }
      } else if (e.key.toLowerCase() === "h") {
        if (window.ReviewMascotController) {
          const hidden = window.ReviewMascotController.toggleTempHide();
          toast(hidden ? "玩偶已隐身（按 H 唤回）" : "玩偶回来啦～", 1400);
        }
      }
    });

    if (!window.__NATIVE_MAC_WINDOW__) {
      let geomTimer = null;
      window.addEventListener("resize", () => {
        clearTimeout(geomTimer);
        geomTimer = setTimeout(() => {
          savePrefs({
            window: {
              width: window.outerWidth || window.innerWidth,
              height: window.outerHeight || window.innerHeight,
              x: typeof window.screenX === "number" ? window.screenX : null,
              y: typeof window.screenY === "number" ? window.screenY : null
            }
          });
        }, 400);
      });
    }
  }

  async function boot() {
    bindGlobalControls();
    setupSelectionAskChip();
    if (window.ReviewLangInput) {
      window.ReviewLangInput.init({ toast, copyToClipboard });
    }
    if (window.ReviewAudio && window.ReviewAudio.setWalletProvider) {
      window.ReviewAudio.setWalletProvider(() => ({
        wallet: appState && appState.prefs && appState.prefs.gacha_wallet,
        freePreview: !!(appState && appState.prefs && appState.prefs.free_preview_gacha)
      }));
    }
    if (window.ReviewShowcase) {
      window.ReviewShowcase.init({
        getState: () => appState,
        postJSON,
        savePrefs,
        toast,
        onWalletChanged: () => {
          if (appState && appState.prefs) {
            applyPrefsToUI(appState.prefs, appState.course);
          }
        }
      });
    }
    if (window.ReviewGachaBox) {
      window.ReviewGachaBox.init({
        getState: () => appState,
        postJSON,
        savePrefs,
        toast,
        onWalletChanged: () => {
          if (appState && appState.prefs) {
            applyPrefsToUI(appState.prefs, appState.course);
          }
        }
      });
    }

    try {
      const r = await fetch("/api/state");
      const initial = await r.json();
      if (window.ReviewMascotController) {
        window.ReviewMascotController.init(initial.prefs, savePrefs);
      }
      renderAll(initial);
    } catch (_) {
      toast("连接本地同步服务失败，请通过 launcher.py 启动");
    }

    // The initial GET and first SSE snapshot usually refer to the same state.
    // Do not tear down an in-progress draw or an answer being typed on reconnect.
    const connectSSE = () => {
      const es = new EventSource("/api/events");
      es.addEventListener("state", (ev) => {
        try {
          const next = JSON.parse(ev.data);
          if (appState && JSON.stringify([next.course_slug,next.course,next.runtime,next.prefs,next.generation,next.courses]) ===
              JSON.stringify([appState.course_slug,appState.course,appState.runtime,appState.prefs,appState.generation,appState.courses])) return;
          renderAll(next);
        } catch (error) { console.warn(error); }
      });
      es.onerror = () => {
        es.close();
        setTimeout(connectSSE, 1500);
      };
    };
    connectSSE();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
