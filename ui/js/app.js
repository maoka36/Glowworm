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
  let startUploadChosen = false;
  let genShownCells = 0;
  let genCellTimer = null;
  let genScreenOpen = false;

  const fmt = (s) => (window.ReviewMath ? window.ReviewMath.renderInlineText(s || "") : String(s || ""));

  const UNIVERSAL_BOOTSTRAP_PROMPT = `你现在是我的大学期末复习出题与导学助手。我将把复习资料发给你（如果你还没收到我的资料，请先直接回复问我：“请把复习讲义/考点发给我！顺便确认下：这些资料是全部都作为核心重点来刷，还是其中有特定重点？没特别说明我就默认全部按重点处理”）。

收到我的资料后，先告诉窗口首次生成需要一点时间，并持续更新像素进度和状态。上传题目只是参考，不是知识点上限。请用你自己的学科知识，必要时做网页检索，建成这门课的完整知识体系，再写开篇和题库。不要套固定题模。输出必须是一份可导入 JSON：course_title、subject_mode、knowledge_system、glossary、study_segments、topics、questions、final_questions。knowledge_system 要有 summary、table 和 map。glossary 写出术语和解释。study_segments 做基本分段；每个知识点要有基础内容，并由你按自己的水平另写讲解例题 teaching_examples，每道有 prompt、answer、explanation。讲解例题只用来讲清这个点，不要写进 questions 或 final_questions。开篇可以细讲小知识点。topics 是章节练习的大主题，例如形容词词尾、介词、句子改写，不要拆成许多只有几道题的小考点。每个大主题的 questions 放 10 到 20 道，并混入不同小点。final_questions 是终章库，从全部知识点混合出题。questions 是章节库，final_questions 是终章库，两库分开。若我上传了某类考试例题，例如同一题型 5 道或 10 道，从中挑大约 2 到 3 道放进终章库；章节库全部题目和终章库其余题目都由你根据知识点、上传题型和最可能的考试形式生成。基础术语写成 [[术语]]，关键术语写成 ==术语==，必须记住或易错写成 !!术语!!。每道题至少有 stem、answer、hint、explanation；hint 提交前不能泄露答案。写完后自检：体系是否完整、开篇是否先讲体系并同时有表格和图示、讲解例题是否只在开篇、两库是否分开、术语是否标记、提示是否泄题、解析是否说清为什么。未说明重点时默认 weight: 92。直接写出 JSON 并自动导入，不要让我粘贴。导入后窗口先显示开篇知识体系：

\`\`\`json
{
  "course_title": "课程名称",
  "subject_mode": "stem 或 humanities",
  "knowledge_system": {
    "summary": "这门课的知识骨架",
    "table": {
      "columns": ["板块", "要掌握什么", "和前后知识的关系"],
      "rows": [["板块名", "最短说明", "依赖与支撑"]]
    },
    "map": {
      "nodes": [{"id": "N1", "label": "主干", "group": "基础"}],
      "edges": [{"from": "N1", "to": "N2", "label": "支撑"}]
    }
  },
  "study_segments": [
    {
      "title": "分段名",
      "points": [
        {
          "text": "==关键术语== 的最短原意",
          "basic": "基础内容",
          "teaching_examples": [
            {"prompt": "讲解例题", "answer": "答案", "explanation": "解释"}
          ]
        }
      ]
    }
  ],
  "topics": [
    {
      "id": "T01",
      "title": "考点名称",
      "weight": 92,
      "brief": "==关键术语== 的最短原意",
      "key_formula": "核心公式或论断，可留空",
      "core_points": ["最短要点"],
      "pitfalls": "最短易错提醒",
      "teach_starter": "请我讲清这个点的一句提问"
    }
  ],
  "questions": [
    {
      "id": "Q01",
      "topic_id": "T01",
      "type": "按资料自定",
      "stem": "题干",
      "options": [],
      "answer": "可核对的答案",
      "hint": "只给思路，不给答案",
      "explanation": "考点、依据和易错点"
    }
  ],
  "final_questions": []
}
\`\`\``;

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
  function topicTypoStyle(tier) {
    if (tier === "high") return "font-size:15.5px;font-weight:750;color:var(--text-main)";
    if (tier === "low") return "font-size:12.5px;font-weight:450;color:var(--text-muted)";
    return "font-size:14px;font-weight:600;color:var(--text-main)";
  }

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
        !["practice","mixed_quiz"].includes(state.runtime?.stage)) window.ReviewCardsView.closeModel();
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
    } else if (currentStage === "mixed_quiz") {
      // 终章检验同样直接出题，零打断；完成后解锁知识卡册与盲盒终章大奖
      renderPracticeStage(stageBody, course, runtime, activeTopic, streak, true);
    } else {
      // 已移除章节抽卡：平时章节刷题直接出题，学习里程碑发放双盲盒抽卡机会
      renderPracticeStage(stageBody, course, runtime, activeTopic, streak, false);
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
          <span style="font-size:15px;font-weight:700;color:var(--text-main)">选择开始方式</span>
          ${hasExistingCourse ? `<button id="closeOnboardingBtn" class="btn-link-muted">返回继续刷题 →</button>` : ""}
        </div>
        <p class="agent-limit-note" id="agentLimitNote">复制说明后，把说明和文件一起发到对话里。</p>
        <div class="start-mode-list">
          <section class="start-mode-card">
            <strong>1. 上传课程文件</strong>
            <p>支持 PDF、Markdown、笔记或 ZIP 压缩包。</p>
            <button id="startUploadBtn" class="btn-primary">复制上传说明</button>
          </section>
          <section class="start-mode-card">
            <strong>2. 继续上次进度</strong>
            <p>${previousCourse ? `接着上次课程「${previousCourse.course_title || previousCourse.slug}」。` : "还没有可继续的课程。"}</p>
            <button id="startContinueBtn" class="btn-primary" ${previousCourse ? "" : "disabled"}>继续上次进度</button>
          </section>
          <section class="start-mode-card">
            <strong>3. 共享课程日志快速开始</strong>
            <p>使用导出的 Markdown 课程日志或 ZIP 课程包。</p>
            <button id="startSharedBtn" class="btn-primary">复制共享导入说明</button>
          </section>
        </div>
        <div class="onboarding-step-box" style="margin-top:10px">
          <div style="font-weight:650;font-size:13.5px;margin-bottom:4px">课程包位置</div>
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
    const uploadBtn = document.getElementById("startUploadBtn");
    if (uploadBtn) {
      uploadBtn.onclick = () => queueAgentPrompt(
        "start_upload",
        "我选择上传课程文件。接下来会把 zip、PDF、Markdown 或笔记发给你。请接收这些文件，建立完整知识体系并自动导入复习窗口。"
      );
    }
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

  function renderKnowledgeMap(map) {
    const nodes = (map && map.nodes) || [];
    const edges = (map && map.edges) || [];
    if (!nodes.length) return "";
    const groups = [];
    nodes.forEach((n) => {
      const g = n.group || "主干";
      let bucket = groups.find((item) => item.name === g);
      if (!bucket) {
        bucket = { name: g, nodes: [] };
        groups.push(bucket);
      }
      bucket.nodes.push(n);
    });
    const nodeName = (id) => {
      const hit = nodes.find((n) => n.id === id);
      return hit ? hit.label : id;
    };
    return `
      <div class="ks-map" aria-label="知识关系图">
        ${groups.map((g, idx) => `
          <div class="ks-layer">
            <span class="ks-layer-name">${fmt(g.name)}</span>
            <div class="ks-nodes">
              ${g.nodes.map((n) => `<span class="ks-node">${fmt(n.label || n.id)}</span>`).join("")}
            </div>
          </div>
          ${idx < groups.length - 1 ? `<div class="ks-flow" aria-hidden="true">↓</div>` : ""}
        `).join("")}
        ${edges.length ? `
          <ul class="ks-edges">
            ${edges.map((e) => `<li>${fmt(nodeName(e.from))} → ${fmt(nodeName(e.to))}${e.label ? ` · ${fmt(e.label)}` : ""}</li>`).join("")}
          </ul>
        ` : ""}
      </div>
    `;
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
            <span style="font-size:15px;font-weight:700;color:var(--text-main)">正在首次生成</span>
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
    container.innerHTML = `
      <div class="study-board">
        <div class="topic-headline">
          <span style="font-size:15px;font-weight:700;color:var(--text-main)">开篇 · 知识体系</span>
          <span>${topics.length} 个大主题</span>
        </div>
        <p class="study-lead">先看整门课怎么连起来。蓝色术语可悬停或点击查看解释。下面每个知识点都补了基础内容和讲解例题。讲解例题只用来讲清这个点，不进入章节库或终章库。</p>
        <p class="study-bank-note">章节库 ${course.chapter_bank_count || (course.questions || []).length} 题 · 终章库 ${course.final_bank_count || (course.final_questions || []).length} 题 · 讲解例题 ${teachingExampleCount(course)} 道，不计入抽卡</p>
        ${system.summary ? `<p class="ks-summary reading-zone">${fmt(system.summary)}</p>` : ""}
        <section class="ks-block">
          <h3>关系图</h3>
          ${renderKnowledgeMap(system.map || {})}
        </section>
        <section class="ks-block">
          <h3>体系表</h3>
          ${renderKnowledgeTable(system.table || {})}
        </section>
        <div class="topic-headline" style="margin-top:6px">
          <span style="font-size:14px;font-weight:700;color:var(--text-main)">分段要点</span>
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
        <div class="action-row" style="margin-top:12px">
          <span></span>
          <button id="startPracticeFromOverviewBtn" class="btn-primary">开始刷题 →</button>
        </div>
      </div>
    `;
    const startBtn = document.getElementById("startPracticeFromOverviewBtn");
    if (startBtn) {
      startBtn.onclick = () => localInteract({ type: "set_stage", stage: "practice" });
    }
    bindTermLinks(container, course);
  }

  /* ---------------- View 1: Single-Track Practice & Final Mixed Quiz ---------------- */
  function renderPracticeStage(container, course, runtime, activeTopic, streak, isMixed) {
    const q = runtime.current_question;
    const fb = runtime.feedback;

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

    const topicIdx = activeTopic ? course.topics.findIndex((t) => t.id === activeTopic.id) + 1 : 1;
    const headlineLeft = isMixed
      ? `<span style="font-size:15px;font-weight:700;color:var(--text-main)">终章综合检验 · 第 ${mixedIdx + 1} / ${Math.max(1, mq.length)} 题</span>`
      : `<span style="${topicTypoStyle(activeTopic ? activeTopic.weight_tier : "high")}">第 ${topicIdx} 节 · ${activeTopic ? activeTopic.title : ""}</span>`;

    const headlineRight = isMixed
      ? `<span>全部完成后解锁卡册</span>`
      : `<span>${activeTopic ? `本节练习 ${Math.min(activeTopic.topic_q_total || 1, (activeTopic.topic_q_done || 0) + (fb ? 0 : 1))}/${Math.max(1, activeTopic.topic_q_total || 1)}` : ""}</span>`;

    const options = q.options || [];
    const hasOptions = options.length > 0;
    const openPlaceholder = "填写答案…";

    const optionsHtml = hasOptions
      ? `<div class="options-list reading-zone">
          ${options.map((opt, idx) => {
            const raw = String(opt).trim();
            const match = raw.match(/^([A-Z])[.、:：)）．]\s*/i);
            const key = match ? match[1].toUpperCase() : String.fromCharCode(65 + idx);
            const label = match ? raw : `${key}. ${raw}`;
            let cls = "option-btn";
            if (fb) {
              const ref = String(q.answer || "").trim().toUpperCase();
              const isRef = ref && [key, raw.toUpperCase(), raw.slice(match ? match[0].length : 0).toUpperCase()].includes(ref);
              const isChosen = fb.user_answer && String(fb.user_answer).trim().toUpperCase() === key;
              if (isRef) cls += " is-correct";
              else if (isChosen && !fb.correct) cls += " is-wrong";
            }
            return `<button class="${cls}" data-opt-idx="${idx}" data-key="${key}" ${fb ? "disabled" : ""}>${fmt(label)}</button>`;
          }).join("")}
        </div>`
      : `<div class="open-answer-box">
          <input id="openAnswerInput" class="clean-input" type="text" placeholder="${openPlaceholder}" value="${fb && fb.user_answer ? String(fb.user_answer).replace(/"/g, "&quot;") : ""}" />
          ${!fb ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button id="submitOpenLocalBtn" class="btn-primary">提交答案</button>
            </div>
          ` : ""}
        </div>`;

    const feedbackHtml = fb
      ? `<div class="feedback-banner ${fb.correct ? "ok" : "err"} reading-zone">
          <div style="font-weight:650">${fb.correct ? "✓ 回答正确" : "✗ 关键易错点定位："}</div>
          ${!fb.correct && fb.error_spot ? `<div class="error-spot-highlight">${fmt(fb.error_spot)}</div>` : ""}
          ${fb.encouragement ? `<div style="margin-top:5px;font-size:12.8px;opacity:0.9">${fmt(fb.encouragement)}</div>` : ""}
        </div>`
      : "";

    const hintDrawer = (q.hint && !streak.fast_track_85 && !fb)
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

    const topicSliceDrawer = (!isMixed && activeTopic && fb && !fb.correct)
      ? `<details class="fold-drawer" open>
          <summary>回看本节核心要点</summary>
          <div class="fold-body reading-zone">
            ${activeTopic.key_formula ? `<div class="key-formula-box">${window.ReviewMath ? window.ReviewMath.renderTex(activeTopic.key_formula, true) : activeTopic.key_formula}</div>` : ""}
            <ul style="margin:6px 0;padding-left:18px">
              ${(activeTopic.core_points || []).map((p) => `<li>${fmt(p)}</li>`).join("")}
            </ul>
          </div>
        </details>`
      : "";

    // Linear step-by-step unlocking bottom bar!
    const chapterReadyForTeach = !isMixed && activeTopic && (activeTopic.chapter_practice_done || streak.fast_track_85);
    let primaryNextHtml = "";
    if (isMixed) {
      primaryNextHtml = `<button id="nextLinearBtn" class="btn-primary">${isLastMixed ? "完成终章 · 解锁知识卡册 ✦" : "下一道终章题 →"}</button>`;
    } else if (chapterReadyForTeach && fb) {
      primaryNextHtml = `<button id="unlockTeachBtn" class="btn-primary">本节刷题完成 · 解锁「模拟教 AI」→</button>`;
    } else {
      primaryNextHtml = `<button id="nextLinearBtn" class="btn-primary">${fb ? "下一题 →" : "换一题"}</button>`;
    }

    const leftStatusHint = isMixed
      ? `<span style="font-size:12px;color:var(--text-muted)">跨章节打乱抽题巩固记忆</span>`
      : (chapterReadyForTeach
          ? `<button id="morePracticeBtn" class="btn-ghost">再巩固一题</button>`
          : `<span style="font-size:12px;color:var(--text-muted)">🔒 完成本节题目后解锁反解问答</span>`);

    container.innerHTML = `
      <div>
        <div class="topic-headline">
          ${headlineLeft}
          ${headlineRight}
        </div>

        <div class="question-stem reading-zone">${fmt(q.stem)}</div>

        ${optionsHtml}
        ${feedbackHtml}
        ${hintDrawer}
        ${gradingDrawer}
        ${stepsDrawer}
        ${topicSliceDrawer}
        <div style="margin-top:8px">
          <button id="copyExplainPromptBtn" class="btn-ghost">复制讲解提示词</button>
        </div>

        <div class="action-row">
          <div>${leftStatusHint}</div>
          <div style="display:flex;gap:8px;align-items:center">
            ${!isMixed && activeTopic && !activeTopic.teach_ai_passed
              ? `<button id="deferTopicBtn" class="btn-link-muted" title="时间紧急时先暂挂跳过看下一节">暂挂跳过</button>`
              : ""
            }
            ${primaryNextHtml}
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll(".option-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (fb) return;
        const key = btn.getAttribute("data-key") || "";
        localInteract({ type: "grade_local", user_answer: key, question_id: q.id });
      });
    });

    const submitOpenAnswer = () => {
      if (fb) return;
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
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          submitOpenAnswer();
        }
      });
    }

    const copyExplainBtn = document.getElementById("copyExplainPromptBtn");
    if (copyExplainBtn) {
      copyExplainBtn.onclick = async () => {
        const ans = ((document.getElementById("openAnswerInput") || {}).value || "").trim();
        const prompt = [
          `请再讲解这道题，不要只给答案。`,
          `课程：${course.course_title}`,
          activeTopic ? `考点：${activeTopic.title}` : "",
          `题目：${q.stem}`,
          ans ? `我的作答：${ans}` : "",
          `请说明考查点、正确思路和易错点。`
        ].filter(Boolean).join("\n");
        await copyToClipboard(prompt);
        toast("讲解提示词已复制，可贴给 AI 再讲一遍");
      };
    }

    const nextBtn = document.getElementById("nextLinearBtn");
    if (nextBtn) nextBtn.onclick = () => localInteract({ type: "next_bank_question" });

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

    container.innerHTML = `
      <div>
        <div class="topic-headline">
          <span style="font-size:15px;font-weight:700;color:var(--text-main)">反解检验：讲给 AI 听 · ${activeTopic.title}</span>
          <span>达标线 ${passLine} 分</span>
        </div>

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
              <textarea id="externalEvalPasteBox" class="clean-textarea" rows="2" placeholder="把外部 AI 输出的评分 JSON 粘贴到这里即可弹出过关窗口…" style="font-size:12px"></textarea>
              <button id="applyExternalEvalBtn" class="choice-chip active" style="margin-top:6px">同步评分结果</button>
            </div>
          </details>

          <div class="action-row" style="margin-top:4px">
            <button id="backToPracticeBtn" class="btn-ghost">← 回去做题</button>
            <button id="sendTeachReplyBtn" class="btn-primary">复制讲解给 AI →</button>
          </div>
        </div>
      </div>
    `;

    const stream = document.getElementById("teachChatStream");
    if (stream) stream.scrollTop = stream.scrollHeight;

    document.getElementById("backToPracticeBtn").onclick = () => {
      localInteract({ type: "set_stage", stage: "practice" });
    };

    document.getElementById("sendTeachReplyBtn").onclick = async () => {
      const text = (document.getElementById("teachReplyBox").value || "").trim();
      if (!text) {
        toast("请先写下讲解，或直接在对话框按语音按钮口述～");
        return;
      }
      document.getElementById("teachReplyBox").value = "";
      const lastQuestion = dialogue.length ? dialogue[dialogue.length - 1].text : activeTopic.title;
      const dualPrompt = `[课程：${course.course_title}] [模拟教AI · ${activeTopic.id} ${activeTopic.title}（达标线${passLine}分）]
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
          <button class="choice-chip ${c.slug === appState.course_slug ? "active" : ""}" data-switch-slug="${c.slug}">
            📄 ${c.course_title} (${c.passed_topics}/${c.total_topics})
          </button>
        `).join("")
      : `<span style="font-size:12px;color:var(--text-muted)">暂未导入课程，点击右上角『＋ 导入新资料』即可开始</span>`;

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

    document.querySelectorAll("#intentChips [data-intent]").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-intent") === selectedIntent);
    });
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
      box.innerHTML = `<div style="padding:10px;font-size:12px;color:var(--text-muted)">未找到匹配考点</div>`;
      return;
    }

    // Notice: Pure typographic size/weight hierarchy — NO "权重" text!
    box.innerHTML = list.map((t) => {
      const statusDot = t.teach_ai_passed ? "✓" : t.weak_flag ? "●" : "•";
      const activeCls = t.id === selectedOutlineTopicId ? "selected" : "";
      return `
        <div class="outline-row ${activeCls}" data-oid="${t.id}">
          <span style="${topicTypoStyle(t.weight_tier)}">${statusDot} ${t.title}</span>
          <span style="font-size:11px;color:var(--text-muted)">${t.teach_ai_passed ? "已通关" : ""}</span>
        </div>
      `;
    }).join("");

    box.querySelectorAll(".outline-row").forEach((row) => {
      row.addEventListener("click", () => {
        selectedOutlineTopicId = row.getAttribute("data-oid") || "";
        renderOutlineItems(document.getElementById("outlineSearchInput").value);
        refreshGeneratedPrompt();
      });
    });
  }

  function refreshGeneratedPrompt() {
    if (!appState || !appState.course) {
      document.getElementById("generatedPromptBox").value = UNIVERSAL_BOOTSTRAP_PROMPT;
      return;
    }
    const cTitle = appState.course.course_title;
    const topics = appState.course.topics || [];
    const tObj = topics.find((t) => t.id === selectedOutlineTopicId) || topics[0];
    const tName = tObj ? `${tObj.id} ${tObj.title}` : cTitle;

    let text = "";
    if (selectedIntent === "practice_variant") {
      text = `[课程：${cTitle}] [针对内容：${tName}] 请围绕这一节的核心考法再给我生成 2 道基础变式题同步到复习小窗口。`;
    } else if (selectedIntent === "fix_weakness") {
      const errNote = (tObj && tObj.last_error_spot) ? `（我之前卡在：${tObj.last_error_spot}）` : "";
      text = `[课程：${cTitle}] [薄弱点拆解：${tName}] 我在这部分容易出错${errNote}，请帮我通俗讲透易错边界，并补一道温和同类新题。`;
    } else {
      text = `[课程：${cTitle}] 我想补充老师重点划的必考内容，请帮我加入课程题库并按核心重点排入刷题队列：`;
    }
    document.getElementById("generatedPromptBox").value = text;
  }

  /* ---------------- Text-Selection "✨ 问 AI 这一步" Micro-Chip ---------------- */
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
    tabs.forEach(tab => tab.onclick = () => {
      tabs.forEach(btn => {
        btn.setAttribute("aria-pressed", String(btn === tab));
        document.getElementById(btn.dataset.page).hidden = btn !== tab;
      });
      settingsPop.scrollTop = 0;
    });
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
    const origSetPanel = setPanel;
    settingsBtn.onclick = e => {
      e.stopPropagation();
      const willOpen = settingsPop.classList.contains("hidden");
      if (willOpen) ensureMascotChips();
      origSetPanel(willOpen);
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
      openSelectorModal("practice_variant", false);
    });
    document.getElementById("weakBadgeBtn").addEventListener("click", () => openSelectorModal("fix_weakness", true));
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
