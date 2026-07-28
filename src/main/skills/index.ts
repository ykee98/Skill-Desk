/**
 * SkillDesk — Module Index
 *
 * 数智化办公 AI Agent 的 Skill 模块化架构入口。
 *
 * 原有导出 (LobsterAI 兼容):
 *   OpenClawSkillReport, updatePluginSkillIdsFromReport
 *
 * 新增 Skill 架构层:
 *   types.ts      — 类型系统 (SkillManifest, Pipeline, Metrics, ...)
 *   registry.ts   — 技能注册中心 (注册、查询、路由、依赖管理)
 *   pipeline.ts   — DAG 编排引擎 (PipelineBuilder, PipelineExecutor)
 *   decomposer.ts — 任务拆解器 (意图识别 → 规则匹配 → 子任务)
 *   evaluator.ts  — 质量评估系统 (5维评分 A+~F)
 *   modules/      — 办公场景技能模块
 */

// -- 原有导出 (LobsterAI 兼容) --
export type { OpenClawSkillReport } from './openClawSync';
export { updatePluginSkillIdsFromReport } from './openClawSync';

// -- SkillDesk 新架构 --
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
