import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Gem,
  Mountain,
  Search,
  Shuffle,
  Sparkles,
  Sprout,
  Trees,
  Wind
} from 'lucide-react';
import {
  TreeGenSpecSchema,
  type AssetCategory,
  type AssetSpec,
  type TreeGenMode,
  type TreeGenSpec
} from '@modelscaper/schema';
import {
  CURATED_TREEGEN_MINERALS,
  CURATED_TREEGEN_ROCKS,
  CURATED_TREEGEN_TREES,
  TREEGEN_BIOME_LIST,
  TREEGEN_BIOME_PRESETS,
  TREEGEN_CATALOG_COUNTS,
  searchTreeGenCatalog,
  type TreeGenCatalogEntry
} from '../../../../packages/core/src/treegenStudio';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  Separator,
  Slider,
  Switch
} from './ui';
import { cn } from '@/lib/utils';

export interface TreeGenStudioCardProps {
  spec: AssetSpec;
  onApplyTreeGen: (nextConfig: TreeGenSpec, category: AssetCategory, label: string) => void;
}

const HABIT_OPTIONS: Array<{ value: TreeGenSpec['habit']; label: string }> = [
  { value: 'natural', label: 'Natural Growth' },
  { value: 'sapling', label: 'Young Sapling' },
  { value: 'old', label: 'Ancient Veteran' },
  { value: 'windswept', label: 'Windswept' },
  { value: 'winter', label: 'Winter Bare' },
  { value: 'snow', label: 'Snow Laden' },
  { value: 'moss', label: 'Moss Draped' },
  { value: 'storm', label: 'Storm Battered' },
  { value: 'pollarded', label: 'Pollarded' },
  { value: 'pruned', label: 'Orchard Pruned' },
  { value: 'dead', label: 'Standing Snag (Dead)' },
  { value: 'charred', label: 'Wildfire Charred' },
  { value: 'lightning', label: 'Lightning Struck' },
  { value: 'uprooted', label: 'Uprooted Windfall' }
];

const SHADER_STYLE_OPTIONS: Array<{ value: TreeGenSpec['shaderStyle']; label: string }> = [
  { value: 'realism', label: 'Realism (PBR)' },
  { value: 'anime', label: 'Anime Canopy' },
  { value: 'sakura', label: 'Sakura Ink' },
  { value: 'woodcut', label: 'Woodcut Print' },
  { value: 'aurora', label: 'Aurora Night' },
  { value: 'ember', label: 'Ember Crown' },
  { value: 'copper', label: 'Patinated Copper' },
  { value: 'porcelain', label: 'Cobalt Porcelain' },
  { value: 'gale', label: 'Gale Silhouette' }
];

const GRASS_PRESET_OPTIONS: Array<{
  value: TreeGenSpec['grassPreset'];
  label: string;
  soil: TreeGenSpec['grassSoil'];
  density: number;
}> = [
  { value: 'meadow', label: 'Spring Meadow', soil: 'loam', density: 124 },
  { value: 'lawn', label: 'Mown Lawn', soil: 'loam', density: 250 },
  { value: 'prairie', label: 'Tall Prairie', soil: 'loam', density: 92 },
  { value: 'woodland', label: 'Forest Floor', soil: 'litter', density: 64 },
  { value: 'alpine', label: 'Alpine Heath', soil: 'gravel', density: 86 },
  { value: 'pasture', label: 'Dry Pasture', soil: 'clay', density: 84 },
  { value: 'tussock', label: 'Coastal Tussock', soil: 'sand', density: 44 },
  { value: 'sedge', label: 'Wetland Sedge', soil: 'mud', density: 69 },
  { value: 'dirt', label: 'Bare Dirt', soil: 'loam', density: 0 }
];

const SOIL_OPTIONS: Array<{ value: TreeGenSpec['grassSoil']; label: string }> = [
  { value: 'loam', label: 'Rich Loam' },
  { value: 'litter', label: 'Leaf Litter' },
  { value: 'gravel', label: 'Alpine Gravel' },
  { value: 'sand', label: 'Dune Sand' },
  { value: 'clay', label: 'Cracked Clay' },
  { value: 'mud', label: 'Wet Mud' }
];

function resolveCategoryAndLabel(
  cfg: TreeGenSpec,
  entryHint?: TreeGenCatalogEntry | null
): { category: AssetCategory; label: string } {
  if (cfg.mode === 'environment') {
    const biome = TREEGEN_BIOME_PRESETS[cfg.biomeId] ?? TREEGEN_BIOME_PRESETS.european_oak_grove;
    return {
      category: 'treegen_environment',
      label: biome.label
    };
  }
  if (cfg.mode === 'grass') {
    const grassMeta = GRASS_PRESET_OPTIONS.find((g) => g.value === cfg.grassPreset);
    return {
      category: 'grass_field',
      label: grassMeta ? `TreeGen ${grassMeta.label}` : `TreeGen Grass (${cfg.grassPreset})`
    };
  }
  if (cfg.mode === 'rock' || cfg.mode === 'mineral') {
    return {
      category: 'stone',
      label: cfg.preset
    };
  }
  const matchedKind =
    entryHint?.kind ??
    CURATED_TREEGEN_TREES.find((item) => item.name === cfg.preset)?.kind ??
    searchTreeGenCatalog(cfg.preset, 'tree', 1)[0]?.kind ??
    'tree';
  const category: AssetCategory =
    matchedKind === 'shrub'
      ? 'bush'
      : matchedKind === 'grass'
        ? 'grass_field'
        : 'tree';
  return {
    category,
    label: cfg.preset
  };
}

export const TreeGenStudioCard: React.FC<TreeGenStudioCardProps> = ({
  spec,
  onApplyTreeGen
}) => {
  const isLiveTreeGen = spec.engine === 'treegen';
  const [draft, setDraft] = useState<TreeGenSpec>(() =>
    TreeGenSpecSchema.parse(spec.treegen ?? {})
  );
  const [searchQuery, setSearchQuery] = useState('');
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const specTreeGenJson = JSON.stringify(spec.treegen ?? null);
  useEffect(() => {
    if (spec.treegen) {
      setDraft(TreeGenSpecSchema.parse(spec.treegen));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.id, specTreeGenJson]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const emitToViewport = (
    nextConfig: TreeGenSpec,
    entryHint?: TreeGenCatalogEntry | null
  ) => {
    const parsed = TreeGenSpecSchema.parse(nextConfig);
    const { category, label } = resolveCategoryAndLabel(parsed, entryHint);
    onApplyTreeGen(parsed, category, label);
  };

  const commitChange = (
    patch: Partial<TreeGenSpec>,
    options: { immediate?: boolean; forceApply?: boolean; entryHint?: TreeGenCatalogEntry | null } = {}
  ) => {
    const nextConfig = TreeGenSpecSchema.parse({ ...draft, ...patch });
    setDraft(nextConfig);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (options.forceApply || isLiveTreeGen) {
      if (options.immediate || options.forceApply) {
        emitToViewport(nextConfig, options.entryHint);
      } else {
        debounceTimerRef.current = setTimeout(() => {
          emitToViewport(nextConfig, options.entryHint);
        }, 90);
      }
    }
  };

  const catalogChips = useMemo<readonly TreeGenCatalogEntry[]>(() => {
    if (draft.mode !== 'tree' && draft.mode !== 'rock' && draft.mode !== 'mineral') {
      return [];
    }
    if (searchQuery.trim()) {
      return searchTreeGenCatalog(searchQuery, draft.mode, 16);
    }
    if (draft.mode === 'rock') return CURATED_TREEGEN_ROCKS;
    if (draft.mode === 'mineral') return CURATED_TREEGEN_MINERALS;
    return CURATED_TREEGEN_TREES;
  }, [draft.mode, searchQuery]);

  const handleSelectMode = (targetGroup: 'tree' | 'rock_mineral' | 'grass' | 'environment') => {
    setSearchQuery('');
    if (targetGroup === 'tree') {
      const validTree = CURATED_TREEGEN_TREES.some((t) => t.name === draft.preset)
        ? draft.preset
        : 'English Oak';
      const defaultHeight =
        draft.mode === 'tree'
          ? draft.heightM
          : (CURATED_TREEGEN_TREES.find((t) => t.name === validTree)?.heightM ?? 8.5);
      commitChange(
        {
          mode: 'tree',
          preset: validTree,
          heightM: Math.max(0.3, Math.min(45, defaultHeight))
        },
        { immediate: true }
      );
    } else if (targetGroup === 'rock_mineral') {
      if (draft.mode === 'rock' || draft.mode === 'mineral') return;
      commitChange(
        {
          mode: 'rock',
          preset: 'Granite Boulder',
          heightM: 1.6
        },
        { immediate: true }
      );
    } else if (targetGroup === 'grass') {
      commitChange({ mode: 'grass' }, { immediate: true });
    } else {
      commitChange({ mode: 'environment' }, { immediate: true });
    }
  };

  const handleSwitchStoneSubmode = (submode: TreeGenMode) => {
    setSearchQuery('');
    if (submode === 'mineral') {
      const firstMineral = CURATED_TREEGEN_MINERALS[0];
      commitChange(
        {
          mode: 'mineral',
          preset: firstMineral?.name ?? 'Amethyst Cluster',
          heightM: 0.95
        },
        { immediate: true, entryHint: firstMineral }
      );
    } else {
      const firstRock = CURATED_TREEGEN_ROCKS[0];
      commitChange(
        {
          mode: 'rock',
          preset: firstRock?.name ?? 'Granite Boulder',
          heightM: Math.max(0.6, Math.min(8.6, firstRock?.heightM ?? 1.5))
        },
        { immediate: true, entryHint: firstRock }
      );
    }
  };

  const handleSelectPresetChip = (entry: TreeGenCatalogEntry) => {
    let nextHeight = entry.heightM;
    if (draft.mode === 'mineral') {
      nextHeight = Math.max(0.55, Math.min(2.2, entry.heightM < 0.35 ? entry.heightM * 8 : entry.heightM));
    } else if (draft.mode === 'rock') {
      nextHeight = Math.max(0.45, Math.min(8.6, entry.heightM < 0.2 ? entry.heightM * 10 : entry.heightM));
    } else {
      nextHeight = Math.max(0.25, Math.min(45, entry.heightM));
    }

    commitChange(
      {
        preset: entry.name,
        heightM: Number(nextHeight.toFixed(2))
      },
      { immediate: true, forceApply: true, entryHint: entry }
    );
  };

  const handleRandomizeSeed = () => {
    const nextSeed = Math.floor(Math.random() * 900000) + 100;
    commitChange({ seed: nextSeed }, { immediate: true });
  };

  const activeBiome =
    TREEGEN_BIOME_PRESETS[draft.biomeId] ?? TREEGEN_BIOME_PRESETS.european_oak_grove;
  const isRockOrMineral = draft.mode === 'rock' || draft.mode === 'mineral';

  return (
    <Card className="border-emerald-500/40">
      <CardHeader>
        <CardTitle>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
            <Trees className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">TreeGen Studio · Nature</span>
          </span>
          <Badge variant="success" className="shrink-0">
            {TREEGEN_CATALOG_COUNTS.total.toLocaleString()} Presets · MIT
          </Badge>
        </CardTitle>
      </CardHeader>

      <CardContent>
        {/* 4 Clean Mode Selector Buttons */}
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant={draft.mode === 'tree' ? 'active' : 'outline'}
            size="xs"
            className="w-full min-w-0 justify-start px-2.5"
            onClick={() => handleSelectMode('tree')}
          >
            <Trees className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">Trees &amp; Plants</span>
          </Button>
          <Button
            variant={isRockOrMineral ? 'active' : 'outline'}
            size="xs"
            className="w-full min-w-0 justify-start px-2.5"
            onClick={() => handleSelectMode('rock_mineral')}
          >
            {draft.mode === 'mineral' ? (
              <Gem className="h-3.5 w-3.5 shrink-0 text-violet-400" />
            ) : (
              <Mountain className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            )}
            <span className="truncate">Rocks &amp; Crystals</span>
          </Button>
          <Button
            variant={draft.mode === 'grass' ? 'active' : 'outline'}
            size="xs"
            className="w-full min-w-0 justify-start px-2.5"
            onClick={() => handleSelectMode('grass')}
          >
            <Sprout className="h-3.5 w-3.5 shrink-0 text-lime-400" />
            <span className="truncate">Grass Tile</span>
          </Button>
          <Button
            variant={draft.mode === 'environment' ? 'active' : 'outline'}
            size="xs"
            className="w-full min-w-0 justify-start px-2.5"
            onClick={() => handleSelectMode('environment')}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span className="truncate">Environments</span>
          </Button>
        </div>

        {/* Sub-toggle for Rock vs Crystal/Mineral */}
        {isRockOrMineral && (
          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
            <Button
              variant={draft.mode === 'rock' ? 'secondary' : 'ghost'}
              size="xs"
              className={cn(
                'w-full min-w-0',
                draft.mode === 'rock' && 'border-amber-400/55 bg-amber-500/15 text-amber-200'
              )}
              onClick={() => handleSwitchStoneSubmode('rock')}
            >
              <Mountain className="h-3 w-3 shrink-0" />
              <span className="truncate">Rocks ({TREEGEN_CATALOG_COUNTS.rocks})</span>
            </Button>
            <Button
              variant={draft.mode === 'mineral' ? 'secondary' : 'ghost'}
              size="xs"
              className={cn(
                'w-full min-w-0',
                draft.mode === 'mineral' && 'border-violet-400/55 bg-violet-500/15 text-violet-200'
              )}
              onClick={() => handleSwitchStoneSubmode('mineral')}
            >
              <Gem className="h-3 w-3 shrink-0" />
              <span className="truncate">Crystals ({TREEGEN_CATALOG_COUNTS.minerals})</span>
            </Button>
          </div>
        )}

        {/* Instant Search + Curated Preset Chips (for Tree / Rock / Mineral) */}
        {(draft.mode === 'tree' || isRockOrMineral) && (
          <div className="flex flex-col gap-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  draft.mode === 'tree'
                    ? `Search ${TREEGEN_CATALOG_COUNTS.species.toLocaleString()} trees, shrubs, flowers, ferns...`
                    : draft.mode === 'mineral'
                      ? `Search ${TREEGEN_CATALOG_COUNTS.minerals} crystals, geodes, ores...`
                      : `Search ${TREEGEN_CATALOG_COUNTS.rocks} boulders, cliffs, formations...`
                }
                className="pl-8"
                aria-label="Search TreeGen presets"
              />
            </div>

            <div className="flex items-center justify-between gap-1">
              <Label>
                {searchQuery.trim()
                  ? `Matches (${catalogChips.length})`
                  : draft.mode === 'tree'
                    ? 'Curated Species (1-Click)'
                    : draft.mode === 'mineral'
                      ? 'Curated Crystals & Ores'
                      : 'Curated Rocks & Formations'}
              </Label>
              <span className="max-w-[55%] truncate text-[11px] font-medium text-emerald-300">
                {draft.preset}
              </span>
            </div>

            {catalogChips.length > 0 ? (
              <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto pr-0.5">
                {catalogChips.map((item) => {
                  const selected = draft.preset === item.name;
                  return (
                    <Button
                      key={item.name}
                      variant="outline"
                      size="xs"
                      onClick={() => handleSelectPresetChip(item)}
                      title={`${item.name} · ${item.category} (${item.heightM}m)`}
                      className={cn(
                        'h-8 min-h-8 w-full min-w-0 justify-start px-2 text-[11.5px]',
                        selected &&
                          'border-emerald-400/65 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/25'
                      )}
                    >
                      <span className="truncate">{item.name}</span>
                    </Button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-md border border-border/60 bg-secondary/30 px-2.5 py-2 text-[11.5px] text-muted-foreground">
                No presets matched &ldquo;{searchQuery}&rdquo;.
              </div>
            )}
          </div>
        )}

        <Separator />

        {/* Seed + Quality Row (Shared across all modes) */}
        <div className="grid grid-cols-2 gap-1.5">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="treegen-seed">Seed</Label>
            <div className="flex items-center gap-1">
              <Input
                id="treegen-seed"
                type="number"
                min={0}
                max={999999}
                value={draft.seed}
                onChange={(e) =>
                  commitChange(
                    { seed: Math.max(0, Math.min(999999, Math.round(Number(e.target.value) || 0))) },
                    { immediate: true }
                  )
                }
                className="min-w-0 tabular-nums"
              />
              <Button
                variant="outline"
                size="icon"
                className="shrink-0"
                onClick={handleRandomizeSeed}
                title="Randomize seed"
                aria-label="Randomize seed"
              >
                <Shuffle className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="treegen-quality">LOD Quality</Label>
            <NativeSelect
              id="treegen-quality"
              value={draft.qualityProfile}
              onChange={(e) =>
                commitChange(
                  { qualityProfile: e.target.value as TreeGenSpec['qualityProfile'] },
                  { immediate: true }
                )
              }
            >
              <option value="mobile">Mobile (~6k–11k)</option>
              <option value="game">Game (~20k–39k)</option>
              <option value="full">Full Hero Mesh</option>
            </NativeSelect>
          </div>
        </div>

        {/* MODE 1: TREES & PLANTS */}
        {draft.mode === 'tree' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="treegen-habit">Habit / Condition</Label>
                <NativeSelect
                  id="treegen-habit"
                  value={draft.habit}
                  onChange={(e) =>
                    commitChange(
                      { habit: e.target.value as TreeGenSpec['habit'] },
                      { immediate: true }
                    )
                  }
                >
                  {HABIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="treegen-shader">Shader Style</Label>
                <NativeSelect
                  id="treegen-shader"
                  value={draft.shaderStyle}
                  onChange={(e) =>
                    commitChange(
                      { shaderStyle: e.target.value as TreeGenSpec['shaderStyle'] },
                      { immediate: true }
                    )
                  }
                >
                  {SHADER_STYLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Height</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.heightM.toFixed(1)} m
                  </span>
                </div>
                <Slider
                  min={0.3}
                  max={36}
                  step={0.1}
                  value={[Math.min(36, draft.heightM)]}
                  onValueChange={([v]) => commitChange({ heightM: v })}
                  aria-label="Plant height in metres"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Growth Age</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.ageYears === 0 ? 'Auto' : `${Math.round(draft.ageYears)} yr`}
                  </span>
                </div>
                <Slider
                  min={0}
                  max={180}
                  step={1}
                  value={[draft.ageYears]}
                  onValueChange={([v]) => commitChange({ ageYears: Math.round(v) })}
                  aria-label="Simulated growth age in years"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 items-end gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label className="inline-flex items-center gap-1">
                    <Wind className="h-3 w-3 text-sky-400" />
                    <span>Wind Gust</span>
                  </Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.windStrength.toFixed(2)}
                  </span>
                </div>
                <Slider
                  min={0}
                  max={2}
                  step={0.05}
                  value={[draft.windStrength]}
                  onValueChange={([v]) => commitChange({ windStrength: v })}
                  aria-label="Wind gust strength"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="treegen-colliders">Colliders</Label>
                <NativeSelect
                  id="treegen-colliders"
                  value={draft.collisionMode}
                  onChange={(e) =>
                    commitChange(
                      { collisionMode: e.target.value as TreeGenSpec['collisionMode'] },
                      { immediate: true }
                    )
                  }
                >
                  <option value="none">None</option>
                  <option value="trunk">Trunk Capsules</option>
                  <option value="limbs">Trunk + Limbs</option>
                </NativeSelect>
              </div>
            </div>
          </div>
        )}

        {/* MODE 2 & 3: ROCKS & CRYSTALS */}
        {isRockOrMineral && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="treegen-rock-variant">Surface Finish / Variant</Label>
              <NativeSelect
                id="treegen-rock-variant"
                value={draft.rockVariant}
                onChange={(e) =>
                  commitChange(
                    { rockVariant: e.target.value as TreeGenSpec['rockVariant'] },
                    { immediate: true }
                  )
                }
              >
                <option value="natural">Natural Outcrop</option>
                <option value="fractured">Fractured / Cleaved</option>
                <option value="worn">River Worn</option>
                <option value="polished">Polished Specimen</option>
              </NativeSelect>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Height</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.heightM.toFixed(2)} m
                  </span>
                </div>
                <Slider
                  min={0.2}
                  max={draft.mode === 'mineral' ? 3.5 : 10}
                  step={0.05}
                  value={[Math.min(draft.mode === 'mineral' ? 3.5 : 10, draft.heightM)]}
                  onValueChange={([v]) => commitChange({ heightM: v })}
                  aria-label="Rock height in metres"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Width Ratio</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.rockWidth.toFixed(2)}×
                  </span>
                </div>
                <Slider
                  min={0.3}
                  max={5.0}
                  step={0.05}
                  value={[Math.min(5.0, draft.rockWidth)]}
                  onValueChange={([v]) =>
                    commitChange({ rockWidth: v, rockDepth: Number((v * 0.88).toFixed(2)) })
                  }
                  aria-label="Rock width ratio"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Roundness</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {Math.round(draft.roundness * 100)}%
                  </span>
                </div>
                <Slider
                  min={0}
                  max={1}
                  step={0.02}
                  value={[draft.roundness]}
                  onValueChange={([v]) => commitChange({ roundness: v })}
                  aria-label="Rock roundness"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Fractures</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {Math.round(draft.fractures * 100)}%
                  </span>
                </div>
                <Slider
                  min={0}
                  max={1}
                  step={0.02}
                  value={[draft.fractures]}
                  onValueChange={([v]) => commitChange({ fractures: v })}
                  aria-label="Fracture intensity"
                />
              </div>
            </div>

            {draft.mode === 'rock' ? (
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Moss &amp; Lichen Cover</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {Math.round(draft.lichen * 100)}%
                  </span>
                </div>
                <Slider
                  min={0}
                  max={1}
                  step={0.02}
                  value={[draft.lichen]}
                  onValueChange={([v]) => commitChange({ lichen: v })}
                  aria-label="Lichen cover"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <Label>Crystal Size</Label>
                    <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                      {draft.crystalSize.toFixed(2)}×
                    </span>
                  </div>
                  <Slider
                    min={0.4}
                    max={2.0}
                    step={0.05}
                    value={[draft.crystalSize]}
                    onValueChange={([v]) => commitChange({ crystalSize: v })}
                    aria-label="Crystal facet scale"
                  />
                </div>

                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <Label>Clarity</Label>
                    <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                      {Math.round(draft.clarity * 100)}%
                    </span>
                  </div>
                  <Slider
                    min={0}
                    max={1}
                    step={0.02}
                    value={[draft.clarity]}
                    onValueChange={([v]) => commitChange({ clarity: v })}
                    aria-label="Crystal internal clarity"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* MODE 4: GRASS TILE */}
        {draft.mode === 'grass' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="treegen-grass-preset">Grass Preset</Label>
                <NativeSelect
                  id="treegen-grass-preset"
                  value={draft.grassPreset}
                  onChange={(e) => {
                    const nextVal = e.target.value as TreeGenSpec['grassPreset'];
                    const meta = GRASS_PRESET_OPTIONS.find((g) => g.value === nextVal);
                    commitChange(
                      {
                        grassPreset: nextVal,
                        ...(meta ? { grassSoil: meta.soil, grassDensity: meta.density } : {})
                      },
                      { immediate: true }
                    );
                  }}
                >
                  {GRASS_PRESET_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="treegen-grass-soil">Soil Base</Label>
                <NativeSelect
                  id="treegen-grass-soil"
                  value={draft.grassSoil}
                  onChange={(e) =>
                    commitChange(
                      { grassSoil: e.target.value as TreeGenSpec['grassSoil'] },
                      { immediate: true }
                    )
                  }
                >
                  {SOIL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Tile Size</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.grassSize}×{draft.grassSize} m
                  </span>
                </div>
                <Slider
                  min={2}
                  max={8}
                  step={1}
                  value={[draft.grassSize]}
                  onValueChange={([v]) => commitChange({ grassSize: Math.round(v) })}
                  aria-label="Grass tile size in metres"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Tuft Density</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.grassDensity}/m²
                  </span>
                </div>
                <Slider
                  min={0}
                  max={300}
                  step={2}
                  value={[draft.grassDensity]}
                  onValueChange={([v]) => commitChange({ grassDensity: Math.round(v) })}
                  aria-label="Grass density per square metre"
                />
              </div>
            </div>

            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-1">
                <Label className="inline-flex items-center gap-1">
                  <Wind className="h-3 w-3 text-sky-400" />
                  <span>Wind Breeze</span>
                </Label>
                <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                  {draft.windStrength.toFixed(2)}
                </span>
              </div>
              <Slider
                min={0}
                max={2}
                step={0.05}
                value={[draft.windStrength]}
                onValueChange={([v]) => commitChange({ windStrength: v })}
                aria-label="Grass wind strength"
              />
            </div>
          </div>
        )}

        {/* MODE 5: ENVIRONMENTS (8 Biomes) */}
        {draft.mode === 'environment' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="treegen-biome">Biome Environment (8 Presets)</Label>
              <NativeSelect
                id="treegen-biome"
                value={draft.biomeId}
                onChange={(e) => {
                  const nextBiomeId = e.target.value as TreeGenSpec['biomeId'];
                  const meta = TREEGEN_BIOME_PRESETS[nextBiomeId];
                  commitChange(
                    {
                      biomeId: nextBiomeId,
                      ...(meta
                        ? {
                            relief: meta.defaultRelief,
                            treeCount: meta.defaultTreeCount
                          }
                        : {})
                    },
                    { immediate: true }
                  );
                }}
              >
                {TREEGEN_BIOME_LIST.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </NativeSelect>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {activeBiome.description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Plant Count</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.treeCount}
                  </span>
                </div>
                <Slider
                  min={4}
                  max={160}
                  step={2}
                  value={[draft.treeCount]}
                  onValueChange={([v]) => commitChange({ treeCount: Math.round(v) })}
                  aria-label="Environment plant count"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label>Terrain Relief</Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {Math.round(draft.relief * 100)}%
                  </span>
                </div>
                <Slider
                  min={0}
                  max={1}
                  step={0.02}
                  value={[draft.relief]}
                  onValueChange={([v]) => commitChange({ relief: v })}
                  aria-label="Terrain hill relief"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-md border border-border/70 bg-secondary/25 px-2.5 py-2">
              <div className="flex items-center justify-between gap-1.5">
                <Label htmlFor="treegen-trail" className="cursor-pointer text-foreground">
                  Winding Trail
                </Label>
                <Switch
                  id="treegen-trail"
                  checked={draft.trail}
                  onCheckedChange={(checked) =>
                    commitChange({ trail: checked }, { immediate: true })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <Label htmlFor="treegen-rocks" className="cursor-pointer text-foreground">
                  Boulders
                </Label>
                <Switch
                  id="treegen-rocks"
                  checked={draft.scatterRocks}
                  onCheckedChange={(checked) =>
                    commitChange({ scatterRocks: checked }, { immediate: true })
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 items-end gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <Label className="inline-flex items-center gap-1">
                    <Wind className="h-3 w-3 text-sky-400" />
                    <span>Canopy Wind</span>
                  </Label>
                  <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                    {draft.windStrength.toFixed(2)}
                  </span>
                </div>
                <Slider
                  min={0}
                  max={2}
                  step={0.05}
                  value={[draft.windStrength]}
                  onValueChange={([v]) => commitChange({ windStrength: v })}
                  aria-label="Environment wind strength"
                />
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor="treegen-env-shader">Shader Style</Label>
                <NativeSelect
                  id="treegen-env-shader"
                  value={draft.shaderStyle}
                  onChange={(e) =>
                    commitChange(
                      { shaderStyle: e.target.value as TreeGenSpec['shaderStyle'] },
                      { immediate: true }
                    )
                  }
                >
                  {SHADER_STYLE_OPTIONS.slice(0, 5).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
          </div>
        )}

        <Button
          variant="default"
          size="default"
          className="w-full bg-emerald-500 text-slate-950 hover:bg-emerald-400"
          onClick={() => emitToViewport(draft)}
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span className="truncate">
            {isLiveTreeGen ? 'Generate in Viewport (Live)' : 'Generate in Viewport'}
          </span>
        </Button>
      </CardContent>
    </Card>
  );
};
