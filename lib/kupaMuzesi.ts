import { supabase } from "./supabase";
import { DEFAULT_COLOR1, DEFAULT_COLOR2, EmblemId, DEFAULT_EMBLEM } from "./emblems";

// Sezon yapısı: 18 takımlı lig, 34 hafta. 1. yarı = 1-17, 2. yarı = 18-34.
export const SEASON_LABEL = "2026 – 2027";
export const HALF1_END = 17;
export const HALF2_START = 18;
export const SEASON_END = 34;

export type TrophyKey = "half1" | "half2" | "season";

export interface ChampionStats {
  userId: string;
  name: string;
  emblem: EmblemId;
  color1: string;
  color2: string;
  total: number;
  gap: number; // ikinciyle puan farkı (ikinci yoksa 0)
  second: { name: string; gap: number } | null; // 2. takım ve onunla fark
  third: { name: string; gap: number } | null; // 3. takım ve onunla fark
  playerCount: number | null; // dönemde kadrosunda yer alan farklı oyuncu sayısı
  captainCount: number | null; // dönemde kullandığı farklı kaptan sayısı
  weeksLeader: number; // dönem içinde toplam puanda lider olduğu hafta sayısı
  bestWeek: number;
  bestWeekNo: number;
  weeklyWins: number; // haftalık birincilik sayısı
  avg: number; // oynanan hafta başına ortalama
  series: number[]; // kümülatif puan (hafta hafta)
  seriesSecond: number[]; // ikincinin kümülatif puanı
}

export interface Trophy {
  key: TrophyKey;
  title: string;
  startWeek: number;
  endWeek: number;
  done: boolean; // dönemin son haftası kapandı mı → kupa verildi
  weeksPlayed: number;
  weeksLeft: number;
  champion: ChampionStats | null; // done ise şampiyon, değilse şu anki lider
}

interface Profile {
  id: string;
  username: string;
  squad_name: string | null;
  emblem: EmblemId | null;
  team_color1: string | null;
  team_color2: string | null;
}

function buildTrophy(
  key: TrophyKey,
  title: string,
  startWeek: number,
  endWeek: number,
  profiles: Profile[],
  weekNos: number[], // puanı girilmiş hafta numaraları (sıralı)
  scores: Map<number, Map<string, number>>, // hafta no -> kullanıcı -> puan
  closedWeeks: Set<number>
): Trophy {
  const weeks = weekNos.filter((w) => w >= startWeek && w <= endWeek);
  const done = closedWeeks.has(endWeek);
  const lastPlayed = weeks.length ? weeks[weeks.length - 1] : startWeek - 1;
  const base = {
    key,
    title,
    startWeek,
    endWeek,
    done,
    weeksPlayed: weeks.length,
    weeksLeft: Math.max(0, endWeek - lastPlayed),
  };
  if (weeks.length === 0) return { ...base, champion: null };

  const totals = new Map<string, number>();
  const best = new Map<string, { pts: number; wk: number }>();
  const wins = new Map<string, number>();
  for (const w of weeks) {
    const m = scores.get(w)!;
    const max = Math.max(...m.values());
    for (const [u, p] of m) {
      totals.set(u, (totals.get(u) ?? 0) + p);
      const b = best.get(u);
      if (!b || p > b.pts) best.set(u, { pts: p, wk: w });
      if (p === max) wins.set(u, (wins.get(u) ?? 0) + 1);
    }
  }

  const byId = new Map(profiles.map((p) => [p.id, p]));
  const ranked = [...totals.keys()]
    .filter((u) => byId.has(u))
    .sort(
      (a, b) =>
        totals.get(b)! - totals.get(a)! ||
        (best.get(b)?.pts ?? 0) - (best.get(a)?.pts ?? 0) ||
        (wins.get(b) ?? 0) - (wins.get(a) ?? 0)
    );
  if (ranked.length === 0) return { ...base, champion: null };

  const c = ranked[0];
  const s = ranked[1];
  const th = ranked[2];
  const nameOf = (id: string) => byId.get(id)!.squad_name || byId.get(id)!.username;
  const prof = byId.get(c)!;

  const series: number[] = [];
  const seriesSecond: number[] = [];
  let cumC = 0;
  let cumS = 0;
  let weeksLeader = 0;
  const cum = new Map<string, number>();
  for (const w of weeks) {
    const m = scores.get(w)!;
    for (const [u, p] of m) if (byId.has(u)) cum.set(u, (cum.get(u) ?? 0) + p);
    cumC += m.get(c) ?? 0;
    if (s) cumS += m.get(s) ?? 0;
    series.push(cumC);
    seriesSecond.push(cumS);
    if (cumC >= Math.max(...cum.values())) weeksLeader += 1;
  }

  return {
    ...base,
    champion: {
      userId: c,
      name: prof.squad_name || prof.username,
      emblem: (prof.emblem ?? DEFAULT_EMBLEM) as EmblemId,
      color1: prof.team_color1 || DEFAULT_COLOR1,
      color2: prof.team_color2 || DEFAULT_COLOR2,
      total: totals.get(c)!,
      gap: s ? totals.get(c)! - totals.get(s)! : 0,
      second: s ? { name: nameOf(s), gap: totals.get(c)! - totals.get(s)! } : null,
      third: th ? { name: nameOf(th), gap: totals.get(c)! - totals.get(th)! } : null,
      playerCount: null,
      captainCount: null,
      weeksLeader,
      bestWeek: best.get(c)?.pts ?? 0,
      bestWeekNo: best.get(c)?.wk ?? 0,
      weeklyWins: wins.get(c) ?? 0,
      avg: Math.round((totals.get(c)! / weeks.length) * 10) / 10,
      series,
      seriesSecond,
    },
  };
}

// Kupa Müzesi: 1. yarı, 2. yarı ve sezon şampiyonu (ya da yarış sürüyorsa şu anki lider).
export async function fetchTrophies(): Promise<Trophy[]> {
  const [{ data: profs }, { data: gws }, { data: sc }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, username, squad_name, emblem, team_color1, team_color2")
      .eq("approved", true),
    supabase.from("gameweeks").select("id, week_number, status"),
    supabase.from("user_gameweek_scores").select("user_id, gameweek_id, points").range(0, 9999),
  ]);

  const weekNoById = new Map<number, number>();
  const closedWeeks = new Set<number>();
  for (const g of gws ?? []) {
    weekNoById.set(g.id as number, g.week_number as number);
    if (g.status === "finished") closedWeeks.add(g.week_number as number);
  }

  const scores = new Map<number, Map<string, number>>();
  for (const r of sc ?? []) {
    const wn = weekNoById.get(r.gameweek_id as number);
    if (!wn) continue;
    if (!scores.has(wn)) scores.set(wn, new Map());
    const m = scores.get(wn)!;
    m.set(r.user_id as string, (m.get(r.user_id as string) ?? 0) + ((r.points as number) ?? 0));
  }
  const weekNos = [...scores.keys()].sort((a, b) => a - b);
  const profiles = (profs ?? []) as Profile[];

  const trophies = [
    buildTrophy("half1", "1. Yarı Şampiyonu", 1, HALF1_END, profiles, weekNos, scores, closedWeeks),
    buildTrophy("half2", "2. Yarı Şampiyonu", HALF2_START, SEASON_END, profiles, weekNos, scores, closedWeeks),
    buildTrophy("season", "Sezon Şampiyonu", 1, SEASON_END, profiles, weekNos, scores, closedWeeks),
  ];

  // Kazanılmış kupalar için şampiyonun kadro/kaptan çeşitliliği (user_picks).
  await Promise.all(
    trophies.map(async (t) => {
      if (!t.done || !t.champion) return;
      const gwIds = (gws ?? [])
        .filter((g) => (g.week_number as number) >= t.startWeek && (g.week_number as number) <= t.endWeek)
        .map((g) => g.id as number);
      if (gwIds.length === 0) return;
      const { data: picks, error } = await supabase
        .from("user_picks")
        .select("player_id, is_captain")
        .eq("user_id", t.champion.userId)
        .in("gameweek_id", gwIds)
        .range(0, 9999);
      if (error || !picks) return;
      t.champion.playerCount = new Set(picks.map((p) => p.player_id as string)).size;
      t.champion.captainCount = new Set(
        picks.filter((p) => p.is_captain).map((p) => p.player_id as string)
      ).size;
    })
  );

  return trophies;
}
