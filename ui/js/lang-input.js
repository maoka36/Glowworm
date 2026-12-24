/* -*- coding: utf-8 -*-
 * ============================================================================
 * 独立多语言输入助手（Multilingual Input Pad — 独立于复习板块状态机）
 * ----------------------------------------------------------------------------
 * 支持语种：日本語（平/片假名 + 罗马音转假名）、한국어（含谚文字母自动拼合）、
 *          Русский（完整西里尔大小写）、Deutsch、Français、Español、IPA 音标
 * 特性：
 * - 完全离线运行，不干扰复习主流程，可在任意界面一键呼出
 * - 自动记住用户最后聚焦的答题框/搜索框/模拟教 AI 输入框，点按字符直插光标处
 * - 自带独立多语言草稿栏，支持一键复制与浏览器离线语音朗读（speechSynthesis）
 * ============================================================================
 */
(function () {
  "use strict";

  const LANG_PACKS = {
    ja: {
      label: "日本語",
      tts: "ja-JP",
      hint: "点按假名插入；也可在草稿框输入罗马音（如 sakura）后点「转假名」",
      hasSubToggle: ["平假名", "片假名"],
      rows: [
        ["あ","い","う","え","お","か","き","く","け","こ","さ","し","す","せ","そ"],
        ["た","ち","つ","て","と","な","に","ぬ","ね","の","は","ひ","ふ","へ","ほ"],
        ["ま","み","む","め","も","や","ゆ","よ","ら","り","る","れ","ろ","わ","を","ん"],
        ["が","ぎ","ぐ","げ","ご","ざ","じ","ず","ぜ","ぞ","だ","で","ど","ば","ぱ","っ","ゃ","ゅ","ょ","ー","「","」"]
      ],
      altRows: [
        ["ア","イ","ウ","エ","オ","カ","キ","ク","ケ","コ","サ","シ","ス","セ","ソ"],
        ["タ","チ","ツ","テ","ト","ナ","ニ","ヌ","ネ","ノ","ハ","ヒ","フ","ヘ","ホ"],
        ["マ","ミ","ム","メ","モ","ヤ","ユ","ヨ","ラ","リ","ル","レ","ロ","ワ","ヲ","ン"],
        ["ガ","ギ","グ","ゲ","ゴ","ザ","ジ","ズ","ゼ","ゾ","ダ","デ","ド","バ","パ","ッ","ャ","ュ","ョ","ー","・","「","」"]
      ]
    },
    ko: {
      label: "한국어",
      tts: "ko-KR",
      hint: "支持谚文字母自动拼合（例：依次点 ㅎ + ㅏ + ㄴ 自动合成 한）",
      rows: [
        ["ㅂ","ㅈ","ㄷ","ㄱ","ㅅ","ㅛ","ㅕ","ㅑ","ㅐ","ㅔ"],
        ["ㅁ","ㄴ","ㅇ","ㄹ","ㅎ","ㅗ","ㅓ","ㅏ","ㅣ"],
        ["ㅋ","ㅌ","ㅊ","ㅍ","ㅠ","ㅜ","ㅡ"],
        ["ㅃ","ㅉ","ㄸ","ㄲ","ㅆ","ㅒ","ㅖ","은","는","이","가","을","를","에","에서"]
      ]
    },
    ru: {
      label: "Русский",
      tts: "ru-RU",
      hint: "完整俄语西里尔字母表，支持切换大小写与重音符号（́）",
      hasCase: true,
      rows: [
        ["й","ц","у","к","е","н","г","ш","щ","з","х","ъ"],
        ["ф","ы","в","а","п","р","о","л","д","ж","э"],
        ["я","ч","с","м","и","т","ь","б","ю","ё","́","«","»"]
      ]
    },
    de: {
      label: "Deutsch",
      tts: "de-DE",
      hint: "德语变音符与特殊字母快捷输入",
      rows: [
        ["ä","ö","ü","ß","Ä","Ö","Ü","„","“","—","·"]
      ]
    },
    fr: {
      label: "Français",
      tts: "fr-FR",
      hint: "法语重音符、连字与标点快捷输入",
      rows: [
        ["é","è","ê","ë","à","â","ç","î","ï","ô","ù","û","ü","ÿ","œ","æ"],
        ["É","È","Ê","À","Ç","Ô","Œ","Æ","«","»","’"]
      ]
    },
    es: {
      label: "Español",
      tts: "es-ES",
      hint: "西语重音字母与倒置标点快捷输入",
      rows: [
        ["á","é","í","ó","ú","ü","ñ","Á","É","Í","Ó","Ú","Ü","Ñ","¿","¡"]
      ]
    },
    ipa: {
      label: "IPA / 符号",
      tts: "en-US",
      hint: "常用国际音标与多语标点",
      rows: [
        ["ə","ɛ","ɔ","ɪ","ʊ","ʌ","ɑ","æ","ɜ","ʃ","ʒ","θ","ð","ŋ","ˈ","ˌ","ː","ɡ","ɹ","ɾ"]
      ]
    }
  };

  // --- 轻量韩语谚文（Hangul Jamo）自动拼合器 ---
  const CHO = ["ㄱ","ㄲ","ㄴ","ㄷ","ㄸ","ㄹ","ㅁ","ㅂ","ㅃ","ㅅ","ㅆ","ㅇ","ㅈ","ㅉ","ㅊ","ㅋ","ㅌ","ㅍ","ㅎ"];
  const JUNG = ["ㅏ","ㅐ","ㅑ","ㅒ","ㅓ","ㅔ","ㅕ","ㅖ","ㅗ","ㅘ","ㅙ","ㅚ","ㅛ","ㅜ","ㅝ","ㅞ","ㅟ","ㅠ","ㅡ","ㅢ","ㅣ"];
  const JONG = ["","ㄱ","ㄲ","ㄳ","ㄴ","ㄵ","ㄶ","ㄷ","ㄹ","ㄺ","ㄻ","ㄼ","ㄽ","ㄾ","ㄿ","ㅀ","ㅁ","ㅂ","ㅄ","ㅅ","ㅆ","ㅇ","ㅈ","ㅊ","ㅋ","ㅌ","ㅍ","ㅎ"];
  const COMBINE_VOWEL = { "ㅗㅏ":"ㅘ","ㅗㅐ":"ㅙ","ㅗㅣ":"ㅚ","ㅜㅓ":"ㅝ","ㅜㅔ":"ㅞ","ㅜㅣ":"ㅟ","ㅡㅣ":"ㅢ" };
  const COMBINE_JONG = { "ㄱㅅ":"ㄳ","ㄴㅈ":"ㄵ","ㄴㅎ":"ㄶ","ㄹㄱ":"ㄺ","ㄹㅁ":"ㄻ","ㄹㅂ":"ㄼ","ㄹㅅ":"ㄽ","ㄹㅌ":"ㄾ","ㄹㅍ":"ㄿ","ㄹㅎ":"ㅀ","ㅂㅅ":"ㅄ" };
  const SPLIT_JONG = { "ㄳ":["ㄱ","ㅅ"],"ㄵ":["ㄴ","ㅈ"],"ㄶ":["ㄴ","ㅎ"],"ㄺ":["ㄹ","ㄱ"],"ㄻ":["ㄹ","ㅁ"],"ㄼ":["ㄹ","ㅂ"],"ㄽ":["ㄹ","ㅅ"],"ㄾ":["ㄹ","ㅌ"],"ㄿ":["ㄹ","ㅍ"],"ㅀ":["ㄹ","ㅎ"],"ㅄ":["ㅂ","ㅅ"] };

  function appendHangul(text, jamo) {
    if (!text) return jamo;
    const last = text[text.length - 1];
    const code = last.charCodeAt(0);
    const prev = text.slice(0, -1);
    const isCho = CHO.includes(jamo);
    const isJung = JUNG.includes(jamo);

    // 情况 1：前一个是单独初声，当前是中声 -> 合成音节
    if (CHO.includes(last) && isJung) {
      const s = 0xAC00 + CHO.indexOf(last) * 588 + JUNG.indexOf(jamo) * 28;
      return prev + String.fromCharCode(s);
    }
    // 情况 2：前一个是已合成的韩文音节
    if (code >= 0xAC00 && code <= 0xD7A3) {
      const idx = code - 0xAC00;
      const c = Math.floor(idx / 588);
      const v = Math.floor((idx % 588) / 28);
      const t = idx % 28;
      if (t === 0 && isJung) {
        const merged = COMBINE_VOWEL[JUNG[v] + jamo];
        if (merged) return prev + String.fromCharCode(0xAC00 + c * 588 + JUNG.indexOf(merged) * 28);
      }
      if (t === 0 && isCho && JONG.includes(jamo)) {
        return prev + String.fromCharCode(0xAC00 + c * 588 + v * 28 + JONG.indexOf(jamo));
      }
      if (t > 0 && isCho) {
        const merged = COMBINE_JONG[JONG[t] + jamo];
        if (merged) return prev + String.fromCharCode(0xAC00 + c * 588 + v * 28 + JONG.indexOf(merged));
      }
      if (t > 0 && isJung) {
        const curJong = JONG[t];
        const split = SPLIT_JONG[curJong];
        if (split) {
          const left = String.fromCharCode(0xAC00 + c * 588 + v * 28 + JONG.indexOf(split[0]));
          const right = String.fromCharCode(0xAC00 + CHO.indexOf(split[1]) * 588 + JUNG.indexOf(jamo) * 28);
          return prev + left + right;
        }
        if (CHO.includes(curJong)) {
          const left = String.fromCharCode(0xAC00 + c * 588 + v * 28);
          const right = String.fromCharCode(0xAC00 + CHO.indexOf(curJong) * 588 + JUNG.indexOf(jamo) * 28);
          return prev + left + right;
        }
      }
    }
    return text + jamo;
  }

  // --- 轻量日语罗马音 -> 假名转换表 ---
  const ROMAJI_TABLE = [
    ["kya","きゃ"],["kyu","きゅ"],["kyo","きょ"],["sha","しゃ"],["shu","しゅ"],["sho","しょ"],
    ["cha","ちゃ"],["chu","ちゅ"],["cho","ちょ"],["nya","にゃ"],["nyu","にゅ"],["nyo","にょ"],
    ["hya","ひゃ"],["hyu","ひゅ"],["hyo","ひょ"],["mya","みゃ"],["myu","みゅ"],["myo","みょ"],
    ["rya","りゃ"],["ryu","りゅ"],["ryo","りょ"],["gya","ぎゃ"],["gyu","ぎゅ"],["gyo","ぎょ"],
    ["ja","じゃ"],["ju","じゅ"],["jo","じょ"],["bya","びゃ"],["byu","びゅ"],["byo","びょ"],
    ["pya","ぴゃ"],["pyu","ぴゅ"],["pyo","ぴょ"],["shi","し"],["chi","ち"],["tsu","つ"],["fu","ふ"],
    ["ka","か"],["ki","き"],["ku","く"],["ke","け"],["ko","こ"],
    ["sa","さ"],["su","す"],["se","せ"],["so","そ"],
    ["ta","た"],["te","て"],["to","と"],
    ["na","な"],["ni","に"],["nu","ぬ"],["ne","ね"],["no","の"],
    ["ha","は"],["hi","ひ"],["he","へ"],["ho","ほ"],
    ["ma","ま"],["mi","み"],["mu","む"],["me","め"],["mo","も"],
    ["ya","や"],["yu","ゆ"],["yo","よ"],
    ["ra","ら"],["ri","り"],["ru","る"],["re","れ"],["ro","ろ"],
    ["wa","わ"],["wo","を"],["nn","ん"],
    ["ga","が"],["gi","ぎ"],["gu","ぐ"],["ge","げ"],["go","ご"],
    ["za","ざ"],["ji","じ"],["zu","ず"],["ze","ぜ"],["zo","ぞ"],
    ["da","だ"],["de","で"],["do","ど"],
    ["ba","ば"],["bi","び"],["bu","ぶ"],["be","べ"],["bo","ぼ"],
    ["pa","ぱ"],["pi","ぴ"],["pu","ぷ"],["pe","ぺ"],["po","ぽ"],
    ["a","あ"],["i","い"],["u","う"],["e","え"],["o","お"],["-","ー"]
  ];

  function romajiToKana(input, katakana) {
    let s = String(input || "").toLowerCase();
    let out = "";
    let i = 0;
    while (i < s.length) {
      // 促音（双辅音，如 kitte -> きって）
      if (i + 1 < s.length && s[i] === s[i + 1] && /[bcdfghjklmpqrstvwxyz]/.test(s[i]) && s[i] !== "n") {
        out += "っ";
        i += 1;
        continue;
      }
      let matched = false;
      for (const [rom, kana] of ROMAJI_TABLE) {
        if (s.startsWith(rom, i)) {
          out += kana;
          i += rom.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        if (s[i] === "n" && (i + 1 >= s.length || !/[aiueoyn]/.test(s[i + 1]))) {
          out += "ん";
        } else {
          out += s[i];
        }
        i += 1;
      }
    }
    if (!katakana) return out;
    // 平假名转片假名（Unicode 偏移 +0x60）
    return out.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
  }

  let currentLang = "ja";
  let subMode = 0; // 日语：0 平假名 / 1 片假名
  let upperCase = false; // 俄语：大小写
  let lastFocusedInput = null;
  let toastFn = () => {};
  let copyFn = async () => false;

  function isEditable(el) {
    if (!el || !document.contains(el)) return false;
    if (el.readOnly || el.disabled) return false;
    const tag = (el.tagName || "").toUpperCase();
    return tag === "TEXTAREA" || (tag === "INPUT" && ["text", "search", ""].includes((el.type || "").toLowerCase()));
  }

  function resolveTargetInput() {
    if (isEditable(lastFocusedInput)) return lastFocusedInput;
    const candidates = [
      document.getElementById("openAnswerInput"),
      document.getElementById("teachReplyBox"),
      document.getElementById("langScratchInput")
    ];
    return candidates.find((el) => isEditable(el)) || document.getElementById("langScratchInput");
  }

  function insertTextAtTarget(ch) {
    const target = resolveTargetInput();
    if (!target) return;
    const start = typeof target.selectionStart === "number" ? target.selectionStart : target.value.length;
    const end = typeof target.selectionEnd === "number" ? target.selectionEnd : target.value.length;
    const before = target.value.slice(0, start);
    const after = target.value.slice(end);

    let nextBefore;
    if (currentLang === "ko" && ch.length === 1 && (CHO.includes(ch) || JUNG.includes(ch))) {
      nextBefore = appendHangul(before, ch);
    } else {
      nextBefore = before + ch;
    }
    target.value = nextBefore + after;
    const caret = nextBefore.length;
    try {
      target.focus({ preventScroll: true });
      target.setSelectionRange(caret, caret);
    } catch (_) {}
    target.dispatchEvent(new Event("input", { bubbles: true }));
    window.ReviewAudio?.play("click");
  }

  function speakSample(text, langCode) {
    const clean = String(text || "").trim();
    if (!clean) return toastFn("请先输入或插入多语言内容再朗读");
    if (!("speechSynthesis" in window)) return toastFn("当前窗口不支持系统朗读");
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = langCode || "en-US";
      u.rate = 0.94;
      window.speechSynthesis.speak(u);
    } catch (_) {
      toastFn("无法启动朗读");
    }
  }

  function renderPanel() {
    const panel = document.getElementById("langInputModal");
    if (!panel) return;
    const pack = LANG_PACKS[currentLang] || LANG_PACKS.ja;
    const rows = (pack.altRows && subMode === 1) ? pack.altRows : pack.rows;

    const tabsEl = document.getElementById("langPadTabs");
    tabsEl.innerHTML = Object.entries(LANG_PACKS).map(([key, item]) => `
      <button class="choice-chip ${key === currentLang ? "active" : ""}" data-lang-key="${key}">${item.label}</button>
    `).join("");

    const subBar = document.getElementById("langPadSubBar");
    let subHtml = `<span class="lang-hint-text">${pack.hint}</span>`;
    if (pack.hasSubToggle) {
      subHtml += `<div class="lang-sub-actions">
        <button class="choice-chip ${subMode === 0 ? "active" : ""}" data-sub-mode="0">${pack.hasSubToggle[0]}</button>
        <button class="choice-chip ${subMode === 1 ? "active" : ""}" data-sub-mode="1">${pack.hasSubToggle[1]}</button>
        <button class="choice-chip" id="langRomajiConvertBtn" title="把草稿框中的罗马音转换为假名">罗马音→假名</button>
      </div>`;
    } else if (pack.hasCase) {
      subHtml += `<div class="lang-sub-actions">
        <button class="choice-chip ${upperCase ? "active" : ""}" id="langCaseToggleBtn">${upperCase ? "大写 АБВ" : "小写 абв"}</button>
      </div>`;
    }
    subBar.innerHTML = subHtml;

    const gridEl = document.getElementById("langKeyGrid");
    gridEl.innerHTML = rows.map((row) => `
      <div class="lang-key-row">
        ${row.map((key) => {
          const disp = (pack.hasCase && upperCase && key.length === 1) ? key.toUpperCase() : key;
          return `<button type="button" class="lang-key-btn" data-insert="${disp.replace(/"/g, "&quot;")}">${disp}</button>`;
        }).join("")}
      </div>
    `).join("");

    tabsEl.querySelectorAll("[data-lang-key]").forEach((btn) => {
      btn.onclick = () => {
        currentLang = btn.dataset.langKey;
        subMode = 0;
        renderPanel();
      };
    });
    subBar.querySelectorAll("[data-sub-mode]").forEach((btn) => {
      btn.onclick = () => {
        subMode = Number(btn.dataset.subMode) || 0;
        renderPanel();
      };
    });
    const caseBtn = document.getElementById("langCaseToggleBtn");
    if (caseBtn) {
      caseBtn.onclick = () => {
        upperCase = !upperCase;
        renderPanel();
      };
    }
    const romBtn = document.getElementById("langRomajiConvertBtn");
    if (romBtn) {
      romBtn.onclick = () => {
        const scratch = document.getElementById("langScratchInput");
        if (!scratch || !scratch.value.trim()) return toastFn("请先在下方草稿栏输入罗马音，例如 arigatou");
        scratch.value = romajiToKana(scratch.value, subMode === 1);
        scratch.focus();
      };
    }
    gridEl.querySelectorAll(".lang-key-btn").forEach((btn) => {
      btn.onmousedown = (e) => e.preventDefault(); // 避免点击软键盘抢走答题框焦点
      btn.onclick = () => insertTextAtTarget(btn.dataset.insert || "");
    });
  }

  function setOpen(open) {
    const modal = document.getElementById("langInputModal");
    const btn = document.getElementById("langInputBtn");
    if (!modal) return;
    modal.classList.toggle("hidden", !open);
    if (btn) btn.setAttribute("aria-expanded", String(open));
    if (open) renderPanel();
  }

  function init(opts) {
    toastFn = (opts && opts.toast) || toastFn;
    copyFn = (opts && opts.copyToClipboard) || copyFn;

    document.addEventListener("focusin", (e) => {
      if (isEditable(e.target)) lastFocusedInput = e.target;
    });

    const toggleBtn = document.getElementById("langInputBtn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.ReviewAudio?.play("click");
        const modal = document.getElementById("langInputModal");
        setOpen(modal ? modal.classList.contains("hidden") : false);
      });
    }

    const closeBtn = document.getElementById("closeLangInputBtn");
    if (closeBtn) closeBtn.onclick = () => setOpen(false);

    const speakBtn = document.getElementById("langSpeakBtn");
    if (speakBtn) {
      speakBtn.onclick = () => {
        const target = resolveTargetInput();
        const scratch = document.getElementById("langScratchInput");
        const txt = (scratch && scratch.value.trim()) || (target && target.value.trim()) || "";
        const pack = LANG_PACKS[currentLang] || LANG_PACKS.ja;
        speakSample(txt, pack.tts);
      };
    }

    const copyBtn = document.getElementById("langCopyBtn");
    if (copyBtn) {
      copyBtn.onclick = async () => {
        const scratch = document.getElementById("langScratchInput");
        const txt = (scratch && scratch.value) || "";
        if (!txt.trim()) return toastFn("草稿栏为空");
        await copyFn(txt);
        toastFn("已复制多语言内容");
      };
    }

    const pushBtn = document.getElementById("langSendToAnswerBtn");
    if (pushBtn) {
      pushBtn.onclick = () => {
        const scratch = document.getElementById("langScratchInput");
        const txt = (scratch && scratch.value) || "";
        if (!txt.trim()) return toastFn("草稿栏为空");
        const answerInput = document.getElementById("openAnswerInput") || document.getElementById("teachReplyBox");
        if (!isEditable(answerInput)) return toastFn("当前页面没有可填入的答题输入框，已为你保留在草稿栏");
        lastFocusedInput = answerInput;
        insertTextAtTarget(txt);
        toastFn("已填入当前答题框");
      };
    }

    const clearBtn = document.getElementById("langClearBtn");
    if (clearBtn) {
      clearBtn.onclick = () => {
        const scratch = document.getElementById("langScratchInput");
        if (scratch) scratch.value = "";
      };
    }

    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("langInputModal");
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
        setOpen(false);
      }
    });
  }

  window.ReviewLangInput = {
    init,
    open: () => setOpen(true),
    close: () => setOpen(false),
    LANG_PACKS,
    romajiToKana,
    appendHangul
  };
})();
