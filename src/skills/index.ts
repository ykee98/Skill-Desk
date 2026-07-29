/**
 * SkillDesk — Module Index
 *
 * 数智化办公 AI Agent 的 Skill 模块化架构入口。
 *
 *   types.ts       — 类型系统 (SkillManifest, Pipeline, Metrics, Compressor, ...)
 *   registry.ts    — 技能注册中心 (注册、查询、路由、依赖管理)
 *   pipeline.ts    — DAG 编排引擎 (PipelineBuilder, PipelineExecutor)
 *   decomposer.ts  — 任务拆解器 (意图识别 → 规则匹配 → 子任务)
 *   evaluator.ts   — 质量评估系统 (5维评分 A+~F)
 *   loader.ts      — 技能加载器 (SKILL.md 自动发现)
 *   compressor.ts  — 上下文压缩器 (节点间数据清洗 + 截断保护)
 *   cache.ts       — 语义缓存 (Hash 摘要 + TTL 过期 + 命中统计)
 *   modules/       — 办公场景技能模块
 */

// -- SkillDesk 架构 --
// Types
export type {
  SkillManifest,
  SkillCategory,
  SkillExecutionMode,
  SkillLifecycleState,
  SkillTool,
  SkillDependency,
  SkillExample,
  SkillMetrics,
  SkillQuery,
  SkillMatch,
  SkillValidationResult,
  SkillValidationError,
  SkillValidationWarning,
  SubTask,
  TaskDecomposition,
  SkillPipeline,
  PipelineNode,
  PipelineEdge,
  PipelineExecutionResult,
  SkillExecutionResult,
  SkillExecutionStep,
  CompressOptions,
  CompressResult,
  VisualStoryboardPrompt,
  VisualPromptOutput,
  Tripo3DRequest,
  Tripo3DResponse,
} from './types';

// Registry
export { SkillRegistry, getSkillRegistry, resetSkillRegistry } from './registry';

// Pipeline
export {
  PipelineBuilder,
  PipelineExecutor,
} from './pipeline';
export type { PipelineExecuteOptions, NodeExecutor, PipelineContext } from './pipeline';

// Decomposer
export { TaskDecomposer } from './decomposer';

// Evaluator
export { SkillEvaluator } from './evaluator';
export type { SkillQualityReport } from './evaluator';

// Loader
export { SkillLoader, loadAllSkills } from './loader';
export type { LoadResult, LoaderOptions } from './loader';

// Compressor
export { ContextCompressor, getCompressor, resetCompressor } from './compressor';

// Cache
export { PromptCache, getPromptCache, resetPromptCache } from './cache';
