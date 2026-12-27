import React, { useState } from 'react';
import { Backpack, Palette, Shield, Shirt, Swords } from 'lucide-react';
import type { AssetSpec, GearSlots, HandPoseId } from '@modelscaper/schema';
import { GEAR_LOADOUT_PRESETS } from '@modelscaper/core';

interface GearWardrobePanelProps {
  spec: AssetSpec;
  onChangeGear: (patch: Partial<GearSlots>, reason: string, autoHandPose?: HandPoseId) => void;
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

export const GearWardrobePanel: React.FC<GearWardrobePanelProps> = ({ spec, onChangeGear }) => {
  const [selectedSlot, setSelectedSlot] = useState<SlotKey>('back');
  const g = spec.gear;
  const activeDef = SLOT_DEFINITIONS.find((s) => s.key === selectedSlot) ?? SLOT_DEFINITIONS[0];

  const getCurrentLabel = (key: SlotKey): string => {
    const def = SLOT_DEFINITIONS.find((d) => d.key === key);
    const val = String(g[key]);
    return def?.options.find((o) => o.value === val)?.label ?? val;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Standard Gear Kits */}
      <div className="ms-section">
        <div className="ms-section-title">
          <span>Standard Game Gear Kits</span>
          <Shield size={13} color="#38bdf8" />
        </div>
        <div className="ms-grid-2">
          {GEAR_LOADOUT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className="ms-btn ms-btn-sm"
              title={preset.description}
              onClick={() => onChangeGear(preset.gear, `Equip Kit: ${preset.name}`, getAutoHandPose(preset.gear.mainHand))}
              style={{ justifyContent: 'flex-start' }}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive 2x5 Equipment Slot Paper-Doll Grid (Zero raw select clutter) */}
      <div className="ms-section">
        <div className="ms-section-title">
          <span>Equipment Paper-Doll (10 Slots)</span>
          <span style={{ display: 'inline-flex', gap: 4 }}>
            <Shirt size={12} />
            <Backpack size={12} />
            <Swords size={12} />
          </span>
        </div>

        <div className="ms-grid-2">
          {SLOT_DEFINITIONS.map((slot) => {
            const isSelected = selectedSlot === slot.key;
            const currentVal = String(g[slot.key]);
            const equipped = currentVal !== 'none' && currentVal !== 'barefoot';
            return (
              <button
                key={slot.key}
                type="button"
                onClick={() => setSelectedSlot(slot.key)}
                className={`ms-slot-card ${isSelected ? 'selected' : ''}`}
              >
                <span className="ms-slot-label">{slot.label}</span>
                <span className={`ms-slot-val ${equipped ? 'equipped' : ''}`}>{getCurrentLabel(slot.key)}</span>
              </button>
            );
          })}
        </div>

        {/* Inline Context-Sensitive Visual Option Picker for the Selected Slot */}
        <div className="ms-slot-picker">
          <div className="ms-section-title" style={{ marginBottom: 4 }}>
            <span>Select {activeDef.label}</span>
            <span className="ms-badge cyan">{activeDef.options.length} options</span>
          </div>
          <div className="ms-grid-2">
            {activeDef.options.map((opt) => {
              const active = String(g[activeDef.key]) === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  className={`ms-btn ms-btn-sm ${active ? 'active' : ''}`}
                  style={{ justifyContent: 'space-between' }}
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
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{opt.label}</span>
                  {opt.tag && <span className="ms-badge">{opt.tag}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Material & Trim Colors */}
      <div className="ms-section">
        <div className="ms-section-title">
          <span>Material &amp; Trim Palette</span>
          <Palette size={13} />
        </div>
        <div className="ms-grid-3">
          <div className="ms-field">
            <label>Primary</label>
            <input
              type="color"
              value={g.primaryColor}
              onChange={(e) => onChangeGear({ primaryColor: e.target.value }, 'Primary color')}
              style={{ width: '100%', height: 28, background: 'transparent', border: '1px solid #334873', borderRadius: 6, cursor: 'pointer' }}
            />
          </div>
          <div className="ms-field">
            <label>Trim</label>
            <input
              type="color"
              value={g.accentColor}
              onChange={(e) => onChangeGear({ accentColor: e.target.value }, 'Accent color')}
              style={{ width: '100%', height: 28, background: 'transparent', border: '1px solid #334873', borderRadius: 6, cursor: 'pointer' }}
            />
          </div>
          <div className="ms-field">
            <label>Metal</label>
            <input
              type="color"
              value={g.metalColor}
              onChange={(e) => onChangeGear({ metalColor: e.target.value }, 'Metal color')}
              style={{ width: '100%', height: 28, background: 'transparent', border: '1px solid #334873', borderRadius: 6, cursor: 'pointer' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
