# SkillDesk — 数智化办公 AI Agent

> 面向数智化办公场景的模块化 AI Agent 工作台。  
> 将 AI 能力拆解为可组合、可编排、可评估的 **Skill 模块**，通过 DAG 管道引擎串联成完整的办公工作流。

## ✨ 为什么选择 SkillDesk

传统 AI 办公助手通常是「一个模型解决一切」的单体架构——一个巨大的 Prompt，线性处理用户请求。SkillDesk 换了个思路：

```
❌ 传统方式：用户提问 → 大模型直接回答（不可控、不可复用、无法评估质量）

✅ SkillDesk：用户意图 → 任务拆解 → 技能匹配 → DAG 编排 → 并行执行 → 质量评估
```

### 🧩 Skill 模块化设计

每个办公场景被封装为一个独立的 Skill 模块，自带：

- **Manifest**（manifest.json）—— 机器可读的元数据：名称、版本、关键词、触发器、依赖
- **Prompt**（SKILL.md）—— LLM 提示词，描述该 Skill 的行为和能力
- **完整的软件生命周期** —— 注册 → 发现 → 匹配 → 执行 → 评估

### 🏗️ 三层架构

```
┌─────────────────────────────────────────────────────┐
│  Layer 1: SkillRegistry（技能注册中心）                │
│  注册 / 注销 / 多维度查询 / 语义匹配 / 依赖管理           │
│  关键词倒排索引 + 触发器索引 + 分类索引                   │
├─────────────────────────────────────────────────────┤
│  Layer 2: SkillPipeline（编排引擎）                    │
│  TaskDecomposer → PipelineBuilder → PipelineExecutor │
│  自然语言 → 子任务 DAG → 拓扑分层并行执行 → 可视化       │
├─────────────────────────────────────────────────────┤
│  Layer 3: Skill Modules（办公技能模块）                 │
│  可插拔的场景 Skill，每个 Skill 独立开发、测试、部署       │
└─────────────────────────────────────────────────────┘
```

## 🎯 内置办公 Skill

| Skill | 功能描述 | 典型触发词 |
|-------|---------|-----------|
| 📝 **meeting-summary** | 会议内容解析 → 待办提取 → 纪要生成 → 分发 | "整理会议纪要"、"meeting notes" |
| 📧 **email-agent** | 邮件撰写 / 回复 / 摘要 / 分类 / 批量处理 | "写邮件"、"回复客户邮件" |
| 📊 **data-analysis** | 数据加载 → 统计 → 可视化 → 洞察报告 | "分析数据"、"画个趋势图" |
| ✅ **approval-flow** | 审批流程自动化：提交 → 流转 → 通知 | "发起审批"、"审批通过" |
| 🔍 **knowledge-search** | 企业知识库智能检索与问答 | "搜索文档"、"查一下规范" |
| 📅 **schedule-manager** | 日程创建 / 冲突检测 / 提醒 / 同步 | "安排会议"、"下周行程" |

## 🧠 核心能力

| 能力 | 实现方式 | 亮点 |
|------|---------|------|
| **智能匹配** | 关键词倒排索引 + 触发器精确匹配 + 模糊打分 | 多维度搜索，支持中文语义 |
| **任务拆解** | 9 条内置规则 + 正则匹配 + 模糊回退 | "整理纪要并邮件通知参会人" → 3 个子任务 |
| **DAG 编排** | 拓扑排序 → 分层并行执行 → 循环检测 | 自动识别依赖，独立任务并行跑 |
| **质量评估** | 5 维度加权评分（完整性/可用性/效率/可靠性/安全性） | A+ 到 F 等级，可视化雷达图 |
| **自动发现** | SkillLoader 扫描文件系统 → 自动注册 | 新增 Skill 零配置 |
| **Mermaid 导出** | Pipeline 一键导出为 Mermaid 流程图 | 可视化工作流结构 |

## 📂 项目结构

```
SkillDesk/
├── workspace.html          # 前端工作台（单文件应用，浏览器直接打开）
├── src/skills/             # Skill 模块化引擎
│   ├── types.ts            # 核心类型系统（30+ 类型定义）
│   ├── registry.ts         # 技能注册中心（注册/查询/路由/依赖管理）
│   ├── pipeline.ts         # DAG 编排引擎（构建/执行/可视化）
│   ├── decomposer.ts       # 任务拆解器（规则引擎 + 意图匹配）
│   ├── evaluator.ts        # 质量评估系统（5 维评分 A+~F）
│   ├── loader.ts           # 技能自动发现加载器
│   ├── demo.ts             # 端到端演示脚本
│   ├── skilldesk.test.ts   # 单元测试（49 个用例）
│   └── modules/            # 办公场景技能包
│       ├── meeting-summary/    # 会议纪要
│       ├── email-agent/        # 邮件助手
│       ├── data-analysis/      # 数据分析
│       ├── approval-flow/      # 审批流程
│       ├── knowledge-search/   # 知识搜索
│       └── schedule-manager/   # 日程管理
├── package.json            # 仅用于测试 & 类型检查
├── tsconfig.json
└── vitest.config.ts
```

## 🚀 快速开始

### 前端工作台

```bash
# 直接用浏览器打开，无需任何构建
open workspace.html
```

工作台内置：AI 多模型对话（DeepSeek / Gemini 流式输出）、场景分类管理、快捷指令模板、历史记录、账号系统。

### Skill 引擎

```bash
# 安装依赖
npm install

# 运行测试
npm run test          # 49 个测试用例

# 类型检查
npm run typecheck

# 端到端演示
npm run demo          # 展示注册→匹配→拆解→编排→评估 全流程
```

### 代码示例

```typescript
import {
  SkillRegistry, getSkillRegistry,
  TaskDecomposer,
  SkillEvaluator,
  PipelineBuilder, PipelineExecutor,
} from './src/skills';

// 1. 注册技能
const registry = getSkillRegistry();
registry.register(meetingSummaryManifest);
registry.register(emailAgentManifest);

// 2. 智能匹配 —— 自然语言找到最合适的 Skill
const matches = registry.match("帮我整理会议纪要", 3);
// → [{ skill: meeting-summary, score: 0.85 }]

// 3. 任务拆解 —— 复杂需求自动分解为 Skill 序列
const decomposer = new TaskDecomposer(registry);
const plan = decomposer.decompose(
  "整理上周评审会纪要，提取待办事项，发邮件给参会人"
);
// → 3 个子任务: [meeting-summary, docx, email-agent]

// 4. DAG 编排 —— 自动构建执行管道
const pipeline = PipelineBuilder.fromDecomposition(
  "会议纪要工作流", plan.subTasks, plan.executionOrder
);

// 5. 质量评估 —— 5 维打分
const report = evaluator.evaluate(registry.get('meeting-summary')!);
console.log(`等级: ${report.grade}, 总分: ${report.overallScore}/100`);
```

## 🛠 技术栈

| 层级 | 技术 |
|------|------|
| **前端** | Vanilla HTML/JS + Tailwind CSS CDN（零构建、零依赖） |
| **后端引擎** | TypeScript 5.x |
| **测试** | Vitest |
| **AI 集成** | OpenAI 兼容 API（DeepSeek）+ Gemini API（SSE 流式） |
| **数据存储** | localStorage（前端工作台） |
| **架构模式** | Skill Registry + DAG Pipeline + 规则引擎 |

## 📝 License

MIT License
