/**
 * SkillDesk — SkillRegistry
 *
 * 技能注册中心：管理技能的生命周期（注册、发现、查询、验证、路由）。
 * 从文件系统扫描 SKILL.md → 解析为 SkillManifest → 建立索引 → 支持语义搜索。
 *
 * 核心能力：
 * - register/unregister: 技能注册与注销
 * - find/match: 关键词搜索 + 触发器匹配
 * - validate: 技能清单验证
 * - resolveDependencies: 依赖拓扑排序
 * - buildIndex: 构建多维度索引（分类、状态、关键词）
 */

import * as path from 'path';

import type {
  SkillCategory,
  SkillDependency,
  SkillLifecycleState,
  SkillManifest,
  SkillMatch,
  SkillMetrics,
  SkillQuery,
  SkillValidationError,
  SkillValidationResult,
  SkillValidationWarning,
} from './types';

// ============================================================================
// Manifest Schema — 验证规则
// ============================================================================

const REQUIRED_FIELDS = ['id', 'name', 'version', 'description', 'category', 'triggers', 'executionMode'] as const;
const VALID_CATEGORIES: SkillCategory[] = [
  'document', 'spreadsheet', 'data', 'communication',
  'automation', 'knowledge', 'scheduling', 'browser', 'media', 'custom',
];
const VALID_EXECUTION_MODES = ['sequential', 'parallel', 'conditional', 'loop'];
const VALID_LIFECYCLE_STATES: SkillLifecycleState[] = [
  'registered', 'validated', 'deprecated', 'disabled', 'error',
];
const SEMVER_RE = /^\d+\.\d+\.\d+(-[\w.]+)?(\+[\w.]+)?$/;

// ============================================================================
// SkillRegistry
// ============================================================================

export class SkillRegistry {
  /** 技能注册表 (id → manifest) */
  private skills = new Map<string, SkillManifest>();

  /** 分类索引 (category → skill ids) */
  private categoryIndex = new Map<SkillCategory, Set<string>>();

  /** 关键词倒排索引 (keyword → skill ids) */
  private keywordIndex = new Map<string, Set<string>>();

  /** 触发器索引 (trigger → skill ids) */
  private triggerIndex = new Map<string, Set<string>>();

  /** 依赖图 (skillId → dependent skill ids) */
  private dependentsGraph = new Map<string, Set<string>>();

  /** 变更监听器 */
  private changeListeners: Array<() => void> = [];

  // ==========================================================================
  // Registration
  // ==========================================================================

  /**
   * 注册一个技能清单。
   * 自动建立分类、关键词、触发器索引。
   */
  register(manifest: SkillManifest): SkillValidationResult {
    const validation = this.validateManifest(manifest);

    if (!validation.valid) {
      return validation;
    }

    const { id } = manifest;

    // 如果已存在同名技能，检查版本
    const existing = this.skills.get(id);
    if (existing) {
      console.warn(`[SkillRegistry] Overwriting existing skill: ${id} (${existing.version} → ${manifest.version})`);
      this.unregister(id);
    }

    // 存入注册表
    manifest.state = manifest.state || 'validated';
    manifest.updatedAt = Date.now();
    manifest.createdAt = manifest.createdAt || Date.now();
    this.skills.set(id, manifest);

    // 建立分类索引
    this.indexCategory(id, manifest.category);

    // 建立关键词索引
    this.indexKeywords(id, manifest.keywords);
    this.indexKeywords(id, manifest.triggers);

    // 建立触发器索引
    for (const trigger of manifest.triggers) {
      this.indexTrigger(id, trigger);
    }

    // 更新依赖图
    this.updateDependencyGraph(id, manifest.dependencies);

    console.log(`[SkillRegistry] Registered: ${id} v${manifest.version} (${manifest.category})`);
    this.notifyChange();

    return validation;
  }

  /**
   * 注销一个技能。
   */
  unregister(skillId: string): boolean {
    const manifest = this.skills.get(skillId);
    if (!manifest) return false;

    // 清理分类索引
    this.deindexCategory(skillId, manifest.category);

    // 清理关键词索引
    this.deindexKeywords(skillId, manifest.keywords);
    this.deindexKeywords(skillId, manifest.triggers);

    // 清理触发器索引
    for (const trigger of manifest.triggers) {
      this.deindexTrigger(skillId, trigger);
    }

    // 清理依赖图
    this.dependentsGraph.delete(skillId);
    for (const [, dependents] of this.dependentsGraph) {
      dependents.delete(skillId);
    }

    this.skills.delete(skillId);
    console.log(`[SkillRegistry] Unregistered: ${skillId}`);
    this.notifyChange();

    return true;
  }

  // ==========================================================================
  // Query
  // ==========================================================================

  /**
   * 根据查询条件搜索技能。
   */
  query(options: SkillQuery = {}): SkillManifest[] {
    let results = Array.from(this.skills.values());

    // 文本搜索
    if (options.text) {
      const query = options.text.toLowerCase();
      const matchedIds = this.searchByText(query);
      results = results.filter(s => matchedIds.has(s.id));
    }

    // 分类过滤
    if (options.category) {
      const categories = Array.isArray(options.category) ? options.category : [options.category];
      const allowedIds = new Set<string>();
      for (const cat of categories) {
        const ids = this.categoryIndex.get(cat);
        if (ids) ids.forEach(id => allowedIds.add(id));
      }
      results = results.filter(s => allowedIds.has(s.id));
    }

    // 状态过滤
    if (options.state) {
      const states = Array.isArray(options.state) ? options.state : [options.state];
      const stateSet = new Set(states);
      results = results.filter(s => stateSet.has(s.state));
    }

    // 标签过滤
    if (options.tags && options.tags.length > 0) {
      const tagSet = new Set(options.tags);
      results = results.filter(s => s.tags?.some(t => tagSet.has(t)));
    }

    // 触发器匹配
    if (options.matchTrigger) {
      const trigger = options.matchTrigger.toLowerCase();
      results = results.filter(s =>
        s.triggers.some(t => t.toLowerCase().includes(trigger)),
      );
    }

    // 只返回启用的
    if (options.enabledOnly) {
      results = results.filter(s => s.enabled);
    }

    // 排序
    const sortBy = options.sortBy || 'name';
    const sortOrder = options.sortOrder || 'asc';
    results.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'version':
          cmp = this.compareVersions(a.version, b.version);
          break;
        case 'updatedAt':
          cmp = a.updatedAt - b.updatedAt;
          break;
        case 'successRate':
          cmp = (a.metrics?.successRate || 0) - (b.metrics?.successRate || 0);
          break;
        case 'usageCount':
          cmp = (a.metrics?.totalExecutions || 0) - (b.metrics?.totalExecutions || 0);
          break;
      }
      return sortOrder === 'desc' ? -cmp : cmp;
    });

    // 分页
    if (options.offset !== undefined || options.limit !== undefined) {
      const offset = options.offset || 0;
      const limit = options.limit || results.length;
      results = results.slice(offset, offset + limit);
    }

    return results;
  }

  /**
   * 智能匹配：根据自然语言意图找到最合适的技能。
   * 返回按匹配分数排序的结果列表。
   */
  match(intent: string, topK = 5): SkillMatch[] {
    const MINIMUM_SCORE_THRESHOLD = 0.15;
    const normalized = intent.toLowerCase();
    const matches: SkillMatch[] = [];

    for (const skill of this.skills.values()) {
      if (!skill.enabled || skill.state === 'disabled') continue;

      const reasons: string[] = [];
      let score = 0;

      // 1. 触发器完全匹配 (权重: 0.4)
      for (const trigger of skill.triggers) {
        const triggerLower = trigger.toLowerCase();
        if (normalized.includes(triggerLower)) {
          score += 0.4;
          reasons.push(`Trigger matched: "${trigger}"`);
          break;
        }
      }

      // 2. 关键词部分匹配 (权重: 0.3)
      let keywordHits = 0;
      for (const keyword of skill.keywords) {
        if (normalized.includes(keyword.toLowerCase())) {
          keywordHits++;
        }
      }
      if (keywordHits > 0) {
        score += Math.min(0.3, keywordHits * 0.1);
        reasons.push(`${keywordHits} keyword(s) matched`);
      }

      // 3. 描述语义相似度 (权重: 0.2)
      const descWords = skill.description.toLowerCase().split(/\s+/);
      const overlap = descWords.filter(w => w.length > 3 && normalized.includes(w)).length;
      if (overlap > 0) {
        score += Math.min(0.2, overlap * 0.05);
        reasons.push(`Description overlap: ${overlap} word(s)`);
      }

      // 4. 历史成功率加权 (权重: 0.1)
      if (skill.metrics && skill.metrics.successRate > 0) {
        score += skill.metrics.successRate * 0.1;
        reasons.push(`Historical success rate: ${(skill.metrics.successRate * 100).toFixed(0)}%`);
      }

      if (score >= MINIMUM_SCORE_THRESHOLD) {
        matches.push({ skill, score: Math.min(1, score), reasons });
      }
    }

    // 按分数降序排列
    matches.sort((a, b) => b.score - a.score);

    return matches.slice(0, topK);
  }

  /**
   * 根据自然语言触发器寻找最佳技能。
   */
  resolveByTrigger(trigger: string): SkillManifest | null {
    const matches = this.match(trigger, 1);
    // 只有高置信度 (>0.5) 才返回
    return matches.length > 0 && matches[0].score > 0.5 ? matches[0].skill : null;
  }

  // ==========================================================================
  // Dependency Management
  // ==========================================================================

  /**
   * 获取一个技能的所有直接依赖。
   */
  getDirectDependencies(skillId: string): SkillDependency[] {
    const skill = this.skills.get(skillId);
    return skill?.dependencies || [];
  }

  /**
   * 解析一个技能的所有传递依赖 (拓扑排序)。
   */
  resolveDependencies(skillId: string): string[] {
    const visited = new Set<string>();
    const result: string[] = [];

    const visit = (id: string) => {
      if (visited.has(id)) return;
      visited.add(id);

      const skill = this.skills.get(id);
      if (!skill) return;

      for (const dep of skill.dependencies) {
        if (dep.required) {
          visit(dep.skillId);
        }
      }

      result.push(id);
    };

    visit(skillId);
    return result.filter(id => id !== skillId); // 排除自身
  }

  /**
   * 获取依赖某个技能的所有其他技能。
   */
  getDependents(skillId: string): string[] {
    return Array.from(this.dependentsGraph.get(skillId) || []);
  }

  /**
   * 检查是否存在循环依赖。
   */
  detectCircularDependency(skillId: string, dependencyChain: string[] = []): string[] | null {
    if (dependencyChain.includes(skillId)) {
      return [...dependencyChain, skillId];
    }

    const skill = this.skills.get(skillId);
    if (!skill) return null;

    const chain = [...dependencyChain, skillId];
    for (const dep of skill.dependencies) {
      if (!dep.required) continue;
      const cycle = this.detectCircularDependency(dep.skillId, chain);
      if (cycle) return cycle;
    }

    return null;
  }

  // ==========================================================================
  // Validation
  // ==========================================================================

  /**
   * 验证技能清单的完整性和正确性。
   */
  validateManifest(manifest: SkillManifest): SkillValidationResult {
    const errors: SkillValidationError[] = [];
    const warnings: SkillValidationWarning[] = [];

    // 必填字段检查
    for (const field of REQUIRED_FIELDS) {
      if (!manifest[field]) {
        errors.push({
          field,
          message: `Missing required field: ${field}`,
          code: 'MISSING_REQUIRED_FIELD',
        });
      }
    }

    // ID 格式检查 (kebab-case)
    if (manifest.id && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(manifest.id)) {
      errors.push({
        field: 'id',
        message: 'Skill ID must be kebab-case (e.g., "meeting-summary")',
        code: 'INVALID_ID_FORMAT',
      });
    }

    // 版本号检查
    if (manifest.version && !SEMVER_RE.test(manifest.version)) {
      errors.push({
        field: 'version',
        message: 'Version must follow semver (e.g., "1.0.0")',
        code: 'INVALID_VERSION',
      });
    }

    // 分类检查
    if (manifest.category && !VALID_CATEGORIES.includes(manifest.category)) {
      errors.push({
        field: 'category',
        message: `Invalid category. Must be one of: ${VALID_CATEGORIES.join(', ')}`,
        code: 'INVALID_CATEGORY',
      });
    }

    // 执行模式检查
    if (manifest.executionMode && !VALID_EXECUTION_MODES.includes(manifest.executionMode)) {
      errors.push({
        field: 'executionMode',
        message: `Invalid execution mode. Must be one of: ${VALID_EXECUTION_MODES.join(', ')}`,
        code: 'INVALID_EXECUTION_MODE',
      });
    }

    // 触发器检查
    if (manifest.triggers && manifest.triggers.length === 0) {
      warnings.push({
        field: 'triggers',
        message: 'No triggers defined. Skill will only be discoverable via keyword search.',
        suggestion: 'Add at least one natural language trigger.',
      });
    }

    // 状态检查
    if (manifest.state && !VALID_LIFECYCLE_STATES.includes(manifest.state)) {
      errors.push({
        field: 'state',
        message: `Invalid lifecycle state. Must be one of: ${VALID_LIFECYCLE_STATES.join(', ')}`,
        code: 'INVALID_STATE',
      });
    }

    // 依赖检查：引用的技能是否存在
    if (manifest.dependencies) {
      for (const dep of manifest.dependencies) {
        if (dep.required && !this.skills.has(dep.skillId)) {
          warnings.push({
            field: `dependencies.${dep.skillId}`,
            message: `Required dependency "${dep.skillId}" is not registered`,
            suggestion: `Register "${dep.skillId}" first or mark it as optional.`,
          });
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      validatedAt: Date.now(),
    };
  }

  /**
   * 对单个已注册技能重新验证。
   */
  revalidate(skillId: string): SkillValidationResult | null {
    const manifest = this.skills.get(skillId);
    if (!manifest) return null;

    const result = this.validateManifest(manifest);
    // 根据验证结果更新状态
    manifest.state = result.valid ? 'validated' : 'error';
    return result;
  }

  // ==========================================================================
  // Metrics
  // ==========================================================================

  /**
   * 更新技能的执行指标。
   */
  updateMetrics(skillId: string, partial: Partial<SkillMetrics>): void {
    const skill = this.skills.get(skillId);
    if (!skill) return;

    skill.metrics = {
      ...(skill.metrics || this.defaultMetrics()),
      ...partial,
      lastEvaluatedAt: Date.now(),
    };
    skill.updatedAt = Date.now();
  }

  /**
   * 记录一次技能执行结果，更新指标。
   */
  recordExecution(skillId: string, success: boolean, durationMs: number, tokensConsumed: number): void {
    const skill = this.skills.get(skillId);
    if (!skill) return;

    const prev = skill.metrics || this.defaultMetrics();
    const totalExecutions = prev.totalExecutions + 1;
    const prevSuccesses = prev.successRate * prev.totalExecutions;

    skill.metrics = {
      successRate: (prevSuccesses + (success ? 1 : 0)) / totalExecutions,
      avgDurationMs: (prev.avgDurationMs * prev.totalExecutions + durationMs) / totalExecutions,
      avgTokensConsumed: Math.round(
        (prev.avgTokensConsumed * prev.totalExecutions + tokensConsumed) / totalExecutions,
      ),
      userRating: prev.userRating,
      totalExecutions,
      lastExecutedAt: Date.now(),
      lastEvaluatedAt: Date.now(),
    };

    skill.updatedAt = Date.now();
  }

  // ==========================================================================
  // Accessors
  // ==========================================================================

  /** 获取单个技能 */
  get(skillId: string): SkillManifest | undefined {
    return this.skills.get(skillId);
  }

  /** 获取所有已注册技能 */
  getAll(): SkillManifest[] {
    return Array.from(this.skills.values());
  }

  /** 获取已注册技能数量 */
  get size(): number {
    return this.skills.size;
  }

  /** 按分类统计技能数量 */
  countByCategory(): Map<SkillCategory, number> {
    const counts = new Map<SkillCategory, number>();
    for (const [category, ids] of this.categoryIndex) {
      counts.set(category, ids.size);
    }
    return counts;
  }

  /** 按状态统计技能数量 */
  countByState(): Map<SkillLifecycleState, number> {
    const counts = new Map<SkillLifecycleState, number>();
    for (const skill of this.skills.values()) {
      const current = counts.get(skill.state) || 0;
      counts.set(skill.state, current + 1);
    }
    return counts;
  }

  /** 订阅变更 */
  onChange(listener: () => void): () => void {
    this.changeListeners.push(listener);
    return () => {
      const idx = this.changeListeners.indexOf(listener);
      if (idx >= 0) this.changeListeners.splice(idx, 1);
    };
  }

  // ==========================================================================
  // Private Helpers
  // ==========================================================================

  private defaultMetrics(): SkillMetrics {
    return {
      successRate: 0,
      avgDurationMs: 0,
      avgTokensConsumed: 0,
      userRating: 0,
      totalExecutions: 0,
      lastEvaluatedAt: Date.now(),
    };
  }

  private compareVersions(a: string, b: string): number {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
  }

  private indexCategory(skillId: string, category: SkillCategory): void {
    if (!this.categoryIndex.has(category)) {
      this.categoryIndex.set(category, new Set());
    }
    this.categoryIndex.get(category)!.add(skillId);
  }

  private deindexCategory(skillId: string, category: SkillCategory): void {
    this.categoryIndex.get(category)?.delete(skillId);
  }

  private indexKeywords(skillId: string, words: string[]): void {
    for (const word of words) {
      const key = word.toLowerCase();
      if (!this.keywordIndex.has(key)) {
        this.keywordIndex.set(key, new Set());
      }
      this.keywordIndex.get(key)!.add(skillId);
    }
  }

  private deindexKeywords(skillId: string, words: string[]): void {
    for (const word of words) {
      this.keywordIndex.get(word.toLowerCase())?.delete(skillId);
    }
  }

  private indexTrigger(skillId: string, trigger: string): void {
    const key = trigger.toLowerCase();
    if (!this.triggerIndex.has(key)) {
      this.triggerIndex.set(key, new Set());
    }
    this.triggerIndex.get(key)!.add(skillId);
  }

  private deindexTrigger(skillId: string, trigger: string): void {
    this.triggerIndex.get(trigger.toLowerCase())?.delete(skillId);
  }

  private updateDependencyGraph(skillId: string, deps: SkillDependency[]): void {
    for (const dep of deps) {
      if (!this.dependentsGraph.has(dep.skillId)) {
        this.dependentsGraph.set(dep.skillId, new Set());
      }
      this.dependentsGraph.get(dep.skillId)!.add(skillId);
    }
  }

  private searchByText(query: string): Set<string> {
    const matchedIds = new Set<string>();

    // 关键词索引搜索
    for (const [keyword, ids] of this.keywordIndex) {
      if (keyword.includes(query) || query.includes(keyword)) {
        ids.forEach(id => matchedIds.add(id));
      }
    }

    // 名称/描述搜索
    for (const [id, skill] of this.skills) {
      if (
        skill.name.toLowerCase().includes(query) ||
        skill.description.toLowerCase().includes(query)
      ) {
        matchedIds.add(id);
      }
    }

    return matchedIds;
  }

  private notifyChange(): void {
    for (const listener of this.changeListeners) {
      try { listener(); } catch (e) { /* swallow */ }
    }
  }
}

// ============================================================================
// Singleton
// ============================================================================

/** 全局技能注册中心单例 */
let _globalRegistry: SkillRegistry | null = null;

export function getSkillRegistry(): SkillRegistry {
  if (!_globalRegistry) {
    _globalRegistry = new SkillRegistry();
  }
  return _globalRegistry;
}

export function resetSkillRegistry(): void {
  _globalRegistry = null;
}
