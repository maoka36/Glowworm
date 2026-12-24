/* -*- coding: utf-8 -*-
 * ============================================================================
 * 萤窗 Glowworm · 限定隐藏锁定玩偶全集（13 位角色 · 纯净音效版）
 * ============================================================================
 * 含 3 位鸣潮角色 + 10 位热门梗/ACG/AI 拟人角色，全部默认 secretLocked: true（隐藏锁定）：
 *   - 首次进入「角色展柜」赠送 1 次免费任选解锁任意角色机会，其余角色通过盲盒抽取解锁！
 *   - 隐藏款 (HIDDEN)：爱弥斯、Claude
 *   - SSR            ：弗糯糯、菲比啾比、诗歌剧、陈千语、大肥鱼
 *   - SR             ：臭企鹅、牛马赞妮、管理员企鹅
 *   - S / R          ：Doro、奶蛙、耄耋
 * 纯净音效版仅保留 Web Audio API 清脆程序化音效与角色互动气泡，不含任何语音文件。
 * ============================================================================
 */
(function () {
  "use strict";

  const reg = window.ReviewGachaRegistry;
  if (!reg) return;

  function standardImages(id) {
    return {
      perch:   `/assets/mascots/${id}/perch.png`,
      happy:   `/assets/mascots/${id}/happy.png`,
      comfort: `/assets/mascots/${id}/comfort.png`,
      dizzy:   `/assets/mascots/${id}/dizzy.png`
    };
  }

  // ==================== 1~3：鸣潮三人组 ====================
  reg.registerCustomMascot({
    id: "mint-ribbon",
    name: "弗糯糯",
    rarity: "SSR",
    secretLocked: false,
    secretHint: "慵懒薄荷发与红白缎带裙的神秘指挥家…",
    soundMode: "animal_synth",
    synthProfile: "fnuonuo",
    tagline: "外冷内热的红缎小指挥家，嘴上嫌弃却会安静陪你把整场期末演出走完。",
    plate: "quill",
    images: standardImages("mint-ribbon"),
    lines: {
      poke: ["别急着离开，这场复习演出还没有结束。", "嗯？偷懒的话，我会一直盯着你。"],
      drag: ["别乱拎我…放我在书页边就好。"],
      shake: ["喂、别晃了…节拍全被你晃乱了啦！"],
      correct: ["哼，算你跟上节拍了。干得不错。"],
      wrong: ["别慌，看一眼解析，下一题拿下。"],
      pass: ["完美的终章，你果然会是例外。"]
    }
  });

  reg.registerCustomMascot({
    id: "hat-blonde",
    name: "菲比啾比",
    rarity: "SSR",
    secretLocked: false,
    secretHint: "戴着海军蓝缎带白礼帽、口头禅是啾比的隐海修会教士…",
    soundMode: "animal_synth",
    synthProfile: "phoebe",
    tagline: "隐海修会最软萌的啾比教士，温柔为你祈愿高分，走神时会请你冷静下来。",
    plate: "book",
    images: standardImages("hat-blonde"),
    lines: {
      poke: ["啾比！今天也要稳稳划重点哦！", "海风温和，高分考点就在前面，啾比！"],
      drag: ["哇呀，菲比啾比起飞啦，要放到哪题旁边呀？"],
      shake: ["呜哇别晃啾比啦！请、请冷静下来呀！"],
      correct: ["太棒了啾比！光明正照耀着你的满分之路！"],
      wrong: ["没关系的啾比，冷静下来看完解析马上就会啦！"],
      pass: ["愿爱与高分永远垂耀于你，啾比大胜利！"]
    }
  });

  reg.registerCustomMascot({
    id: "halo-pink",
    name: "爱弥斯",
    rarity: "HIDDEN",
    secretLocked: false,
    secretHint: "星炬学院的电子幽灵与飞行雪绒，头戴星芒粉光环的限定隐藏款…",
    soundMode: "animal_synth",
    synthProfile: "aemeath",
    tagline: "【隐藏款】星炬学院的元气飞行雪绒，化作小窗边的星芒微光，陪你稳稳赴约期末。",
    plate: "sky",
    images: standardImages("halo-pink"),
    lines: {
      poke: ["嘿嘿，抓到电子幽灵一只！这章我陪你通关！", "别怕，我一直都在你的小窗边守着呢～"],
      drag: ["咻——飞行雪绒出动！去攻克下一道难题吧！"],
      shake: ["哇啊啊信号要晃丢啦！快放我稳稳降落！"],
      correct: ["漂亮！这波操作满分，不愧是你！"],
      wrong: ["没事没事，就当提前排雷啦，有我陪你一起补上！"],
      pass: ["太厉害啦！这场期末之约，我们稳稳赢下咯！"]
    }
  });

  // ==================== 4~13：十位新梗 & 角色玩偶 ====================
  reg.registerCustomMascot({
    id: "maodie",
    name: "耄耋",
    rarity: "R",
    secretLocked: false,
    secretHint: "圆滚滚但脾气不太好、动不动冲镜头哈气的神秘橘猫…",
    soundMode: "animal_synth",
    synthProfile: "maodie",
    tagline: "圆头哈气小猫，嘴硬心软，专治期末刷题犯困与拖延症。",
    plate: "letters",
    images: standardImages("maodie"),
    lines: {
      poke: ["哈——！戳什么戳，还不快给本喵做题！"],
      drag: ["哈！放本大爷下来！"],
      shake: ["哈气了啊！别晃本大爷，再晃咬你试卷了！"],
      correct: ["哼，勉强算你答对了，下次继续保持！"],
      wrong: ["啧，这都能错？快看解析，下次不许踩坑！"]
    }
  });

  reg.registerCustomMascot({
    id: "mambo",
    name: "诗歌剧",
    rarity: "SSR",
    secretLocked: false,
    secretHint: "戴着蓝紫贝雷帽、自带欢快曼波节奏的赛马娘…",
    soundMode: "animal_synth",
    synthProfile: "mambo",
    tagline: "曼波～曼波～元气满满的待兼诗歌剧，陪你跟着节拍轻松刷完每一章！",
    plate: "letter",
    images: standardImages("mambo"),
    lines: {
      poke: ["曼波！曼波！今天也要元气满满地复习哦！"],
      drag: ["曼波起飞咯～"],
      shake: ["哇哇哇曼波要晃成翻车鱼啦，救命呀！"],
      correct: ["欧耶！完美拿下！这就是优等生曼波！"],
      wrong: ["欸嘿没关系，跌倒了就再曼波一次！"]
    }
  });

  reg.registerCustomMascot({
    id: "tomori-penguin",
    name: "臭企鹅",
    rarity: "SR",
    secretLocked: false,
    secretHint: "想和你组一辈子复习小队、咕咕嘎嘎的神秘短发企鹅…",
    soundMode: "animal_synth",
    synthProfile: "tomori",
    tagline: "高松灯臭企鹅形态，安静认真地陪你把每一个知识点都像石头一样珍藏。",
    plate: "book",
    images: standardImages("tomori-penguin"),
    lines: {
      poke: ["那个……你能陪我复习一辈子吗？咕咕嘎嘎。"],
      drag: ["企鹅滑行中……"],
      shake: ["呜哇，臭企鹅要头晕了，请轻一点晃……"],
      correct: ["太好了，这道题也像亮晶晶的石头一样收好了！"],
      wrong: ["没关系的，我们一起慢慢把这步弄明白。"]
    }
  });

  reg.registerCustomMascot({
    id: "chen-qianyu",
    name: "陈千语",
    rarity: "SSR",
    secretLocked: false,
    secretHint: "终末地里对管理员无条件信任、长着青红龙角的双马尾剑客…",
    soundMode: "animal_synth",
    synthProfile: "qianyu",
    tagline: "终末地干员陈千语 Q 版，直爽可靠又带点憨萌，永远无条件相信管理员！",
    plate: "library",
    images: standardImages("chen-qianyu"),
    lines: {
      poke: ["管理员是不会坑我的！今天刷哪一章，直接上吧！"],
      drag: ["随时待命，带路吧管理员！"],
      shake: ["喂管理员，别晃啦，我剑法都要晃歪了！"],
      correct: ["漂亮！看来咱们不止能打，刷题也是一把好手！"],
      wrong: ["没事没事！错一题算什么，看完解析咱们杀回来！"]
    }
  });

  reg.registerCustomMascot({
    id: "naiwa",
    name: "奶蛙",
    rarity: "S",
    secretLocked: false,
    secretHint: "圆鼓鼓大肚皮、张口就喊「我是奶龙」的鹅黄色胖青蛙…",
    soundMode: "animal_synth",
    synthProfile: "naiwa",
    tagline: "魔性搞笑的奶龙梗黄胖奶蛙，陪你解压刷题，专治考前焦虑！",
    plate: "letters",
    images: standardImages("naiwa"),
    lines: {
      poke: ["我是奶龙！不对，我才是奶蛙！快看题！"],
      drag: ["肚皮离地啦～"],
      shake: ["哇呀别晃我的大肚皮啦，知识要晃撒啦！"],
      correct: ["答对啦！不愧是本奶蛙罩着的学霸！"],
      wrong: ["哎呀小失误，吃口解析马上满血复活！"]
    }
  });

  reg.registerCustomMascot({
    id: "zani-goat",
    name: "牛马赞妮",
    rarity: "SR",
    secretLocked: false,
    secretHint: "打着红领带、一脸班味、靠能量饮料续命的拉古那最强打工人…",
    soundMode: "animal_synth",
    synthProfile: "zani",
    tagline: "鸣潮牛马赞妮 Q 版，陪你一起高效赶工、早日结束复习准点下班！",
    plate: "quill",
    images: standardImages("zani-goat"),
    lines: {
      poke: ["我最喜欢复习加班了。真的，你看我像在开玩笑吗？"],
      drag: ["行吧，换个工位继续干活。"],
      shake: ["别晃了，再晃就得喝两罐能量饮料续命了……"],
      correct: ["不错，效率很高，照这进度今晚能准时下班。"],
      wrong: ["考前踩坑好过考场加班，看眼解析就过了。"]
    }
  });

  reg.registerCustomMascot({
    id: "admin-penguin",
    name: "管理员企鹅",
    rarity: "SR",
    secretLocked: false,
    secretHint: "套着毛绒深灰企鹅连体衣、戴金属颈环的终末地管理员…",
    soundMode: "animal_synth",
    synthProfile: "admin",
    tagline: "穿着软绵绵企鹅睡衣的终末地管理员，陪你温暖度过冬夜期末周。",
    plate: "book",
    images: standardImages("admin-penguin"),
    lines: {
      poke: ["管理员企鹅已就位，穿着这身刷题超暖和的！"],
      drag: ["已切换观察点位。"],
      shake: ["哇，企鹅兜帽要晃歪啦，快停手！"],
      correct: ["判定精准，继续推进下一项复习任务！"],
      wrong: ["发现隐患及时修复就好，看看解析再试一次。"]
    }
  });

  reg.registerCustomMascot({
    id: "doro",
    name: "Doro",
    rarity: "S",
    secretLocked: false,
    secretHint: "粉发紫玫瑰蝴蝶结、露出神秘 `:3` 微笑的互联网白团子神兽…",
    soundMode: "animal_synth",
    synthProfile: "doro",
    tagline: "全网顶流抽象萌兽 Doro，带着橘子来帮你把所有期末难题统统创飞！",
    plate: "letter",
    images: standardImages("doro"),
    lines: {
      poke: ["Doro 来啦！橘子分你一半，这题赶紧拿下！"],
      drag: ["Doro 正在空投中 :3"],
      shake: ["呜哇 Doro 旋转起飞啦！放我下来吃橘子！"],
      correct: ["哇哦！Doro 宣布你就是本场最强学霸！"],
      wrong: ["没事没事，Doro 帮你把错题创飞！"]
    }
  });

  reg.registerCustomMascot({
    id: "deepseek-fish",
    name: "大肥鱼",
    rarity: "SSR",
    secretLocked: false,
    secretHint: "深海蓝鲸女仆装、自带深度思考思维链的机灵少女…",
    soundMode: "animal_synth",
    synthProfile: "deepseek",
    tagline: "DeepSeek 动漫形象大肥鱼，陪你理顺每一条解题思维链！",
    plate: "sky",
    images: standardImages("deepseek-fish"),
    lines: {
      poke: ["大肥鱼深度思考完毕！有难题尽管丢过来！"],
      drag: ["鲸鱼游动换位中～"],
      shake: ["哇呀别晃大肥鱼啦，思维链都要晃打结啦！"],
      correct: ["秒解！你的推理速度比大肥鱼还快呢！"],
      wrong: ["小卡壳而已，理顺这一步思维链马上就通！"]
    }
  });

  reg.registerCustomMascot({
    id: "claude-girl",
    name: "Claude",
    rarity: "HIDDEN",
    secretLocked: false,
    secretHint: "橘红长发点缀向日葵星芒、优雅温柔的限定隐藏款伴学伙伴…",
    soundMode: "animal_synth",
    synthProfile: "claude",
    tagline: "【隐藏款】温暖知性的橘发向日葵拟人伙伴，细致耐心陪你拆透每道难题。",
    plate: "sky",
    images: standardImages("claude-girl"),
    lines: {
      poke: ["你好呀，别太紧张，我们把重点一点点梳理清楚吧。"],
      drag: ["我移到这边陪你看题吧。"],
      shake: ["哎呀，向日葵发饰都要晃掉啦，稍微慢一点哦～"],
      correct: ["非常漂亮的理解！这一节你已经牢牢掌握了。"],
      wrong: ["没关系，发现盲区正是复习的意义，我们一起看解析。"]
    }
  });
})();
