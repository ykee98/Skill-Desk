/**
 * SkillDesk — End-to-End Demo
 *
 * 演示完整的工作流程：
 *   用户输入自然语言 → 任务拆解 → 技能匹配 → DAG管道构建 → 执行 → 质量评估
 *
 * 运行方式: npx tsx src/main/skills/demo.ts
 */

import { TaskDecomposer } from './decomposer';
import { SkillEvaluator } from './evaluator';
import { PipelineBuilder, PipelineExecutor } from './pipeline';
import { SkillRegistry } from './registry';
import type { SkillManifest } from './types';

// ============================================================================
// Demo Skill Data — 三个办公场景
// ============================================================================

const meetingSummaryManifest: SkillManifest = {
  id: 'meeting-summary',
  name: '会议纪要智能处理',
  version: '1.0.0',
  description: '自动解析会议记录，提取关键决策和待办事项，生成结构化纪要并分发至参会人',
  category: 'document',
  state: 'validated',
  triggers: ['会议纪要', '整理会议记录', 'meeting notes', '会议总结'],
  keywords: ['meeting', '会议', '纪要', '待办', 'action items'],
  dependencies: [],
  tools: [
    { name: 'parse_transcript', description: '解析会议文字记录', parameters: { type: 'object', properties: { transcript: { type: 'string' } }, required: ['transcript'] } },
    { name: 'extract_action_items', description: '提取待办事项', parameters: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'] } },
    { name: 'generate_minutes', description: '生成会议纪要', parameters: { type: 'object', properties: { title: { type: 'string' }, sections: { type: 'array' } }, required: ['title', 'sections'] } },
    { name: 'distribute_minutes', description: '分发会议纪要', parameters: { type: 'object', properties: { content: { type: 'string' }, recipients: { type: 'array' } }, required: ['content', 'recipients'] }, requiresApproval: true },
  ],
  executionMode: 'sequential',
  estimatedTokens: 3000,
  examples: [
    { input: '整理今天的评审会记录，发给参会人', output: '✅ 纪要已生成，已发送给 5 位参会人', steps: ['解析记录', '提取待办', '生成纪要', '分发'] },
  ],
  skillPath: '/skills/meeting-summary',
  promptPath: '/skills/meeting-summary/SKILL.md',
  tags: ['office', 'meeting', 'productivity'],
  isBuiltIn: false, isOfficial: false, enabled: true,
  createdAt: Date.now(), updatedAt: Date.now(),
};

const emailAgentManifest: SkillManifest = {
  id: 'email-agent',
  name: '邮件智能助手',
  version: '1.0.0',
  description: '智能撰写、回复、草拟、批量发送邮件，支持多账户管理和语气调整',
  category: 'communication',
  state: 'validated',
  triggers: ['写邮件', '发邮件', '回复邮件', 'send email', '邮件草稿'],
  keywords: ['email', '邮件', 'mail', '发送', '回复', '撰写'],
  dependencies: [],
  tools: [
    { name: 'compose_email', description: '撰写新邮件', parameters: { type: 'object', properties: { to: { type: 'array' }, subject: { type: 'string' }, body: { type: 'string' } }, required: ['to', 'subject', 'body'] }, requiresApproval: true },
    { name: 'reply_email', description: '回复邮件', parameters: { type: 'object', properties: { threadId: { type: 'string' }, body: { type: 'string' } }, required: ['threadId', 'body'] }, requiresApproval: true },
  ],
  executionMode: 'conditional',
  estimatedTokens: 2000,
  skillPath: '/skills/email-agent',
  promptPath: '/skills/email-agent/SKILL.md',
  tags: ['office', 'email', 'communication'],
  isBuiltIn: false, isOfficial: false, enabled: true,
  createdAt: Date.now(), updatedAt: Date.now(),
};

const dataAnalysisManifest: SkillManifest = {
  id: 'data-analysis',
  name: '智能数据分析',
  version: '1.0.0',
  description: '读取 Excel/CSV 数据，执行统计分析和交互式探索，生成图表与洞察报告',
  category: 'data',
  state: 'validated',
  triggers: ['分析数据', '数据分析', '数据统计', '生成报表', 'data analysis'],
  keywords: ['data', '分析', '统计', '图表', 'excel', 'csv', '可视化'],
  dependencies: [],
  tools: [
    { name: 'load_data', description: '加载数据文件', parameters: { type: 'object', properties: { filePath: { type: 'string' } }, required: ['filePath'] } },
    { name: 'run_analysis', description: '执行统计分析', parameters: { type: 'object', properties: { type: { type: 'string', enum: ['summary', 'correlation', 'trend'] } }, required: ['type'] } },
    { name: 'generate_chart', description: '生成图表', parameters: { type: 'object', properties: { chartType: { type: 'string', enum: ['bar', 'line', 'pie'] } }, required: ['chartType'] } },
  ],
  executionMode: 'sequential',
  estimatedTokens: 5000,
  skillPath: '/skills/data-analysis',
  promptPath: '/skills/data-analysis/SKILL.md',
  tags: ['office', 'data', 'analysis', 'reporting'],
  isBuiltIn: false, isOfficial: false, enabled: true,
  createdAt: Date.now(), updatedAt: Date.now(),
};

const docxManifest: SkillManifest = {
  id: 'docx',
  name: '文档生成',
  version: '1.0.0',
  description: '创建和编辑专业 Word 文档，支持模板、格式化和内容生成',
  category: 'document',
  state: 'validated',
  triggers: ['生成文档', '写报告', '创建word'],
  keywords: ['docx', '文档', 'word', '报告', '模板'],
  dependencies: [],
  tools: [
    { name: 'create_document', description: '创建 Word 文档', parameters: { type: 'object', properties: { title: { type: 'string' }, content: { type: 'string' } }, required: ['title', 'content'] } },
  ],
  executionMode: 'sequential',
  estimatedTokens: 2000,
  skillPath: '/skills/docx',
  promptPath: '/skills/docx/SKILL.md',
  tags: ['office', 'document'],
  isBuiltIn: false, isOfficial: false, enabled: true,
  createdAt: Date.now(), updatedAt: Date.now(),
};

// ============================================================================
// Demo Runner
// ============================================================================

async function runDemo(): Promise<void> {
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║        SkillDesk — 数智化办公 AI Agent Demo         ║');
  console.log('╚══════════════════════════════════════════════════════╝\n');

  // ── Phase 1: 注册技能 ──
  console.log('📦 Phase 1: 注册技能模块\n' + '─'.repeat(50));
  const registry = new SkillRegistry();

  const manifests = [meetingSummaryManifest, emailAgentManifest, dataAnalysisManifest, docxManifest];
  for (const m of manifests) {
    const result = registry.register(m);
    console.log(`  ${result.valid ? '✅' : '❌'} ${m.id} v${m.version} — ${m.category}`);
    if (result.warnings.length > 0) {
      result.warnings.forEach(w => console.log(`     ⚠️  ${w.message}`));
    }
  }
  console.log(`  📊 共注册 ${registry.size} 个技能\n`);

  // ── Phase 2: 智能匹配 ──
  console.log('🔍 Phase 2: 意图匹配\n' + '─'.repeat(50));
  const testIntents = [
    '帮我整理今天产品评审会的会议记录',
    '给团队发一封邮件通知下周站会取消',
    '分析一下上季度的销售数据',
  ];

  for (const intent of testIntents) {
    const matches = registry.match(intent, 1);
    if (matches.length > 0) {
      const m = matches[0];
      console.log(`  💬 "${intent}"`);
      console.log(`     → ${m.skill.name} (score: ${(m.score * 100).toFixed(0)}%)`);
      console.log(`       理由: ${m.reasons.join(', ')}`);
    } else {
      console.log(`  💬 "${intent}" → ❌ 无匹配`);
    }
  }
  console.log();

  // ── Phase 3: 任务拆解 ──
  console.log('🧩 Phase 3: 任务拆解\n' + '─'.repeat(50));
  const decomposer = new TaskDecomposer(registry);

  const complexTask = '帮我整理上周产品评审会的会议纪要，提取待办事项，生成文档报告，然后发邮件给所有参会人员';
  console.log(`  📝 输入: "${complexTask}"\n`);

  const plan = decomposer.decompose(complexTask);
  console.log(`  📊 拆解结果: ${plan.subTasks.length} 个子任务 (置信度: ${(plan.overallConfidence * 100).toFixed(0)}%)`);
  console.log(`  ⏱️  拆解耗时: ${plan.decompositionTimeMs}ms\n`);

  for (const st of plan.subTasks) {
    const depStr = st.dependsOn.length > 0 ? ` ← 依赖: [${st.dependsOn.join(', ')}]` : ' ← 入口任务';
    console.log(`  ${st.dependsOn.length === 0 ? '▶' : '  ↳'} ${st.id}: ${st.description}`);
    console.log(`     Skill: ${st.matchedSkillId} | 置信度: ${(st.confidence * 100).toFixed(0)}%${depStr}`);
  }
  console.log(`\n  📋 执行顺序: ${plan.executionOrder.join(' → ')}\n`);

  // ── Phase 4: 管道构建与验证 ──
  console.log('🔧 Phase 4: DAG 管道构建\n' + '─'.repeat(50));

  const pipeline = PipelineBuilder.fromDecomposition('会议纪要工作流', plan.subTasks, plan.executionOrder);
  const validation = PipelineExecutor.validate(pipeline);

  console.log(`  ✅ 管道 "${pipeline.name}" 已构建`);
  console.log(`  📐 节点数: ${pipeline.nodes.length} | 边数: ${pipeline.edges.length}`);
  console.log(`  🔍 验证: ${validation.valid ? '✅ 通过' : '❌ ' + validation.errors.join('; ')}`);

  // 打印每个节点
  for (const node of pipeline.nodes) {
    const connections = pipeline.edges
      .filter(e => e.from === node.id || e.to === node.id)
      .map(e => e.from === node.id ? `→${e.to}` : `${e.from}→`);
    console.log(`     [${node.type}] ${node.label} (${connections.join(', ') || '孤立节点'})`);
  }
  console.log();

  // ── Phase 5: 管道执行 ──
  console.log('⚡ Phase 5: 管道执行\n' + '─'.repeat(50));

  const executor = new PipelineExecutor();
  const execResult = await executor.execute(
    pipeline,
    async (node, ctx) => {
      // 模拟执行：从上游读取输出，处理后传给下游
      const upstreamOutputs: string[] = [];
      for (const [nodeId, output] of ctx.outputs) {
        upstreamOutputs.push(`${nodeId}=${JSON.stringify(output).slice(0, 30)}`);
      }

      console.log(`  🏃 执行: ${node.label}`);
      if (upstreamOutputs.length > 0) {
        console.log(`     📥 上游输出: ${upstreamOutputs.join('; ')}`);
      }

      // 模拟处理时间
      await new Promise(r => setTimeout(r, 10));

      const output = {
        nodeId: node.id,
        skillId: node.skillId,
        result: `[${node.label}] 执行成功`,
        tokensConsumed: 1000 + Math.floor(Math.random() * 2000),
      };

      console.log(`     ✅ 完成 (tokens: ${output.tokensConsumed})`);
      return output;
    },
    { maxParallel: 3 },
  );

  console.log(`\n  ${execResult.summary}`);
  console.log();

  // ── Phase 6: 质量评估 ──
  console.log('📊 Phase 6: 技能质量评估\n' + '─'.repeat(50));

  // 模拟一些执行数据
  registry.recordExecution('meeting-summary', true, 2500, 3000);
  registry.recordExecution('meeting-summary', true, 1800, 2500);
  registry.recordExecution('email-agent', true, 1200, 1500);
  registry.recordExecution('data-analysis', true, 5000, 8000);
  registry.recordExecution('data-analysis', false, 8000, 12000);

  const evaluator = new SkillEvaluator();
  const summary = evaluator.summarizeAll(registry);

  console.log(`  📈 总体评分: ${summary.averageScore}/100`);
  console.log(`  🏆 最佳技能: ${summary.topPerformers.join(', ')}`);
  console.log(`  🔧 需改进: ${summary.needsAttention.length > 0 ? summary.needsAttention.join(', ') : '无'}`);
  console.log(`\n  等级分布:`);
  for (const [grade, count] of Object.entries(summary.gradeDistribution)) {
    if (count > 0) {
      const bar = '█'.repeat(count);
      console.log(`     ${grade}: ${bar} (${count})`);
    }
  }
  console.log();

  // 每个技能的详细评分
  for (const skill of registry.getAll()) {
    const report = evaluator.evaluate(skill);
    console.log(`  ${report.grade === 'A+' || report.grade === 'A' ? '🌟' : '  '} ${skill.name.padEnd(16)} ${report.grade} (${report.overallScore}/100)`);
    if (report.suggestions.length > 0) {
      report.suggestions.slice(0, 2).forEach(s =>
        console.log(`     💡 [${s.severity}] ${s.message.slice(0, 60)}...`),
      );
    }
  }

  // ── Mermaid 可视化 ──
  console.log('\n📐 Phase 7: 管道可视化 (Mermaid)\n' + '─'.repeat(50));
  console.log(PipelineExecutor.toMermaid(pipeline));

  console.log('\n╔══════════════════════════════════════════════════════╗');
  console.log('║              ✅  Demo 执行完毕                        ║');
  console.log('╚══════════════════════════════════════════════════════╝');
}

// Only run when executed directly (not imported)
const isDirectRun = process.argv[1]?.includes('demo');
if (isDirectRun) {
  runDemo().catch(console.error);
}

export { runDemo };
