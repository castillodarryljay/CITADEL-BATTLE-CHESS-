import { useState } from 'react';
import { Crown, FileText, History, ShieldCheck, Sparkles, X } from 'lucide-react';
import {
  APP_CREATOR,
  APP_NAME,
  APP_RELEASE_DATE,
  APP_VERSION,
  CHANGELOG_ENTRIES,
  TERMS_EFFECTIVE_DATE,
  TERMS_SECTIONS,
} from '../game/appMeta';

export type AboutLegalTab = 'about' | 'updates' | 'terms';

interface AboutLegalModalProps {
  initialTab?: AboutLegalTab;
  onClose: () => void;
}

export function AboutLegalModal({ initialTab = 'about', onClose }: AboutLegalModalProps) {
  const [tab, setTab] = useState<AboutLegalTab>(initialTab);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ background: 'rgba(10, 7, 6, 0.8)' }}
      role="dialog"
      aria-modal="true"
      aria-label="About, Updates and Terms of Service"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-stone rounded-2xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden border border-amber-500/30 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-500/20 px-4 sm:px-5 py-3.5 bg-stone-950/75 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-amber-100 leading-tight truncate">
                {APP_NAME}
              </h2>
              <p className="text-[11px] text-stone-400">
                v{APP_VERSION} · Created by <span className="text-amber-300 font-semibold">{APP_CREATOR}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close about and terms"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="grid grid-cols-3 gap-1.5 px-4 sm:px-5 py-2.5 bg-stone-950/55 border-b border-amber-500/15 shrink-0">
          <button
            type="button"
            onClick={() => setTab('about')}
            className={`rounded-lg py-1.5 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'about'
                ? 'bg-amber-600 text-stone-950'
                : 'text-stone-300 hover:text-amber-100 hover:bg-stone-800/70'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>Creator</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('updates')}
            className={`rounded-lg py-1.5 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'updates'
                ? 'bg-amber-600 text-stone-950'
                : 'text-stone-300 hover:text-amber-100 hover:bg-stone-800/70'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>Updates</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`rounded-lg py-1.5 px-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'terms'
                ? 'bg-amber-600 text-stone-950'
                : 'text-stone-300 hover:text-amber-100 hover:bg-stone-800/70'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Terms</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto history-scroll p-4 sm:p-5 space-y-4">
          {tab === 'about' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-gradient-to-br from-amber-950/60 via-stone-950/90 to-stone-900/90 border border-amber-500/35 p-5 text-center space-y-2.5">
                <div className="mx-auto w-14 h-14 rounded-full bg-amber-500/15 border border-amber-400/55 flex items-center justify-center text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.22)]">
                  <Crown className="w-7 h-7" />
                </div>
                <div className="text-[10px] uppercase tracking-[0.25em] text-amber-300/90 font-bold">
                  Game Creator &amp; Vision
                </div>
                <div className="font-display text-3xl font-extrabold tracking-[0.14em] text-amber-100">
                  {APP_CREATOR}
                </div>
                <p className="text-xs text-stone-300 max-w-xs mx-auto leading-relaxed">
                  Designed to bring classic chess, Filipino Dama, and tactical variants to life in a cinematic 3D arena with real Elo matchmaking.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-center">
                <div className="rounded-xl bg-stone-950/80 border border-amber-500/20 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-stone-400">Version</div>
                  <div className="font-mono text-base font-bold text-amber-200 mt-0.5">
                    v{APP_VERSION}
                  </div>
                </div>
                <div className="rounded-xl bg-stone-950/80 border border-amber-500/20 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-stone-400">Release</div>
                  <div className="text-sm font-bold text-stone-100 mt-1">{APP_RELEASE_DATE}</div>
                </div>
              </div>

              <div className="rounded-xl bg-stone-950/75 border border-amber-500/20 p-3.5 space-y-2 text-xs text-stone-300">
                <div className="font-semibold text-amber-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Official Edition Highlights
                </div>
                <ul className="space-y-1 text-stone-300/95 leading-relaxed">
                  <li>· 5 Game Modes: Classic, Dama, Chess960, KOTH &amp; 3-Check</li>
                  <li>· Real Elo Matchmaking with Dynamic K-Factor &amp; Per-Mode Ratings</li>
                  <li>· 3D Move Replay, PGN Export, Online Premoves &amp; Tactical Puzzles</li>
                  <li>· Offline-ready PWA caching for Local &amp; AI battles</li>
                </ul>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTab('updates')}
                  className="btn-secondary-iron rounded-lg py-2 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-amber-400" />
                  View Updates
                </button>
                <button
                  type="button"
                  onClick={() => setTab('terms')}
                  className="btn-secondary-iron rounded-lg py-2 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-sky-400" />
                  Terms of Service
                </button>
              </div>
            </div>
          )}

          {tab === 'updates' && (
            <div className="space-y-3">
              <div className="rounded-xl bg-amber-950/35 border border-amber-500/30 p-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-amber-200">Current Build</div>
                  <div className="text-[11px] text-stone-300">
                    You are playing the latest edition of {APP_NAME}.
                  </div>
                </div>
                <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-amber-600 text-stone-950 shrink-0">
                  v{APP_VERSION}
                </span>
              </div>

              <div className="space-y-3">
                {CHANGELOG_ENTRIES.map((entry) => (
                  <div
                    key={entry.version}
                    className="rounded-xl bg-stone-950/80 border border-amber-500/20 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-amber-200">
                          v{entry.version}
                        </span>
                        <span
                          className={`text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded border ${
                            entry.tag === 'LATEST'
                              ? 'bg-emerald-950/80 border-emerald-400/50 text-emerald-300'
                              : entry.tag === 'MAJOR'
                                ? 'bg-amber-950/80 border-amber-400/50 text-amber-300'
                                : 'bg-stone-800 border-stone-600 text-stone-300'
                          }`}
                        >
                          {entry.tag}
                        </span>
                      </div>
                      <span className="text-[11px] text-stone-400">{entry.date}</span>
                    </div>
                    <div className="text-xs font-semibold text-stone-100">{entry.title}</div>
                    <ul className="space-y-1 text-[11.5px] text-stone-300 leading-relaxed">
                      {entry.highlights.map((line, i) => (
                        <li key={i}>· {line}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'terms' && (
            <div className="space-y-3">
              <div className="rounded-xl bg-stone-950/85 border border-amber-500/25 p-3 text-xs text-stone-300">
                <div className="font-display font-bold text-amber-100 text-sm mb-0.5">
                  Terms of Service
                </div>
                <div>
                  Effective: {TERMS_EFFECTIVE_DATE} · Operated by{' '}
                  <span className="text-amber-300 font-semibold">{APP_CREATOR}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                {TERMS_SECTIONS.map((sec) => (
                  <div
                    key={sec.id}
                    className="rounded-xl bg-stone-950/75 border border-amber-500/15 p-3 space-y-1"
                  >
                    <h3 className="text-xs font-bold text-amber-200">{sec.heading}</h3>
                    <p className="text-[11.5px] text-stone-300 leading-relaxed">{sec.body}</p>
                  </div>
                ))}
              </div>

              <p className="text-[11px] text-stone-400 text-center pt-1">
                © {new Date().getFullYear()} {APP_CREATOR} · {APP_NAME} v{APP_VERSION}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-amber-500/20 px-4 sm:px-5 py-3 bg-stone-950/75 flex items-center justify-between gap-2 shrink-0">
          <span className="text-[11px] text-stone-400">
            Created by <span className="text-amber-300 font-semibold">{APP_CREATOR}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary-gold rounded-lg px-4 py-1.5 text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
