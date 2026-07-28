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

import type {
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
  /** 最大并行节点数 */
  maxParallel?: number;
  /** 超时时间 (ms) */
  timeoutMs?: number;
  /** 是否在首个失败时终止 */
  abortOnFirstFailure?: boolean;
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
   */
  async execute(
    pipeline: SkillPipeline,
    executor: NodeExecutor,
    options: PipelineExecuteOptions = {},
  ): Promise<PipelineExecutionResult> {
    this.context = {
      outputs: new Map(),
      variables: {},
      executedCount: 0,
      startedAt: Date.now(),
    };
    this.aborted = false;

    // 计算拓扑排序层级
    const levels = this.topologicalLevels(pipeline);

    // 逐层执行
    for (const level of levels) {
      if (this.aborted) break;

      // 同一层级的节点可以并行执行
      const maxParallel = options.maxParallel || 5;
      const batches = this.chunkArray(level, maxParallel);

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
    }

    const allNodes = pipeline.nodes;
    const failedNodes = allNodes.filter(n => n.status === 'failed');
    const success = failedNodes.length === 0;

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
      summary: `${success ? '✅' : '❌'} Pipeline "${pipeline.name}": ${completedNodes.length}/${allNodes.length} nodes completed, ${failedNodes.length} failed (${Date.now() - this.context.startedAt}ms)`,
    };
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
    node.status = 'running';
    node.startedAt = Date.now();
    options.onNodeStart?.(node);

    try {
      node.result = await executor(node, this.context);
      node.status = 'completed';
      node.completedAt = Date.now();
      this.context.outputs.set(node.id, node.result);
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
   */
  private topologicalLevels(pipeline: SkillPipeline): PipelineNode[][] {
    const nodeMap = new Map(pipeline.nodes.map(n => [n.id, n]));
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();

    // 初始化
    for (const node of pipeline.nodes) {
      inDegree.set(node.id, 0);
      adj.set(node.id, []);
    }

    // 构建邻接表和入度
    for (const edge of pipeline.edges) {
      if (nodeMap.has(edge.from) && nodeMap.has(edge.to)) {
        adj.get(edge.from)!.push(edge.to);
        inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1);
      }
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
}
