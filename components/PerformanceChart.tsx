"use client";

import { useEffect, useState } from "react";
import { WeeklyPoint } from "@/lib/gameweekResult";
import { fetchUserWeeklyRanks } from "@/lib/weeklyRanks";

// maxByWeek: hafta numarası -> o haftada alınabilecek en yüksek puan (isteğe bağlı).
// Verilirse grafiğe altın renkli kesikli ikinci bir çizgi eklenir.
export function PerformanceChart({
  data: allData,
  maxByWeek,
  userId,
}: {
  data: WeeklyPoint[];
  maxByWeek?: Record<number, number>;
  userId?: string; // verilirse altta "Haftalık sıra" şeridi çizilir
}) {
  // Sezon yarısı: 1. yarı = 1-17. haftalar, 2. yarı = 18-34. haftalar. Açılışta en son oynanan haftanın yarısı.
  const lastWeekNo = allData.length ? Math.max(...allData.map((d) => d.weekNumber)) : 1;
  const [half, setHalf] = useState<1 | 2>(lastWeekNo > 17 ? 2 : 1);
  const data = allData.filter((d) => (half === 1 ? d.weekNumber <= 17 : d.weekNumber >= 18));
  const [rankInfo, setRankInfo] = useState<{ ranks: Record<number, number>; teamCount: number } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchUserWeeklyRanks(userId)
      .then((d) => { if (!cancelled) setRankInfo(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [userId]);

  const halfButtons = (
    <div className="mb-2 flex gap-1.5">
      {([1, 2] as const).map((h) => (
        <button
          key={h}
          type="button"
          onClick={() => setHalf(h)}
          aria-pressed={half === h}
          className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${
            half === h ? "border-pitch bg-pitch text-ivory" : "border-charcoal/20 text-charcoal"
          }`}
        >
          Sezon {h}. Yarı
        </button>
      ))}
    </div>
  );

  if (data.length < 2) {
    return (
      <div className="rounded-lg border border-charcoal/10 bg-white p-4">
        <p className="font-display mb-1 text-sm font-semibold">Haftalık formun</p>
        {halfButtons}
        <p className="text-center text-xs text-foreground/50">
          {allData.length < 2
            ? "En az 2 hafta tamamlanınca formun burada bir grafikle görünecek."
            : `Sezon ${half}. yarıda henüz yeterli hafta yok.`}
        </p>
      </div>
    );
  }

  const width = 320;
  const baseHeight = 130;
  const padX = 24;
  const padTop = 24;
  const padBottom = 24;
  const hasRank = !!rankInfo && data.some((d) => rankInfo.ranks[d.weekNumber] !== undefined);
  const stripH = hasRank ? 74 : 0;
  const height = baseHeight + stripH; // toplam yükseklik
  const areaBottom = baseHeight - padBottom; // puan alanının tabanı (eksen çizgisi)
  const rankTop = baseHeight - 6 + 14; // şeridin üst sınırı
  const rankBottom = rankTop + 40;
  const nTeams = Math.max(rankInfo?.teamCount ?? 2, 2);
  const yRank = (rk: number) => rankTop + ((rankBottom - rankTop) * (rk - 1)) / (nTeams - 1);

  const maxValues = maxByWeek ? data.map((d) => maxByWeek[d.weekNumber]) : [];
  const hasMax = maxByWeek !== undefined && maxValues.some((v) => v !== undefined);

  const allValues = [
    ...data.map((d) => d.points),
    ...(hasMax ? maxValues.filter((v): v is number => v !== undefined) : []),
  ];
  const maxPoints = Math.max(...allValues, 1);
  const minPoints = Math.min(...data.map((d) => d.points), 0);
  const range = maxPoints - minPoints || 1;
  const stepX = (width - padX * 2) / (data.length - 1);
  const yOf = (v: number) => padTop + (1 - (v - minPoints) / range) * (baseHeight - padTop - padBottom);

  const points = data.map((d, i) => ({ x: padX + i * stepX, y: yOf(d.points), ...d }));
  const maxPts = hasMax
    ? data
        .map((d, i) => (maxByWeek![d.weekNumber] !== undefined ? { x: padX + i * stepX, y: yOf(maxByWeek![d.weekNumber]), v: maxByWeek![d.weekNumber], weekNumber: d.weekNumber } : null))
        .filter((p): p is { x: number; y: number; v: number; weekNumber: number } => p !== null)
    : [];

  const polyline = points.map((p) => `${p.x},${p.y}`).join(" ");
  const maxPolyline = maxPts.map((p) => `${p.x},${p.y}`).join(" ");
  const lastIndex = points.length - 1;
  const lastMax = maxPts.length > 0 && maxPts[maxPts.length - 1].weekNumber === data[lastIndex].weekNumber ? maxPts[maxPts.length - 1] : null;

  return (
    <div className="rounded-lg border border-charcoal/10 bg-white p-4">
      <p className="font-display mb-1 text-sm font-semibold">Haftalık formun</p>
      <p className="mb-2 text-[11px] text-foreground/40">Sezon {half}. yarı · {data.length} hafta</p>
      {halfButtons}
      {(hasMax || hasRank) && (
        <div className="mb-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[10.5px] text-foreground/60">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-5 border-t-[3px] border-[#0F3D2E]" /> Senin puanın
          </span>
          {hasMax && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-5 border-t-2 border-dashed border-[#C9972B]" /> Alınabilecek en yüksek puan
            </span>
          )}
          {hasRank && (
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#2F6FDB]" /> Haftalık sıran
            </span>
          )}
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img">
        <title>Haftalık puan grafiği</title>
        <line
          x1={padX}
          y1={areaBottom}
          x2={width - padX}
          y2={areaBottom}
          stroke="#e5e2d9"
          strokeWidth="1"
        />
        {hasMax && maxPts.length > 1 && (
          <>
            <polyline points={maxPolyline} fill="none" stroke="#C9972B" strokeWidth="1.5" strokeDasharray="4 3" />
            {maxPts.map((p) => (
              <circle key={p.weekNumber} cx={p.x} cy={p.y} r="2.5" fill="#faf8f0" stroke="#C9972B" strokeWidth="1.2">
                <title>{`${p.weekNumber}. hafta alınabilecek en yüksek puan: ${p.v}`}</title>
              </circle>
            ))}
            {lastMax && (
              <text x={lastMax.x} y={lastMax.y - 7} fontSize="10" fill="#A67B1E" fontWeight="700" textAnchor="middle">
                {lastMax.v}
              </text>
            )}
          </>
        )}
        <polyline points={polyline} fill="none" stroke="#0F3D2E" strokeWidth="2" />
        {points.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={i === lastIndex ? 5 : 4}
            fill={i === lastIndex ? "#D4A537" : "#0F3D2E"}
          />
        ))}
        {points.map((p, i) => (
          <text
            key={i}
            x={p.x}
            y={p.y - 10}
            fontSize="11"
            fill={i === lastIndex ? "#D4A537" : "#0F3D2E"}
            fontWeight="600"
            textAnchor="middle"
          >
            {p.points}
          </text>
        ))}
        {hasRank && rankInfo && (
          <g>
            <text x={padX - 12} y={rankTop - 10} fontSize="9" fill="#2F6FDB" fontWeight="600">Haftalık sıra</text>
            <line x1={padX - 10} x2={width - padX + 10} y1={rankTop - 4} y2={rankTop - 4} stroke="#ece7d6" />
            <line x1={padX - 10} x2={width - padX + 10} y1={rankBottom + 4} y2={rankBottom + 4} stroke="#ece7d6" />
            <polyline
              points={points
                .filter((p) => rankInfo.ranks[p.weekNumber] !== undefined)
                .map((p) => `${p.x},${yRank(rankInfo.ranks[p.weekNumber])}`)
                .join(" ")}
              fill="none"
              stroke="#2F6FDB"
              strokeWidth="1.6"
            />
            {points.map((p) => {
              const rk = rankInfo.ranks[p.weekNumber];
              if (rk === undefined) return null;
              return (
                <g key={p.weekNumber}>
                  <circle cx={p.x} cy={yRank(rk)} r="7" fill="#2F6FDB">
                    <title>{`${p.weekNumber}. hafta sıran: ${rk}`}</title>
                  </circle>
                  <text x={p.x} y={yRank(rk) + 3.2} fontSize="9" fontWeight="700" fill="#fff" textAnchor="middle">
                    {rk}
                  </text>
                </g>
              );
            })}
          </g>
        )}
        {points.map((p, i) => (
          <text
            key={i}
            x={p.x}
            y={height - 6}
            fontSize="9"
            fill="#999"
            textAnchor="middle"
          >
            {p.weekNumber}
          </text>
        ))}
      </svg>
    </div>
  );
}
