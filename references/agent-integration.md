# 在不同 Agent 里使用萤窗

先看你的 AI 能做什么，再选对应的方式：

| 类型 | 例子 | 怎么建课 |
| :--- | :--- | :--- |
| 能运行命令 | Claude Code、Codex、Gemini CLI、Cursor、VS Code Copilot | 安装技能后直接发资料，Agent 自动质检和导入 |
| 能发 HTTP 请求 | Dify、n8n 等工作流 | 调用 `/api/agent-import` |
| 只能聊天 | 豆包、ChatGPT、Kimi 等网页版 | 小窗「＋ → 用网页 AI 建课」复制提示词，再粘贴回复 |

三种方式使用同一份出题标准：[bootstrap-prompt.md](bootstrap-prompt.md)。

## 一、能运行命令的 Agent

把整个技能文件夹命名为 `final-exam-review`，放到 Agent 会扫描的技能目录：

| Agent | 个人目录（所有项目可用） |
| :--- | :--- |
| Claude Code | `~/.claude/skills/final-exam-review/` |
| Codex | `~/.agents/skills/final-exam-review/` |
| Gemini CLI | `~/.agents/skills/final-exam-review/` 或 `~/.gemini/skills/final-exam-review/` |
| Cursor | `~/.agents/skills/final-exam-review/` 或 `~/.cursor/skills/final-exam-review/` |

- 只想在某个项目里用，就把 `~` 换成项目根目录。
- 各工具的目录可能随版本变化，没有识别到时以它的官方文档为准。
- 不支持技能的 Agent，直接在本文件夹里打开它。根目录的 `AGENTS.md` 会引导它读取 `SKILL.md`。
- 需要本机有 Python 3.9 以上。运行在云端的 Agent 打不开你电脑上的小窗，请让它把 JSON 发给你，再按第三节粘贴。

## 二、HTTP 工作流（Dify 等）

本地服务默认监听 `http://127.0.0.1:18765`（可用环境变量 `GLOWWORM_PORT` 更换），只接受本机程序与小窗自身的请求，其他网页的跨域请求会被拒绝。生成节点的系统提示词请使用 [bootstrap-prompt.md](bootstrap-prompt.md) 的正文；外语课可直接取 `GET /api/bootstrap-prompt?lang=de`（`en`、`other` 同理），会接上对应语种的专项标准。

**导入课程**：`POST /api/agent-import`，请求体就是课程 JSON（格式见 bootstrap-prompt.md 的示例）。返回：

```json
{"ok": true, "course_slug": "概率论", "quality": {"ok": false, "errors": [{"code": "choice_answer", "message": "…", "count": 1, "where": ["Q07"]}], "warnings": []}}
```

- 没有主题或没有题目时不会导入，`ok` 为 `false`。
- 其他质检错误会照常导入，但会列在 `quality.errors`。建议加一个判断节点：`errors` 不为空时，把它发回生成节点改正，再导入一次。注意，重新导入同名课程会清空该课的做题进度，请在开始刷题前完成。

**同步「模拟教 AI」**：`POST /api/agent-sync`
- 追问：`{"action": "teach_turn", "topic_id": "T01", "role": "ai", "text": "如果各事件加起来不满全集还能直接套吗？"}`
- 评分弹窗：`{"action": "teach_score", "topic_id": "T01", "raw_score": 88, "verdict": "对", "feedback": "条件说清楚了", "user_summary": "正算用全概率，反推用贝叶斯"}`

## 三、只能聊天的网页 AI

1. 点小窗右上角 **`＋`**，在「用网页 AI 建课」里复制提示词，连同资料发给它；
2. AI 会分几段输出。放不下时回复「继续」；
3. 把所有回复按顺序粘贴到同一个输入框，点「检查并导入」。小窗会自动合并多段、补上公式里漏写的反斜杠，并识别没写完的段落；
4. 没通过质检时，点「复制返工说明给 AI」，把它新输出的段落接着粘贴在后面即可，相同 id 以新的为准。

「模拟教 AI」环节同理：把 AI 回复的评分代码块粘贴到该页的输入框。
