# 课程 Markdown 文件夹固定结构规范

所有课程固定存储在技能目录 `./courses/<课程安全目录名>/` 下（全链路 UTF-8，无任何本机绝对路径）：

```text
courses/<课程名>/
├── 00_考纲总览.md
├── topics/
│   └── T01_<考点名>.md
├── questions/
│   └── 题库汇总.md
├── logs/
│   ├── 复习总结与教AI笔记.md
│   └── 错题与薄弱点本.md
├── cards/
│   └── card-album.html
├── 启动复习看板_Mac.command
├── 启动复习看板_Win.bat
└── .private_session/         # 本机进度与后台隐式积极性，分享时自动排除
```
