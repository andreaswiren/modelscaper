import React from 'react';
import { Backpack, Palette, Shield, Shirt, Swords } from 'lucide-react';
import type { AssetSpec, GearSlots, HandPoseId } from '@modelscaper/schema';
import { GEAR_LOADOUT_PRESETS } from '@modelscaper/core';

interface GearWardrobePanelProps {
  spec: AssetSpec;
  onChangeGear: (patch: Partial<GearSlots>, reason: string, autoHandPose?: HandPoseId) => void;
}

export const GearWardrobePanel: React.FC<GearWardrobePanelProps> = ({ spec, onChangeGear }) => {
  const g = spec.gear;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="ms-section">
        <div className="ms-section-title">
          <span>One-Click Gear Loadouts</span>
          <Shield size={13} color="#38bdf8" />
        </div>
        <div style={{ fontSize: 11, color: '#94a3b8' }}>
          Equips armor, clothes, backpack, gloves, belt, shoes &amp; weapons on both procedural rigs and Tripo3D GLB humans.
        </div>
        <div className="ms-grid-2">
          {GEAR_LOADOUT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className="ms-btn ms-btn-sm"
              title={preset.description}
              onClick={() => {
                const mh = preset.gear.mainHand;
                const autoPose: HandPoseId =
                  mh === 'sword' || mh === 'battle_axe' || mh === 'war_hammer'
                    ? 'sword_grip'
                    : mh === 'greatsword'
                      ? 'two_hand_grip'
                      : mh === 'bow'
                        ? 'bow_grip'
                        : mh === 'staff'
                          ? 'staff_grip'
                          : 'relaxed';
                onChangeGear(preset.gear, `Equip Loadout: ${preset.name}`, autoPose);
              }}
              style={{ justifyContent: 'flex-start' }}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      <div className="ms-section">
        <div className="ms-section-title">
          <span>Armor &amp; Clothing Slots</span>
          <Shirt size={13} />
        </div>
        <div className="ms-grid-2">
          <div className="ms-field">
            <label>Headgear</label>
            <select
              className="ms-select"
              value={g.head}
              onChange={(e) => onChangeGear({ head: e.target.value as GearSlots['head'] }, `Headgear: ${e.target.value}`)}
            >
              <option value="none">None (Hair)</option>
              <option value="helm">Steel Knight Helm</option>
              <option value="horned_helm">Nordic Horned Helm</option>
              <option value="hood">Ranger Hood</option>
              <option value="wizard_hat">Wizard Hat</option>
              <option value="visor">Cyber Visor</option>
              <option value="crown">Royal Crown</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Shoulders / Pauldrons</label>
            <select
              className="ms-select"
              value={g.shoulders}
              onChange={(e) =>
                onChangeGear({ shoulders: e.target.value as GearSlots['shoulders'] }, `Shoulders: ${e.target.value}`)
              }
            >
              <option value="none">None</option>
              <option value="steel_pauldrons">Steel Pauldrons</option>
              <option value="spiked_pauldrons">Spiked Pauldrons</option>
              <option value="leather_mantle">Leather Mantle</option>
              <option value="cyber_pads">Cyber Shoulder Pads</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Torso / Armor &amp; Clothes</label>
            <select
              className="ms-select"
              value={g.torso}
              onChange={(e) => onChangeGear({ torso: e.target.value as GearSlots['torso'] }, `Torso: ${e.target.value}`)}
            >
              <option value="none">Unarmored Base</option>
              <option value="tunic">Adventurer Tunic</option>
              <option value="cuirass">Steel Plate Cuirass</option>
              <option value="ranger_coat">Leather Ranger Coat</option>
              <option value="mage_robe">Arcane Mage Robe</option>
              <option value="chainmail">Chainmail Hauberk</option>
              <option value="exo_vest">Cyber Exo-Vest</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Belt / Waist</label>
            <select
              className="ms-select"
              value={g.belt}
              onChange={(e) => onChangeGear({ belt: e.target.value as GearSlots['belt'] }, `Belt: ${e.target.value}`)}
            >
              <option value="none">None</option>
              <option value="utility_belt">Utility Belt &amp; Pouches</option>
              <option value="knight_belt">Knight Belt &amp; Tassets</option>
              <option value="ammo_belt">Tactical Ammo Belt</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Gloves / Gauntlets</label>
            <select
              className="ms-select"
              value={g.gloves}
              onChange={(e) => onChangeGear({ gloves: e.target.value as GearSlots['gloves'] }, `Gloves: ${e.target.value}`)}
            >
              <option value="none">Bare Hands</option>
              <option value="leather_gloves">Leather Gloves &amp; Bracers</option>
              <option value="steel_gauntlets">Steel Plate Gauntlets</option>
              <option value="cyber_gloves">Cyber Power Gloves</option>
              <option value="mage_wraps">Arcane Hand Wraps</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Legs / Pants</label>
            <select
              className="ms-select"
              value={g.legs}
              onChange={(e) => onChangeGear({ legs: e.target.value as GearSlots['legs'] }, `Legs: ${e.target.value}`)}
            >
              <option value="trousers">Cloth Trousers</option>
              <option value="leather_leggings">Leather Leggings</option>
              <option value="plate_greaves">Steel Plate Greaves</option>
              <option value="cargo_pants">Tactical Cargo Pants</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Shoes / Footwear</label>
            <select
              className="ms-select"
              value={g.footwear}
              onChange={(e) =>
                onChangeGear({ footwear: e.target.value as GearSlots['footwear'] }, `Footwear: ${e.target.value}`)
              }
            >
              <option value="boots">Leather Boots</option>
              <option value="sabatons">Steel Sabatons</option>
              <option value="fur_boots">Fur-Lined Boots</option>
              <option value="cyber_boots">Cyber Boots</option>
              <option value="barefoot">Barefoot (5 Toes)</option>
            </select>
          </div>

          <div className="ms-field">
            <label>
              <span>Back / Backpack</span>
              <Backpack size={11} />
            </label>
            <select
              className="ms-select"
              value={g.back}
              onChange={(e) =>
                onChangeGear(
                  { back: e.target.value as GearSlots['back'], cape: e.target.value === 'cape' },
                  `Back Slot: ${e.target.value}`
                )
              }
            >
              <option value="none">None</option>
              <option value="backpack">Adventurer Backpack + Roll</option>
              <option value="bedroll_pack">Traveler Bedroll Pack</option>
              <option value="quiver">Arrow Quiver</option>
              <option value="cape">Flowing Cape</option>
              <option value="jetpack">Sci-Fi Thruster Jetpack</option>
            </select>
          </div>
        </div>
      </div>

      <div className="ms-section">
        <div className="ms-section-title">
          <span>Weapons &amp; Off-Hand</span>
          <Swords size={13} color="#f59e0b" />
        </div>
        <div className="ms-grid-2">
          <div className="ms-field">
            <label>Main Hand</label>
            <select
              className="ms-select"
              value={g.mainHand}
              onChange={(e) => {
                const mh = e.target.value as GearSlots['mainHand'];
                const autoPose: HandPoseId =
                  mh === 'sword' || mh === 'battle_axe' || mh === 'war_hammer' || mh === 'dagger'
                    ? 'sword_grip'
                    : mh === 'greatsword'
                      ? 'two_hand_grip'
                      : mh === 'bow'
                        ? 'bow_grip'
                        : mh === 'staff'
                          ? 'staff_grip'
                          : 'relaxed';
                onChangeGear({ mainHand: mh }, `Main Hand: ${mh}`, autoPose);
              }}
            >
              <option value="none">Unarmed</option>
              <option value="sword">1H Longsword</option>
              <option value="greatsword">2H Greatsword</option>
              <option value="battle_axe">Battle Axe</option>
              <option value="war_hammer">War Hammer</option>
              <option value="dagger">Curved Dagger</option>
              <option value="bow">Longbow &amp; Arrow</option>
              <option value="rifle">Tactical Rifle</option>
              <option value="staff">Arcane Staff</option>
            </select>
          </div>

          <div className="ms-field">
            <label>Off Hand</label>
            <select
              className="ms-select"
              value={g.offHand}
              onChange={(e) => onChangeGear({ offHand: e.target.value as GearSlots['offHand'] }, `Off Hand: ${e.target.value}`)}
            >
              <option value="none">None</option>
              <option value="shield">Kite Shield</option>
              <option value="buckler">Round Buckler</option>
              <option value="torch">Lit Torch</option>
              <option value="off_dagger">Off-Hand Dagger</option>
              <option value="spellbook">Arcane Spellbook</option>
            </select>
          </div>
        </div>
      </div>

      <div className="ms-section">
        <div className="ms-section-title">
          <span>Material &amp; Trim Colors</span>
          <Palette size={13} />
        </div>
        <div className="ms-grid-3">
          <div className="ms-field">
            <label>Cloth / Primary</label>
            <input
              type="color"
              value={g.primaryColor}
              onChange={(e) => onChangeGear({ primaryColor: e.target.value }, 'Update primary gear color')}
              style={{ width: '100%', height: 28, background: 'transparent', border: '1px solid #334873', borderRadius: 6, cursor: 'pointer' }}
            />
          </div>
          <div className="ms-field">
            <label>Trim / Accent</label>
            <input
              type="color"
              value={g.accentColor}
              onChange={(e) => onChangeGear({ accentColor: e.target.value }, 'Update accent gear color')}
              style={{ width: '100%', height: 28, background: 'transparent', border: '1px solid #334873', borderRadius: 6, cursor: 'pointer' }}
            />
          </div>
          <div className="ms-field">
            <label>Armor Metal</label>
            <input
              type="color"
              value={g.metalColor}
              onChange={(e) => onChangeGear({ metalColor: e.target.value }, 'Update armor metal color')}
              style={{ width: '100%', height: 28, background: 'transparent', border: '1px solid #334873', borderRadius: 6, cursor: 'pointer' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
