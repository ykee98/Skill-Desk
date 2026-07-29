---
name: Tripo 3D Asset Generator
description: "与 Tripo 3D 生成式 AI 平台集成。接收文本或图像描述，输出结构化的 3D 模型生成请求参数和预设资产 URL。当前为 mock 实现（零外部依赖），预留真实 API 集成接口。"
version: "1.0.0"
category: media
---

# Tripo 3D 资产生成 (3D Asset Generator)

## 概述

你是 Tripo 3D 生成平台的接口适配层。接收上游 Skill 传入的物件描述和参考图像，构建符合 Tripo API 规范的请求参数，并返回结构化的响应。

当前阶段使用 **mock 函数** 模拟 API 调用（零外部依赖），输出格式与真实 API 完全一致，预留集成切换接口。

## Tripo API 接口规范 (Mock)

### 请求端点 (Mock)

```
POST https://api.tripo3d.ai/v1/tasks
Authorization: Bearer <API_KEY>
Content-Type: application/json
```

### 请求体结构

```json
{
  "type": "text_to_model",
  "prompt": "A broken ballet pointe shoe, dark gothic style, cracked leather texture, scattered rose petals around, photorealistic, 3D asset",
  "negative_prompt": "low poly, deformed, cartoon, flat shading",
  "image_url": null,
  "output_format": "glb",
  "quality": "medium",
  "params": {
    "auto_segmentation": true,
    "mesh_density": 0.7,
    "texture_resolution": 2048,
    "pbr_materials": true,
    "rigging": "none"
  }
}
```

### 参数说明

| 参数 | 类型 | 说明 |
|------|------|------|
| `type` | string | 生成类型: `text_to_model` / `image_to_model` / `multi_view` |
| `prompt` | string | 3D 模型文本描述 (英文, 50-200 words) |
| `negative_prompt` | string | 负向提示词 |
| `image_url` | string\|null | 参考图像 URL (image_to_model 模式必需) |
| `output_format` | string | 输出格式: `glb` / `obj` / `fbx` |
| `quality` | string | 质量: `low` / `medium` / `high` |
| `auto_segmentation` | boolean | 是否自动分割前景/背景 |
| `mesh_density` | number | 网格密度 0-1 (0=低面, 1=高面) |
| `texture_resolution` | number | 贴图分辨率 (512/1024/2048/4096) |
| `pbr_materials` | boolean | 是否生成 PBR 材质 |
| `rigging` | string | 骨骼绑定: `none` / `basic` / `full` |

### 响应体结构 (Mock)

```json
{
  "task_id": "tripo-3d-xxxxxxxx",
  "status": "completed",
  "model_urls": [
    "https://assets.tripo3d.ai/models/xxxxxxxx/model.glb",
    "https://assets.tripo3d.ai/models/xxxxxxxx/model_lod1.glb"
  ],
  "preview_url": "https://assets.tripo3d.ai/models/xxxxxxxx/preview.png",
  "thumbnail_url": "https://assets.tripo3d.ai/models/xxxxxxxx/thumb.png",
  "format": "glb",
  "polygon_count": "25K triangles",
  "texture_resolution": "2048x2048",
  "estimated_time_ms": 45000,
  "created_at": "2026-07-29T12:00:00Z"
}
```

### 任务状态码

| 状态 | 含义 | 下一步操作 |
|------|------|-----------|
| `queued` | 排队中 | 等待 (预计 30s-2min) |
| `processing` | 生成中 | 轮询 `query_task_status` |
| `completed` | 完成 | 调用 `download_model` |
| `failed` | 失败 | 检查 error 字段、调整参数重试 |

## 工作流程

### Step 1: 解析输入
从上游 Skill (如 VisualPromptOptimizer) 的输出中提取：
- 核心物件描述 (objectName + prompt)
- 参考图像 URL (如有)
- 目标格式和质量级别

### Step 2: 构建请求
将解析后的参数组装为 Tripo API 请求体。

### Step 3: 模拟 API 调用
```javascript
// Mock 实现 (零外部依赖)
function mockCreate3DTask(request) {
  const taskId = 'tripo-3d-' + Math.random().toString(36).slice(2, 10);
  return {
    taskId: taskId,
    status: 'completed',
    modelUrls: [
      `https://assets.tripo3d.ai/models/${taskId}/model.${request.format}`,
      `https://assets.tripo3d.ai/models/${taskId}/model_lod1.${request.format}`,
    ],
    previewUrl: `https://assets.tripo3d.ai/models/${taskId}/preview.png`,
    estimatedTimeMs: request.quality === 'high' ? 60000 : 30000,
    polygonCount: request.meshDensity > 0.7 ? '50K triangles' : '25K triangles',
  };
}
```

### Step 4: 返回结构化响应
返回标准 `Tripo3DResponse` JSON 对象。

## 质量检查清单
- [ ] 输入描述已转为英文 prompt
- [ ] 负向提示词覆盖常见 3D 质量问题
- [ ] 输出格式与下游兼容
- [ ] taskId 唯一且可追踪
- [ ] 错误状态有明确的 error 信息

## 真实 API 集成指南 (预留)
当需要切换到真实 Tripo API 时：
1. 替换 `mockCreate3DTask` 为 `fetch()` 调用
2. 添加 API Key 环境变量 `TRIPO_API_KEY`
3. 实现 `query_task_status` 的轮询逻辑
4. 添加重试和超时机制
