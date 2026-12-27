# ModelScaper

**ModelScaper** is an open, modular 3D & 2D game asset creation, rigging, animation, QA, and multi-engine export studio built as a TypeScript `pnpm` monorepo.

## Quick Start

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173` to launch ModelScaper Studio.

## Architecture

```text
apps/artifact        Vite + React browser studio (live 3D viewport, Play Mode, Settings, IndexedDB history)
packages/schema      Zod schemas (AssetSpec, RigSpec, ClipVariant, QAReport, EngineProfiles, ApprovalCanvas)
packages/providers   Extensible AssetProviderAdapter registry (Local, Tripo3D, Meshy.ai, ElevenLabs.io, Higgsfield, Custom REST)
packages/core        Procedural rigged Humanoid & Quadruped, 6 visual styles, 7 dungeon themes, Joint Limits + 2-Bone IK, Generators, Vegetation, QA
packages/motion      Phase 1 Humanoid & Quadruped clip library, ClipVariant engine, Active-Ragdoll Impact impulses, Browser Lip Sync (EN/SV)
packages/export      GLB binary, STL 3D print, 8-Direction 2D Sprite Sheet, 10 Coded PixelFX effects, Multi-Engine Manifests & CREDITS.json
packages/assistant   Shared studio tool runner matching the MCP tool schema
workers/blender      Headless Blender 5.2 LTS Debian/glibc worker template (Phase 2+)
```

## Adding Custom External Asset Providers

Every external provider implements `AssetProviderAdapter` in `packages/providers/src/types.ts` and registers in `ProviderRegistry`:

1. **Zero-code via Settings Menu**: Click **Providers & Settings → Add External Provider** to add any REST provider (Tripo3D, Meshy.ai, ElevenLabs.io, Higgsfield, Hyper3D Rodin, Cartesia, Stability AI, or custom REST APIs) with configurable auth headers, endpoints, capabilities, and cost-per-credit guardrails.
2. **Native TypeScript Adapter**: Create `packages/providers/src/adapters/<provider>.ts` implementing `AssetProviderAdapter`, then register it in `createDefaultProviderRegistry()` in `packages/providers/src/registry.ts`. Its configuration fields, capabilities, and price table automatically appear in the Settings Menu.

## Upstream Verification (Phase 0)

```bash
pnpm verify:upstreams
```

See [BRIEF.md](./BRIEF.md), [DECISIONS.md](./DECISIONS.md), and [STATUS.md](./STATUS.md).
