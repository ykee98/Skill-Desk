/**
 * SkillDesk — PromptCache
 *
 * 轻量级语义缓存层：对节点的"输入参数 + 技能指令"进行 Hash 摘要，
 * 命中缓存时跳过 LLM 调用，降低 Token 消耗和响应延迟。
 *
 * 核心能力：
 * - computeKey: DJB2A Hash (零依赖，<1ms)
 * - get/set:   内存 Map 存储，支持 TTL 自动过期
 * - stats:     命中率/容量统计
 *
 * 设计原则：
 * - 纯内存实现（预留接口后续扩展 localStorage/Redis）
 * - 输入参数按 key 排序后序列化，保证确定性
 * - 缓存键格式: "skillId::hash"
 */

// ============================================================================
// Types
// ============================================================================

interface CacheEntry {
  result: unknown;
  cachedAt: number;
  ttl: number;
  hitCount: number;
}

interface CacheStats {
  size: number;
  hits: number;
  totalRequests: number;
}

// ============================================================================
// Hash (DJB2A variant)
// ============================================================================

/**
 * DJB2A 多项式 Hash。
 *
 * 经典字符串哈希算法变体，使用 XOR 代替加法以提高分布均匀性。
 * 返回 8 位十六进制字符串（32-bit 无符号）。
 * 零外部依赖，~0.1ms 对 10KB 输入。
 */
function djb2a(str: string): string {
  let hash = 5381;                       // 初始质数
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) ^ str.charCodeAt(i);  // hash * 33 XOR char
  }
  return (hash >>> 0).toString(16);      // 无符号 32-bit → hex
}

// ============================================================================
// PromptCache
// ============================================================================

export class PromptCache {
  private store = new Map<string, CacheEntry>();
  private totalHits = 0;
  private totalRequests = 0;

  // ==========================================================================
  // Public API
  // ==========================================================================

  /**
   * 计算节点的缓存键。
   *
   * 对 input 按 key 排序后 JSON 序列化，确保 `{a:1,b:2}` 和 `{b:2,a:1}`
   * 生成相同 hash。
   */
  computeKey(skillId?: string, input?: Record<string, unknown>): string {
    const normalized = input
      ? JSON.stringify(input, Object.keys(input).sort())
      : '{}';
    const payload = `${skillId || 'unknown'}::${normalized}`;
    return `${skillId || 'unknown'}::${djb2a(payload)}`;
  }

  /**
   * 查询缓存。
   *
   * 自动检查 TTL 过期 —— 过期条目返回 null 并自动清除。
   * 命中时递增 hitCount。
   */
  get(key: string): unknown | null {
    this.totalRequests++;
    const entry = this.store.get(key);

    if (!entry) return null;

    // TTL 检查 (0 = 永不过期)
    if (entry.ttl > 0 && Date.now() - entry.cachedAt > entry.ttl) {
      this.store.delete(key);
      return null;
    }

    entry.hitCount++;
    this.totalHits++;
    return entry.result;
  }

  /**
   * 写入缓存。
   */
  set(key: string, result: unknown, ttl: number): void {
    this.store.set(key, {
      result,
      cachedAt: Date.now(),
      ttl,
      hitCount: 0,
    });
  }

  /**
   * 删除单条缓存。
   */
  delete(key: string): boolean {
    return this.store.delete(key);
  }

  /**
   * 清空全部缓存。
   */
  clear(): void {
    this.store.clear();
    this.totalHits = 0;
    this.totalRequests = 0;
  }

  /**
   * 查询缓存是否存在且未过期（不递增计数）。
   */
  has(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (entry.ttl > 0 && Date.now() - entry.cachedAt > entry.ttl) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  /**
   * 获取缓存统计信息。
   */
  stats(): CacheStats {
    return {
      size: this.store.size,
      hits: this.totalHits,
      totalRequests: this.totalRequests,
    };
  }
}

// ============================================================================
// Singleton
// ============================================================================

let defaultCache: PromptCache | null = null;

/** 获取全局默认的 PromptCache 实例 */
export function getPromptCache(): PromptCache {
  if (!defaultCache) {
    defaultCache = new PromptCache();
  }
  return defaultCache;
}

/** 重置全局实例 (测试用) */
export function resetPromptCache(): void {
  defaultCache = null;
}
