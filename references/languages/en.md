<!-- 英语专项：接在 exam-modes/language-grammar.md 之后。 -->
# 英语专项

## 先分清是哪一种课
- **课本期末**：以课文为中心，考课文词汇、句型、翻译和短文理解。句子换情境，考点扣住单元。
- **四六级、考研、雅思等**：以能力为中心，按样卷题型练，每篇短文带一组题。样卷与下面不一致时听样卷的。
- **语法或写作课**：以改错、改写、造句为主。

我没说是哪种，就从资料判断，并在 `material_notes` 写明。

## 主题怎么分
词汇与搭配、动词（时态、语态、非谓语、虚拟）、句子结构（从句、倒装、长难句）、阅读、翻译与写作。只取资料涉及的，不要凑齐。

## 中国学生真实会犯的错

| 错在哪 | 错误 | 正确 | 当时的想法 |
| :--- | :--- | :--- | :--- |
| 连词重复 | Although he was tired, but he went on. | Although he was tired, he went on. | 照搬「虽然……但是」 |
| 句子不完整 | There are many people like it. | There are many people who like it. | 一句里放了两个谓语 |
| 动词用法 | She suggested me to go. | She suggested that I go. | 套用 ask sb. to do |
| 多余介词 | We discussed about it. | We discussed it. | 从「讨论关于」直译 |
| 搭配 | The price is expensive. | The price is high. | 「价格贵」直译 |
| 副词位置 | I very like it. | I like it very much. | 照中文语序 |
| 不可数 | many informations | much information | 当成能数的名词 |
| 时态 | I have seen him yesterday. | I saw him yesterday. | 见到「过」就用完成时 |
| 悬垂结构 | Walking home, the rain began. | Walking home, I got caught in the rain. | 没检查两边是不是同一个主语 |
| 主谓一致 | The number of students are rising. | The number of students is rising. | 跟着最近的名词走 |

## 出题时的硬规定
- **生词连搭配一起记**：`glossary` 写「词性＋中文＋常用搭配＋易错」，如 `suggest`：v. 建议；suggest doing / that sb. (should) do；不说 suggest sb. to do。
- **词汇题考用法**，不考孤立的中文意思。选词填空的备选词要有词性干扰和近义干扰。
- **阅读题**：先写或选好短文，放进 `passages`。每题 `steps` 第一步写出依据的原文句子。错误选项用这几种来源，并在 `option_notes` 写明：偷换概念、把局部说成全部、原文没提、因果颠倒、把否定当肯定。
- **长难句**：`steps` 先找主句主谓，再逐层拆修饰，最后给通顺的中文。
- **翻译题**：`rubric` 分别列句子结构、关键搭配、时态，不要求与参考译文一致。
- **写作**：按样卷要求写成 `short`，`rubric` 列「切题、结构、语言准确、衔接」对应到本题的具体要求，不给可以硬背的万能句。
- 英式和美式拼写、缩写与全写（don't / do not）都算对，放进 `accepted_answers`。
- 用我资料里的短文要注明出处；自己写的标「自编」，不要冒充真题，也不要编造年份。

## 完整示例
只示范写法，题量是缩减过的。

```json
{
  "course_title": "大学英语 · 阅读与表达",
  "language": "en",
  "subject_mode": "humanities",
  "exam_modes": ["language-grammar"],
  "material_notes": "样题规格：一篇 70 词左右的短文带阅读、词形、改写、翻译各一题；短文为自编",
  "focus_audit": [
    {"point": "从短文找依据，再用自己的句子表达", "status": "verified", "evidence": "第 3 单元课后题、期末样卷第 3 部分", "note": "两处题型相同"}
  ],
  "passages": [
    {
      "id": "P1",
      "title": "Friday Lunches",
      "text": "When Lin Yue moved to a new city, she set herself one rule: have lunch with a different colleague every Friday. At first the meetings felt awkward, and twice she almost cancelled. After three months, however, she knew how each department worked and had found two people who were willing to check her reports. \"The lunches did not make me popular,\" she says. \"They made it easier to ask for help.\""
    }
  ],
  "knowledge_system": {
    "summary": "读懂和会用是一件事的两面：先==从原文找到依据==，再把里面的词和句型变成自己的话。",
    "table": {
      "columns": ["中文意思", "英语怎么搭", "容易写成"],
      "rows": [["让……更容易", "make it easier to do", "!!make easier to do!!"], ["不仅……还", "Not only did she …", "!!Not only she did …!!"]]
    },
    "map": {
      "nodes": [
        {"id": "N1", "label": "词形变化", "group": "词形", "topic_id": "T01"},
        {"id": "N2", "label": "make it + 形容词 + to do", "group": "句子", "topic_id": "T01"},
        {"id": "N3", "label": "not only 倒装", "group": "句子", "topic_id": "T01"},
        {"id": "N4", "label": "用自己的话转述短文", "group": "使用", "topic_id": "T01"}
      ],
      "edges": [
        {"from": "N1", "to": "N2", "label": "提供形容词给"},
        {"from": "N2", "to": "N4", "label": "用来"},
        {"from": "N3", "to": "N4", "label": "用来强调并列，帮助"}
      ]
    }
  },
  "glossary": [
    {"term": "awkward", "meaning": "adj. 尴尬的、别扭的；feel awkward；an awkward silence"},
    {"term": "形式宾语", "meaning": "真正的宾语太长时，用 it 先占住位置，真宾语放到后面"}
  ],
  "study_segments": [
    {
      "title": "it 先占位",
      "topic_id": "T01",
      "points": [
        {
          "text": "make 后面真正的宾语是一整件事时，==先放 it==，再写形容词和 to do，这叫 [[形式宾语]]。!!漏掉 it 就错了!!",
          "basic": "make / find / think + it + 形容词 + (for sb.) + to do",
          "teaching_examples": [
            {"prompt": "地图让找路更容易。The map makes ___ to find the way.", "answer": "it easier", "explanation": "宾语是 to find the way 这件事，所以要用 it 占位"},
            {"prompt": "地图让旅行更容易。The map makes ___.", "answer": "travel easier", "explanation": "对比：宾语就是 travel 一个词，不需要 it"}
          ]
        }
      ]
    }
  ],
  "topics": [
    {
      "id": "T01",
      "title": "读懂短文并换成自己的话",
      "weight": 92,
      "brief": "==找依据 → 认结构 → 自己写==",
      "core_points": ["每个答案都能在原文指出一句依据", "make it easier to do 中的 it 不能省"],
      "acceptance_criteria": ["能指出每道阅读题依据的原句", "能用 make it … to do 说一件自己的事"],
      "pitfalls": "凭印象选，把原文否定的内容当成肯定",
      "teach_starter": "This app makes easier to learn words. 我这句哪里不对？"
    }
  ],
  "questions": [
    {
      "id": "T01-Q01",
      "topic_id": "T01",
      "passage_id": "P1",
      "type": "choice",
      "level": 1,
      "stem": "What did the lunches mainly change for Lin Yue?",
      "options": ["A. She became popular with her colleagues.", "B. She could ask for help more easily.", "C. She was moved to a new department.", "D. She no longer wrote reports herself."],
      "answer": "B",
      "option_notes": {
        "A": "把原文否定的说法 did not make me popular 当成了肯定",
        "C": "看到 department 就联想到调岗，原文只说她了解了各部门怎么运作",
        "D": "把「有人愿意帮忙检查报告」读成了「不用自己写」"
      },
      "hint": "看她自己最后说的两句话",
      "steps": ["依据：They made it easier to ask for help.", "easier 对应 more easily", "再回原文排除其余说法"],
      "explanation": "题目问主要变化，答案在她的总结里，不在经过里",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q02",
      "topic_id": "T01",
      "passage_id": "P1",
      "type": "fill",
      "level": 1,
      "stem": "用括号中单词的适当形式填空：\nShe almost cancelled twice because the first lunches made her feel ____. (comfort)",
      "answer": "uncomfortable",
      "hint": "feel 后面要什么词性？句子的意思是好还是坏？",
      "steps": ["feel 后接形容词", "差点取消，说明感受不好", "加否定前缀 un-"],
      "explanation": "词形题要同时看词性和句意，只变词性会得到相反的意思",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q03",
      "topic_id": "T01",
      "type": "pattern",
      "level": 2,
      "stem": "以 Not only 开头改写：\nShe not only knew every department but also had two helpful colleagues.",
      "answer": "Not only did she know every department, but she also had two helpful colleagues.",
      "accepted_answers": ["Not only did she know every department, but also she had two helpful colleagues."],
      "hint": "否定词放到句首，后面的语序会怎样？",
      "steps": ["not only 提到句首，第一个分句部分倒装", "过去时借助动词 did", "did 后面用动词原形"],
      "explanation": "只有 not only 所在的分句倒装，but 后面保持正常语序",
      "source": {"from": "自编", "checked": true}
    },
    {
      "id": "T01-Q04",
      "topic_id": "T01",
      "type": "short",
      "level": 3,
      "stem": "译成英语：她的建议让我更容易作出决定。",
      "answer": "Her advice made it easier for me to make a decision.",
      "rubric": ["用 made it easier … to do，it 没有漏", "advice 不可数，没有写成 advices", "make a decision 或 decide 用法正确"],
      "hint": "「作出决定」是一件事，放在 made 后面会太长，怎么办？",
      "steps": ["主语 her advice，不可数", "先用 it 占位", "for me 说明是谁更容易"],
      "explanation": "把短文里的句型换到自己的情境里",
      "source": {"from": "自编", "checked": true}
    }
  ],
  "final_questions": [
    {
      "id": "F01",
      "topic_id": "T01",
      "passage_id": "P1",
      "type": "short",
      "level": 3,
      "stem": "In one or two sentences, explain why Lin Yue kept the Friday rule. Use your own words.",
      "answer": "Meeting colleagues regularly made it easier for her to get help, even though it felt uncomfortable at first.",
      "rubric": ["说出了好处：更容易得到帮助，或更了解同事和部门", "没有照抄原文整句", "时态和主谓一致正确"],
      "hint": "先用中文说一句原因，再换成你有把握的句型",
      "steps": ["从最后两句找到好处", "用自己的句型重新表达", "检查时态和主谓一致"],
      "explanation": "既要读懂原因，又要能换一种说法写出来",
      "source": {"from": "自编", "checked": true}
    }
  ]
}
```
