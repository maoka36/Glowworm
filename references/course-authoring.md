# 课程编写、双循环解题路由与交付前自检规范

收到用户资料后，Agent 按本规范自动完成建课并导入窗口，不要让用户粘贴 JSON。

> 本文件只讲**流程与命令**。出题标准、JSON 格式和完整示例都在 [bootstrap-prompt.md](bootstrap-prompt.md)，动笔前必须读完；两处冲突时以它为准。

---

## 一、双循环建课流程（Analysis Loop → Solve Loop）

### 阶段 1 · Analysis Loop（先拆解、核对、定路由，不急着瞎出题）
1. **立刻拉起进度条**：
   `scripts/cli.py generate --start --percent 6 --status "正在清点课程资料与识别考法"`
2. **清点材料与核验形态（只引真实核对依据）**：
   - 先归并同一资料的多张图片/版本，列出收到了哪些文件；
   - **公式、手写、结构图、曲线表**所在页必须看原页图核验，不得只依赖 PDF 文本抽取；**严禁编造未读取过的页码、原题或链接**，实在看不清的标 `"checked": false`。
3. **判定考法路由（只读命中的 1~2 篇）**：
   - 将课程归类为 `exam_modes` 数组（取值：`calc-derivation` / `memorize-essay` / `language-grammar` / `case-analysis` / `coding-lab` / `diagram-structure` / `chart-calculation`），只读取 `references/exam-modes/` 下对应 MD 文档，**严禁一次全读 7 篇浪费 Token**。外语课必须填顶层 `language`；德语、英语另读 `references/languages/de.md` 或 `en.md`。用户给了样题时，先归纳规格再仿写。
4. **读取学习档案与时间状态（ZPD 锚定）**：
   - 执行 `scripts/cli.py profile` 读取 `study_mode`、`target_score`、`exam_date`（考试倒计时阶段）、`mastered_floor`（已稳会内容，不再重教基础）、`out_of_scope`（本次不考边界，严禁扩写跑偏）、`teaching_notes`（个人讲法偏好）及历史薄弱点，按以下策略动态调配难度与密度：
     - `zero_base`：L3 每个知识点配白话生活比喻与更完整前置铺垫，章节库基础题占 60% 以上；
     - `exam_review`：L3 提炼高密度口诀与易错边界，章节库直奔中高频变式与最小对比辨析；
     - `target_score`：难度比例按 bootstrap-prompt 的目标分数表出题，每题标 `level`。小窗据此安排必做题：60 分时综合题选做；75 分全做；90 分每节只留 2 道基础题。改目标分数立即生效，不用重新建课。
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
   - **L4 大主题实战检验闭环（`topics` + `questions` + `final_questions`）**：章节题库按大主题归并（每大主题 10~20 题，混入多小点与最小对比变式，含结构图出 `type: "occlusion"` 遮图卡）；终章库跨层综合抽题；课件里的例题仅抽 2~3 道入终章；老师划为重点的练习题按提示词的「原题」规则收进章节库。材料原话与 AI 补全必须用 `source.from` 明确分开。
3. **三类题严格隔离**：
   - **讲解例题 (`teaching_examples`)**：只用于开篇讲清，**严禁进入章节库或终章库**；
   - **章节题库 (`questions`)**：大主题归并，10~20 题/大主题；
   - **终章题库 (`final_questions`)**：跨全部大主题混合检验。
4. **分段写文件，避免一次写太长被截断**（放在本技能的 `courses/.draft/`，这样中途断了、换对话或隔天再来，`cli.py continue` 能找到草稿接着写）：
   - `00_skeleton.json`：除两个题库外的全部字段；
   - `T01.json`、`T02.json` …：每个大主题一个文件，内容为 `{"questions": [...]}`；
   - `99_final.json`：`{"final_questions": [...]}`。
   - 每写完一个主题就更新一次进度，让用户看到在推进。
5. **盲做复核**：遮住答案把每道题重新解一遍；计算题和代码题写一段程序验算。结果不一致就改题，不要改到「看起来说得通」为止。
6. **质检 → 返工 → 再质检**：
   - 执行 `scripts/cli.py check 00_skeleton.json T01.json T02.json 99_final.json`（不需要启动服务）；
   - `errors` 必须全部改完，否则 `import` 会拒绝导入；
   - `warnings` 逐条处理。因资料不足而保留的（如题量不够），导入后要告诉用户；
   - 质检只查格式和常见写法问题，**查不出答案对错**，不能代替第 5 步。
7. **导入**：`scripts/cli.py generate --percent 85 --status "正在导入复习小窗"`，再执行 `scripts/cli.py import <同样的文件列表>`（UTF-8 原字符，`ensure_ascii=False`）。放弃时执行 `scripts/cli.py generate --done` 关掉进度条。同名课程重新导入时，内容没变的题保留作答记录和核对结果。
8. **核对答案**（小窗每道题都会显示「已核对 / 未核对 / 有分歧」，只有这一步能标上「已核对」）：
   - `scripts/cli.py verify` 返回最多 30 道题，**不含答案**。只看题目从头做一遍，不要回头翻自己写的 JSON；能用程序验算的就用程序；
   - 把结果写成 `{"题目 id": "重做的答案"}`：选择题写选项字母，多空题用 `|` 连接，简答写要点。执行 `scripts/cli.py verify 答案.json`，由程序比对；
   - 返回的 `disputes` 是对不上的题和简答题。意思相同就再提交 `{"题目 id": {"same": true, "why": "为什么等价"}}`；真有分歧就查清楚，改 JSON 后重新导入，再核对这道题。**不许为了消掉分歧而写 same**；
   - 重复到 `left_after_this` 为 0，再删掉 `courses/.draft/` 里这门课的草稿。拿不准的题保留分歧，并告诉用户去问老师；
   - 「已核对」指 AI 重做后一致，不等于老师给的答案，跟用户说明时不要夸大。

---

## 二、示例之外的可选字段

| 字段 | 位置 | 说明 |
| :--- | :--- | :--- |
| `study_mode` / `target_score` | 顶层 | `zero_base` 或 `exam_review`；60 / 75 / 90 |
| `exam_mode` | `topics[]` | 单个主题的考法，取值同 `exam_modes` |
| `image` | `questions[]` | `assets/fig1.png` 或 `data:image/...` |
| `boxes` | `questions[]` | 仅 `occlusion`：`{"x","y","w","h","label"}`，坐标为 0～1 的比例 |
| `level` | `questions[]` | 1 基础 / 2 变式 / 3 综合；没标的题任何目标都必做 |
| `blanks` | `questions[]` | 仅 `cloze`：`[{"answer","accepted_answers","note"}]`，与题干的 `____` 一一对应；不加词尾写 `-` |
| `source.quote` | `questions[]` | 原文的简短依据 |
| `topic_id` | `map.nodes[]` | 关联大主题后，节点会随掌握度变亮，并可点进该节 |

选择题多选时 `answer` 连写，如 `AC`。未说明非重点时 `weight` 默认 92（界面不显示「权重」二字）。

---

## 三、质检查不出、必须自己确认的事

1. 公式、图表页是否看过原页图？没核过的是否标了 `"checked": false`？
2. `focus_audit` 的三种状态是否真有对应材料？
3. 每道题是否盲做过？答案是否唯一？
4. `option_notes` 写的是不是学生真会有的想法，而不是为凑格式编的？
5. 导图每条线读出来是不是一句真话？
6. 日/韩/俄/德/法/西等字符是否原样保存、没有乱码？
