"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchTeamsProgress, TeamProgress } from "@/lib/teamsProgress";

// Birbirinden olabildiğince ayrışan sabit renkler (takımın kendi rengi kullanılmaz).
// Renk, takım kimliğine göre sabit atanır: sıralama değişse de bir takımın rengi değişmez.
const PALETTE = [
  "#E41A1C", "#377EB8", "#2CA02C", "#FF7F00", "#984EA3", "#00B8D4",
  "#E7298A", "#8C564B", "#111111", "#C9A800", "#7F7F7F", "#008080",
];

function recolor(teams: TeamProgress[]): TeamProgress[] {
  const order = [...teams].sort((a, b) => a.userId.localeCompare(b.userId));
  const idx = new Map(order.map((t, i) => [t.userId, i]));
  return teams.map((t) => ({ ...t, color: PALETTE[(idx.get(t.userId) ?? 0) % PALETTE.length] }));
}

type Series = { team: TeamProgress; vals: (number | null)[]; last: number };

// Takım düğmeleri: dokununca çizgiyi aç/kapat
function TeamChips({
  series,
  hidden,
  toggle,
}: {
  series: Series[];
  hidden: Set<string>;
  toggle: (id: string) => void;
}) {
  return (
    <div className="mb-1 flex flex-wrap gap-1.5">
      {series.map((s) => {
        const off = hidden.has(s.team.userId);
        return (
          <button
            key={s.team.userId}
            type="button"
            onClick={() => toggle(s.team.userId)}
            aria-pressed={!off}
            className={`flex items-center gap-1 rounded-full border border-charcoal/20 px-2 py-0.5 text-[10px] font-semibold ${off ? "opacity-40" : ""}`}
          >
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.team.color }} />
            {s.team.name}
          </button>
        );
      })}
    </div>
  );
}

const W = 340;
const H = 250;
const X0 = 30;
const X1 = 322;
const YT = 18;
const YB = 205;

// "Sıralama yarışı" ve "Puan yarışı": tüm takımlar tek grafikte (sıralama üstte).
// startWeek-endWeek: eksenin aralığı (ör. 1-17). endWeek verilmezse oynanan son haftaya kadar.
export function TeamsRaceChart({
  startWeek = 1,
  endWeek,
  subtitle,
  meId,
}: {
  startWeek?: number;
  endWeek?: number;
  subtitle?: string;
  meId?: string;
}) {
  const [data, setData] = useState<{ teams: TeamProgress[]; lastWeek: number } | null>(null);
  const [hiddenRank, setHiddenRank] = useState<Set<string>>(new Set());
  const [shownPts, setShownPts] = useState<string[] | null>(null);
  const [pickedIds, setPickedIds] = useState<string[] | null>(null);

  useEffect(() => {
    fetchTeamsProgress().then((d) => setData({ ...d, teams: recolor(d.teams) }));
  }, []);

  const lastAxis = endWeek ?? Math.max(data?.lastWeek ?? 0, startWeek + 1);
  const weeks = useMemo(() => {
    const out: number[] = [];
    for (let w = startWeek; w <= lastAxis; w++) out.push(w);
    return out;
  }, [startWeek, lastAxis]);
  const playedUpTo = Math.min(lastAxis, data?.lastWeek ?? 0);
  const lastIdx = playedUpTo - startWeek;

  // Haftalık puanlar
  const pointSeries: Series[] = useMemo(() => {
    if (!data) return [];
    return data.teams
      .map((t) => {
        const vals: (number | null)[] = weeks.map((w) => (w > playedUpTo ? null : t.weekly[w] ?? 0));
        const last = vals.filter((v): v is number => v !== null).pop() ?? 0;
        return { team: t, vals, last };
      })
      .sort((a, b) => b.last - a.last);
  }, [data, weeks, playedUpTo]);

  // Her haftanın sonundaki genel sıralama (eksenin başından o haftaya kadar toplam puana göre)
  const rankSeries: Series[] = useMemo(() => {
    if (!data) return [];
    const cum = new Map<string, number[]>();
    for (const t of data.teams) {
      let run = 0;
      cum.set(
        t.userId,
        weeks.map((w) => {
          if (w <= playedUpTo) run += t.weekly[w] ?? 0;
          return run;
        })
      );
    }
    const ranks = new Map<string, (number | null)[]>(data.teams.map((t) => [t.userId, []]));
    weeks.forEach((w, i) => {
      if (w > playedUpTo) {
        for (const t of data.teams) ranks.get(t.userId)!.push(null);
        return;
      }
      const order = [...data.teams].sort(
        (a, b) => cum.get(b.userId)![i] - cum.get(a.userId)![i] || a.userId.localeCompare(b.userId)
      );
      order.forEach((t, r) => ranks.get(t.userId)!.push(r + 1));
    });
    return data.teams
      .map((t) => {
        const vals = ranks.get(t.userId)!;
        const last = vals.filter((v): v is number => v !== null).pop() ?? 0;
        return { team: t, vals, last };
      })
      .sort((a, b) => a.last - b.last);
  }, [data, weeks, playedUpTo]);

  // Haftalık sıralama: her haftanın KENDİ sıralaması (o hafta kaçıncı oldu).
  // Eşitlikte o ana kadarki toplam puan, o da eşitse takım kimliği belirler.
  const weeklyRanks = useMemo(() => {
    const out = new Map<string, (number | null)[]>();
    if (!data) return out;
    for (const t of data.teams) out.set(t.userId, []);
    const run = new Map<string, number>(data.teams.map((t) => [t.userId, 0]));
    weeks.forEach((w) => {
      if (w > playedUpTo) {
        for (const t of data.teams) out.get(t.userId)!.push(null);
        return;
      }
      for (const t of data.teams) run.set(t.userId, run.get(t.userId)! + (t.weekly[w] ?? 0));
      const order = [...data.teams].sort(
        (a, b) =>
          (b.weekly[w] ?? 0) - (a.weekly[w] ?? 0) ||
          run.get(b.userId)! - run.get(a.userId)! ||
          a.userId.localeCompare(b.userId)
      );
      order.forEach((t, r) => out.get(t.userId)!.push(r + 1));
    });
    return out;
  }, [data, weeks, playedUpTo]);

  if (!data || playedUpTo < startWeek + 1) return null; // en az 2 hafta puan olmadan çizilmez

  const X = (i: number) => X0 + ((X1 - X0) * i) / Math.max(weeks.length - 1, 1);
  const toggler = (set: Set<string>, setter: (s: Set<string>) => void) => (id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setter(n);
  };

  const weekAxis = weeks.map((w, i) => (
    <text key={w} x={X(i)} y={YB + 15} textAnchor="middle" fontSize="9" fill={w <= playedUpTo ? "#999" : "#ccc"}>
      {w}
    </text>
  ));

  // --- Sıralama yarışı ---
  const nTeams = Math.max(data.teams.length, 2);
  const YR = (r: number) => YT + ((YB - YT) * (r - 1)) / (nTeams - 1);
  const visibleRank = rankSeries.filter((s) => !hiddenRank.has(s.team.userId));

  // --- Haftalık sıralama (seçilen takım) ---
  const defaultTeam =
    data.teams.find((t) => t.userId === meId) ?? rankSeries[0]?.team;
  const selectedTeams = (pickedIds
    ? data.teams.filter((t) => pickedIds.includes(t.userId))
    : defaultTeam
    ? [defaultTeam]
    : []);
  const selectedIds = selectedTeams.map((t) => t.userId);
  const toggleTeam = (id: string) => {
    const cur = selectedIds;
    if (cur.includes(id)) {
      if (cur.length === 1) return; // en az bir takım seçili kalsın
      setPickedIds(cur.filter((x) => x !== id));
    } else {
      setPickedIds([...cur, id]);
    }
  };
  const showRankLabels = selectedTeams.length <= 2;

  // --- Puan yarışı ---
  const defaultPtsId = (data.teams.find((t) => t.userId === meId) ?? pointSeries[0]?.team)?.userId;
  const shownPtsIds = shownPts ?? (defaultPtsId ? [defaultPtsId] : []);
  const hiddenPts = new Set(pointSeries.map((s) => s.team.userId).filter((id) => !shownPtsIds.includes(id)));
  const togglePts = (id: string) => {
    if (shownPtsIds.includes(id)) {
      if (shownPtsIds.length === 1) return; // en az bir takım kalsın
      setShownPts(shownPtsIds.filter((x) => x !== id));
    } else setShownPts([...shownPtsIds, id]);
  };
  const visiblePts = pointSeries.filter((s) => !hiddenPts.has(s.team.userId));
  const all = visiblePts.flatMap((s) => s.vals.filter((v): v is number => v !== null));
  const vmax = Math.max(...all, 10);
  const YP = (v: number) => YB - ((YB - YT) * v) / vmax;
  const step = vmax > 250 ? 100 : 50;
  const grid: number[] = [];
  for (let g = 0; g <= vmax; g += step) grid.push(g);
  const showLabels = visiblePts.length <= 3;

  return (
    <>
      <div className="rounded-lg border border-charcoal/10 bg-white p-3">
        <p className="font-display text-sm font-semibold">Sıralama yarışı</p>
        <p className="mb-2 text-[11px] text-foreground/40">
          {subtitle ?? "Haftalar"} · Her haftanın sonunda sıralaman (1 = lider) · Senin takımın kalın çizgi
        </p>
        <TeamChips series={rankSeries} hidden={hiddenRank} toggle={toggler(hiddenRank, setHiddenRank)} />
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
          <title>Takımların sıralama yarışı grafiği</title>
          {Array.from({ length: nTeams }, (_, i) => i + 1).map((r) => (
            <g key={r}>
              <line x1={X0} x2={X1} y1={YR(r)} y2={YR(r)} stroke="#ece7d6" />
              <text x={X0 - 6} y={YR(r) + 3.5} textAnchor="end" fontSize="9.5" fontWeight="600" fill="#999">
                {r}
              </text>
            </g>
          ))}
          {weekAxis}
          {[...visibleRank].reverse().map((s) => {
            const mine = s.team.userId === meId;
            const pts = s.vals
              .map((v, i) => (v === null ? null : `${X(i).toFixed(1)},${YR(v).toFixed(1)}`))
              .filter((p): p is string => p !== null)
              .join(" ");
            return (
              <g key={s.team.userId}>
                <polyline
                  points={pts}
                  fill="none"
                  stroke={s.team.color}
                  strokeWidth={mine ? 3.2 : 1.8}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <circle cx={X(lastIdx)} cy={YR(s.vals[lastIdx] as number)} r={mine ? 4 : 3} fill={s.team.color} />
              </g>
            );
          })}
        </svg>
      </div>

      {selectedTeams.length > 0 && (
        <div className="rounded-lg border border-charcoal/10 bg-white p-3">
          <p className="font-display text-sm font-semibold">
            Haftalık sıralama{selectedTeams.length === 1 ? ` · ${selectedTeams[0].name}` : ""}
          </p>
          <p className="mb-2 text-[11px] text-foreground/40">
            {subtitle ?? "Haftalar"} · Her haftanın kendi sıralaması · Birden fazla takım seçebilirsin
          </p>
          <div className="mb-1 flex flex-wrap gap-1.5">
            {rankSeries.map((s) => {
              const on = selectedIds.includes(s.team.userId);
              return (
                <button
                  key={s.team.userId}
                  type="button"
                  onClick={() => toggleTeam(s.team.userId)}
                  aria-pressed={on}
                  className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    on ? "border-pitch bg-pitch text-ivory" : "border-charcoal/20 text-charcoal opacity-70"
                  }`}
                >
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.team.color }} />
                  {s.team.name}
                </button>
              );
            })}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
            <title>Haftalık sıralama grafiği</title>
            {Array.from({ length: nTeams }, (_, i) => i + 1).map((r) => (
              <g key={r}>
                <line x1={X0} x2={X1} y1={YR(r)} y2={YR(r)} stroke="#ece7d6" />
                <text x={X0 - 6} y={YR(r) + 3.5} textAnchor="end" fontSize="9.5" fontWeight="600" fill="#999">
                  {r}
                </text>
              </g>
            ))}
            {weekAxis}
            {selectedTeams.map((team) => {
              const ranks = weeklyRanks.get(team.userId) ?? [];
              const pts = ranks
                .map((v, i) => (v === null ? null : `${X(i).toFixed(1)},${YR(v).toFixed(1)}`))
                .filter((p): p is string => p !== null)
                .join(" ");
              return (
                <g key={team.userId}>
                  <polyline points={pts} fill="none" stroke={team.color} strokeWidth="2.4" strokeLinejoin="round" />
                  {ranks.map((v, i) =>
                    v === null ? null : (
                      <g key={i}>
                        <circle cx={X(i)} cy={YR(v)} r={showRankLabels ? 4 : 3} fill={team.color} />
                        {showRankLabels && (
                          <text x={X(i)} y={YR(v) - 8} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={team.color}>
                            {v}
                          </text>
                        )}
                      </g>
                    )
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      <div className="rounded-lg border border-charcoal/10 bg-white p-3">
        <p className="font-display text-sm font-semibold">Puan yarışı</p>
        <p className="mb-2 text-[11px] text-foreground/40">
          {subtitle ?? "Haftalar"} · Haftalık puan · Senin takımın kalın çizgi
        </p>
        <TeamChips series={pointSeries} hidden={hiddenPts} toggle={togglePts} />
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img">
          <title>Takımların puan yarışı grafiği</title>
          {grid.map((g) => (
            <g key={g}>
              <line x1={X0} x2={X1} y1={YP(g)} y2={YP(g)} stroke="#ece7d6" />
              <text x={X0 - 5} y={YP(g) + 3} textAnchor="end" fontSize="8.5" fill="#aaa">
                {g}
              </text>
            </g>
          ))}
          {weekAxis}
          {[...visiblePts].reverse().map((s) => {
            const mine = s.team.userId === meId;
            const pts = s.vals
              .map((v, i) => (v === null ? null : `${X(i).toFixed(1)},${YP(v).toFixed(1)}`))
              .filter((p): p is string => p !== null)
              .join(" ");
            return (
              <g key={s.team.userId}>
                <polyline points={pts} fill="none" stroke={s.team.color} strokeWidth={mine ? 3 : 1.8} strokeLinejoin="round" />
                {showLabels ? (
                  s.vals.map((v, i) =>
                    v === null ? null : (
                      <g key={i}>
                        <circle cx={X(i)} cy={YP(v)} r="3" fill={s.team.color} />
                        <text x={X(i)} y={YP(v) - 7} textAnchor="middle" fontSize="9" fontWeight="700" fill={s.team.color}>
                          {v}
                        </text>
                      </g>
                    )
                  )
                ) : (
                  <circle cx={X(lastIdx)} cy={YP(s.vals[lastIdx] as number)} r={mine ? 3.5 : 2.5} fill={s.team.color} />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}
