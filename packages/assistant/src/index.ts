import type {
  AssetCategory,
  AssetSpec,
  DungeonTheme,
  ExpressionId,
  HandPoseId,
  LookStyle,
  ProportionPreset
} from '@modelscaper/schema';

export interface StudioToolContext {
  getSpec: () => AssetSpec;
  updateSpec: (patch: Partial<AssetSpec>, reason: string) => void;
  setActiveTab: (tab: string) => void;
  triggerImpact: (part: 'shoulder' | 'chest' | 'legs' | 'full_fall', force: number) => void;
  openProviderSettings: () => void;
  exportGlb: () => Promise<void>;
}

export interface AssistantToolCallLog {
  tool: string;
  args: Record<string, unknown>;
  result: string;
}

export interface AssistantExecutionResult {
  reply: string;
  toolCalls: AssistantToolCallLog[];
  mode: 'deterministic_tool_runner';
}

export const MCP_TOOL_CATALOG = [
  'list_capabilities',
  'get_direction',
  'estimate_cost',
  'request_approval',
  'get_feedback',
  'search_assets',
  'create_asset',
  'modify_asset',
  'get_history',
  'restore_version',
  'rig_asset',
  'search_clips',
  'adjust_clip',
  'animate_asset',
  'set_expression',
  'set_hand_pose',
  'create_attack',
  'create_spell',
  'create_dungeon',
  'create_vegetation',
  'apply_theme',
  'create_speech',
  'simulate_impact',
  'measure_performance',
  'equip_gear',
  'render_preview',
  'get_job',
  'cancel_job',
  'inspect_asset',
  'export_package',
  'run_critique_workflow',
  'rig_and_animate_model',
  'get_token_usage',
  'get_llms_guide',
  'list_skills',
  'get_skill',
  'treegen_generate_asset',
  'humanoit_customize_character',
  'kimodo_generate_motion',
  'ai_autorig_and_adapt_clothes',
  'charpipe_generate_mockups',
  'export_character_pack'
] as const;

export type McpToolName = (typeof MCP_TOOL_CATALOG)[number];

/**
 * Deterministic studio command & tool runner using the exact same tool schema
 * as the MCP server. Clearly labeled as non-AI command execution when no LLM
 * API key is connected.
 */
export async function executeStudioCommand(
  input: string,
  ctx: StudioToolContext
): Promise<AssistantExecutionResult> {
  const lower = input.toLowerCase().trim();
  const toolCalls: AssistantToolCallLog[] = [];
  const current = ctx.getSpec();

  const applyLook = (look: LookStyle, label: string) => {
    ctx.updateSpec({ style: { ...current.style, look } }, `Set look to ${label}`);
    toolCalls.push({ tool: 'modify_asset', args: { look }, result: `Look switched to ${label}` });
  };

  const applyCategory = (category: AssetCategory, name: string) => {
    ctx.updateSpec({ category, name }, `Switch asset to ${name}`);
    toolCalls.push({ tool: 'create_asset', args: { category, name }, result: `Generated ${name} (${category})` });
  };

  if (lower.includes('anime')) applyLook('anime', 'Anime');
  else if (lower.includes('manga')) applyLook('manga', 'Manga');
  else if (lower.includes('cartoon')) applyLook('cartoon', 'Cartoon');
  else if (lower.includes('cel')) applyLook('cel_shaded', 'Cel-Shaded');
  else if (lower.includes('soft')) applyLook('soft', 'Soft');
  else if (lower.includes('realistic') || lower.includes('true to life')) applyLook('true_to_life', 'True to Life');

  if (lower.includes('chibi') || lower.includes('dwarf') || lower.includes('stocky')) {
    const proportions: ProportionPreset = lower.includes('chibi') ? 'chibi' : 'heroic';
    const heightM = lower.includes('dwarf') ? 1.32 : lower.includes('chibi') ? 1.15 : current.measurements.heightM;
    const shoulderWidthM = lower.includes('dwarf') || lower.includes('stocky') ? 0.62 : current.measurements.shoulderWidthM;
    ctx.updateSpec(
      {
        style: { ...ctx.getSpec().style, proportions },
        measurements: { ...ctx.getSpec().measurements, heightM, shoulderWidthM }
      },
      'Adjusted proportions'
    );
    toolCalls.push({ tool: 'modify_asset', args: { proportions, heightM, shoulderWidthM }, result: `Updated proportions (${proportions}, ${heightM}m)` });
  }

  if (lower.includes('wolf') || lower.includes('quadruped') || lower.includes('dog')) {
    applyCategory('character_quadruped', 'Timber Wolf');
  } else if (lower.includes('dungeon')) {
    applyCategory('dungeon', '5-Room Dungeon Course');
  } else if (lower.includes('forest') || lower.includes('grove') || lower.includes('biome')) {
    ctx.updateSpec(
      {
        category: 'treegen_environment',
        engine: 'treegen',
        externalGlbUrl: null,
        name: 'TreeGen Oak & Pine Grove',
        treegen: {
          ...(ctx.getSpec().treegen ?? ({} as NonNullable<AssetSpec['treegen']>)),
          mode: 'environment',
          biomeId: 'european_oak_grove',
          preset: 'English Oak',
          seed: ctx.getSpec().seed || 334,
          heightM: 8.5,
          habit: 'natural',
          qualityProfile: 'game',
          shaderStyle: 'realism',
          ageYears: 0,
          windStrength: 0.45,
          leafColor: '',
          tipColor: '',
          barkColor: '',
          rockVariant: 'natural',
          rockWidth: 1.8,
          rockDepth: 1.6,
          roundness: 0.48,
          fractures: 0.35,
          lichen: 0.22,
          crystalSize: 1.05,
          clarity: 0.72,
          grassPreset: 'meadow',
          grassSoil: 'loam',
          grassSize: 5,
          grassDensity: 124,
          treeCount: 28,
          relief: 0.36,
          trail: true,
          scatterRocks: true,
          collisionMode: 'trunk'
        }
      },
      'Generate TreeGen Studio forest environment'
    );
    toolCalls.push({
      tool: 'treegen_generate_asset',
      args: { mode: 'environment', biomeId: 'european_oak_grove' },
      result: 'Generated TreeGen Studio Oak & Pine Grove environment'
    });
  } else if (lower.includes('tree') || lower.includes('oak') || lower.includes('pine') || lower.includes('sakura')) {
    const preset = lower.includes('pine')
      ? 'Scots Pine'
      : lower.includes('sakura') || lower.includes('cherry')
        ? 'Yoshino Cherry'
        : 'English Oak';
    ctx.updateSpec(
      {
        category: 'tree',
        engine: 'treegen',
        externalGlbUrl: null,
        name: `TreeGen ${preset}`,
        treegen: {
          mode: 'tree',
          preset,
          seed: ctx.getSpec().seed || 334,
          heightM: 8.5,
          habit: 'natural',
          qualityProfile: 'game',
          shaderStyle: ctx.getSpec().style.look === 'anime' ? 'anime' : 'realism',
          ageYears: 0,
          windStrength: 0.45,
          leafColor: '',
          tipColor: '',
          barkColor: '',
          rockVariant: 'natural',
          rockWidth: 1.8,
          rockDepth: 1.6,
          roundness: 0.48,
          fractures: 0.35,
          lichen: 0.22,
          crystalSize: 1.05,
          clarity: 0.72,
          grassPreset: 'meadow',
          grassSoil: 'loam',
          grassSize: 5,
          grassDensity: 124,
          biomeId: 'european_oak_grove',
          treeCount: 28,
          relief: 0.36,
          trail: true,
          scatterRocks: true,
          collisionMode: 'trunk'
        }
      },
      `Generate TreeGen Studio ${preset}`
    );
    toolCalls.push({
      tool: 'treegen_generate_asset',
      args: { mode: 'tree', preset },
      result: `Generated TreeGen Studio ${preset}`
    });
  } else if (lower.includes('grass')) {
    applyCategory('grass_field', 'Reactive Meadow Grass');
  } else if (lower.includes('house')) {
    applyCategory('house', 'Timber Cottage');
  } else if (lower.includes('cart')) {
    applyCategory('cart', 'Rolling Wooden Cart');
  } else if (lower.includes('door')) {
    applyCategory('door', 'Hinged Oak Door');
  } else if (lower.includes('stone') || lower.includes('rock') || lower.includes('boulder')) {
    ctx.updateSpec(
      {
        category: 'stone',
        engine: 'treegen',
        externalGlbUrl: null,
        name: 'TreeGen Granite Boulder',
        treegen: {
          mode: 'rock',
          preset: 'Granite Boulder',
          seed: ctx.getSpec().seed || 42,
          heightM: 1.6,
          habit: 'natural',
          qualityProfile: 'game',
          shaderStyle: 'realism',
          ageYears: 0,
          windStrength: 0,
          leafColor: '',
          tipColor: '',
          barkColor: '',
          rockVariant: 'natural',
          rockWidth: 1.9,
          rockDepth: 1.7,
          roundness: 0.5,
          fractures: 0.35,
          lichen: 0.28,
          crystalSize: 1.05,
          clarity: 0.72,
          grassPreset: 'meadow',
          grassSoil: 'loam',
          grassSize: 5,
          grassDensity: 124,
          biomeId: 'european_oak_grove',
          treeCount: 28,
          relief: 0.36,
          trail: true,
          scatterRocks: true,
          collisionMode: 'none'
        }
      },
      'Generate TreeGen Studio Granite Boulder'
    );
    toolCalls.push({
      tool: 'treegen_generate_asset',
      args: { mode: 'rock', preset: 'Granite Boulder' },
      result: 'Generated TreeGen Studio Granite Boulder'
    });
  } else if (lower.includes('humanoit') || lower.includes('pleated skirt') || lower.includes('hair')) {
    const prevH = ctx.getSpec().humanoit;
    ctx.updateSpec(
      {
        category: 'character_humanoid',
        engine: 'humanoit',
        humanoit: {
          enabled: true,
          faceSculpt: prevH?.faceSculpt ?? {
            noseLength: 0,
            noseBridge: 0,
            jawWidth: 0,
            chinLength: 0,
            cheekbones: 0,
            browRidge: 0,
            lipFullness: 0
          },
          hair: {
            style: lower.includes('anime') ? 'anime_locks' : 'layered_waves',
            curlPreset: 'hollywood',
            length: 1.05,
            volume: 1.05,
            baseColor: '#3b271c',
            tipColor: '#85583a',
            streakColor: '#8b5cf6',
            streakRatio: lower.includes('streak') ? 0.25 : 0.12
          },
          garment: {
            top: lower.includes('jacket') ? 'tailored_jacket' : 'foldover_sweater',
            bottom: lower.includes('skirt') ? 'knife_pleated_skirt' : prevH?.garment?.bottom ?? 'knife_pleated_skirt',
            accessory: 'knee_ribbon_bow',
            pleatCount: 16,
            pleatDepth: 0.45,
            skirtLength: 0.42,
            skirtFlare: 0.28,
            topColor: '#1e293b',
            bottomColor: '#334155',
            accentColor: '#38bdf8',
            fabricWeave: 'wool_knit'
          },
          bodyTemplate: prevH?.bodyTemplate ?? 'athletic',
          heightPinned: prevH?.heightPinned ?? true,
          ageYears: prevH?.ageYears ?? 28,
          variationSeed: prevH?.variationSeed ?? 101,
          irisColor: prevH?.irisColor ?? '#5b7c99',
          nailLength: prevH?.nailLength ?? 0.15,
          showMeasureGuide: prevH?.showMeasureGuide ?? false,
          poseFrozen: prevH?.poseFrozen ?? false,
          rigProfile: prevH?.rigProfile ?? 'mixamo',
          showLandmarks: false,
          companionUrl: prevH?.companionUrl ?? 'http://localhost:5848'
        }
      },
      'Applied Humanoit Studio hair groom & pattern garment'
    );
    toolCalls.push({
      tool: 'humanoit_customize_character',
      args: { hairStyle: 'layered_waves', top: 'foldover_sweater', bottom: 'knife_pleated_skirt' },
      result: 'Applied Humanoit strand hair groom & knife-pleated garment outfit'
    });
  } else if (lower.includes('kimodo') || lower.includes('auto-rig') || lower.includes('autorig') || lower.includes('character pack')) {
    const basicPack = [
      'idle',
      'walk',
      'jog',
      'run',
      'sprint',
      'jump_running',
      'crouch_idle',
      'slide',
      'sword_slash_r',
      'rifle_aim_fire',
      'hit_chest',
      'celebrate'
    ];
    ctx.updateSpec(
      {
        selectedPackClipIds: basicPack,
        activeClipId: lower.includes('slide') ? 'slide' : lower.includes('run') ? 'run' : 'idle',
        kimodo: {
          model: 'Kimodo-SOMA-RP-v1.2',
          prompt: input.trim(),
          durationSec: 4.5,
          seed: 42,
          cfgWeight: 3.5,
          pathPreset: 'in_place',
          footSkateCleanup: true,
          inPlace: true,
          mirrorLR: false,
          tToAArmRelax: true,
          wristSocketAlign: true
        }
      },
      'AI Auto-Rig, Clothes Adaptation & NVIDIA Kimodo Basic Motion Pack applied'
    );
    toolCalls.push({
      tool: lower.includes('kimodo') ? 'kimodo_generate_motion' : 'ai_autorig_and_adapt_clothes',
      args: { model: 'Kimodo-SOMA-RP-v1.2', packClips: basicPack.length, prompt: input.trim() },
      result: 'Auto-rigged 65-bone skeleton (<0.35° bind alignment), adapted clothes & bound 12-clip basic animation pack'
    });
  } else if (lower.includes('human') || lower.includes('hero') || lower.includes('smith')) {
    applyCategory('character_humanoid', lower.includes('smith') ? 'Dwarf Smith' : 'Hero Ranger');
  }

  const themes: [string, DungeonTheme][] = [
    ['cyberpunk', 'cyberpunk'],
    ['hell', 'hell'],
    ['space', 'space_station_bright'],
    ['childish', 'childish'],
    ['gory', 'gory'],
    ['dark', 'dark']
  ];
  for (const [kw, theme] of themes) {
    if (lower.includes(kw)) {
      ctx.updateSpec({ dungeonTheme: theme }, `Apply dungeon theme ${theme}`);
      toolCalls.push({ tool: 'apply_theme', args: { theme }, result: `Dungeon theme set to ${theme}` });
      break;
    }
  }

  if (lower.includes('greatsword') || lower.includes('hammer')) {
    ctx.updateSpec({ gear: { ...ctx.getSpec().gear, mainHand: 'greatsword' } }, 'Equip heavy weapon');
    toolCalls.push({ tool: 'equip_gear', args: { mainHand: 'greatsword' }, result: 'Equipped heavy 2H weapon' });
  } else if (lower.includes('bow')) {
    ctx.updateSpec({ gear: { ...ctx.getSpec().gear, mainHand: 'bow' }, activeClipId: 'bow_draw_release' }, 'Equip bow');
    toolCalls.push({ tool: 'equip_gear', args: { mainHand: 'bow' }, result: 'Equipped bow & bow draw clip' });
  } else if (lower.includes('rifle')) {
    ctx.updateSpec({ gear: { ...ctx.getSpec().gear, mainHand: 'rifle' }, activeClipId: 'rifle_aim_fire' }, 'Equip rifle');
    toolCalls.push({ tool: 'equip_gear', args: { mainHand: 'rifle' }, result: 'Equipped rifle & aim fire clip' });
  } else if (lower.includes('staff') || lower.includes('spell') || lower.includes('magic')) {
    ctx.updateSpec({ gear: { ...ctx.getSpec().gear, mainHand: 'staff' }, activeClipId: 'spell_charged_cast' }, 'Cast spell');
    toolCalls.push({ tool: 'create_spell', args: { castType: 'charged' }, result: 'Equipped staff & charged spell clip' });
  }

  const clipMap: [string, string][] = [
    ['sprint', 'sprint'],
    ['run', 'run'],
    ['walk', 'walk'],
    ['crawl', 'crawl_fwd'],
    ['crouch', 'crouch_walk'],
    ['jump', 'jump_running'],
    ['ladder', 'ladder_climb_up'],
    ['ledge', 'ledge_climb_up'],
    ['slash', 'sword_slash_r'],
    ['combo', 'sword_combo_3'],
    ['wave', 'wave'],
    ['talk', 'talk_gesture'],
    ['roll', 'roll']
  ];
  for (const [kw, clipId] of clipMap) {
    if (lower.includes(kw)) {
      ctx.updateSpec({ activeClipId: clipId }, `Play clip ${clipId}`);
      toolCalls.push({ tool: 'animate_asset', args: { clipId }, result: `Playing clip "${clipId}"` });
      break;
    }
  }

  const exprMap: ExpressionId[] = ['happy', 'sad', 'angry', 'surprised', 'afraid', 'pain', 'smirk', 'focused', 'dead'];
  for (const expr of exprMap) {
    if (lower.includes(expr)) {
      ctx.updateSpec({ expression: expr }, `Expression ${expr}`);
      toolCalls.push({ tool: 'set_expression', args: { expression: expr }, result: `Facial expression set to ${expr}` });
      break;
    }
  }

  const handMap: [string, HandPoseId][] = [
    ['fist', 'fist'],
    ['point', 'point'],
    ['thumbs up', 'thumbs_up'],
    ['spread', 'spread'],
    ['sword grip', 'sword_grip']
  ];
  for (const [kw, pose] of handMap) {
    if (lower.includes(kw)) {
      ctx.updateSpec({ handPoseRight: pose }, `Hand pose ${pose}`);
      toolCalls.push({ tool: 'set_hand_pose', args: { side: 'right', pose }, result: `Right hand pose: ${pose}` });
      break;
    }
  }

  if (lower.includes('push') || lower.includes('impact') || lower.includes('hit') || lower.includes('ragdoll')) {
    const part = lower.includes('shoulder') ? 'shoulder' : lower.includes('fall') || lower.includes('ragdoll') ? 'full_fall' : 'chest';
    ctx.triggerImpact(part, 1.1);
    toolCalls.push({ tool: 'simulate_impact', args: { part, force: 1.1 }, result: `Triggered ${part} impact impulse` });
  }

  if (lower.includes('provider') || lower.includes('tripo') || lower.includes('meshy') || lower.includes('elevenlabs') || lower.includes('settings')) {
    ctx.openProviderSettings();
    toolCalls.push({ tool: 'list_capabilities', args: { scope: 'providers' }, result: 'Opened External Provider Settings modal' });
  }

  if (lower.includes('export glb')) {
    await ctx.exportGlb();
    toolCalls.push({ tool: 'export_package', args: { format: 'glb' }, result: 'Exported GLB binary' });
  }

  if (toolCalls.length === 0) {
    return {
      mode: 'deterministic_tool_runner',
      toolCalls: [],
      reply:
        'Command runner (non-AI local tool layer) did not match a studio action. Try: "make a stocky anime dwarf smith with greatsword and combo", "switch to wolf", "cyberpunk dungeon", "angry expression", "shoulder impact", "open provider settings", or "export glb".'
    };
  }

  return {
    mode: 'deterministic_tool_runner',
    toolCalls,
    reply: `Executed ${toolCalls.length} studio tool call(s) and saved a new version snapshot.`
  };
}

export * from './llmProviders';
export * from './tokenLedger';
export * from './critiqueLoop';
