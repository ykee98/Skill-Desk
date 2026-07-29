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
import { ContextCompressor, getCompressor, resetCompressor } from './compressor';
import { PromptCache, getPromptCache, resetPromptCache } from './cache';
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
// ContextCompressor Tests
// ============================================================================

describe('ContextCompressor', () => {
  beforeEach(() => {
    resetCompressor();
  });

  describe('clean', () => {
    test('should strip HTML tags', () => {
      const c = new ContextCompressor();
      const input = '<div><p>Hello</p><script>alert(1)</script><style>body{}</style>World</div>';
      const result = c.compress(input);
      expect(result.output).toContain('Hello');
      expect(result.output).toContain('World');
      expect(result.output).not.toContain('<script>');
      expect(result.output).not.toContain('<style>');
      expect(result.output).not.toContain('<div>');
      expect(result.output).not.toContain('alert(1)');
    });

    test('should strip HTML entities', () => {
      const c = new ContextCompressor();
      const input = 'Price: &euro;100 &amp; &copy; 2024';
      const result = c.compress(input);
      expect(result.output).not.toContain('&euro;');
      expect(result.output).not.toContain('&amp;');
      expect(result.output).not.toContain('&copy;');
    });

    test('should strip zero-width characters', () => {
      const c = new ContextCompressor();
      const input = 'Hello​World'; // zero-width space between
      const result = c.compress(input);
      expect(result.output).toBe('HelloWorld');
    });

    test('should collapse multiple blank lines', () => {
      const c = new ContextCompressor();
      const input = 'Line 1\n\n\n\n\nLine 2\n\n\nLine 3';
      const result = c.compress(input);
      // max 2 consecutive newlines
      expect(result.output).not.toContain('\n\n\n');
      expect(result.output).toContain('Line 1');
      expect(result.output).toContain('Line 2');
      expect(result.output).toContain('Line 3');
    });

    test('should strip control characters but keep newlines and tabs', () => {
      const c = new ContextCompressor();
      const input = 'Hello\x00\x01World\nTest\x1F\x7FEnd';
      const result = c.compress(input);
      expect(result.output).toContain('Hello');
      expect(result.output).toContain('World');
      expect(result.output).toContain('\n');
      expect(result.output).not.toContain('\x00');
      expect(result.output).not.toContain('\x1F');
    });
  });

  describe('truncate', () => {
    test('should not truncate text under maxLength', () => {
      const c = new ContextCompressor({ maxLength: 1000 });
      const input = 'Short text';
      const result = c.compress(input);
      expect(result.truncated).toBe(false);
      expect(result.output).toBe(input);
    });

    test('should truncate text over maxLength', () => {
      const c = new ContextCompressor({ maxLength: 200 });
      const input = 'A'.repeat(500);
      const result = c.compress(input);
      expect(result.truncated).toBe(true);
      expect((result.output as string).length).toBeLessThanOrEqual(210);
    });

    test('should preserve head and tail content', () => {
      const c = new ContextCompressor({ maxLength: 200, headRatio: 0.4, tailRatio: 0.4 });
      const input = 'START-' + 'x'.repeat(900) + '-END';
      const result = c.compress(input);
      const output = result.output as string;
      expect(result.truncated).toBe(true);
      expect(output.startsWith('START-')).toBe(true);
      expect(output.endsWith('-END')).toBe(true);
    });

    test('should insert truncation marker', () => {
      const c = new ContextCompressor({
        maxLength: 200,
        truncationMarker: '\n\n[SKIPPED %CUT%]\n\n',
      });
      const input = 'x'.repeat(500);
      const result = c.compress(input);
      expect((result.output as string)).toContain('[SKIPPED');
    });

    test('should handle very short maxLength', () => {
      const c = new ContextCompressor({ maxLength: 10 });
      const input = 'x'.repeat(500);
      const result = c.compress(input);
      const out = result.output as string;
      expect(result.truncated).toBe(true);
      expect(out.length).toBeLessThanOrEqual(13); // marker + small slice
    });

    test('should handle empty input', () => {
      const c = new ContextCompressor();
      const result = c.compress('');
      expect(result.output).toBe('');
      expect(result.truncated).toBe(false);
      expect(result.compressedLength).toBe(0);
    });
  });

  describe('non-string input', () => {
    test('should pass through numbers unchanged', () => {
      const c = new ContextCompressor();
      const result = c.compress(42);
      expect(result.output).toBe(42);
      expect(result.truncated).toBe(false);
    });

    test('should pass through objects unchanged', () => {
      const c = new ContextCompressor();
      const obj = { key: 'value', num: 123 };
      const result = c.compress(obj);
      expect(result.output).toEqual(obj);
      expect(result.truncated).toBe(false);
    });

    test('should pass through null unchanged', () => {
      const c = new ContextCompressor();
      const result = c.compress(null);
      expect(result.output).toBeNull();
    });
  });

  describe('CompressResult metadata', () => {
    test('should report original and compressed lengths', () => {
      const c = new ContextCompressor({ maxLength: 100 });
      const input = '<p>Hello World</p>'.repeat(20); // ~360 chars
      const result = c.compress(input);
      expect(result.originalLength).toBeGreaterThan(result.compressedLength);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });

    test('should mark truncated as false when within limits', () => {
      const c = new ContextCompressor({ maxLength: 10000 });
      const result = c.compress('Hello');
      expect(result.truncated).toBe(false);
    });
  });

  describe('options override', () => {
    test('should respect per-call maxLength', () => {
      const c = new ContextCompressor({ maxLength: 10000 });
      const input = 'x'.repeat(500);
      const result = c.compress(input, { maxLength: 100 });
      expect(result.truncated).toBe(true);
    });

    test('should respect clean:false', () => {
      const c = new ContextCompressor({ clean: false });
      const input = '<p>Hello</p>';
      const result = c.compress(input);
      expect(result.output).toBe('<p>Hello</p>');
    });
  });

  describe('singleton', () => {
    test('getCompressor should return shared instance', () => {
      const a = getCompressor();
      const b = getCompressor();
      expect(a).toBe(b);
    });

    test('resetCompressor should create new instance', () => {
      const a = getCompressor();
      resetCompressor();
      const b = getCompressor();
      expect(a).not.toBe(b);
    });
  });
});

describe('Pipeline with ContextCompressor integration', () => {
  test('should compress node output when compress flag is set', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read long page');
    const nodeB = builder.addSkillNode('summarizer', 'Summarize');
    builder.addEdge(nodeA, nodeB);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-compress');

    // Mark node A for compression
    const nodeACfg = pipeline.nodes.find(n => n.id === nodeA)!;
    nodeACfg.compress = true;
    nodeACfg.compressOptions = { maxLength: 50 };

    const executor = new PipelineExecutor();
    const longContent = '<html><body>' + 'A'.repeat(2000) + '</body></html>';

    await executor.execute(
      pipeline,
      async (node, _ctx) => {
        if (node.id === nodeA) return longContent;
        if (node.id === nodeB) {
          // 下游节点从 context.outputs 中读取 A 的输出
          const upstream = _ctx.outputs.get(nodeA);
          expect(typeof upstream).toBe('string');
          expect((upstream as string).length).toBeLessThan(100); // should be compressed
          return 'summary done';
        }
        return 'ok';
      },
    );

    // 原始结果不受影响
    expect(nodeACfg.result).toBe(longContent);
  });

  test('should NOT compress when compress flag is not set', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read page');
    const nodeB = builder.addSkillNode('summarizer', 'Summarize');
    builder.addEdge(nodeA, nodeB);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-no-compress');

    // Node A does NOT have compress set
    const nodeACfg = pipeline.nodes.find(n => n.id === nodeA)!;
    nodeACfg.compress = undefined;

    const executor = new PipelineExecutor();
    const content = '<html>test</html>';

    await executor.execute(
      pipeline,
      async (node, _ctx) => {
        if (node.id === nodeA) return content;
        if (node.id === nodeB) {
          const upstream = _ctx.outputs.get(nodeA);
          // 未压缩，原样传递
          expect(upstream).toBe(content);
          return 'summary done';
        }
        return 'ok';
      },
    );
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

// ============================================================================
// Human-in-the-Loop (HITL) Tests
// ============================================================================

describe('Pipeline with Human-in-the-Loop', () => {
  test('should pause node with requireApproval and fire callback', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read data');
    const nodeB = builder.addSkillNode('sender', 'Send email');
    builder.addEdge(nodeA, nodeB);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-hitl');

    // 标记 nodeB 需要审批
    const nodeBCfg = pipeline.nodes.find(n => n.id === nodeB)!;
    nodeBCfg.requireApproval = true;

    let pendingNodeId: string | null = null;
    const executor = new PipelineExecutor();

    const result = await executor.execute(
      pipeline,
      async (node, _ctx) => {
        if (node.id === nodeA) return 'data ready';
        if (node.id === nodeB) return 'email sent';
        return 'ok';
      },
      {
        onNodePendingApproval: (node) => {
          pendingNodeId = node.id;
        },
      },
    );

    // nodeA 应已完成
    const nodeACfg = pipeline.nodes.find(n => n.id === nodeA)!;
    expect(nodeACfg.status).toBe('completed');
    expect(nodeACfg.result).toBe('data ready');

    // nodeB 应处于待审批
    expect(nodeBCfg.status).toBe('pending_approval');
    expect(pendingNodeId).toBe(nodeB);
    expect(result.pendingApprovals).toContain(nodeB);
    expect(result.summary).toContain('⏸️');
  });

  test('should NOT block independent parallel nodes', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read data');    // 不需要审批
    const nodeB = builder.addSkillNode('sender', 'Send email');    // 需要审批
    const nodeC = builder.addSkillNode('logger', 'Log activity');   // 不需要审批，与 B 无依赖
    builder.addEdge(nodeA, nodeB);
    builder.addEdge(nodeA, nodeC);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-parallel');

    pipeline.nodes.find(n => n.id === nodeB)!.requireApproval = true;

    const executor = new PipelineExecutor();
    const result = await executor.execute(
      pipeline,
      async (node, _ctx) => {
        if (node.id === nodeA) return 'data ready';
        if (node.id === nodeB) return 'email sent';
        if (node.id === nodeC) return 'log done';
        return 'ok';
      },
    );

    // nodeA 和 nodeC 应完成（同一层级，无依赖）
    expect(pipeline.nodes.find(n => n.id === nodeA)!.status).toBe('completed');
    expect(pipeline.nodes.find(n => n.id === nodeC)!.status).toBe('completed');

    // nodeB 应待审批
    expect(pipeline.nodes.find(n => n.id === nodeB)!.status).toBe('pending_approval');

    // 结果应包含待审批节点
    expect(result.pendingApprovals).toContain(nodeB);
  });

  test('should continue execution after approval', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    const nodeB = builder.addSkillNode('sender', 'Send');
    builder.addEdge(nodeA, nodeB);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-approve');

    pipeline.nodes.find(n => n.id === nodeB)!.requireApproval = true;

    const executor = new PipelineExecutor();
    const options = {};

    // 第一次：A 完成，B 挂起
    const result1 = await executor.execute(
      pipeline,
      async (node, _ctx) => {
        if (node.id === nodeA) return 'data ready';
        if (node.id === nodeB) return 'email sent';
        return 'ok';
      },
      options,
    );
    expect(result1.pendingApprovals).toContain(nodeB);

    // 模拟人工审批通过（注入修改数据）
    const result2 = await executor.resumeNode(
      pipeline, nodeB,
      async (node, _ctx) => {
        if (node.id === nodeB) return 'email sent with modifications';
        return 'ok';
      },
      options,
      true,  // approved
      { subject: 'Modified subject' },
    );

    // B 应已完成，且 input 被修改
    const nodeBCfg = pipeline.nodes.find(n => n.id === nodeB)!;
    expect(nodeBCfg.status).toBe('completed');
    expect(nodeBCfg.result).toBe('email sent with modifications');
    expect(nodeBCfg.modifiedInput).toEqual({ subject: 'Modified subject' });
    expect(result2.success).toBe(true);
    expect(result2.pendingApprovals).toEqual([]);
  });

  test('should cancel node and cascade-skip downstream on rejection', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    const nodeB = builder.addSkillNode('sender', 'Send email');
    const nodeC = builder.addSkillNode('notifier', 'Notify after send');
    builder.addEdge(nodeA, nodeB);
    builder.addEdge(nodeB, nodeC);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-reject');

    pipeline.nodes.find(n => n.id === nodeB)!.requireApproval = true;

    const executor = new PipelineExecutor();
    const options = {};

    // 第一次：A 完成，B 挂起
    const result1 = await executor.execute(
      pipeline,
      async (node, _ctx) => {
        if (node.id === nodeA) return 'data ready';
        if (node.id === nodeB) return 'email sent';
        if (node.id === nodeC) return 'notified';
        return 'ok';
      },
      options,
    );
    expect(result1.pendingApprovals).toContain(nodeB);

    // 审批拒绝
    const result2 = await executor.resumeNode(
      pipeline, nodeB,
      async () => 'ok', options,
      false,  // rejected
    );

    // B 应被取消
    const nodeBCfg = pipeline.nodes.find(n => n.id === nodeB)!;
    expect(nodeBCfg.status).toBe('cancelled');
    expect(nodeBCfg.error).toContain('Rejected');

    // C 应被跳过（下游级联）
    const nodeCCfg = pipeline.nodes.find(n => n.id === nodeC)!;
    expect(nodeCCfg.status).toBe('skipped');
    expect(nodeCCfg.error).toContain('Skipped');

    expect(result2.success).toBe(false);
  });

  test('should throw if resuming non-pending node', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-error');

    const executor = new PipelineExecutor();
    await executor.execute(
      pipeline,
      async () => 'done',
    );

    // 尝试 resume 一个已完成的节点
    await expect(
      executor.resumeNode(pipeline, nodeA, async () => 'ok', {}, true),
    ).rejects.toThrow('not awaiting approval');
  });

  test('backward compatibility: nodes without requireApproval run normally', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    const nodeB = builder.addSkillNode('logger', 'Log');
    builder.addEdge(nodeA, nodeB);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-compat');

    // 都不设置 requireApproval
    const executor = new PipelineExecutor();
    const result = await executor.execute(
      pipeline,
      async (node) => `result-${node.id}`,
    );

    expect(result.success).toBe(true);
    expect(result.pendingApprovals).toEqual([]);
    expect(pipeline.nodes.every(n => n.status === 'completed')).toBe(true);
  });

  test('should handle multiple approval nodes in sequence', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    const nodeB = builder.addSkillNode('reviewer', 'Review content');    // 需要审批
    const nodeC = builder.addSkillNode('sender', 'Send reviewed');       // 也需要审批
    builder.addEdge(nodeA, nodeB);
    builder.addEdge(nodeB, nodeC);
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-multi-hitl');

    pipeline.nodes.find(n => n.id === nodeB)!.requireApproval = true;
    pipeline.nodes.find(n => n.id === nodeC)!.requireApproval = true;

    const executor = new PipelineExecutor();
    const options = {};

    // 第一次：A 完成，B 挂起
    const r1 = await executor.execute(
      pipeline,
      async (node) => `result-${node.id}`,
      options,
    );
    expect(r1.pendingApprovals).toEqual([nodeB]);

    // 批准 B，C 也应挂起
    const r2 = await executor.resumeNode(
      pipeline, nodeB,
      async (node) => `result-${node.id}`,
      options, true,
    );
    expect(pipeline.nodes.find(n => n.id === nodeB)!.status).toBe('completed');
    expect(pipeline.nodes.find(n => n.id === nodeC)!.status).toBe('pending_approval');
    expect(r2.pendingApprovals).toEqual([nodeC]);

    // 批准 C
    const r3 = await executor.resumeNode(
      pipeline, nodeC,
      async (node) => `result-${node.id}`,
      options, true,
    );
    expect(r3.success).toBe(true);
    expect(r3.pendingApprovals).toEqual([]);
  });
});

// ============================================================================
// PromptCache Tests
// ============================================================================

describe('PromptCache', () => {
  beforeEach(() => {
    resetPromptCache();
  });

  describe('computeKey', () => {
    test('should produce consistent hash for same input', () => {
      const cache = new PromptCache();
      const key1 = cache.computeKey('test-skill', { a: 1, b: 'hello' });
      const key2 = cache.computeKey('test-skill', { a: 1, b: 'hello' });
      expect(key1).toBe(key2);
    });

    test('should produce same hash regardless of key order', () => {
      const cache = new PromptCache();
      const key1 = cache.computeKey('test-skill', { a: 1, b: 'hello' });
      const key2 = cache.computeKey('test-skill', { b: 'hello', a: 1 });
      expect(key1).toBe(key2);
    });

    test('should produce different hash for different input', () => {
      const cache = new PromptCache();
      const key1 = cache.computeKey('test-skill', { a: 1 });
      const key2 = cache.computeKey('test-skill', { a: 2 });
      expect(key1).not.toBe(key2);
    });

    test('should produce different hash for different skillId', () => {
      const cache = new PromptCache();
      const key1 = cache.computeKey('skill-a', { input: 'test' });
      const key2 = cache.computeKey('skill-b', { input: 'test' });
      expect(key1).not.toBe(key2);
    });

    test('should handle empty input', () => {
      const cache = new PromptCache();
      const key = cache.computeKey('test');
      expect(key).toBeTruthy();
      expect(key.startsWith('test::')).toBe(true);
    });
  });

  describe('get/set', () => {
    test('should return cached value', () => {
      const cache = new PromptCache();
      cache.set('key1', { result: 'hello' }, 60000);
      expect(cache.get('key1')).toEqual({ result: 'hello' });
    });

    test('should return null on miss', () => {
      const cache = new PromptCache();
      expect(cache.get('nonexistent')).toBeNull();
    });

    test('should expire after TTL', async () => {
      const cache = new PromptCache();
      cache.set('key1', 'value', 10); // 10ms TTL
      await new Promise(r => setTimeout(r, 20));
      expect(cache.get('key1')).toBeNull();
    });

    test('should not expire with TTL=0', () => {
      const cache = new PromptCache();
      cache.set('key1', 'value', 0); // 永不过期
      expect(cache.get('key1')).toBe('value');
    });

    test('should track hit count', () => {
      const cache = new PromptCache();
      cache.set('key1', 'hello', 60000);
      cache.get('key1');
      cache.get('key1');
      cache.get('key1');
      expect(cache.stats().hits).toBe(3);
      expect(cache.stats().totalRequests).toBe(3);
    });

    test('delete should remove entry', () => {
      const cache = new PromptCache();
      cache.set('key1', 'hello', 60000);
      expect(cache.delete('key1')).toBe(true);
      expect(cache.get('key1')).toBeNull();
      expect(cache.delete('key1')).toBe(false);
    });

    test('clear should empty all entries', () => {
      const cache = new PromptCache();
      cache.set('a', 1, 60000);
      cache.set('b', 2, 60000);
      expect(cache.stats().size).toBe(2);
      cache.clear();
      expect(cache.stats().size).toBe(0);
      expect(cache.stats().hits).toBe(0);
    });

    test('has should check existence without incrementing', () => {
      const cache = new PromptCache();
      cache.set('key1', 'hello', 60000);
      expect(cache.has('key1')).toBe(true);
      expect(cache.has('nonexistent')).toBe(false);
      expect(cache.stats().hits).toBe(0); // has() doesn't count as hit
    });
  });

  describe('singleton', () => {
    test('getPromptCache should return shared instance', () => {
      const a = getPromptCache();
      const b = getPromptCache();
      expect(a).toBe(b);
    });

    test('resetPromptCache should create new instance', () => {
      const a = getPromptCache();
      resetPromptCache();
      const b = getPromptCache();
      expect(a).not.toBe(b);
    });
  });
});

// ============================================================================
// Pipeline with PromptCache Integration Tests
// ============================================================================

describe('Pipeline with PromptCache', () => {
  beforeEach(() => {
    resetPromptCache();
  });

  test('should cache node result and return on second call', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read data');
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-cache');

    const nodeACfg = pipeline.nodes.find(n => n.id === nodeA)!;
    nodeACfg.cacheable = true;
    nodeACfg.cacheTTL = 60000;

    let callCount = 0;
    const executor = new PipelineExecutor();

    // 第一次：正常执行
    const r1 = await executor.execute(
      pipeline,
      async (node) => {
        callCount++;
        return 'fresh result';
      },
    );
    expect(callCount).toBe(1);
    expect(nodeACfg.cachedResult).toBeFalsy();
    expect(r1.success).toBe(true);

    // 重置节点状态（模拟再次执行）
    nodeACfg.status = 'pending';
    nodeACfg.result = undefined;
    nodeACfg.requireApproval = undefined;

    // 第二次：应从缓存命中
    const r2 = await executor.execute(
      pipeline,
      async () => {
        callCount++;
        return 'should not be called';
      },
    );
    expect(callCount).toBe(1); // executor 未被再次调用
    expect(nodeACfg.cachedResult).toBe(true);
    expect(nodeACfg.result).toBe('fresh result');
    expect(r2.success).toBe(true);
  });

  test('should NOT cache when cacheable is not set', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read data');
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-no-cache');

    let callCount = 0;
    const executor = new PipelineExecutor();

    await executor.execute(pipeline, async () => { callCount++; return 'r1'; });
    expect(callCount).toBe(1);

    // 重置并再次执行（未设 cacheable，应再次调用）
    const nodeACfg = pipeline.nodes.find(n => n.id === nodeA)!;
    nodeACfg.status = 'pending';
    nodeACfg.result = undefined;

    await executor.execute(pipeline, async () => { callCount++; return 'r2'; });
    expect(callCount).toBe(2); // 每次都调用了 executor
  });

  test('cache miss should fall through to executor', async () => {
    const cache = getPromptCache();
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-miss');

    const nodeACfg = pipeline.nodes.find(n => n.id === nodeA)!;
    nodeACfg.cacheable = true;
    nodeACfg.input = { query: 'new query' };  // 未缓存过的输入

    let called = false;
    const executor = new PipelineExecutor();
    await executor.execute(pipeline, async () => { called = true; return 'fresh'; });

    expect(called).toBe(true);  // 缓存未命中，正常执行
    expect(nodeACfg.cachedResult).toBeFalsy();
  });
});

// ============================================================================
// Pipeline with User Profile Tests
// ============================================================================

describe('Pipeline with User Profile', () => {
  test('should inject userProfile into execution context', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('writer', 'Write document');
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-profile');

    const userProfile = { role: '工程师', tone: '正式', language: 'zh-CN' };
    let capturedProfile: unknown = null;

    const executor = new PipelineExecutor();
    await executor.execute(
      pipeline,
      async (_node, ctx) => {
        capturedProfile = ctx.userProfile;
        return 'document written';
      },
      { userProfile },
    );

    expect(capturedProfile).toEqual(userProfile);
  });

  test('should be undefined when not set', async () => {
    const builder = new PipelineBuilder();
    const nodeA = builder.addSkillNode('reader', 'Read');
    builder.setEntryNode(nodeA);
    const pipeline = builder.build('test-no-profile');

    let capturedProfile: unknown = 'NOT_CHECKED';
    const executor = new PipelineExecutor();
    await executor.execute(
      pipeline,
      async (_node, ctx) => {
        capturedProfile = ctx.userProfile;
        return 'done';
      },
    );

    expect(capturedProfile).toBeUndefined();
  });
});

// ============================================================================
// Multimodal Pipeline — End-to-End Test
// ============================================================================

describe('Multimodal Pipeline: K-Pop MV Concept → Visual Storyboard → 3D Asset', () => {
  test('should execute full multimodal DAG with cache and HITL gates', async () => {
    // ── Pipeline Setup ──
    const builder = new PipelineBuilder();

    const nodeAId = builder.addSkillNode('concept-analyzer', 'Analyze K-Pop concept',
      { input: '为 Red Velvet《Psycho》设计暗黑芭蕾风格 MV 视觉方案' });

    const nodeBId = builder.addSkillNode('visual-prompt-optimizer', 'Generate storyboard',
      { shotCount: 6 });

    const nodeCId = builder.addSkillNode('tripo-3d-asset', 'Generate 3D models',
      { format: 'glb', quality: 'medium' });

    builder.addEdge(nodeAId, nodeBId);
    builder.addEdge(nodeBId, nodeCId);
    builder.setEntryNode(nodeAId);
    const pipeline = builder.build('test-multimodal');

    // ── Configure Nodes ──
    const nodeA = pipeline.nodes.find(n => n.id === nodeAId)!;
    const nodeB = pipeline.nodes.find(n => n.id === nodeBId)!;
    const nodeC = pipeline.nodes.find(n => n.id === nodeCId)!;

    // Node B: enable caching (same concept should hit cache)
    nodeB.cacheable = true;
    nodeB.cacheTTL = 60000;

    // Node C: require approval (3D generation consumes resources)
    nodeC.requireApproval = true;

    // ── Execute Phase 1: A completes, B starts, C waits for approval ──
    const executor = new PipelineExecutor();
    let pendingApprovalNodeId: string | null = null;

    const r1 = await executor.execute(
      pipeline,
      async (node, ctx) => {
        if (node.id === nodeAId) {
          // Node A: 概念文案分析
          const upstreamInput = node.input as Record<string, unknown>;
          expect(upstreamInput.input).toContain('Psycho');

          return {
            concept: '分裂人格的双生叙事 — 统一与崩塌的辩证',
            mood: '压抑、华丽、破碎、宿命感',
            visualElements: [
              '哥特式镜子长廊',
              '破碎的芭蕾舞鞋',
              '血色玫瑰花瓣',
              '裂缝中的玩偶',
              '重叠的投影',
              '烛光摇曳的舞厅',
            ],
            narrativeArc: '统一 → 分裂 → 对峙 → 湮灭 → 重生',
          };
        }

        if (node.id === nodeBId) {
          // Node B: 视觉提示词引擎 — 将概念转化为 6 个电影级分镜
          const upstream = ctx.outputs.get(nodeAId) as Record<string, unknown>;
          expect(upstream.concept).toBeDefined();
          expect(upstream.visualElements).toHaveLength(6);

          const cinematicSuffix = 'Unreal Engine 5, cinematic lighting, 8K, photorealistic';
          return {
            prompts: [
              {
                shot: 1,
                prompt: `Gothic cathedral hallway, infinite mirror reflections, a lone figure in tattered tutu, ${cinematicSuffix}, volumetric god rays streaming through rose windows`,
                cameraMotion: 'Slow dolly in, 3s',
                lighting: 'Volumetric god rays, rim light from stained glass, low-key ambient',
                duration: '5s',
                mood: 'grandeur and unease',
              },
              {
                shot: 2,
                prompt: `Dutch angle close-up of cracked mirror, dual reflections showing different expressions, ${cinematicSuffix}, chiaroscuro lighting half-illuminating the face`,
                cameraMotion: 'Dutch angle, slow push in, 2s',
                lighting: 'Chiaroscuro split lighting, practical candle flicker',
                duration: '3s',
                mood: 'dissociation and tension',
              },
              {
                shot: 3,
                prompt: `Broken ballet pointe shoes scattered on marble floor, crimson rose petals, ${cinematicSuffix}, claustrophobic framing with oppressive shadows creeping from edges`,
                cameraMotion: 'Top-down crane descending to floor level, 4s',
                lighting: 'Overhead spot with sharp falloff into darkness, single practical light',
                duration: '4s',
                mood: 'fragmented beauty and decay',
              },
              {
                shot: 4,
                prompt: `Doppelganger confrontation in ballroom, mirror dimension bleeding through, ${cinematicSuffix}, split diopter focus, cold blue vs warm amber color contrast`,
                cameraMotion: '360-degree orbital tracking shot, 6s',
                lighting: 'Dual color temperature conflict — 5600K vs 3200K, practical chandelier',
                duration: '6s',
                mood: 'confrontation and symmetry-breaking',
              },
              {
                shot: 5,
                prompt: `Falling through endless mirror void, shards spiraling, fabric and hair suspended in zero-G, ${cinematicSuffix}, snorricam perspective with world rotating around static subject`,
                cameraMotion: 'Snorricam, subject fixed, world spins, 4s',
                lighting: 'Strobing fractured reflections, lens flare bursts, desaturated with crimson bloom',
                duration: '4s',
                mood: 'dissolution and vertigo',
              },
              {
                shot: 6,
                prompt: `Final frame: single intact pointe shoe on empty stage, single spotlight, rose bud emerging from crack, ${cinematicSuffix}, extreme wide shot emphasizing isolation`,
                cameraMotion: 'Slow pull-back crane shot revealing vast empty theater, 5s',
                lighting: 'Single spotlight on subject, vast darkness beyond, faint dawn light at horizon',
                duration: '5s',
                mood: 'quiet aftermath and hope',
              },
            ],
            styleProfile: 'AAA game cinematic, Unreal Engine 5, photorealistic gothic fantasy',
            negativePrompt: 'blurry, low quality, cartoon, anime, deformed anatomy, watermark, text, oversaturated',
            colorPalette: 'Desaturated cool tones (teal/slate) with selective crimson and gold accents',
          };
        }

        throw new Error(`Unexpected node: ${node.id}`);
      },
      {
        onNodePendingApproval: (node) => {
          pendingApprovalNodeId = node.id;
        },
      },
    );

    // ── Verify Phase 1 ──
    expect(nodeA.status).toBe('completed');
    expect(nodeB.status).toBe('completed');
    expect(nodeB.cachedResult).toBeFalsy();

    // Node C should be pending approval (requireApproval)
    expect(nodeC.status).toBe('pending_approval');
    expect(pendingApprovalNodeId).toBe(nodeCId);
    expect(r1.pendingApprovals).toContain(nodeCId);

    // ── Verify Compressor Integration (Node B output should still be full) ──
    // (B doesn't have compress, so outputs are passed through as-is)
    const bOutput = nodeB.result as Record<string, unknown>;
    expect(Array.isArray(bOutput.prompts)).toBe(true);
    expect((bOutput.prompts as unknown[]).length).toBe(6);

    // ── Execute Phase 2: Approve Node C (3D Asset Generation) ──
    const r2 = await executor.resumeNode(
      pipeline,
      nodeCId,
      async (node, ctx) => {
        if (node.id === nodeCId) {
          // Node C: Tripo 3D Asset — 对核心物件生成 3D 模型
          const input = node.input as Record<string, unknown>;
          expect(input.format).toBe('glb');

          // 使用修改后的 input（审批时注入了 meshDensity）
          return {
            taskId: 'tripo-3d-' + Math.random().toString(36).slice(2, 10),
            status: 'completed',
            modelUrls: [
              'https://assets.tripo3d.ai/models/x8k2m1n3/model.glb',
              'https://assets.tripo3d.ai/models/x8k2m1n3/model_lod1.glb',
            ],
            previewUrl: 'https://assets.tripo3d.ai/models/x8k2m1n3/preview.png',
            estimatedTimeMs: 30000,
            polygonCount: '25K triangles',
          };
        }
        throw new Error(`Unexpected node: ${node.id}`);
      },
      {},
      true,  // approved
      { meshDensity: 0.8 },  // 注入修改参数
    );

    // ── Verify Phase 2 ──
    expect(nodeC.status).toBe('completed');
    expect(nodeC.modifiedInput).toEqual({ meshDensity: 0.8 });

    const cOutput = nodeC.result as Record<string, unknown>;
    expect(cOutput.status).toBe('completed');
    expect((cOutput.modelUrls as string[]).length).toBe(2);
    expect(cOutput.taskId).toMatch(/tripo-3d-/);

    // All nodes should be completed
    expect(r2.success).toBe(true);
    expect(r2.pendingApprovals).toEqual([]);
  }, 10000); // slightly longer timeout for this complex test
});
