<!-- 德语专项：接在 exam-modes/language-grammar.md 之后。 -->
# 德语专项

## 主题怎么分
德语的规则一环扣一环，导图和学习顺序都照这条链走：
- **名词组**：词性 → 格（谁要求的：动词、介词还是位置）→ 冠词 → 形容词词尾
- **动词组**：现在时变位 → 情态动词与可分动词 → 完成时（haben / sein）→ 过去时 → 被动 → 虚拟式
- **句子框架**：主句动词第二位 → 框形结构 → 从句动词在末尾 → 定语从句 → 不定式

常见分级，只用来控制难度，以我的教材为准：A1 现在时、第一第四格；A2 第三格、完成时、weil / dass 从句；B1 形容词词尾、定语从句、第二虚拟式、被动；B2 及以上 第二格介词、名词化、扩展定语。

## 中国学生真实会犯的错
从这里挑和本课有关的，出错误选项和改错题：

| 错在哪 | 错误 | 正确 | 当时的想法 |
| :--- | :--- | :--- | :--- |
| 主句语序 | Gestern ich war krank. | Gestern war ich krank. | 按中文「昨天我……」直接排 |
| 从句语序 | …, weil ich bin müde. | …, weil ich müde bin. | 把从句当主句 |
| 漏冠词 | Ich habe Auto. | Ich habe ein Auto. | 中文没有冠词 |
| 动静不分 | Das Bild hängt an die Wand. | Das Bild hängt an der Wand. | 只记了 an 加第四格，没看动词是状态 |
| 助动词 | Ich habe nach Berlin gefahren. | Ich bin nach Berlin gefahren. | 完成时一律用 haben |
| 可分动词 | Ich aufstehe um sieben. | Ich stehe um sieben auf. | 当成一个不能拆的词 |
| 固定介词 | Ich warte dich. | Ich warte auf dich. | 中文「等你」不用介词 |
| 否定 | Ich habe nicht Zeit. | Ich habe keine Zeit. | 「没有」一律用 nicht |
| 形容词词尾 | mit dem gutem Wein | mit dem guten Wein | 冠词已标出格，词尾又标了一遍 |
| 无冠词词尾 | bei guten Wetter | bei gutem Wetter | 以为形容词词尾总是 -en |
| alle 与 viele | alle neue Bücher | alle neuen Bücher | 把 alle 当成 viele |
| nachdem 时态 | Nachdem er aß, ging er. | Nachdem er gegessen hatte, ging er. | 两件事都是过去，就都用过去时 |
| zu 的位置 | Ich hoffe, dich zu wiedersehen. | Ich hoffe, dich wiederzusehen. | zu 一律放在动词前面 |
| dass 改不定式 | Ich hoffe, bald zu kommen.（想说「你来」） | Ich hoffe, dass du bald kommst. | 没比较两个主语 |
| 时间连词 | Wenn ich Kind war, … | Als ich Kind war, … | 「当……时」只对应 wenn |
| 英语干扰 | Ich will Arzt bekommen. | Ich will Arzt werden. | 把 bekommen 当成 become |

## 出题时的硬规定
- 名词一律连冠词和复数：`der Termin, -e`。动词给三个形式：`gehen – ging – ist gegangen`；可分动词标出来：`auf|stehen`；要固定介词的写全：`warten auf + 第四格`。
- 填词尾时，`ein` 后面不加词尾也是考点（ein kurzer Bericht），这个空的答案写 `-`，不要删掉它。
- 考格的题，`steps` 固定三步：**谁决定格（动词 / 介词 / 动静）→ 名词是什么词性 → 查出词尾**。错误选项分别对应这三步里各错一步。
- 冠词空格要给出词性线索，如括号里写 `(der Tisch)`，除非本题考的就是词性。
- 分清 `sie / Sie`、`das / dass`、`schon / schön`、`konnte / könnte`。这些是考点，不是笔误。
- 整句题常有两种正确语序：主语开头和状语开头。都放进 `accepted_answers`。
- 用 ä ö ü ß，不写 ae oe ue ss。我作答时打不出来，写成 ae oe ue ss 小窗会算对，不用另外列出。

## 句子写完逐句检查
主句变位动词在第二位；从句变位动词在末尾；冠词、形容词词尾与格一致；haben / sein 用对；可分前缀在句末；时间、原因、方式、地点的先后读起来自然。

## 完整示例
只示范写法，题量是缩减过的。

```json
{
  "course_title": "大学德语 A2 · 方位介词",
  "language": "de",
  "subject_mode": "humanities",
  "exam_modes": ["language-grammar"],
  "material_notes": "样题规格：8～12 词的生活句，括号给名词，一题只考一个格；示例句均为自编",
  "focus_audit": [
    {"point": "方位介词接第三格还是第四格", "status": "verified", "evidence": "第 6 课练习 3、期中卷第 2 大题", "note": "两处都考，先练"}
  ],
  "knowledge_system": {
    "summary": "德语用格来交代名词在句子里的角色。方位介词后面用哪个格，看的是==东西正在过去，还是已经在那里==。",
    "table": {
      "columns": ["词性", "过去（第四格）", "在那里（第三格）"],
      "rows": [
        ["der Tisch", "auf ==den== Tisch", "auf ==dem== Tisch"],
        ["das Regal", "in ==das== Regal（ins）", "in ==dem== Regal（im）"],
        ["die Wand", "an ==die== Wand", "an ==der== Wand"]
      ]
    },
    "map": {
      "nodes": [
        {"id": "N1", "label": "名词词性", "group": "词形", "topic_id": "T01"},
        {"id": "N2", "label": "动作还是状态", "group": "句子", "topic_id": "T01"},
        {"id": "N3", "label": "方位介词后的格", "group": "句子", "topic_id": "T01"},
        {"id": "N4", "label": "说清东西放在哪", "group": "使用", "topic_id": "T01"}
      ],
      "edges": [
        {"from": "N2", "to": "N3", "label": "决定"},
        {"from": "N1", "to": "N3", "label": "提供词尾给"},
        {"from": "N3", "to": "N4", "label": "用来"}
      ]
    }
  },
  "glossary": [
    {"term": "方位介词", "meaning": "in、an、auf、über、unter、vor、hinter、neben、zwischen 九个，教材也叫「静三动四」介词"},
    {"term": "stellen", "meaning": "竖着放：stellen – stellte – hat gestellt；etwas auf den Tisch stellen 把某物放到桌上"},
    {"term": "Regal", "meaning": "das Regal, -e 架子；im Regal stehen 立在架子上"}
  ],
  "study_segments": [
    {
      "title": "方位介词：过去还是在那里",
      "topic_id": "T01",
      "points": [
        {
          "text": "看到 [[方位介词]]，==先看动词==：把东西放过去用第四格，已经在那里用第三格。!!中文都说「在桌子上」，不能靠翻译判断!!",
          "basic": "放过去：stellen、legen、hängen、setzen → 第四格；在那里：stehen、liegen、hängen、sitzen → 第三格",
          "teaching_examples": [
            {"prompt": "Ich hänge das Bild an ___ Wand. (die Wand)", "answer": "die", "explanation": "我正把画挂上去，有方向，用第四格"},
            {"prompt": "Das Bild hängt an ___ Wand. (die Wand)", "answer": "der", "explanation": "只换了说法：画已经在墙上，是状态，用第三格"}
          ]
        }
      ]
    }
  ],
  "topics": [
    {
      "id": "T01",
      "title": "说清东西放到哪、在哪里",
      "weight": 92,
      "brief": "==看动词 → 定格 → 查词尾==",
      "key_formula": "过去 → 第四格；在那里 → 第三格",
      "core_points": ["九个方位介词后面两种格都可能出现", "stellen / stehen、legen / liegen 成对记"],
      "acceptance_criteria": ["能说出 auf den Tisch 和 auf dem Tisch 差在哪", "能用 in 造两句只差一个格的句子"],
      "pitfalls": "看到中文「在……上」就用第三格",
      "teach_starter": "Ich stelle die Flasche auf dem Tisch. 我这句哪里不对？为什么？"
    }
  ],
  "questions": [
    {
      "id": "T01-Q01",
      "topic_id": "T01",
      "type": "choice",
      "level": 1,
      "stem": "Ich stelle die Flasche ____ Tisch.",
      "options": ["A. auf dem", "B. auf den", "C. auf das", "D. auf der"],
      "answer": "B",
      "option_notes": {
        "A": "看到中文「在桌子上」就用了第三格，没注意 stellen 是把东西放过去",
        "C": "格判断对了，但把 Tisch 记成了中性",
        "D": "直接搬了词典里的 der Tisch，忘了要变格"
      },
      "hint": "先看动词：瓶子是正被放过去，还是已经在那里？",
      "steps": ["stellen 表示放过去，有方向", "方位介词 auf 因此接第四格", "Tisch 是阳性，第四格冠词是 den"],
      "explanation": "同一个 auf，换成 stehen 就要用第三格",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q02",
      "topic_id": "T01",
      "type": "fill",
      "level": 1,
      "stem": "Dein Handy liegt unter ____ Sofa. (das Sofa)",
      "answer": "dem",
      "hint": "liegen 说的是动作还是状态？",
      "steps": ["liegen 表示已经在那里", "unter 接第三格", "中性第三格冠词与阳性相同"],
      "explanation": "liegen 与 legen 只差一点，格却不同",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q03",
      "topic_id": "T01",
      "type": "pattern",
      "level": 2,
      "stem": "用括号里的动词改写，说明现在书在哪里：\nEr hat das Buch ins Regal gestellt. (stehen)",
      "answer": "Das Buch steht im Regal.",
      "accepted_answers": ["Das Buch steht jetzt im Regal.", "Jetzt steht das Buch im Regal.", "Das Buch steht in dem Regal."],
      "hint": "主语要换成被放的那样东西",
      "steps": ["动作的结果是一个状态", "stehen 不带宾语，书变成主语", "状态用第三格：in dem 合成 im"],
      "explanation": "从「放过去」改成「在那里」，动词、主语和格一起变",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q04",
      "topic_id": "T01",
      "type": "pattern",
      "level": 2,
      "stem": "句中有一处错误，写出改正后的完整句子：\nGestern ich habe den Schlüssel auf den Tisch gelegt.",
      "answer": "Gestern habe ich den Schlüssel auf den Tisch gelegt.",
      "accepted_answers": ["Ich habe gestern den Schlüssel auf den Tisch gelegt."],
      "hint": "数一数，变位动词在第几位？",
      "steps": ["gestern 占了第一位", "变位动词 habe 必须在第二位", "主语 ich 退到 habe 后面"],
      "explanation": "格没有错，错的是语序：句首放了时间，主语就要后退",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q05",
      "topic_id": "T01",
      "type": "short",
      "level": 3,
      "stem": "译成德语（两句）：她把手机放进包里。现在手机在包里。\n（stecken；die Tasche）",
      "answer": "Sie steckt das Handy in die Tasche. Jetzt ist das Handy in der Tasche.",
      "rubric": ["第一句 in die Tasche：放进去，用第四格", "第二句 in der Tasche：已经在里面，用第三格", "第二句以 jetzt 开头时，动词仍在第二位"],
      "hint": "两句的介词相同，先想想格一不一样",
      "steps": ["第一句是动作，有方向", "第二句是状态", "检查两句的动词位置"],
      "explanation": "同一个地点，动作和状态用不同的格",
      "source": {"from": "自编", "checked": true}
    }
  ],
  "final_questions": [
    {
      "id": "F01",
      "topic_id": "T01",
      "type": "pattern",
      "level": 3,
      "stem": "用 weil 连成一句：\nIch suche meine Brille. Sie liegt nicht auf dem Schreibtisch.",
      "answer": "Ich suche meine Brille, weil sie nicht auf dem Schreibtisch liegt.",
      "accepted_answers": ["Weil meine Brille nicht auf dem Schreibtisch liegt, suche ich sie.", "Weil sie nicht auf dem Schreibtisch liegt, suche ich meine Brille."],
      "hint": "weil 后面，变位动词要放到哪里？",
      "steps": ["weil 引导从句", "从句的变位动词 liegt 移到末尾", "liegen 是状态，保留第三格 dem"],
      "explanation": "同时用到从句语序和方位介词的格",
      "source": {"from": "自编", "checked": true}
    }
  ]
}
```
