import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Activity,
  Award,
  Eye,
  FastForward,
  LocateFixed,
  Pause,
  Play,
  RotateCw,
  Shield,
  Sparkles,
  Sword,
  X,
} from 'lucide-react';
import { ANIMATION_CANDIDATES, type AnimationRole } from '../game/modelConfig';
import { getArmyPreset, getRingPalette } from '../game/themes';
import type { ArmyPresetId, CustomizationSettings, PieceColor, PieceType, RingPaletteId } from '../game/types';
import { CharacterPreviewStage, type PreviewUnitKind } from '../scene/CharacterPreviewStage';
import { sharedModelLibrary } from '../scene/modelLoader';

interface CharacterInspectorModalProps {
  customization: CustomizationSettings;
  onClose: () => void;
}

interface RosterItem {
  id: string;
  name: string;
  color: PieceColor;
  unit: PreviewUnitKind;
  side: 'w' | 'b';
}

const ROSTER_LIST: RosterItem[] = [
  // White / Adventurers Side
  { id: 'w_k', name: 'Sovereign (King)', color: 'w', unit: { kind: 'chess', type: 'k' }, side: 'w' },
  { id: 'w_q', name: 'Archmage (Queen)', color: 'w', unit: { kind: 'chess', type: 'q' }, side: 'w' },
  { id: 'w_b', name: 'Arcanist (Bishop)', color: 'w', unit: { kind: 'chess', type: 'b' }, side: 'w' },
  { id: 'w_n', name: 'Duelist (Knight)', color: 'w', unit: { kind: 'chess', type: 'n' }, side: 'w' },
  { id: 'w_r', name: 'Berserker (Rook)', color: 'w', unit: { kind: 'chess', type: 'r' }, side: 'w' },
  { id: 'w_p', name: 'Scout (Pawn)', color: 'w', unit: { kind: 'chess', type: 'p' }, side: 'w' },
  // Black / Skeletons Side
  { id: 'b_k', name: 'Dread King', color: 'b', unit: { kind: 'chess', type: 'k' }, side: 'b' },
  { id: 'b_q', name: 'Lich Queen', color: 'b', unit: { kind: 'chess', type: 'q' }, side: 'b' },
  { id: 'b_b', name: 'Warlock', color: 'b', unit: { kind: 'chess', type: 'b' }, side: 'b' },
  { id: 'b_n', name: 'Shade (Knight Steed)', color: 'b', unit: { kind: 'chess', type: 'n' }, side: 'b' },
  { id: 'b_r', name: 'Ravager', color: 'b', unit: { kind: 'chess', type: 'r' }, side: 'b' },
  { id: 'b_p', name: 'Thrall', color: 'b', unit: { kind: 'chess', type: 'p' }, side: 'b' },
  // Filipino Dama
  { id: 'd_king', name: 'Dama Flying King', color: 'w', unit: { kind: 'dama', isKing: true }, side: 'w' },
  { id: 'd_piece', name: 'Dama Fighter', color: 'w', unit: { kind: 'dama', isKing: false }, side: 'w' },
];

const ANIM_ROLES: Array<{ role: AnimationRole; label: string; icon: typeof Sword }> = [
  { role: 'idle', label: 'Idle / Breathe', icon: Activity },
  { role: 'walk', label: 'Walk / March', icon: FastForward },
  { role: 'melee', label: '1H Attack', icon: Sword },
  { role: 'spin', label: 'Heavy Spin', icon: RotateCw },
  { role: 'dual', label: 'Dual Strike', icon: Sparkles },
  { role: 'spell', label: 'Spellcast', icon: Award },
  { role: 'block', label: 'Block / Parry', icon: Shield },
  { role: 'hit', label: 'Take Hit', icon: Activity },
  { role: 'death', label: 'Defeat / KO', icon: X },
  { role: 'cheer', label: 'Victory Cheer', icon: Sparkles },
];

export function CharacterInspectorModal({ customization, onClose }: CharacterInspectorModalProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<CharacterPreviewStage | null>(null);

  const [selectedRosterId, setSelectedRosterId] = useState<string>('w_k');
  const [armyPresetId, setArmyPresetId] = useState<ArmyPresetId>(customization.armyPresetId);
  const [ringPaletteId, setRingPaletteId] = useState<RingPaletteId>(customization.ringPaletteId);
  const [activeSide, setActiveSide] = useState<PieceColor>('w');

  const [unitLabel, setUnitLabel] = useState('Sovereign');
  const [availableClips, setAvailableClips] = useState<string[]>([]);
  const [selectedClipName, setSelectedClipName] = useState<string>('');
  const [activeRole, setActiveRole] = useState<AnimationRole | 'custom'>('idle');

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [autoRotate, setAutoRotate] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);

  const currentRosterItem = ROSTER_LIST.find((r) => r.id === selectedRosterId) ?? ROSTER_LIST[0];

  const updateStageCharacter = useCallback(
    (roster: RosterItem, side: PieceColor, preset: ArmyPresetId, palette: RingPaletteId) => {
      const stage = stageRef.current;
      if (!stage) return;
      const effectiveColor: PieceColor =
        roster.unit.kind === 'dama' ? side : roster.side === 'w' ? side : side === 'w' ? 'b' : 'w';
      const info = stage.setCharacter(effectiveColor, roster.unit, {
        ...customization,
        armyPresetId: preset,
        ringPaletteId: palette,
      });
      setUnitLabel(info.label);
      setAvailableClips(info.availableClips);
      setSelectedClipName(info.availableClips[0] ?? '');
      setActiveRole('idle');
      setPlaying(true);
    },
    [customization],
  );

  // Mount 360 stage and ensure models are preloaded
  useEffect(() => {
    let active = true;
    const el = mountRef.current;
    if (!el) return;

    sharedModelLibrary
      .preloadAll((info) => {
        if (active) setLoadProgress(info.percent);
      })
      .then(() => {
        if (!active || !mountRef.current) return;
        const stage = new CharacterPreviewStage(mountRef.current, customization);
        stageRef.current = stage;
        updateStageCharacter(currentRosterItem, activeSide, armyPresetId, ringPaletteId);
        setIsLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load 3D models for inspector:', err);
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
      stageRef.current?.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectRoster = (item: RosterItem) => {
    setSelectedRosterId(item.id);
    setActiveSide(item.side);
    updateStageCharacter(item, item.side, armyPresetId, ringPaletteId);
  };

  const handlePlayRole = (role: AnimationRole) => {
    setActiveRole(role);
    const stage = stageRef.current;
    if (!stage) return;
    const clipName = stage.playRole(role);
    if (clipName) setSelectedClipName(clipName);
  };

  const handleSelectClip = (clipName: string) => {
    setSelectedClipName(clipName);
    setActiveRole('custom');
    stageRef.current?.playClipByName(clipName);
  };

  const armyPreset = getArmyPreset(armyPresetId);
  const ringPalette = getRingPalette(ringPaletteId);
  const [activeTab, setActiveTab] = useState<'preview' | 'roster' | 'animations'>('preview');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-6"
      style={{ background: 'rgba(12, 8, 7, 0.88)' }}
      role="dialog"
      aria-modal="true"
      aria-label="360 Character Inspector"
    >
      <div className="panel-stone rounded-2xl w-full max-w-5xl h-[94dvh] sm:max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden text-stone-100">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-amber-500/20 bg-stone-950/90 shrink-0">
          <div className="flex items-center gap-2.5">
            <Eye className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-sm sm:text-lg font-bold tracking-wide text-amber-100">
                360° Character &amp; Animation Inspector
              </h2>
              <p className="text-[10px] sm:text-[11px] text-stone-400 hidden sm:block">
                Inspect 3D combat animations, gear, steed mounts, and team colorways in full 360 degrees.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mobile Tab Bar (Visible on mobile/portrait, hidden on lg desktop) */}
        <div className="grid grid-cols-3 lg:hidden bg-stone-900/95 border-b border-amber-500/20 text-xs font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('roster')}
            className={`py-2 px-1 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'roster'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10 font-bold'
                : 'border-transparent text-stone-400'
            }`}
          >
            <Shield className="w-3.5 h-3.5 text-amber-400" />
            <span>Combatants</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`py-2 px-1 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'preview'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10 font-bold'
                : 'border-transparent text-stone-400'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-amber-400" />
            <span>Turntable</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('animations')}
            className={`py-2 px-1 text-center border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
              activeTab === 'animations'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10 font-bold'
                : 'border-transparent text-stone-400'
            }`}
          >
            <Sword className="w-3.5 h-3.5 text-amber-400" />
            <span>Actions</span>
          </button>
        </div>

        {/* Main Content Grid (Responsive: tabs on mobile, 3-column grid on desktop) */}
        <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr_300px] flex-1 overflow-hidden">
          {/* Left Column: Roster Selection (Visible on desktop OR when mobile activeTab === 'roster') */}
          <div
            className={`border-r border-amber-500/20 p-3.5 bg-stone-950/40 overflow-y-auto history-scroll space-y-3 ${
              activeTab === 'roster' ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'
            }`}
          >
            <div className="text-[11px] uppercase tracking-wider text-amber-200/90 font-semibold">
              Select Combatant
            </div>
            <div className="space-y-1.5">
              {ROSTER_LIST.map((item) => {
                const active = item.id === selectedRosterId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      handleSelectRoster(item);
                      if (window.innerWidth < 1024) setActiveTab('preview');
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-all flex items-center justify-between ${
                      active
                        ? 'bg-amber-600/95 border-amber-300 text-stone-950 shadow-[0_0_12px_rgba(245,158,11,0.28)]'
                        : 'bg-stone-900/80 border-stone-800 text-stone-300 hover:border-amber-500/40 hover:text-stone-100'
                    }`}
                  >
                    <span>{item.name}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                      style={{ backgroundColor: item.side === 'w' ? '#3b82f6' : '#d9462f' }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Center Column: 360 WebGL Turntable Canvas + Playback Bar (Visible on desktop OR when mobile activeTab === 'preview') */}
          <div
            className={`flex-col relative bg-stone-950/90 overflow-hidden ${
              activeTab === 'preview' ? 'flex flex-1' : 'hidden lg:flex'
            }`}
          >
            <div className="absolute top-3 left-3 z-10 flex items-center gap-2">
              <span className="panel-stone px-3 py-1 rounded-md font-display text-xs font-bold text-amber-200 uppercase tracking-wider">
                {unitLabel}
              </span>
              <span className="panel-stone-subtle px-2.5 py-1 rounded-md text-[11px] text-stone-300 font-medium">
                Drag to orbit · Pinch to zoom
              </span>
            </div>

            <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setAutoRotate((v) => !v);
                  stageRef.current?.setAutoRotate(!autoRotate);
                }}
                className={`panel-stone px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  autoRotate ? 'text-amber-300 border-amber-400/60' : 'text-stone-400'
                }`}
              >
                Turntable {autoRotate ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => stageRef.current?.resetCamera()}
                aria-label="Reset camera"
                className="panel-stone w-8 h-8 rounded-md flex items-center justify-center text-stone-300 hover:text-amber-200 cursor-pointer"
              >
                <LocateFixed className="w-4 h-4" />
              </button>
            </div>

            {/* Canvas Mount */}
            <div className="flex-1 w-full h-full min-h-[320px] relative">
              <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
              {isLoading && (
                <div className="absolute inset-0 bg-stone-950/90 flex flex-col items-center justify-center gap-3 z-20">
                  <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                  <div className="font-display text-sm font-bold text-amber-200 tracking-wider">
                    Loading 3D Character Models ({loadProgress}%)
                  </div>
                  <div className="text-xs text-stone-400">Preparing turntable stage...</div>
                </div>
              )}
            </div>

            {/* Bottom Playback & Speed Bar */}
            <div className="panel-stone-subtle px-4 py-2.5 border-t border-amber-500/20 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = !playing;
                    setPlaying(next);
                    stageRef.current?.setAnimPlaying(next);
                  }}
                  className="btn-primary-gold w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <span className="text-xs text-stone-300 font-medium">
                  {playing ? 'Playing Animation' : 'Paused'}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                  Speed: {speed}x
                </span>
                <input
                  type="range"
                  min="0.25"
                  max="2"
                  step="0.25"
                  value={speed}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setSpeed(val);
                    stageRef.current?.setAnimSpeed(val);
                  }}
                  className="w-24 accent-amber-500 cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Animation Clips & Customization Options */}
          <div
            className={`border-l border-amber-500/20 p-4 bg-stone-950/40 overflow-y-auto history-scroll space-y-4 ${
              activeTab === 'animations' ? 'flex flex-col' : 'hidden lg:block'
            }`}
          >
            {/* Animation Roles */}
            <div className="space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-amber-200/90 font-semibold flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-amber-400" />
                Combat Animations ({ANIM_ROLES.length})
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {ANIM_ROLES.map((item) => {
                  const active = activeRole === item.role;
                  const hasCandidate = ANIMATION_CANDIDATES[item.role].some((c) =>
                    availableClips.some((ac) => ac.toLowerCase().includes(c.toLowerCase())),
                  );
                  return (
                    <button
                      key={item.role}
                      type="button"
                      onClick={() => handlePlayRole(item.role)}
                      disabled={!hasCandidate && availableClips.length > 0}
                      className={`px-2 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer text-left inline-flex items-center gap-1.5 transition-all ${
                        active
                          ? 'bg-amber-600 border-amber-300 text-stone-950 shadow-sm'
                          : 'bg-stone-900/80 border-stone-800 text-stone-300 hover:border-amber-500/40 hover:text-stone-100 disabled:opacity-30'
                      }`}
                    >
                      <item.icon className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Raw GLB Clip Selector */}
            {availableClips.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-amber-500/15">
                <div className="text-[10px] uppercase tracking-wider text-stone-400">
                  Raw GLB Clips ({availableClips.length})
                </div>
                <select
                  value={selectedClipName}
                  onChange={(e) => handleSelectClip(e.target.value)}
                  className="w-full bg-stone-900 border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-200 focus:border-amber-400 outline-none cursor-pointer"
                >
                  {availableClips.map((clip) => (
                    <option key={clip} value={clip}>
                      {clip}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Team Side & Colorway Overrides */}
            <div className="space-y-3 pt-2 border-t border-amber-500/15">
              <div className="text-[11px] uppercase tracking-wider text-amber-200/90 font-semibold">
                Team Side
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSide('w');
                    updateStageCharacter(currentRosterItem, 'w', armyPresetId, ringPaletteId);
                  }}
                  className={`py-1.5 px-2 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    activeSide === 'w'
                      ? 'bg-blue-600 border-blue-400 text-white'
                      : 'bg-stone-900/80 border-stone-800 text-stone-300'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-400" />
                  White (Blue)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSide('b');
                    updateStageCharacter(currentRosterItem, 'b', armyPresetId, ringPaletteId);
                  }}
                  className={`py-1.5 px-2 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                    activeSide === 'b'
                      ? 'bg-red-600 border-red-400 text-white'
                      : 'bg-stone-900/80 border-stone-800 text-stone-300'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  Black (Red)
                </button>
              </div>
            </div>

            {/* Army Lineup Preset */}
            <div className="space-y-1.5 pt-2 border-t border-amber-500/15">
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                Army Lineup: {armyPreset.name}
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(['classic', 'swapped', 'knights', 'arcane', 'raiders'] as ArmyPresetId[]).map((pId) => (
                  <button
                    key={pId}
                    type="button"
                    onClick={() => {
                      setArmyPresetId(pId);
                      updateStageCharacter(currentRosterItem, activeSide, pId, ringPaletteId);
                    }}
                    className={`py-1 px-2 rounded border text-[11px] font-medium capitalize cursor-pointer ${
                      armyPresetId === pId
                        ? 'bg-amber-600/90 border-amber-300 text-stone-950 font-semibold'
                        : 'bg-stone-900/60 border-stone-800 text-stone-300 hover:border-amber-500/40'
                    }`}
                  >
                    {pId}
                  </button>
                ))}
              </div>
            </div>

            {/* Ring Palette */}
            <div className="space-y-1.5 pt-2 border-t border-amber-500/15">
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                Ring Palette: {ringPalette.name}
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(['cobalt_crimson', 'gold_violet', 'jade_amber', 'cyan_rose', 'ivory_ebony'] as RingPaletteId[]).map((palId) => (
                  <button
                    key={palId}
                    type="button"
                    onClick={() => {
                      setRingPaletteId(palId);
                      updateStageCharacter(currentRosterItem, activeSide, armyPresetId, palId);
                    }}
                    className={`py-1 px-2 rounded border text-[10px] font-medium truncate cursor-pointer ${
                      ringPaletteId === palId
                        ? 'bg-amber-600/90 border-amber-300 text-stone-950 font-semibold'
                        : 'bg-stone-900/60 border-stone-800 text-stone-300 hover:border-amber-500/40'
                    }`}
                  >
                    {palId.replace('_', ' vs ')}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
