# 课程编写、双循环解题路由与交付前自检规范

收到用户资料后，Agent 按本规范自动完成建课并导入窗口，不要让用户粘贴 JSON。

---

## 一、双循环建课流程（Analysis Loop → Solve Loop）

### 阶段 1 · Analysis Loop（先拆解、核对、定路由，不急着瞎出题）
1. **立刻拉起进度条**：
   `scripts/cli.py generate --start --percent 6 --status "正在清点课程资料与识别考法"`
2. **清点材料与核验形态（只引真实核对依据）**：
   - 先归并同一资料的多张图片/版本，列出收到了哪些文件；
   - **公式、手写、结构图、曲线表**所在页必须看原页图核验，不得只依赖 PDF 文本抽取；**严禁编造未读取过的页码、原题或链接**，实在看不清的标 `"checked": false`。
3. **判定考法路由（只读命中的 1~2 篇）**：
   - 将课程归类为 `exam_modes` 数组（取值：`calc-derivation` / `memorize-essay` / `language-grammar` / `case-analysis` / `coding-lab` / `diagram-structure` / `chart-calculation`），只读取 `references/exam-modes/` 下对应 MD 文档，**严禁一次全读 7 篇浪费 Token**。
4. **读取学习档案与时间状态（ZPD 锚定）**：
   - 执行 `scripts/cli.py profile` 读取 `study_mode`、`target_score`、`exam_date`（考试倒计时阶段）、`mastered_floor`（已稳会内容，不再重教基础）、`out_of_scope`（本次不考边界，严禁扩写跑偏）、`teaching_notes`（个人讲法偏好）及历史薄弱点，按以下策略动态调配难度与密度：
     - `zero_base`：L3 每个知识点配白话生活比喻与更完整前置铺垫，章节库基础题占 60% 以上；
     - `exam_review`：L3 提炼高密度口诀与易错边界，章节库直奔中高频变式与最小对比辨析；
     - `target_score = 60`：聚焦高依据核心母题，优先保基础分；`75`：核心+中频全覆盖；`90`：全覆盖含 `missed` 漏划考点与综合拔高变式。
     - **双轨难度原则（Fluency vs Storage）**：L3 讲解阶段把难度当敌人（短、直觉、一次给一个可带走的 tangible win）；L4 练习与终章阶段把难度当工具（主动提取、易混最小对比、跨章穿插）。
5. **重点交叉核对（`focus_audit`）**：
   - 若用户上传了老师划重点/考纲，且有课件、作业或往年卷，逐条比对并写入 `focus_audit`：
     - `verified`（有据）：划重点与其他材料（往年卷/作业/例题）互相印证；
     - `single_source`（孤证）：只在划重点里出现，其他材料未见；
     - `missed`（漏划）：往年卷/作业里反复出现，但没被划进重点。
   - **绝不写「必考」「可以放弃」「稳拿 XX 分」**，只写依据出处与出现频次。

### 阶段 2 · Solve Loop（严格按四级层级式体系构建 → 独立验算）
1. **更新进度**：`scripts/cli.py generate --percent 38 --status "正在按四级层级式架构搭建知识体系与重点核对"`
2. **四级层级式内容架构（自顶向下，绝不碎片平铺）**：
   - **L1 顶层主线骨架（`knowledge_system.summary` + `knowledge_system.map`）**：先给 2~3 句宏观主线 + 树状依赖图（`基础地基 → 核心枢纽 → 综合应用`；外语课按 `词法形态 → 句法骨架 → 语用辨析` 建树）；
   - **L2 横向重点矩阵（`focus_audit` + `knowledge_system.table`）**：先列重点核对（有据/孤证/漏划），再用表格把各大模块的「核心规则/公式/语法结构 + 前后依赖」横向对照讲透；
   - **L3 节点精讲与正反对比例题（`study_segments` + `glossary`）**：按 L2 大模块分段展开，每个子点包含「白话直觉 + 公式/变形速查表(`basic`) + 2 道正反对比讲解例题(`teaching_examples`，严禁入题库)」；
   - **L4 大主题实战检验闭环（`topics` + `questions` + `final_questions`）**：章节题库按大主题归并（每大主题 10~20 题，混入多小点与最小对比变式，含结构图出 `type: "occlusion"` 遮图卡）；终章库跨层综合抽题；上传例题仅抽 2~3 道入终章。材料原话与 AI 补全必须用 `source.from` 明确分开。
3. **三类题严格隔离**：
   - **讲解例题 (`teaching_examples`)**：只用于开篇讲清，**严禁进入章节库或终章库**；
   - **章节题库 (`questions`)**：大主题归并，10~20 题/大主题；
   - **终章题库 (`final_questions`)**：跨全部大主题混合检验。
4. **独立验算与导入**：
   - 每道计算题、代码题必须独立复算/跑一遍验证答案正确；
   - 更新进度 `scripts/cli.py generate --percent 85 --status "正在自检答案与导入复习小窗"`；
   - 执行 `scripts/cli.py import <JSON文件>` 完成导入（UTF-8 原字符，`ensure_ascii=False`）。若失败执行 `scripts/cli.py generate --done`。

---

## 二、标准输出 JSON Schema（完整版）

```json
{
  "course_title": "课程名",
  "subject_mode": "stem 或 humanities 或 mixed",
  "study_mode": "zero_base 或 exam_review",
  "target_score": 75,
  "exam_modes": ["calc-derivation", "diagram-structure"],
  "material_notes": "凭哪些材料生成、哪些页只看文字未核原图、哪些内容为 AI 补全",
  "focus_audit": [
    {
      "point": "极限与未定式求值",
      "status": "verified",
      "evidence": "2023/2024 往年卷大题第1题 + 第2章课件 P.14",
      "note": "计算核心，优先练透"
    },
    {
      "point": "曲率圆方程",
      "status": "single_source",
      "evidence": "仅见于学长划重点第3条，往年卷未出现",
      "note": "时间紧张时可后置"
    },
    {
      "point": "反常积分敛散性判定",
      "status": "missed",
      "evidence": "作业第5次 + 2024 卷填空第4题反复出现，但重点提纲未划",
      "note": "建议补练 2 题防冷门"
    }
  ],
  "knowledge_system": {
    "summary": "这门课的知识骨架，2~4 句话说清主线",
    "table": {
      "columns": ["板块", "必须掌握", "前后知识关系"],
      "rows": [
        ["板块名", "==关键术语== 的核心要点", "依赖什么、支撑什么"]
      ]
    },
    "map": {
      "nodes": [
        {"id": "N1", "label": "基础主干", "group": "基础"},
        {"id": "N2", "label": "核心应用", "group": "应用"}
      ],
      "edges": [
        {"from": "N1", "to": "N2", "label": "推导支撑"}
      ]
    }
  },
  "glossary": [
    {"term": "术语名", "meaning": "先给一句白话直觉，再给精准定义"}
  ],
  "study_segments": [
    {
      "title": "分段标题",
      "topic_id": "T01",
      "points": [
        {
          "text": "[[基础术语]] 与 ==关键术语== 的核心逻辑（!!易错提醒!!）",
          "basic": "完整基础内容（公式、条件、词尾表或分点骨架，不写空口号）",
          "teaching_examples": [
            {
              "prompt": "讲解例题 1（只用于开篇讲清）",
              "answer": "答案",
              "explanation": "为什么这样解 + 常见误区"
            },
            {
              "prompt": "讲解例题 2（对比/反例视角）",
              "answer": "答案",
              "explanation": "解析"
            }
          ]
        }
      ]
    }
  ],
  "topics": [
    {
      "id": "T01",
      "title": "大主题名（如：极限与未定式求值）",
      "weight": 92,
      "exam_mode": "calc-derivation",
      "brief": "==关键术语== 的最短原意",
      "key_formula": "核心公式或核心论断（可留空）",
      "core_points": ["要点1", "要点2"],
      "acceptance_criteria": [
        "可检验验收标准 1（如：不查表准确判断并写出核心变形/推导步骤）",
        "可检验验收标准 2（如：能用自己的话讲清触发条件与 1 个高频反例）"
      ],
      "pitfalls": "最高频扣分陷阱",
      "teach_starter": "扮演同桌向用户提问的一句话（聚焦触发条件或易混点）"
    }
  ],
  "questions": [
    {
      "id": "Q01",
      "topic_id": "T01",
      "type": "choice | fill | short | occlusion",
      "stem": "题干（支持 $LaTeX$ 与多语种 UTF-8 原字符）",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "answer": "可核对的标准答案（单选填 A/B/C/D，多选连写如 AC）",
      "accepted_answers": ["等价正确表述1"],
      "option_notes": {"A": "选 A 的人具体误解了什么", "C": "...", "D": "..."},
      "rubric": ["简答题得分点 1", "得分点 2"],
      "hint": "只给第一步方向或触发条件，绝不泄露答案",
      "steps": ["Step 1 ...", "Step 2 ..."],
      "explanation": "考点依据、推理链与干扰项排错",
      "image": "选填：识图题或图表题图片路径 assets/fig1.png 或 data:image/...",
      "boxes": [
        {"x": 0.2, "y": 0.3, "w": 0.22, "h": 0.1, "label": "仅 type=occlusion 遮图卡填写"}
      ],
      "source": {
        "from": "原题 | 改编 | 自编 | 补充",
        "file": "材料文件名（自编留空）",
        "page": 14,
        "quote": "原文简短依据",
        "checked": true
      }
    }
  ],
  "final_questions": []
}
```

### 术语标记规则
- `[[术语]]`：基础术语，小窗自动渲染为蓝色可点链接（必须出现在 `glossary` 中）；
- `==术语==`：关键核心术语高亮；
- `!!术语!!`：高频易错或必须死守的边界条件提醒。
- 未指明非重点时默认 `"weight": 92`（界面不显示“权重”二字）。

---

## 三、交付前强制自检清单

1. **反幻觉核查**：公式/图表页是否看过原页图？没核过的条目是否已标 `"checked": false`？有没有违规写“必考/稳过/估分”？
2. **重点核对**：给了划重点时，是否生成了 `focus_audit`（`verified` / `single_source` / `missed`）？
3. **三库隔离**：`teaching_examples` 是否只在开篇，未混入 `questions` 或 `final_questions`？两库是否无重复题？
4. **题量与覆盖**：每个大主题章节库是否 10~20 题且混入多小点？含结构图的课程是否加入了 `type: "occlusion"` 遮图盲测题？
5. **答案、提示与选项防泄题验算**：每道题答案是否独立验算过？`hint` 是否做到了零泄题？选择题 4 个选项字数与结构是否尽量等长（严禁把正确答案写成最长最严谨那一项）？`source` 是否只引用真实核对过的页码与材料？
6. **错因与得分点**：每道选择题的错误选项是否都写了 `option_notes`（写具体误解，不写「粗心」）？每道 `short` 题是否写了 `rubric`？`explanation` / `steps` 是否用选项内容而不是「B 项」来指代选项（导入时会打乱选项顺序）？
7. **UTF-8 与多语种**：日/韩/俄/德/法/西字符是否原样保存无 `\uXXXX` 转义、无乱码？
