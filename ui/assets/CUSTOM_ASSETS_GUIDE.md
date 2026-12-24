# 萤窗 Glowworm · 纯净音效版（零语音包）自定义角色与挂饰说明

本版本为**纯净音效版**：完全移除所有语音文件与语音合成，仅保留 Web Audio API 零延迟清脆交互音效，内置 **20 位伴学玩偶**（7 只基础动物默认开放 + 13 位新角色默认隐藏锁定）与 **15 款服饰挂饰**（含 3 款圣诞限定）。

## 1. 首次进馆福利与角色解锁
- 首次点击右侧 `✦ 角色展柜`（或顶部 `展柜`），赠送 **1 次免费解锁任意未解锁角色**的机会；其余未解锁角色全部打锁，需在「萤窗盲盒」中抽取解锁。
- 所有 15 款挂饰解锁后均可在展柜或盲盒馆自由佩戴 / 卸下。

## 2. 新增自定义玩偶或挂饰
1. 透明底四姿态图放 `ui/assets/mascots/<新ID>/`（`perch.png` / `happy.png` / `comfort.png` / `dizzy.png`）。
2. 在 **`ui/assets/custom-mascots.js`** 追加 `reg.registerCustomMascot({ ... })` 即可自动进入盲盒与游戏风角色展柜。
3. 挂饰可在 **`ui/js/gacha-registry.js`** 的 `VOICE_ACCESSORY_POOL` 中追加 `type: "accessory"` 条目。
