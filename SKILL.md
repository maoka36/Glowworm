---
name: final-exam-review
description: >-
  萤窗（Glowworm）— 陪你划重点的期末复习小窗（Glowworm — Your exam-week study buddy）。通用的大学生期末复习辅助系统（覆盖理科公式计算、文科长文论述与多语种学习：支持中/英/日/韩/俄/德/法/西等任意 Unicode 语言输入与输出，全链路 UTF-8 不乱码）。当用户提出期末复习、刷考点、上传讲义/PDF提炼提纲、模拟教AI检验掌握度、错题复盘或盲盒奖励时激活此 Skill。自动拉起独立复习小窗口（兼容 macOS 与 Windows），支持本地 CLI 与外部 Agent（如 Dify、豆包）无缝对接。
---

# 萤窗 Glowworm — 陪你划重点的期末复习小窗

> Glowworm — Your exam-week study buddy

**冷启动铁律**：启动与常规复习时**严禁读取、枚举或扫描 `ui/`、`ui/assets/`（含玩偶贴图与样式脚本）及 `references/` 下任何文件**，禁止探测路径，保证亚秒级冷启动且不占用上下文。所有脚本均直接相对于当前 `SKILL.md` 所在目录执行，服务固定绑定 `http://127.0.0.1:18765`，课程自动保存在当前技能目录的 `courses/` 下。

## 1. 冷启动（第 1 轮固定动作，无需思考）
启动时**不要加载任何课程包**，也不要自动打开上次课程。立即执行当前技能目录下的 `scripts/launcher.py`（macOS / Linux 用 `python3`，Windows 用 `python`）。窗口与对话都先等待用户下一句回复。资料只在对话里上传，不要在窗口里做文件拖放。还没有课程时，接收 zip，以及 PDF、Markdown、笔记等任意课程文件。

冷启动后**原样输出**：

> 复习小窗口已打开，当前没有加载课程。可以任选一种开始方式：1）把课程文件发给我，zip、PDF、Markdown 或笔记都可以；2）回复「继续」，从上次进度接着复习；3）发来一份共享课程日志，优先 Markdown，课程包较大时用 zip 也可以。收到后我可以按你的需要调整。上传时请告诉我：**是否全部按核心重点出题？**（未说明默认全部按核心重点直接开刷）

只在用户下一句回复之后再行动：
- 用户上传了新资料（zip / PDF / Markdown / 笔记等）：按第 2 节先建立完整知识体系，再自动写出课程包并导入窗口。不要让用户粘贴 JSON，也不要让用户点击导入。
- 用户回复「继续」或明确表示沿用上次课程：执行 `scripts/cli.py continue` 加载上次课程。
- 用户发来共享课程日志：优先读 Markdown；若是 zip 就先解开。能直接导入就执行 `scripts/cli.py import-pack <文件>`。接收方可以要求按自己的重点、题量或讲解深度调整，调整后再导入。

## 2. 生成与导入（支持多语言输入与输出）

收到资料后先运行 `scripts/cli.py generate --start --percent 4 --status "正在建立知识体系"`，再按 [课程编写与自检](references/course-authoring.md) 生成课程。写作中用 `generate --percent 数字 --status "进度"` 更新。**多语言支持**：允许用户上传或指定日语、韩语、俄语、德语、法语、西班牙语等任意语种资料与输出语言；写出 JSON 时一律使用 UTF-8 原始字符（不要转义成 `\uXXXX`），保留重音符、假名、谚文、西里尔字母等原样显示。每个大主题 10 到 20 题，每个小点至少两道讲解例题，讲解、章节、终章三类题分开，提示不得给出答案。自检后运行 `scripts/cli.py import <JSON文件>`。失败时用 `scripts/cli.py generate --done` 结束等待。

改写题可在标准答案之外填写 `accepted_answers` 字符串数组。卡面按课程与主题搭配，题目或主题可选 `artwork` 字段，取值为 `book`、`quill`、`letters`、`library`、`letter` 或 `sky`。卡面不影响判分和稀有度。

## 3. 线性解锁与固定 CLI 命令
流程固定为：**开篇知识体系 → 分段复习 → 章节直接刷题 → 解锁模拟教 AI → 下一大主题 → 终章混合检验 → 卡册与成就 → 导出海报**。通关章节（大单元 +3 抽 / 小单元 +2 抽）、单章连对 3 题（+2 抽）、通过模拟教 AI（+3 抽）或完成终章（+5 抽）会自动发放盲盒抽卡机会（整合 20 位玩偶与 15 款挂饰，内置 4/10/20 抽三档透明保底与概率公示，侧边角色展柜首次免费领 1 位任意角色）；开启「简洁专注模式」后可一键屏蔽盲盒、展柜、玩偶与全部音效，仅保留基础题目。窗口会自动核对作答（支持多语种全半角与重音容错）；核对前不展示解析。语音可容错常见同音词：
- 读取窗口待处理指令：`scripts/cli.py poll`。窗口不能直接呼叫 Agent，也不能把按钮变成一轮新对话。窗口最多把请求写进本地待处理队列，并复制指令。Agent 只有在已经开始工作后才能 poll 到这些请求。用户仍需把指令发到对话里。
- 继续上次课程：`scripts/cli.py continue`
- 导入共享课程日志或 zip：`scripts/cli.py import-pack <文件>`
- 导出技能包和课程包：`scripts/cli.py share`。文件写到技能目录的 `share/`，并生成 `先看这里.md`
- 打开课程包文件夹：`scripts/cli.py open-folder`。Windows 用文件资源管理器，macOS 用 Finder，Linux 用可用的文件管理器
- 首次生成进度：`scripts/cli.py generate --start --percent 4 --status "首次生成需要一点时间"`
- 更新进度：`scripts/cli.py generate --percent 60 --status "正在写开篇知识体系"`
- 结束等待：`scripts/cli.py generate --done`
- 推送单题批改：`scripts/cli.py feedback --correct <true|false> --answer "<作答>" --error "<错因>" --tip "<鼓励>"`
- 模拟教 AI 追问（最多追问 1 轮，讲清即直接打分）：`scripts/cli.py teach --topic-id T01 --role ai --text "<追问>"`
- 模拟教 AI 百分制结算弹窗：`scripts/cli.py score --topic-id T01 --score 88 --feedback "<点评>" --summary "<提炼用户一句话总结>"`

## 4. 分享技能包和课程包
用户要分享或换一台电脑继续时，同时给出技能 zip 和课程包。课程包优先 Markdown 日志，课程包较大时再给 zip。执行 `scripts/cli.py share`，然后告诉用户打开 `share/` 文件夹。新用户应能直接在这个文件夹里找到课程包。接收方导入后，可以按自己的需要调整。

## 5. 后续更新与扩展端口（仅在用户要求更新技能时调用）
常规复习冷启动时严禁访问更新端口或扫描 `ui/`。**仅当用户明确要求更新本 Skill、增删玩偶/挂饰/主题/功能，或同步新版本内容时**，调用以下更新清单端口即可获取当前版本、文件清单、代码锚点、实时资产库存与禁止覆盖的用户数据目录：
- HTTP 端口：`GET http://127.0.0.1:18765/api/update-manifest`
- CLI 命令：`scripts/cli.py update-manifest`（未启服务时可加 `--offline` 直接读取根目录 `UPDATE_MANIFEST.json`）

（仅在配置外部 Dify / 豆包对接时按需查阅 [agent-integration.md](./references/agent-integration.md)。）
