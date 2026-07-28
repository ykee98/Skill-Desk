/**
 * SkillLoader Demo — 从项目 SKILLs/ 目录自动发现并注册技能
 *
 * 运行: npx tsx src/main/skills/loader-demo.ts
 */

import { SkillEvaluator } from './evaluator';
import { SkillLoader } from './loader';
import { getSkillRegistry } from './registry';

async function main(): Promise<void> {
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║      SkillLoader — 自动发现 & 注册技能 Demo          ║');
  console.log('╚══════════════════════════════════════════════════════╝\n');

  const loader = new SkillLoader({ autoRegister: true, enableByDefault: true });

  // 从项目 SKILLs/ 目录加载
  console.log('🔍 扫描 SKILLs/ 目录...\n');
  const result = loader.loadBundledSkills();

  console.log(`📦 加载结果: ${result.manifests.length} 个技能, ${result.errors.length} 个失败`);
  console.log(`⏱️  耗时: ${result.durationMs}ms\n`);

  if (result.errors.length > 0) {
    console.log('❌ 加载失败:');
    result.errors.forEach(e => console.log(`   - ${e.dir}: ${e.reason}`));
    console.log();
  }

  // 按分类展示
  const registry = getSkillRegistry();
  const byCategory = registry.countByCategory();

  console.log('📊 技能分类统计:');
  const categoryNames: Record<string, string> = {
    document: '文档处理', spreadsheet: '表格处理', data: '数据分析',
    communication: '沟通协作', automation: '流程自动化', knowledge: '知识管理',
    scheduling: '日程管理', browser: '浏览器', media: '多媒体', custom: '自定义',
  };

  for (const [cat, count] of byCategory) {
    const bar = '█'.repeat(Math.min(count, 40));
    const catName = categoryNames[cat] || cat;
    console.log(`  ${catName.padEnd(8)} | ${bar} ${count}`);
  }
  console.log();

  // 列出所有技能
  console.log('📋 已注册技能清单:');
  const all = registry.getAll();
  for (const s of all) {
    const catIcon: Record<string, string> = {
      document: '📄', spreadsheet: '📊', data: '📈', communication: '📧',
      automation: '⚙️', knowledge: '🔍', scheduling: '📅', browser: '🌐',
      media: '🎨', custom: '🔧',
    };
    const icon = catIcon[s.category] || '📦';
    const enabled = s.enabled ? '✅' : '⏸️';
    console.log(`  ${icon} ${enabled} ${s.id.padEnd(28)} ${s.name.slice(0, 30).padEnd(30)} v${s.version}`);
  }
  console.log();

  // 意图匹配测试
  console.log('🔍 意图 → 技能路由测试:');
  const queries = ['帮我生成一个PPT', '搜索最近的AI新闻', '分析这份股票数据', '帮我设计一张海报', '打开网页查资料'];
  for (const q of queries) {
    const matches = registry.match(q, 1);
    if (matches.length > 0) {
      const m = matches[0];
      console.log(`  💬 "${q}" → ${m.skill.name} (${(m.score * 100).toFixed(0)}%)`);
    } else {
      console.log(`  💬 "${q}" → ❌ 无匹配`);
    }
  }
  console.log();

  // 质量评估
  console.log('📊 技能质量总览:');
  const evaluator = new SkillEvaluator();
  const summary = evaluator.summarizeAll(registry);
  console.log(`  平均分: ${summary.averageScore}/100`);
  console.log(`  最佳: ${summary.topPerformers.join(', ')}`);
  console.log(`  等级分布: A+(${summary.gradeDistribution['A+']}) A(${summary.gradeDistribution.A}) B(${summary.gradeDistribution.B}) C(${summary.gradeDistribution.C}) D(${summary.gradeDistribution.D}) F(${summary.gradeDistribution.F})`);
}

main().catch(console.error);
