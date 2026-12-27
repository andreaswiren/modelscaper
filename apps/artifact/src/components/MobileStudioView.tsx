import React, { useState } from 'react';
import {
  Box,
  ChevronDown,
  Download,
  Film,
  Gamepad2,
  Monitor,
  Pause,
  Play,
  Settings,
  ShieldCheck,
  Shirt,
  Sparkles,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type {
  AssetCategory,
  AssetSpec,
  ClipVariant,
  GearSlots,
  HandPoseId,
  PerformanceMetrics,
  QAReport
} from '@modelscaper/schema';
import { GEAR_LOADOUT_PRESETS, PHASE1_LOOKS } from '@modelscaper/core';
import { PHASE1_HUMANOID_CLIPS, PHASE1_QUADRUPED_CLIPS, type LipSyncTrack } from '@modelscaper/motion';
import {
  StudioViewport,
  type CameraPreset,
  type IkOverrides,
  type StudioViewportHandle,
  type ViewportOverlayState
} from './StudioViewport';
import { GearWardrobePanel } from './GearWardrobePanel';
import { TripoGenerateCard } from './TripoGenerateCard';

type MobileSheetTab = 'create' | 'gear' | 'style' | 'motion' | 'export';

interface MobileStudioViewProps {
  isSmallScreen: boolean;
  viewportRef: React.RefObject<StudioViewportHandle | null>;
  spec: AssetSpec;
  clipVariant: ClipVariant;
  overlays: ViewportOverlayState;
  ik: IkOverrides;
  playing: boolean;
  scrubTime: number | null;
  lipSyncTrack: LipSyncTrack;
  lipSyncPlaying: boolean;
  metrics: PerformanceMetrics;
  qaReport: QAReport;
  providersCount: number;
  statusBanner: string;
  onTimeUpdate: (t: number) => void;
  onMetricsUpdate: (m: PerformanceMetrics) => void;
  onCommitSpec: (patch: Partial<AssetSpec>, reason: string) => void;
  onUpdateOverlays: (updater: (prev: ViewportOverlayState) => ViewportOverlayState) => void;
  onTogglePlay: () => void;
  onOpenSettings: () => void;
  onExportGLB: () => void;
  onExportSTL: () => void;
  onSwitchToDesktop: () => void;
  onStatusMessage: (msg: string) => void;
}

const MOBILE_ASSETS: { id: AssetCategory; label: string }[] = [
  { id: 'character_humanoid', label: 'Humanoid' },
  { id: 'character_quadruped', label: 'Wolf' },
  { id: 'dungeon', label: 'Dungeon' },
  { id: 'tree', label: 'Tree' },
  { id: 'grass_field', label: 'Grass' },
  { id: 'weapon', label: 'Sword' },
  { id: 'house', label: 'House' },
  { id: 'cart', label: 'Cart' }
];

export const MobileStudioView: React.FC<MobileStudioViewProps> = ({
  isSmallScreen,
  viewportRef,
  spec,
  clipVariant,
  overlays,
  ik,
  playing,
  scrubTime,
  lipSyncTrack,
  lipSyncPlaying,
  metrics,
  qaReport,
  providersCount,
  statusBanner,
  onTimeUpdate,
  onMetricsUpdate,
  onCommitSpec,
  onUpdateOverlays,
  onTogglePlay,
  onOpenSettings,
  onExportGLB,
  onExportSTL,
  onSwitchToDesktop,
  onStatusMessage
}) => {
  const [activeSheet, setActiveSheet] = useState<MobileSheetTab | null>(null);

  const toggleTab = (tab: MobileSheetTab) => {
    setActiveSheet((prev) => (prev === tab ? null : tab));
  };

  const cam = (preset: CameraPreset) => viewportRef.current?.setCameraPreset(preset);
  const clips = spec.category === 'character_quadruped' ? PHASE1_QUADRUPED_CLIPS : PHASE1_HUMANOID_CLIPS;

  const content = (
    <div className={`ms-mobile-shell ${isSmallScreen ? '' : 'phone-frame'}`}>
      {/* COMPACT MOBILE TOP BAR */}
      <header className="ms-mobile-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <div className="ms-brand-badge" style={{ width: 24, height: 24 }}>
            <Box size={13} color="#fff" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13, lineHeight: 1.1 }}>ModelScaper</div>
            <div style={{ fontSize: 10.5, color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {spec.name} · {metrics.triangles.toLocaleString()} tris
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            className={`ms-btn ms-btn-sm ${overlays.playMode ? 'success' : ''}`}
            onClick={() =>
              onUpdateOverlays((o) => ({ ...o, playMode: !o.playMode, showDungeonAroundChar: !o.playMode }))
            }
            title="Touch Play Mode"
          >
            <Gamepad2 size={13} />
          </button>
          <button className="ms-btn ms-btn-sm" onClick={onOpenSettings} title="Providers & Settings">
            <Settings size={13} />
            <span className="ms-badge cyan">{providersCount}</span>
          </button>
          {!isSmallScreen && (
            <button className="ms-btn ms-btn-sm" onClick={onSwitchToDesktop} title="Switch to Desktop Studio">
              <Monitor size={13} />
            </button>
          )}
        </div>
      </header>

      {/* FULL-SCREEN TOUCH ORBIT 3D VIEWPORT */}
      <div className="ms-mobile-viewport">
        {/* Quick Loadout Chips across top */}
        <div className="ms-mobile-quick-strip">
          {GEAR_LOADOUT_PRESETS.slice(0, 5).map((preset) => (
            <button
              key={preset.id}
              className="ms-btn ms-btn-sm"
              style={{ whiteSpace: 'nowrap', background: 'rgba(13,19,34,0.82)', backdropFilter: 'blur(8px)' }}
              onClick={() =>
                onCommitSpec(
                  { gear: { ...spec.gear, ...preset.gear } },
                  `Mobile Loadout: ${preset.name}`
                )
              }
            >
              {preset.name}
            </button>
          ))}
        </div>

        {/* 1-Tap Orbit Camera Presets & Zoom Strip (Right edge) */}
        <div className="ms-mobile-cam-strip">
          <button className="ms-mobile-cam-btn" onClick={() => cam('three_quarter')} title="3/4 View">
            3/4
          </button>
          <button className="ms-mobile-cam-btn" onClick={() => cam('front')} title="Front View">
            FRT
          </button>
          <button className="ms-mobile-cam-btn" onClick={() => cam('back')} title="Back View (Inspect Backpack)">
            BCK
          </button>
          <button className="ms-mobile-cam-btn" onClick={() => cam('left')} title="Side View">
            SID
          </button>
          <button className="ms-mobile-cam-btn" onClick={() => cam('zoom_in')} title="Zoom In">
            <ZoomIn size={14} />
          </button>
          <button className="ms-mobile-cam-btn" onClick={() => cam('zoom_out')} title="Zoom Out">
            <ZoomOut size={14} />
          </button>
        </div>

        <StudioViewport
          ref={viewportRef}
          spec={spec}
          clipVariant={clipVariant}
          overlays={overlays}
          ik={ik}
          playing={playing}
          scrubTimeSec={scrubTime}
          lipSyncTrack={lipSyncTrack}
          lipSyncPlaying={lipSyncPlaying}
          onTimeUpdate={onTimeUpdate}
          onMetricsUpdate={onMetricsUpdate}
          onPlayInteract={(msg) => {
            onUpdateOverlays((o) => ({ ...o, doorOpen: !o.doorOpen, chestOpen: !o.chestOpen }));
            onStatusMessage(msg);
          }}
        />

        {/* Touch Play Mode D-Pad + Action Buttons */}
        {overlays.playMode && (
          <>
            <div className="ms-touch-dpad">
              <div />
              <button
                className="ms-mobile-cam-btn"
                onPointerDown={() => viewportRef.current?.setPlayMoveKey('w', true)}
                onPointerUp={() => viewportRef.current?.setPlayMoveKey('w', false)}
                onPointerLeave={() => viewportRef.current?.setPlayMoveKey('w', false)}
              >
                ▲
              </button>
              <div />
              <button
                className="ms-mobile-cam-btn"
                onPointerDown={() => viewportRef.current?.setPlayMoveKey('a', true)}
                onPointerUp={() => viewportRef.current?.setPlayMoveKey('a', false)}
                onPointerLeave={() => viewportRef.current?.setPlayMoveKey('a', false)}
              >
                ◀
              </button>
              <button
                className="ms-mobile-cam-btn"
                onPointerDown={() => viewportRef.current?.setPlayMoveKey('s', true)}
                onPointerUp={() => viewportRef.current?.setPlayMoveKey('s', false)}
                onPointerLeave={() => viewportRef.current?.setPlayMoveKey('s', false)}
              >
                ▼
              </button>
              <button
                className="ms-mobile-cam-btn"
                onPointerDown={() => viewportRef.current?.setPlayMoveKey('d', true)}
                onPointerUp={() => viewportRef.current?.setPlayMoveKey('d', false)}
                onPointerLeave={() => viewportRef.current?.setPlayMoveKey('d', false)}
              >
                ▶
              </button>
            </div>

            <div style={{ position: 'absolute', bottom: 38, right: 12, display: 'flex', flexDirection: 'column', gap: 6, zIndex: 16 }}>
              <button className="ms-btn ms-btn-sm primary" onClick={() => viewportRef.current?.sendPlayInput('jump')}>
                Jump
              </button>
              <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('slash')}>
                Slash
              </button>
              <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('crouch')}>
                Crouch
              </button>
            </div>
          </>
        )}

        <div className="ms-mobile-orbit-hint">
          {activeSheet ? statusBanner.slice(0, 48) : '1-finger orbit · 2-finger pinch zoom · tap tab below'}
        </div>
      </div>

      {/* COLLAPSIBLE BOTTOM SHEET DRAWER */}
      {activeSheet && (
        <div className="ms-mobile-sheet">
          <div className="ms-mobile-sheet-handle" onClick={() => setActiveSheet(null)}>
            <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {activeSheet === 'create'
                ? 'Create & Tripo3D AI'
                : activeSheet === 'gear'
                  ? 'Gear & Wardrobe (10 Slots)'
                  : activeSheet === 'style'
                    ? 'Visual Style & Overlays'
                    : activeSheet === 'motion'
                      ? 'Animations & Playback'
                      : 'QA & Export'}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#38bdf8' }}>
              Collapse <ChevronDown size={14} />
            </span>
          </div>

          <div className="ms-mobile-sheet-body">
            {activeSheet === 'create' && (
              <>
                <TripoGenerateCard
                  onModelReady={({ glbUrl, taskId, prompt, creditsConsumed, rigged }) => {
                    onCommitSpec(
                      {
                        name: rigged ? 'Tripo3D Rigged Human' : 'Tripo3D Human',
                        category: 'character_humanoid',
                        engine: 'provider',
                        providerId: 'tripo3d',
                        externalGlbUrl: glbUrl,
                        externalTaskId: taskId,
                        externalPrompt: prompt
                      },
                      `Tripo3D Human (${creditsConsumed ?? '?'} cr)`
                    );
                    setActiveSheet('gear');
                  }}
                  onStatusMessage={onStatusMessage}
                  onOpenSettings={onOpenSettings}
                />
                <div className="ms-section">
                  <div className="ms-section-title">Local Assets</div>
                  <div className="ms-grid-2">
                    {MOBILE_ASSETS.map((a) => (
                      <button
                        key={a.id}
                        className={`ms-btn ms-btn-sm ${!spec.externalGlbUrl && spec.category === a.id ? 'active' : ''}`}
                        onClick={() =>
                          onCommitSpec(
                            {
                              category: a.id,
                              name: a.label,
                              externalGlbUrl: null,
                              engine: 'local_procedural',
                              activeClipId: a.id === 'character_quadruped' ? 'quad_trot' : 'idle'
                            },
                            `Switch to ${a.label}`
                          )
                        }
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {activeSheet === 'gear' && (
              <GearWardrobePanel
                spec={spec}
                onChangeGear={(patch: Partial<GearSlots>, reason: string, autoHandPose?: HandPoseId) => {
                  onCommitSpec(
                    {
                      gear: { ...spec.gear, ...patch },
                      ...(autoHandPose ? { handPoseRight: autoHandPose } : {})
                    },
                    reason
                  );
                }}
              />
            )}

            {activeSheet === 'style' && (
              <div className="ms-section">
                <div className="ms-section-title">6 Live Looks &amp; Overlays</div>
                <div className="ms-grid-2">
                  {PHASE1_LOOKS.map((look) => (
                    <button
                      key={look.id}
                      className={`ms-btn ms-btn-sm ${spec.style.look === look.id ? 'active' : ''}`}
                      onClick={() =>
                        onCommitSpec(
                          {
                            style: {
                              ...spec.style,
                              look: look.id,
                              shadeSteps: look.defaultShadeSteps,
                              outlineWidth: look.defaultOutlineWidth
                            }
                          },
                          `Look: ${look.label}`
                        )
                      }
                    >
                      {look.label}
                    </button>
                  ))}
                </div>
                <div className="ms-grid-2" style={{ marginTop: 4 }}>
                  <button
                    className={`ms-btn ms-btn-sm ${overlays.wireframe ? 'active' : ''}`}
                    onClick={() => onUpdateOverlays((o) => ({ ...o, wireframe: !o.wireframe }))}
                  >
                    Wireframe
                  </button>
                  <button
                    className={`ms-btn ms-btn-sm ${overlays.skeleton ? 'active' : ''}`}
                    onClick={() => onUpdateOverlays((o) => ({ ...o, skeleton: !o.skeleton }))}
                  >
                    Skeleton
                  </button>
                  <button
                    className={`ms-btn ms-btn-sm ${overlays.weights ? 'active' : ''}`}
                    onClick={() => onUpdateOverlays((o) => ({ ...o, weights: !o.weights }))}
                  >
                    Weights
                  </button>
                  <button
                    className={`ms-btn ms-btn-sm ${overlays.showDungeonAroundChar ? 'active' : ''}`}
                    onClick={() => onUpdateOverlays((o) => ({ ...o, showDungeonAroundChar: !o.showDungeonAroundChar }))}
                  >
                    5-Room Dungeon
                  </button>
                </div>
              </div>
            )}

            {activeSheet === 'motion' && (
              <div className="ms-section">
                <div className="ms-section-title">
                  <span>Clips ({clips.length})</span>
                  <button className="ms-btn ms-btn-sm primary" onClick={onTogglePlay}>
                    {playing ? <Pause size={12} /> : <Play size={12} />} {playing ? 'Pause' : 'Play'}
                  </button>
                </div>
                <div className="ms-grid-2">
                  {clips.slice(0, 16).map((c) => (
                    <button
                      key={c.id}
                      className={`ms-btn ms-btn-sm ${spec.activeClipId === c.id ? 'active' : ''}`}
                      onClick={() => onCommitSpec({ activeClipId: c.id }, `Clip: ${c.name}`)}
                      style={{ justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeSheet === 'export' && (
              <div className="ms-section">
                <div className="ms-section-title">
                  <span>QA ({qaReport.overall.toUpperCase()}) &amp; Export</span>
                  <span className="ms-badge cyan">{metrics.fps} fps</span>
                </div>
                <div style={{ fontSize: 11.5, color: '#cbd5e1' }}>
                  Triangles: <b>{metrics.triangles.toLocaleString()}</b> · Bones: <b>{metrics.bones}</b> · GPU: <b>{metrics.estimatedGpuMemoryMb} MB</b>
                </div>
                <div className="ms-grid-2">
                  <button className="ms-btn primary" onClick={onExportGLB}>
                    <Download size={13} /> Export GLB
                  </button>
                  <button className="ms-btn" onClick={onExportSTL}>
                    <Download size={13} /> Export STL
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* THUMB-FRIENDLY BOTTOM NAVIGATION BAR */}
      <nav className="ms-mobile-nav" aria-label="Mobile Studio Navigation">
        <button
          className={`ms-mobile-nav-btn ${activeSheet === 'create' ? 'active' : ''}`}
          onClick={() => toggleTab('create')}
        >
          <Box size={16} />
          <span>Create/AI</span>
        </button>
        <button
          className={`ms-mobile-nav-btn ${activeSheet === 'gear' ? 'active' : ''}`}
          onClick={() => toggleTab('gear')}
        >
          <Shirt size={16} />
          <span>Gear</span>
        </button>
        <button
          className={`ms-mobile-nav-btn ${activeSheet === 'style' ? 'active' : ''}`}
          onClick={() => toggleTab('style')}
        >
          <Sparkles size={16} />
          <span>Style</span>
        </button>
        <button
          className={`ms-mobile-nav-btn ${activeSheet === 'motion' ? 'active' : ''}`}
          onClick={() => toggleTab('motion')}
        >
          <Film size={16} />
          <span>Motion</span>
        </button>
        <button
          className={`ms-mobile-nav-btn ${activeSheet === 'export' ? 'active' : ''}`}
          onClick={() => toggleTab('export')}
        >
          <ShieldCheck size={16} />
          <span>Export</span>
        </button>
      </nav>
    </div>
  );

  if (isSmallScreen) {
    return content;
  }

  return (
    <div className="ms-mobile-preview-stage">
      <div className="ms-mobile-preview-bar">
        <span>
          <b>ModelScaper Mobile Interface</b> (Touch Orbit + Bottom Sheet · auto-enabled on phones or <code>?view=mobile</code>)
        </span>
        <button className="ms-btn ms-btn-sm primary" onClick={onSwitchToDesktop}>
          <Monitor size={13} /> Desktop Studio
        </button>
      </div>
      {content}
    </div>
  );
};
