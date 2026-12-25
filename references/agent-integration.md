# 外部 Agent（Dify / 豆包 / 通用大模型）极简固定对接协议

本地服务固定监听 `http://127.0.0.1:18765`（只接受本机程序与小窗自身的请求；其他网页的跨域请求会被拒绝），课程自动保存在技能目录 `./courses/` 下，无任何个人路径依赖。

## 一、Dify HTTP 节点固定接口

1. **一键导入题库并直达第 1 题**：`POST http://127.0.0.1:18765/api/agent-import`
   - 请求体直接传入固定题库 JSON（3~4 个考点，每考点 2 道 `questions` + 全局 3 道 `final_questions`，默认 `"weight": 92`）：
   ```json
   {
     "course_title": "概率论期末突击",
     "subject_mode": "stem",
     "topics": [
       {
         "id": "T01",
         "title": "全概率与贝叶斯公式",
         "weight": 92,
         "key_formula": "P(B_i|A)=\\frac{P(B_i)P(A|B_i)}{\\sum_j P(B_j)P(A|B_j)}",
         "core_points": ["由因索果用全概率", "执果索因用贝叶斯"],
         "pitfalls": "漏乘先验概率 P(B_i)",
         "teach_starter": "同桌，我老分不清全概率和贝叶斯，怎么一眼判断？"
       }
     ],
     "questions": [
       {
         "id": "Q01",
         "topic_id": "T01",
         "type": "choice",
         "stem": "甲乙产线占比 $60\\%, 40\\%$，次品率 $2\\%, 3\\%$，抽到次品来自甲的概率为（  ）",
         "options": ["A. $0.012$", "B. $0.5$", "C. $0.6$", "D. $0.4$"],
         "answer": "B",
         "hint": "已知结果反推原因用贝叶斯",
         "steps": ["总次品率 $0.6\\times0.02+0.4\\times0.03=0.024$", "贝叶斯 $0.012/0.024=0.5$"]
       }
     ],
     "final_questions": [
       {
         "id": "FQ01",
         "topic_id": "T01",
         "type": "choice",
         "stem": "【终章综合】若抽到合格品，来自乙产线的概率式为（  ）",
         "options": ["A. $\\frac{0.4\\times0.97}{0.6\\times0.98+0.4\\times0.97}$", "B. $0.4\\times0.97$", "C. $0.5$", "D. $0.97$"],
         "answer": "A",
         "hint": "次品率换为合格率 $1-p$",
         "steps": ["套贝叶斯公式即得 A"]
       }
     ]
   }
   ```

2. **同步「模拟教 AI」追问或百分制过关弹窗**：`POST http://127.0.0.1:18765/api/agent-sync`
   - 追问：`{"action": "teach_turn", "topic_id": "T01", "role": "ai", "text": "如果各事件加起来不满全集还能直接套吗？"}`
   - 评分弹窗：`{"action": "teach_score", "topic_id": "T01", "raw_score": 88, "verdict": "对", "feedback": "核心条件很稳！", "user_summary": "正算全概率，反推贝叶斯，先验概率别漏乘"}`

## 二、豆包 / 网页版 AI 零代码粘贴对接
1. 点击小窗口右上角 **`＋`** 复制固定开课提示词连同复习资料发给豆包；
2. 将豆包输出的回复直接粘贴进窗口导入框（调用 `/api/paste-ai-output`），自动提取 JSON 代码块建课并开始第 1 题；在「模拟教 AI」环节同理粘贴评分块即可弹窗解锁下一节。
