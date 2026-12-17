import { EmblemId } from "@/lib/emblems";
import { parseLetterEmblem } from "@/lib/letterEmblem";
import { LetterEmblem } from "@/components/LetterEmblem";

function renderShape(emblem: EmblemId, a: string, b: string) {
  switch (emblem) {
    case "shield":
      return (
        <>
          <path d="M36 4 L64 14 V34 C64 52 52 64 36 68 C20 64 8 52 8 34 V14 Z" fill={a} />
          <path d="M36 4 L64 14 V34 C64 52 52 64 36 68 Z" fill={b} opacity={0.55} />
        </>
      );
    case "star":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path
            d="M36 14 L41 29 L57 29 L44 39 L49 55 L36 45 L23 55 L28 39 L15 29 L31 29 Z"
            fill={b}
          />
        </>
      );
    case "crown":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M16 46 L20 26 L30 38 L36 22 L42 38 L52 26 L56 46 Z" fill={b} />
        </>
      );
    case "ball":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <circle cx="36" cy="36" r="32" fill="none" stroke={b} strokeWidth={4} />
          <path d="M36 16 L46 24 L42 36 L30 36 L26 24 Z" fill={b} />
        </>
      );
    case "lion":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <circle cx="36" cy="34" r="14" fill={b} />
          <circle cx="30" cy="32" r="2.5" fill={a} />
          <circle cx="42" cy="32" r="2.5" fill={a} />
          <path
            d="M30 40 Q36 46 42 40"
            stroke={a}
            strokeWidth={2.5}
            fill="none"
            strokeLinecap="round"
          />
        </>
      );
    case "lightning":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M40 12 L22 40 H34 L30 60 L52 30 H38 Z" fill={b} />
        </>
      );
    case "flame":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path
            d="M36 12 C24 26 22 36 28 46 C24 44 22 40 22 40 C20 52 28 60 36 60 C46 60 54 52 50 40 C48 46 44 48 44 48 C50 36 44 24 36 12 Z"
            fill={b}
          />
        </>
      );
    case "trophy":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M24 22 H48 V32 C48 40 43 45 36 45 C29 45 24 40 24 32 Z" fill={b} />
          <rect x="32" y="45" width="8" height="8" fill={b} />
          <rect x="24" y="53" width="24" height="6" rx="2" fill={b} />
          <path d="M24 24 H16 V30 C16 35 20 38 24 37 Z" fill={b} />
          <path d="M48 24 H56 V30 C56 35 52 38 48 37 Z" fill={b} />
        </>
      );
    case "eagle":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path
            d="M36 16 L44 32 L60 30 L46 40 L52 56 L36 46 L20 56 L26 40 L12 30 L28 32 Z"
            fill={b}
          />
        </>
      );
    case "wolf":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path
            d="M22 46 L18 24 L30 34 L36 22 L42 34 L54 24 L50 46 C50 54 43 58 36 58 C29 58 22 54 22 46 Z"
            fill={b}
          />
        </>
      );
    case "diamond":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M22 28 H50 L58 34 L36 62 L14 34 Z" fill={b} />
          <path d="M22 28 L36 62 L14 34 Z M50 28 L36 62 L58 34 Z" fill={a} opacity={0.25} />
        </>
      );
    case "shield_fr":
      // Fransız kalkanı — düz üst, yuvarlak alt
      return (
        <>
          <path d="M36 8 L58 14 V34 C58 54 50 60 36 64 C22 60 14 54 14 34 V14 Z" fill={a} />
          <path d="M36 8 L58 14 V34 C58 54 50 60 36 64 Z" fill={b} opacity={0.55} />
        </>
      );
    case "shield_es":
      // İspanyol kalkanı — yukarı ve aşağı yuvarlatılmış, oval hatlı
      return (
        <>
          <path
            d="M36 6 C50 8 54 16 54 26 C54 48 48 58 36 66 C24 58 18 48 18 26 C18 16 22 8 36 6 Z"
            fill={a}
          />
          <path
            d="M36 6 C50 8 54 16 54 26 C54 48 48 58 36 66 Z"
            fill={b}
            opacity={0.55}
          />
        </>
      );
    case "shield_de":
      // Alman kalkanı — çentikli üst, sivri alt
      return (
        <>
          <path d="M14 10 L36 16 L58 10 V32 L36 64 L14 32 Z" fill={a} />
          <path d="M36 16 L58 10 V32 L36 64 Z" fill={b} opacity={0.55} />
        </>
      );
    case "banner":
      // Şerit / bayrak amblem — düz üst, V şeklinde kesik alt
      return (
        <>
          <path d="M14 10 H58 V46 L36 60 L14 46 Z" fill={a} />
          <path d="M36 10 H58 V46 L36 60 Z" fill={b} opacity={0.55} />
        </>
      );
    case "hexagon":
      return (
        <>
          <path d="M36 6 L60 20 V52 L36 66 L12 52 V20 Z" fill={a} />
          <path d="M36 6 L60 20 V52 L36 66 Z" fill={b} opacity={0.55} />
        </>
      );
    case "lozenge":
      // Baklava — dik köşegen amblem
      return (
        <>
          <path d="M36 4 L58 36 L36 68 L14 36 Z" fill={a} />
          <path d="M36 4 L58 36 L36 68 Z" fill={b} opacity={0.55} />
        </>
      );
    case "oval":
      return (
        <>
          <ellipse cx="36" cy="36" rx="22" ry="30" fill={a} />
          <path d="M36 6 A22 30 0 0 1 36 66 Z" fill={b} opacity={0.55} />
        </>
      );
    case "armor":
      // Zırh — kavisli kenarlı klasik forma arması
      return (
        <>
          <path
            d="M36 6 C50 8 54 16 54 24 C58 24 58 30 54 34 C52 44 48 50 44 54 L36 68 L28 54 C24 50 20 44 18 34 C14 30 14 24 18 24 C18 16 22 8 36 6 Z"
            fill={a}
          />
          <path
            d="M36 6 C50 8 54 16 54 24 C58 24 58 30 54 34 C52 44 48 50 44 54 L36 68 Z"
            fill={b}
            opacity={0.55}
          />
        </>
      );
    case "moon":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <circle cx="33" cy="36" r="19" fill={b} />
          <circle cx="40" cy="32" r="16" fill={a} />
          <path d="M52 22 L54 28 L60 28 L55 32 L57 38 L52 34 L47 38 L49 32 L44 28 L50 28 Z" fill={b} />
        </>
      );
    case "sun":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <circle cx="36" cy="36" r="11" fill={b} />
          {Array.from({ length: 8 }, (_, i) => {
            const ang = (i * Math.PI) / 4;
            return (
              <line
                key={i}
                x1={36 + Math.cos(ang) * 17}
                y1={36 + Math.sin(ang) * 17}
                x2={36 + Math.cos(ang) * 25}
                y2={36 + Math.sin(ang) * 25}
                stroke={b}
                strokeWidth={4}
                strokeLinecap="round"
              />
            );
          })}
        </>
      );
    case "heart":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M36 54 C16 42 18 24 28 23 C33 23 36 27 36 30 C36 27 39 23 44 23 C54 24 56 42 36 54 Z" fill={b} />
        </>
      );
    case "sword":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M36 11 L41 18 V43 H31 V18 Z" fill={b} />
          <rect x="22" y="43" width="28" height="5" rx="2" fill={b} />
          <rect x="33.5" y="48" width="5" height="9" fill={b} />
          <circle cx="36" cy="60" r="3.5" fill={b} />
        </>
      );
    case "mountain":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M11 54 L28 25 L38 41 L46 31 L61 54 Z" fill={b} />
          <path d="M28 25 L34 35 L28 32 L22 35 Z" fill={a} opacity={0.45} />
        </>
      );
    case "castle":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M19 55 V27 H26 V33 H31 V27 H41 V33 H46 V27 H53 V55 Z" fill={b} />
          <path d="M31 55 V45 A5 5 0 0 1 41 45 V55 Z" fill={a} />
        </>
      );
    case "paw":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <ellipse cx="36" cy="46" rx="12" ry="9.5" fill={b} />
          <circle cx="21" cy="35" r="5.5" fill={b} />
          <circle cx="30" cy="24" r="6" fill={b} />
          <circle cx="42" cy="24" r="6" fill={b} />
          <circle cx="51" cy="35" r="5.5" fill={b} />
        </>
      );
    case "cross":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <rect x="29.5" y="13" width="13" height="46" rx="2" fill={b} />
          <rect x="13" y="29.5" width="46" height="13" rx="2" fill={b} />
        </>
      );
    case "chevron":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M16 20 L36 36 L56 20 L56 29 L36 45 L16 29 Z" fill={b} />
          <path d="M16 38 L36 54 L56 38 L56 47 L36 63 L16 47 Z" fill={b} opacity={0.6} />
        </>
      );
    case "stripes":
      return (
        <>
          <rect x="10" y="8" width="52" height="56" rx="12" fill={a} />
          <rect x="22" y="8" width="9" height="56" fill={b} />
          <rect x="41" y="8" width="9" height="56" fill={b} />
        </>
      );
    case "split":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <path d="M13.4 58.6 A32 32 0 0 1 58.6 13.4 Z" fill={b} opacity={0.85} />
          <circle cx="36" cy="36" r="32" fill="none" stroke={b} strokeWidth={3} />
        </>
      );
    case "checker":
      return (
        <>
          <rect x="9" y="9" width="54" height="54" fill={a} />
          <rect x="9" y="9" width="27" height="27" fill={b} />
          <rect x="36" y="36" width="27" height="27" fill={b} />
        </>
      );
    case "pentagon":
      return (
        <>
          <path d="M36 4 L67 27 L55 63 L17 63 L5 27 Z" fill={a} />
          <path d="M36 4 L67 27 L55 63 L36 63 Z" fill={b} opacity={0.55} />
        </>
      );
    case "octagon":
      return (
        <>
          <path d="M24 5 H48 L67 24 V48 L48 67 H24 L5 48 V24 Z" fill={a} />
          <path d="M26 14 H46 L58 26 V46 L46 58 H26 L14 46 V26 Z" fill="none" stroke={b} strokeWidth={3.5} />
        </>
      );
    case "triangle":
      return (
        <>
          <path d="M36 5 L68 61 H4 Z" fill={a} />
          <path d="M36 25 L52 53 H20 Z" fill={b} />
        </>
      );
    case "ring":
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <circle cx="36" cy="36" r="23" fill="none" stroke={b} strokeWidth={4.5} />
          <circle cx="36" cy="36" r="12" fill={b} />
        </>
      );
    case "target":
    default:
      return (
        <>
          <circle cx="36" cy="36" r="32" fill={a} />
          <circle cx="36" cy="36" r="22" fill="none" stroke={b} strokeWidth={5} />
          <circle cx="36" cy="36" r="11" fill="none" stroke={b} strokeWidth={5} />
          <circle cx="36" cy="36" r="3" fill={b} />
        </>
      );
  }
}

const STAR_PATH = "M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.8 5.6 21.4 7 14.3 1.7 9.3l7.2-.9z";

// Şampiyonluk yıldızları: amblemin üstünde hafif kavisli yay (en çok 5, çok küçük amblemlerde gösterilmez).
function StarArc({ n, size }: { n: number; size: number }) {
  const ss = Math.max(8, Math.round(size * 0.22));
  const k = Math.min(n, 5);
  return (
    <span
      className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-start justify-center"
      style={{ top: -(ss + 3), gap: 1 }}
      aria-label={`${n} şampiyonluk`}
      role="img"
    >
      {Array.from({ length: k }, (_, i) => (
        <svg
          key={i}
          viewBox="0 0 24 24"
          width={ss}
          height={ss}
          style={{ marginTop: Math.abs(i - (k - 1) / 2) * Math.max(2, ss * 0.33), filter: "drop-shadow(0 1px 1px rgba(0,0,0,.4))" }}
        >
          <defs>
            <linearGradient id="starGold" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fff3b0" />
              <stop offset="1" stopColor="#d4a537" />
            </linearGradient>
          </defs>
          <path d={STAR_PATH} fill="url(#starGold)" stroke="#7a4b00" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      ))}
    </span>
  );
}

export function TeamEmblem({
  emblem,
  color1,
  color2,
  size = 72,
  stars = 0,
}: {
  emblem: EmblemId;
  color1: string;
  color2: string;
  size?: number;
  stars?: number;
}) {
  const base = <TeamEmblemBase emblem={emblem} color1={color1} color2={color2} size={size} />;
  if (!stars || size < 26) return base;
  const ss = Math.max(8, Math.round(size * 0.22));
  return (
    <span className="relative inline-block align-middle" style={{ marginTop: ss + 2 }}>
      <StarArc n={stars} size={size} />
      {base}
    </span>
  );
}

function TeamEmblemBase({
  emblem,
  color1,
  color2,
  size = 72,
}: {
  emblem: EmblemId;
  color1: string;
  color2: string;
  size?: number;
}) {
  // Harfli amblem ("harf:altigen:SB") — mevcut amblemlerden bağımsız, isteğe bağlı seçenek.
  const letter = parseLetterEmblem(emblem);
  if (letter) {
    return <LetterEmblem shape={letter.shape} text={letter.text} color1={color1} color2={color2} size={size} />;
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 72 72"
      role="img"
      aria-label="Takım amblemi"
    >
      {renderShape(emblem, color1, color2)}
    </svg>
  );
}
