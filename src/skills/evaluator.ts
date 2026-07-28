/**
 * SkillDesk — SkillEvaluator
 *
 * 技能质量评估系统：对已注册技能进行多维度评估，产出质量报告。
 *
 * 评估维度：
 * - 完整性 (Completeness): 必填字段、示例、测试覆盖率
 * - 可用性 (Usability): 触发器覆盖、关键词丰富度、错误处理
 * - 效率 (Efficiency): Token 消耗、执行速度
 * - 可靠性 (Reliability): 成功率、错误率趋势
 * - 安全性 (Security): 依赖项、权限声明
 */

import type { SkillManifest, SkillMetrics, SkillValidationResult } from './types';
import type { SkillRegistry } from './registry';

// ============================================================================
// Types
// ============================================================================

export interface SkillQualityReport {
  /** 技能 ID */
  skillId: string;
  /** 技能名称 */
  skillName: string;
  /** 总分 (0-100) */
  overallScore: number;
  /** 各维度得分 */
  dimensions: QualityDimension[];
  /** 质量等级 */
  grade: QualityGrade;
  /** 改进建议 */
  suggestions: Suggestion[];
  /** 评估时间 */
  evaluatedAt: number;
}

export interface QualityDimension {
  /** 维度名称 */
  name: string;
  /** 得分 (0-100) */
  score: number;
  /** 权重 */
  weight: number;
  /** 详细说明 */
  details: string[];
}

export interface Suggestion {
  /** 严重程度 */
  severity: 'critical' | 'high' | 'medium' | 'low';
  /** 影响维度 */
  dimension: string;
  /** 建议内容 */
  message: string;
  /** 自动修复是否可行 */
  autoFixable: boolean;
}

export type QualityGrade = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';

// ============================================================================
// Evaluation weights
// ============================================================================

const DEFAULT_WEIGHTS = {
  completeness: 0.25,   // 完整性
  usability: 0.25,      // 可用性
  efficiency: 0.15,     // 效率
  reliability: 0.20,    // 可靠性
  security: 0.15,       // 安全性
};

// ============================================================================
// SkillEvaluator
// ============================================================================

export class SkillEvaluator {
  constructor(private weights = DEFAULT_WEIGHTS) {}

  /**
   * 对单个技能进行评估。
   */
  evaluate(skill: SkillManifest, validation?: SkillValidationResult): SkillQualityReport {
    const dimensions: QualityDimension[] = [
      this.evaluateCompleteness(skill, validation),
      this.evaluateUsability(skill),
      this.evaluateEfficiency(skill),
      this.evaluateReliability(skill),
      this.evaluateSecurity(skill),
    ];

    // 加权总分
    let overallScore = 0;
    for (const dim of dimensions) {
      overallScore += dim.score * dim.weight;
    }
    overallScore = Math.round(overallScore);

    // 等级评定
    const grade = this.scoreToGrade(overallScore);

    // 生成建议
    const suggestions = this.generateSuggestions(skill, dimensions);

    return {
      skillId: skill.id,
      skillName: skill.name,
      overallScore,
      dimensions,
      grade,
      suggestions,
      evaluatedAt: Date.now(),
    };
  }

  /**
   * 批量评估所有已注册技能。
   */
  evaluateAll(registry: SkillRegistry): SkillQualityReport[] {
    return registry.getAll().map(s => this.evaluate(s));
  }

  /**
   * 获取注册表中技能的整体质量摘要。
   */
  summarizeAll(registry: SkillRegistry): {
    total: number;
    averageScore: number;
    gradeDistribution: Record<QualityGrade, number>;
    topPerformers: string[];
    needsAttention: string[];
  } {
    const reports = this.evaluateAll(registry);
    const total = reports.length;

    if (total === 0) {
      return {
        total: 0, averageScore: 0,
        gradeDistribution: { 'A+': 0, A: 0, B: 0, C: 0, D: 0, F: 0 },
        topPerformers: [], needsAttention: [],
      };
    }

    const avgScore = Math.round(
      reports.reduce((s, r) => s + r.overallScore, 0) / total,
    );

    const gradeDistribution: Record<QualityGrade, number> = {
      'A+': 0, A: 0, B: 0, C: 0, D: 0, F: 0,
    };
    for (const r of reports) {
      gradeDistribution[r.grade]++;
    }

    const sorted = [...reports].sort((a, b) => b.overallScore - a.overallScore);
    const topPerformers = sorted.slice(0, 3).map(r => r.skillName);
    const needsAttention = sorted
      .filter(r => r.overallScore < 60)
      .map(r => r.skillName);

    return { total, averageScore: avgScore, gradeDistribution, topPerformers, needsAttention };
  }

  // ==========================================================================
  // Dimension Evaluators
  // ==========================================================================

  private evaluateCompleteness(
    skill: SkillManifest,
    validation?: SkillValidationResult,
  ): QualityDimension {
    let score = 100;
    const details: string[] = [];
    const deductions: Array<[number, string]> = [];

    if (!skill.description || skill.description.length < 10) {
      deductions.push([10, 'Description too short (< 10 chars)']);
    }
    if (!skill.readme || (skill.readme.length < 50)) {
      deductions.push([15, 'Missing or insufficient README']);
    }
    if (!skill.examples || skill.examples.length === 0) {
      deductions.push([20, 'No usage examples']);
    }
    if (!skill.inputSchema) {
      deductions.push([10, 'No input schema defined']);
    }
    if (!skill.outputSchema) {
      deductions.push([10, 'No output schema defined']);
    }
    if (!skill.author) {
      deductions.push([5, 'Author not specified']);
    }
    if (validation && validation.errors.length > 0) {
      deductions.push([validation.errors.length * 15, `${validation.errors.length} validation error(s)`]);
    }

    for (const [deduction, reason] of deductions) {
      score -= deduction;
      details.push(`- ${deduction} points: ${reason}`);
    }

    return {
      name: 'Completeness',
      score: Math.max(0, score),
      weight: this.weights.completeness,
      details: details.length > 0 ? details : ['All completeness checks passed'],
    };
  }

  private evaluateUsability(skill: SkillManifest): QualityDimension {
    let score = 100;
    const details: string[] = [];

    if (skill.triggers.length === 0) {
      score -= 30;
      details.push('- 30 points: No triggers (skill undiscoverable)');
    } else if (skill.triggers.length < 3) {
      score -= 15;
      details.push('- 15 points: Few triggers (< 3), consider adding more');
    } else {
      details.push(`✓ ${skill.triggers.length} triggers defined`);
    }

    if (skill.keywords.length === 0) {
      score -= 20;
      details.push('- 20 points: No keywords (poor search discoverability)');
    } else if (skill.keywords.length < 5) {
      score -= 10;
      details.push('- 10 points: Few keywords (< 5)');
    } else {
      details.push(`✓ ${skill.keywords.length} keywords defined`);
    }

    if (skill.tools.length === 0) {
      score -= 15;
      details.push('- 15 points: No tools (skill is prompt-only)');
    } else {
      details.push(`✓ ${skill.tools.length} tool(s) available`);
    }

    return {
      name: 'Usability',
      score: Math.max(0, score),
      weight: this.weights.usability,
      details: details.length > 0 ? details : ['All usability checks passed'],
    };
  }

  private evaluateEfficiency(skill: SkillManifest): QualityDimension {
    const metrics = skill.metrics;
    let score = 70; // 默认基础分
    const details: string[] = [];

    if (metrics && metrics.totalExecutions > 0) {
      // Token 效率
      if (metrics.avgTokensConsumed > 10000) {
        score -= 20;
        details.push(`- 20 points: High avg tokens (${metrics.avgTokensConsumed.toLocaleString()})`);
      } else if (metrics.avgTokensConsumed > 5000) {
        score -= 10;
        details.push(`- 10 points: Moderate avg tokens (${metrics.avgTokensConsumed.toLocaleString()})`);
      } else {
        score += 15;
        details.push(`+ 15 points: Efficient token usage (${metrics.avgTokensConsumed.toLocaleString()} avg)`);
      }

      // 速度
      if (metrics.avgDurationMs > 30000) {
        score -= 15;
        details.push(`- 15 points: Slow execution (${(metrics.avgDurationMs / 1000).toFixed(1)}s avg)`);
      } else if (metrics.avgDurationMs > 10000) {
        score -= 5;
        details.push(`- 5 points: Moderate speed (${(metrics.avgDurationMs / 1000).toFixed(1)}s avg)`);
      } else {
        score += 10;
        details.push(`+ 10 points: Fast execution (${(metrics.avgDurationMs / 1000).toFixed(1)}s avg)`);
      }
    } else {
      details.push('No execution data yet — baseline score');
    }

    return {
      name: 'Efficiency',
      score: Math.max(0, Math.min(100, score)),
      weight: this.weights.efficiency,
      details,
    };
  }

  private evaluateReliability(skill: SkillManifest): QualityDimension {
    const metrics = skill.metrics;
    let score = 50; // 默认
    const details: string[] = [];

    if (metrics && metrics.totalExecutions > 0) {
      if (metrics.successRate >= 0.95) {
        score += 40;
        details.push(`+ 40 points: Excellent success rate (${(metrics.successRate * 100).toFixed(0)}%)`);
      } else if (metrics.successRate >= 0.8) {
        score += 30;
        details.push(`+ 30 points: Good success rate (${(metrics.successRate * 100).toFixed(0)}%)`);
      } else if (metrics.successRate >= 0.6) {
        score += 15;
        details.push(`+ 15 points: Acceptable success rate (${(metrics.successRate * 100).toFixed(0)}%)`);
      } else {
        score -= 10;
        details.push(`- 10 points: Low success rate (${(metrics.successRate * 100).toFixed(0)}%)`);
      }

      // 执行次数
      if (metrics.totalExecutions >= 100) {
        score += 10;
        details.push(`+ 10 points: Battle-tested (${metrics.totalExecutions}+ executions)`);
      } else if (metrics.totalExecutions >= 10) {
        score += 5;
        details.push(`+ 5 points: Reasonable usage (${metrics.totalExecutions} executions)`);
      } else {
        details.push(`${metrics.totalExecutions} executions — needs more data`);
      }
    } else {
      details.push('No execution data — cannot assess reliability');
    }

    return {
      name: 'Reliability',
      score: Math.max(0, Math.min(100, score)),
      weight: this.weights.reliability,
      details,
    };
  }

  private evaluateSecurity(skill: SkillManifest): QualityDimension {
    let score = 85;
    const details: string[] = [];

    // 检查依赖数量
    const requiredDeps = skill.dependencies.filter(d => d.required);
    if (requiredDeps.length > 5) {
      score -= 15;
      details.push(`- 15 points: Many required dependencies (${requiredDeps.length})`);
    } else if (requiredDeps.length > 3) {
      score -= 5;
      details.push(`- 5 points: Moderate dependencies (${requiredDeps.length})`);
    } else {
      details.push(`✓ ${requiredDeps.length} required dependencies`);
    }

    // 检查是否需要审批的工具
    const approvalTools = skill.tools.filter(t => t.requiresApproval);
    if (approvalTools.length > 0) {
      score += 5;
      details.push(`+ 5 points: ${approvalTools.length} tool(s) require user approval`);
    }

    // 检查是否有网络/文件访问权限
    const hasNetworkTools = skill.tools.some(t =>
      t.name.includes('fetch') || t.name.includes('http') || t.name.includes('api'),
    );
    if (hasNetworkTools) {
      score -= 5;
      details.push('- 5 points: Network access tools detected');
    }

    return {
      name: 'Security',
      score: Math.max(0, Math.min(100, score)),
      weight: this.weights.security,
      details: details.length > 0 ? details : ['Basic security checks passed'],
    };
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  private scoreToGrade(score: number): QualityGrade {
    if (score >= 95) return 'A+';
    if (score >= 85) return 'A';
    if (score >= 70) return 'B';
    if (score >= 55) return 'C';
    if (score >= 40) return 'D';
    return 'F';
  }

  private generateSuggestions(
    skill: SkillManifest,
    dimensions: QualityDimension[],
  ): Suggestion[] {
    const suggestions: Suggestion[] = [];

    for (const dim of dimensions) {
      if (dim.score < 60) {
        suggestions.push({
          severity: 'high',
          dimension: dim.name,
          message: `"${dim.name}" score is ${dim.score}/100. ${dim.details[0] || 'Needs improvement.'}`,
          autoFixable: false,
        });
      }
    }

    if (!skill.triggers || skill.triggers.length === 0) {
      suggestions.push({
        severity: 'critical',
        dimension: 'Usability',
        message: 'Add at least 3 natural language triggers so users can discover this skill.',
        autoFixable: false,
      });
    }

    if (!skill.examples || skill.examples.length === 0) {
      suggestions.push({
        severity: 'medium',
        dimension: 'Completeness',
        message: 'Add 1-2 usage examples showing input and expected output.',
        autoFixable: false,
      });
    }

    return suggestions;
  }
}
