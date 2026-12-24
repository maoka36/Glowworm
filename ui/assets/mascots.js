/* -*- coding: utf-8 -*-
 * 7 Lively Vector SVG Mascots (with cursor-tracking pupils & zero bounding box/ring)
 * Mascots: mochi-cat (团子猫), pixel-ghost (小幽灵), journal-shiba (柴柴), astral-orb (星轨球)
 */
(function () {
  "use strict";

  const LINES = {
    idle: [
      "高频点先抓稳，稳赢～",
      "按自己的节奏来，我陪着你！",
      "看不懂的地方直接鼠标划词点『问 AI』就好～",
      "做完这节练习就能解锁反解问答啦！"
    ],
    perch: [
      "乖乖趴在这儿陪你审题～",
      "先抓题干关键词，这题不难！",
      "加油加油，一步步解锁超有成就感～"
    ],
    happy: [
      "太稳啦！这一分稳稳拿下 ✨",
      "思路超清晰！手感火热～",
      "漂亮！离解锁下一步又近啦！"
    ],
    comfort: [
      "摸摸头～考前踩出的坑，考场就绝不会再踩啦！",
      "没关系！看一眼下面标出的那一步马上就通～",
      "别急，这个小陷阱很多人第一次都会遇到！"
    ],
    celebrate: [
      "好耶！！全章节通关解锁卡册啦 🎉",
      "期末必过喷雾发射——你超棒！"
    ],
    drag: [
      "哎呀被拎起来啦～要带我去哪儿审题呀？",
      "起飞咯！放我到题干旁边陪你看～"
    ],
    shake: [
      "晕乎乎啦～别晃别晃，知识点要晃出来啦！",
      "哇啊天旋地转～快放我稳稳趴好！",
      "再晃就要变成陀螺啦，快去做题拿盲盒！"
    ]
  };

  function eyesSvg(mood) {
    if (mood === "happy" || mood === "celebrate") {
      return `
        <path d="M22 33 Q25 29 28 33" stroke="#27272a" stroke-width="2.3" stroke-linecap="round" fill="none"/>
        <path d="M40 33 Q43 29 46 33" stroke="#27272a" stroke-width="2.3" stroke-linecap="round" fill="none"/>
      `;
    }
    if (mood === "comfort") {
      return `
        <path d="M21 31 L27 33" stroke="#27272a" stroke-width="2" stroke-linecap="round"/>
        <path d="M47 31 L41 33" stroke="#27272a" stroke-width="2" stroke-linecap="round"/>
        <g class="mascot-pupils">
          <circle cx="25" cy="35" r="2.2" fill="#27272a"/>
          <circle cx="43" cy="35" r="2.2" fill="#27272a"/>
        </g>
      `;
    }
    if (mood === "dizzy") {
      return `
        <path d="M22 30 L28 36 M28 30 L22 36" stroke="#27272a" stroke-width="2" stroke-linecap="round"/>
        <path d="M40 30 L46 36 M46 30 L40 36" stroke="#27272a" stroke-width="2" stroke-linecap="round"/>
      `;
    }
    return `
      <g class="mascot-pupils">
        <circle cx="25" cy="33" r="2.5" fill="#27272a"/>
        <circle cx="43" cy="33" r="2.5" fill="#27272a"/>
        <circle cx="24.2" cy="32.2" r="0.9" fill="#fff"/>
        <circle cx="42.2" cy="32.2" r="0.9" fill="#fff"/>
      </g>
    `;
  }

  function mouthSvg(mood) {
    if (mood === "happy" || mood === "celebrate") {
      return `<path d="M31 38 Q34 42.5 37 38" stroke="#27272a" stroke-width="2" stroke-linecap="round" fill="#fda4af"/>`;
    }
    if (mood === "comfort") {
      return `<path d="M31.5 40 Q34 38 36.5 40" stroke="#27272a" stroke-width="1.9" stroke-linecap="round" fill="none"/>`;
    }
    return `<path d="M31 38.2 Q32.5 40 34 38.4 Q35.5 40 37 38.2" stroke="#27272a" stroke-width="1.8" stroke-linecap="round" fill="none"/>`;
  }

  function moodBadgeSvg(mood) {
    if (mood === "happy" || mood === "celebrate") {
      return `<path d="M55 12 L56.6 16 L61 17.5 L56.6 19 L55 23 L53.4 19 L49 17.5 L53.4 16 Z" fill="#fbbf24"/>`;
    }
    if (mood === "comfort") {
      return `<path d="M54 15 C54 12.8 57 12.8 57 15 C57 12.8 60 12.8 60 15 C60 18 57 20.5 57 20.5 C57 20.5 54 18 54 15 Z" fill="#fb7185"/>`;
    }
    if (mood === "dizzy") {
      return `<path d="M51 11 A5 5 0 1 1 56 16 A3 3 0 1 1 53 13" stroke="#f59e0b" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
    }
    return "";
  }

  /* ==========================================================================
   * 玩偶模型注册表（MASCOTS）
   * --------------------------------------------------------------------------
   * 【未来新增自定义玩偶模型放置说明】
   * 1. 若使用透明底 WebP / PNG 贴纸（按参考图统一画风生成）：
   *    - 把图片放到 `ui/assets/mascots/<玩偶ID>/` 目录（例如 `perch.webp` / `happy.webp` / `comfort.webp` / `dizzy.webp`）
   *    - 在下方 MASCOTS 中新增条目：
   *      "my-new-mascot": {
   *        name: "新角色名",
   *        render(mood) {
   *          const file = mood === "happy" || mood === "celebrate" ? "happy.webp"
   *            : mood === "comfort" ? "comfort.webp"
   *            : mood === "dizzy" ? "dizzy.webp" : "perch.webp";
   *          return `<img src="/assets/mascots/my-new-mascot/${file}" alt="新角色名" width="62" height="52" draggable="false" />`;
   *        }
   *      }
   * 2. 若使用同规范矢量 SVG（支持眼珠追鼠标）：直接返回 `68×58` 的 SVG 并复用 `${eyesSvg(mood)}${mouthSvg(mood)}${moodBadgeSvg(mood)}`
   * 3. 完成后再去 `ui/js/gacha-registry.js` 的 `MASCOT_POOL` 追加同名 ID，即可加入「玩偶盲盒」！
   * ========================================================================== */
  const MASCOTS = {
    "night-owl": {
      name: "夜读鸮",
      render(mood) {
        return `<svg viewBox="0 0 68 58" width="62" height="52" stroke="#302744" stroke-width="1.9" stroke-linejoin="round">
          <path d="M13 16 Q21 16 24 19 Q34 16 44 19 Q50 15 55 16 L53 24 C68 51 46 53 34 53 C22 53 0 51 15 24Z" fill="#9c8dd9"/>
          <path d="M14 35 Q14 17 34 25 Q55 17 54 35 Q53 49 34 50 Q15 50 14 35Z" fill="#fff5d9" stroke="none"/>
          <path d="M21 18V11H47V18Q34 13 21 18ZM10 10L34 2L58 10L34 17Z" fill="#4a426d"/>
          <path d="M35 10L14 12V21" stroke="#efb444" fill="none"/><circle cx="14" cy="21" r="2.8" fill="#ffce62" stroke="none"/>
          <circle cx="24" cy="32" r="8" fill="#fff" stroke="#514269"/><circle cx="44" cy="32" r="8" fill="#fff" stroke="#514269"/>
          <path d="M31 36H37L34 41Z" stroke-width="1.2" fill="#ffb447"/>
          <path d="M19 51q4-6 9 0M40 51q5-6 9 0" stroke="#e7a336" stroke-width="4" stroke-linecap="round" fill="none"/>
          <g stroke="none">${eyesSvg(mood)}${moodBadgeSvg(mood)}</g>
        </svg>`;
      }
    },
    "bookmark-bun": {
      name: "书签兔",
      render(mood) {
        return `<svg viewBox="0 0 68 58" width="62" height="52" stroke="#553344" stroke-width="1.9" stroke-linejoin="round">
          <path d="M19 21C4 0 23-6 28 17Q34 15 40 17C44-6 63 0 49 21C63 35 54 50 34 50C14 50 5 35 19 21Z" fill="#fff8ee"/>
          <path d="M18 8L23 17M50 8L45 17" stroke="#ffabc5" stroke-width="4" stroke-linecap="round"/>
          <g stroke="none"><ellipse cx="19" cy="38" rx="4" ry="2" fill="#ffb0c2"/><ellipse cx="49" cy="38" rx="4" ry="2" fill="#ffb0c2"/>
          ${eyesSvg(mood)}${mouthSvg(mood)}${moodBadgeSvg(mood)}</g>
          <path d="M16 40Q25 39 34 44Q43 39 52 40V52Q41 51 34 56Q27 51 16 52Z" fill="#65bfb4"/>
          <path d="M34 44V55" stroke-width="1.2"/><path d="M41 41V49L44 46L47 48V40" fill="#f990a8" stroke-width="1"/>
          <ellipse cx="16" cy="46" rx="4" ry="3.4" fill="#fff8ee"/><ellipse cx="52" cy="46" rx="4" ry="3.4" fill="#fff8ee"/>
        </svg>`;
      }
    },
    "ink-whale": {
      name: "墨水鲸",
      render(mood) {
        return `<svg viewBox="0 0 68 58" width="62" height="52" stroke="#213858" stroke-width="2" stroke-linejoin="round">
          <path d="M16 37Q10 35 10 31Q12 24 3 21Q1 30 6 32Q0 31 2 40Q11 45 18 43" fill="#529bc4"/>
          <path d="M12 37C10 14 36 9 50 22Q60 28 60 40C58 54 16 58 12 37Z" fill="#78caf1"/>
          <path d="M15 40Q38 45 58 37Q60 49 39 50Q22 52 15 40" fill="#e9fbff" stroke="none"/>
          <path d="M23 21L17 14L22 3L31 11L30 18Z" fill="#ffdb7b" stroke-width="1.5"/>
          <path d="M22 4L24 12M20 21L32 17" stroke-linecap="round"/><circle cx="24" cy="13" r="1.3" fill="#26304c"/>
          <g stroke="none">${eyesSvg(mood)}${mouthSvg(mood)}${moodBadgeSvg(mood)}</g>
          <path d="M44 43Q39 54 52 50Q57 47 52 42" fill="#529bc4" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M38 12Q43 6 39 2Q32 6 38 12M46 16Q54 16 53 9Q46 8 46 16" stroke="none" fill="#55c5f6"/>
        </svg>`;
      }
    },
    "mochi-cat": {
      name: "团子猫",
      render(mood) {
        const paws = mood === "perch"
          ? `<ellipse cx="21" cy="50.5" rx="5.2" ry="3.5" fill="#fffaf5" stroke="#3f3f46" stroke-width="1.8"/>
             <ellipse cx="47" cy="50.5" rx="5.2" ry="3.5" fill="#fffaf5" stroke="#3f3f46" stroke-width="1.8"/>`
          : `<ellipse cx="18.5" cy="43.5" rx="4" ry="3.3" fill="#fffaf5" stroke="#3f3f46" stroke-width="1.8"/>
             <ellipse cx="49.5" cy="43.5" rx="4" ry="3.3" fill="#fffaf5" stroke="#3f3f46" stroke-width="1.8"/>`;
        return `
          <svg viewBox="0 0 68 58" width="62" height="52" focusable="false">
            <path d="M16 24 L13 10.5 L26 17 Z" fill="#fffaf5" stroke="#3f3f46" stroke-width="2" stroke-linejoin="round"/>
            <path d="M52 24 L55 10.5 L42 17 Z" fill="#fffaf5" stroke="#3f3f46" stroke-width="2" stroke-linejoin="round"/>
            <path d="M17 21 L15.5 14.5 L23 18 Z" fill="#f9a8d4"/>
            <path d="M51 21 L52.5 14.5 L45 18 Z" fill="#f9a8d4"/>
            <rect x="13" y="17" width="42" height="32.5" rx="16.2" fill="#fffaf5" stroke="#3f3f46" stroke-width="2"/>
            <ellipse cx="20" cy="37" rx="3.3" ry="1.9" fill="#fbcfe8"/>
            <ellipse cx="48" cy="37" rx="3.3" ry="1.9" fill="#fbcfe8"/>
            ${eyesSvg(mood)}
            ${mouthSvg(mood)}
            ${paws}
            ${moodBadgeSvg(mood)}
          </svg>`;
      }
    },

    "pixel-ghost": {
      name: "小幽灵",
      render(mood) {
        const eyeColor = mood === "happy" || mood === "celebrate" ? "#f59e0b" : "#18181b";
        const cheek = mood === "comfort" ? "#fb7185" : "#fda4af";
        const eyes = mood === "dizzy"
          ? `<path d="M21 28 L27 34 M27 28 L21 34 M37 28 L43 34 M43 28 L37 34" stroke="#18181b" stroke-width="2.4" stroke-linecap="square"/>`
          : mood === "happy" || mood === "celebrate"
            ? `<path d="M21 32 L24 28 L27 32 M37 32 L40 28 L43 32" stroke="${eyeColor}" stroke-width="2.6" fill="none" stroke-linecap="square"/>`
            : mood === "comfort"
              ? `<rect x="22" y="29" width="5" height="5" fill="#18181b"/><rect x="37" y="29" width="5" height="5" fill="#18181b"/>
                 <rect x="21" y="26" width="6" height="2" fill="#64748b"/><rect x="37" y="26" width="6" height="2" fill="#64748b"/>`
              : `<rect x="22" y="28" width="5" height="6" fill="${eyeColor}"/><rect x="37" y="28" width="5" height="6" fill="${eyeColor}"/>`;
        return `
          <svg viewBox="0 0 64 58" width="58" height="52" shape-rendering="crispEdges" focusable="false">
            <rect x="26" y="6" width="12" height="4" fill="#fbbf24"/>
            <rect x="24" y="10" width="16" height="4" fill="#f59e0b"/>
            <rect x="20" y="14" width="24" height="4" fill="#18181b"/>
            <rect x="16" y="18" width="32" height="26" fill="#f8fafc"/>
            <rect x="12" y="22" width="4" height="22" fill="#18181b"/>
            <rect x="48" y="22" width="4" height="22" fill="#18181b"/>
            <rect x="16" y="18" width="4" height="4" fill="#18181b"/>
            <rect x="44" y="18" width="4" height="4" fill="#18181b"/>
            <rect x="16" y="44" width="6" height="6" fill="#f8fafc"/>
            <rect x="26" y="44" width="12" height="6" fill="#f8fafc"/>
            <rect x="42" y="44" width="6" height="6" fill="#f8fafc"/>
            <rect x="16" y="50" width="6" height="3" fill="#18181b"/>
            <rect x="26" y="50" width="12" height="3" fill="#18181b"/>
            <rect x="42" y="50" width="6" height="3" fill="#18181b"/>
            <g class="mascot-pupils">${eyes}</g>
            <rect x="18" y="35" width="5" height="3" fill="${cheek}"/>
            <rect x="41" y="35" width="5" height="3" fill="${cheek}"/>
            ${moodBadgeSvg(mood)}
          </svg>`;
      }
    },

    "journal-shiba": {
      name: "柴柴",
      render(mood) {
        const paws = mood === "perch"
          ? `<ellipse cx="21" cy="50.5" rx="5" ry="3.4" fill="#fde68a" stroke="#451a03" stroke-width="1.8"/>
             <ellipse cx="47" cy="50.5" rx="5" ry="3.4" fill="#fde68a" stroke="#451a03" stroke-width="1.8"/>`
          : "";
        return `
          <svg viewBox="0 0 68 58" width="62" height="52" focusable="false">
            <path d="M15 24 L12 10 L26 17 Z" fill="#f59e0b" stroke="#451a03" stroke-width="2" stroke-linejoin="round"/>
            <path d="M53 24 L56 10 L42 17 Z" fill="#f59e0b" stroke="#451a03" stroke-width="2" stroke-linejoin="round"/>
            <rect x="13" y="16" width="42" height="33.5" rx="16" fill="#fbbf24" stroke="#451a03" stroke-width="2"/>
            <path d="M15 36 Q24 29 34 36 Q44 29 53 36 L53 38 Q53 49.5 34 49.5 Q15 49.5 15 38 Z" fill="#fffbeb"/>
            <ellipse cx="26" cy="27" rx="2.3" ry="1.5" fill="#fffbeb"/>
            <ellipse cx="42" cy="27" rx="2.3" ry="1.5" fill="#fffbeb"/>
            ${eyesSvg(mood)}
            <ellipse cx="34" cy="36.2" rx="2.3" ry="1.6" fill="#451a03"/>
            ${mouthSvg(mood)}
            <rect x="22" y="46.8" width="24" height="3.6" rx="1.8" fill="#dc2626"/>
            ${paws}
            ${moodBadgeSvg(mood)}
          </svg>`;
      }
    },

    "astral-orb": {
      name: "星轨球",
      render(mood) {
        const coreGlow = mood === "comfort" ? "#f472b6" : mood === "dizzy" ? "#f59e0b" : mood === "happy" || mood === "celebrate" ? "#fbbf24" : "#38bdf8";
        return `
          <svg viewBox="0 0 68 58" width="62" height="52" focusable="false">
            <ellipse cx="34" cy="31" rx="26.5" ry="9.5" transform="rotate(${mood === "dizzy" ? "16" : "-14"} 34 31)" fill="none" stroke="#d97706" stroke-width="1.5" stroke-dasharray="5 3"/>
            <circle cx="34" cy="30" r="16" fill="#182238" stroke="#c29d52" stroke-width="1.7"/>
            <g class="mascot-pupils">
              ${mood === "happy" || mood === "celebrate"
                ? `<path d="M25 30 Q28 26 31 30" stroke="${coreGlow}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
                   <path d="M37 30 Q40 26 43 30" stroke="${coreGlow}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`
                : mood === "dizzy"
                ? `<path d="M25 27 L31 33 M31 27 L25 33 M37 27 L43 33 M43 27 L37 33" stroke="${coreGlow}" stroke-width="2.2" stroke-linecap="round"/>`
                : mood === "comfort"
                ? `<circle cx="28" cy="31" r="2.7" fill="${coreGlow}"/><circle cx="40" cy="31" r="2.7" fill="${coreGlow}"/>
                   <path d="M24 26 L30 27.5 M44 26 L38 27.5" stroke="#fbcfe8" stroke-width="1.6" stroke-linecap="round"/>`
                : `<rect x="26.5" y="27.5" width="3.8" height="5.5" rx="1.9" fill="${coreGlow}"/>
                   <rect x="37.5" y="27.5" width="3.8" height="5.5" rx="1.9" fill="${coreGlow}"/>`
              }
            </g>
            <path d="M34 7.5 L35.3 11 L38.8 12.3 L35.3 13.6 L34 17.2 L32.7 13.6 L29.2 12.3 L32.7 11 Z" fill="#fbbf24"/>
            ${mood === "perch" ? `<rect x="22.5" y="45" width="6" height="3.6" rx="1.8" fill="#d97706"/><rect x="39.5" y="45" width="6" height="3.6" rx="1.8" fill="#d97706"/>` : ""}
            ${moodBadgeSvg(mood)}
          </svg>`;
      }
    }
  };

  function randomLine(mood) {
    const pool = LINES[mood] || LINES.idle;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  window.ReviewMascots = {
    MASCOTS,
    randomLine
  };
})();
