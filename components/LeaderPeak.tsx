"use client";

import { useEffect, useRef, useState } from "react";
import { TeamEmblem } from "@/components/TeamEmblem";
import type { GazeteTeam } from "@/lib/gazete";

// "Zirvenin sahibi" görseli: gece dağı, lider en yüksek zirvede büyük bayrağında kendi amblemiyle,
// ikinci takım daha alçak zirvede; arada genel puan farkı yazar.
const MOUNT = "-50,675 150,530 330,420 500,530 640,250 780,420 900,370 1050,480 1250,675";
const STARS: [number, number, number][] = [
  [90, 60, 3], [240, 120, 2], [920, 40, 3], [1100, 110, 2], [1010, 200, 3], [150, 220, 2], [480, 60, 2], [300, 40, 2],
];
// bayrak yerleşimi (1200x675 çizim birimi)
const L = { x: 640, peak: 250, pole: 80, w: 230, h: 130, em: 96 };
const S = { x: 330, peak: 420, pole: 304, w: 150, h: 86, em: 62 };

export function LeaderPeak({ leader, second, gap }: { leader: GazeteTeam; second: GazeteTeam; gap: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth || 600);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = width / 1200;
  const gapText = gap === 0 ? "BAŞA BAŞ" : `+${gap} PUAN`;
  const mid = (L.peak + S.peak) / 2;

  const emblemAt = (cx: number, cy: number, size: number, t: GazeteTeam) => (
    <div
      className="pointer-events-none absolute flex items-center justify-center rounded-full bg-white/95"
      style={{
        left: cx * k,
        top: cy * k,
        width: (size + 14) * k,
        height: (size + 14) * k,
        transform: "translate(-50%,-50%)",
      }}
    >
      <TeamEmblem emblem={t.emblem} color1={t.color1} color2={t.color2} size={Math.max(16, Math.round(size * k))} />
    </div>
  );

  return (
    <div
      ref={ref}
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
        {STARS.map(([x, y, r], i) => (
          <circle key={i} cx={x} cy={y} r={r} fill="#fff" opacity=".85" />
        ))}
        <polygon points={MOUNT} fill="#22346f" />
        <rect x={L.x - 90} y={L.peak} width="180" height="60" fill="#fff" clipPath="url(#lp-clip)" />
        <rect x={S.x - 90} y={S.peak} width="180" height="42" fill="#fff" clipPath="url(#lp-clip)" />
        {/* fark ölçüsü */}
        <line x1="150" y1={L.peak} x2="1050" y2={L.peak} stroke="#ffe9a6" strokeWidth="2" strokeDasharray="6 8" opacity=".6" />
        <line x1="150" y1={S.peak} x2="1050" y2={S.peak} stroke="#fff" strokeWidth="2" strokeDasharray="6 8" opacity=".35" />
        <path d={`M135,${L.peak + 5} V${mid - 28} M135,${S.peak} V${mid + 28}`} stroke="#ffe9a6" strokeWidth="3" />
        <rect x="45" y={mid - 21} width="180" height="42" rx="21" fill="#ffe9a6" />
        <text x="135" y={mid + 8} fontFamily="Arial Black, Arial, sans-serif" fontSize="21" fill="#0b1330" textAnchor="middle">
          {gapText}
        </text>
        {/* ikinci bayrak */}
        <line x1={S.x} y1={S.peak} x2={S.x} y2={S.pole} stroke="#ddd" strokeWidth="5" />
        <rect x={S.x} y={S.pole} width={S.w} height={S.h} rx="5" fill={second.color1} stroke="#ffe9a6" strokeWidth="3" />
        {/* lider bayrağı */}
        <line x1={L.x} y1={L.peak} x2={L.x} y2={L.pole} stroke="#ddd" strokeWidth="6" />
        <rect x={L.x} y={L.pole} width={L.w} height={L.h} rx="6" fill={leader.color1} stroke="#ffe9a6" strokeWidth="4" />
        <path d="M0,675 V630 Q300,600 600,640 T1200,620 V675Z" fill="#0b1330" />
      </svg>
      {emblemAt(L.x + L.w / 2, L.pole + L.h / 2, L.em, leader)}
      {emblemAt(S.x + S.w / 2, S.pole + S.h / 2, S.em, second)}
      <div className="absolute bottom-[3%] left-[4%] right-[4%] flex justify-between font-bold uppercase tracking-wide text-[#ffe9a6]" style={{ fontSize: Math.max(10, 36 * k) }}>
        <span className="max-w-[45%] truncate">{second.name}</span>
        <span className="max-w-[45%] truncate">{leader.name}</span>
      </div>
    </div>
  );
}
