# ModelScaper — Implementation Status

Updated: 2026-12-27

## Completed
- [x] **Phase 0: Verify**
  - Saved full specification to `BRIEF.md`.
  - Verified all 9 upstream repositories against pinned commits (`scripts/verify-upstreams.mjs`).
  - Recorded licenses, toolchain constraints, and architecture in `DECISIONS.md`.
- [x] **Phase 1: ModelScaper Browser Studio (`apps/artifact`) & Core Monorepo Packages**
  - `packages/schema`: Zod schemas (`AssetSpec`, `StyleConfig`, `BodyMeasurements`, `GearSlots`, `ClipVariant`, `QAReport`, `PerformanceMetrics`, `ApprovalCard`, `ProjectDirection`, `ENGINE_PROFILES`).
  - `packages/providers`: Extensible `AssetProviderAdapter` & `ProviderRegistry` with built-in adapters for **Local Procedural Engine**, **Tripo3D** (REST v3), **Meshy.ai** (REST v2), **ElevenLabs.io** (REST v1 TTS/SFX, EN/SV), **Higgsfield** (REST + MCP), and **Custom REST** adapter + `BudgetPolicy` guardrails & side-by-side Cost Comparison.
  - `packages/core`: Procedural rigged Humanoid (Hero/Standard/Crowd, Real/Heroic/Chibi, fingers & toes, eye bones, jaw, gear sockets), Quadruped Wolf, 6 live visual styles (True-to-Life, Cartoon, Anime, Manga, Cel-Shaded, Soft), 5-Room Interactive Dungeon with 7 live themes + Gore setting, Seeded Trees & Reactive Wind/Character Grass Field, Static & Mechanical Generators (Stone, Wall, Animated Door, Walkable House, Sword, Rolling Cart), Joint Limits + Pole-enforced 2-Bone IK, Performance Profiler & Automatic QA.
  - `packages/motion`: Phase 1 Humanoid & Quadruped clip catalog, non-destructive `ClipVariant`, Combat Lab, Active-Ragdoll Impact impulses, Browser Lip Sync (English/Swedish text + uploaded audio RMS/ZCR visemes).
  - `packages/export`: GLB binary exporter, STL 3D print exporter, 8-Direction 2D Sprite Sheet PNG/JSON renderer, 10 Coded PixelFX effects, Multi-Engine Manifest & `CREDITS.json`.
  - `packages/assistant`: Shared studio tool runner matching the MCP tool schema.
  - `apps/artifact`: Full ModelScaper Studio UI, live Three.js Viewport, Play Mode, Providers & Settings Modal, IndexedDB Version History + secret-safe project backup, Approval Canvas, Timeline.

## Next Phases (Queued)
- [ ] **Phase 2 (`apps/web`, `packages/db`, `apps/mcp`, `workers/blender`, `workers/sculta`)**: Multi-user Next.js server, Postgres migrations, Redis job queue, S3/MinIO storage, live headless Blender 5.2 LTS & Sculta container workers.
- [ ] **Phase 3–9**: Full external Mesh2Motion 200+ clip pack ingestion, headless engine import CI verification, live paid provider tests (gated on user approval).
