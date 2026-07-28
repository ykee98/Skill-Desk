# SkillDesk Project Instructions

## Project Overview

SkillDesk is an AI-powered skill-based office agent. It transforms monolithic AI agents into composable, orchestratable, and evaluatable skill modules.

## Architecture

- **`workspace.html`** — Standalone AI office workspace (frontend app, open in browser)
- **`src/skills/`** — TypeScript skill modular backend (registry, pipeline, decomposer, evaluator)

## Tech Stack

- Frontend: Vanilla HTML/JS + Tailwind CSS CDN (zero build)
- Backend: TypeScript 5.x
- Testing: Vitest

## Common Commands

```bash
npm install          # Install dependencies
npm run test         # Run 49 tests
npm run typecheck    # TypeScript check
npm run demo         # Run end-to-end demo
```

## Code Quality

- Functions < 50 lines
- Files < 800 lines
- No deep nesting (>4 levels)
- Proper error handling
- Immutable patterns preferred

## Git Workflow

- Branch: `skilldesk`
- Remote: `https://github.com/ykee98/Skill-Desk`
- Git identity: KeKe <ykee0825@gmail.com>
