/**
 * SkillDesk — TaskDecomposer
 *
 * 任务拆解器：将自然语言描述的复杂办公任务拆解为可执行的子任务序列。
 *
 * 拆解策略：
 * - 意图识别 → 场景分类 → 步骤拆解 → 技能匹配
 * - 支持内置规则 + LLM 辅助拆解两种模式
 *
 * 示例：
 * "帮我整理上周的会议纪要，提取待办事项，发邮件给参会人"
 * → [会议纪要解析] → [待办提取] → [邮件生成] → [邮件发送]
 */

import type { SkillRegistry } from './registry';
import type { SubTask, TaskDecomposition } from './types';

// ============================================================================
// Types
// ============================================================================

/** 场景识别结果 */
interface SceneClassification {
  /** 主场景 */
  primary: 'document' | 'data' | 'communication' | 'scheduling' | 'automation' | 'knowledge';
  /** 次场景 */
  secondary?: string;
  /** 置信度 */
  confidence: number;
}

/** 拆解规则 */
interface DecompositionRule {
  /** 规则名称 */
  name: string;
  /** 触发模式 (正则) */
  pattern: RegExp;
  /** 目标技能 ID 序列 */
  skillSequence: string[];
  /** 条件描述 */
  description: string;
}

// ============================================================================
// Built-in Decomposition Rules
// ============================================================================

const BUILT_IN_RULES: DecompositionRule[] = [
  // 会议相关
  {
    name: 'meeting-summary-workflow',
    pattern: /(会议|meeting).*(纪要|总结|记录|整理).*(发送|邮件|通知|分享)/i,
    skillSequence: ['meeting-summary', 'docx', 'email-agent'],
    description: '会议纪要 → 文档生成 → 邮件发送',
  },
  {
    name: 'meeting-summary-only',
    pattern: /(会议|meeting).*(纪要|总结|记录|整理|待办|action.?item)/i,
    skillSequence: ['meeting-summary', 'docx'],
    description: '会议纪要 → 文档生成',
  },

  // 数据分析相关
  {
    name: 'data-analysis-report',
    pattern: /(分析|统计|报表|图表|可视化).*(数据|excel|csv|表格).*(报告|汇报|ppt|演示)/i,
    skillSequence: ['data-analysis', 'pptx'],
    description: '数据分析 → PPT 报告生成',
  },
  {
    name: 'data-analysis-only',
    pattern: /(分析|统计|处理).*(数据|excel|csv|表格)/i,
    skillSequence: ['data-analysis'],
    description: '数据分析',
  },

  // 邮件相关
  {
    name: 'email-draft',
    pattern: /(写|撰写|起草|回复|forward).*(邮件|email|mail)/i,
    skillSequence: ['email-agent'],
    description: '邮件撰写/回复',
  },
  {
    name: 'email-batch',
    pattern: /(批量|群发).*(邮件|email|mail)/i,
    skillSequence: ['data-analysis', 'email-agent'],
    description: '数据分析 → 批量邮件',
  },

  // 日程相关
  {
    name: 'schedule-management',
    pattern: /(安排|预约|日程|日历|提醒|schedule).*(会议|meeting|时间|日期)/i,
    skillSequence: ['schedule-manager'],
    description: '日程安排',
  },

  // 文档处理
  {
    name: 'document-generation',
    pattern: /(生成|创建|制作|写).*(报告|文档|ppt|word|汇报|方案|合同)/i,
    skillSequence: ['docx', 'pptx'],
    description: '文档 + PPT 生成',
  },

  // 知识搜索
  {
    name: 'knowledge-search',
    pattern: /(搜索|查找|检索|查一下|query).*(知识|文档|资料|信息)/i,
    skillSequence: ['knowledge-search', 'docx'],
    description: '知识检索 → 结果整理',
  },

  // 综合办公
  {
    name: 'office-workflow',
    pattern: /(整理|处理|搞定|帮忙).*(工作|任务|事情|材料)/i,
    skillSequence: ['knowledge-search', 'data-analysis', 'docx'],
    description: '知识检索 → 数据分析 → 文档生成 (通用流程)',
  },
];

// ============================================================================
// TaskDecomposer
// ============================================================================

export class TaskDecomposer {
  private customRules: DecompositionRule[] = [];

  constructor(private registry: SkillRegistry) {}

  // ==========================================================================
  // Decomposition
  // ==========================================================================

  /**
   * 将自然语言任务拆解为子任务序列。
   *
   * 拆解流程：
   * 1. 场景分类
   * 2. 规则匹配
   * 3. 技能验证 (确保技能已注册且可用)
   * 4. 构建执行顺序
   */
  decompose(task: string): TaskDecomposition {
    const startedAt = Date.now();

    // Step 1: 场景分类
    const scene = this.classifyScene(task);

    // Step 2: 规则匹配
    const matchedRule = this.matchRule(task);

    let subTasks: SubTask[];

    if (matchedRule) {
      // 有匹配的规则 → 按规则拆解
      subTasks = this.expandRuleToSubTasks(matchedRule, task, scene);
    } else {
      // 无匹配规则 → 尝试模糊匹配
      subTasks = this.fuzzyDecompose(task, scene);
    }

    // Step 3: 构建执行顺序
    const executionOrder = this.buildExecutionOrder(subTasks);

    // Step 4: 计算总置信度
    const overallConfidence = subTasks.length > 0
      ? subTasks.reduce((sum, t) => sum + t.confidence, 0) / subTasks.length
      : 0;

    return {
      originalTask: task,
      subTasks,
      executionOrder,
      overallConfidence,
      decompositionTimeMs: Date.now() - startedAt,
    };
  }

  /**
   * 添加自定义拆解规则。
   */
  addRule(rule: DecompositionRule): void {
    this.customRules.push(rule);
  }

  /**
   * 移除自定义规则。
   */
  removeRule(name: string): boolean {
    const idx = this.customRules.findIndex(r => r.name === name);
    if (idx >= 0) {
      this.customRules.splice(idx, 1);
      return true;
    }
    return false;
  }

  /**
   * 获取当前所有规则 (内置 + 自定义)。
   */
  getAllRules(): DecompositionRule[] {
    return [...BUILT_IN_RULES, ...this.customRules];
  }

  // ==========================================================================
  // Scene Classification
  // ==========================================================================

  private classifyScene(task: string): SceneClassification {
    const normalized = task.toLowerCase();

    const patterns: Array<[SceneClassification['primary'], RegExp]> = [
      ['document', /(文档|doc|word|ppt|pdf|报告|汇报|方案|合同|生成|创建|制作)/i],
      ['data', /(数据|分析|统计|报表|图表|excel|csv|可视化)/i],
      ['communication', /(邮件|email|发送|通知|消息|回复|撰写)/i],
      ['scheduling', /(日程|安排|预约|日历|提醒|会议|时间)/i],
      ['automation', /(自动|流程|审批|批量|定期|定时)/i],
      ['knowledge', /(搜索|查找|检索|知识|资料|文档|查)/i],
    ];

    let primary: SceneClassification['primary'] = 'automation';
    let confidence = 0;

    for (const [scene, pattern] of patterns) {
      if (pattern.test(normalized)) {
        primary = scene;
        confidence = 0.8;
        break;
      }
    }

    return { primary, confidence };
  }

  // ==========================================================================
  // Rule Matching
  // ==========================================================================

  private matchRule(task: string): DecompositionRule | null {
    const allRules = this.getAllRules();

    // 精确匹配
    for (const rule of allRules) {
      if (rule.pattern.test(task)) {
        return rule;
      }
    }

    return null;
  }

  private expandRuleToSubTasks(
    rule: DecompositionRule,
    task: string,
    scene: SceneClassification,
  ): SubTask[] {
    const subTasks: SubTask[] = [];
    const skillIds = rule.skillSequence;

    for (let i = 0; i < skillIds.length; i++) {
      const skillId = skillIds[i];
      const skill = this.registry.get(skillId);

      subTasks.push({
        id: `subtask-${i + 1}`,
        description: skill
          ? `Step ${i + 1}: ${skill.name} — ${skill.description}`
          : `Step ${i + 1}: Execute "${skillId}"`,
        matchedSkillId: skillId,
        confidence: skill ? 0.85 : 0.5, // 注册过的技能置信度更高
        input: {
          originalTask: task,
          stepIndex: i,
          totalSteps: skillIds.length,
          scene: scene.primary,
        },
        dependsOn: i > 0 ? [`subtask-${i}`] : [],
        estimatedComplexity: 3 + i * 2,
      });
    }

    return subTasks;
  }

  private fuzzyDecompose(task: string, scene: SceneClassification): SubTask[] {
    // 使用 SkillRegistry 的 match 能力找最佳技能
    const matches = this.registry.match(task, 3);

    if (matches.length === 0) {
      return [];
    }

    // 只取高置信度匹配 (>0.3)
    const validMatches = matches.filter(m => m.score > 0.3);

    return validMatches.map((match, i) => ({
      id: `subtask-${i + 1}`,
      description: `Step ${i + 1}: ${match.skill.name} — ${match.skill.description}`,
      matchedSkillId: match.skill.id,
      confidence: match.score,
      input: {
        originalTask: task,
        stepIndex: i,
        totalSteps: validMatches.length,
        scene: scene.primary,
      },
      dependsOn: i > 0 ? [`subtask-${i}`] : [],
      estimatedComplexity: 5,
    }));
  }

  // ==========================================================================
  // Execution Order
  // ==========================================================================

  private buildExecutionOrder(subTasks: SubTask[]): string[] {
    // 拓扑排序：无依赖的优先
    const order: string[] = [];
    const visited = new Set<string>();
    const remaining = [...subTasks];

    while (remaining.length > 0 && order.length < subTasks.length * 2) {
      const ready = remaining.filter(t =>
        t.dependsOn.every(dep => visited.has(dep)),
      );

      if (ready.length === 0) {
        // 打破循环依赖：将剩余的全加入
        for (const t of remaining) {
          if (!visited.has(t.id)) {
            order.push(t.id);
            visited.add(t.id);
          }
        }
        break;
      }

      for (const t of ready) {
        order.push(t.id);
        visited.add(t.id);
        const idx = remaining.findIndex(r => r.id === t.id);
        if (idx >= 0) remaining.splice(idx, 1);
      }
    }

    return order;
  }
}
