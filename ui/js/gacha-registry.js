/* -*- coding: utf-8 -*-
 * ============================================================================
 * 萤窗 Glowworm · 综合盲盒系统注册表（纯净音效版：20 位玩偶 + 15 款挂饰）
 * ============================================================================
 *
 * 【后续素材落地地图 — 未来做好玩偶模型或挂饰后直接按此放入】
 *
 * 1. 新增自定义玩偶模型（SVG / PNG / WebP）：
 *    - 静态图片素材放到： `ui/assets/mascots/<玩偶ID>/`
 *      例如：`ui/assets/mascots/fox-scholar/perch.png`
 *            `ui/assets/mascots/fox-scholar/happy.png`
 *            `ui/assets/mascots/fox-scholar/comfort.png`
 *            `ui/assets/mascots/fox-scholar/dizzy.png`（被晃晕状态）
 *    - 在 `ui/assets/custom-mascots.js` 中调用 `reg.registerCustomMascot({ ... })` 即可一键进入盲盒与展柜！
 *
 * 2. 新增玩偶小挂饰（SVG / PNG 叠加层）：
 *    - 透明底挂饰图片放到：`ui/assets/accessories/<挂饰ID>.webp`（或直接写轻量化 `overlaySvg`）；
 *    - 在本文件 `VOICE_ACCESSORY_POOL` 中新增 `type: "accessory"` 条目；
 *    - `anchor` 指定挂载位置：`"head"`（头顶）、`"neck"`（颈部/胸前）、`"aura"`（环绕光环）；
 *    - `ui/js/mascot.js` 会自动把已佩戴挂饰叠在玩偶上，并跟随玩偶一起拖动与晃动！
 *
 * 4. 抽卡数值平衡说明（后端同步配置见 `scripts/core_pack.py` 中的 `GACHA_BALANCE`）：
 *    - 大单元（>=15 题）通关 +3 抽 / 小单元 +2 抽；
 *    - 单章首次连对 3 题 +2 抽（每章限 1 次）；
 *    - 模拟教 AI 过关 +3 抽（每章限 1 次）；
 *    - 终章通关 +5 抽；
 *    - 一门 2~3 大章完整课程可稳拿 21~29 抽，人人单门课内即可稳吃 20 抽隐藏款保底！
 *    - 三档透明保底：4 抽小保底 SR+ / 10 抽大保底 SSR+ / 20 抽终极隐藏款保底；重复折算 1 枚萤火碎片，3 碎片换 1 抽。
 * ============================================================================
 */
(function () {
  "use strict";

  /* --------------------------------------------------------------------------
   * 五级盲盒稀有度体系：
   *   HIDDEN（隐藏款 · 幻彩限定）-> 最高级，全息彩虹流光 3D 箔卡
   *   SSR   （超稀有 · 炫彩鎏金）-> 高等级，七彩流金极光 3D 箔卡
   *   SR    （稀有 · 极光镀银）
   *   S     （精良 · 翠金箔边）
   *   R     （普通 · 素雅暖银）
   * -------------------------------------------------------------------------- */
  const RARITY_LABELS = {
    HIDDEN: "隐藏款",
    SSR: "SSR",
    SR: "SR",
    S: "S",
    R: "R"
  };

  const RARITY_WEIGHTS = {
    HIDDEN: 4,
    SSR: 14,
    SR: 26,
    S: 28,
    R: 28
  };

  /* --------------------------------------------------------------------------
   * 奖池 1：玩偶盲盒（MASCOT_POOL）
   * 字段说明：
   *   id           : 必须与 ui/assets/mascots.js 中 MASCOTS 的 key 一致
   *   name         : 显示名称
   *   rarity       : "UR" | "SSR" | "SR" | "R"
   *   soundMode    : "animal_synth"（动物程序化拟声） | "character_voice"（人物切片语音）
   *   synthProfile : 对应 ui/js/audio.js -> MASCOT_SYNTH_PROFILES 的键名
   *   tagline      : 盲盒开箱介绍文案
   *   starter      : true 表示初始默认解锁
   *   plate        : 3D 开箱卡面纹样 ("book" | "quill" | "letters" | "library" | "letter" | "sky")
   * -------------------------------------------------------------------------- */
  const MASCOT_POOL = [
    {
      id: "mochi-cat",
      name: "团子猫",
      rarity: "R",
      soundMode: "animal_synth",
      synthProfile: "cat",
      lines: {
        poke: ["喵呜～团子猫陪你划重点！"],
        correct: ["喵呜！答对啦，真棒！"]
      },
      tagline: "软糯糯趴在书页边缘陪你审题，戳它会发出轻快小猫音效。",
      starter: true,
      plate: "book"
    },
    {
      id: "journal-shiba",
      name: "元气柴柴",
      rarity: "S",
      soundMode: "animal_synth",
      synthProfile: "shiba",
      lines: {
        poke: ["汪呜！柴柴为你加油，稳住节奏！"],
        correct: ["汪汪！这一分稳稳拿下！"]
      },
      tagline: "考前打气小队长，晃动它会发出元气双音提醒你稳住节奏。",
      starter: true,
      plate: "letters"
    },
    {
      id: "bookmark-bun",
      name: "书签兔",
      rarity: "SR",
      soundMode: "animal_synth",
      synthProfile: "bunny",
      lines: {
        poke: ["啾咪～书签兔帮你夹好重点啦！"],
        correct: ["好耶！这个知识点记牢咯！"]
      },
      tagline: "捧着薄荷绿笔记与丝带书签，专门帮你标记高频考点。",
      starter: true,
      plate: "letter"
    },
    {
      id: "pixel-ghost",
      name: "像素小幽灵",
      rarity: "SR",
      soundMode: "animal_synth",
      synthProfile: "ghost",
      lines: {
        poke: ["呜——别怕，小幽灵陪你熬夜刷题！"],
        correct: ["叮咚！答对过关，经验加满！"]
      },
      tagline: "自带 8-bit 复古电音小颤音，熬夜刷题时的轻松搭子。",
      starter: true,
      plate: "quill"
    },
    {
      id: "night-owl",
      name: "夜读鸮",
      rarity: "SSR",
      soundMode: "animal_synth",
      synthProfile: "owl",
      lines: {
        poke: ["咕呜……夜深了，专注这一题。"],
        correct: ["咕呜，思路非常清晰。"]
      },
      tagline: "戴着流苏学士帽的深夜学者，低沉双音自带安静气场。",
      starter: true,
      plate: "library"
    },
    {
      id: "ink-whale",
      name: "墨水鲸",
      rarity: "SSR",
      soundMode: "animal_synth",
      synthProfile: "whale",
      lines: {
        poke: ["噗噜～墨水鲸陪你游过题海！"],
        correct: ["太稳啦，像跃出海面一样漂亮！"]
      },
      tagline: "带着钢笔尖皇冠与星蓝水泡，擅长陪你啃下整片大部头。",
      starter: true,
      plate: "sky"
    },
    {
      id: "astral-orb",
      name: "星轨球",
      rarity: "HIDDEN",
      soundMode: "animal_synth",
      synthProfile: "orb",
      lines: {
        poke: ["星轨共鸣中，考点已为你点亮。"],
        correct: ["星芒闪耀！满分轨道已锁定！"]
      },
      tagline: "【隐藏款】环绕幻彩星环的典藏伴学体，触发星铃共鸣音效与彩虹光辉。",
      starter: true,
      plate: "sky"
    }

    /* ========================================================================
     * 【未来新增自定义玩偶模板 — 做好模型后可在 custom-mascots.js 注册】
     * ======================================================================== */
  ];

  /* --------------------------------------------------------------------------
   * 奖池 2：配饰（10 款）与语音包（VOICE_ACCESSORY_POOL）
   * 统一并入单一「萤窗综合盲盒」，且配饰与语音包整体定为较低稀有度（R / S / SR）
   * 与较低单件权重系数（poolWeightScale: 0.45），让抽卡焦点优先落在角色玩偶与隐藏款！
   * -------------------------------------------------------------------------- */
  const VOICE_ACCESSORY_POOL = [
    // ---------- 配饰类（共 10 款）：装备后自动挂载在玩偶身上 ----------
    {
      id: "acc-grad-cap",
      type: "accessory",
      name: "金穗学士帽",
      rarity: "S",
      anchor: "head",
      tagline: "给任意玩偶戴上考前必过学士帽，气场直接拉满。",
      plate: "book",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M16 12 L34 5 L52 12 L34 18 Z" fill="#2c3554" stroke="#181d30" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M23 14.5 V19.5 Q34 22.5 45 19.5 V14.5" fill="#3a456b" stroke="#181d30" stroke-width="1.3"/>
        <path d="M47 13.5 L51 15.5 V22" stroke="#f0be56" stroke-width="1.6" stroke-linecap="round" fill="none"/>
        <circle cx="51" cy="22.8" r="2" fill="#f7cf73"/>
      </svg>`
    },
    {
      id: "acc-warm-scarf",
      type: "accessory",
      name: "暖金针织围巾",
      rarity: "R",
      anchor: "neck",
      starter: true,
      tagline: "冬夜期末周必备小围巾，默认开放佩戴，陪你温暖熬过每一晚。",
      plate: "letter",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M18 41 Q34 46.5 50 41 Q51 45 48 46.5 Q34 51 20 46.5 Q17 45 18 41 Z" fill="#e06d53" stroke="#6d2a1c" stroke-width="1.4"/>
        <path d="M41 44 L46 53 L40.5 54 L37 45.5 Z" fill="#f08b6f" stroke="#6d2a1c" stroke-width="1.3" stroke-linejoin="round"/>
        <path d="M24 44.2 L26 46.2 M31 45.5 L33 47.5 M38 45 L40 47" stroke="#fbe3b5" stroke-width="1.2" stroke-linecap="round"/>
      </svg>`
    },
    {
      id: "acc-study-glasses",
      type: "accessory",
      name: "金丝学霸眼镜",
      rarity: "R",
      anchor: "head",
      tagline: "戴上瞬间进入高能划重点模式，审题零粗心。",
      plate: "quill",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <circle cx="25" cy="33" r="6.3" fill="rgba(255,250,235,0.28)" stroke="#c79438" stroke-width="1.7"/>
        <circle cx="43" cy="33" r="6.3" fill="rgba(255,250,235,0.28)" stroke="#c79438" stroke-width="1.7"/>
        <path d="M31.3 33 Q34 31.2 36.7 33" stroke="#c79438" stroke-width="1.6" fill="none"/>
      </svg>`
    },
    {
      id: "acc-glowworm-halo",
      type: "accessory",
      name: "萤火微光环",
      rarity: "SR",
      anchor: "aura",
      tagline: "围绕玩偶浮动的点点萤火与星芒，萤窗限定配饰。",
      plate: "sky",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <ellipse cx="34" cy="9" rx="14" ry="3.5" fill="none" stroke="#f5cf72" stroke-width="1.6" opacity="0.92"/>
        <path d="M10 18 L11.3 21 L14.3 22.3 L11.3 23.6 L10 26.6 L8.7 23.6 L5.7 22.3 L8.7 21 Z" fill="#ffe18c"/>
        <circle cx="58" cy="14" r="1.8" fill="#ffe8a3"/>
        <circle cx="55" cy="24" r="1.2" fill="#f4c96b" opacity="0.85"/>
      </svg>`
    },
    {
      id: "acc-star-crown",
      type: "accessory",
      name: "满绩小皇冠",
      rarity: "SR",
      anchor: "head",
      tagline: "献给期末满绩冲刺者的星金小皇冠，闪耀全场。",
      plate: "library",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M23 16 L25 7 L31 12 L34 5 L37 12 L43 7 L45 16 Z" fill="#f7cb63" stroke="#8a5a10" stroke-width="1.4" stroke-linejoin="round"/>
        <circle cx="34" cy="12" r="1.7" fill="#fff5d6"/>
        <circle cx="28" cy="13.5" r="1.2" fill="#fb7185"/>
        <circle cx="40" cy="13.5" r="1.2" fill="#38bdf8"/>
      </svg>`
    },
    {
      id: "acc-headphones",
      type: "accessory",
      name: "降噪学习耳机",
      rarity: "S",
      anchor: "head",
      tagline: "奶白鎏金头戴耳机，隔绝杂音，一秒进入复习心流。",
      plate: "letters",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M12 28 A22 20 0 0 1 56 28" fill="none" stroke="#d8a84e" stroke-width="2.6" stroke-linecap="round"/>
        <rect x="8.5" y="25" width="7" height="13" rx="3.5" fill="#fff8ea" stroke="#473b2c" stroke-width="1.5"/>
        <rect x="52.5" y="25" width="7" height="13" rx="3.5" fill="#fff8ea" stroke="#473b2c" stroke-width="1.5"/>
        <circle cx="12" cy="31.5" r="1.5" fill="#e4b357"/>
        <circle cx="56" cy="31.5" r="1.5" fill="#e4b357"/>
      </svg>`
    },
    {
      id: "acc-bow-ribbon",
      type: "accessory",
      name: "绯红缎带蝴蝶结",
      rarity: "R",
      anchor: "head",
      tagline: "精致小巧的绯红丝带发饰，甜美又带一点小傲娇。",
      plate: "letter",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M34 14 L22 8 Q20 14 23 18 L34 15 Z" fill="#e14658" stroke="#6c1c28" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M34 14 L46 8 Q48 14 45 18 L34 15 Z" fill="#e14658" stroke="#6c1c28" stroke-width="1.4" stroke-linejoin="round"/>
        <circle cx="34" cy="14.5" r="2.8" fill="#ff98a4" stroke="#6c1c28" stroke-width="1.3"/>
      </svg>`
    },
    {
      id: "acc-beret-hat",
      type: "accessory",
      name: "星夜学院贝雷帽",
      rarity: "S",
      anchor: "head",
      tagline: "深蓝绒面金星徽章贝雷帽，文艺学者风满满。",
      plate: "library",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M16 17 Q20 6 37 7 Q54 8 52 17 Q35 21 16 17 Z" fill="#2c3e6b" stroke="#18223d" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M34 7 L36 3.5" stroke="#18223d" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M42 11 L43 13 L45 13.8 L43 14.6 L42 16.5 L41 14.6 L39 13.8 L41 13 Z" fill="#f7d57c"/>
      </svg>`
    },
    {
      id: "acc-clover-sprout",
      type: "accessory",
      name: "逢考必过四叶草",
      rarity: "R",
      anchor: "head",
      tagline: "头顶冒出的嫩绿幸运小草，把好运悄悄加满。",
      plate: "book",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M34 16 Q34 10 35 7" stroke="#2d7a46" stroke-width="1.8" stroke-linecap="round" fill="none"/>
        <ellipse cx="30" cy="8.5" rx="4.5" ry="2.8" transform="rotate(-24 30 8.5)" fill="#6bd482" stroke="#235c35" stroke-width="1.2"/>
        <ellipse cx="39" cy="8.5" rx="4.5" ry="2.8" transform="rotate(24 39 8.5)" fill="#8ce896" stroke="#235c35" stroke-width="1.2"/>
        <circle cx="34.5" cy="6.2" r="2.1" fill="#a7f3ae" stroke="#235c35" stroke-width="1.1"/>
      </svg>`
    },
    {
      id: "acc-firefly-jar",
      type: "accessory",
      name: "悬浮萤火玻璃罐",
      rarity: "SR",
      anchor: "aura",
      tagline: "飘在身侧的暖金萤火小瓶，点亮整晚期末复习小窗。",
      plate: "sky",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <rect x="52" y="21" width="11" height="14" rx="4" fill="rgba(255,244,196,0.34)" stroke="#d9a94e" stroke-width="1.4"/>
        <rect x="54.2" y="18.2" width="6.6" height="3" rx="1.2" fill="#8b5e34" stroke="#4f3319" stroke-width="1"/>
        <circle cx="57.5" cy="27.5" r="2.5" fill="#ffe885"/>
        <circle cx="55.8" cy="31" r="1.2" fill="#fff7cc"/>
        <path d="M57.5 14 L58.3 16 L60.3 16.8 L58.3 17.6 L57.5 19.6 L56.7 17.6 L54.7 16.8 L56.7 16 Z" fill="#ffe38c"/>
      </svg>`
    },
    {
      id: "acc-santa-hat",
      type: "accessory",
      name: "平安夜圣诞帽",
      rarity: "S",
      anchor: "head",
      starter: true,
      tagline: "毛绒白边绯红圣诞帽与暖金小铃铛，圣诞福利默认全开放！",
      plate: "letter",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M18 16 Q26 2 44 6 Q51 8 53 15 L45 14 Q36 12 20 17 Z" fill="#d93848" stroke="#6d1722" stroke-width="1.4" stroke-linejoin="round"/>
        <rect x="16" y="13.5" width="33" height="5.5" rx="2.8" fill="#fffaf4" stroke="#6d1722" stroke-width="1.2"/>
        <circle cx="54" cy="15.5" r="3.4" fill="#fffaf4" stroke="#6d1722" stroke-width="1.2"/>
        <circle cx="47.5" cy="16" r="1.7" fill="#f7cf68"/>
      </svg>`
    },
    {
      id: "acc-reindeer-antlers",
      type: "accessory",
      name: "圣诞小麋鹿发箍",
      rarity: "R",
      anchor: "head",
      starter: true,
      tagline: "软萌棕褐小鹿角搭配冬青红果，圣诞福利默认全开放！",
      plate: "book",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M21 15 Q34 11 47 15" fill="none" stroke="#7c4727" stroke-width="2" stroke-linecap="round"/>
        <path d="M23 14 L18 5 M21 9 L15 9 M22 7 L24 3" stroke="#8f532e" stroke-width="2.2" stroke-linecap="round" fill="none"/>
        <path d="M45 14 L50 5 M47 9 L53 9 M46 7 L44 3" stroke="#8f532e" stroke-width="2.2" stroke-linecap="round" fill="none"/>
        <circle cx="34" cy="12.5" r="2.2" fill="#e04352"/>
        <ellipse cx="30.5" cy="12.5" rx="2.5" ry="1.4" fill="#469b5b"/>
        <ellipse cx="37.5" cy="12.5" rx="2.5" ry="1.4" fill="#469b5b"/>
      </svg>`
    },
    {
      id: "acc-xmas-wreath",
      type: "accessory",
      name: "圣诞星光花环",
      rarity: "SR",
      anchor: "aura",
      starter: true,
      tagline: "松针冬青叶、红浆果与金色蝴蝶结织成的温暖圣诞花环，圣诞福利默认开放！",
      plate: "library",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <ellipse cx="34" cy="10" rx="15" ry="4" fill="none" stroke="#3c8a52" stroke-width="3" stroke-dasharray="6 2"/>
        <circle cx="24" cy="10" r="1.7" fill="#e54858"/>
        <circle cx="44" cy="10" r="1.7" fill="#e54858"/>
        <circle cx="34" cy="13.5" r="2" fill="#f7d26a"/>
        <path d="M11 16 L12 18.5 L14.5 19.5 L12 20.5 L11 23 L10 20.5 L7.5 19.5 L10 18.5 Z" fill="#ffe58f"/>
      </svg>`
    },
    {
      id: "acc-cat-ears",
      type: "accessory",
      name: "毛绒猫耳发箍",
      rarity: "R",
      anchor: "head",
      tagline: "软乎乎的粉白毛绒猫耳发箍，任意角色戴上瞬间萌度翻倍。",
      plate: "letter",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M19 16 Q34 11 49 16" fill="none" stroke="#3a3345" stroke-width="2" stroke-linecap="round"/>
        <path d="M18 15 L22 4 L29 12 Z" fill="#3a3345" stroke="#221c2b" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M21 13 L23 7.5 L26.8 11.8 Z" fill="#f8a7bc"/>
        <path d="M50 15 L46 4 L39 12 Z" fill="#3a3345" stroke="#221c2b" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M47 13 L45 7.5 L41.2 11.8 Z" fill="#f8a7bc"/>
      </svg>`
    },
    {
      id: "acc-coffee-cup",
      type: "accessory",
      name: "续命冰美式",
      rarity: "R",
      anchor: "aura",
      tagline: "期末周人手一杯的悬浮特调冰美式，喝完直接思路清醒。",
      plate: "quill",
      overlaySvg: `<svg viewBox="0 0 68 58" width="62" height="52" aria-hidden="true">
        <path d="M52 24 L61 24 L59.6 38 L53.4 38 Z" fill="#5c3a21" stroke="#2b190d" stroke-width="1.3" stroke-linejoin="round"/>
        <rect x="51" y="21.5" width="11" height="3" rx="1.2" fill="#f8fafc" stroke="#2b190d" stroke-width="1.1"/>
        <path d="M57.5 16.5 L56.5 22" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round"/>
        <rect x="52.6" y="28" width="7.8" height="4.5" rx="0.8" fill="#e6cca3"/>
      </svg>`
    }
  ];

  function findMascotMeta(id) {
    return MASCOT_POOL.find((item) => item.id === id) || null;
  }

  function findAccessory(id) {
    return VOICE_ACCESSORY_POOL.find((item) => item.type === "accessory" && item.id === id) || null;
  }

  function findVoicePack(id) {
    return VOICE_ACCESSORY_POOL.find((item) => item.type === "voice" && item.id === id) || null;
  }

  function isItemUnlocked(item, wallet, freePreview) {
    if (freePreview) return true;
    if (!item) return false;
    if (item.starter) return true;
    const w = wallet || {};
    if (item.type === "accessory") return (w.unlocked_accessories || []).includes(item.id);
    if (item.type === "voice") return (w.unlocked_voices || []).includes(item.id);
    return (w.unlocked_mascots || ["mochi-cat"]).includes(item.id);
  }

  function getUnifiedPool() {
    return [...MASCOT_POOL, ...VOICE_ACCESSORY_POOL];
  }

  function resolvePool(poolKey) {
    if (!poolKey || poolKey === "all") return getUnifiedPool();
    return poolKey === "mascot_box" ? MASCOT_POOL : VOICE_ACCESSORY_POOL;
  }

  /**
   * 综合盲盒三档透明保底抽卡算法（合并玩偶 + 配饰 + 语音包，配饰/语音权重调低）：
   *   1. 终极保底（每 20 抽）：100% 必出「隐藏款 HIDDEN」（优先未拥有隐藏款）
   *   2. 大保底（每 10 抽）：100% 必出「SSR 或 隐藏款」（优先未拥有）
   *   3. 小保底（每 4 抽）：100% 必出「SR 及以上」（优先未拥有）
   *   4. 池内权重：同稀有度下，玩偶权重 1.0x，配饰与语音包调低至 0.45x，确保角色优先出货；
   *      未拥有物品额外享有 1.6x 防歪加权。
   */
  function rollFromPool(poolKey, wallet, balance) {
    const pool = resolvePool(poolKey);
    const w = wallet || {};
    const b = balance || {};
    const srLimit = Number(b.pity_sr || 4);
    const ssrLimit = Number(b.pity_ssr || 10);
    const hiddenLimit = Number(b.pity_hidden || 20);

    const srCount = Number(w.pity_sr_count || 0);
    const ssrCount = Number(w.pity_ssr_count || 0);
    const hiddenCount = Number(w.pity_hidden_count || 0);

    let pityTriggered = "";
    let candidates = pool.slice();

    if (hiddenCount >= hiddenLimit - 1) {
      const hiddenPool = candidates.filter((it) => it.rarity === "HIDDEN");
      if (hiddenPool.length) {
        const unownedHidden = hiddenPool.filter((it) => !isItemUnlocked(it, w, false));
        candidates = unownedHidden.length ? unownedHidden : hiddenPool;
        pityTriggered = "hidden";
      }
    } else if (ssrCount >= ssrLimit - 1) {
      const ssrPlus = candidates.filter((it) => ["HIDDEN", "SSR"].includes(it.rarity));
      if (ssrPlus.length) {
        const unownedSsr = ssrPlus.filter((it) => !isItemUnlocked(it, w, false));
        candidates = unownedSsr.length ? unownedSsr : ssrPlus;
        pityTriggered = "ssr";
      }
    } else if (srCount >= srLimit - 1) {
      const srPlus = candidates.filter((it) => ["HIDDEN", "SSR", "SR"].includes(it.rarity));
      if (srPlus.length) {
        const unownedSr = srPlus.filter((it) => !isItemUnlocked(it, w, false));
        candidates = unownedSr.length ? unownedSr : srPlus;
        pityTriggered = "sr";
      }
    }

    // 先按稀有度选定目标等级（严格遵循概率公示），再在同等级内按角色优先权重抽取具体物品
    const tierOrder = ["HIDDEN", "SSR", "SR", "S", "R"];
    const presentTiers = tierOrder.filter((k) => candidates.some((it) => it.rarity === k));
    const tierTotal = presentTiers.reduce((acc, k) => acc + Number(RARITY_WEIGHTS[k] || 10), 0) || 1;
    let tr = Math.random() * tierTotal;
    let chosenTier = presentTiers[presentTiers.length - 1];
    for (const k of presentTiers) {
      tr -= Number(RARITY_WEIGHTS[k] || 10);
      if (tr <= 0) { chosenTier = k; break; }
    }

    const tierItems = candidates.filter((it) => it.rarity === chosenTier);
    // 类目分桶加权：同一稀有度下优先保障玩偶出货率（玩偶 72% / 配饰 28%）
    const buckets = [
      { key: "mascot",    weight: 72, items: tierItems.filter((it) => !it.type) },
      { key: "accessory", weight: 28, items: tierItems.filter((it) => it.type === "accessory") }
    ].filter((b) => b.items.length > 0);

    const bTotal = buckets.reduce((acc, b) => acc + b.weight, 0) || 1;
    let br = Math.random() * bTotal;
    let chosenBucket = buckets[buckets.length - 1];
    for (const b of buckets) {
      br -= b.weight;
      if (br <= 0) { chosenBucket = b; break; }
    }

    const weighted = chosenBucket.items.map((item) => {
      const owned = isItemUnlocked(item, w, false);
      return { item, weight: owned ? 1.0 : 1.8 };
    });
    const total = weighted.reduce((acc, row) => acc + row.weight, 0);
    let r = Math.random() * total;
    for (const row of weighted) {
      r -= row.weight;
      if (r <= 0) return { item: row.item, pityTriggered };
    }
    return { item: weighted[weighted.length - 1].item, pityTriggered };
  }

  function getMascotAffinity(mascotId, wallet) {
    const meta = findMascotMeta(mascotId);
    const max = 3; // 轻量化好感度上限：解锁角色(1) + 盲盒重逢提升至满级(3/3 MAX)
    const w = wallet || {};
    const ownedMascot = !!(meta && isItemUnlocked(meta, w, false));
    const stored = Number((w.affinity && w.affinity[mascotId]) || 0);
    const current = Math.min(max, Math.max(ownedMascot ? 1 : 0, stored));
    const isMax = current >= max;
    const title = current <= 0
      ? "未结缘"
      : isMax
        ? "✦ 满心羁绊 MAX"
        : current === 1
          ? "初遇同桌"
          : "默契搭子";
    return {
      current,
      max,
      pct: Math.round((current / max) * 100),
      isMax,
      title,
      ownedMascot
    };
  }

  /**
   * 极速接入自定义玩偶（供 ui/assets/custom-mascots.js 一键调用）：
   * - 自动向 window.ReviewMascots.MASCOTS 注册渲染函数（支持多状态透明图片或 SVG）
   * - 自动加入 MASCOT_POOL 奖池，默认启用 secretLocked: true（隐藏锁定剪影）
   */
  function registerCustomMascot(cfg) {
    if (!cfg || !cfg.id) return false;
    const id = String(cfg.id).trim();
    const name = String(cfg.name || id);
    const images = cfg.images || null;

    if (window.ReviewMascots && window.ReviewMascots.MASCOTS) {
      window.ReviewMascots.MASCOTS[id] = {
        name,
        render(mood) {
          if (typeof cfg.renderSvg === "function") return cfg.renderSvg(mood);
          if (images) {
            const src = (mood === "happy" || mood === "celebrate") ? (images.happy || images.perch)
              : mood === "comfort" ? (images.comfort || images.perch)
              : mood === "dizzy" ? (images.dizzy || images.comfort || images.perch)
              : (images.perch || images.happy || Object.values(images)[0] || "");
            const fallback = images.perch || images.happy || "";
            if (src) return `<img class="mascot-custom-img" src="${src}" alt="${name}" width="62" height="52" loading="lazy" decoding="async" draggable="false" onerror="if(this.dataset.fb)return;this.dataset.fb='1';this.src='${fallback}';" />`;
          }
          return `<svg viewBox="0 0 68 58" width="62" height="52"><circle cx="34" cy="30" r="16" fill="#e2e8f0" stroke="#334155" stroke-width="2"/><text x="34" y="35" text-anchor="middle" font-size="14" fill="#334155">?</text></svg>`;
        }
      };
    }

    const entry = {
      id,
      name,
      rarity: String(cfg.rarity || "SSR").toUpperCase(),
      soundMode: cfg.soundMode || (cfg.voiceClips ? "character_voice" : "animal_synth"),
      synthProfile: cfg.synthProfile || "cat",
      images: images,
      voiceClips: cfg.voiceClips || null,
      lines: cfg.lines || null,
      ttsStyle: cfg.ttsStyle || null,
      tagline: cfg.tagline || "自定义限定伴学玩偶。",
      starter: Boolean(cfg.starter),
      secretLocked: Boolean(cfg.secretLocked),
      secretHint: cfg.secretHint || "开启盲盒或使用首次进馆免费名额即可解锁陪伴。",
      plate: cfg.plate || "sky"
    };
    const idx = MASCOT_POOL.findIndex((x) => x.id === id);
    if (idx >= 0) MASCOT_POOL[idx] = entry;
    else MASCOT_POOL.push(entry);
    return true;
  }

  /**
   * 极速接入自定义语音包 / 配饰（供 ui/assets/custom-mascots.js 一键调用）
   */
  function registerCustomReward(cfg) {
    if (!cfg || !cfg.id) return false;
    const id = String(cfg.id).trim();
    const entry = {
      id,
      type: cfg.type === "voice" ? "voice" : "accessory",
      name: String(cfg.name || id),
      rarity: String(cfg.rarity || "SR").toUpperCase(),
      anchor: cfg.anchor || "head",
      overlayUrl: cfg.overlayUrl || "",
      overlaySvg: cfg.overlaySvg || "",
      soundMode: cfg.soundMode || "character_voice",
      synthOverride: cfg.synthOverride || "warm_chime",
      voiceClips: cfg.voiceClips || null,
      lines: cfg.lines || null,
      tagline: cfg.tagline || "自定义限定收藏。",
      secretLocked: cfg.secretLocked !== undefined ? Boolean(cfg.secretLocked) : false,
      secretHint: cfg.secretHint || "神秘隐藏锁定收藏，抽中后自动揭晓…",
      plate: cfg.plate || "sky"
    };
    const idx = VOICE_ACCESSORY_POOL.findIndex((x) => x.id === id);
    if (idx >= 0) VOICE_ACCESSORY_POOL[idx] = entry;
    else VOICE_ACCESSORY_POOL.push(entry);
    return true;
  }

  /**
   * 精确计算当前奖池的「基础单抽概率」与「含三档保底后的综合等效概率」：
   * - 仅统计当前池中实际存在的稀有度档位并自动归一化到 100%
   * - 综合概率基于几何截断期望 E = (1 - (1-p)^N) / p 计算
   */
  function computeEffectiveOdds(poolKey, balance) {
    const pool = resolvePool(poolKey);
    const b = balance || {};
    const order = ["HIDDEN", "SSR", "SR", "S", "R"];
    const present = order.filter((k) => pool.some((it) => it.rarity === k));
    const activeTiers = present.length ? present : order;
    const totalW = activeTiers.reduce((acc, k) => acc + Number(RARITY_WEIGHTS[k] || 0), 0) || 100;

    const baseP = {};
    order.forEach((k) => {
      baseP[k] = activeTiers.includes(k) ? Number(RARITY_WEIGHTS[k] || 0) / totalW : 0;
    });

    const effCum = (p, n) => {
      if (p <= 0) return 0;
      if (p >= 1) return 1;
      const expected = (1 - Math.pow(1 - p, n)) / p;
      return Math.min(1, 1 / expected);
    };

    const pHiddenEff = effCum(baseP.HIDDEN, Number(b.pity_hidden || 20));
    const pSsrPlusEff = Math.max(pHiddenEff, effCum(baseP.HIDDEN + baseP.SSR, Number(b.pity_ssr || 10)));
    const pSrPlusEff = Math.max(pSsrPlusEff, effCum(baseP.HIDDEN + baseP.SSR + baseP.SR, Number(b.pity_sr || 4)));

    const ssrEff = Math.max(0, pSsrPlusEff - pHiddenEff);
    const srEff = Math.max(0, pSrPlusEff - pSsrPlusEff);
    const lowRem = Math.max(0, 1 - pSrPlusEff);
    const lowBase = baseP.S + baseP.R;
    const sEff = lowBase > 0 ? lowRem * (baseP.S / lowBase) : 0;
    const rEff = lowBase > 0 ? lowRem * (baseP.R / lowBase) : 0;

    const effMap = { HIDDEN: pHiddenEff, SSR: ssrEff, SR: srEff, S: sEff, R: rEff };
    return order.map((key) => ({
      key,
      present: activeTiers.includes(key),
      basePct: baseP[key] * 100,
      effectivePct: effMap[key] * 100
    }));
  }

  window.ReviewGachaRegistry = {
    RARITY_LABELS,
    RARITY_WEIGHTS,
    MASCOT_POOL,
    VOICE_ACCESSORY_POOL,
    getUnifiedPool,
    findMascotMeta,
    findAccessory,
    findVoicePack,
    isItemUnlocked,
    rollFromPool,
    registerCustomMascot,
    registerCustomReward,
    computeEffectiveOdds,
    getMascotAffinity
  };
})();
