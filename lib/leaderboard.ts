import { supabase } from "./supabase";
import { fetchFinishedGameweeks } from "./gameweekResult";
import { EmblemId } from "./emblems";

export interface LeaderboardRow {
  user_id: string;
  username: string;
  squad_name: string | null;
  emblem: EmblemId;
  team_color1: string;
  team_color2: string;
  slogan: string | null;
  total_points: number;
}

interface TiebreakStats {
  bestWeek: number;
  firstPlaceCount: number;
}

// Genel Toplam'da puanlar eşitse kullanılacak belirleme kuralı:
// 1) en yüksek tek hafta puanı, 2) hâlâ eşitse en çok haftalık 1.lik sayısı.
// Bir haftada birden fazla kişi aynı en yüksek puanı almışsa, o hafta için
// hepsi "1. sıra" sayılır (hiç kimse haksız yere dışarıda bırakılmaz).
async function fetchTiebreakStats(): Promise<Map<string, TiebreakStats>> {
  const { data, error } = await supabase
    .from("user_gameweek_scores")
    .select("user_id, gameweek_id, points");

  const stats = new Map<string, TiebreakStats>();
  if (error || !data) return stats;

  const byGameweek = new Map<number, { user_id: string; points: number }[]>();
  for (const row of data) {
    const gwId = row.gameweek_id as number;
    const entry = { user_id: row.user_id as string, points: row.points as number };
    if (!byGameweek.has(gwId)) byGameweek.set(gwId, []);
    byGameweek.get(gwId)!.push(entry);
  }

  function ensure(userId: string): TiebreakStats {
    if (!stats.has(userId)) stats.set(userId, { bestWeek: 0, firstPlaceCount: 0 });
    return stats.get(userId)!;
  }

  for (const rows of byGameweek.values()) {
    const maxPoints = Math.max(...rows.map((r) => r.points));
    for (const r of rows) {
      const s = ensure(r.user_id);
      if (r.points > s.bestWeek) s.bestWeek = r.points;
      if (r.points === maxPoints) s.firstPlaceCount += 1;
    }
  }

  return stats;
}

export async function fetchLeaderboard(): Promise<LeaderboardRow[]> {
  const { data, error } = await supabase
    .from("leaderboard")
    .select("user_id, username, squad_name, emblem, team_color1, team_color2, slogan, total_points");

  if (error) {
    console.error("Sıralama çekilemedi:", error.message);
    return [];
  }

  const tiebreak = await fetchTiebreakStats();

  const rows = (data ?? []).map((r) => {
    const t = tiebreak.get(r.user_id as string);
    return {
      row: r as LeaderboardRow,
      bestWeek: t?.bestWeek ?? 0,
      firstPlaceCount: t?.firstPlaceCount ?? 0,
    };
  });

  rows.sort((a, b) => {
    if (b.row.total_points !== a.row.total_points) {
      return b.row.total_points - a.row.total_points;
    }
    if (b.bestWeek !== a.bestWeek) return b.bestWeek - a.bestWeek;
    return b.firstPlaceCount - a.firstPlaceCount;
  });

  return rows.map((r) => r.row);
}

// Sıralama sayfasındaki hafta filtresi için: tek bir haftanın sıralaması
export async function fetchGameweekLeaderboard(
  gameweekId: number
): Promise<LeaderboardRow[]> {
  const { data, error } = await supabase
    .from("user_gameweek_scores")
    .select("user_id, points, profiles(username, squad_name, emblem, team_color1, team_color2, slogan)")
    .eq("gameweek_id", gameweekId)
    .order("points", { ascending: false });

  if (error) {
    console.error("Haftalık sıralama çekilemedi:", error.message);
    return [];
  }

  const mapped = (data ?? []).map((row) => {
    const profileRel = row.profiles as unknown as
      | {
          username: string;
          squad_name: string | null;
          emblem: EmblemId;
          team_color1: string;
          team_color2: string;
          slogan: string | null;
        }
      | {
          username: string;
          squad_name: string | null;
          emblem: EmblemId;
          team_color1: string;
          team_color2: string;
          slogan: string | null;
        }[];
    const profile = Array.isArray(profileRel) ? profileRel[0] : profileRel;
    return {
      user_id: row.user_id as string,
      username: profile?.username ?? "?",
      squad_name: profile?.squad_name ?? null,
      emblem: profile?.emblem ?? "shield",
      team_color1: profile?.team_color1 ?? "#123524",
      team_color2: profile?.team_color2 ?? "#E8C766",
      slogan: profile?.slogan ?? null,
      total_points: row.points as number,
    };
  });

  // Haftalık puan eşitse genel sıralamadaki sıraya göre ayır (genel sıralamada üstte olan önde).
  const overall = await fetchLeaderboard();
  const overallOrder = new Map(overall.map((r, i) => [r.user_id, i]));
  return mapped.sort(
    (x, y) =>
      y.total_points - x.total_points ||
      (overallOrder.get(x.user_id) ?? Number.MAX_SAFE_INTEGER) -
        (overallOrder.get(y.user_id) ?? Number.MAX_SAFE_INTEGER)
  );
}

// Sezon yarıları: 18 takımlı ligde 34 hafta var. 1. yarı = 1-17. haftalar,
// 2. yarı = 18-34. haftalar. Kullanıcının o aralıktaki haftalık puanları toplanır.
// Henüz hiç puanı olmayan (onaylı) kullanıcılar da 0 puanla listelenir.
export async function fetchHalfLeaderboard(half: 1 | 2): Promise<LeaderboardRow[]> {
  const minWeek = half === 1 ? 1 : 18;
  const maxWeek = half === 1 ? 17 : 34;

  const { data: gws, error: gwErr } = await supabase
    .from("gameweeks")
    .select("id")
    .gte("week_number", minWeek)
    .lte("week_number", maxWeek);
  if (gwErr) {
    console.error("Hafta listesi çekilemedi:", gwErr.message);
    return [];
  }
  const gwIds = (gws ?? []).map((g) => g.id as number);

  const sums = new Map<string, number>();
  if (gwIds.length > 0) {
    const { data: scores, error } = await supabase
      .from("user_gameweek_scores")
      .select("user_id, points")
      .in("gameweek_id", gwIds);
    if (error) {
      console.error("Yarı sezon puanları çekilemedi:", error.message);
      return [];
    }
    for (const s of scores ?? []) {
      const id = s.user_id as string;
      sums.set(id, (sums.get(id) ?? 0) + ((s.points as number) ?? 0));
    }
  }

  // Profil bilgileri ve eşitlik bozma için genel sıralamayı taban al.
  const overall = await fetchLeaderboard();
  const overallOrder = new Map(overall.map((r, i) => [r.user_id, i]));
  return overall
    .map((r) => ({ ...r, total_points: sums.get(r.user_id) ?? 0 }))
    .sort(
      (x, y) =>
        y.total_points - x.total_points ||
        (overallOrder.get(x.user_id) ?? Number.MAX_SAFE_INTEGER) -
          (overallOrder.get(y.user_id) ?? Number.MAX_SAFE_INTEGER)
    );
}

// "Son Hafta" butonu için hafta: puanı girilmeye başlamış AÇIK hafta varsa o (ör. haftanın
// ilk maçı oynandıysa), yoksa kapanmış (status = 'finished') en son hafta.
export async function fetchLastClosedGameweek(): Promise<{ id: number; week_number: number } | null> {
  const { data: open } = await supabase
    .from("gameweeks")
    .select("id, week_number")
    .eq("status", "open")
    .order("week_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (open) {
    const { count } = await supabase
      .from("user_gameweek_scores")
      .select("user_id", { count: "exact", head: true })
      .eq("gameweek_id", open.id as number);
    if ((count ?? 0) > 0) return { id: open.id as number, week_number: open.week_number as number };
  }

  return fetchLastFinishedGameweek();
}

// Sadece admin/sistem tarafından KAPATILMIŞ (status = 'finished') en son hafta.
// "Haftanın Takımı / Futbolcusu" gibi vitrinler hafta kapanmadan değişmesin diye bunu kullanır.
export async function fetchLastFinishedGameweek(): Promise<{ id: number; week_number: number } | null> {
  const { data, error } = await supabase
    .from("gameweeks")
    .select("id, week_number")
    .eq("status", "finished")
    .order("week_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return { id: data.id as number, week_number: data.week_number as number };
}

// Kadro ekranındaki "Genel Lig Sıralaman" / "Genel Toplam Puanın" için
export async function fetchUserOverallRank(
  userId: string
): Promise<{ rank: number; total: number } | null> {
  const rows = await fetchLeaderboard();
  const idx = rows.findIndex((r) => r.user_id === userId);
  if (idx === -1) return null;
  return { rank: idx + 1, total: rows[idx].total_points };
}

// Kadro ekranındaki "Bu Haftaki Lig Sıralaman" için
export async function fetchUserGameweekRank(
  userId: string,
  gameweekId: number
): Promise<{ rank: number; total: number } | null> {
  const rows = await fetchGameweekLeaderboard(gameweekId);
  const idx = rows.findIndex((r) => r.user_id === userId);
  if (idx === -1) return null;
  return { rank: idx + 1, total: rows[idx].total_points };
}

export type RankChange = "up" | "down" | "same" | null;

export interface LeaderboardRowWithTrend extends LeaderboardRow {
  rankChange: RankChange;
}

// Genel Toplam sıralamasında bir önceki haftaya göre yükseliş/düşüş bilgisi
export async function fetchLeaderboardWithTrend(): Promise<LeaderboardRowWithTrend[]> {
  const current = await fetchLeaderboard();
  const weeks = await fetchFinishedGameweeks(); // en yeni hafta en başta

  // Karşılaştıracak bir "önceki hafta" yoksa (ilk hafta) ok göstermek anlamsız
  if (weeks.length < 2) {
    return current.map((r) => ({ ...r, rankChange: null }));
  }

  const latestGwId = weeks[0].id;
  const { data: latestScores } = await supabase
    .from("user_gameweek_scores")
    .select("user_id, points")
    .eq("gameweek_id", latestGwId);

  const latestMap = new Map(
    (latestScores ?? []).map((s) => [s.user_id as string, s.points as number])
  );

  // Son haftanın puanı çıkarılınca ortaya çıkan "bir önceki haftadaki toplam"
  const previous = current
    .map((r) => ({
      user_id: r.user_id,
      prevTotal: r.total_points - (latestMap.get(r.user_id) ?? 0),
    }))
    .sort((a, b) => b.prevTotal - a.prevTotal);

  const prevRankIndex = new Map(previous.map((r, i) => [r.user_id, i]));

  return current.map((r, i) => {
    const prevIdx = prevRankIndex.get(r.user_id);
    let rankChange: RankChange = null;
    if (prevIdx !== undefined) {
      if (i < prevIdx) rankChange = "up";
      else if (i > prevIdx) rankChange = "down";
      else rankChange = "same";
    }
    return { ...r, rankChange };
  });
}


// Kadro ekranındaki istatistik panosu için: bir önceki haftaya göre sıra hareketi.
// + yükseldi, − düştü. Güncel ve önceki sıra AYNI yöntemle (eşit puan = aynı sıra) hesaplanır.
export async function fetchUserRankMovement(
  userId: string,
  lastWeekId: number
): Promise<{ overall: number | null; weekly: number | null }> {
  const none = { overall: null, weekly: null };
  const [{ data: gws }, { data: profs }, { data: sc }] = await Promise.all([
    supabase.from("gameweeks").select("id, week_number"),
    supabase.from("profiles").select("id").eq("approved", true),
    supabase.from("user_gameweek_scores").select("user_id, gameweek_id, points").range(0, 9999),
  ]);
  if (!gws || !profs || !sc) return none;
  const last = gws.find((g) => (g.id as number) === lastWeekId);
  if (!last) return none;
  const prev = gws
    .filter((g) => (g.week_number as number) < (last.week_number as number))
    .sort((a, b) => (b.week_number as number) - (a.week_number as number))[0];
  if (!prev) return none;
  const approved = new Set(profs.map((p) => p.id as string));

  const rankOf = (totals: Map<string, number>): number | null => {
    if (!totals.has(userId)) return null;
    const mine = totals.get(userId)!;
    let better = 0;
    for (const [u, t] of totals) if (approved.has(u) && t > mine) better++;
    return better + 1;
  };
  const overallNow = new Map<string, number>();
  const overallBefore = new Map<string, number>();
  const weekNow = new Map<string, number>();
  const weekBefore = new Map<string, number>();
  for (const r of sc) {
    const u = r.user_id as string;
    const gw = r.gameweek_id as number;
    const pts = (r.points as number) ?? 0;
    const wn = gws.find((g) => (g.id as number) === gw)?.week_number as number | undefined;
    if (wn === undefined || wn > (last.week_number as number)) continue;
    overallNow.set(u, (overallNow.get(u) ?? 0) + pts);
    if (gw !== lastWeekId) overallBefore.set(u, (overallBefore.get(u) ?? 0) + pts);
    if (gw === lastWeekId) weekNow.set(u, pts);
    if (gw === (prev.id as number)) weekBefore.set(u, pts);
  }
  const d = (before: number | null, now: number | null) => (before === null || now === null ? null : before - now);
  return {
    overall: d(rankOf(overallBefore), rankOf(overallNow)),
    weekly: d(rankOf(weekBefore), rankOf(weekNow)),
  };
}


export interface PeriodRow {
  key: "season" | "half1" | "half2";
  label: string;
  started: boolean;
  rank: number | null;
  points: number | null;
  gap: number | null; // lidere fark (≤ 0); lider ise 0
}

// Kadro ekranındaki özet tablo: genel sezon, 1. yarı (1–17. hafta), 2. yarı (18–34. hafta).
export async function fetchUserPeriodStats(userId: string): Promise<PeriodRow[]> {
  const [{ data: gws }, { data: profs }, { data: sc }] = await Promise.all([
    supabase.from("gameweeks").select("id, week_number"),
    supabase.from("profiles").select("id").eq("approved", true),
    supabase.from("user_gameweek_scores").select("user_id, gameweek_id, points").range(0, 9999),
  ]);
  const defs: { key: PeriodRow["key"]; label: string; from: number; to: number }[] = [
    { key: "season", label: "Genel sezon", from: 1, to: 34 },
    { key: "half1", label: "1. yarı", from: 1, to: 17 },
    { key: "half2", label: "2. yarı", from: 18, to: 34 },
  ];
  const empty = defs.map((d) => ({ key: d.key, label: d.label, started: false, rank: null, points: null, gap: null }));
  if (!gws || !profs || !sc) return empty;
  const weekNo = new Map<number, number>();
  for (const g of gws) weekNo.set(g.id as number, g.week_number as number);
  const approved = new Set(profs.map((x) => x.id as string));
  return defs.map((d) => {
    const totals = new Map<string, number>();
    let any = false;
    for (const r of sc) {
      const wn = weekNo.get(r.gameweek_id as number);
      if (wn === undefined || wn < d.from || wn > d.to) continue;
      any = true;
      const u = r.user_id as string;
      totals.set(u, (totals.get(u) ?? 0) + ((r.points as number) ?? 0));
    }
    if (!any || !totals.has(userId)) return { key: d.key, label: d.label, started: false, rank: null, points: null, gap: null };
    const mine = totals.get(userId)!;
    let better = 0;
    let max = mine;
    for (const [u, t] of totals) {
      if (!approved.has(u)) continue;
      if (t > mine) better += 1;
      if (t > max) max = t;
    }
    return { key: d.key, label: d.label, started: true, rank: better + 1, points: mine, gap: mine - max };
  });
}
