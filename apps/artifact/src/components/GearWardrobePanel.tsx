import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  CheckCircle2,
  Hammer,
  Loader2,
  Palette,
  RefreshCw,
  Shield,
  Shirt,
  Swords
} from 'lucide-react';
import type { AssetSpec, GearSlots, HandPoseId } from '@modelscaper/schema';
import * as ModelScaperCore from '@modelscaper/core';
import {
  GEAR_LOADOUT_PRESETS,
  clearScultaGearCache,
  getScultaForgeProgress,
  subscribeScultaForgeProgress,
  type ScultaForgeProgress
} from '@modelscaper/core';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  Separator,
  Switch
} from '@/components/ui';
import { cn } from '@/lib/utils';

type ScultaCoreGearApi = {
  isScultaGearEnabled?: () => boolean;
  setScultaGearEnabled?: (enabled: boolean) => void;
};

const scultaCoreGearApi = ModelScaperCore as unknown as ScultaCoreGearApi;

interface ScultaWardrobeStatus {
  available: boolean;
  version?: string;
}

interface GearWardrobePanelProps {
  spec: AssetSpec;
  onChangeGear: (patch: Partial<GearSlots>, reason: string, autoHandPose?: HandPoseId) => void;
  scultaEnabled?: boolean;
  onToggleSculta?: (enabled: boolean) => void;
}

type SlotKey =
  | 'head'
  | 'shoulders'
  | 'torso'
  | 'back'
  | 'gloves'
  | 'belt'
  | 'legs'
  | 'footwear'
  | 'mainHand'
  | 'offHand';

const SLOT_DEFINITIONS: {
  key: SlotKey;
  label: string;
  options: { value: string; label: string; tag?: string }[];
}[] = [
  {
    key: 'head',
    label: 'Headgear',
    options: [
      { value: 'none', label: 'None (Hair)' },
      { value: 'helm', label: 'Steel Helm', tag: 'Armor' },
      { value: 'horned_helm', label: 'Horned Helm', tag: 'Armor' },
      { value: 'hood', label: 'Ranger Hood', tag: 'Cloth' },
      { value: 'wizard_hat', label: 'Wizard Hat', tag: 'Magic' },
      { value: 'visor', label: 'Cyber Visor', tag: 'Sci-Fi' },
      { value: 'crown', label: 'Royal Crown', tag: 'Noble' }
    ]
  },
  {
    key: 'shoulders',
    label: 'Shoulders',
    options: [
      { value: 'none', label: 'None' },
      { value: 'steel_pauldrons', label: 'Steel Pauldrons', tag: 'Armor' },
      { value: 'spiked_pauldrons', label: 'Spiked Pauldrons', tag: 'Armor' },
      { value: 'leather_mantle', label: 'Leather Mantle', tag: 'Leather' },
      { value: 'cyber_pads', label: 'Cyber Pads', tag: 'Sci-Fi' }
    ]
  },
  {
    key: 'torso',
    label: 'Torso / Armor',
    options: [
      { value: 'none', label: 'Base Body' },
      { value: 'tunic', label: 'Adventurer Tunic', tag: 'Cloth' },
      { value: 'cuirass', label: 'Plate Cuirass', tag: 'Armor' },
      { value: 'ranger_coat', label: 'Ranger Coat', tag: 'Leather' },
      { value: 'mage_robe', label: 'Mage Robe', tag: 'Magic' },
      { value: 'chainmail', label: 'Chainmail', tag: 'Armor' },
      { value: 'exo_vest', label: 'Cyber Exo-Vest', tag: 'Sci-Fi' }
    ]
  },
  {
    key: 'back',
    label: 'Backpack / Back',
    options: [
      { value: 'none', label: 'None' },
      { value: 'backpack', label: 'Adventurer Pack', tag: 'Pack' },
      { value: 'bedroll_pack', label: 'Bedroll Pack', tag: 'Pack' },
      { value: 'quiver', label: 'Arrow Quiver', tag: 'Ranger' },
      { value: 'cape', label: 'Flowing Cape', tag: 'Cloth' },
      { value: 'jetpack', label: 'Thruster Jetpack', tag: 'Sci-Fi' }
    ]
  },
  {
    key: 'gloves',
    label: 'Gloves',
    options: [
      { value: 'none', label: 'Bare Hands' },
      { value: 'leather_gloves', label: 'Leather Gloves', tag: 'Leather' },
      { value: 'steel_gauntlets', label: 'Plate Gauntlets', tag: 'Armor' },
      { value: 'cyber_gloves', label: 'Power Gloves', tag: 'Sci-Fi' },
      { value: 'mage_wraps', label: 'Arcane Wraps', tag: 'Magic' }
    ]
  },
  {
    key: 'belt',
    label: 'Belt / Waist',
    options: [
      { value: 'none', label: 'None' },
      { value: 'utility_belt', label: 'Utility Belt', tag: 'Pack' },
      { value: 'knight_belt', label: 'Knight Tassets', tag: 'Armor' },
      { value: 'ammo_belt', label: 'Ammo Belt', tag: 'Sci-Fi' }
    ]
  },
  {
    key: 'legs',
    label: 'Legs / Pants',
    options: [
      { value: 'trousers', label: 'Cloth Trousers', tag: 'Cloth' },
      { value: 'leather_leggings', label: 'Leather Pants', tag: 'Leather' },
      { value: 'plate_greaves', label: 'Plate Greaves', tag: 'Armor' },
      { value: 'cargo_pants', label: 'Cargo Pants', tag: 'Tactical' }
    ]
  },
  {
    key: 'footwear',
    label: 'Shoes / Boots',
    options: [
      { value: 'boots', label: 'Leather Boots', tag: 'Leather' },
      { value: 'sabatons', label: 'Steel Sabatons', tag: 'Armor' },
      { value: 'fur_boots', label: 'Fur Boots', tag: 'Nordic' },
      { value: 'cyber_boots', label: 'Cyber Boots', tag: 'Sci-Fi' },
      { value: 'barefoot', label: 'Barefoot (5 Toes)' }
    ]
  },
  {
    key: 'mainHand',
    label: 'Main Weapon',
    options: [
      { value: 'none', label: 'Unarmed' },
      { value: 'sword', label: '1H Longsword', tag: 'Melee' },
      { value: 'greatsword', label: '2H Greatsword', tag: 'Heavy' },
      { value: 'battle_axe', label: 'Battle Axe', tag: 'Melee' },
      { value: 'war_hammer', label: 'War Hammer', tag: 'Heavy' },
      { value: 'dagger', label: 'Dagger', tag: 'Light' },
      { value: 'bow', label: 'Longbow', tag: 'Ranged' },
      { value: 'rifle', label: 'Tactical Rifle', tag: 'Sci-Fi' },
      { value: 'staff', label: 'Arcane Staff', tag: 'Magic' }
    ]
  },
  {
    key: 'offHand',
    label: 'Off-Hand',
    options: [
      { value: 'none', label: 'None' },
      { value: 'shield', label: 'Kite Shield', tag: 'Defense' },
      { value: 'buckler', label: 'Round Buckler', tag: 'Defense' },
      { value: 'torch', label: 'Lit Torch', tag: 'Utility' },
      { value: 'off_dagger', label: 'Off Dagger', tag: 'Melee' },
      { value: 'spellbook', label: 'Spellbook', tag: 'Magic' }
    ]
  }
];

function getAutoHandPose(mainHand?: string): HandPoseId | undefined {
  if (!mainHand) return undefined;
  if (mainHand === 'sword' || mainHand === 'battle_axe' || mainHand === 'war_hammer' || mainHand === 'dagger') return 'sword_grip';
  if (mainHand === 'greatsword') return 'two_hand_grip';
  if (mainHand === 'bow') return 'bow_grip';
  if (mainHand === 'staff') return 'staff_grip';
  return 'relaxed';
}

export const GearWardrobePanel: React.FC<GearWardrobePanelProps> = ({
  spec,
  onChangeGear,
  scultaEnabled: scultaEnabledProp,
  onToggleSculta
}) => {
  const [selectedSlot, setSelectedSlot] = useState<SlotKey>('back');
  const [scultaStatus, setScultaStatus] = useState<ScultaWardrobeStatus | null>(null);
  const [forgeProgress, setForgeProgress] = useState<ScultaForgeProgress>(() => getScultaForgeProgress());
  const [internalScultaEnabled, setInternalScultaEnabled] = useState<boolean>(
    () => scultaCoreGearApi.isScultaGearEnabled?.() ?? true
  );

  const scultaEnabled = scultaEnabledProp ?? internalScultaEnabled;

  useEffect(() => {
    return subscribeScultaForgeProgress((next) => {
      setForgeProgress(next);
    });
  }, []);

  useEffect(() => {
    let active = true;
    const checkSculta = async () => {
      try {
        const res = await fetch('/api/providers/sculta/status');
        if (!active) return;
        if (res.ok) {
          const json = (await res.json()) as ScultaWardrobeStatus;
          setScultaStatus(json);
        } else {
          setScultaStatus({ available: false });
        }
      } catch {
        if (active) setScultaStatus({ available: false });
      }
    };
    void checkSculta();
    return () => {
      active = false;
    };
  }, []);

  const handleToggleSculta = (checked: boolean) => {
    setInternalScultaEnabled(checked);
    scultaCoreGearApi.setScultaGearEnabled?.(checked);
    onToggleSculta?.(checked);
  };

  const handleRetryForge = () => {
    clearScultaGearCache();
    scultaCoreGearApi.setScultaGearEnabled?.(true);
    if (onToggleSculta) {
      onToggleSculta(true);
    } else {
      onChangeGear({}, 'Re-forge Sculta PBR gear');
    }
  };

  const scultaVersion = (scultaStatus?.version ?? '0.5.1').replace(/^v/i, '');
  const scultaSubtitle = `Gloves, boots, armor & weapons forged as watertight PBR GLBs via Sculta v${scultaVersion}`;
  const isForgingActive = Boolean(scultaStatus?.available) && scultaEnabled;
  const forgePct =
    forgeProgress.total > 0
      ? Math.min(100, Math.round(((forgeProgress.completed + forgeProgress.failed) / forgeProgress.total) * 100))
      : 0;

  const g = spec.gear;
  const activeDef = SLOT_DEFINITIONS.find((s) => s.key === selectedSlot) ?? SLOT_DEFINITIONS[0];

  const getCurrentLabel = (key: SlotKey): string => {
    const def = SLOT_DEFINITIONS.find((d) => d.key === key);
    const val = String(g[key]);
    return def?.options.find((o) => o.value === val)?.label ?? val;
  };

  return (
    <div className="flex flex-col gap-2">
      {/* Sculta Forged Armor Status Strip */}
      <Card
        className={cn(
          'transition-colors',
          isForgingActive ? 'border-amber-500/40 bg-amber-500/[0.04]' : 'border-border/80'
        )}
        title={scultaSubtitle}
      >
        <CardContent className="flex flex-col gap-1.5 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Hammer
                className={cn(
                  'h-3 w-3 shrink-0',
                  isForgingActive ? 'text-amber-400' : 'text-muted-foreground'
                )}
              />
              <span className="truncate text-[11px] font-semibold text-foreground">
                Sculta Forged Armor
              </span>
            </div>
            <Switch
              id="gear-sculta-forging-switch"
              checked={scultaEnabled}
              onCheckedChange={handleToggleSculta}
              aria-label="Toggle Sculta CSG Armor Forging"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <Badge
              variant={
                scultaStatus === null
                  ? 'secondary'
                  : isForgingActive
                    ? 'success'
                    : scultaStatus.available
                      ? 'warning'
                      : 'secondary'
              }
              className="max-w-full truncate"
            >
              {scultaStatus === null
                ? 'Checking Sculta...'
                : isForgingActive
                  ? `Sculta ${forgeProgress.version} Forging Active`
                  : scultaStatus.available
                    ? 'Procedural Fallback (Paused)'
                    : 'Sculta Offline · Procedural'}
            </Badge>
            <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
              v{scultaVersion}
            </span>
          </div>

          {/* Live Sculta Forging Progress Telemetry */}
          {isForgingActive && forgeProgress.total > 0 && (
            <div className="flex flex-col gap-1 rounded-md border border-border/60 bg-background/55 px-2 py-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium">
                  {forgeProgress.active > 0 ? (
                    <>
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-400" />
                      <span className="truncate text-amber-200">
                        Forging {forgeProgress.completed}/{forgeProgress.total} Sculta {forgeProgress.version} pieces…
                      </span>
                    </>
                  ) : forgeProgress.failed > 0 ? (
                    <>
                      <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                      <span className="truncate text-amber-300">
                        {forgeProgress.completed}/{forgeProgress.total} forged ({forgeProgress.failed} fallback)
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                      <span className="truncate text-emerald-300">
                        {forgeProgress.completed}/{forgeProgress.total} Sculta {forgeProgress.version} PBR Live
                      </span>
                    </>
                  )}
                </div>

                {forgeProgress.active === 0 && (
                  <Button
                    type="button"
                    variant={forgeProgress.failed > 0 ? 'active' : 'ghost'}
                    size="xs"
                    className="h-5 shrink-0 gap-1 px-1.5 text-[9.5px]"
                    onClick={handleRetryForge}
                    title="Clear local gear GLB cache and re-forge equipped pieces"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>{forgeProgress.failed > 0 ? 'Retry Forge' : 'Re-forge'}</span>
                  </Button>
                )}
              </div>

              {forgeProgress.active > 0 && (
                <>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-200"
                      style={{ width: `${Math.max(8, forgePct)}%` }}
                    />
                  </div>
                  {forgeProgress.lastSlotItem && (
                    <span className="truncate text-[9px] text-muted-foreground">
                      Active recipe: {forgeProgress.lastSlotItem}
                    </span>
                  )}
                </>
              )}
            </div>
          )}

          <p className="text-[10px] leading-snug text-muted-foreground">
            {scultaSubtitle}
          </p>
        </CardContent>
      </Card>

      {/* Standard Gear Kits */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span>Standard Game Gear Kits</span>
            <Shield className="h-3 w-3 shrink-0 text-sky-400" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-1.5">
            {GEAR_LOADOUT_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                variant="outline"
                size="xs"
                className="w-full min-w-0 justify-start"
                title={preset.description}
                onClick={() => onChangeGear(preset.gear, `Equip Kit: ${preset.name}`, getAutoHandPose(preset.gear.mainHand))}
              >
                <span className="truncate">{preset.name}</span>
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Interactive 2x5 Equipment Slot Paper-Doll Grid (Zero raw select clutter) */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span>Equipment Paper-Doll (10 Slots)</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground">
              <Shirt className="h-3 w-3" />
              <Backpack className="h-3 w-3" />
              <Swords className="h-3 w-3" />
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-1.5">
            {SLOT_DEFINITIONS.map((slot) => {
              const isSelected = selectedSlot === slot.key;
              const currentVal = String(g[slot.key]);
              const equipped = currentVal !== 'none' && currentVal !== 'barefoot';
              return (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => setSelectedSlot(slot.key)}
                  className={cn(
                    'flex min-w-0 flex-col items-start gap-0.5 rounded-md border px-2 py-1.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                    isSelected
                      ? 'border-sky-400/70 bg-sky-500/12 ring-1 ring-sky-400/30'
                      : 'border-border/70 bg-background/50 hover:border-border hover:bg-accent/50'
                  )}
                >
                  <span className="w-full truncate text-[9.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {slot.label}
                  </span>
                  <span
                    className={cn(
                      'w-full truncate text-[11px] font-medium',
                      equipped ? 'text-sky-300' : 'text-muted-foreground/80'
                    )}
                  >
                    {getCurrentLabel(slot.key)}
                  </span>
                </button>
              );
            })}
          </div>

          <Separator />

          {/* Inline Context-Sensitive Visual Option Picker for the Selected Slot */}
          <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/45 p-2">
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate text-[10.5px] font-semibold uppercase tracking-wider text-foreground/90">
                Select {activeDef.label}
              </span>
              <Badge variant="info">{activeDef.options.length} options</Badge>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {activeDef.options.map((opt) => {
                const active = String(g[activeDef.key]) === opt.value;
                return (
                  <Button
                    key={opt.value}
                    variant={active ? 'active' : 'outline'}
                    size="xs"
                    className="w-full min-w-0 justify-between px-1.5"
                    onClick={() => {
                      const patch: Partial<GearSlots> = {
                        [activeDef.key]: opt.value,
                        ...(activeDef.key === 'back' ? { cape: opt.value === 'cape' } : {})
                      };
                      onChangeGear(
                        patch,
                        `${activeDef.label}: ${opt.label}`,
                        activeDef.key === 'mainHand' ? getAutoHandPose(opt.value) : undefined
                      );
                    }}
                  >
                    <span className="truncate">{opt.label}</span>
                    {opt.tag && (
                      <Badge variant={active ? 'info' : 'secondary'} className="shrink-0 px-1 py-0 text-[9px]">
                        {opt.tag}
                      </Badge>
                    )}
                  </Button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Material & Trim Colors */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span>Material &amp; Trim Palette</span>
            <Palette className="h-3 w-3 shrink-0 text-muted-foreground" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-1.5">
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="gear-color-primary">Primary</Label>
              <div className="flex items-center rounded-md border border-input bg-background/80 p-0.5">
                <input
                  id="gear-color-primary"
                  type="color"
                  value={g.primaryColor}
                  onChange={(e) => onChangeGear({ primaryColor: e.target.value }, 'Primary color')}
                  className="h-6 w-full cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="gear-color-accent">Trim</Label>
              <div className="flex items-center rounded-md border border-input bg-background/80 p-0.5">
                <input
                  id="gear-color-accent"
                  type="color"
                  value={g.accentColor}
                  onChange={(e) => onChangeGear({ accentColor: e.target.value }, 'Accent color')}
                  className="h-6 w-full cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="gear-color-metal">Metal</Label>
              <div className="flex items-center rounded-md border border-input bg-background/80 p-0.5">
                <input
                  id="gear-color-metal"
                  type="color"
                  value={g.metalColor}
                  onChange={(e) => onChangeGear({ metalColor: e.target.value }, 'Metal color')}
                  className="h-6 w-full cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
