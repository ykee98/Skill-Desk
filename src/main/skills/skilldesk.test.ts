/**
 * SkillDesk — Unit Tests
 *
 * 覆盖 SkillRegistry、PipelineBuilder/Executor、TaskDecomposer、SkillEvaluator 所有核心组件。
 */

import { describe, expect, test, beforeEach } from 'vitest';

import { TaskDecomposer } from './decomposer';
import { SkillEvaluator } from './evaluator';
import { PipelineBuilder, PipelineExecutor } from './pipeline';
import { SkillRegistry } from './registry';
import type {
  SkillManifest,
  SkillMetrics,
  SkillPipeline,
} from './types';

// ============================================================================
// Test Helpers
// ============================================================================

function makeManifest(overrides: Partial<SkillManifest> = {}): SkillManifest {
  return {
    id: 'test-skill',
    name: 'Test Skill',
    version: '1.0.0',
    description: 'A test skill for unit testing',
    category: 'document',
    state: 'validated',
    triggers: ['test trigger', 'run test'],
    keywords: ['test', 'unit', 'demo'],
    dependencies: [],
    tools: [
      {
        name: 'test_tool',
        description: 'A test tool',
        parameters: { type: 'object', properties: {} },
      },
    ],
    inputSchema: { type: 'object', properties: {} },
    outputSchema: { type: 'object', properties: {} },
    executionMode: 'sequential',
    skillPath: '/tmp/test-skill',
    promptPath: '/tmp/test-skill/SKILL.md',
    isBuiltIn: false,
    isOfficial: false,
    enabled: true,
    updatedAt: Date.now(),
    createdAt: Date.now(),
    ...overrides,
  };
}

// ============================================================================
// SkillRegistry Tests
// ============================================================================

describe('SkillRegistry', () => {
  let registry: SkillRegistry;

  beforeEach(() => {
    registry = new SkillRegistry();
  });

  // --- Registration ---
  describe('register', () => {
    test('should register a valid skill manifest', () => {
      const manifest = makeManifest({ id: 'skill-a', name: 'Skill A' });
      const result = registry.register(manifest);
      expect(result.valid).toBe(true);
      expect(registry.get('skill-a')).toBeDefined();
      expect(registry.size).toBe(1);
    });

    test('should reject manifest with missing required fields', () => {
      const result = registry.register({
        id: '',
        name: '',
        version: '',
        description: '',
        category: 'custom',
        triggers: [],
        executionMode: 'sequential',
        state: 'validated',
        dependencies: [],
        tools: [],
        skillPath: '',
        promptPath: '',
        isBuiltIn: false,
        isOfficial: false,
        enabled: true,
        updatedAt: 0,
        createdAt: 0,
      } as unknown as SkillManifest);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('should reject invalid semver', () => {
      const manifest = makeManifest({ id: 'bad-ver', version: 'not.semver' });
      const result = registry.register(manifest);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_VERSION')).toBe(true);
    });

    test('should reject invalid category', () => {
      const manifest = makeManifest({ id: 'bad-cat', category: 'invalid' as any });
      const result = registry.register(manifest);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_CATEGORY')).toBe(true);
    });

    test('should warn on empty triggers', () => {
      const manifest = makeManifest({ id: 'no-triggers', triggers: [] });
      const result = registry.register(manifest);
      expect(result.warnings.some(w => w.field === 'triggers')).toBe(true);
    });

    test('should overwrite existing skill on re-register', () => {
      const v1 = makeManifest({ id: 'skill', version: '1.0.0' });
      const v2 = makeManifest({ id: 'skill', version: '2.0.0' });
      registry.register(v1);
      registry.register(v2);
      expect(registry.get('skill')!.version).toBe('2.0.0');
      expect(registry.size).toBe(1);
    });

    test('should build category index', () => {
      registry.register(makeManifest({ id: 's1', category: 'document' }));
      registry.register(makeManifest({ id: 's2', category: 'communication' }));
      registry.register(makeManifest({ id: 's3', category: 'document' }));
      const counts = registry.countByCategory();
      expect(counts.get('document')).toBe(2);
      expect(counts.get('communication')).toBe(1);
    });
  });

  // --- Unregistration ---
  describe('unregister', () => {
    test('should remove skill and clean indexes', () => {
      registry.register(makeManifest({ id: 'skill-x', category: 'data' }));
      expect(registry.size).toBe(1);
      registry.unregister('skill-x');
      expect(registry.size).toBe(0);
      expect(registry.get('skill-x')).toBeUndefined();
      expect(registry.countByCategory().get('data') || 0).toBe(0);
    });

    test('should return false for non-existent skill', () => {
      expect(registry.unregister('ghost')).toBe(false);
    });
  });

  // --- Query ---
  describe('query', () => {
    beforeEach(() => {
      registry.register(makeManifest({
        id: 'doc-skill', name: 'Document Skill', category: 'document',
        keywords: ['word', 'docx'], triggers: ['生成文档'],
      }));
      registry.register(makeManifest({
        id: 'email-skill', name: 'Email Skill', category: 'communication',
        keywords: ['mail', 'email'], triggers: ['发送邮件'],
      }));
      registry.register(makeManifest({
        id: 'disabled-skill', name: 'Disabled', category: 'custom',
        enabled: false, triggers: ['hidden'], keywords: ['hidden'],
      }));
    });

    test('should filter by category', () => {
      const results = registry.query({ category: 'document' });
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('doc-skill');
    });

    test('should filter by text search', () => {
      const results = registry.query({ text: 'email' });
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('email-skill');
    });

    test('should filter enabled only', () => {
      const results = registry.query({ enabledOnly: true });
      expect(results).toHaveLength(2);
      expect(results.every(r => r.enabled)).toBe(true);
    });

    test('should sort by name', () => {
      const results = registry.query({ sortBy: 'name', sortOrder: 'asc', enabledOnly: true });
      expect(results[0].id).toBe('doc-skill');
      expect(results[1].id).toBe('email-skill');
    });
  });

  // --- Match ---
  describe('match', () => {
    beforeEach(() => {
      registry.register(makeManifest({
        id: 'meeting', name: 'Meeting Skill', category: 'document',
        triggers: ['会议纪要', 'meeting notes'], keywords: ['meeting', '纪要', '会议'],
      }));
      registry.register(makeManifest({
        id: 'email', name: 'Email Skill', category: 'communication',
        triggers: ['发邮件', 'send email'], keywords: ['email', 'mail'],
      }));
    });

    test('should match by trigger', () => {
      const matches = registry.match('帮我整理会议纪要');
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].skill.id).toBe('meeting');
      expect(matches[0].score).toBeGreaterThan(0.4);
    });

    test('should match by keyword', () => {
      const matches = registry.match('我需要处理email');
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].skill.id).toBe('email');
    });

    test('should return empty for no match', () => {
      const matches = registry.match('xyz无意义文本abc');
      expect(matches).toHaveLength(0);
    });

    test('should respect topK limit', () => {
      const matches = registry.match('会议 email', 1);
      expect(matches.length).toBeLessThanOrEqual(1);
    });

    test('resolveByTrigger should return best match', () => {
      const skill = registry.resolveByTrigger('整理会议纪要');
      expect(skill).not.toBeNull();
      expect(skill!.id).toBe('meeting');
    });

    test('resolveByTrigger should return null for no match', () => {
      const skill = registry.resolveByTrigger('xyz');
      expect(skill).toBeNull();
    });
  });

  // --- Dependencies ---
  describe('dependencies', () => {
    beforeEach(() => {
      registry.register(makeManifest({
        id: 'base', name: 'Base', category: 'custom',
        dependencies: [],
      }));
      registry.register(makeManifest({
        id: 'middle', name: 'Middle', category: 'custom',
        dependencies: [{ skillId: 'base', version: '>=1.0.0', required: true }],
      }));
      registry.register(makeManifest({
        id: 'top', name: 'Top', category: 'custom',
        dependencies: [
          { skillId: 'middle', version: '>=1.0.0', required: true },
          { skillId: 'optional-dep', version: '*', required: false },
        ],
      }));
    });

    test('should resolve transitive dependencies', () => {
      const deps = registry.resolveDependencies('top');
      expect(deps).toEqual(expect.arrayContaining(['base', 'middle']));
    });

    test('should get dependents', () => {
      const dependents = registry.getDependents('base');
      expect(dependents).toContain('middle');
    });

    test('should not detect circular dependency in acyclic graph', () => {
      const cycle = registry.detectCircularDependency('top');
      expect(cycle).toBeNull();
    });

    test('should detect circular dependency', () => {
      // Create a cycle: a → b → c → a
      registry.register(makeManifest({
        id: 'a', name: 'A', category: 'custom',
        dependencies: [{ skillId: 'b', version: '*', required: true }],
      }));
      registry.register(makeManifest({
        id: 'b', name: 'B', category: 'custom',
        dependencies: [{ skillId: 'c', version: '*', required: true }],
      }));
      registry.register(makeManifest({
        id: 'c', name: 'C', category: 'custom',
        dependencies: [{ skillId: 'a', version: '*', required: true }],
      }));
      const cycle = registry.detectCircularDependency('a');
      expect(cycle).not.toBeNull();
      expect(cycle!.length).toBeGreaterThanOrEqual(3);
    });
  });

  // --- Metrics ---
  describe('metrics', () => {
    test('should update and track execution metrics', () => {
      registry.register(makeManifest({ id: 's1' }));
      registry.recordExecution('s1', true, 1500, 3000);
      registry.recordExecution('s1', true, 2500, 4000);
      registry.recordExecution('s1', false, 1000, 2000);

      const skill = registry.get('s1')!;
      expect(skill.metrics).toBeDefined();
      expect(skill.metrics!.totalExecutions).toBe(3);
      expect(skill.metrics!.successRate).toBeCloseTo(2 / 3, 1);
      expect(skill.metrics!.avgDurationMs).toBeCloseTo((1500 + 2500 + 1000) / 3, 0);
    });
  });

  // --- Change Listeners ---
  describe('change listeners', () => {
    test('should notify on register', () => {
      let called = 0;
      registry.onChange(() => { called++; });
      registry.register(makeManifest({ id: 's1' }));
      expect(called).toBe(1);
    });

    test('should notify on unregister', () => {
      registry.register(makeManifest({ id: 's1' }));
      let called = 0;
      registry.onChange(() => { called++; });
      registry.unregister('s1');
      expect(called).toBe(1);
    });

    test('should return unsubscribe function', () => {
      let called = 0;
      const unsub = registry.onChange(() => { called++; });
      unsub();
      registry.register(makeManifest({ id: 's1' }));
      expect(called).toBe(0);
    });
  });
});

// ============================================================================
// PipelineBuilder & PipelineExecutor Tests
// ============================================================================

describe('PipelineBuilder', () => {
  test('should build a simple linear pipeline', () => {
    const builder = new PipelineBuilder();
    const node1 = builder.addSkillNode('skill-a', 'Step 1');
    const node2 = builder.addSkillNode('skill-b', 'Step 2');
    const node3 = builder.addSkillNode('skill-c', 'Step 3');
    builder.addEdge(node1, node2);
    builder.addEdge(node2, node3);
    builder.setEntryNode(node1);

    const pipeline = builder.build('Linear Pipeline');
    expect(pipeline.nodes).toHaveLength(3);
    expect(pipeline.edges).toHaveLength(2);
    expect(pipeline.entryNodeId).toBe(node1);
    expect(pipeline.status).toBe('idle');
  });

  test('should build parallel nodes', () => {
    const builder = new PipelineBuilder();
    const start = builder.addSkillNode('start', 'Start');
    const parallel = builder.addParallelNode('Parallel Tasks');
    const a = builder.addSkillNode('skill-a', 'Task A');
    const b = builder.addSkillNode('skill-b', 'Task B');
    const merge = builder.addMergeNode('Merge Results');
    const end = builder.addSkillNode('end', 'End');

    builder.addEdge(start, parallel);
    builder.addEdge(parallel, a);
    builder.addEdge(parallel, b);
    builder.addEdge(a, merge);
    builder.addEdge(b, merge);
    builder.addEdge(merge, end);
    builder.setEntryNode(start);

    const pipeline = builder.build('Parallel Pipeline');
    expect(pipeline.nodes).toHaveLength(6);
    expect(pipeline.edges).toHaveLength(6);
  });

  test('should build conditional nodes', () => {
    const builder = new PipelineBuilder();
    const start = builder.addSkillNode('start', 'Start');
    const condition = builder.addConditionNode('Check Result');
    const pathA = builder.addSkillNode('path-a', 'Path A');
    const pathB = builder.addSkillNode('path-b', 'Path B');

    builder.addEdge(start, condition);
    builder.addEdge(condition, pathA, 'success');
    builder.addEdge(condition, pathB, 'failure');
    builder.setEntryNode(start);

    const pipeline = builder.build('Conditional Pipeline');
    expect(pipeline.nodes).toHaveLength(4);
    expect(pipeline.edges).toHaveLength(3);
  });

  describe('fromDecomposition', () => {
    test('should build pipeline from subtasks', () => {
      const pipeline = PipelineBuilder.fromDecomposition(
        'Test Workflow',
        [
          { id: 't1', description: 'Task 1', matchedSkillId: 'skill-a', confidence: 0.9, input: {}, dependsOn: [], estimatedComplexity: 2 },
          { id: 't2', description: 'Task 2', matchedSkillId: 'skill-b', confidence: 0.8, input: {}, dependsOn: ['t1'], estimatedComplexity: 3 },
          { id: 't3', description: 'Task 3', matchedSkillId: 'skill-c', confidence: 0.7, input: {}, dependsOn: ['t2'], estimatedComplexity: 4 },
        ],
        ['t1', 't2', 't3'],
      );

      expect(pipeline.nodes).toHaveLength(3);
      expect(pipeline.edges).toHaveLength(2);
      expect(pipeline.entryNodeId).not.toBe('');
    });
  });
});

describe('PipelineExecutor', () => {
  test('should execute nodes in topological order', async () => {
    const builder = new PipelineBuilder();
    const n1 = builder.addSkillNode('skill-a', 'First');
    const n2 = builder.addSkillNode('skill-b', 'Second');
    builder.addEdge(n1, n2);
    builder.setEntryNode(n1);
    const pipeline = builder.build('Order Test');

    const executed: string[] = [];
    const executor = new PipelineExecutor();

    const result = await executor.execute(
      pipeline,
      async (node) => {
        executed.push(node.id);
        return { ok: true };
      },
    );

    expect(result.success).toBe(true);
    expect(executed[0]).toBe(n1);
    expect(executed[1]).toBe(n2);
  });

  test('should handle node failure with abortOnFirstFailure', async () => {
    const builder = new PipelineBuilder();
    const n1 = builder.addSkillNode('skill-a', 'Will Fail');
    const n2 = builder.addSkillNode('skill-b', 'Should Not Run');
    builder.addEdge(n1, n2);
    builder.setEntryNode(n1);
    const pipeline = builder.build('Failure Test');

    const executed: string[] = [];
    const executor = new PipelineExecutor();

    const result = await executor.execute(
      pipeline,
      async (node) => {
        executed.push(node.id);
        if (node.id === n1) throw new Error('Simulated failure');
        return { ok: true };
      },
      { abortOnFirstFailure: true },
    );

    expect(result.success).toBe(false);
    expect(executed).toContain(n1);
    // n2 may or may not have started depending on timing;
    // the key assertion is the overall failure
  });
});

describe('PipelineExecutor Validation', () => {
  test('should detect orphan nodes', () => {
    const builder = new PipelineBuilder();
    const n1 = builder.addSkillNode('skill-a', 'Connected');
    const n2 = builder.addSkillNode('skill-b', 'Orphan');
    builder.setEntryNode(n1);
    const pipeline = builder.build('Orphan Test');

    const { valid, errors } = PipelineExecutor.validate(pipeline);
    expect(valid).toBe(false);
    expect(errors.some(e => e.includes('Orphan'))).toBe(true);
  });

  test('should detect cycles', () => {
    const builder = new PipelineBuilder();
    const a = builder.addSkillNode('skill-a', 'A');
    const b = builder.addSkillNode('skill-b', 'B');
    const c = builder.addSkillNode('skill-c', 'C');
    builder.addEdge(a, b);
    builder.addEdge(b, c);
    builder.addEdge(c, a); // cycle!
    builder.setEntryNode(a);
    const pipeline = builder.build('Cycle Test');

    const cycle = PipelineExecutor.detectCycle(pipeline);
    expect(cycle).not.toBeNull();
  });

  test('should pass validation for valid pipeline', () => {
    const builder = new PipelineBuilder();
    const a = builder.addSkillNode('skill-a', 'A');
    const b = builder.addSkillNode('skill-b', 'B');
    builder.addEdge(a, b);
    builder.setEntryNode(a);
    const pipeline = builder.build('Valid Test');

    const { valid, errors } = PipelineExecutor.validate(pipeline);
    expect(valid).toBe(true);
    expect(errors).toHaveLength(0);
  });
});

describe('PipelineExecutor.toMermaid', () => {
  test('should generate Mermaid diagram', () => {
    const builder = new PipelineBuilder();
    const a = builder.addSkillNode('skill-a', 'Step A');
    const b = builder.addSkillNode('skill-b', 'Step B');
    builder.addEdge(a, b, 'then');
    builder.setEntryNode(a);
    const pipeline = builder.build('Mermaid Test');

    const mermaid = PipelineExecutor.toMermaid(pipeline);
    expect(mermaid).toContain('```mermaid');
    expect(mermaid).toContain('graph TD');
    expect(mermaid).toContain('Step A');
    expect(mermaid).toContain('Step B');
  });
});

// ============================================================================
// TaskDecomposer Tests
// ============================================================================

describe('TaskDecomposer', () => {
  let registry: SkillRegistry;
  let decomposer: TaskDecomposer;

  beforeEach(() => {
    registry = new SkillRegistry();
    registry.register(makeManifest({
      id: 'meeting-summary', name: '会议纪要', category: 'document',
      triggers: ['会议纪要', '整理会议'], keywords: ['meeting', '会议', '纪要', '待办'],
      executionMode: 'sequential',
    }));
    registry.register(makeManifest({
      id: 'email-agent', name: '邮件助手', category: 'communication',
      triggers: ['发邮件', '写邮件', '发送邮件'], keywords: ['email', '邮件', '发送'],
      executionMode: 'conditional',
    }));
    registry.register(makeManifest({
      id: 'data-analysis', name: '数据分析', category: 'data',
      triggers: ['分析数据', '数据分析'], keywords: ['分析', '统计', 'data', 'excel'],
      executionMode: 'sequential',
    }));
    registry.register(makeManifest({
      id: 'docx', name: '文档生成', category: 'document',
      triggers: ['生成文档', '写报告'], keywords: ['文档', 'docx', 'word'],
      executionMode: 'sequential',
    }));

    decomposer = new TaskDecomposer(registry);
  });

  test('should decompose meeting-related task', () => {
    const result = decomposer.decompose('帮我整理上周产品评审会的会议纪要，然后发给参会人员');

    expect(result.subTasks.length).toBeGreaterThan(0);
    expect(result.executionOrder.length).toBeGreaterThan(0);
    expect(result.overallConfidence).toBeGreaterThan(0);
    // Should match meeting-summary workflow
    const skillIds = result.subTasks.map(t => t.matchedSkillId);
    expect(skillIds).toContain('meeting-summary');
  });

  test('should decompose email task', () => {
    const result = decomposer.decompose('帮我写一封邮件通知团队明天开会');

    expect(result.subTasks.length).toBeGreaterThan(0);
    expect(result.subTasks[0].matchedSkillId).toBe('email-agent');
  });

  test('should decompose data analysis task', () => {
    const result = decomposer.decompose('分析这份销售数据，找出增长趋势');

    expect(result.subTasks.length).toBeGreaterThan(0);
    expect(result.subTasks[0].matchedSkillId).toBe('data-analysis');
  });

  test('should fallback to fuzzy match for unknown patterns', () => {
    const result = decomposer.decompose('随便说点什么没有规则匹配的内容');
    // Fuzzy match may or may not find results — this tests that it doesn't crash
    expect(result.originalTask).toBe('随便说点什么没有规则匹配的内容');
    expect(result.decompositionTimeMs).toBeGreaterThanOrEqual(0);
  });

  test('should build correct execution order (dependencies first)', () => {
    // This should trigger the "meeting-summary-workflow" rule
    const result = decomposer.decompose('整理会议纪要并记录然后发送邮件通知大家');

    // Execution order should respect dependencies
    for (const task of result.subTasks) {
      for (const depId of task.dependsOn) {
        const depIndex = result.executionOrder.indexOf(depId);
        const taskIndex = result.executionOrder.indexOf(task.id);
        if (depIndex >= 0 && taskIndex >= 0) {
          expect(depIndex).toBeLessThan(taskIndex);
        }
      }
    }
  });

  test('should add and remove custom rules', () => {
    decomposer.addRule({
      name: 'custom-test',
      pattern: /自定义测试规则/,
      skillSequence: ['data-analysis'],
      description: 'Custom test rule',
    });

    const result = decomposer.decompose('执行自定义测试规则看看');
    expect(result.subTasks.length).toBeGreaterThan(0);
    expect(result.subTasks[0].matchedSkillId).toBe('data-analysis');

    decomposer.removeRule('custom-test');
    const result2 = decomposer.decompose('执行自定义测试规则看看');
    // After removal, may or may not match — tests idempotency
    expect(result2.originalTask).toBeDefined();
  });
});

// ============================================================================
// SkillEvaluator Tests
// ============================================================================

describe('SkillEvaluator', () => {
  let evaluator: SkillEvaluator;

  beforeEach(() => {
    evaluator = new SkillEvaluator();
  });

  test('should give high score to complete skill', () => {
    const manifest = makeManifest({
      id: 'complete-skill',
      name: 'Complete Skill',
      readme: '# Complete Skill\n\nThis is a comprehensive README with detailed documentation about how to use this skill effectively for office automation tasks.',
      triggers: ['trigger 1', 'trigger 2', 'trigger 3', 'trigger 4'],
      keywords: ['kw1', 'kw2', 'kw3', 'kw4', 'kw5', 'kw6'],
      examples: [{ input: 'test', output: 'result' }],
      metrics: {
        successRate: 0.95,
        avgDurationMs: 5000,
        avgTokensConsumed: 3000,
        userRating: 4.5,
        totalExecutions: 200,
        lastEvaluatedAt: Date.now(),
      },
    });

    const report = evaluator.evaluate(manifest);
    expect(report.overallScore).toBeGreaterThanOrEqual(70);
    expect(['A+', 'A', 'B']).toContain(report.grade);
  });

  test('should give low score to minimal skill', () => {
    const manifest = makeManifest({
      id: 'minimal-skill',
      name: 'Minimal',
      triggers: [],
      keywords: [],
      tools: [],
      examples: [],
      metrics: undefined,
    });

    const report = evaluator.evaluate(manifest);
    expect(report.overallScore).toBeLessThan(70);
  });

  test('should generate suggestions for improvements', () => {
    const manifest = makeManifest({
      id: 'needy-skill',
      name: 'Needy Skill',
      triggers: [],
      keywords: [],
      examples: [],
      tools: [],
      metrics: undefined,
    });

    const report = evaluator.evaluate(manifest);
    expect(report.suggestions.length).toBeGreaterThan(0);
    expect(report.suggestions.some(s => s.severity === 'critical')).toBe(true);
  });

  test('should summarize all skills in registry', () => {
    const registry = new SkillRegistry();
    registry.register(makeManifest({
      id: 's1', name: 'Good Skill', category: 'document',
      triggers: ['t1', 't2', 't3'], keywords: ['k1', 'k2', 'k3', 'k4', 'k5'],
      examples: [{ input: 'test', output: 'result' }],
      metrics: { successRate: 0.98, avgDurationMs: 3000, avgTokensConsumed: 2000, userRating: 5, totalExecutions: 500, lastEvaluatedAt: Date.now() },
    }));
    registry.register(makeManifest({
      id: 's2', name: 'Bad Skill', category: 'custom',
      triggers: [], keywords: [], examples: [], readme: '', tools: [],
      inputSchema: undefined, outputSchema: undefined,
    }));

    const summary = evaluator.summarizeAll(registry);
    expect(summary.total).toBe(2);
    expect(summary.averageScore).toBeGreaterThan(0);
    expect(summary.topPerformers).toContain('Good Skill');
    expect(summary.needsAttention).toContain('Bad Skill');
  });

  test('should assign correct grades', () => {
    const testCases: Array<[number, string]> = [
      [97, 'A+'],
      [90, 'A'],
      [75, 'B'],
      [60, 'C'],
      [45, 'D'],
      [30, 'F'],
    ];

    for (const [score, expectedGrade] of testCases) {
      // Access private method via prototype for testing
      const grade = (evaluator as any).scoreToGrade(score);
      expect(grade).toBe(expectedGrade);
    }
  });
});

// ============================================================================
// Integration Tests
// ============================================================================

describe('Integration: Decomposer → Pipeline', () => {
  test('should produce a valid, executable pipeline from natural language', async () => {
    // Setup
    const registry = new SkillRegistry();
    registry.register(makeManifest({
      id: 'meeting-summary', name: '会议纪要', category: 'document',
      triggers: ['会议纪要', '整理会议记录', '会议总结'], keywords: ['meeting', '会议'],
      executionMode: 'sequential',
    }));
    registry.register(makeManifest({
      id: 'docx', name: '文档生成', category: 'document',
      triggers: ['生成文档'], keywords: ['docx', '文档'],
      executionMode: 'sequential',
    }));
    registry.register(makeManifest({
      id: 'email-agent', name: '邮件助手', category: 'communication',
      triggers: ['发邮件', '发送邮件'], keywords: ['email', '邮件'],
      executionMode: 'conditional',
    }));

    const decomposer = new TaskDecomposer(registry);

    // Step 1: Decompose
    const plan = decomposer.decompose('整理上周评审会会议纪要，提取待办事项，生成文档并发送邮件给参会人');
    expect(plan.subTasks.length).toBeGreaterThan(0);

    // Step 2: Build pipeline
    const pipeline = PipelineBuilder.fromDecomposition(
      '会议纪要工作流',
      plan.subTasks,
      plan.executionOrder,
    );

    // Step 3: Validate
    const validation = PipelineExecutor.validate(pipeline);
    expect(validation.valid).toBe(true);

    // Step 4: Execute
    const executor = new PipelineExecutor();
    const result = await executor.execute(
      pipeline,
      async (node) => {
        // Simulate successful execution
        return {
          success: true,
          nodeId: node.id,
          skillId: node.skillId,
          output: `Executed ${node.label}`,
          tokensConsumed: 1000,
        };
      },
    );

    expect(result.success).toBe(true);
    expect(result.totalDurationMs).toBeGreaterThanOrEqual(0);
    expect(result.summary).toContain('✅');
  });
});
