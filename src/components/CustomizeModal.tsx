import { useState } from 'react';
import { Crown, Eye, Lock, Palette, RotateCcw, Shield, Sparkles, X } from 'lucide-react';
import {
  ARENA_THEMES,
  ARMY_PRESETS,
  BOARD_THEMES,
  DEFAULT_CUSTOMIZATION,
  RING_PALETTES,
} from '../game/themes';
import type { CustomizationSettings, DamaPieceStyle, KnightMountStyle } from '../game/types';
import {
  ARENA_UNLOCKS,
  ARMY_UNLOCKS,
  BOARD_UNLOCKS,
  isCosmeticUnlocked,
} from '../game/progression';
import { getDefaultProfile, type UserProfileData } from '../game/eloRating';

interface CustomizeModalProps {
  value: CustomizationSettings;
  userProfile?: UserProfileData;
  puzzlesSolved?: number;
  onChange: (next: CustomizationSettings) => void;
  onOpenInspector?: () => void;
  onRequestReset?: () => void;
  onClose: () => void;
}

const MOUNT_OPTIONS: Array<{ id: KnightMountStyle; label: string }> = [
  { id: 'auto', label: 'Match Army' },
  { id: 'warhorse', label: 'Warhorse' },
  { id: 'skeletal', label: 'Skeletal Steed' },
];

const DAMA_STYLE_OPTIONS: Array<{ id: DamaPieceStyle; label: string }> = [
  { id: 'characters', label: '3D Characters' },
  { id: 'discs', label: 'Classic Discs' },
];

export function CustomizeModal({
  value,
  userProfile = getDefaultProfile(),
  puzzlesSolved = 0,
  onChange,
  onOpenInspector,
  onRequestReset,
  onClose,
}: CustomizeModalProps) {
  const [tab, setTab] = useState<'board' | 'arena' | 'armies'>('board');
  const [lockNotice, setLockNotice] = useState<string | null>(null);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center sm:justify-end p-3 sm:p-5 pointer-events-none"
      role="dialog"
      aria-modal="true"
      aria-label="Customize Arena"
    >
      <div className="panel-stone pointer-events-auto rounded-xl w-full max-w-sm max-h-[92dvh] flex flex-col text-stone-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-amber-500/20 px-4 py-3">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-base font-bold tracking-wide text-amber-100">
              Customize Arena
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customize modal"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-2 border-b border-amber-500/15 bg-stone-950/60">
          {[
            { id: 'board' as const, label: 'Board' },
            { id: 'arena' as const, label: 'Sky & World' },
            { id: 'armies' as const, label: 'Armies' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === item.id ? 'bg-amber-600 text-stone-950' : 'text-stone-300 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="p-4 overflow-y-auto history-scroll space-y-4 flex-1">
          {tab === 'board' && (
            <div className="space-y-2.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-400">
                Board Surface Material
              </div>
              {lockNotice && tab === 'board' && (
                <div className="rounded-lg bg-amber-950/60 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200">
                  {lockNotice}
                </div>
              )}
              {BOARD_THEMES.map((theme) => {
                const active = value.boardThemeId === theme.id;
                const req = BOARD_UNLOCKS[theme.id];
                const unlocked = isCosmeticUnlocked(req, userProfile, puzzlesSolved);
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => {
                      if (!unlocked && req) {
                        setLockNotice(`Unlock "${theme.name}": ${req.label} (${req.progressText(userProfile, puzzlesSolved)})`);
                        return;
                      }
                      setLockNotice(null);
                      onChange({ ...value, boardThemeId: theme.id });
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border cursor-pointer text-left transition-colors ${
                      active
                        ? 'bg-amber-950/60 border-amber-400 text-amber-100'
                        : unlocked
                          ? 'bg-stone-900/80 border-stone-700/80 text-stone-200 hover:border-amber-500/45'
                          : 'bg-stone-950/70 border-stone-800 text-stone-500 hover:border-amber-500/30'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-sm font-medium flex items-center gap-1.5">
                        {!unlocked && <Lock className="w-3.5 h-3.5 text-amber-500/80 shrink-0" />}
                        <span className="truncate">{theme.name}</span>
                      </span>
                      {!unlocked && req && (
                        <span className="block text-[10px] text-amber-400/80 mt-0.5">
                          {req.progressText(userProfile, puzzlesSolved)} · {req.label}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex overflow-hidden rounded border border-stone-600 shrink-0 ml-2">
                      <span className="w-5 h-5" style={{ backgroundColor: theme.swatchLight }} />
                      <span className="w-5 h-5" style={{ backgroundColor: theme.swatchDark }} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'arena' && (
            <div className="space-y-2.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-400">
                Background &amp; Lighting Mood
              </div>
              {lockNotice && tab === 'arena' && (
                <div className="rounded-lg bg-amber-950/60 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200">
                  {lockNotice}
                </div>
              )}
              {ARENA_THEMES.map((arena) => {
                const active = value.arenaThemeId === arena.id;
                const req = ARENA_UNLOCKS[arena.id];
                const unlocked = isCosmeticUnlocked(req, userProfile, puzzlesSolved);
                return (
                  <button
                    key={arena.id}
                    type="button"
                    onClick={() => {
                      if (!unlocked && req) {
                        setLockNotice(`Unlock "${arena.name}": ${req.label} (${req.progressText(userProfile, puzzlesSolved)})`);
                        return;
                      }
                      setLockNotice(null);
                      onChange({ ...value, arenaThemeId: arena.id });
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg border cursor-pointer text-left transition-colors ${
                      active
                        ? 'bg-amber-950/60 border-amber-400 text-amber-100'
                        : unlocked
                          ? 'bg-stone-900/80 border-stone-700/80 text-stone-200 hover:border-amber-500/45'
                          : 'bg-stone-950/70 border-stone-800 text-stone-500 hover:border-amber-500/30'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-sm font-medium flex items-center gap-2">
                        {unlocked ? (
                          <Sparkles className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-amber-500/80 shrink-0" />
                        )}
                        <span className="truncate">{arena.name}</span>
                      </span>
                      {!unlocked && req && (
                        <span className="block text-[10px] text-amber-400/80 mt-0.5">
                          {req.progressText(userProfile, puzzlesSolved)} · {req.label}
                        </span>
                      )}
                    </div>
                    <span
                      className="w-10 h-5 rounded border border-stone-600 shrink-0 ml-2"
                      style={{
                        background: `linear-gradient(180deg, ${arena.swatchTop} 0%, ${arena.swatchHorizon} 100%)`,
                      }}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'armies' && (
            <div className="space-y-4">
              {onOpenInspector && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenInspector();
                  }}
                  className="btn-primary-gold w-full rounded-lg py-2.5 px-3 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md"
                >
                  <Eye className="w-4 h-4" />
                  Open 360° Character &amp; Animation Inspector
                </button>
              )}

              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-stone-400">
                  Character Lineup
                </div>
                {lockNotice && tab === 'armies' && (
                  <div className="rounded-lg bg-amber-950/60 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200">
                    {lockNotice}
                  </div>
                )}
                {ARMY_PRESETS.map((preset) => {
                  const active = value.armyPresetId === preset.id;
                  const req = ARMY_UNLOCKS[preset.id];
                  const unlocked = isCosmeticUnlocked(req, userProfile, puzzlesSolved);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        if (!unlocked && req) {
                          setLockNotice(`Unlock "${preset.name}": ${req.label} (${req.progressText(userProfile, puzzlesSolved)})`);
                          return;
                        }
                        setLockNotice(null);
                        onChange({ ...value, armyPresetId: preset.id });
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border cursor-pointer text-left ${
                        active
                          ? 'bg-amber-950/60 border-amber-400 text-amber-100'
                          : unlocked
                            ? 'bg-stone-900/80 border-stone-700/80 text-stone-200 hover:border-amber-500/45'
                            : 'bg-stone-950/70 border-stone-800 text-stone-500 hover:border-amber-500/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold flex items-center gap-1.5">
                          {!unlocked && <Lock className="w-3.5 h-3.5 text-amber-500/80 shrink-0" />}
                          <span className="truncate">{preset.name}</span>
                        </div>
                        <div className="text-[11px] text-stone-400 truncate">
                          {!unlocked && req ? `${req.progressText(userProfile, puzzlesSolved)} · ${req.label}` : preset.description}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 shrink-0 ml-2">
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/30"
                          style={{ backgroundColor: preset.swatchW }}
                        />
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/30"
                          style={{ backgroundColor: preset.swatchB }}
                        />
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 pt-2 border-t border-amber-500/15">
                <div className="text-[11px] uppercase tracking-wider text-stone-400">
                  Team Ring &amp; Banner Colors
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {RING_PALETTES.map((pal) => {
                    const active = value.ringPaletteId === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() => onChange({ ...value, ringPaletteId: pal.id })}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg border cursor-pointer text-xs font-medium ${
                          active
                            ? 'bg-amber-950/60 border-amber-400 text-amber-100'
                            : 'bg-stone-900/80 border-stone-700/80 text-stone-300 hover:border-amber-500/45'
                        }`}
                      >
                        <span>{pal.name}</span>
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="w-4 h-4 rounded-full border border-white/30"
                            style={{ backgroundColor: `#${pal.w.ringHex.toString(16).padStart(6, '0')}` }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-white/30"
                            style={{ backgroundColor: `#${pal.b.ringHex.toString(16).padStart(6, '0')}` }}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-amber-500/15">
                <div className="text-[11px] uppercase tracking-wider text-stone-400 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-amber-400" />
                  Knight Steed Mount
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MOUNT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChange({ ...value, knightMountStyle: opt.id })}
                      className={`py-2 px-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        value.knightMountStyle === opt.id
                          ? 'bg-amber-600 border-amber-300 text-stone-950'
                          : 'bg-stone-900/80 border-stone-700 text-stone-300 hover:border-amber-500/45'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2 pt-2 border-t border-amber-500/15">
                <div className="text-[11px] uppercase tracking-wider text-stone-400 flex items-center gap-1.5">
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  Dama Piece Style
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {DAMA_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChange({ ...value, damaPieceStyle: opt.id })}
                      className={`py-2 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        value.damaPieceStyle === opt.id
                          ? 'bg-amber-600 border-amber-300 text-stone-950'
                          : 'bg-stone-900/80 border-stone-700 text-stone-300 hover:border-amber-500/45'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-amber-500/20 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (onRequestReset) onRequestReset();
              else onChange({ ...DEFAULT_CUSTOMIZATION });
            }}
            className="btn-secondary-iron rounded-lg px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary-gold rounded-lg px-5 py-1.5 text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
