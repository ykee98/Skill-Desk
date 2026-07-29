/**
 * SkillDesk — ContextCompressor
 *
 * 轻量级上下文压缩网关：在 DAG 节点间传递数据时进行清洗与截断，
 * 防止上游长文本输出撑爆下游节点的 Token 预算。
 *
 * 核心能力：
 * - clean:  规则清洗 (HTML 标签、不可见字符、连续空白)
 * - truncate: 智能截断 (超阈值时保留头尾关键片段)
 * - compress:  组合入口 (clean → truncate → CompressResult)
 *
 * 零外部依赖，仅使用 ES 内置正则。
 */

import type { CompressOptions, CompressResult } from './types';

// ============================================================================
// Defaults
// ============================================================================

const DEFAULT_MAX_LENGTH = 8000;
const DEFAULT_HEAD_RATIO = 0.4;
const DEFAULT_TAIL_RATIO = 0.4;
const DEFAULT_TRUNCATION_MARKER = '\n\n…[上下文已压缩，省略中间 %CUT% 字符]…\n\n';

// ============================================================================
// Clean rules — 正则清洗流水线
// ============================================================================

/** 单条清洗规则 */
interface CleanRule {
  name: string;
  pattern: RegExp;
  replacement: string;
}

const CLEAN_RULES: CleanRule[] = [
  // 1. HTML 注释 <!-- ... -->
  { name: 'html-comments', pattern: /<!--[\s\S]*?-->/g, replacement: '' },

  // 2. <script> / <style> 标签及内容
  { name: 'script-style-tags', pattern: /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, replacement: '' },

  // 3. 常见 HTML 标签 (保留标签内文本)
  { name: 'html-tags', pattern: /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>/g, replacement: '' },

  // 4. HTML 实体
  { name: 'html-entities', pattern: /&[a-zA-Z]+;|&#\d+;|&#x[0-9a-fA-F]+;/g, replacement: ' ' },

  // 5. 零宽字符
  { name: 'zero-width-chars', pattern: /[​-‏﻿ ]/g, replacement: '' },

  // 6. 连续空白行 (3+ 换行 → 2 换行)
  { name: 'multiple-blank-lines', pattern: /\n{3,}/g, replacement: '\n\n' },

  // 7. 行首行尾空白
  { name: 'leading-trailing-spaces', pattern: /^[ \t]+|[ \t]+$/gm, replacement: '' },

  // 8. 连续空格 (3+ → 2)
  { name: 'multiple-spaces', pattern: / {3,}/g, replacement: '  ' },

  // 9. 控制字符 (保留换行/制表)
  { name: 'control-chars', pattern: /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, replacement: '' },
];

// ============================================================================
// ContextCompressor
// ============================================================================

export class ContextCompressor {
  private defaultOptions: Required<CompressOptions>;

  constructor(options: CompressOptions = {}) {
    this.defaultOptions = {
      clean: options.clean ?? true,
      maxLength: options.maxLength ?? DEFAULT_MAX_LENGTH,
      headRatio: options.headRatio ?? DEFAULT_HEAD_RATIO,
      tailRatio: options.tailRatio ?? DEFAULT_TAIL_RATIO,
      truncationMarker: options.truncationMarker ?? DEFAULT_TRUNCATION_MARKER,
    };
  }

  // ==========================================================================
  // Public API
  // ==========================================================================

  /**
   * 主入口：对任意输出进行清洗 + 截断。
   *
   * 如果输入不是 string 或长度未超阈值，则原样返回（不产生额外开销）。
   * 返回 CompressResult 让调用方了解压缩前后的变化。
   */
  compress(input: unknown, options?: CompressOptions): CompressResult {
    const startedAt = Date.now();

    // 合并选项
    const opts = { ...this.defaultOptions, ...options };

    // 非字符串类型不做压缩
    if (typeof input !== 'string') {
      return {
        output: input,
        originalLength: this.measureLength(input),
        compressedLength: this.measureLength(input),
        truncated: false,
        durationMs: Date.now() - startedAt,
      };
    }

    let text = input;
    const originalLength = text.length;

    // Phase 1: 规则清洗
    if (opts.clean) {
      text = this.clean(text);
    }

    // Phase 2: 截断保护
    let truncated = false;
    if (text.length > opts.maxLength) {
      text = this.truncate(text, opts.maxLength, opts.headRatio, opts.tailRatio, opts.truncationMarker);
      truncated = true;
    }

    return {
      output: text,
      originalLength,
      compressedLength: text.length,
      truncated,
      durationMs: Date.now() - startedAt,
    };
  }

  /**
   * 规则清洗：依次应用 CLEAN_RULES 管道。
   */
  clean(text: string): string {
    for (const rule of CLEAN_RULES) {
      text = text.replace(rule.pattern, rule.replacement);
    }
    return text.trim();
  }

  /**
   * 智能截断：保留头部 headRatio 比例 + 尾部 tailRatio 比例，
   * 中间插入截断标记。
   */
  truncate(
    text: string,
    maxLength: number,
    headRatio: number,
    tailRatio: number,
    marker: string,
  ): string {
    // 如果 maxLength 太小，直接硬截断
    if (maxLength <= 0) return '';

    const markerText = marker.replace('%CUT%', String(text.length - maxLength));
    const markerLen = markerText.length;
    const availableLen = maxLength - markerLen;

    if (availableLen <= 0) {
      // 连标记都放不下，直接硬截断
      return text.slice(0, maxLength - 3) + '...';
    }

    const totalRatio = headRatio + tailRatio;
    if (totalRatio <= 0 || totalRatio > 1) {
      // 无效比例，回退到简单的头尾各半
      const half = Math.floor(availableLen / 2);
      return text.slice(0, half) + markerText + text.slice(-half);
    }

    const headLen = Math.floor(availableLen * (headRatio / totalRatio));
    const tailLen = availableLen - headLen;

    // 尽量在自然断点处截断 (段落、句子、单词边界)
    const head = this.cutAtNaturalBreak(text.slice(0, Math.min(headLen + 200, text.length)), headLen, 'forward');
    const tailStart = Math.max(0, text.length - tailLen - 200);
    const tail = this.cutAtNaturalBreak(text.slice(tailStart), Math.min(tailLen, text.length - tailStart), 'backward');

    return head + markerText + tail;
  }

  // ==========================================================================
  // Private helpers
  // ==========================================================================

  /**
   * 在自然断点处切割文本。
   *
   * @param chunk  待切割的文本片段
   * @param target 目标长度
   * @param direction 'forward' 从头往后找断点 | 'backward' 从尾往前找断点
   */
  private cutAtNaturalBreak(chunk: string, target: number, direction: 'forward' | 'backward'): string {
    if (chunk.length <= target) return chunk;

    // 断点优先级：段落 > 句子 > 单词
    const breakPatterns = [
      /\n\n/g,    // 段落
      /\n/g,      // 换行
      /[.。!！?？;；\n]/g,  // 句子结束
      /[,，、\s]/g,  // 单词/短语边界
    ];

    if (direction === 'forward') {
      for (const pattern of breakPatterns) {
        const text = chunk.slice(0, target);
        let lastBreak = -1;
        let match: RegExpExecArray | null;
        pattern.lastIndex = 0;
        while ((match = pattern.exec(text)) !== null) {
          lastBreak = match.index + match[0].length;
        }
        if (lastBreak > target * 0.6) {
          return chunk.slice(0, lastBreak);
        }
      }
      return chunk.slice(0, target);
    } else {
      // backward: 从尾部找断点
      const offset = Math.max(0, chunk.length - target);
      for (const pattern of breakPatterns) {
        const tailText = chunk.slice(offset);
        pattern.lastIndex = 0;
        const match = pattern.exec(tailText);
        if (match && match.index > 0 && match.index < target * 0.4) {
          return chunk.slice(offset + match.index);
        }
      }
      return chunk.slice(offset);
    }
  }

  /** 估算输入的长度 (字符串按字符数，其他按 JSON 序列化长度) */
  private measureLength(input: unknown): number {
    if (typeof input === 'string') return input.length;
    if (input === null || input === undefined) return 0;
    try {
      return JSON.stringify(input).length;
    } catch {
      return 0;
    }
  }
}

// ============================================================================
// Singleton
// ============================================================================

let defaultCompressor: ContextCompressor | null = null;

/** 获取全局默认的 ContextCompressor 实例 */
export function getCompressor(): ContextCompressor {
  if (!defaultCompressor) {
    defaultCompressor = new ContextCompressor();
  }
  return defaultCompressor;
}

/** 重置全局实例 (测试用) */
export function resetCompressor(): void {
  defaultCompressor = null;
}
