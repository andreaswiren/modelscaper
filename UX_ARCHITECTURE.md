# ModelScaper — Scalable UX Architecture & Design System Specification

> **Scope:** Unified Desktop, Tablet, and Mobile UX architecture for `apps/artifact` (Vite) and future `packages/ui` + `apps/web` (Next.js), engineered to absorb the full multi-phase scope of [`BRIEF.md`](file:///home/antigravity/andreaswiren/modelscaper/BRIEF.md) (12+ visual looks, 19+ dungeon themes, 10+ gear slots with dozens of items, 200+ animation clips, 10 rig families, vegetation/grass painter, combat & impact labs, speech/lip-sync, approval canvas, cost ledger, unlimited provider adapters, and AI assistant) without visual clutter, nested scrollbars, or clipped controls.

---

## 1. Audit of Current UI vs. Full Multi-Phase Scope

An audit of the current [`apps/artifact`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx) implementation reveals strong functional primitives (live 3D viewport, Tripo3D integration, 10-slot gear, QA gates, parallel mobile prototype), alongside structural UX bottlenecks that will break under Phase 2–8 growth:

| Area & Source File | Current Pattern | Failure Mode at Full `BRIEF.md` Scale |
|---|---|---|
| **Shell & Navigation** [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx#L469-L558), [`styles.css`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/styles.css#L61-L143) | Fixed 3-column grid (`310px 1fr 330px`), fixed `48px` topbar (`flexWrap: wrap`), fixed `124px` bottom timeline, 7 wrapping left tabs + 4 right tabs. | Topbar clips vertically when wrapping; 7 tabs already wrap to 2 rows and cannot absorb Vegetation, Combat Lab, Impact Lab, Print Prep, or Cost Ledger. Fixed 124px timeline wastes ~15% viewport height on static assets (`stone`, `wall`, `house`). |
| **Zero Context Filtering** [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx#L535-L557) | All 7 left tabs and humanoid timeline layers remain visible regardless of `spec.category`. | Editing a boulder, door, or dungeon still exposes `Gear`, `Rig & Face`, `Speech`, and humanoid finger layers—creating cognitive noise and dead controls. |
| **Raw `<select>` Lists & Flat Grids** [`GearWardrobePanel.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/GearWardrobePanel.tsx#L57-L249), [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx#L990-L1019) | 10 native `<select>` dropdowns for gear slots, raw `<select>` for 14 hand poses, export targets, engine profiles. | Native OS `<select>` menus break dark-mode coherence, cannot display thumbnails, tags, compatibility, or triangle deltas, and become unusable with 30–100+ items per slot across fantasy/sci-fi themes. |
| **Nested Scrollbars** [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx#L1060-L1080) | `maxHeight: 210px; overflowY: auto` clip list nested inside `.ms-panel-body { overflow-y: auto }`. | Double scroll capture traps mouse wheels and touch swipes; unusable for browsing 200+ animation clips across 12 categories. |
| **Hard-Pinned Provider Card** [`TripoGenerateCard.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/TripoGenerateCard.tsx#L184-L281) | ~340px Tripo3D card permanently sits at the top of `Create`, pushing local assets and styles below the fold. Also references undefined `.spin` CSS class. | Blocks rapid local creation; hard-coupled to Tripo3D instead of unified multi-provider selector (Local, Blender, Sculta, Humanoit, Tripo, Meshy, Higgsfield, Custom REST). |
| **Cramped Full-Board Tools** [`ApprovalCanvasPanel.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/ApprovalCanvasPanel.tsx#L40-L205) | Infinite approval canvas and full model library squeezed inside a `330px` right sidebar. | Impossible to compare 3–4 concepts side-by-side, arrange groups, or review annotated turnarounds in a 330px strip. |
| **Divergent Mobile UI & HUD Collisions** [`MobileStudioView.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/MobileStudioView.tsx#L114-L497), [`styles.css`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/styles.css#L480-L657) | Duplicated panel markup missing Rig/Dungeon/Speech/2D/Approval/Assistant; binary bottom sheet (`0` or `44vh`); `36×32px` camera buttons (< 44px HIG min); `statusBanner.slice(0,48)` pill; missing top safe-area inset. | On compact phones (`667px` height) with sheet open (`44vh`), the 217px right camera strip collides with Play Mode buttons (`bottom: 38px`) and orbit hint overlaps touch D-pad. |
| **Unresponsive Settings Modal** [`ProviderSettingsModal.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/ProviderSettingsModal.tsx#L235) | Hard-coded `gridTemplateColumns: '270px 1fr'` in `.ms-modal`. | On mobile (`390px`), `270px 1fr` crushes the provider configuration panel to ~80px and clips inputs horizontally. |
| **Missing Power-User Flow** [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx) | No `Cmd/Ctrl+K` command palette, no Undo/Redo controls, no Desktop camera presets, and inline hex colors scattered across TSX. | Slows down studio iteration and blocks shared theming across `apps/artifact` and `apps/web`. |

---

## 2. Core Architectural Paradigm: "Spatial First, Context Driven"

ModelScaper adopts a **Viewport-First Creative Studio Shell** combining:
- **Blender-style Mode Rail** (task isolation so only one creative discipline is open at a time)
- **Figma-style Dynamic Context Inspector** (controls expand/contract strictly based on active asset domain & selection)
- **Linear-style Command Palette (`Cmd/Ctrl+K`)** (instant jump to any of 200+ clips, 19 themes, 12 styles, gear items, or actions)
- **Shapr3D-style Touch-Orbit & 3-Detent Bottom Sheet** (mobile shares the exact same feature panels as desktop with zero feature loss)

### High-Level Spatial Layout

```mermaid
flowchart LR
  subgraph Shell["ModelScaper Adaptive Studio Shell"]
    direction TB
    Top["Compact Studio Topbar (44px) — Breadcrumb · Undo/Redo · Cmd+K · Play · Export · Providers"]
    subgraph Body["Primary Workspace Grid"]
      direction LR
      Rail["Activity Rail\n(52px icon rail\n6 Modes + Utils)"]
      Left["Dynamic Context Inspector\n(312px collapsible)\nTier 1 Presets → Tier 2 Fine → Tier 3 Expert"]
      VP["3D / 2D Hero Viewport\n(min 55% width · Full-Stage Override for\nApproval Canvas / Model Library / Style Compare)"]
      Right["Utility Companion Dock\n(312px collapsible, default closed on <1280px)\nQA Gate · AI Assistant · History"]
    end
    Time["Adaptive Transport & Timeline Dock\n(0px Static · 44px Slim Pill · 164px Multi-Layer Dope Sheet)"]
  end
  Top --> Body --> Time
```

### Non-Negotiable Layout Rules
1. **Single-Scroll Container Rule:** Never nest a scrollable list (`overflow-y: auto`) inside another scrollable panel. Lists (e.g., 200+ clips, gear items, library cards) own the panel's primary vertical scroll region with a **sticky header** (search + filter pills) and a **sticky/collapsible footer drawer** (e.g., ClipVariant controls).
2. **Viewport Dominance:** On desktop (`>= 1280px`), the center viewport must always retain at least `520px` width; both side panels are independently collapsible (`[` and `]`), and `Z` toggles **Zen Viewport Mode** (hides sidebars & dock, leaving only floating HUD pills).
3. **Full-Stage Mode Overrides:** Spatial/grid-heavy workspaces (**Approval Canvas**, **Model Library**, **12-Look Style Comparison**, **Stress Test Matrix**) never squeeze into a 312px sidebar. Opening them smoothly swaps the Center Stage (with a clear `← Back to 3D Viewport` pill in the top-left HUD) while preserving live camera & asset state.
4. **Shared Component Parity:** Desktop and Mobile render the exact same domain panels (`CreatePanel`, `GearWardrobePanel`, `StylePanel`, `RigFacePanel`, `MotionPanel`, `WorldPanel`, `ExportQAPanel`, `AssistantPanel`) styled via CSS Container Queries (`@container panel (max-width: 360px)`).

---

## 3. Mode-Based Activity Rail & Dynamic Context Inspector

### 3.1 The 6 Workspace Modes (Left 52px Activity Rail)

Instead of 7+ wrapping tabs, a fixed `52px` vertical Activity Rail anchors all studio disciplines with crisp icons, tooltips, keyboard shortcuts (`1`–`6`), and active accent indicators:

| Key | Mode ID | Label | Core Responsibilities (Scales Phase 1 → Phase 8) |
|---|---|---|---|
| `1` | `create` | **Create** | Asset Domain/Category Picker, Seed, **Unified Generator Switcher** (`Local Procedural` vs `AI Providers: Tripo / Meshy / Higgsfield / Humanoit / Sculta`), Body Measurements & Parametric Dimensions. |
| `2` | `look` | **Look & Gear** | **Visual Style Gallery** (12 looks + mix/lock), Proportions, Detail/LODs, Triangle Budget. For Characters: **Interactive 10-Slot Wardrobe & Loadouts**. For Worlds: **Theme & Material Palette**. |
| `3` | `rig` | **Rig & Face** | 10 Rig Families & Landmarks, Weight Paint, Joint Limit Profiles, Live 2-Bone IK, **Face & 52 ARKit Expressions**, Eye Gaze/Blink, **14+ Hand Poses & Toe Flex**, **Speech & Lip-Sync (EN/SV + Audio)**. |
| `4` | `motion` | **Motion & Labs** | **200+ Clip Library** (virtualized, filtered by rig family), Non-Destructive **ClipVariant** Sliders, Blend Tree preview, **Combat Lab** (weapon classes, combos, spells, throws), **Impact Lab** (active ragdoll impulses). |
| `5` | `world` | **World & 2D** | **Dungeon Builder** (19 themes, gore guardrail, interactive doors/levers/chests/traps), **Vegetation & Grass Painter** (TreeGen + wind/slope rules), **2D Studio** (8/16-dir Sprite Sheets, Cut-out 2D Rigs, 244 PixelFX). |
| `6` | `ship` | **Review & Ship** | **QA Gate & Auto-Fix**, Live Performance & Stress Test (1x–100x), **Multi-Engine Export Packages** (Unity, UE5, Godot, Blender, Three, Babylon, 3MF/STL Print Check), **Model Library & Branching History**, **Approval Canvas** launcher. |

**Rail Footer (Pinned Bottom Utility Icons):**
- `Cmd+K` **Command Palette**
- `Sparkles` **AI Assistant / Tool Runner** (toggles Right Dock to Assistant)
- `Layers` **Approval Canvas** (toggles Full-Stage Board, shows pending badge count)
- `Plug` **Providers & Cost Ledger** (opens responsive Providers & Budgets modal with live spend indicator)

### 3.2 Dynamic Context Engine (Asset-Domain Filtering Matrix)

The shell derives an `AssetDomain` and `ActiveSelection` from `AssetSpec` and viewport picking:

```ts
export type AssetDomain =
  | 'character_humanoid'
  | 'character_animal'     // quadruped, avian, dragon, serpentine, aquatic, hexapod
  | 'mechanical'           // weapon, door, cart, vehicle, chest, lever
  | 'architecture'         // house, wall, stone, modular kit
  | 'vegetation'           // tree, grass_field, forest clearing
  | 'dungeon'              // 5-room & procedural dungeon
  | 'two_d';               // sprite sheet, 2D cutout rig, pixelfx

export type ActiveSelection =
  | { kind: 'asset' }
  | { kind: 'gear_slot'; slot: GearSlotKey }
  | { kind: 'bone'; boneName: string }
  | { kind: 'clip_event'; clipId: string; eventIndex: number }
  | { kind: 'dungeon_piece'; pieceId: string };
```

#### Context Visibility Matrix

| Asset Domain | Active Rail Modes (Dimmed/Hidden if N/A) | Contextual Quick Strip (Viewport / Mobile) | Bottom Timeline Default | Inspector Auto-Adapts To |
|---|---|---|---|---|
| **Humanoid** | `1` `2` `3` `4` `5` `6` (All) | Quick Gear Loadouts + Play Mode | **Slim (44px)** | 10-slot Paper-Doll, Humanoid Clips, Face/ARKit, Combat & Impact Labs, Body Measurements. |
| **Animal / Creature** | `1` `2` `3` `4` `6` (`World` secondary) | Gait Presets (`Idle`, `Walk`, `Trot`, `Gallop`, `Attack`) | **Slim (44px)** | Family-specific Rig Limits, Animal Expressions (jaw/ears/tail), Quadruped/Creature Clips; hides human clothing slots. |
| **Mechanical** (`weapon`, `door`, `cart`) | `1` `2` `3*` `4*` `6` | State Triggers (`Open/Close`, `Roll`, `Swing Arc`) | **Slim (44px)** (for animated props) | Mechanical Rig constraints (hinge/wheel/slider), Weapon Data (length, mass, grip sockets, hit edge). |
| **Architecture / Prop** (`house`, `wall`, `stone`) | `1` `2` `5` `6` | Grid Snap + Look Swatches | **Hidden (0px)** | Parametric Dimensions, Grid Pivot, Collision Mesh, LODs, Theme/Weathering (`clean`/`worn`/`ruined`). |
| **Vegetation & Grass** (`tree`, `grass_field`) | `1` `2` `5` `6` | Grass Type & Wind Gust Presets | **Hidden (0px)** | TreeGen Seed/LODs, Grass Paint/Erase brush, Blade Height/Density/Season, Wind Reactivity. |
| **Dungeon** | `1` `2` `5` `6` | Top 5 Dungeon Themes + Gore Toggle + Play Course | **Hidden (0px)** | 19-Theme Visual Picker, Room Graph/Seed, Interactive Pieces (`Door`, `Lever`, `Chest`, `Traps`), Isometric Cutaway toggle. |

> **Selection-Driven Context Expansion:** Clicking a specific Gear Slot on the Paper-Doll (or clicking a bone/prop in the 3D viewport) dynamically promotes a **Contextual Sub-Inspector Header** at the top of the inspector (`← Back to All Slots · Editing: Main Hand`) with zero modal popups and instant live preview.

### 3.3 Strict 3-Tier Progressive Disclosure Standard

Every panel across Desktop and Mobile must structure its controls into three visual tiers so beginners get instant results and power users have full precision without scrollbar fatigue:

```mermaid
flowchart TB
  T1["Tier 1: Quick Presets (Always Open)\nVisual cards, loadouts, look swatches, 1-click triggers\n(Max 4-8 visible items, 'Browse all...' opens picker)"]
  T2["Tier 2: Fine Controls (Primary Accordion, 1-2 Open by Default)\nCore parametric sliders with numeric scrubbers, toggles, color palettes\n(Grouped cleanly with unit toggle & reset dot)"]
  T3["Tier 3: Advanced / Expert (Collapsed by Default)\nPer-bone swing-twist cones, custom REST headers, 52 ARKit curves,\nstepped FPS, custom engine limits, raw AssetSpec JSON"]
  T1 --> T2 --> T3
```

**Concrete Implementation Primitive (`CollapsibleSection.tsx`):**
- Displays section title, summary badge when collapsed (e.g., `Body Measurements · 1.78m · Metric` or `AI Cloud · Tripo3D Connected`), and chevron toggle.
- Remembers user open/closed preference per section ID in `localStorage`.
- **Immediate win on `Create` tab:** `TripoGenerateCard` is converted into a **Unified Generator Drawer** with a 2-way segmented toggle at the top:
  - `Local Studio (Free · Instant)` *(default)* → shows Local Asset Category Visual Grid + Seed immediately above the fold.
  - `AI Providers (Tripo · Meshy · Higgsfield)` → expands prompt box, provider/model selector, live credit balance, cached model quick-load, itemised cost estimate, and explicit `Approve & Generate` gate.

---

## 4. Command Palette (`Cmd/Ctrl+K`) & Searchable Visual Pickers

### 4.1 Global Command Palette (`CommandPalette.tsx`)

Accessible via `Cmd+K` / `Ctrl+K` (Desktop) or the search icon in the Mobile top bar, serving as a universal power-user router AND natural-language Studio Command launcher:

- **Indexed Groups (Fuzzy Search, `↑/↓` select, `Enter` run):**
  1. **Quick Actions:** `Export GLB`, `Export STL`, `Copy AssetSpec JSON`, `Auto-Fix QA`, `Toggle Play Mode (P)`, `Toggle Wireframe (W)`, `Toggle Skeleton (S)`, `Pin Approval Snapshot`, `Open Provider Settings`, `Reset Camera (F)`, `Toggle Zen Mode (Z)`.
  2. **Switch Asset / Rig Family:** All 11+ categories (and future 10 rig families).
  3. **Visual Looks (12+):** `True to Life`, `Anime`, `Manga`, `Cel-Shaded`, `Cartoon`, `Soft`, `Painterly`, `Comic`, `Clay/Toy`, `Chibi`, `Low Poly`, etc. — with inline color-ramp badge.
  4. **Dungeon & World Themes (19+):** All fantasy, dark, horror, and sci-fi themes with 3-dot palette swatch.
  5. **Gear Loadouts & Slot Items:** Direct equip (e.g., typing `"jetpack"` or `"greatsword"` immediately equips it and updates hand grip!).
  6. **Animation Clips (200+):** Direct jump to any clip (`"ladder"`, `"sword_combo_3"`, `"prone_rifle"`) with auto-equip of required weapon.
  7. **Natural-Language Fallback (`Shift+Enter`):** If the query is a multi-step instruction (e.g., *"make a stocky anime dwarf smith with greatsword and heavy walk"*), the bottom row offers `Run in Studio Tool Runner / AI Assistant →` executing `executeStudioCommand`.

### 4.2 Searchable Visual Pickers (Replacing Giant `<select>` Lists)

All native `<select>` elements with >4 options are replaced by two reusable primitives:

#### A. Interactive Paper-Doll & Slot Picker (`GearWardrobePanel.tsx` v2)
Replaces 10 stacked native `<select>` boxes:
1. **Top Row — Horizontal Loadout Preset Cards:** Compact visual chips (`Knight`, `Ranger`, `Mage`, `Cyber`, `Barbarian`, `Scout`, `Unarmored`) with active highlight ring and mini icon.
2. **Middle — Interactive 10-Slot Equipment Grid (2×5 compact slot tiles):**
   - Each tile shows **Slot Icon**, **Slot Label**, **Equipped Item Name**, and a **populated accent border** (empty slots stay muted).
   - Clicking any slot tile (e.g., `Main Hand` or `Back`) smoothly expands an **inline Searchable Slot Picker Drawer** directly below (or slides in as a sub-view) containing:
     - Search bar + Style Filter Pills (`All` · `Fantasy` · `Sci-Fi` · `Tactical` · `None`)
     - 2-column visual item cards with icon/preview, name, and auto-grip / tri-budget badge (e.g., `2H Grip`, `+1.2k tris`).
   - One-click **Clear Slot** (`×`) and **Randomize Loadout** button.
3. **Bottom — Material Palette Swatches (Tier 2):**
   - Keeps the 3 color slots (`Cloth / Primary`, `Trim / Accent`, `Armor Metal`), enhanced with **1-click curated palette chips** (e.g., *Royal Steel*, *Obsidian & Crimson*, *Forest Leather*, *Cyber Neon*, plus *Match Project Direction*) and inline custom color picker trigger.

#### B. Visual Swatch Card Grids (Styles & Dungeon Themes)
- **12+ Visual Looks:** 2-column cards with a 4px top shader preview bar (CSS gradient representing PBR specular, 3-band cel steps, monochrome manga ink, pastel soft ramp), title, short 3-word trait, and active check badge. Includes a `Compare All Looks` button that opens the Full-Stage Style Matrix.
- **19+ World Themes:** Sticky search input + Category Filter Pills (`All` · `Fantasy` · `Dark/Horror` · `Sci-Fi` · `Industrial`) + compact 2-column theme cards displaying a 3-color palette pill, name, and subtle gore-capable indicator.

#### C. Full-Height Motion Clip Browser (200+ Clips, Zero Nested Scroll)
- Replaces the `maxHeight: 210px` nested scroll box in [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx#L1060):
  - **Sticky Header:** Search input + horizontally scrollable **Category Filter Pills** (`All`, `Ground`, `Low/Crawl`, `Jump`, `Ledge`, `Ladder`, `Sword`, `Bow`, `Rifle`, `Magic`, `Hits/Death`, `Favorites`).
  - **Primary Scroll Area:** Compact clip rows/cards showing Clip Name, Category badge, Duration (`1.4s`), Loop icon, Favorite star, and Required Gear badge (auto-equips weapon on click). Supports keyboard `↑/↓` auditioning.
  - **Collapsible Footer Sheet (`ClipVariant · 1.0x`):** Stays collapsed to a 38px bar showing current overrides (`1.2x · Mirror`) while browsing clips, and expands smoothly when tuning Speed, Stride, Arm Spread, Posture, Energy, Mirror, and Save Variant.
  - **Combat Lab & Impact Lab:** Segmented sub-tabs (`Library` | `Combat Lab` | `Impact Lab`) inside the `Motion & Labs` mode so each lab gets full panel breathing room instead of fighting the clip list for vertical space.

---

## 5. Viewport-First HUD Discipline

The 3D/2D canvas is surrounded by **4 strictly zoned floating HUD clusters** with zero overlap at every viewport width (360px to 3840px):

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ [Shaded|Wire|Skel|Weights|Limits]  [Asset/Engine Pill]   [QA PASS · 60] │ ← Top HUD (10px inset)
│                                                                 ┌─────┐ │
│                                                                 │ 3/4 │ │
│                                                                 │ FRT │ │ ← Right Camera Strip
│                         UNOBSTRUCTED                            │ BCK │ │   (unified Desktop
│                         3D / 2D STAGE                           │ SID │ │    & Mobile)
│                                                                 │ FIT │ │
│                                                                 │ + - │ │
│                                                                 └─────┘ │
│  [Play Controls (Play Mode only)]       [Ephemeral Toast (max 4s)]      │ ← Bottom HUD (10px inset)
└─────────────────────────────────────────────────────────────────────────┘
```

### HUD Rules & Refinements
1. **Top-Left — Segmented Shading & Debug Pill Bar:** Group `Wireframe`, `Skeleton`, `Weights`, `Limits` into one sleek frosted-glass segmented bar (`backdrop-filter: blur(12px)`) with compact icons + labels (icons-only on compact widths with tooltips). When an External GLB (e.g., Tripo3D) is active, show a compact purple source pill (`Tripo3D GLB · Return to Local ×`) right beside it.
2. **Top-Right — Unified Telemetry & QA Status Pill:** Consolidates FPS, Triangle Count, and QA Gate (`PASS` / `WARN` / `FAIL`) into **one interactive pill** (`● QA PASS · 60 fps · 4.2k tris`) using `tabular-nums`. Clicking it toggles the Right Utility Dock directly to the **QA & Performance** view.
3. **Right Edge — Unified Camera Preset & Zoom Strip:** Bring Mobile's useful `3/4`, `FRT`, `BCK`, `SID`, `FIT`, `+`, `-` camera controls to **Desktop** as a slim vertical floating strip (`34px` wide on desktop, `44px` touch-friendly or collapsible FAB on mobile).
4. **Bottom-Center — Ephemeral Status Toast (Replacing Static Banner):**
   - `statusBanner` becomes a non-blocking floating toast that auto-dismisses after 4 seconds (stays pinned only for active jobs/errors or Play Mode instructions), supports an inline action button (e.g., `Undo`, `Open Gear`, `Inspect QA`), and cleanly clears the canvas during orbiting.
5. **Adaptive Bottom Timeline Dock (`AdaptiveTimeline.tsx`):**
   - **Static Asset (`stone`, `wall`, `house`, `dungeon`, `grass_field`):** `0px` (hidden — 100% extra vertical space for the viewport).
   - **Animated Asset (Default — `44px` Slim Transport Bar):** Single crisp row: `[Play/Pause]` · `[Clip Name + Group Pill]` · `[Interactive Scrubber with Event Diamonds]` · `[0.42s / 1.60s]` · `[Speed 1.0x]` · `[Expand Layers ⌃]`.
   - **Expanded Multi-Layer Timeline (`164px` — opt-in in Motion/Speech):** Displays 5 compact layer lanes (Base Locomotion, Upper-Body Weapon/Aim, Face/ARKit & Speech Waveform, Fingers/Toes, Active Ragdoll) with Mute/Solo and event markers.

---

## 6. Unified Desktop + Tablet + Mobile Responsive Architecture

### 6.1 Responsive Breakpoint Strategy

| Breakpoint | Layout Mode | Navigation | Inspector / Panels | Viewport Allocation |
|---|---|---|---|---|
| `>= 1280px` | **Desktop Studio** | 44px Topbar + 52px Left Activity Rail | 312px Left Context Inspector + optional 312px Right Utility Dock (collapsible) | `~55%–76%` width × `~88%` height |
| `821px – 1279px` | **Compact / Tablet Studio** | 44px Topbar + 52px Left Activity Rail | Single active side drawer (`300px` overlay or docked); Right Dock opens as slide-over drawer so viewport never shrinks below `460px` | `>= 65%` width |
| `<= 820px` or `?view=mobile` | **Mobile Touch-Orbit Studio** | 48px Safe-Area Header + 56px Thumb Nav Bar | **3-Detent Draggable Bottom Sheet** rendering the exact same shared feature panels | `100dvh` full-bleed behind sheet |

### 6.2 Mobile 3-Detent Bottom Sheet Architecture (`MobileBottomSheet.tsx`)

Replace the binary open/close (`44vh`) sheet in [`MobileStudioView.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/MobileStudioView.tsx#L273-L456) with a tactile **3-Detent Snap Sheet** inspired by Shapr3D and Apple Maps:

```mermaid
stateDiagram-v2
  [*] --> Collapsed: Initial Load (100% Touch Orbit)
  Collapsed --> Half: Tap Bottom Nav Tab
  Half --> Expanded: Drag Handle Up / Tap Expand
  Expanded --> Half: Drag Handle Down / Tap Half
  Half --> Collapsed: Drag Handle Down / Tap Active Tab / Tap Viewport
  Expanded --> Collapsed: Swipe Down Fast / Tap Close
```

- **Detent 1 — `collapsed` (`0px` sheet height):** Full unobstructed 3D viewport (`calc(100dvh - 48px header - 56px nav - safe-areas)`). Floating bottom-center pill shows active clip Play/Pause + subtle 3-second fade-out orbit hint (`1-finger orbit · 2-finger zoom`).
- **Detent 2 — `half` (`44dvh`, default on tab tap):** Live split-screen workspace. Top half remains an active touch-orbit viewport so equipping armor, switching looks, or tapping clips gives instant visual feedback without closing the sheet.
- **Detent 3 — `expanded` (`86dvh`):** Full browsing workspace for 200+ animation clips, 10-slot gear grids, Approval Canvas swipe-to-approve cards, Speech editor, and AI Assistant chat. Header pins a `Show 3D Preview ⌄` pill.

### 6.3 Mobile Zero-Overlap & Touch Ergonomics Rules
1. **Touch Target Minimum (`44×44px`):** Every mobile button, camera preset, bottom-nav item, and drag handle enforces `min-width: 44px; min-height: 44px` (fixing current `36×32px` `.ms-mobile-cam-btn`).
2. **Collapsible Camera Pill on Mobile:** Instead of a fixed 217px right-edge column that collides with Play Mode buttons when the sheet is at `half`, mobile shows a compact `44×44px` **Camera FAB (`3/4 ▾`)** at `top: 10px; right: 10px` that expands a clean horizontal or vertical popover of `3/4 | FRT | BCK | SID | FIT | + | -` on tap and auto-closes after selection.
3. **Domain-Aware Quick Strip (`top: 10px; left: 10px; right: 64px`):**
   - Humanoid → top 4 Loadouts (`Knight`, `Ranger`, `Mage`, `Cyber`)
   - Wolf/Animal → top 4 Gaits (`Idle`, `Trot`, `Gallop`, `Attack`)
   - Dungeon → top 4 Themes (`True to Life`, `Hell`, `Cyberpunk`, `Sci-Fi`)
   - Static Prop → Look Swatches (`Realistic`, `Anime`, `Cel`, `Manga`)
   - Hidden automatically during Play Mode or when sheet is `expanded`.
4. **Play Mode Touch Layout:** When `overlays.playMode === true`, the bottom sheet auto-collapses to `collapsed`, the orbit hint hides, the Left Thumb D-Pad docks at `bottom: 16px; left: 14px`, and Right Thumb Action Buttons (`Jump`, `Slash`, `Crouch`, `Interact`) dock cleanly in a `2×2` arc at `bottom: 16px; right: 14px` — zero collisions even on 360×640 screens.
5. **Safe-Area Padding:**
   - Top header: `padding-top: max(8px, env(safe-area-inset-top))`
   - Bottom nav: `padding-bottom: max(8px, env(safe-area-inset-bottom))`
   - Side HUD clusters: `left/right: max(10px, env(safe-area-inset-left/right))`
6. **Responsive Modals (`ProviderSettingsModal.tsx`):** Below `820px`, `.ms-modal` becomes a full-height sheet (`width: 100vw; height: 100dvh; border-radius: 0`), and the `270px 1fr` split stacks vertically with a horizontal scrollable provider pill strip at the top and full-width config cards below.
7. **Mobile 5-Tab Bottom Navigation + "More" Parity:**
   - Bottom 5 thumb tabs map cleanly to the unified modes: `Create` · `Look/Gear` · `Rig/Face` · `Motion` · `More` (opens segmented sheet for `World & 2D` | `Review & Export` | `AI Assistant` | `Approval Swipe Queue`). Every desktop feature is reachable on mobile with zero duplication.

---

## 7. Visual Design Tokens (`apps/artifact/src/styles/tokens.css`)

All hardcoded hex strings in TSX/CSS migrate to a disciplined semantic token system designed for long dark-room 3D production sessions with WCAG AA contrast (`>= 4.5:1` for primary text, `>= 3:1` for UI chrome):

```css
:root {
  color-scheme: dark;

  /* ── Surface Elevation Hierarchy (6 crisp studio tiers) ─────────────── */
  --surface-canvas: #060911;          /* 3D viewport radial backdrop */
  --surface-rail: #080c16;            /* Activity rail & outer chrome */
  --surface-panel: #0c1220;           /* Inspector & utility sidebars */
  --surface-card: #121b2e;            /* Section cards & picker tiles */
  --surface-elevated: #18243d;        /* Interactive controls & hover */
  --surface-overlay: rgba(11, 16, 29, 0.84); /* Glass HUD & sheets */

  /* ── Hairline & Focus Borders ───────────────────────────────────────── */
  --border-subtle: rgba(148, 163, 184, 0.10);
  --border-default: rgba(148, 163, 184, 0.18);
  --border-strong: rgba(148, 163, 184, 0.30);
  --border-active: rgba(56, 189, 248, 0.65);
  --focus-ring: 0 0 0 2px rgba(56, 189, 248, 0.45);

  /* ── Typography & Ink ───────────────────────────────────────────────── */
  --font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  --ink-primary: #f1f5f9;
  --ink-secondary: #94a3b8;
  --ink-muted: #64748b;
  --ink-inverse: #060911;

  --text-2xs: 10px;   /* Uppercase section kickers, micro-badges */
  --text-xs: 11px;    /* Telemetry, timestamps, helper copy */
  --text-sm: 12px;    /* Controls, buttons, inputs, picker labels */
  --text-base: 13px;  /* Primary panel body */
  --text-md: 14px;    /* Panel & card headers */
  --text-lg: 16px;    /* Modal titles & workspace headers */

  /* ── Semantic Accents ───────────────────────────────────────────────── */
  --accent-primary: #38bdf8;          /* Selection, active mode, local engine */
  --accent-primary-bg: rgba(56, 189, 248, 0.14);
  --accent-primary-grad: linear-gradient(135deg, #0284c7, #2563eb);

  --accent-ai: #a855f7;               /* External AI providers & Assistant */
  --accent-ai-bg: rgba(168, 85, 247, 0.16);

  --accent-combat: #f59e0b;           /* Weapons, timeline events, cost warnings */
  --accent-combat-bg: rgba(245, 158, 11, 0.16);

  --status-pass: #10b981;
  --status-pass-bg: rgba(16, 185, 129, 0.15);
  --status-warn: #f59e0b;
  --status-warn-bg: rgba(245, 158, 11, 0.15);
  --status-fail: #ef4444;
  --status-fail-bg: rgba(239, 68, 68, 0.16);

  /* ── Spacing Rhythm (4px base grid) & Radii ─────────────────────────── */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;

  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --radius-pill: 999px;

  /* ── Layout Dimensions & Touch Ergonomics ───────────────────────────── */
  --topbar-h: 44px;
  --rail-w: 52px;
  --inspector-w: 312px;
  --dock-w: 312px;
  --timeline-slim-h: 44px;
  --timeline-expanded-h: 164px;
  --touch-target: 44px;

  /* ── Motion & Elevation Shadows ─────────────────────────────────────── */
  --ease-spring: cubic-bezier(0.22, 1, 0.36, 1);
  --duration-fast: 120ms;
  --duration-med: 220ms;
  --shadow-hud: 0 8px 24px rgba(0, 0, 0, 0.42);
  --shadow-modal: 0 24px 64px rgba(0, 0, 0, 0.72);
  --blur-glass: blur(12px);
}
```

### Micro-Interaction Specifications
- **Tabular Numerals Everywhere:** Apply `font-variant-numeric: tabular-nums` to FPS, triangle counts, meters/feet, timeline timecodes, credit estimates, and slider readouts so numbers never jitter during live scrubbing or playback.
- **Spinner & Skeleton Fix:** Define `@keyframes ms-spin` in `styles.css` (fixing the broken `.spin` class in [`TripoGenerateCard.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/TripoGenerateCard.tsx#L255)).
- **Keyboard Focus Visibility:** Every interactive control uses `:focus-visible { outline: none; box-shadow: var(--focus-ring); }` for full keyboard accessibility without distracting mouse focus rings.
- **Reduced Motion:** Wrap sheet slide and hover transitions in `@media (prefers-reduced-motion: reduce)` fallbacks.

---

## 8. Component Architecture & Target File Map

Decompose the 1,823-line [`App.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/App.tsx) monolith and duplicated [`MobileStudioView.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/MobileStudioView.tsx) into clean, reusable modules ready for extraction into `packages/ui`:

```text
apps/artifact/src/
├── styles/
│   ├── tokens.css                  # Design tokens (surfaces, type, spacing, motion)
│   └── studio.css                  # Shell, rail, inspector, HUD, bottom sheet, container queries
├── state/
│   └── studioContext.ts            # AssetDomain derivation, ActiveSelection, WorkspaceMode, Undo/Redo stack
├── components/
│   ├── primitives/
│   │   ├── CollapsibleSection.tsx  # 3-tier progressive disclosure accordion with summary badge
│   │   ├── VisualPickerGrid.tsx    # Searchable, filter-pill card picker (replaces <select>)
│   │   ├── SegmentedControl.tsx    # Compact pill switch (Local vs AI, Shading modes, Sub-tabs)
│   │   └── StudioToast.tsx         # Auto-dismissing non-intrusive status toast with Undo action
│   ├── shell/
│   │   ├── StudioTopbar.tsx        # 44px compact topbar (Breadcrumb, Undo/Redo, Cmd+K, Play, Export, Providers)
│   │   ├── ActivityRail.tsx        # 52px 6-mode vertical rail + bottom utility triggers
│   │   ├── CommandPalette.tsx      # Cmd/Ctrl+K fuzzy command & asset/clip/gear/style router
│   │   ├── ViewportHUD.tsx         # 4-zone zero-overlap HUD + unified Camera Preset strip
│   │   ├── AdaptiveTimeline.tsx    # 0px (static) / 44px (slim) / 164px (multi-layer) transport
│   │   └── MobileBottomSheet.tsx   # 3-detent (collapsed/half/expanded) touch-draggable sheet
│   ├── panels/                     # Shared 1:1 between Desktop Inspector & Mobile Bottom Sheet
│   │   ├── CreatePanel.tsx         # Local Asset Grid + collapsible Unified Provider/Tripo drawer + Body Measures
│   │   ├── LookAndGearPanel.tsx    # 12-Look Visual Gallery + Paper-Doll GearWardrobePanel v2
│   │   ├── GearWardrobePanel.tsx   # Refactored: interactive 10-slot tiles + searchable visual item picker
│   │   ├── RigAndFacePanel.tsx     # Joint limits, IK, 13+ Expressions, Eye Gaze, Hand/Toe Poses, Speech/Lip-Sync
│   │   ├── MotionLabsPanel.tsx     # Full-height 200+ Clip Browser + Collapsible ClipVariant + Combat/Impact sub-tabs
│   │   ├── WorldAnd2DPanel.tsx     # 19-Theme Visual Picker, Dungeon Pieces, Grass/Tree controls, TwoDPanel
│   │   └── ShipAndReviewPanel.tsx  # QA Gate, Stress Test, Multi-Engine Export, Version History, Full-Stage triggers
│   ├── stages/                     # Full-stage center overlays (never crammed into 312px sidebars)
│   │   ├── ApprovalBoardStage.tsx  # Full-canvas Approval Canvas + Mobile one-hand swipe queue
│   │   └── StyleCompareStage.tsx   # Multi-look comparison grid (Phase 1+ style gallery)
│   └── modals/
│       └── ProviderSettingsModal.tsx # Refactored responsive layout (stacked on mobile, searchable providers, cost ledger)
```

---

## 9. Prioritized Implementation Roadmap (Immediate Rollout in `apps/artifact`)

Execute in 4 clean, independently shippable vertical slices—each verifiable visually on Desktop (`1440×900`, `1024×768`) and Mobile (`390×844`, `360×640`):

### Sprint 1 — Foundation Shell, Design Tokens & Viewport HUD *(Highest ROI)*
1. Extract [`tokens.css`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/styles/tokens.css) and add missing `@keyframes ms-spin` + `tabular-nums` utilities.
2. Replace the 7 wrapping left tabs with the **52px 6-Mode `ActivityRail`** and collapsible Left Inspector + collapsible Right Utility Dock (`[` / `]` / `Z` Zen Mode).
3. Implement **Asset-Domain Context Filtering** (`deriveAssetDomain(spec)`) to hide/dim irrelevant modes and auto-collapse `AdaptiveTimeline` to `0px` for static assets and `44px` slim bar by default for animated assets.
4. Upgrade `ViewportHUD` with the 4-zone layout, unified Desktop+Mobile Camera Preset Strip, and auto-dismissing `StudioToast`.
5. Make `CreatePanel` use a **Local Studio / AI Providers** segmented toggle so `TripoGenerateCard` no longer blocks local procedural creation above the fold.

### Sprint 2 — Zero-`<select>` Visual Pickers & Global `Cmd+K` Command Palette
1. Ship `CommandPalette.tsx` (`Cmd/Ctrl+K`) indexing actions, categories, looks, themes, gear items, animation clips, and Studio Tool Runner fallback.
2. Refactor [`GearWardrobePanel.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/GearWardrobePanel.tsx) into the **Interactive 10-Slot Equipment Grid + Searchable Visual Slot Picker** (eliminating all 10 native `<select>` dropdowns) plus curated material swatch presets.
3. Refactor `MotionLabsPanel` to eliminate the nested `210px` clip scrollbar: sticky search + category filter pills, full-height clip list, collapsible bottom `ClipVariant` bar, and segmented `Library | Combat | Impact` tabs.
4. Upgrade Style Gallery & Dungeon Theme pickers to **Visual Swatch Cards** with search and category pills.

### Sprint 3 — Unified Mobile 3-Detent Bottom Sheet & Responsive Modals
1. Replace duplicated panels in [`MobileStudioView.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/MobileStudioView.tsx) with `MobileBottomSheet.tsx` (`collapsed` / `half` / `expanded` drag & tap detents) rendering the shared `panels/*` components via container queries.
2. Enforce `44×44px` touch targets, `env(safe-area-inset-*)` padding, collapsible Mobile Camera FAB, domain-aware top quick strip, and zero-overlap Play Mode thumb layout.
3. Make [`ProviderSettingsModal.tsx`](file:///home/antigravity/andreaswiren/modelscaper/apps/artifact/src/components/ProviderSettingsModal.tsx) responsive below `820px` (full-screen sheet + stacked provider strip).

### Sprint 4 — Full-Stage Workspaces & Power-User Ergonomics
1. Promote **Approval Canvas** (`ApprovalBoardStage`) and **Model Library** to Full-Stage Center Workspace overrides (with one-hand mobile swipe-to-approve queue).
2. Add **Undo / Redo** history stack wired to `versions` (`Cmd+Z` / `Cmd+Shift+Z`) in `StudioTopbar`.
3. Add **Keyboard Shortcut Reference (`?`)** and Playwright visual/layout regression tests across `1440×900`, `1024×768`, and `390×844` verifying zero horizontal overflow, zero HUD overlap, and `>= 44px` mobile touch targets.

---

## 10. UX Verification & Acceptance Criteria

Before marking any UX slice complete, verify visually and via automated checks:
- [ ] **Zero Nested Scrollbars:** Every mode on desktop and mobile has at most one active vertical scroll area per panel.
- [ ] **Zero Native Clutter:** Zero raw `<select>` elements with >5 items remain in Gear, Motion, Styles, Themes, or Hand Poses.
- [ ] **Context Accuracy:** Switching from `Humanoid` → `Wolf` → `Dungeon` → `Stone` dynamically updates available modes, hides/shows the timeline, and updates the quick-action strip with zero dead controls.
- [ ] **Viewport Breathing Room:** Center 3D viewport occupies `>= 55%` width at `1440px`, `>= 65%` at `1024px`, and `100%` behind collapsed sheet at `390px`.
- [ ] **Mobile Zero-Overlap:** At `360×640` and `390×844` in both Edit Mode (sheet at `collapsed`, `half`, `expanded`) and Play Mode, zero HUD elements collide or clip, and all touch controls measure `>= 44×44px`.
- [ ] **Keyboard & Speed:** `Cmd+K` opens in `< 50ms`, switches clip/gear/look/theme purely via keyboard, and `Space` / `W` / `S` / `P` / `F` / `Z` work without conflicting with text inputs.
