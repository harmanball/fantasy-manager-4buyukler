import type { PeriodRow } from "@/lib/leaderboard";

// Kadro sayfası istatistik panosu: 2×2 kart + "alınabilecek puan" ilerleme çubuğu.
function Delta({ d, unit = "basamak", light }: { d: number | null | undefined; unit?: string; light?: boolean }) {
  if (d === null || d === undefined) return null;
  if (d === 0) return <em className={`text-[10px] font-bold not-italic ${light ? "text-white/70" : "text-foreground/50"}`}>= değişmedi</em>;
  const up = d > 0;
  return (
    <em className={`text-[10px] font-bold not-italic ${up ? (light ? "text-[#7dff9a]" : "text-green-700") : "text-red-700"}`}>
      {up ? "▲" : "▼"} {Math.abs(d)} {unit}
    </em>
  );
}

const nf = (n: number | null) => (n === null ? "—" : n.toLocaleString("tr-TR"));

export function RankStats({
  overallRank,
  weeklyRank,
  overallTotal,
  weekTotal,
  weekMax,
  overallDelta,
  weeklyDelta,
  periods,
}: {
  overallRank: number | null;
  weeklyRank: number | null;
  overallTotal: number | null;
  weekTotal: number | null;
  weekMax: number | null;
  overallDelta?: number | null; // + yükseldi, − düştü (bir önceki haftaya göre)
  weeklyDelta?: number | null;
  periods?: PeriodRow[];
}) {
  const pct = weekTotal !== null && weekMax ? Math.max(0, Math.min(100, Math.round((weekTotal / weekMax) * 100))) : null;
  const tile = "rounded-xl border border-[#e0d8bf] bg-white px-3 py-2.5";
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-gradient-to-br from-[#0f3d2e] to-[#1b6b46] px-3 py-2.5 text-white">
          <small className="block text-[10px] text-[#a9c3b5]">Genel lig sıralaman</small>
          <b className="block font-serif text-[26px] font-black leading-tight">{overallRank !== null ? `#${overallRank}` : "—"}</b>
          <Delta d={overallDelta} light />
        </div>
        <div className={tile}>
          <small className="block text-[10px] text-foreground/60">Bu haftaki lig sıralaman</small>
          <b className="block font-serif text-[26px] font-black leading-tight text-charcoal">{weeklyRank !== null ? `#${weeklyRank}` : "—"}</b>
          <Delta d={weeklyDelta} />
        </div>
        <div className={tile}>
          <small className="block text-[10px] text-foreground/60">Genel toplam puanın</small>
          <b className="block font-serif text-[26px] font-black leading-tight text-charcoal">{nf(overallTotal)}</b>
          <em className="text-[10px] font-bold not-italic text-green-700">sezon boyu</em>
        </div>
        <div className={tile}>
          <small className="block text-[10px] text-foreground/60">Bu haftaki puanın</small>
          <b className="block font-serif text-[26px] font-black leading-tight text-charcoal">{nf(weekTotal)}</b>
          <em className="text-[10px] font-bold not-italic text-green-700">haftalık</em>
        </div>
      </div>
      <div className={tile}>
        <div className="flex justify-between text-[10.5px] text-foreground/60">
          <span>Bu hafta alınabilecek en yüksek puan</span>
          <b className="text-charcoal">{nf(weekMax)}</b>
        </div>
        <div className="mt-1.5 h-3 overflow-hidden rounded-md bg-[#eee6cf]">
          <div className="h-full rounded-md bg-gradient-to-r from-[#1b6b46] to-[#d4a537]" style={{ width: `${pct ?? 0}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[10.5px] text-foreground/60">
          <span>
            Sen: <b className="text-charcoal">{nf(weekTotal)}</b>
          </span>
          {pct !== null && (
            <span>
              Verimlilik <b className="text-charcoal">%{pct}</b>
            </span>
          )}
        </div>
      </div>
      {periods && periods.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[10px] font-extrabold tracking-[0.14em] text-[#8a6a1e]">SIRALAMA VE PUAN ÖZETİ</p>
          <div className="overflow-hidden rounded-xl border border-[#e0d8bf] bg-white">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-pitch text-[10px] font-bold tracking-wider text-white">
                  <th className="px-2 py-2 text-left">DÖNEM</th>
                  <th className="px-2 py-2 text-right">SIRA</th>
                  <th className="px-2 py-2 text-right">PUAN</th>
                  <th className="px-2 py-2 text-right">LİDERE FARK</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((r) => (
                  <tr key={r.key} className={`border-t border-[#eee6cf] ${r.key === "season" ? "bg-gold/10" : ""}`}>
                    <td className="px-2 py-2.5 font-extrabold">{r.label}</td>
                    {r.started ? (
                      <>
                        <td className="px-2 py-2.5 text-right font-serif text-[17px] font-black">#{r.rank}</td>
                        <td className="px-2 py-2.5 text-right font-serif text-[17px] font-black">{nf(r.points)}</td>
                        <td className={`px-2 py-2.5 text-right font-semibold ${r.gap === 0 ? "text-green-700" : "text-red-700"}`}>
                          {r.gap === 0 ? "Lider" : `−${nf(Math.abs(r.gap ?? 0))}`}
                        </td>
                      </>
                    ) : (
                      <td colSpan={3} className="px-2 py-2.5 text-right text-[11px] font-semibold text-foreground/50">
                        Başlamadı
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
