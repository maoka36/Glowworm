# 萤窗 Glowworm

这是一个期末复习技能，本文件只是给不会自动读取 `SKILL.md` 的 Agent 准备的入口。

**帮用户复习时**（发来讲义、要求出题、继续上次进度、批改、导出）：先完整阅读 [SKILL.md](SKILL.md)，按其中的分支表执行。命令都在本文件夹下运行：`python3 scripts/cli.py …`，Windows 用 `python`。

**修改这个项目的代码时**：
- 只用 Python 标准库（3.9 以上）和原生 JavaScript，没有构建步骤，不要引入依赖。
- 改完运行 `python3 -m unittest discover -s tests`。测试使用临时目录，不会碰到用户数据。
- 改了 `ui/` 下的 CSS 或 JS，要同步递增 `ui/index.html` 里的 `?v=` 版本号。
- 通用建课提示词只在 `references/bootstrap-prompt.md` 维护，外语部分在 `references/exam-modes/language-grammar.md` 和 `references/languages/`；新增课程字段时，同时更新它和 `scripts/pack_quality.py`。
- 不要读取、输出或提交 `.api_config.json`（用户的 API Key）、`learner_profile.json` 和 `courses/`。
