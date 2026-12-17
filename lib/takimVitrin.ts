import { loadGazeteData, type GazeteData } from "./gazete";
import { fetchTrophies } from "./kupaMuzesi";

export interface VitrinBadge {
  key: string;
  icon: string;
  label: string;
  count: number;
  desc: string;
}

// Düello / tahmin puanı: lib/gazete.ts'deki kuralla aynı.
function predPoints(tg: number, og: number, ts: number, os: number): number {
  if (tg === ts && og === os) return 5;
  const resultRight = Math.sign(tg - og) === Math.sign(ts - os);
  return (resultRight ? 2 : 0) + (tg === ts ? 1 : 0) + (og === os ? 1 : 0);
}

export function computeVitrin(data: GazeteData, trophyCount: number, userId: string): VitrinBadge[] {
  const W = data.weeks; // biten haftalar, eskiden yeniye
  const scoreOf = (u: string, wid: number) => data.scores.get(u)?.get(wid) ?? 0;
  const weekMax = (wid: number) => {
    let m = 0;
    for (const [, by] of data.scores) m = Math.max(m, by.get(wid) ?? 0);
    return m;
  };

  // Haftalık birincilik + seri (haftalık ilk 3) + zirvede bitirme (genel lider)
  let weekWins = 0;
  let streak = 0;
  let bestStreak = 0;
  let leaderWeeks = 0;
  const cum = new Map<string, number>();
  for (const w of W) {
    const mine = scoreOf(userId, w.id);
    const max = weekMax(w.id);
    if (mine > 0 && mine === max) weekWins += 1;
    let better = 0;
    for (const [u, by] of data.scores) if (u !== userId && (by.get(w.id) ?? 0) > mine) better += 1;
    if (data.scores.get(userId)?.has(w.id) && better < 3) {
      streak += 1;
      bestStreak = Math.max(bestStreak, streak);
    } else streak = 0;
    for (const [u, by] of data.scores) cum.set(u, (cum.get(u) ?? 0) + (by.get(w.id) ?? 0));
    const myCum = cum.get(userId) ?? 0;
    let top = true;
    for (const [u, c] of cum) if (u !== userId && c > myCum) top = false;
    if (top && myCum > 0) leaderWeeks += 1;
  }

  // Tahmin: tam skor + haftanın en iyi tahmincisi (kahin küresi)
  let exact = 0;
  let oracle = 0;
  for (const w of W) {
    const fixtures = data.fixtures.get(w.id) ?? [];
    const totals = new Map<string, number>();
    for (const [u, byWeek] of data.predictions) {
      const preds = byWeek.get(w.id);
      if (!preds) continue;
      let pts = 0;
      for (const f of fixtures) {
        const pr = preds.get(f.team);
        if (!pr || f.ts === null || f.os === null) continue;
        const p = predPoints(pr.tg, pr.og, f.ts, f.os);
        pts += p;
        if (u === userId && p === 5) exact += 1;
      }
      totals.set(u, pts);
    }
    const mine = totals.get(userId) ?? 0;
    let max = 0;
    for (const [, t] of totals) max = Math.max(max, t);
    if (mine > 0 && mine === max) oracle += 1;
  }

  // Düello zaferi (iki taraf için de: meydan okuyan ya da okunan)
  let duelWins = 0;
  for (const c of data.challenges) {
    if (c.challengerId !== userId && c.rivalId !== userId) continue;
    if (!W.some((w) => w.id === c.weekId)) continue;
    const other = c.challengerId === userId ? c.rivalId : c.challengerId;
    if (scoreOf(userId, c.weekId) > scoreOf(other, c.weekId)) duelWins += 1;
  }

  // Haftanın Futbolcusu: kadrosunda, o haftanın en çok puan alan oyuncusu bulunan haftalar
  let potw = 0;
  for (const w of W) {
    const st = data.stats.get(w.id);
    const pk = data.picks.get(userId)?.get(w.id);
    if (!st || !pk) continue;
    let max = 0;
    for (const [, r] of st) max = Math.max(max, r.points ?? 0);
    if (max <= 0) continue;
    if (pk.playerIds.some((pid) => (st.get(pid)?.points ?? 0) === max)) potw += 1;
  }

  return [
    { key: "cup", icon: "🏆", label: "Sezon kupası", count: trophyCount, desc: "Yarı sezon (1. ve 2. yarı) ya da genel sezon şampiyonluğu" },
    { key: "win", icon: "🥇", label: "Haftalık birincilik", count: weekWins, desc: "Haftayı lig birincisi bitirdi" },
    { key: "oracle", icon: "🔮", label: "Kahin küresi", count: oracle, desc: "Haftanın en iyi tahmincisi oldu" },
    { key: "exact", icon: "🎯", label: "Tam skor", count: exact, desc: "Maç skorunu birebir bildi (5 puan)" },
    { key: "duel", icon: "⚔️", label: "Düello zaferi", count: duelWins, desc: "Meydan okuma düellosunu kazandı" },
    { key: "potw", icon: "⭐", label: "Haftanın Futbolcusu", count: potw, desc: "Kadrosundaki oyuncu haftanın en çok puan alan futbolcusu seçildi" },
    { key: "streak", icon: "🔥", label: "Seri", count: bestStreak, desc: "Üst üste en uzun haftalık ilk-3 serisi (hafta)" },
    { key: "lead", icon: "📰", label: "Manşet", count: leaderWeeks + weekWins, desc: "Gazetenin iki manşetinde yer aldı: Zirvenin sahibi (genel lider) ve Haftanın birincisi" },
  ];
}

export async function fetchVitrin(userId: string): Promise<VitrinBadge[]> {
  const [data, trophies] = await Promise.all([loadGazeteData(), fetchTrophies()]);
  const won = trophies.filter((t) => t.done && t.champion?.userId === userId).length;
  return computeVitrin(data, won, userId);
}
