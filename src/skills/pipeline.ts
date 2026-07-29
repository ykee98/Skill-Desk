/**
 * SkillDesk — SkillPipeline Engine
 *
 * DAG 编排引擎：将多个技能组合为有向无环图 (DAG) 执行管道。
 *
 * 核心能力：
 * - buildDAG: 根据子任务列表构建 DAG
 * - execute: 按拓扑排序执行管道
 * - validate: 验证管道结构合法性
 * - visualize: 导出 Mermaid 图 (用于调试)
 *
 * 执行策略：
 * - 同一层级无依赖关系的节点并行执行
 * - 依赖节点完成后，下游节点立即启动
 * - 支持条件分支和错误恢复
 */

import { getCompressor } from './compressor';
import { getPromptCache } from './cache';
import type {
  CompressResult,
  PipelineEdge,
  PipelineExecutionResult,
  PipelineNode,
  PipelineNodeStatus,
  SkillPipeline,
  SubTask,
} from './types';

// ============================================================================
// Types
// ============================================================================

/** 管道执行选项 */
export interface PipelineExecuteOptions {
  /** 节点执行回调 (返回 false 则终止管道) */
  onNodeStart?: (node: PipelineNode) => void;
  onNodeComplete?: (node: PipelineNode) => void;
  onNodeError?: (node: PipelineNode, error: Error) => void;
  /** 节点进入待审批状态时的回调 (用于前端弹窗) */
  onNodePendingApproval?: (node: PipelineNode) => void;
  /** 最大并行节点数 */
  maxParallel?: number;
  /** 超时时间 (ms) */
  timeoutMs?: number;
  /** 是否在首个失败时终止 */
  abortOnFirstFailure?: boolean;
  /** 用户全局画像 (透传给所有节点作为 System Prompt 上下文) */
  userProfile?: Record<string, unknown>;
}

/** 节点执行器类型 */
export type NodeExecutor = (
  node: PipelineNode,
  context: PipelineContext,
) => Promise<unknown>;

/** 管道执行上下文 */
export interface PipelineContext {
  /** 节点输出缓存 (上游输出供下游读取) */
  outputs: Map<string, unknown>;
  /** 全局变量 */
  variables: Record<string, unknown>;
  /** 已执行节点数 */
  executedCount: number;
  /** 开始时间 */
  startedAt: number;
  /** 用户全局画像 (角色、语气偏好等，供 Skill 作为 System Prompt 使用) */
  userProfile?: Record<string, unknown>;
}

// ============================================================================
// PipelineBuilder
// ============================================================================

export class PipelineBuilder {
  private nodes: PipelineNode[] = [];
  private edges: PipelineEdge[] = [];
  private entryNodeId = '';
  private nodeCounter = 0;

  /**
   * 从任务拆解结果自动构建 DAG 管道。
   */
  static fromDecomposition(
    pipelineName: string,
    subTasks: SubTask[],
    executionOrder: string[],
  ): SkillPipeline {
    const builder = new PipelineBuilder();

    // 为每个子任务创建节点
    const taskNodeMap = new Map<string, string>();
    for (const task of subTasks) {
      const nodeId = builder.addSkillNode(
        task.matchedSkillId,
        task.description,
        task.input,
      );
      taskNodeMap.set(task.id, nodeId);
    }

    // 创建边（依赖关系）
    for (const task of subTasks) {
      const targetNodeId = taskNodeMap.get(task.id)!;
      for (const depId of task.dependsOn) {
        const sourceNodeId = taskNodeMap.get(depId);
        if (sourceNodeId) {
          builder.addEdge(sourceNodeId, targetNodeId);
        }
      }
    }

    // 入口节点 = 执行顺序中的第一个
    if (executionOrder.length > 0) {
      const firstTaskId = executionOrder[0];
      const firstNodeId = taskNodeMap.get(firstTaskId);
      if (firstNodeId) {
        builder.setEntryNode(firstNodeId);
      }
    }

    // 如果只有一个节点，它就是入口
    if (!builder.entryNodeId && builder.nodes.length > 0) {
      builder.setEntryNode(builder.nodes[0].id);
    }

    return builder.build(pipelineName);
  }

  /** 构建最终管道 */
  build(name: string): SkillPipeline {
    return {
      id: `pipeline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      nodes: this.nodes,
      edges: this.edges,
      entryNodeId: this.entryNodeId,
      status: 'idle',
      createdAt: Date.now(),
    };
  }

  // ==========================================================================
  // Node builders
  // ==========================================================================

  addSkillNode(skillId: string, label: string, input?: Record<string, unknown>): string {
    const id = `node-${++this.nodeCounter}-${skillId}`;
    this.nodes.push({
      id,
      type: 'skill',
      label,
      skillId,
      input,
      status: 'pending',
    });
    return id;
  }

  addConditionNode(label: string, condition?: string): string {
    const id = `node-${++this.nodeCounter}-condition`;
    this.nodes.push({
      id,
      type: 'condition',
      label,
      status: 'pending',
    });
    return id;
  }

  addParallelNode(label: string): string {
    const id = `node-${++this.nodeCounter}-parallel`;
    this.nodes.push({
      id,
      type: 'parallel',
      label,
      status: 'pending',
    });
    return id;
  }

  addMergeNode(label: string): string {
    const id = `node-${++this.nodeCounter}-merge`;
    this.nodes.push({
      id,
      type: 'merge',
      label,
      status: 'pending',
    });
    return id;
  }

  // ==========================================================================
  // Edge builder
  // ==========================================================================

  addEdge(from: string, to: string, label?: string, condition?: string): void {
    this.edges.push({ from, to, label, condition });
  }

  setEntryNode(nodeId: string): void {
    this.entryNodeId = nodeId;
  }
}

// ============================================================================
// PipelineExecutor
// ============================================================================

export class PipelineExecutor {
  private context: PipelineContext = {
    outputs: new Map(),
    variables: {},
    executedCount: 0,
    startedAt: 0,
  };

  private aborted = false;

  /**
   * 执行一个 SkillPipeline。
   *
   * 支持多次调用（与 resumeNode 配合）：
   * - 首次调用：初始化上下文，从头执行
   * - 后续调用：跳过已完成的节点，从 pending 节点继续
   */
  async execute(
    pipeline: SkillPipeline,
    executor: NodeExecutor,
    options: PipelineExecuteOptions = {},
  ): Promise<PipelineExecutionResult> {
    // 仅在首次调用时重置上下文（已完成的节点保留结果用于下游读取）
    const isFirstRun = this.context.startedAt === 0;
    if (isFirstRun) {
      this.context = {
        outputs: new Map(),
        variables: {},
        executedCount: 0,
        startedAt: Date.now(),
        userProfile: options.userProfile,
      };
    }
    this.aborted = false;

    // 重新加载已完成的节点输出到上下文（用于 resume 后的下游节点）
    for (const node of pipeline.nodes) {
      if (node.status === 'completed' && node.result !== undefined) {
        this.context.outputs.set(node.id, node.result);
      }
    }

    // 计算拓扑层级（仅包含 pending 状态的节点）
    const levels = this.topologicalLevels(pipeline);

    // 逐层执行
    for (const level of levels) {
      if (this.aborted) break;

      // 只执行状态为 pending 的节点（跳过 completed/cancelled/pending_approval）
      const activeNodes = level.filter(n => n.status === 'pending');
      if (activeNodes.length === 0) continue;

      // 同一层级的节点可以并行执行
      const maxParallel = options.maxParallel || 5;
      const batches = this.chunkArray(activeNodes, maxParallel);

      for (const batch of batches) {
        const results = await Promise.allSettled(
          batch.map(node => this.executeNode(node, executor, options)),
        );

        // 检查失败
        for (let i = 0; i < results.length; i++) {
          const result = results[i];
          if (result.status === 'rejected') {
            if (options.abortOnFirstFailure) {
              this.aborted = true;
              break;
            }
          }
        }

        if (this.aborted) break;
      }

      // 如果当前层级有节点进入 pending_approval，暂停继续向下执行
      const hasPendingApproval = level.some(n => n.status === 'pending_approval');
      if (hasPendingApproval) break;
    }

    const allNodes = pipeline.nodes;
    const failedNodes = allNodes.filter(n => n.status === 'failed' || n.status === 'cancelled');
    const pendingNodes = allNodes.filter(n => n.status === 'pending_approval');
    const success = failedNodes.length === 0 && pendingNodes.length === 0;

    // 聚合输出
    let aggregatedOutput: unknown = undefined;
    const completedNodes = allNodes.filter(n => n.status === 'completed');
    if (completedNodes.length === 1) {
      aggregatedOutput = completedNodes[0].result;
    } else if (completedNodes.length > 1) {
      aggregatedOutput = Object.fromEntries(
        completedNodes.map(n => [n.id, n.result]),
      );
    }

    // 计算总 Token
    let totalTokensConsumed = 0;
    for (const node of allNodes) {
      if (node.result && typeof node.result === 'object') {
        const r = node.result as Record<string, unknown>;
        if (typeof r.tokensConsumed === 'number') {
          totalTokensConsumed += r.tokensConsumed;
        }
      }
    }

    const pendingApprovals = pendingNodes.map(n => n.id);
    const statusIcon = pendingApprovals.length > 0 ? '⏸️' : (success ? '✅' : '❌');
    const statusText = pendingApprovals.length > 0
      ? ` (${pendingApprovals.length} 个节点等待审批)`
      : '';

    return {
      pipelineId: pipeline.id,
      success,
      nodeResults: new Map(allNodes.map(n => [
        n.id,
        {
          skillId: n.skillId || '',
          success: n.status === 'completed',
          output: n.result,
          error: n.error,
          durationMs: n.completedAt && n.startedAt ? n.completedAt - n.startedAt : 0,
          tokensConsumed: 0,
        },
      ])),
      totalDurationMs: Date.now() - this.context.startedAt,
      totalTokensConsumed,
      aggregatedOutput,
      summary: `${statusIcon} Pipeline "${pipeline.name}": ${completedNodes.length}/${allNodes.length} nodes completed, ${failedNodes.length} failed${statusText} (${Date.now() - this.context.startedAt}ms)`,
      pendingApprovals,
    };
  }

  // ==========================================================================
  // Human-in-the-Loop
  // ==========================================================================

  /**
   * 恢复一个处于 pending_approval 状态的节点。
   *
   * @param pipeline  管道对象（与 execute 传入的相同引用）
   * @param nodeId    节点 ID
   * @param executor  节点执行器（与 execute 传入的相同）
   * @param options   管道执行选项
   * @param approved  是否批准
   * @param modifiedPayload  审批时修改的输入数据（覆盖原始 input）
   */
  async resumeNode(
    pipeline: SkillPipeline,
    nodeId: string,
    executor: NodeExecutor,
    options: PipelineExecuteOptions,
    approved: boolean,
    modifiedPayload?: Record<string, unknown>,
  ): Promise<PipelineExecutionResult> {
    const node = pipeline.nodes.find(n => n.id === nodeId);
    if (!node) {
      throw new Error(`[HITL] Node not found: ${nodeId}`);
    }
    if (node.status !== 'pending_approval') {
      throw new Error(`[HITL] Node "${nodeId}" is not awaiting approval (current: ${node.status})`);
    }

    if (approved) {
      // 批准：注入修改数据，清除审批标志，恢复为 pending 状态
      if (modifiedPayload) {
        node.input = { ...node.input, ...modifiedPayload };
        node.modifiedInput = modifiedPayload;
      }
      node.requireApproval = false;  // 已获批准，不再拦截
      node.status = 'pending';
      console.log(`[HITL] ${node.label}: ✅ 审批通过，继续执行`);
    } else {
      // 拒绝：取消该节点，递归取消所有下游依赖
      node.status = 'cancelled';
      node.error = 'Rejected by human reviewer';
      this.cascadeCancelDownstream(pipeline, nodeId);
      console.log(`[HITL] ${node.label}: ❌ 审批拒绝，已取消节点及下游`);
    }

    // 继续执行管道（跳过已完成节点和已取消节点）
    return this.execute(pipeline, executor, options);
  }

  /**
   * 递归取消指定节点的所有下游依赖节点。
   */
  private cascadeCancelDownstream(pipeline: SkillPipeline, fromNodeId: string): void {
    const downstream = pipeline.edges
      .filter(e => e.from === fromNodeId)
      .map(e => e.to);

    for (const toId of downstream) {
      const target = pipeline.nodes.find(n => n.id === toId);
      if (target && target.status === 'pending') {
        target.status = 'skipped';
        target.error = `Skipped: upstream node "${fromNodeId}" was cancelled`;
        this.cascadeCancelDownstream(pipeline, toId);
      }
    }
  }

  // ==========================================================================
  // Validation
  // ==========================================================================

  /**
   * 验证管道结构的合法性。
   */
  static validate(pipeline: SkillPipeline): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const nodeIds = new Set(pipeline.nodes.map(n => n.id));

    // 入口节点存在
    if (!nodeIds.has(pipeline.entryNodeId)) {
      errors.push(`Entry node "${pipeline.entryNodeId}" not found in nodes`);
    }

    // 边引用的节点存在
    for (const edge of pipeline.edges) {
      if (!nodeIds.has(edge.from)) {
        errors.push(`Edge references non-existent source node: "${edge.from}"`);
      }
      if (!nodeIds.has(edge.to)) {
        errors.push(`Edge references non-existent target node: "${edge.to}"`);
      }
    }

    // 检测死节点 (没有入边也没有出边，且不是唯一节点)
    if (pipeline.nodes.length > 1) {
      const hasInEdge = new Set<string>();
      const hasOutEdge = new Set<string>();
      for (const edge of pipeline.edges) {
        hasInEdge.add(edge.to);
        hasOutEdge.add(edge.from);
      }
      for (const node of pipeline.nodes) {
        if (!hasInEdge.has(node.id) && !hasOutEdge.has(node.id)) {
          errors.push(`Orphan node detected: "${node.id}" has no connections`);
        }
      }
    }

    // 检测简单循环
    const cycle = PipelineExecutor.detectCycle(pipeline);
    if (cycle) {
      errors.push(`Cycle detected: ${cycle.join(' → ')}`);
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * 检测 DAG 中的环。
   */
  static detectCycle(pipeline: SkillPipeline): string[] | null {
    const adj = new Map<string, string[]>();
    for (const edge of pipeline.edges) {
      if (!adj.has(edge.from)) adj.set(edge.from, []);
      adj.get(edge.from)!.push(edge.to);
    }

    const WHITE = 0, GRAY = 1, BLACK = 2;
    const color = new Map<string, number>();
    const parent = new Map<string, string>();

    for (const node of pipeline.nodes) {
      color.set(node.id, WHITE);
    }

    const dfs = (u: string): string[] | null => {
      color.set(u, GRAY);
      const neighbors = adj.get(u) || [];
      for (const v of neighbors) {
        const vColor = color.get(v) || WHITE;
        if (vColor === GRAY) {
          // 找到环
          const cycle: string[] = [v, u];
          let cur = u;
          while (parent.has(cur) && parent.get(cur) !== v) {
            cur = parent.get(cur)!;
            cycle.push(cur);
          }
          cycle.push(v);
          return cycle.reverse();
        }
        if (vColor === WHITE) {
          parent.set(v, u);
          const cycle = dfs(v);
          if (cycle) return cycle;
        }
      }
      color.set(u, BLACK);
      return null;
    };

    for (const node of pipeline.nodes) {
      if ((color.get(node.id) || WHITE) === WHITE) {
        const cycle = dfs(node.id);
        if (cycle) return cycle;
      }
    }

    return null;
  }

  // ==========================================================================
  // Visualization
  // ==========================================================================

  /**
   * 导出 Mermaid 流程图。
   */
  static toMermaid(pipeline: SkillPipeline): string {
    const lines: string[] = ['```mermaid', 'graph TD'];
    const nodeLabels = new Map<string, string>();

    for (const node of pipeline.nodes) {
      const label = node.label.replace(/"/g, '\\"');
      const shortId = node.id.replace(/[^a-zA-Z0-9]/g, '_');
      nodeLabels.set(node.id, shortId);

      let shape: string;
      switch (node.type) {
        case 'condition':
          shape = `{"${label}"}`;
          break;
        case 'parallel':
          shape = `[\\"${label}"/]`;
          break;
        case 'merge':
          shape = `>"${label}"]`;
          break;
        default:
          shape = `["${label}"]`;
      }
      lines.push(`    ${shortId}${shape}`);
    }

    for (const edge of pipeline.edges) {
      const from = nodeLabels.get(edge.from) || edge.from;
      const to = nodeLabels.get(edge.to) || edge.to;
      const label = edge.label ? `|"${edge.label}"|` : '';
      lines.push(`    ${from} -->${label} ${to}`);
    }

    lines.push('```');
    return lines.join('\n');
  }

  // ==========================================================================
  // Private helpers
  // ==========================================================================

  private async executeNode(
    node: PipelineNode,
    executor: NodeExecutor,
    options: PipelineExecuteOptions,
  ): Promise<void> {
    // --- Human-in-the-Loop Gateway ---
    if (node.requireApproval) {
      node.status = 'pending_approval';
      options.onNodePendingApproval?.(node);
      console.log(`[HITL] ${node.label}: 等待人工审批`);
      return;
    }
    // ---------------------------------

    // --- Prompt Cache Gateway ---
    // 如果节点启用缓存，先查询缓存。命中则直接返回，跳过 executor 调用。
    let cacheKey = '';
    if (node.cacheable) {
      const promptCache = getPromptCache();
      cacheKey = promptCache.computeKey(node.skillId, node.input);
      const cached = promptCache.get(cacheKey);

      if (cached !== null) {
        node.result = cached;
        node.cachedResult = true;
        node.status = 'completed';
        node.completedAt = Date.now();
        this.context.outputs.set(node.id, cached);
        this.context.executedCount++;
        console.log(`[PromptCache] ${node.label}: 🎯 缓存命中 (key=${cacheKey.slice(0, 12)}...)`);
        options.onNodeComplete?.(node);
        return;
      }
    }
    // ------------------------------

    node.status = 'running';
    node.startedAt = Date.now();
    options.onNodeStart?.(node);

    try {
      node.result = await executor(node, this.context);
      node.status = 'completed';
      node.completedAt = Date.now();

      // --- Prompt Cache Store ---
      if (node.cacheable && cacheKey) {
        const promptCache = getPromptCache();
        const ttl = node.cacheTTL ?? 300_000; // 默认 5 分钟
        promptCache.set(cacheKey, node.result, ttl);
        console.log(`[PromptCache] ${node.label}: 💾 写入缓存 (key=${cacheKey.slice(0, 12)}..., ttl=${ttl}ms)`);
      }
      // --------------------------

      // --- Context Compressor Gateway ---
      const downstreamOutput = this.compressIfEnabled(node);
      this.context.outputs.set(node.id, downstreamOutput);
      // ----------------------------------

      this.context.executedCount++;
      options.onNodeComplete?.(node);
    } catch (error) {
      node.status = 'failed';
      node.error = error instanceof Error ? error.message : String(error);
      node.completedAt = Date.now();
      options.onNodeError?.(node, error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * 计算拓扑排序层级 (同一层级的节点可以并行)。
   *
   * 仅包含 status === 'pending' 的节点。
   * 已完成的节点视为"已满足的依赖"，其出边不计入下游入度。
   */
  private topologicalLevels(pipeline: SkillPipeline): PipelineNode[][] {
    const nodeMap = new Map(pipeline.nodes.map(n => [n.id, n]));
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();

    // 初始化（仅 pending 节点参与调度）
    for (const node of pipeline.nodes) {
      inDegree.set(node.id, 0);
      adj.set(node.id, []);
    }

    // 构建邻接表和入度
    // 已完成/已取消节点的出边不计入依赖（下游节点可以自由调度）
    for (const edge of pipeline.edges) {
      if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue;

      const fromNode = nodeMap.get(edge.from)!;
      const toNode = nodeMap.get(edge.to)!;

      // 跳过非活跃依赖（已完成/已取消的节点视为已满足）
      if (fromNode.status === 'completed') continue;
      if (fromNode.status === 'cancelled' || fromNode.status === 'skipped') continue;
      // 跳过非活跃目标（已取消的下游节点不再参与调度）
      if (toNode.status === 'cancelled' || toNode.status === 'skipped') continue;
      // pending_approval 节点的出边仍计入（下游应等待审批结果）
      if (toNode.status === 'completed') continue;

      adj.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1);
    }

    // BFS 分层
    const levels: PipelineNode[][] = [];
    const queue: string[] = [];

    // 入口节点和所有入度为 0 的节点
    for (const [nodeId, degree] of inDegree) {
      if (degree === 0) queue.push(nodeId);
    }

    while (queue.length > 0) {
      const levelSize = queue.length;
      const level: PipelineNode[] = [];

      for (let i = 0; i < levelSize; i++) {
        const nodeId = queue.shift()!;
        const node = nodeMap.get(nodeId);
        if (node) level.push(node);

        for (const neighbor of adj.get(nodeId) || []) {
          const newDegree = (inDegree.get(neighbor) || 1) - 1;
          inDegree.set(neighbor, newDegree);
          if (newDegree === 0) {
            queue.push(neighbor);
          }
        }
      }

      if (level.length > 0) levels.push(level);
    }

    return levels;
  }

  private chunkArray<T>(arr: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }

  /**
   * 对节点输出执行上下文压缩 (仅在节点启用 compress 时生效)。
   *
   * 原始完整输出保留在 node.result 中供调试或日志使用，
   * 压缩后的精简版本写入 context.outputs 供下游节点消费。
   */
  private compressIfEnabled(node: PipelineNode): unknown {
    if (!node.compress) {
      return node.result;
    }

    const compressor = getCompressor();
    const result: CompressResult = compressor.compress(node.result, node.compressOptions);

    // 仅在确实进行了压缩时打印日志
    if (result.originalLength !== result.compressedLength) {
      const reduction = result.originalLength > 0
        ? ((1 - result.compressedLength / result.originalLength) * 100).toFixed(0)
        : 0;
      console.log(
        `[ContextCompressor] ${node.label}: ` +
        `${result.originalLength} → ${result.compressedLength} chars ` +
        `(-${reduction}%) [truncated=${result.truncated}] ` +
        `(${result.durationMs}ms)`,
      );
    }

    return result.output;
  }
}
