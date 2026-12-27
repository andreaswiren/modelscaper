# ModelScaper — Implementation Status

Updated: 2026-12-27

## Completed
- [x] **Phase 0: Verify**
  - Saved full specification to `BRIEF.md`.
  - Verified all upstream repositories against pinned commits (`scripts/verify-upstreams.mjs`).
  - Recorded licenses, toolchain constraints, and architecture in `DECISIONS.md`.
- [x] **Phase 1: ModelScaper Unified Studio (`apps/artifact`) & Core Monorepo Packages**
  - `packages/schema`: Zod schemas covering all 25 asset categories (Humanoids, Creatures & Robots, Nature & Cosmic, Architecture & Props), `StyleConfig`, `BodyMeasurements`, 10-slot `GearSlots`, `ClipVariant`, `QAReport`, `PerformanceMetrics`, `ApprovalCard`, `ProjectDirection`, `ENGINE_PROFILES`.
  - `packages/providers`: Extensible `AssetProviderAdapter` & `ProviderRegistry` with built-in adapters for **Local Procedural Engine**, **Google GNM (Body & Face, Apache 2.0)**, **Tripo3D (REST v3)**, **Meshy.ai (REST v2)**, **ElevenLabs.io (REST v1 TTS/SFX, EN/SV)**, **Higgsfield (REST + MCP)**, and **Custom REST** adapter + `BudgetPolicy` guardrails & side-by-side Cost Comparison.
  - `packages/core`:
    - Procedural rigged Humanoid (Hero/Standard/Crowd, Real/Heroic/Chibi, fingers & toes, eye bones, jaw, 10-slot modular gear wardrobe with 8 standard kits) + `externalGlb.ts` loader with Mixamo world-axis quaternion posing, in-memory GLB cache, and glTF facial morph target driving.
    - Universal Rigged Creatures & Robots (`creatures.ts`): Wolf Quadruped, Winged Dragon, Galloping Horse, Eagle/Bird, Giant Spider, Reef Shark/Fish, Combat Mech Robot.
    - Universal World, Nature, Cosmic & Architecture Props (`worldProps.ts` + `generators.ts`): Seeded Tree, Flowering Bush, Reactive Grass, Boulder/Rock, Cumulus Cloud, Ringed Planet + Moon, Crystal Cave, Walkable House, Multi-Story Building, Modular Wall, Animated Door, Off-Road Rover, Rolling Cart, Sword Weapon, Treasure Chest, Tavern Furniture, and 5-Room Interactive Dungeon (7 themes + Gore).
    - **Stride 36m Obstacle Course** (`obstacleCourse.ts`) — Auto-Run & Manual Drive (Sprint → Hurdle → Tactical Slide → Chasm Jump → Vault → Stairs → Drop Roll → Target Strike).
    - **QuickPlay 2.5D Side-Scroller Platformer & Side-Shooter** (`platformerLevel.ts`) — Super Mario Wonder-style side-view level with double-jump, spring pad, moving platforms, overhead warp pipe slide tunnel, 19 coins, patrolling enemies, energy-bolt shooter (`F`), Auto-Demo & Manual Play.
    - **Quad 4-View Scissor Renderer** (`StudioViewport.tsx`) — synchronized Orbit + Front + Side + Back views in one WebGL pass.
  - `workers/gnm/gnm_service.py`: Local CPU NumPy **Google GNM V4** generator (Apache 2.0, zero TensorFlow) exporting `gnm-body-v4.glb` (37k verts, 64 joints) and `gnm-head-v4.glb` (17.8k verts, glossy corneas) with 6 real OpenXR-to-PCA facial morph targets (`happy`, `sad`, `angry`, `surprised`, `jawOpen`, `blink`) driven live by Studio's 13 expressions, Blink, and EN/SV Lip Sync.
  - `packages/motion`: Phase 1 Humanoid & Quadruped clip catalog, non-destructive `ClipVariant`, Combat Lab, Active-Ragdoll Impact impulses, Browser Lip Sync (English/Swedish text + uploaded audio RMS/ZCR visemes).
  - `packages/export`: GLB binary exporter, STL 3D print exporter, **3D-to-2D Pixel Art Converter** (`pixelConverter.ts` — Side-Scroller Platformer + Top-Down Zelda/Final Fantasy 4-dir + Isometric 8-dir, 16–128px, 6 retro palettes, 2×2 Bayer dither, crisp 1px outline, live animation preview, PNG + Atlas JSON), 10 Coded PixelFX effects, Multi-Engine Manifest & `CREDITS.json`.
  - `packages/assistant` & `apps/mcp` & `/llms.txt`:
    - Multi-provider LLM adapter layer (**Anthropic**, **OpenAI**, **GitHub Copilot**, **OpenRouter**, **Custom OpenAI-compatible**) with pricing catalog (`in/out/cacheRead/cacheWrite`).
    - **Token Usage Ledger & Pre-Call Threshold Enforcement** (`tokenLedger.ts`) with global, per-API-key, and per-model USD/token caps + emergency stop.
    - **Multi-Agent Generate → Critique → Refine Loops** (`critiqueLoop.ts`) with independently assignable Critique Agents + offline deterministic QA critic fallback.
    - **MCP Server (`apps/mcp`)** supporting stdio & HTTP JSON-RPC 2.0 with 33 tools (`run_critique_workflow`, `get_token_usage`, `get_llms_guide`, etc.) and 3 MCP resources, plus machine-readable `/llms.txt` (`apps/artifact/public/llms.txt`).
  - `apps/artifact`: UX-Architected unified responsive Studio UI (`1280×720` Desktop 6-mode Activity Rail + collapsible docks + `⌘K` Command Palette + `390×844` Mobile 3-detent bottom sheet with full feature parity).

## Next Phases (Queued)
- [ ] **Phase 2 (`apps/web`, `packages/db`, `workers/blender`, `workers/sculta`)**: Multi-user Next.js server, Postgres migrations, Redis job queue, S3/MinIO storage, live headless Blender 5.2 LTS & Sculta container workers.
- [ ] **Phase 3–9**: Full external Mesh2Motion 200+ clip pack ingestion, headless engine import CI verification, optional cloud publishing.
