/**
 * SkillDesk Panel — 技能管理中控台
 *
 * 三个 Tab:
 *   Registry   — 技能注册中心 (列表/搜索/统计)
 *   Pipeline   — 管道编排 (任务拆解 → DAG 可视化)
 *   Evaluation — 质量评估 (评分/等级/建议)
 */

import {
  ChartBarIcon,
  CircleStackIcon,
  CogIcon,
  MagnifyingGlassIcon,
  PlayIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from '@heroicons/react/24/outline';
import React, { useMemo, useState } from 'react';

// ============================================================================
// Demo Data (浏览器预览用)
// ============================================================================

const DEMO_SKILLS = [
  { id: 'meeting-summary', name: '会议纪要智能处理', category: 'document', state: 'validated', enabled: true, version: '1.0.0', triggers: ['会议纪要', '整理会议'], quality: 'A', score: 86, executions: 156 },
  { id: 'email-agent', name: '邮件智能助手', category: 'communication', state: 'validated', enabled: true, version: '1.0.0', triggers: ['写邮件', '发邮件'], quality: 'B', score: 81, executions: 89 },
  { id: 'data-analysis', name: '智能数据分析', category: 'data', state: 'validated', enabled: true, version: '1.0.0', triggers: ['分析数据', '数据统计'], quality: 'C', score: 66, executions: 42 },
  { id: 'schedule-manager', name: '智能日程管理', category: 'scheduling', state: 'validated', enabled: true, version: '1.0.0', triggers: ['安排会议', '查看日程'], quality: 'B', score: 78, executions: 0 },
  { id: 'knowledge-search', name: '企业知识库检索', category: 'knowledge', state: 'validated', enabled: true, version: '1.0.0', triggers: ['搜索知识', '查资料'], quality: 'B', score: 75, executions: 0 },
  { id: 'approval-flow', name: '智能审批流程', category: 'automation', state: 'validated', enabled: true, version: '1.0.0', triggers: ['提交审批', '请假申请'], quality: 'B', score: 73, executions: 0 },
];

type TabId = 'registry' | 'pipeline' | 'evaluation';

// ============================================================================
// Sub-components
// ============================================================================

/** 分类标签颜色映射 */
const CAT_STYLES: Record<string, string> = {
  document: 'bg-blue-100 text-blue-700',
  communication: 'bg-green-100 text-green-700',
  data: 'bg-purple-100 text-purple-700',
  scheduling: 'bg-orange-100 text-orange-700',
  knowledge: 'bg-cyan-100 text-cyan-700',
  automation: 'bg-rose-100 text-rose-700',
  browser: 'bg-amber-100 text-amber-700',
  media: 'bg-pink-100 text-pink-700',
  spreadsheet: 'bg-emerald-100 text-emerald-700',
  custom: 'bg-gray-100 text-gray-700',
};

const CAT_NAMES: Record<string, string> = {
  document: '文档', communication: '沟通', data: '数据',
  scheduling: '日程', knowledge: '知识', automation: '流程',
  browser: '浏览器', media: '媒体', spreadsheet: '表格', custom: '自定义',
};

const QUALITY_COLORS: Record<string, string> = {
  'A+': 'text-emerald-600', A: 'text-green-600', B: 'text-blue-600',
  C: 'text-yellow-600', D: 'text-orange-600', F: 'text-red-600',
};

// ============================================================================
// Registry Tab
// ============================================================================

const RegistryTab: React.FC = () => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');

  const filtered = DEMO_SKILLS.filter(s => {
    if (catFilter !== 'all' && s.category !== catFilter) return false;
    if (search && !s.name.includes(search) && !s.id.includes(search) && !s.triggers.some(t => t.includes(search))) return false;
    return true;
  });

  const categories = [...new Set(DEMO_SKILLS.map(s => s.category))];

  return (
    <div className="space-y-4">
      {/* Search + Filter */}
      <div className="flex gap-3">
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted" />
          <input
            type="text"
            placeholder="搜索技能名称、ID或触发器..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-surface text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <select
          value={catFilter}
          onChange={e => setCatFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-border bg-surface text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
        >
          <option value="all">全部分类</option>
          {categories.map(c => (
            <option key={c} value={c}>{CAT_NAMES[c] || c}</option>
          ))}
        </select>
      </div>

      {/* Stats bar */}
      <div className="flex gap-4 text-sm text-muted">
        <span>共 {filtered.length} 个技能</span>
        <span>· 已启用 {filtered.filter(s => s.enabled).length}</span>
        <span>· 平均分 {Math.round(filtered.reduce((a, s) => a + s.score, 0) / filtered.length)}</span>
      </div>

      {/* Skill list */}
      <div className="space-y-2">
        {filtered.map(skill => (
          <div key={skill.id} className="flex items-center gap-4 p-3 rounded-lg border border-border bg-surface hover:bg-surface-raised transition-colors">
            {/* Icon + Name */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <SparklesIcon className="h-5 w-5 text-primary" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm text-foreground truncate">{skill.name}</span>
                  <span className="text-xs text-muted">{skill.id}</span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className={`text-xs px-1.5 py-0.5 rounded ${CAT_STYLES[skill.category] || CAT_STYLES.custom}`}>
                    {CAT_NAMES[skill.category] || skill.category}
                  </span>
                  <span className="text-xs text-muted">{skill.triggers.slice(0, 2).join(' / ')}</span>
                </div>
              </div>
            </div>

            {/* Metrics */}
            <div className="flex items-center gap-4 shrink-0 text-sm">
              <span className="text-muted">v{skill.version}</span>
              <span className="text-muted">{skill.executions} 次</span>
              <span className={`font-semibold ${QUALITY_COLORS[skill.quality] || ''}`}>{skill.quality}</span>
              <span className={`inline-block w-2 h-2 rounded-full ${skill.enabled ? 'bg-green-400' : 'bg-gray-300'}`} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// Pipeline Tab
// ============================================================================

const PipelineTab: React.FC = () => {
  const [task, setTask] = useState('');
  const [result, setResult] = useState<null | {
    subTasks: Array<{ id: string; desc: string; skill: string; conf: number }>;
    order: string[];
    mermaid: string;
  }>(null);

  const handleDecompose = () => {
    // Demo: simulate decomposition
    if (!task.trim()) return;

    if (task.includes('会议') || task.includes('纪要')) {
      setResult({
        subTasks: [
          { id: 'subtask-1', desc: '解析会议记录并提取关键信息', skill: 'meeting-summary', conf: 85 },
          { id: 'subtask-2', desc: '生成结构化文档报告', skill: 'docx', conf: 85 },
          { id: 'subtask-3', desc: '撰写邮件并发送给参会人', skill: 'email-agent', conf: 85 },
        ],
        order: ['subtask-1', 'subtask-2', 'subtask-3'],
        mermaid: 'graph TD\n    A["会议纪要处理"] --> B["文档生成"]\n    B --> C["邮件发送"]',
      });
    } else if (task.includes('数据') || task.includes('分析')) {
      setResult({
        subTasks: [
          { id: 'subtask-1', desc: '加载并清洗数据文件', skill: 'data-analysis', conf: 90 },
          { id: 'subtask-2', desc: '执行统计分析与趋势检测', skill: 'data-analysis', conf: 85 },
          { id: 'subtask-3', desc: '生成可视化图表和PPT报告', skill: 'pptx', conf: 80 },
        ],
        order: ['subtask-1', 'subtask-2', 'subtask-3'],
        mermaid: 'graph TD\n    A["数据加载清洗"] --> B["统计趋势分析"]\n    B --> C["PPT报告生成"]',
      });
    } else {
      setResult({
        subTasks: [
          { id: 'subtask-1', desc: '理解任务意图', skill: 'knowledge-search', conf: 70 },
          { id: 'subtask-2', desc: '执行核心操作', skill: 'email-agent', conf: 65 },
        ],
        order: ['subtask-1', 'subtask-2'],
        mermaid: 'graph TD\n    A["意图理解"] --> B["核心操作"]',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Task input */}
      <div className="flex gap-3">
        <input
          type="text"
          placeholder="输入复杂任务，如: 帮我整理上周评审会纪要，提取待办，生成报告并发送邮件..."
          value={task}
          onChange={e => setTask(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleDecompose()}
          className="flex-1 px-4 py-3 rounded-lg border border-border bg-surface text-sm text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        <button
          onClick={handleDecompose}
          disabled={!task.trim()}
          className="px-5 py-3 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 transition-colors"
        >
          <PlayIcon className="h-4 w-4" />
          拆解
        </button>
      </div>

      {/* Result */}
      {result && (
        <div className="space-y-4">
          {/* Subtasks */}
          <div>
            <h3 className="text-sm font-medium text-foreground mb-2">
              🧩 拆解结果 ({result.subTasks.length} 个子任务)
            </h3>
            <div className="space-y-2">
              {result.subTasks.map((st, i) => (
                <div key={st.id} className="flex items-center gap-3 p-3 rounded-lg border border-border bg-surface">
                  <div className="h-7 w-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                    {i + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-foreground">{st.desc}</div>
                    <div className="text-xs text-muted mt-0.5">
                      {st.skill} · 置信度 {st.conf}%
                      {i > 0 && <span className="ml-2 text-primary">← 依赖步骤 {i}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 text-xs text-muted">
              执行顺序: {result.order.map(id => result.subTasks.find(s => s.id === id)?.skill).join(' → ')}
            </div>
          </div>

          {/* DAG visualization */}
          <div>
            <h3 className="text-sm font-medium text-foreground mb-2">📐 DAG 拓扑图</h3>
            <div className="p-4 rounded-lg border border-border bg-surface font-mono text-xs text-muted whitespace-pre">
              {result.mermaid}
            </div>
          </div>

          {/* Execution stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-lg border border-border bg-surface text-center">
              <div className="text-lg font-bold text-primary">{result.subTasks.length}</div>
              <div className="text-xs text-muted">管道节点</div>
            </div>
            <div className="p-3 rounded-lg border border-border bg-surface text-center">
              <div className="text-lg font-bold text-green-600">{result.subTasks.length - 1}</div>
              <div className="text-xs text-muted">依赖边</div>
            </div>
            <div className="p-3 rounded-lg border border-border bg-surface text-center">
              <div className="text-lg font-bold text-blue-600">{Math.round(result.subTasks.reduce((a, s) => a + s.conf, 0) / result.subTasks.length)}%</div>
              <div className="text-xs text-muted">平均置信度</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Evaluation Tab
// ============================================================================

const EvaluationTab: React.FC = () => {
  const avgScore = Math.round(DEMO_SKILLS.reduce((a, s) => a + s.score, 0) / DEMO_SKILLS.length);
  const grades = { 'A+': 0, A: 1, B: 4, C: 1, D: 0, F: 0 } as Record<string, number>;
  const top3 = [...DEMO_SKILLS].sort((a, b) => b.score - a.score).slice(0, 3);

  return (
    <div className="space-y-4">
      {/* Summary cards */}
      <div className="grid grid-cols-4 gap-3">
        <div className="p-4 rounded-lg border border-border bg-surface text-center">
          <div className="text-2xl font-bold text-foreground">{DEMO_SKILLS.length}</div>
          <div className="text-xs text-muted mt-1">已评估技能</div>
        </div>
        <div className="p-4 rounded-lg border border-border bg-surface text-center">
          <div className="text-2xl font-bold text-primary">{avgScore}</div>
          <div className="text-xs text-muted mt-1">平均分 /100</div>
        </div>
        <div className="p-4 rounded-lg border border-border bg-surface text-center">
          <div className="text-2xl font-bold text-green-600">{grades.A + grades['A+']}</div>
          <div className="text-xs text-muted mt-1">A 级以上</div>
        </div>
        <div className="p-4 rounded-lg border border-border bg-surface text-center">
          <div className="text-2xl font-bold text-orange-600">{grades.C + grades.D + grades.F}</div>
          <div className="text-xs text-muted mt-1">需改进</div>
        </div>
      </div>

      {/* Top performers */}
      <div>
        <h3 className="text-sm font-medium text-foreground mb-2">🏆 最佳技能</h3>
        <div className="space-y-2">
          {top3.map((s, i) => (
            <div key={s.id} className="flex items-center gap-3 p-3 rounded-lg border border-border bg-surface">
              <div className="text-lg">{['🥇', '🥈', '🥉'][i]}</div>
              <div className="flex-1">
                <div className="text-sm font-medium text-foreground">{s.name}</div>
                <div className="text-xs text-muted">{s.id} · {s.executions} 次执行</div>
              </div>
              <div className="flex items-center gap-3">
                {/* Score bar */}
                <div className="w-24 h-2 bg-surface-raised rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${s.score >= 85 ? 'bg-green-500' : s.score >= 70 ? 'bg-blue-500' : 'bg-yellow-500'}`}
                    style={{ width: `${s.score}%` }}
                  />
                </div>
                <span className={`text-sm font-bold ${QUALITY_COLORS[s.quality]}`}>{s.quality}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Grade distribution */}
      <div>
        <h3 className="text-sm font-medium text-foreground mb-2">📊 等级分布</h3>
        <div className="p-4 rounded-lg border border-border bg-surface">
          <div className="flex items-end gap-2 h-20">
            {Object.entries({ 'A+': 0, A: 1, B: 4, C: 1, D: 0, F: 0 }).map(([grade, count]) => (
              <div key={grade} className="flex-1 flex flex-col items-center gap-1">
                <span className="text-xs text-muted">{count}</span>
                <div
                  className="w-full rounded-t"
                  style={{
                    height: `${Math.max(count * 15, 2)}px`,
                    backgroundColor: grade === 'A+' || grade === 'A' ? '#22c55e' : grade === 'B' ? '#3b82f6' : grade === 'C' ? '#eab308' : grade === 'D' ? '#f97316' : '#ef4444',
                    opacity: count > 0 ? 0.9 : 0.2,
                  }}
                />
                <span className="text-xs font-medium text-foreground">{grade}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Evaluation dimensions */}
      <div>
        <h3 className="text-sm font-medium text-foreground mb-2">📐 评估维度</h3>
        <div className="grid grid-cols-5 gap-3">
          {[
            { name: '完整性', weight: 25, score: 72, icon: CircleStackIcon },
            { name: '可用性', weight: 25, score: 68, icon: SparklesIcon },
            { name: '效率', weight: 15, score: 75, icon: CogIcon },
            { name: '可靠性', weight: 20, score: 65, icon: ShieldCheckIcon },
            { name: '安全性', weight: 15, score: 85, icon: ShieldCheckIcon },
          ].map(dim => (
            <div key={dim.name} className="p-3 rounded-lg border border-border bg-surface text-center">
              <dim.icon className="h-5 w-5 mx-auto text-muted mb-1" />
              <div className="text-sm font-medium text-foreground">{dim.name}</div>
              <div className="text-lg font-bold text-primary mt-0.5">{dim.score}</div>
              <div className="text-xs text-muted">权重 {dim.weight}%</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// SkillDeskPanel
// ============================================================================

const TABS: Array<{ id: TabId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'registry', label: '技能注册中心', icon: CircleStackIcon },
  { id: 'pipeline', label: '管道编排', icon: PlayIcon },
  { id: 'evaluation', label: '质量评估', icon: ChartBarIcon },
];

const SkillDeskPanel: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('registry');

  return (
    <div className="flex-1 flex flex-col bg-background h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
            <SparklesIcon className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-foreground">SkillDesk</h1>
            <p className="text-xs text-muted">Skill-based Modular Agent Architecture</p>
          </div>
        </div>
        <div className="flex items-center gap-1 bg-surface-raised rounded-lg p-0.5">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm transition-colors ${
                activeTab === tab.id
                  ? 'bg-surface text-foreground font-medium shadow-sm'
                  : 'text-muted hover:text-foreground'
              }`}
            >
              <tab.icon className="h-4 w-4" />
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[960px] px-6 py-6">
          {activeTab === 'registry' && <RegistryTab />}
          {activeTab === 'pipeline' && <PipelineTab />}
          {activeTab === 'evaluation' && <EvaluationTab />}
        </div>
      </div>
    </div>
  );
};

export default SkillDeskPanel;
