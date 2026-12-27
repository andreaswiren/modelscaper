# ModelScaper

**Universal 3D & 2D Game Asset Studio** — create, gear, rig, animate, playtest, critique, and export production-ready game assets from one unified responsive browser studio, backed by an extensible provider adapter layer, Google GNM parametric humans, an AI critique harness, token/cost governance, and a 33-tool MCP server.

![ModelScaper Universal Asset Studio — Winged Dragon, 25 Grouped Asset Categories & Automatic QA](docs/screenshots/universal-dragon-studio.png)

---

## Highlights & Visual Showcase

### 1. Tripo3D v3 Rigged Base Humans (Male & Female) + Quad 4-View
Generate and auto-rig realistic anatomical **Male** (no hair, briefs) and **Female** (no hair, sports bra & briefs) 66-bone Mixamo base humans via Tripo3D v3 (`27k` tris, `1` draw call, `~1 MB` GPU memory) with automatic `+Z` forward alignment, adaptive bind-pose arm relaxation, and live synchronized **Orbit + Front + Side + Back** inspection — ready to equip armor, clothes, backpacks, and weapons.

![Tripo3D Female Base Human (66-Bone Mixamo Rig) in Quad 4-View](docs/screenshots/tripo-base-human-4view.png)

### 2. Quad 4-View Inspection & 10-Slot Modular Gear Paper-Doll
Inspect any character simultaneously in an interactive **Orbit** viewport plus synchronized **Front**, **Side**, and **Back** views, and equip 10 modular gear slots (**Headgear, Shoulders, Torso/Armor, Backpack, Gloves, Belt, Legs/Pants, Shoes/Boots, Main Weapon, Off-Hand**) across 8 standard game kits — works identically on both local procedural rigs and external AI-generated Mixamo/GNM GLBs.

![Quad 4-View Multi-Viewport & 10-Slot Equipment Paper-Doll](docs/screenshots/studio-quad-gear.png)

### 3. QuickPlay 2.5D Side-Scroller (Mario Jump Physics), 3D→2D Pixel Converter & AI Critique Harness
- **QuickPlay 2.5D Side-Scroller Platformer & Side-Shooter (`2D Run`)**: Playtest any rigged character from the side with **coyote time (120 ms)**, **jump input buffering (150 ms)**, **smooth asymmetric gravity with apex hang-time**, **65 ms distributed variable-height jump cut**, **crouch backflip**, **sprint long-jump**, **mid-air ground-pound stomp**, **ceiling corner-correction**, warp-pipe sliding, moving Wonder platforms, bouncy spring pads, 19 coins, and energy-bolt shooting (`F`).
- **3D → 2D Pixel Art Sprite Converter**: Convert any 3D model + animation into transparent retro pixel-art sprite sheets for **Platformer / Side-Scrollers** (Right & Left + Idle/Run/Jump/Attack rows), **Top-Down RPGs (Zelda / Final Fantasy 4-Dir)**, and **Isometric 8-Dir ARPGs** (`16–128px`, 6 palettes, 2×2 Bayer dither, crisp 1px dark outline, live animated preview, PNG Sheet + Godot/Unity/Phaser/RPG Maker Atlas JSON).
- **AI Assistant Harness & Multi-Agent Critique Loops**: Run 1–4 rounds of **Generate → Critique → Refine** using independently routed Critique Agents (`Topology & QA`, `Art Direction`, `Game Rigging`) across **Anthropic, OpenAI, GitHub Copilot, OpenRouter**, or local OpenAI-compatible models — with a zero-key deterministic offline QA fallback.

![QuickPlay 2.5D Side-Scroller, 3D-to-2D Pixel Art Converter & AI Critique Harness](docs/screenshots/quickplay-pixel-ai.png)

---

## Feature Matrix

| Area | Capabilities |
| :--- | :--- |
| **Universal Asset Catalog (25 Types)** | **Characters**: Procedural Humanoid Rig, Google GNM Body & Head V4 (Apache 2.0), Tripo3D v3 Rigged Humans.<br>**Creatures & Robots**: Wolf Quadruped, Winged Dragon, Galloping Horse, Eagle/Bird, Giant Spider, Reef Shark/Fish, Combat Mech Robot.<br>**Nature & Cosmic**: Seeded Tree, Flowering Bush, Reactive Wind Grass, Boulder/Rock, Cumulus Cloud, Ringed Planet + Moon, Crystal Cave.<br>**Architecture & Props**: 5-Room Interactive Dungeon (7 themes + Gore), Walkable House, Multi-Story Building, Modular Wall, Animated Door, Off-Road Rover, Rolling Cart, Sword Weapon, Treasure Chest, Tavern Furniture. |
| **Google GNM (Body & Face)** | Local CPU NumPy generator (`workers/gnm/gnm_service.py`, Apache 2.0, zero TensorFlow) producing V4 Body (`37k` verts, `64` joints) and V4 Head (`17.8k` verts, translucent glossy corneas) with **6 live OpenXR-to-PCA facial morph targets** (`happy`, `sad`, `angry`, `surprised`, `jawOpen`, `blink`) driven by Studio's 13 expressions & EN/SV Lip Sync. |
| **Extensible Provider Adapters** | Uniform `AssetProviderAdapter` interface (`packages/providers`) with built-in adapters for **Local Procedural Engine**, **Google GNM**, **Tripo3D (REST v3)**, **Meshy.ai (REST v2)**, **ElevenLabs.io (TTS/SFX)**, **Higgsfield**, and **Custom REST APIs** (with side-by-side cost comparison & spend approval guardrails). |
| **Testing Courses & Play Modes** | **QuickPlay 2.5D Side-Scroller** (Auto-Demo + Manual Mario Physics), **Stride 36m 3D Obstacle Course** (Sprint → Hurdle → Slide → Chasm Jump → Vault → Stairs → Roll → Strike), and **5-Room Dungeon Play Mode** with interactive doors, levers & chests. |
| **Rigging, Motion & Speech** | Joint limit profiles (`Anatomical`, `Stylised`, `Unlimited`), live 2-Bone Hand IK, 14 hand poses, toe flex, eye look-at, 13 facial expressions, EN/SV text & uploaded audio lip sync, Active-Ragdoll impact impulses, and stepped-FPS drawn animation (`8 / 12 / 15 fps`). |
| **AI Harness, Token Ledger & MCP** | Multi-provider LLM settings (`Anthropic`, `OpenAI`, `GitHub Copilot`, `OpenRouter`, `Custom`), pre-call **Token Usage & Cost Threshold enforcement** (global, per-API-key, per-model, plus emergency stop), **33-tool MCP server** (`apps/mcp`, stdio + HTTP JSON-RPC 2.0), and machine-readable `/llms.txt` for external agents (e.g. Claude Code). |
| **Unified Responsive UI** | Single responsive page supporting both `1280×720+` Desktop (6-mode Activity Rail, collapsible docks, `⌘K` Command Palette) and Mobile (`390×844` touch-first 1-finger orbit, 2-finger pinch zoom, 3-detent bottom sheet, full feature parity). |
| **Export & QA Gate** | Real-time performance profiler (triangles, vertices, bones, draw calls, GPU mem, 1% low FPS, 1×–50× stress test), Automatic QA Gate with Auto-Fix, GLB (`Y-up`, `+Z` forward, metres), STL, 2D Pixel Sprite Sheets + Atlas JSON, 10 Coded PixelFX, Multi-Engine Manifest & `CREDITS.json`, and IndexedDB Version History. |

---

## Live Deployment & Quick Start

- **Production URL**: https://modelscaper.lab60.andreaswiren.se
- **Agent Guide (`llms.txt`)**: https://modelscaper.lab60.andreaswiren.se/llms.txt
- **MCP HTTP Endpoint**: `https://modelscaper.lab60.andreaswiren.se/mcp` (`POST` JSON-RPC 2.0)

### Run with Docker Compose (Production / Dokploy)
```bash
docker compose up -d --build
```
`docker-compose.yml` builds and runs two services:
- **`studio`** (`:3000`): ModelScaper Studio static bundle + Tripo3D/GNM/AI proxy + `/llms.txt` + `/mcp` reverse proxy + persistent `modelscaper_generated` volume.
- **`mcp`** (`:3001`): 33-tool MCP HTTP JSON-RPC 2.0 server (`POST /mcp`, `GET /tools`, `GET /health`, `GET /llms.txt`).

### Local Development
- **Node.js 26.15.1 LTS** (`.nvmrc` pinned) and **pnpm 12.31+** (`pnpm --version`)
- Optional for local **Google GNM** mesh synthesis: Python 3.12 (`uv` or `venv`)

```bash
pnpm install
pnpm --filter @modelscaper/artifact dev
```
Open `http://localhost:5173` in your browser (press `Cmd/Ctrl + K` to open the Command Palette).

### Optional: Configure Server-Side External Keys
Create a gitignored `.env.local` in the repository root (keys stay server-side and are never committed):
```bash
TRIPO3D_API_KEY="<your-tripo3d-api-key>"
```
Launch Vite with `.env.local` loaded:
```bash
set -a && source .env.local && set +a
pnpm --filter @modelscaper/artifact dev
```

### Optional: Run the MCP Server (for Claude Code & External Agents)
ModelScaper ships a full MCP server exposing **33 tools** (including `run_critique_workflow`, `get_token_usage`, `get_llms_guide`) and 3 MCP resources, plus `/llms.txt` at `http://localhost:5173/llms.txt`.

```bash
# Stdio transport (ideal for Claude Code / Cursor / Windsurf MCP configs)
pnpm --filter @modelscaper/mcp start

# HTTP JSON-RPC 2.0 transport (POST /mcp, GET /health, GET /tools, GET /llms.txt)
pnpm --filter @modelscaper/mcp start:http
```

---

## QuickPlay Controls

### 2.5D Side-Scroller Platformer & Side-Shooter (`2D Run` → `Manual 2D Play`)
| Action | Keyboard |
| :--- | :--- |
| Run Left / Right | **A / D** or **← / →** |
| Sprint (momentum boost) | Hold **Shift** |
| Jump / Variable Hop / Double-Jump | Tap or Hold **Space** / **W** / **↑** *(includes 120 ms coyote time & 150 ms jump buffer)* |
| Slide / Crouch (under warp pipe) | **S** / **↓** / **C** |
| **Crouch Backflip** (extra height) | Hold **S** at rest + **Space** |
| **Sprint Long Jump** (wide chasms) | Hold **S** while sprinting + **Space** |
| **Mid-Air Ground-Pound Stomp** | Press **S** / **↓** while airborne |
| Fire Energy Bolt (Side-Shooter) | **F** or **J** |
| Reset Level | **R** |

---

## Monorepo Architecture

```text
modelscaper/
├── apps/
│   ├── artifact/          # Unified responsive React + Three.js Studio UI + Vite proxy (/llms.txt, GNM, Tripo3D, AI)
│   └── mcp/               # 33-tool MCP server (stdio & HTTP JSON-RPC 2.0)
├── packages/
│   ├── schema/            # Zod schemas (AssetSpec, 25 categories, GearSlots, QAReport, ENGINE_PROFILES)
│   ├── providers/         # Extensible AssetProviderAdapter registry (Local, Google GNM, Tripo3D, Meshy, ElevenLabs, Higgsfield, Custom)
│   ├── core/              # Humanoid, 10-slot Gear, External GLB/Mixamo/GNM Morphs, Creatures, World Props, Stride Course, 2.5D Platformer, Dungeon, QA
│   ├── motion/            # Animation clip library, ClipVariant, Active-Ragdoll impacts, EN/SV Lip Sync
│   ├── export/            # GLB, STL, 3D-to-2D Pixel Art Converter, 10 PixelFX, Engine Manifests & CREDITS.json
│   └── assistant/         # LLM Provider adapters, Token Usage Ledger & Thresholds, Multi-Agent Critique Loops
├── workers/
│   ├── gnm/               # Local Google GNM V4 CPU generator (Apache 2.0, glTF 2.0 morph target exporter)
│   └── blender/           # Headless Blender 5.2 LTS worker scaffold
└── docs/
    └── screenshots/       # Live Studio showcase captures
```

---

## Verification Commands

```bash
pnpm typecheck   # Strict TypeScript check across all 9 workspace packages
pnpm build       # Production Vite bundle build
```

See [STATUS.md](STATUS.md), [DECISIONS.md](DECISIONS.md), and [UX_ARCHITECTURE.md](UX_ARCHITECTURE.md) for architecture decisions and roadmap details.
