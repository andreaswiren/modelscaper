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
  'get_skill'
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
  } else if (lower.includes('tree')) {
    applyCategory('tree', 'Seeded Oak Tree');
  } else if (lower.includes('grass')) {
    applyCategory('grass_field', 'Reactive Meadow Grass');
  } else if (lower.includes('house')) {
    applyCategory('house', 'Timber Cottage');
  } else if (lower.includes('cart')) {
    applyCategory('cart', 'Rolling Wooden Cart');
  } else if (lower.includes('door')) {
    applyCategory('door', 'Hinged Oak Door');
  } else if (lower.includes('stone') || lower.includes('rock')) {
    applyCategory('stone', 'Mossy Boulder');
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
