/**
 * SkillDesk — SkillLoader
 *
 * 从现有 SKILL.md 文件自动发现、解析并转换为 SkillManifest。
 * 桥接旧架构 (文件系统 + SKILL.md) 与新架构 (SkillRegistry + SkillManifest)。
 *
 * 工作流程:
 *   SKILLs/ 目录 → 扫描 SKILL.md → YAML 解析 → 智能推断字段 → SkillManifest → SkillRegistry
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

import { getSkillRegistry } from './registry';
import type {
  SkillCategory,
  SkillDependency,
  SkillExecutionMode,
  SkillManifest,
  SkillTool,
} from './types';

// ============================================================================
// Types
// ============================================================================

interface SkillMdFrontmatter {
  name: string;
  description: string;
  license?: string;
  official?: boolean;
  version?: string;
  metadata?: Record<string, unknown>;
}

interface LoaderOptions {
  /** 是否自动注册到全局 SkillRegistry */
  autoRegister?: boolean;
  /** 是否启用加载的技能 */
  enableByDefault?: boolean;
  /** 配置文件路径 (skills.config.json) */
  configPath?: string;
}

interface LoadResult {
  /** 成功加载的技能清单 */
  manifests: SkillManifest[];
  /** 加载失败的技能目录 */
  errors: Array<{ dir: string; reason: string }>;
  /** 加载耗时 (ms) */
  durationMs: number;
}

// ============================================================================
// Category Inference Map
// ============================================================================

/** 从技能 ID/名称 推断分类 */
const CATEGORY_HINTS: Array<{ pattern: RegExp; category: SkillCategory }> = [
  { pattern: /(pptx|ppt|remotion|presentation|slide|演示|幻灯片)/i, category: 'document' },
  { pattern: /(docx|doc|word|document|文档)/i, category: 'document' },
  { pattern: /(xlsx|xls|excel|spreadsheet|表格|csv)/i, category: 'spreadsheet' },
  { pattern: /(pdf)/i, category: 'document' },
  { pattern: /(email|mail|imap|smtp|邮件)/i, category: 'communication' },
  { pattern: /(playwright|browser|web.?brows|selenium|浏览器)/i, category: 'browser' },
  { pattern: /(search|检索|搜索|查找)/i, category: 'knowledge' },
  { pattern: /(data|analysis|stock|统计|分析|数据|chart|图表)/i, category: 'data' },
  { pattern: /(schedule|日历|日程|安排|reminder|提醒)/i, category: 'scheduling' },
  { pattern: /(design|canvas|frontend|皮肤|theme|ui)/i, category: 'media' },
  { pattern: /(writer|planner|article|content|写作|内容)/i, category: 'document' },
  { pattern: /(plan|创建.*计划|create.*plan)/i, category: 'automation' },
  { pattern: /(skill.?creator|skill.?vetter|技能)/i, category: 'custom' },
  { pattern: /(weather|天气)/i, category: 'custom' },
  { pattern: /(music|音乐|film|电影)/i, category: 'media' },
  { pattern: /(note|笔记)/i, category: 'knowledge' },
  { pattern: /(game|游戏)/i, category: 'media' },
  { pattern: /(video|seedance|视频|seedream|image|图片)/i, category: 'media' },
];

/** 从技能名称/描述提取关键词 */
function extractKeywords(name: string, description: string): string[] {
  const combined = `${name} ${description}`.toLowerCase();
  const words = combined
    .replace(/[()（）,.;:!?，。；：！？""''""【】\[\]{}]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 2)
    .filter(w => !['the', 'and', 'for', 'when', 'with', 'that', 'this', 'any', 'all', 'use', 'can', 'has', 'its', 'you', 'are', 'not', 'new', 'from', 'get'].includes(w));

  // 去重 + 限制数量
  const unique = [...new Set(words)];
  return unique.slice(0, 12);
}

/** 从技能名称推断自然语言触发器 */
function generateTriggers(name: string): string[] {
  const triggers: string[] = [];

  // 英文名作为触发器
  triggers.push(name);

  // 中文映射
  const chineseMap: Record<string, string[]> = {
    'pptx': ['生成PPT', '制作演示文稿', '创建幻灯片', 'PPT制作'],
    'docx': ['生成文档', '创建Word', '写报告', '文档编辑'],
    'xlsx': ['处理表格', '分析Excel', '电子表格', 'Excel处理'],
    'pdf': ['处理PDF', 'PDF转换', '编辑PDF'],
    'web-search': ['搜索', '网上搜索', '检索信息'],
    'playwright': ['打开网页', '浏览器操作', '网页自动化'],
    'imap-smtp-email': ['发送邮件', '查邮件', '邮箱'],
    'daily-trending': ['今日热点', '热门新闻', '趋势'],
    'create-plan': ['制定计划', '创建方案', '规划'],
    'remotion': ['生成视频', '视频制作', '动画'],
    'canvas-design': ['设计海报', '设计图片', '画图'],
    'frontend-design': ['设计页面', '前端设计', 'UI设计'],
    'stock-analyzer': ['分析股票', '股票分析'],
    'weather': ['查天气', '天气预报'],
  };

  if (chineseMap[name]) {
    triggers.push(...chineseMap[name]);
  }

  return triggers;
}

/** 推断执行模式 */
function inferExecutionMode(id: string, description: string): SkillExecutionMode {
  if (/batch|parallel|同时|并行|批量/i.test(description)) return 'parallel';
  if (/conditional|条件|if.*then|判断/i.test(description)) return 'conditional';
  if (/loop|repeat|反复|迭代|直到/i.test(description)) return 'loop';
  return 'sequential';
}

/** 推断依赖关系 */
function inferDependencies(id: string, description: string): SkillDependency[] {
  const deps: SkillDependency[] = [];

  // 从描述中猜依赖: "uses pptx to..." → 依赖 pptx
  const refPattern = /(?:use|using|via|through|with|基于|使用)\s+`?(\w[\w-]*)`?/gi;
  let match: RegExpExecArray | null;
  while ((match = refPattern.exec(description)) !== null) {
    const depId = match[1].toLowerCase();
    if (depId !== id && /^[a-z][a-z0-9-]+$/.test(depId)) {
      deps.push({ skillId: depId, version: '>=1.0.0', required: false, reason: 'Inferred from description' });
    }
  }

  return deps.slice(0, 3);
}

// ============================================================================
// SkillLoader
// ============================================================================

export class SkillLoader {
  private options: Required<LoaderOptions>;

  constructor(options: LoaderOptions = {}) {
    this.options = {
      autoRegister: options.autoRegister ?? true,
      enableByDefault: options.enableByDefault ?? true,
      configPath: options.configPath ?? '',
    };
  }

  /**
   * 从单个目录加载 SKILL.md 并转换为 SkillManifest。
   */
  loadFromDir(skillDir: string): SkillManifest | null {
    const skillMdPath = path.join(skillDir, 'SKILL.md');

    if (!fs.existsSync(skillMdPath)) {
      return null;
    }

    try {
      const raw = fs.readFileSync(skillMdPath, 'utf-8');
      const { frontmatter, content } = this.parseFrontmatter(raw);

      if (!frontmatter.name) {
        console.warn(`[SkillLoader] Skipping ${skillDir}: no "name" in frontmatter`);
        return null;
      }

      // 用文件夹名作为 ID (与现有架构一致)
      const id = path.basename(skillDir);
      const name = frontmatter.name;
      const description = (frontmatter.description || '').replace(/^"|"$/g, '');
      const version = frontmatter.version || '1.0.0';

      // 智能推断
      const category = this.inferCategory(id, name, description);
      const triggers = generateTriggers(name);
      const keywords = extractKeywords(name, description);
      const executionMode = inferExecutionMode(id, description);
      const dependencies = inferDependencies(id, description);

      // 提取工具 (从 SKILL.md 内容中解析 script/bash 块)
      const tools = this.extractTools(id, content);

      const manifest: SkillManifest = {
        id,
        name,
        version: typeof version === 'string' ? version : String(version),
        description: description.slice(0, 200),
        readme: content.slice(0, 500),
        license: frontmatter.license,
        category,
        state: 'validated',
        triggers,
        keywords,
        dependencies,
        tools,
        executionMode,
        skillPath: path.resolve(skillDir),
        promptPath: skillMdPath,
        estimatedTokens: this.estimateTokens(content),
        tags: [category, frontmatter.official ? 'official' : 'community'].filter(Boolean),
        isBuiltIn: frontmatter.official === true,
        isOfficial: frontmatter.official === true,
        enabled: this.options.enableByDefault,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        metadata: frontmatter.metadata,
      };

      return manifest;
    } catch (error) {
      console.warn(`[SkillLoader] Failed to load ${skillDir}:`, error);
      return null;
    }
  }

  /**
   * 扫描目录，加载所有技能。
   */
  loadFromRoot(skillsRoot: string, configPath?: string): LoadResult {
    const startedAt = Date.now();
    const manifests: SkillManifest[] = [];
    const errors: Array<{ dir: string; reason: string }> = [];

    if (!fs.existsSync(skillsRoot)) {
      return { manifests, errors: [{ dir: skillsRoot, reason: 'Directory not found' }], durationMs: Date.now() - startedAt };
    }

    // 加载全局配置 (skills.config.json)
    const config = this.loadConfig(configPath || path.join(skillsRoot, 'skills.config.json'));

    // 扫描所有子目录
    const entries = fs.readdirSync(skillsRoot);

    for (const entry of entries) {
      const fullPath = path.join(skillsRoot, entry);

      // 跳过非目录、隐藏文件和 node_modules
      if (entry.startsWith('.') || entry === 'node_modules') continue;

      let stat: fs.Stats;
      try { stat = fs.statSync(fullPath); } catch { continue; }
      if (!stat.isDirectory()) continue;

      // 检查是否有 SKILL.md
      const skillMdPath = path.join(fullPath, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;

      const manifest = this.loadFromDir(fullPath);

      if (manifest) {
        // 应用配置覆盖
        const defaultConfig = config.defaults[entry];
        if (defaultConfig) {
          manifest.enabled = defaultConfig.enabled !== false;
        }

        manifests.push(manifest);

        // 自动注册到全局 SkillRegistry
        if (this.options.autoRegister) {
          getSkillRegistry().register(manifest);
        }
      } else {
        errors.push({ dir: fullPath, reason: 'Failed to parse SKILL.md' });
      }
    }

    return { manifests, errors, durationMs: Date.now() - startedAt };
  }

  /**
   * 加载项目内置的 SKILLs/ 目录，并同步到 SkillRegistry。
   */
  loadBundledSkills(): LoadResult {
    const bundledRoot = this.findBundledSkillsRoot();
    if (!bundledRoot) {
      return { manifests: [], errors: [{ dir: 'SKILLs/', reason: 'Bundled skills directory not found' }], durationMs: 0 };
    }

    console.log(`[SkillLoader] Loading bundled skills from: ${bundledRoot}`);
    return this.loadFromRoot(bundledRoot);
  }

  // ==========================================================================
  // Private helpers
  // ==========================================================================

  private parseFrontmatter(raw: string): { frontmatter: SkillMdFrontmatter; content: string } {
    const normalized = raw.replace(/^﻿/, '');
    const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);

    if (!match) {
      return { frontmatter: { name: '', description: '' }, content: normalized };
    }

    let frontmatter: SkillMdFrontmatter = { name: '', description: '' };
    try {
      const parsed = yaml.load(match[1]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        frontmatter = parsed as SkillMdFrontmatter;
      }
    } catch {
      // YAML parse failed — use empty frontmatter
    }

    const content = normalized.slice(match[0].length);
    return { frontmatter, content };
  }

  private inferCategory(id: string, name: string, description: string): SkillCategory {
    const combined = `${id} ${name} ${description}`.toLowerCase();
    for (const hint of CATEGORY_HINTS) {
      if (hint.pattern.test(combined)) {
        return hint.category;
      }
    }
    return 'custom';
  }

  private extractTools(_skillId: string, content: string): SkillTool[] {
    const tools: SkillTool[] = [];

    // 从 SKILL.md 中解析 ```bash 和 ```python 块作为工具提示
    const scriptBlockRe = /```(bash|sh|python|py|node|js)\s*\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    let toolIndex = 0;

    while ((match = scriptBlockRe.exec(content)) !== null) {
      if (toolIndex >= 8) break; // 最多 8 个工具

      const lang = match[1];
      const script = match[2].trim();
      // 取第一行作为工具描述
      const firstLine = script.split('\n')[0].replace(/^#\s*/, '').trim().slice(0, 80);

      tools.push({
        name: `${lang}_script_${toolIndex + 1}`,
        description: firstLine || `${lang} script`,
        parameters: {
          type: 'object',
          properties: {
            script: { type: 'string', description: `${lang} command` },
          },
        },
        estimatedDurationMs: lang === 'python' ? 3000 : 1000,
      });

      toolIndex++;
    }

    return tools;
  }

  private estimateTokens(content: string): number {
    // 粗略估算: ~1.3 tokens per word
    const words = content.split(/\s+/).length;
    return Math.round(words * 1.3);
  }

  private loadConfig(configPath: string): { defaults: Record<string, { enabled?: boolean; order?: number }> } {
    try {
      if (fs.existsSync(configPath)) {
        return JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      }
    } catch {
      // config not available
    }
    return { defaults: {} };
  }

  private findBundledSkillsRoot(): string | null {
    // 按优先级尝试多个可能路径
    const candidates = [
      path.join(process.cwd(), 'SKILLs'),
      path.join(process.cwd(), '..', 'SKILLs'),
      path.resolve(__dirname, '..', '..', '..', 'SKILLs'),
      path.resolve(__dirname, '..', '..', '..', '..', 'SKILLs'),
    ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        return candidate;
      }
    }

    return null;
  }
}

// ============================================================================
// Convenience function
// ============================================================================

/**
 * 一键加载: 扫描 SKILLs/ 目录 → 解析 → 注册到 SkillRegistry。
 */
export function loadAllSkills(skillsRoot?: string): LoadResult {
  const loader = new SkillLoader({ autoRegister: true });

  if (skillsRoot) {
    return loader.loadFromRoot(skillsRoot);
  }

  return loader.loadBundledSkills();
}
