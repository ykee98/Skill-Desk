# SkillDesk — AI-Powered Skill-Based Office Agent

> 基于 LobsterAI (网易有道) 深度改造的模块化数智化办公 AI Agent。
> 引入 Anthropic Agent Skills Protocol 理念，将单体 Agent 重构为可组合、可编排、可评估的 Skill 模块化架构。

## ✨ 核心创新

### 📦 Skill 模块化架构 (原项目痛点 → 解决方案)

| 原架构 (LobsterAI) | SkillDesk 新架构 |
|---|---|
| Skill = Markdown 提示词文件 | Skill = 自包含软件模块 (Manifest + Prompt + Tools + Tests) |
| 单文件 `buildAutoRoutingPrompt()` | SkillRegistry + 多维度索引 + 语义搜索 |
| 无法组合多个 Skill | PipelineBuilder + DAG 拓扑编排 |
| 无任务拆解能力 | TaskDecomposer (规则引擎 + 意图匹配) |
| 无质量评价体系 | SkillEvaluator (5维评分 A+~F) |

### 🏗️ 三层架构

```
Layer 1: SkillRegistry (技能注册中心)
├── 注册/注销/查询/路由
├── 关键词倒排索引 + 触发器索引
├── 依赖拓扑解析 + 循环检测
└── 执行指标追踪

Layer 2: SkillPipeline (编排引擎)
├── TaskDecomposer: 自然语言 → 子任务序列
├── PipelineBuilder: 子任务 → DAG
├── PipelineExecutor: 拓扑分层并行执行
└── Mermaid 可视化导出

Layer 3: Skill Modules (办公技能)
├── meeting-summary/  会议纪要智能处理
├── email-agent/      邮件智能助手
└── data-analysis/    智能数据分析
```

### 🎯 六个办公场景 Skill

| Skill | 功能 | 工具数 |
|-------|------|--------|
| 📝 **meeting-summary** | 会议解析 → 待办提取 → 纪要生成 → 分发 | 4 |
| 📧 **email-agent** | 撰写/回复/摘要/分类/批量发送 | 4 |
| 📊 **data-analysis** | 数据加载 → 统计分析 → 图表 → 报告 | 5 |
| ✅ **approval-flow** | 审批流程自动化 | 3 |
| 🔍 **knowledge-search** | 知识库智能搜索 | 3 |
| 📅 **schedule-manager** | 日程智能管理 | 4 |

## 📂 项目结构

```
SkillDesk/
├── workspace.html       # 主应用 — AI 办公工作台（独立单文件）
├── src/skills/          # Skill 模块化架构后端
│   ├── types.ts         # 核心类型系统 (30+ 类型定义)
│   ├── registry.ts      # SkillRegistry 注册中心
│   ├── pipeline.ts      # DAG 编排引擎 (PipelineBuilder + Executor)
│   ├── decomposer.ts    # 任务拆解器 (9 条内置规则)
│   ├── evaluator.ts     # 质量评估系统 (5维评分)
│   ├── loader.ts        # 技能自动发现加载器
│   ├── index.ts         # 模块总入口
│   └── modules/         # 6个办公场景技能模块
└── package.json         # 仅用于测试和类型检查
```

## 🚀 快速开始

```bash
# 1. 前端：直接用浏览器打开
open workspace.html

# 2. 后端：安装依赖并运行测试
npm install
npm run test          # 49 个测试用例
npm run typecheck     # TypeScript 类型检查
npm run demo          # 端到端演示
```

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

// 2. 智能匹配
const matches = registry.match("帮我整理会议纪要", 3);
// → [{ skill: meeting-summary, score: 0.85, reasons: [...] }]

// 3. 任务拆解
const decomposer = new TaskDecomposer(registry);
const plan = decomposer.decompose("整理上周评审会纪要，提取待办事项，发邮件给参会人");
// → 3 个子任务: [meeting-summary, docx, email-agent]

// 4. 构建管道
const pipeline = PipelineBuilder.fromDecomposition(
  "会议纪要工作流",
  plan.subTasks,
  plan.executionOrder,
);

// 5. 质量评估
const evaluator = new SkillEvaluator();
const report = evaluator.evaluate(registry.get('meeting-summary')!);
console.log(`质量等级: ${report.grade} (${report.overallScore}/100)`);
```

## 📊 对比指标

| 维度 | 原 LobsterAI | SkillDesk |
|------|:---:|:---:|
| Skill 类型 | Markdown 提示词 | 软件模块 |
| 注册中心 | ❌ 文件系统扫描 | ✅ 多维度索引 |
| 技能组合 | ❌ 只能单选 | ✅ DAG Pipeline |
| 任务拆解 | ❌ 无 | ✅ 规则引擎 + 意图匹配 |
| 质量评估 | ❌ 无 | ✅ 5维 A+~F |
| 依赖管理 | ❌ 无 | ✅ 拓扑解析 + 循环检测 |
| 并行执行 | ❌ 单步 | ✅ 分层并行 |

## 🛠 技术栈

- **前端**: Vanilla HTML/JS + Tailwind CSS (CDN) — 零构建
- **后端**: TypeScript 5.x
- **测试**: Vitest
- **架构模式**: Skill Registry + DAG Pipeline + 规则引擎

## 📝 License

MIT License — 基于 [netease-youdao/LobsterAI](https://github.com/netease-youdao/LobsterAI) 深度改造
