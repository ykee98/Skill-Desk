/**
 * SkillDesk — IPC Handlers
 *
 * 将 SkillDesk 架构暴露给 Renderer (React UI) 通过 Electron IPC。
 * 与原有 skills:handlers 并行运行，互不冲突。
 *
 * IPC 通道:
 *   skilldesk:registry:list       → 列出所有已注册技能
 *   skilldesk:registry:match      → 智能匹配意图
 *   skilldesk:registry:query      → 高级查询
 *   skilldesk:decompose:task      → 任务拆解
 *   skilldesk:pipeline:build      → 从子任务构建管道
 *   skilldesk:pipeline:validate   → 验证管道合法性
 *   skilldesk:evaluate:skill      → 评估单个技能
 *   skilldesk:evaluate:all        → 评估所有技能
 *   skilldesk:evaluate:summary    → 质量摘要
 *   skilldesk:pipeline:mermaid    → 导出 Mermaid 图
 */

import { ipcMain } from 'electron';

import { TaskDecomposer } from '../../skills/decomposer';
import { SkillEvaluator } from '../../skills/evaluator';
import { PipelineBuilder, PipelineExecutor } from '../../skills/pipeline';
import { getSkillRegistry } from '../../skills/registry';
import type { SkillManifest, SubTask } from '../../skills/types';

// ============================================================================
// SkillDesk IPC Registration
// ============================================================================

export function registerSkillDeskHandlers(): void {
  const registry = getSkillRegistry();
  const decomposer = new TaskDecomposer(registry);
  const evaluator = new SkillEvaluator();

  // --------------------------------------------------------------------------
  // Registry
  // --------------------------------------------------------------------------

  /** 列出所有已注册技能（SkillDesk 格式） */
  ipcMain.handle('skilldesk:registry:list', () => {
    try {
      const skills = registry.getAll();
      return { success: true, skills, total: skills.length };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 注册技能 */
  ipcMain.handle('skilldesk:registry:register', (_event, manifest: SkillManifest) => {
    try {
      const result = registry.register(manifest);
      return {
        success: result.valid,
        validation: result,
        skills: result.valid ? registry.getAll() : undefined,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 注销技能 */
  ipcMain.handle('skilldesk:registry:unregister', (_event, skillId: string) => {
    try {
      const removed = registry.unregister(skillId);
      return { success: removed, skills: registry.getAll() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 智能匹配意图 → 技能 */
  ipcMain.handle('skilldesk:registry:match', (_event, intent: string, topK?: number) => {
    try {
      const matches = registry.match(intent, topK || 5);
      return { success: true, matches, count: matches.length };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 高级查询 */
  ipcMain.handle('skilldesk:registry:query', (_event, options: Record<string, unknown>) => {
    try {
      const skills = registry.query(options as any);
      return { success: true, skills, total: skills.length };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 获取技能依赖 */
  ipcMain.handle('skilldesk:registry:dependencies', (_event, skillId: string) => {
    try {
      const direct = registry.getDirectDependencies(skillId);
      const transitive = registry.resolveDependencies(skillId);
      const dependents = registry.getDependents(skillId);
      const cycle = registry.detectCircularDependency(skillId);
      return {
        success: true,
        direct,
        transitive,
        dependents,
        hasCycle: cycle !== null,
        cycle,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 统计信息 */
  ipcMain.handle('skilldesk:registry:stats', () => {
    try {
      return {
        success: true,
        total: registry.size,
        byCategory: Object.fromEntries(registry.countByCategory()),
        byState: Object.fromEntries(registry.countByState()),
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  // --------------------------------------------------------------------------
  // Pipeline
  // --------------------------------------------------------------------------

  /** 从任务拆解结果构建管道 */
  ipcMain.handle('skilldesk:pipeline:build', (_event, name: string, subTasks: SubTask[], executionOrder: string[]) => {
    try {
      const pipeline = PipelineBuilder.fromDecomposition(name, subTasks, executionOrder);
      const validation = PipelineExecutor.validate(pipeline);
      const mermaid = PipelineExecutor.toMermaid(pipeline);
      return { success: true, pipeline, validation, mermaid };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 验证管道 */
  ipcMain.handle('skilldesk:pipeline:validate', (_event, pipeline: Record<string, unknown>) => {
    try {
      const validation = PipelineExecutor.validate(pipeline as any);
      return { success: true, ...validation };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 导出 Mermaid 图 */
  ipcMain.handle('skilldesk:pipeline:mermaid', (_event, pipeline: Record<string, unknown>) => {
    try {
      const mermaid = PipelineExecutor.toMermaid(pipeline as any);
      return { success: true, mermaid };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  // --------------------------------------------------------------------------
  // Decomposer
  // --------------------------------------------------------------------------

  /** 任务拆解 */
  ipcMain.handle('skilldesk:decompose:task', (_event, task: string) => {
    try {
      const plan = decomposer.decompose(task);
      return {
        success: true,
        decomposition: plan,
        actionable: plan.subTasks.length > 0,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  // --------------------------------------------------------------------------
  // Evaluator
  // --------------------------------------------------------------------------

  /** 评估单个技能 */
  ipcMain.handle('skilldesk:evaluate:skill', (_event, skillId: string) => {
    try {
      const skill = registry.get(skillId);
      if (!skill) {
        return { success: false, error: `Skill "${skillId}" not found` };
      }
      const report = evaluator.evaluate(skill);
      return { success: true, report };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 评估所有技能 */
  ipcMain.handle('skilldesk:evaluate:all', () => {
    try {
      const reports = evaluator.evaluateAll(registry);
      return { success: true, reports, total: reports.length };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  /** 质量摘要 */
  ipcMain.handle('skilldesk:evaluate:summary', () => {
    try {
      const summary = evaluator.summarizeAll(registry);
      return { success: true, ...summary };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });
}
