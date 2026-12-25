# 萤窗 Glowworm

> 萤窗 — 陪你划重点的期末复习小窗 · Glowworm — Your exam-week study buddy

- **离线试玩**　解压后用浏览器打开 `ui/preview.html`，可试抽、旋转、翻面和练习。示例不写入课程。
- **正式使用**　把整个 `final-exam-review` 文件夹装入支持 SKILL.md 的工具（Claude Code、Codex、Gemini CLI、Cursor 的目录见 [agent-integration.md](references/agent-integration.md)），或在该文件夹内运行 `python3 scripts/launcher.py`。Windows 用 `python scripts/launcher.py`。使用 Python 3.9 或更高版本。升级前备份原有课程并退出旧服务。包内不含课程和个人记录。
- **建课**　能运行命令的 Agent 会自动出题、质检、返工和导入；豆包、ChatGPT 等网页版 AI 从小窗「＋ → 用网页 AI 建课」复制提示词，再把回复粘贴回来。出题标准统一写在 `references/bootstrap-prompt.md`，可以按自己的需要修改。
- **知识导图**　开篇页的节点按依赖关系分层连线，做对越多越亮；点一个节点能看到它和谁相连，并直接进入那一节。
- **模型 API**　在「设置 → 模型 API」选厂商、填 Key，点「拉取可用模型」选择模型，再测试连接。
- **外观与专注**　右上角调节按钮可切换 10 套主题背景与 20 只陪学玩偶（内置 15 款挂饰，圣诞三件套 + 暖金围巾默认开放，侧边角色展柜首次免费自选解锁 1 位角色，本版本为纯净音效版、无语音切片）；也可开启「简洁专注模式」一键屏蔽盲盒抽卡、展柜、玩偶与全部音效，只保留基础刷题；或开启「自由预览」直接试用全部玩偶与挂饰。
- **外语专项**　德语、英语各有一份专用出题标准（`references/languages/`），其他语种用通用外语标准。填空判分会区分 schon / schön、词尾、语序和分写连写，并指出具体差在哪；打不出变音时可以写 ae / oe / ue / ss。
- **全学科与盲盒**　理科公式推导、文科长文论述与外语多语种（日/韩/俄/德/法/西全链路 UTF-8）均流畅支持，顶部「文A」提供独立多语种字符输入工具。章节刷题直接出题不打断；大单元通关 +3（小单元 +2）、单章连对 3 题 +2、模拟教 AI 过关 +3、终章通关 +5，单门完整课程即可触发 20 抽隐藏款保底，盲盒馆内置开箱动画、概率公示与 3D 幻彩隐藏款 / SSR 炫彩箔卡贴字赏析。
- **考法路由、薄弱点档案与多模型直调**　内置 6 套按考法拆分的按需提示词（`references/exam-modes/`）、重点交叉核对（有据/孤证/漏划）、识图遮罩盲测题（`occlusion`）、短文多空题（`cloze`，逐空判分）、新课起点测试、按目标分数安排必做题、错题间隔回炉队列、可见可编辑的薄弱点档案（`learner_profile.json`）、单文件手机离线刷题包导出，以及「设置 → 模型 API」多厂商 API Key 直调入口（仅存本机 `.api_config.json`，分享自动排除）。
- **Agent 后续更新端口**　提供 `GET http://127.0.0.1:18765/api/update-manifest`、`python3 scripts/cli.py update-manifest` 与根目录 `UPDATE_MANIFEST.json`，供 Agent 后续升级或新增玩偶（`ui/assets/mascots/<id>/` + `ui/js/mascot.js` + `ui/js/gacha-registry.js` + `ui/js/audio.js`）、挂饰、主题与功能时精准定位目标文件与保留用户数据路径。
- **模型**　WebGL 实时绘制带倒角的双面网格。拖动或用方向键旋转，回车翻面，Home 复位。无 WebGL 时直接答题，可手动查看平面图。提交后再显示解析。
- **判分**　改写题可设置 `"accepted_answers": ["另一种正确表述"]`。选择和填空按指定答案匹配；简答题与参考答案不一致时不会直接判错，而是对照得分点由 AI 批改或自评。模拟教 AI 需将讲解发到对话里。没有 Pillow 时海报导出为 HTML。

- **开发自测**　`python3 -m unittest discover -s tests`，在临时目录运行，不会触碰课程和个人记录。

## 建议

优先给常见改写题补充等价答案，再考虑按错题间隔复习。正式分享前检查导出内容，优先分享课程日志。只在可信环境中运行本地服务。同名课程重新导入会重置该课程进度，导入前请先备份。后续可增加导入前的同名课程备份与题库查重预览。
