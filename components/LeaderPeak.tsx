import { TeamEmblem } from "@/components/TeamEmblem";
import type { GazeteTeam } from "@/lib/gazete";

// "Zirvenin sahibi" görseli: gece dağı, lider en yüksek zirvede kendi amblemiyle,
// ikinci takım daha alçak zirvede; arada genel puan farkı yazar.
export function LeaderPeak({ leader, second, gap }: { leader: GazeteTeam; second: GazeteTeam; gap: number }) {
  const stars: [number, number, number][] = [
    [90, 60, 3], [240, 120, 2], [420, 50, 3], [700, 90, 2], [900, 40, 3], [1100, 110, 2], [1010, 200, 3], [150, 220, 2], [330, 200, 2], [780, 200, 2],
  ];
  const MOUNT = "-50,675 150,420 330,360 500,470 640,160 780,330 900,300 1050,420 1250,675";
  const gapText = gap === 0 ? "BAŞA BAŞ" : `+${gap} PUAN`;
  return (
    <div
      className="relative aspect-video w-full overflow-hidden rounded-lg"
      role="img"
      aria-label={`${leader.name} zirvede, ikinci ${second.name} ${gap} puan geride`}
    >
      <svg viewBox="0 0 1200 675" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="lp-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0b1330" />
            <stop offset="1" stopColor="#25356b" />
          </linearGradient>
          <clipPath id="lp-clip">
            <polygon points={MOUNT} />
          </clipPath>
        </defs>
        <rect width="1200" height="675" fill="url(#lp-sky)" />
        {stars.map(([x, y, r], i) => (
          <circle key={i} cx={x} cy={y} r={r} fill="#fff" opacity=".85" />
        ))}
        <polygon points={MOUNT} fill="#22346f" />
        <rect x="560" y="160" width="160" height="60" fill="#fff" clipPath="url(#lp-clip)" />
        <rect x="250" y="360" width="160" height="40" fill="#fff" clipPath="url(#lp-clip)" />
        {/* lider bayrağı */}
        <line x1="640" y1="160" x2="640" y2="65" stroke="#ddd" strokeWidth="5" />
        <polygon points="640,65 745,90 640,115" fill={leader.color1} stroke="#ffe9a6" strokeWidth="3" />
        {/* ikinci bayrak */}
        <line x1="330" y1="360" x2="330" y2="300" stroke="#ddd" strokeWidth="4" />
        <polygon points="330,300 395,315 330,330" fill={second.color1} stroke="#ffe9a6" strokeWidth="2" />
        {/* fark ölçüsü */}
        <line x1="150" y1="160" x2="1050" y2="160" stroke="#ffe9a6" strokeWidth="2" strokeDasharray="6 8" opacity=".6" />
        <line x1="150" y1="300" x2="1050" y2="300" stroke="#fff" strokeWidth="2" strokeDasharray="6 8" opacity=".35" />
        <path d="M135,165 V200 M135,300 V250" stroke="#ffe9a6" strokeWidth="3" />
        <rect x="45" y="205" width="180" height="42" rx="21" fill="#ffe9a6" />
        <text x="135" y="233" fontFamily="Arial Black, Arial, sans-serif" fontSize="21" fill="#0b1330" textAnchor="middle">
          {gapText}
        </text>
        <path d="M0,675 V620 Q300,590 600,630 T1200,610 V675Z" fill="#0b1330" />
      </svg>
      {/* bayraklardaki gerçek takım amblemleri */}
      <div className="pointer-events-none absolute" style={{ left: "55.4%", top: "13.4%", transform: "translate(-50%,-50%)" }}>
        <TeamEmblem emblem={leader.emblem} color1={leader.color1} color2={leader.color2} size={26} />
      </div>
      <div className="pointer-events-none absolute" style={{ left: "28.6%", top: "45.6%", transform: "translate(-50%,-50%)" }}>
        <TeamEmblem emblem={second.emblem} color1={second.color1} color2={second.color2} size={18} />
      </div>
      <div className="absolute bottom-[4%] left-[4%] right-[4%] flex justify-between text-[11px] font-bold uppercase tracking-wide text-[#ffe9a6]">
        <span className="max-w-[45%] truncate">{second.name}</span>
        <span className="max-w-[45%] truncate">{leader.name}</span>
      </div>
    </div>
  );
}
