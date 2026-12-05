// FotMob maç sayfasından (__NEXT_DATA__) oyuncu bazlı veri bloğu üretir.
// Saf fonksiyonlar: ağ ve veritabanı yok, ham JSON ile test edilebilir.

export const SUPER_LIG_ID = 71; // yalnızca Süper Lig puanlanır
export const FOTMOB_TEAM_IDS = { BJK: 10188, GS: 8637, FB: 8695, TS: 9752 };
const CODE_BY_ID = Object.fromEntries(Object.entries(FOTMOB_TEAM_IDS).map(([c, id]) => [id, c]));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export async function fetchNextData(url) {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html", "accept-language": "tr-TR,tr;q=0.9,en;q=0.8" } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const html = await r.text();
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`__NEXT_DATA__ yok: ${url}`);
  const nd = JSON.parse(m[1]);
  return nd?.props?.pageProps ?? nd;
}

export const fetchMatch = (id) => fetchNextData(`https://www.fotmob.com/match/${id}`);

// Takım sayfasındaki fikstür listesinden maçları bulur (yapı değişirse diye genel arama).
export async function discoverMatches() {
  const found = new Map();
  for (const [code, tid] of Object.entries(FOTMOB_TEAM_IDS)) {
    let pp;
    try { pp = await fetchNextData(`https://www.fotmob.com/teams/${tid}/fixtures/x`); }
    catch (e) { console.warn(`Takım sayfası alınamadı (${code}): ${e.message}`); continue; }
    walk(pp, (o) => {
      if (o && typeof o === "object" && o.id && o.home?.id && o.away?.id && (o.status?.utcTime || o.status?.started !== undefined)) {
        const lid = o.tournament?.leagueId ?? o.tournament?.id ?? o.leagueId ?? o.parentLeagueId ?? null;
        if (lid !== null && Number(lid) !== SUPER_LIG_ID) return; // Avrupa/kupa maçlarını ele
        found.set(String(o.id), {
          id: String(o.id), homeId: o.home.id, awayId: o.away.id,
          utc: o.status.utcTime ?? o.status?.startTime ?? null,
          started: !!o.status.started, finished: !!o.status.finished,
        });
      }
    });
  }
  return [...found.values()];
}
function walk(o, fn, d = 0) {
  if (d > 12 || o === null || typeof o !== "object") return;
  fn(o);
  for (const v of Array.isArray(o) ? o : Object.values(o)) walk(v, fn, d + 1);
}

// İsim eşleştirme için: aksan/Türkçe harf farkını siler.
export function norm(s) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i").replace(/İ/g, "i").replace(/ß/g, "ss").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ł/g, "l")
    .toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Bir maç sayfasını ayrıştırır. positions: { fotmobId -> "GK"|"DEF"|"MID"|"FWD" } (oyundaki mevki)
 * dönüş: { finished, home, away, scoreLines, rows[] }  rows: bloğa karşılık gelen oyuncu kayıtları
 */
export function parseMatch(pp, positionOf = () => null) {
  const g = pp.general, c = pp.content;
  const finished = !!g.finished;
  const teams = pp.header.teams;
  const score = Object.fromEntries(teams.map((t) => [t.id, t.score ?? 0]));
  const home = g.homeTeam, away = g.awayTeam;
  const opp = { [home.id]: away.id, [away.id]: home.id };
  const events = c.matchFacts?.events?.events ?? [];
  const stats = c.playerStats ?? {};
  const motmId = c.matchFacts?.playerOfTheMatch?.id ?? null;
  const shots = c.shotmap?.shots ?? [];
  const elapsed = Math.max(0, ...events.map((e) => Number(e.time) || 0));
  const scoreLines = [], rows = [];

  for (const side of ["homeTeam", "awayTeam"]) {
    const tm = side === "homeTeam" ? home : away;
    const code = CODE_BY_ID[tm.id];
    if (!code) continue;
    const conceded = score[opp[tm.id]] ?? 0;
    scoreLines.push({ team: code, teamScore: score[tm.id] ?? 0, opponentScore: conceded });
    const L = c.lineup?.[side];
    if (!L) continue;
    const players = [...(L.starters ?? []).map((p) => ({ p, starter: true })), ...(L.subs ?? []).map((p) => ({ p, starter: false }))];
    for (const { p } of players) {
      const st = stats[String(p.id)];
      let minutes = readStat(st, "Minutes played");
      if (!minutes) minutes = fallbackMinutes(p, elapsed, finished);
      if (!minutes) continue; // oynamayan yedek
      const mine = (e) => (e.player?.id ?? e.playerId) === p.id;
      const yellow = events.filter((e) => e.type === "Card" && e.card === "Yellow" && mine(e)).length;
      const red = events.filter((e) => e.type === "Card" && (e.card === "Red" || e.card === "YellowRed") && mine(e)).length;
      const ownGoal = events.filter((e) => e.type === "Goal" && e.ownGoal && mine(e)).length;
      const goals = events.filter((e) => e.type === "Goal" && !e.ownGoal && mine(e)).length;
      const assists = events.filter((e) => e.type === "Goal" && !e.ownGoal && e.assistPlayerId === p.id).length;
      const penMissed = shots.filter((s) => s.playerId === p.id && s.situation === "Penalty" && s.eventType !== "Goal" && s.period !== "PenaltyShootout").length;
      const pos = positionOf(p.id, tm) ?? null;
      // Maç bitmeden belli olmayanlar: temiz kale, puan, maçın yıldızı -> yalnızca maç sonunda
      const cleanSheet = finished && conceded === 0 && minutes >= 60 && (pos === "GK" || pos === "DEF" || pos === "MID");
      const rating = finished ? (p.performance?.rating ?? null) : null;
      rows.push({
        team: code, fotmobId: p.id, name: p.name, minutes, goals, assists, cleanSheet,
        yellow, red, ownGoal, penMissed, rating, motm: finished && motmId === p.id,
        posKnown: pos !== null,
      });
    }
  }
  return { finished, home: home.name, away: away.name, scoreLines, rows };
}

function readStat(st, key) {
  if (!st?.stats) return 0;
  for (const grp of st.stats) {
    const s = grp.stats?.[key]?.stat?.value;
    if (typeof s === "number") return s;
  }
  return 0;
}
// Canlı maçta 'Minutes played' henüz yoksa değişiklik olaylarından tahmin et.
function fallbackMinutes(p, elapsed, finished) {
  const se = p.performance?.substitutionEvents ?? [];
  const inEv = se.find((e) => e.type === "subIn"), outEv = se.find((e) => e.type === "subOut");
  const end = finished ? 90 : elapsed;
  if (p.performance === undefined && !inEv) return 0;
  const start = inEv ? inEv.time : (p.positionId !== undefined || p.horizontalLayout ? 0 : null);
  if (start === null) return 0;
  const stop = outEv ? outEv.time : end;
  return Math.max(0, stop - start);
}

export function toBlock(parsed) {
  const out = parsed.scoreLines.map((s) => `# SKOR|${s.team}|${s.teamScore}|${s.opponentScore}`);
  for (const r of parsed.rows) {
    out.push([r.team, r.name, r.minutes, r.goals, r.assists, r.cleanSheet ? 1 : 0, r.yellow, r.red, r.ownGoal, r.penMissed,
      r.rating == null ? "" : r.rating.toFixed(1), r.motm ? 1 : 0].join("|"));
  }
  return out.join("\n");
}
