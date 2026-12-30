import type { PieceType } from '../game/types';

export function TitleEmblem() {
  return (
    <div className="flex flex-col items-center select-none pointer-events-none">
      <svg
        viewBox="0 0 420 112"
        className="short-emblem w-[min(82vw,390px)] h-auto drop-shadow-[0_6px_18px_rgba(0,0,0,0.85)]"
        role="img"
        aria-label="Citadel Battle Chess"
      >
        {/* Crossed swords & crown heraldic crest */}
        <g transform="translate(210, 28)">
          {/* Crossed blades */}
          <path d="M-26 16 L24 -18 L28 -14 L-22 20 Z" fill="#cbd5e1" stroke="#1b1411" strokeWidth="1.4" />
          <path d="M26 16 L-24 -18 L-28 -14 L22 20 Z" fill="#94a3b8" stroke="#1b1411" strokeWidth="1.4" />
          {/* Ornate crown */}
          <path
            d="M-19 10 L-22 -8 L-9 0 L0 -15 L9 0 L22 -8 L19 10 Z"
            fill="#e5b14c"
            stroke="#24180b"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <rect x="-20" y="9" width="40" height="5" rx="2" fill="#b98229" stroke="#24180b" strokeWidth="1.4" />
          <circle cx="0" cy="-16" r="2.6" fill="#fef3c7" stroke="#24180b" strokeWidth="1" />
          <circle cx="-22" cy="-9" r="2" fill="#ef4444" stroke="#24180b" strokeWidth="0.9" />
          <circle cx="22" cy="-9" r="2" fill="#3b82f6" stroke="#24180b" strokeWidth="0.9" />
        </g>

        {/* Ornamental divider */}
        <line x1="56" y1="54" x2="178" y2="54" stroke="#d8a856" strokeWidth="1.4" opacity="0.85" />
        <polygon points="210,49 216,54 210,59 204,54" fill="#f3cf80" />
        <line x1="242" y1="54" x2="364" y2="54" stroke="#d8a856" strokeWidth="1.4" opacity="0.85" />

        {/* Display wordmark */}
        <text
          x="210"
          y="87"
          textAnchor="middle"
          fontFamily="Cinzel, Georgia, serif"
          fontWeight="800"
          fontSize="36"
          letterSpacing="5"
          fill="#fbf3e2"
          stroke="#1c1209"
          strokeWidth="5"
          paintOrder="stroke fill"
        >
          CITADEL
        </text>
        <text
          x="210"
          y="107"
          textAnchor="middle"
          fontFamily="Cinzel, Georgia, serif"
          fontWeight="700"
          fontSize="13.5"
          letterSpacing="7"
          fill="#e7bc6c"
          stroke="#1c1209"
          strokeWidth="3"
          paintOrder="stroke fill"
        >
          BATTLE CHESS
        </text>
      </svg>
    </div>
  );
}

const PIECE_GLYPHS: Record<'w' | 'b', Record<PieceType, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

export function PieceGlyph({
  type,
  color,
  className = 'text-base leading-none',
}: {
  type: PieceType;
  color: 'w' | 'b';
  className?: string;
}) {
  return (
    <span
      className={className}
      style={{ color: color === 'w' ? '#bfdbfe' : '#fca5a5' }}
      aria-hidden="true"
    >
      {PIECE_GLYPHS[color][type]}
    </span>
  );
}
