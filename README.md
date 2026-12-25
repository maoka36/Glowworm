<div align="center">

<img src="docs/images/hero.png" alt="萤窗小窗：左边是知识导图，右边是答错后的讲解" width="100%">

# 萤窗 Glowworm

**装进 AI 里的期末复习技能：让 AI 按规矩带你复习，每一步都在小窗里看得见。**

![License: MIT](https://img.shields.io/badge/License-MIT-1f355c)
![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-a87a2c)
![Windows | macOS](https://img.shields.io/badge/Windows%20%7C%20macOS-1f355c)

[开始使用](#开始使用) · [学习方面](#学习方面) · [程序方面](#程序方面) · [界面和导出](#界面和导出) · [常见问题](#常见问题)

</div>

## 为什么做它

把考纲直接丢给 AI，它通常给你一份总结，再出几道题。题做完就结束了：哪里不会、明天该练什么，它都不管。

萤窗补上这两件事：

1. **深度复习**：给 AI 定好规矩，从梳理知识、出题、纠错，一直带到你能讲明白。
2. **看得见**：给 AI 一个小窗口。它出的题、你学到哪、哪里还薄弱，不用在聊天记录里翻。

## 开始使用

### 准备两样东西

- **Python 3.9 或更高版本**：在[官网](https://www.python.org/downloads/)下载安装。Windows 安装时勾选「Add Python to PATH」。
- **一个能操作你电脑文件的 AI 工具**：Claude Code、Codex、Gemini CLI、Cursor 等。只有网页版 AI 也能用，见[常见问题](#常见问题)。

### 三步开始

**第 1 步：安装。** 把这句话发给你的 AI 工具：

```text
请把 https://github.com/maoka36/Glowworm 下载到你的技能目录，文件夹命名为 final-exam-review，然后阅读 SKILL.md，帮我启动萤窗。
```

**第 2 步：建课。** 把课件、笔记或老师划的重点发给它，再说：

```text
帮我用这些资料建一门复习课。我的目标是 75 分，考试日期是 1 月 10 日。
```

**第 3 步：复习。** 小窗弹出后，点「开始今天的复习」。以后每天对 AI 说「继续」，就能接着上次学。

> [!TIP]
> **出题质量很看模型。** 作者自己试下来，能力在 DeepSeek Flash 或以上的模型效果更好；一些免费版可能不能完整执行这套流程。

<details>
<summary>想自己动手安装</summary>

点页面右上方绿色的 **Code → Download ZIP**，解压后把文件夹改名为 `final-exam-review`，放进 AI 工具的技能目录（[各工具的位置](references/agent-integration.md)）。

也可以在这个文件夹里直接打开小窗：

```bash
python3 scripts/launcher.py
```

Windows 用 `python scripts/launcher.py`。

</details>

## 学习方面

<img src="docs/images/learn.png" alt="三个步骤：先看清整门课；答错后知道错在哪；讲给 AI 听" width="100%">

| 步骤 | 你会得到什么 |
| :--- | :--- |
| **先看清整门课** | 把老师划的重点和其他资料互相核对，画出知识导图。题做对得越多，导图越亮 |
| **按目标分数练** | 60、75～80、90 分以上，三档练的题不同。想及格先练基础，冲高分多练变式和综合题 |
| **知道错在哪** | 选错时指出你可能误会了什么，再给分步解析 |
| **到时间再考你** | 错题默认隔 10 分钟、1 天、3 天再出现；以前做对的题，隔天也会抽查 |
| **讲给 AI 听** | 用自己的话把一节讲清楚，AI 会追问、打分。能教会别人，才算真的会 |

理科计算、文科论述、外语、案例分析、编程、识图和图表题，各有一套出题要求。德语和英语另有专门标准。

## 程序方面

AI 负责读资料和出题，程序负责守规矩。

```mermaid
flowchart LR
    A[你的资料] --> B[AI 梳理重点并出题]
    B --> C{程序质检}
    C -- 不合格 --> B
    C -- 合格 --> D[导入小窗]
    D --> E[AI 重做一遍<br>程序比对答案]
    E --> F[做题 · 纠错 · 讲给 AI 听]
    F --> G[(存档在你的电脑)]
    G -- 隔天继续 --> F
```

- **先质检再导入**：格式不对、选项缺解释等问题，会退回去让 AI 改。
- **答案有核对状态**：每道题标明「已核对」「未核对」或「答案有分歧」。
- **隔天能接上**：进度存在本机，不在聊天记录里。换个 AI 或新开对话，说「继续」就行。
- **存档有备份**：每次保存多存一份，另外保留最近 7 天的备份。
- **没有额外依赖**：只用 Python 标准库和原生 JavaScript，不用装其他包。

> [!NOTE]
> 「已核对」表示 AI 重做后答案一致，不等于老师给的答案。有出入时，以老师和教材为准。

## 界面和导出

**10 套主题**，按心情换：

<img src="docs/images/themes.png" alt="六套主题：星图书房、粉色、竹青、赛博朋克、手账、暗金深空" width="100%">

**想热闹还是想安静，都可以。** 陪学玩偶和盲盒让刷题多点乐趣；打开「简洁专注模式」，就只留下题目。

<img src="docs/images/clean.png" alt="左边是带玩偶的陪学模式，右边是简洁专注模式" width="100%">

**一键导出**：复习讲义、知识导图、手机离线刷题包，以及能分享给同学的课程包。

## 常见问题

<details>
<summary><b>只有豆包、ChatGPT 这类网页版 AI，能用吗？</b></summary>

能。先按上面的手动安装打开小窗，点右上角「＋ → 用网页 AI 建课」复制提示词，连同资料发给 AI，再把它的回复粘贴回小窗。

</details>

<details>
<summary><b>我的资料会上传到哪里？</b></summary>

萤窗把课程和进度存在你的电脑上，没有自己的服务器。资料会发给你选用的 AI，由那家服务的隐私政策决定怎么处理。API Key 只存在本机，不会放进分享包。

</details>

<details>
<summary><b>更新会不会丢进度？</b></summary>

不会动你的课程。用新文件覆盖原来的文件夹即可，**不要先删掉旧文件夹**，课程和学习档案都在里面。

</details>

<details>
<summary><b>小窗打不开怎么办？</b></summary>

先确认已安装 Python 3.9 或更高版本。如果提示端口被占用，设置环境变量 `GLOWWORM_PORT` 换一个端口。还是不行，请把报错发到 [Issues](https://github.com/maoka36/Glowworm/issues)。

</details>

更多：[功能细节](docs/details.md) · [在不同 AI 工具里使用](references/agent-integration.md) · [出题标准](references/bootstrap-prompt.md)

## 关于这个项目

我自己要准备期末，想要的不只是一份 AI 总结，于是做了萤窗。从想法到同学开始试用，用了两三天。

需求和取舍由我来定，再和几个 AI 一起完成：Gemini 做了大量功能和界面，Claude 负责架构调整和整体验收，GPT 做了小部分代码检查和优化。

用着不顺手，或者有想法，欢迎提 [Issue](https://github.com/maoka36/Glowworm/issues)。

## 许可

代码、提示词和文档使用 [MIT 许可证](LICENSE)：可以自由使用、修改和商用，保留版权声明即可。

**玩偶图片和字体不在其中**，见[许可范围说明](NOTICE.md)。
