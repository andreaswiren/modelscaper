# ModelScaper — Architecture & Upstream Decisions

Date: 2026-12-27

## Phase 0: Upstream Verification

All 9 upstream source projects listed in `BRIEF.md` were probed on 2026-12-27 and match their pinned commits:

| Project | Repository | Pinned Commit | Verified License | Integration Role |
|---|---|---|---|---|
| Sculta | `wrong-nebula/sculta` | `6b63c235f32a2a57ebeb0b914f04cd6b4e669208` | GPL-3.0 | Separate process worker (`workers/sculta`) for hard-surface B-rep & print repair; gated behind `WITH_SCULTA` flag for web builds |
| Humanoit | `azakhary/humanoit` | `b802c2a8429c640fa871c23e3491e76a5778f9f4` | MIT (code); separate publisher terms for character data | Run isolated (pins `three@0.181.2`); character data never bundled in repo |
| Humanoit Character Studio | `PopeyeP1ay/Humanoit-Character-Studio` | `1ecb7b879eaf3edc23c484e1c8a2a2f9539196d9` | Reference only | UI/workflow reference only; never imported as a dependency |
| Stride | `git.patch.gg/jakey/stride.git` | `26beb5d3061a98e4934db0aeba6e97ba8f402299` | MIT | Reference for locomotion foot-contact & style sliders |
| Mesh2Motion | `Mesh2Motion/mesh2motion-app` | `342da14956893dab0d2a4687588c2ce09f423e01` | MIT code / CC0 rigs & clips (some variations CC-BY/SA) | Template rig taxonomy and canonical clip catalog |
| pixelfx | `patch-gg/pixelfx` | `5294518ce7c72e48b6100a744596e0acf57f2826` | MIT | Coded procedural pixel effects architecture & palette/hit timing model |
| ProcThreeTree (TreeGen) | `SamG-Coder/ProcThreeTree` | `c7b5fd57b5a43af0daf56aab553f4e7918e08a28` | MIT | Seeded vegetation recipes, LODs, wind vertex weights, painted grass export |
| WeedsJS | `maxliebscher/WeedsJS` | `6cf989c3131a039754b7dd5dcbd6c72e21410951` | MIT | WebGL turf & close-up reactive grass bending around character position |
| threejs-worldgen | `ahzs645/threejs-worldgen` | `b40c19e012558d97f04e07df0847774ebac2a4fd` | Apache-2.0 | Reference for WebGPU grass (future mode) and powered ragdoll motor architecture |

## Key Technical Decisions

1. **Single Three.js Version**: Pin `three@^0.175.0` (compatible with WebGLRenderer and Vite bundling) across `packages/core`, `packages/motion`, `packages/export`, and `apps/artifact`. Never mix `WebGLRenderer` and `WebGPURenderer` in one viewport.
2. **Blender Worker Environment**: Ubuntu 24.04 apt ships Blender 4.0.2, whereas `BRIEF.md` specifies Blender 5.2 LTS headless with slotted, layered Actions. Therefore `workers/blender/Dockerfile` uses `debian:bookworm-slim` (glibc) downloading official Blender LTS binary rather than `apt` or Alpine, with Cycles CPU preview fallback and `--background --factory-startup --disable-autoexec`.
3. **Extensible Provider Adapter Architecture (`packages/providers`)**:
   - Every external generation provider implements `AssetProviderAdapter` (`id`, `metadata`, `configFields`, `capabilities`, `estimate`, `submit`, `status`, `cancel`, `download`, `testConnection`).
   - Built-in adapters ship for **Local Engine** (always available, zero cost), **Tripo3D** (REST v3, global & China endpoints), **Meshy.ai** (REST v2, preview-before-texture), **ElevenLabs.io** (REST v1 TTS, Swedish & English, SFX), **Higgsfield** (REST concept art + MCP 3D/rigging), and **Custom REST / Generic Adapter** so users can register arbitrary new external providers from the Settings UI or add TypeScript adapters via `providerRegistry.register(...)`.
   - Security: in standalone browser mode, credentials are stored locally in browser storage with an explicit warning and never written into exported specs or logs. In full server mode (`apps/web`), credentials remain server-side encrypted.
   - Budget & Approval Guard: every paid provider job requires an itemised cost estimate, budget reservation, and explicit user approval before any external spend occurs.
4. **Coordinate & Interchange Convention**: All generated and exported assets use metres, Y-up, +Z forward, GLB as canonical interchange format, with engine-specific conversions at export edges.
5. **Non-Destructive Stage Pipeline & IndexedDB Versioning**: Every edit or generation in the browser studio stores an immutable version snapshot in IndexedDB behind a repository interface identical to the server Postgres model, supporting branching, restore, and `.modelscaper.json` project backup/restore.
