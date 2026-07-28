/**
 * SkillDesk — Core Type Definitions
 *
 * Defines the type system for the Skill-based modular architecture.
 * Skills are first-class software modules with metadata, dependencies,
 * execution strategies, and quality metrics — not just markdown prompts.
 */

// ============================================================================
// Skill Categories — 数智化办公场景分类
// ============================================================================

export type SkillCategory =
  | 'document'       // 文档处理 (Word/PPT/PDF)
  | 'spreadsheet'    // 表格处理 (Excel/CSV)
  | 'data'           // 数据分析与可视化
  | 'communication'  // 沟通协作 (邮件/IM)
  | 'automation'     // 流程自动化 (审批/工单)
  | 'knowledge'      // 知识管理 (RAG检索/知识库)
  | 'scheduling'     // 日程管理 (会议/提醒)
  | 'browser'        // 浏览器自动化
  | 'media'          // 多媒体生成 (图片/视频)
  | 'custom';        // 用户自定义

// ============================================================================
// Skill Execution Modes
// ============================================================================

export type SkillExecutionMode =
  | 'sequential'     // 串行执行 (步骤A → 步骤B → 步骤C)
  | 'parallel'       // 并行执行 (同时启动多个子任务)
  | 'conditional'    // 条件分支 (根据中间结果选择路径)
  | 'loop';          // 循环执行 (直到满足终止条件)

// ============================================================================
// Skill Lifecycle States
// ============================================================================

export type SkillLifecycleState =
  | 'registered'     // 已注册，尚未验证
  | 'validated'      // 通过验证，可被路由
  | 'deprecated'     // 已弃用，建议迁移
  | 'disabled'       // 已禁用
  | 'error';         // 错误状态

// ============================================================================
// Tool Definition
// ============================================================================

export interface SkillTool {
  /** 工具唯一标识 */
  name: string;
  /** 工具描述 (用于 LLM function calling) */
  description: string;
  /** JSON Schema 参数定义 */
  parameters: Record<string, unknown>;
  /** 工具执行函数引用 */
  handler?: string;
  /** 是否需要用户确认 */
  requiresApproval?: boolean;
  /** 预估执行时间 (ms) */
  estimatedDurationMs?: number;
}

// ============================================================================
// Skill Dependency
// ============================================================================

export interface SkillDependency {
  /** 依赖的技能 ID */
  skillId: string;
  /** 版本约束 (semver range) */
  version: string;
  /** 是否必需 */
  required: boolean;
  /** 依赖原因 */
  reason?: string;
}

// ============================================================================
// Skill Example
// ============================================================================

export interface SkillExample {
  /** 用户输入示例 */
  input: string;
  /** 期望输出示例 */
  output: string;
  /** 执行步骤描述 */
  steps?: string[];
}

// ============================================================================
// Skill Quality Metrics
// ============================================================================

export interface SkillMetrics {
  /** 成功率 (0-1) */
  successRate: number;
  /** 平均执行时间 (ms) */
  avgDurationMs: number;
  /** 平均 Token 消耗 */
  avgTokensConsumed: number;
  /** 用户满意度 (0-5) */
  userRating: number;
  /** 总执行次数 */
  totalExecutions: number;
  /** 最后执行时间 */
  lastExecutedAt?: number;
  /** 最后评估时间 */
  lastEvaluatedAt: number;
}

// ============================================================================
// Skill Manifest — 技能元数据 (核心数据结构)
// ============================================================================

export interface SkillManifest {
  /** 技能唯一标识 (kebab-case) */
  id: string;

  /** 技能显示名称 */
  name: string;

  /** 语义化版本 */
  version: string;

  /** 技能描述 (一句话) */
  description: string;

  /** 详细说明 (markdown) */
  readme?: string;

  /** 作者信息 */
  author?: string;

  /** 许可证 */
  license?: string;

  /** 技能分类 */
  category: SkillCategory;

  /** 生命周期状态 */
  state: SkillLifecycleState;

  /** 自然语言触发器列表 (用于意图匹配) */
  triggers: string[];

  /** 搜索关键词 */
  keywords: string[];

  /** 依赖的其他技能 */
  dependencies: SkillDependency[];

  /** 提供的工具列表 */
  tools: SkillTool[];

  /** 输入 JSON Schema */
  inputSchema?: Record<string, unknown>;

  /** 输出 JSON Schema */
  outputSchema?: Record<string, unknown>;

  /** 执行模式 */
  executionMode: SkillExecutionMode;

  /** 技能文件路径 */
  skillPath: string;

  /** LLM 提示词路径 (SKILL.md) */
  promptPath: string;

  /** 预估 Token 消耗 */
  estimatedTokens?: number;

  /** 使用示例 */
  examples?: SkillExample[];

  /** 质量指标 */
  metrics?: SkillMetrics;

  /** 标签 */
  tags?: string[];

  /** 是否为内置技能 */
  isBuiltIn: boolean;

  /** 是否为官方技能 */
  isOfficial: boolean;

  /** 是否启用 */
  enabled: boolean;

  /** 更新时间 */
  updatedAt: number;

  /** 创建时间 */
  createdAt: number;

  /** 自定义元数据 */
  metadata?: Record<string, unknown>;
}

// ============================================================================
// Skill Pipeline — 编排相关类型
// ============================================================================

/** 管道节点类型 */
export type PipelineNodeType =
  | 'skill'          // 技能执行节点
  | 'condition'      // 条件判断节点
  | 'parallel'       // 并行分支节点
  | 'merge'          // 结果合并节点
  | 'transform';     // 数据转换节点

/** 管道节点状态 */
export type PipelineNodeStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'cancelled';

/** DAG 管道节点 */
export interface PipelineNode {
  /** 节点 ID */
  id: string;
  /** 节点类型 */
  type: PipelineNodeType;
  /** 节点标签 */
  label: string;
  /** 关联的技能 ID (type === 'skill' 时) */
  skillId?: string;
  /** 输入参数 */
  input?: Record<string, unknown>;
  /** 执行状态 */
  status: PipelineNodeStatus;
  /** 执行结果 */
  result?: unknown;
  /** 错误信息 */
  error?: string;
  /** 开始时间 */
  startedAt?: number;
  /** 结束时间 */
  completedAt?: number;
}

/** DAG 边 */
export interface PipelineEdge {
  /** 源节点 ID */
  from: string;
  /** 目标节点 ID */
  to: string;
  /** 条件 (可选, 用于条件分支) */
  condition?: string;
  /** 边标签 */
  label?: string;
}

/** Skill Pipeline DAG */
export interface SkillPipeline {
  /** 管道 ID */
  id: string;
  /** 管道名称 */
  name: string;
  /** 节点列表 */
  nodes: PipelineNode[];
  /** 边列表 */
  edges: PipelineEdge[];
  /** 入口节点 ID */
  entryNodeId: string;
  /** 管道状态 */
  status: 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';
  /** 创建时间 */
  createdAt: number;
  /** 完成时间 */
  completedAt?: number;
}

// ============================================================================
// Task Decomposer — 任务拆解类型
// ============================================================================

/** 子任务 */
export interface SubTask {
  /** 子任务 ID */
  id: string;
  /** 子任务描述 */
  description: string;
  /** 匹配的技能 ID */
  matchedSkillId: string;
  /** 匹配置信度 (0-1) */
  confidence: number;
  /** 输入参数 */
  input: Record<string, unknown>;
  /** 依赖的子任务 ID 列表 */
  dependsOn: string[];
  /** 预估复杂度 (1-10) */
  estimatedComplexity: number;
}

/** 任务拆解结果 */
export interface TaskDecomposition {
  /** 原始任务描述 */
  originalTask: string;
  /** 拆解后的子任务列表 */
  subTasks: SubTask[];
  /** 推荐的执行顺序 */
  executionOrder: string[];
  /** 整体置信度 */
  overallConfidence: number;
  /** 拆解耗时 (ms) */
  decompositionTimeMs: number;
}

// ============================================================================
// Skill Execution — 执行结果类型
// ============================================================================

/** 单个技能执行结果 */
export interface SkillExecutionResult {
  /** 技能 ID */
  skillId: string;
  /** 是否成功 */
  success: boolean;
  /** 输出数据 */
  output?: unknown;
  /** 错误信息 */
  error?: string;
  /** 执行耗时 (ms) */
  durationMs: number;
  /** Token 消耗 */
  tokensConsumed: number;
  /** 使用的工具调用 */
  toolCalls?: string[];
  /** 中间步骤记录 */
  steps?: SkillExecutionStep[];
}

/** 执行步骤 */
export interface SkillExecutionStep {
  /** 步骤序号 */
  index: number;
  /** 步骤描述 */
  description: string;
  /** 执行状态 */
  status: PipelineNodeStatus;
  /** 步骤输出 */
  output?: unknown;
  /** 步骤耗时 (ms) */
  durationMs: number;
}

/** 管道执行结果 */
export interface PipelineExecutionResult {
  /** 管道 ID */
  pipelineId: string;
  /** 是否全部成功 */
  success: boolean;
  /** 各节点执行结果 */
  nodeResults: Map<string, SkillExecutionResult>;
  /** 总耗时 (ms) */
  totalDurationMs: number;
  /** 总 Token 消耗 */
  totalTokensConsumed: number;
  /** 聚合输出 */
  aggregatedOutput?: unknown;
  /** 执行摘要 */
  summary: string;
}

// ============================================================================
// Skill Registry — 查询与过滤类型
// ============================================================================

/** 技能查询选项 */
export interface SkillQuery {
  /** 文本搜索 */
  text?: string;
  /** 分类过滤 */
  category?: SkillCategory | SkillCategory[];
  /** 状态过滤 */
  state?: SkillLifecycleState | SkillLifecycleState[];
  /** 标签过滤 */
  tags?: string[];
  /** 触发器匹配 */
  matchTrigger?: string;
  /** 是否只返回启用的 */
  enabledOnly?: boolean;
  /** 排序方式 */
  sortBy?: 'name' | 'version' | 'updatedAt' | 'successRate' | 'usageCount';
  /** 排序方向 */
  sortOrder?: 'asc' | 'desc';
  /** 分页偏移 */
  offset?: number;
  /** 分页大小 */
  limit?: number;
}

/** 技能匹配结果 */
export interface SkillMatch {
  /** 技能清单 */
  skill: SkillManifest;
  /** 匹配分数 (0-1) */
  score: number;
  /** 匹配原因 */
  reasons: string[];
}

// ============================================================================
// Skill Validation
// ============================================================================

export interface SkillValidationResult {
  /** 是否通过验证 */
  valid: boolean;
  /** 错误列表 */
  errors: SkillValidationError[];
  /** 警告列表 */
  warnings: SkillValidationWarning[];
  /** 验证时间 */
  validatedAt: number;
}

export interface SkillValidationError {
  /** 错误字段 */
  field: string;
  /** 错误信息 */
  message: string;
  /** 错误代码 */
  code: string;
}

export interface SkillValidationWarning {
  /** 警告字段 */
  field: string;
  /** 警告信息 */
  message: string;
  /** 建议 */
  suggestion?: string;
}
