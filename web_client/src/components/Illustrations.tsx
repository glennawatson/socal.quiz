import { useId, type ReactNode } from "react";

/**
 * Hand-drawn illustrations. Every colour comes from the theme (fill-* classes and CSS variables),
 * so they follow the light and dark themes instead of being fixed pictures.
 */

interface IllustrationProps {
  className?: string | undefined;
}

/**
 * A unique id for gradient references. React's ids contain characters such as colons that break `url(#…)`.
 *
 * @returns An id made of letters, digits and dashes.
 */
function useSvgId(): string {
  return `svg-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
}

/** A soft round backdrop shared by the square illustrations. */
function Backdrop({ id, tone }: { id: string; tone: "primary" | "spark" }) {
  return (
    <>
      <defs>
        <radialGradient id={`${id}-bg`} cx="50%" cy="45%" r="55%">
          <stop offset="0%" style={{ stopColor: `var(--${tone})`, stopOpacity: 0.28 }} />
          <stop offset="100%" style={{ stopColor: `var(--${tone})`, stopOpacity: 0.06 }} />
        </radialGradient>
      </defs>
      <circle cx="120" cy="120" r="104" fill={`url(#${id}-bg)`} />
    </>
  );
}

/** Scattered confetti in the answer colours. */
function Confetti({ pieces }: { pieces: [number, number, number, string][] }) {
  return (
    <g>
      {pieces.map(([x, y, rotate, colour], index) => (
        <rect
          key={index}
          x={x}
          y={y}
          width="9"
          height="4"
          rx="2"
          transform={`rotate(${rotate} ${x + 4.5} ${y + 2})`}
          style={{ fill: `var(--${colour})` }}
        />
      ))}
    </g>
  );
}

/** Wraps an illustration's shapes in an accessible-but-decorative SVG. */
function Svg({ viewBox, className, children }: { viewBox: string; className?: string | undefined; children: ReactNode }) {
  return (
    <svg viewBox={viewBox} className={className} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

/** A friendly bot with a speech bubble: no servers yet. */
export function ServersIllustration({ className }: IllustrationProps) {
  const id = useSvgId();
  return (
    <Svg viewBox="0 0 240 240" className={className}>
      <Backdrop id={id} tone="primary" />
      {/* Antenna */}
      <line x1="100" y1="84" x2="100" y2="66" strokeWidth="4" strokeLinecap="round" className="stroke-primary" />
      <circle cx="100" cy="62" r="7" className="fill-spark" />
      {/* Head */}
      <rect x="60" y="84" width="80" height="62" rx="22" className="fill-primary" />
      <rect x="70" y="96" width="60" height="36" rx="14" className="fill-card" />
      <circle cx="88" cy="114" r="6" className="fill-primary" />
      <circle cx="112" cy="114" r="6" className="fill-primary" />
      <path d="M92 124 q8 6 16 0" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-primary" />
      {/* Body */}
      <rect x="70" y="150" width="60" height="44" rx="16" className="fill-primary" opacity="0.85" />
      <circle cx="100" cy="172" r="8" className="fill-spark" />
      {/* Speech bubble */}
      <g>
        <rect x="134" y="56" width="70" height="52" rx="18" className="fill-card stroke-border" strokeWidth="2" />
        <path d="M146 106 l-10 16 l22 -14 z" className="fill-card" />
        <circle cx="152" cy="82" r="5" style={{ fill: "var(--answer-a)" }} />
        <circle cx="169" cy="82" r="5" style={{ fill: "var(--answer-b)" }} />
        <circle cx="186" cy="82" r="5" style={{ fill: "var(--answer-c)" }} />
      </g>
      <Confetti
        pieces={[
          [40, 70, 30, "answer-d"],
          [196, 150, -25, "answer-e"],
          [46, 170, 60, "answer-f"],
        ]}
      />
    </Svg>
  );
}

/** A fanned stack of quiz cards: no question banks yet. */
export function BanksIllustration({ className }: IllustrationProps) {
  const id = useSvgId();
  const card = (rotate: number, colour: string, dy: number) => (
    <rect
      x="58"
      y={84 + dy}
      width="124"
      height="84"
      rx="16"
      transform={`rotate(${rotate} 120 ${126 + dy})`}
      style={{ fill: `var(--${colour})` }}
    />
  );
  return (
    <Svg viewBox="0 0 240 240" className={className}>
      <Backdrop id={id} tone="spark" />
      {card(14, "answer-a", 18)}
      {card(8, "answer-d", 12)}
      {card(2, "answer-f", 6)}
      <g transform="rotate(-6 120 120)">
        <rect x="58" y="78" width="124" height="84" rx="16" className="fill-primary" />
        <rect x="72" y="92" width="96" height="22" rx="8" className="fill-card" opacity="0.9" />
        {(["answer-d", "answer-b", "answer-c", "answer-a"] as const).map((colour, index) => (
          <circle key={colour} cx={84 + index * 24} cy="138" r="8" style={{ fill: `var(--${colour})` }} />
        ))}
      </g>
      {/* Sparkle */}
      <path d="M182 64 l5 12 l12 5 l-12 5 l-5 12 l-5 -12 l-12 -5 l12 -5 z" className="fill-spark" />
      <path d="M56 58 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 z" className="fill-spark" opacity="0.7" />
    </Svg>
  );
}

/** A lightbulb over a blank question card: no questions yet. */
export function QuestionsIllustration({ className }: IllustrationProps) {
  const id = useSvgId();
  return (
    <Svg viewBox="0 0 240 240" className={className}>
      <Backdrop id={id} tone="primary" />
      <defs>
        <radialGradient id={`${id}-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" style={{ stopColor: "var(--spark)", stopOpacity: 0.6 }} />
          <stop offset="100%" style={{ stopColor: "var(--spark)", stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      {/* Glow and bulb */}
      <circle cx="120" cy="70" r="44" fill={`url(#${id}-glow)`} />
      <path d="M120 38 a28 28 0 0 1 16 51 v9 h-32 v-9 a28 28 0 0 1 16 -51 z" className="fill-spark" />
      <rect x="106" y="100" width="28" height="7" rx="3.5" className="fill-muted-foreground" opacity="0.6" />
      <rect x="110" y="109" width="20" height="6" rx="3" className="fill-muted-foreground" opacity="0.45" />
      {([[-40, 0], [40, 0], [-30, -26], [30, -26]] as const).map(([dx, dy], index) => (
        <line
          key={index}
          x1={120 + dx * 0.8}
          y1={66 + dy * 0.8}
          x2={120 + dx}
          y2={66 + dy}
          strokeWidth="4"
          strokeLinecap="round"
          className="stroke-spark"
        />
      ))}
      {/* Question card */}
      <rect x="52" y="128" width="136" height="80" rx="18" className="fill-card stroke-border" strokeWidth="2" />
      <rect x="66" y="142" width="108" height="12" rx="6" className="fill-muted" />
      {(["answer-a", "answer-b", "answer-c", "answer-d"] as const).map((colour, index) => (
        <rect
          key={colour}
          x={66 + (index % 2) * 56}
          y={164 + Math.floor(index / 2) * 20}
          width="52"
          height="14"
          rx="7"
          style={{ fill: `var(--${colour})` }}
        />
      ))}
    </Svg>
  );
}

/** A trophy with gold, silver and bronze medals: the rounds board and results. */
export function TrophyIllustration({ className }: IllustrationProps) {
  const id = useSvgId();
  return (
    <Svg viewBox="0 0 240 240" className={className}>
      <defs>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" style={{ stopColor: "oklch(0.88 0.14 90)" }} />
          <stop offset="100%" style={{ stopColor: "var(--spark)" }} />
        </linearGradient>
      </defs>
      <Backdrop id={id} tone="spark" />
      {/* Handles */}
      <path d="M80 62 h-18 a18 18 0 0 0 22 30" fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-spark" />
      <path d="M160 62 h18 a18 18 0 0 1 -22 30" fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-spark" />
      {/* Cup */}
      <path d="M76 52 h88 v18 a44 44 0 0 1 -88 0 z" fill={`url(#${id}-gold)`} />
      <path d="M90 60 v12 a30 30 0 0 0 14 24" fill="none" strokeWidth="5" strokeLinecap="round" stroke="white" opacity="0.5" />
      <rect x="112" y="112" width="16" height="22" className="fill-spark" />
      <rect x="92" y="132" width="56" height="16" rx="6" className="fill-primary" />
      {/* Medals */}
      {[
        [76, "oklch(0.85 0.15 85)"],
        [120, "oklch(0.86 0.01 280)"],
        [164, "oklch(0.68 0.11 50)"],
      ].map(([cx, colour], index) => (
        <g key={index}>
          <path d={`M${Number(cx) - 10} 152 l10 22 l10 -22`} className="fill-primary" opacity="0.8" />
          <circle cx={cx} cy="186" r="18" style={{ fill: String(colour) }} />
          <circle cx={cx} cy="186" r="11" fill="none" stroke="white" strokeWidth="2" opacity="0.6" />
        </g>
      ))}
      <Confetti
        pieces={[
          [52, 40, 25, "answer-e"],
          [184, 36, -30, "answer-f"],
          [40, 120, 70, "answer-a"],
          [192, 112, -60, "answer-c"],
          [128, 24, 10, "answer-b"],
        ]}
      />
    </Svg>
  );
}

/** The sign-in scene: a spotlit podium with a trophy, floating answer cards and confetti. */
export function StageIllustration({ className }: IllustrationProps) {
  const id = useSvgId();
  const answerCard = (x: number, y: number, rotate: number, colour: string, shape: ReactNode) => (
    <g transform={`rotate(${rotate} ${x + 60} ${y + 26})`}>
      <rect x={x} y={y + 6} width="120" height="52" rx="16" style={{ fill: `var(--${colour})` }} opacity="0.35" />
      <rect x={x} y={y} width="120" height="52" rx="16" style={{ fill: `var(--${colour})` }} />
      <g transform={`translate(${x + 26} ${y + 26})`} fill="white" opacity="0.9">
        {shape}
      </g>
      <rect x={x + 48} y={y + 21} width="56" height="10" rx="5" fill="white" opacity="0.55" />
    </g>
  );
  return (
    <Svg viewBox="0 0 600 400" className={className}>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: "var(--primary)", stopOpacity: 0.22 }} />
          <stop offset="100%" style={{ stopColor: "var(--primary)", stopOpacity: 0.05 }} />
        </linearGradient>
        <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: "var(--spark)", stopOpacity: 0.55 }} />
          <stop offset="100%" style={{ stopColor: "var(--spark)", stopOpacity: 0 }} />
        </linearGradient>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" style={{ stopColor: "oklch(0.88 0.14 90)" }} />
          <stop offset="100%" style={{ stopColor: "var(--spark)" }} />
        </linearGradient>
      </defs>
      <rect width="600" height="400" rx="40" fill={`url(#${id}-sky)`} />
      <circle cx="300" cy="420" r="260" className="fill-primary" opacity="0.12" />

      {/* Spotlight */}
      <path d="M270 40 h60 l90 300 h-240 z" fill={`url(#${id}-beam)`} />
      <rect x="262" y="22" width="76" height="26" rx="13" className="fill-primary" />
      <ellipse cx="300" cy="48" rx="30" ry="6" className="fill-spark" />

      {/* Answer cards */}
      {answerCard(60, 90, -8, "answer-d", <circle r="11" />)}
      {answerCard(48, 190, 5, "answer-b", <path d="M0 -12 l12 22 h-24 z" />)}
      {answerCard(420, 86, 7, "answer-a", <path d="M0 -12 l12 12 l-12 12 l-12 -12 z" />)}
      {answerCard(432, 188, -6, "answer-c", <rect x="-10" y="-10" width="20" height="20" rx="4" />)}

      {/* Podium */}
      <ellipse cx="300" cy="346" rx="150" ry="22" className="fill-primary" opacity="0.35" />
      <ellipse cx="300" cy="336" rx="128" ry="18" className="fill-primary" />
      <path d="M232 230 h136 l-14 104 h-108 z" className="fill-primary" />
      <rect x="226" y="220" width="148" height="16" rx="8" className="fill-spark" />
      <path d="M252 246 l8 80" strokeWidth="6" strokeLinecap="round" stroke="white" opacity="0.2" />

      {/* Trophy */}
      <path d="M268 140 h-14 a14 14 0 0 0 18 24" fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-spark" />
      <path d="M332 140 h14 a14 14 0 0 1 -18 24" fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-spark" />
      <path d="M264 132 h72 v14 a36 36 0 0 1 -72 0 z" fill={`url(#${id}-gold)`} />
      <rect x="293" y="182" width="14" height="18" className="fill-spark" />
      <rect x="276" y="198" width="48" height="14" rx="5" className="fill-card" />
      <path d="M300 106 l4 9 l9 4 l-9 4 l-4 9 l-4 -9 l-9 -4 l9 -4 z" className="fill-spark" />

      <Confetti
        pieces={[
          [200, 70, 30, "answer-e"],
          [390, 60, -20, "answer-f"],
          [180, 160, 60, "answer-a"],
          [410, 160, -50, "answer-d"],
          [230, 30, 10, "answer-c"],
          [370, 120, 80, "answer-b"],
          [150, 300, 20, "answer-d"],
          [450, 290, -35, "answer-e"],
        ]}
      />
    </Svg>
  );
}
