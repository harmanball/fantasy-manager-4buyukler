import { supabase } from "./supabase";
import { EmblemId, DEFAULT_EMBLEM, DEFAULT_COLOR1, DEFAULT_COLOR2 } from "./emblems";
import { fetchIsTransferWindowOpen } from "./transferWindow";
import { fetchTeamOfWeek, TeamOfWeekResult } from "./teamOfWeek";

// ───────────────────────── Veri modeli ─────────────────────────

export interface GazeteTeam {
  userId: string;
  name: string;
  emblem: EmblemId;
  color1: string;
  color2: string;
}

interface WeekInfo {
  id: number;
  weekNumber: number;
  name: string | null;
}

interface PickSet {
  playerIds: string[];
  captainId: string | null;
}

interface StatRow {
  points: number;
  minutes: number;
  motm: boolean;
  yellow: number;
  red: number;
  goals: number;
  assists: number;
  rating: number | null; // FotMob maç puanı
}

interface PlayerInfo {
  id: string;
  name: string;
  club: string; // GS / FB / BJK / TS
  position: string; // GK / DEF / MID / FWD
}

export interface GazeteData {
  weeks: WeekInfo[]; // biten haftalar, eskiden yeniye
  teams: Map<string, GazeteTeam>;
  scores: Map<string, Map<number, number>>; // kullanıcı -> hafta -> puan
  picks: Map<string, Map<number, PickSet>>; // kullanıcı -> hafta -> kadro
  stats: Map<number, Map<string, StatRow>>; // hafta -> oyuncu -> istatistik
  players: Map<string, PlayerInfo>;
  captainMult: number;
  // Tahmin Yap verisi (biten haftalar)
  fixtures: Map<number, FixtureResult[]>; // hafta -> maç sonuçları
  predictions: Map<string, Map<number, Map<string, { tg: number; og: number }>>>; // kullanıcı -> hafta -> takım -> tahmin
  // Transfer penceresi kapandıysa, şu an oynanan (henüz bitmemiş) haftanın kadroları
  lockedWeek: { weekNumber: number; picks: Map<string, PickSet> } | null;
  // Şu an açık olan hafta (tahmin raporu için; fikstür ve tahminler dahil)
  currentWeek: { id: number; weekNumber: number } | null;
  // Haftanın Takımı (hafta id -> kadro), Haftanın Takımı sayfasıyla aynı kaynak
  teamsOfWeek: Map<number, TeamOfWeekResult>;
  // Slogan değişiklikleri (hafta id -> değişenler); profile_slogan_log tablosundan
  sloganChanges: Map<number, { userId: string; oldSlogan: string | null; newSlogan: string }[]>;
  // Meydan okumalar (tüm haftalar) ve cevaplanan basın toplantısı soruları (hafta id -> sorular)
  challenges: { challengerId: string; rivalId: string; weekId: number }[];
  pressQA: Map<number, { id: number; askerId: string; targetId: string; question: string; answer: string }[]>;
  // Teknik direktör değerlendirmeleri: "<tür>:<hafta id>:<kullanıcı>" -> metin
  statements: Map<string, string>;
}

interface FixtureResult {
  team: string; // GS / FB / BJK / TS
  opponent: string;
  isHome: boolean;
  ts: number | null; // takımın golü
  os: number | null; // rakibin golü
}

type Row = Record<string, unknown>;

// Supabase tek sorguda en fazla 1000 satır verir — sayfa sayfa çeker.
async function fetchAll(
  table: string,
  columns: string,
  orderCols: string[]
): Promise<Row[]> {
  const out: Row[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select(columns).order(orderCols[0]);
    for (const c of orderCols.slice(1)) q = q.order(c);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error || !data) break;
    const rows = data as unknown as Row[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export async function loadGazeteData(): Promise<GazeteData> {
  const { data: gwData } = await supabase
    .from("gameweeks")
    .select("id, week_number, name, status")
    .eq("status", "finished")
    .order("week_number", { ascending: true });

  const weeks: WeekInfo[] = ((gwData ?? []) as Row[]).map((g) => ({
    id: g.id as number,
    weekNumber: g.week_number as number,
    name: (g.name as string | null) ?? null,
  }));

  const empty: GazeteData = {
    weeks,
    teams: new Map(),
    scores: new Map(),
    picks: new Map(),
    stats: new Map(),
    players: new Map(),
    captainMult: 2,
    fixtures: new Map(),
    predictions: new Map(),
    lockedWeek: null,
    currentWeek: null,
    teamsOfWeek: new Map(),
    sloganChanges: new Map(),
    challenges: [],
    pressQA: new Map(),
    statements: new Map(),
  };
  if (weeks.length === 0) return empty;

  const [profiles, scoreRows, pickRows, statRows, playerRows, settingRows, fixtureRows, predRows] =
    await Promise.all([
      fetchAll(
        "profiles",
        "id, username, squad_name, emblem, team_color1, team_color2, approved",
        ["id"]
      ),
      fetchAll("user_gameweek_scores", "user_id, gameweek_id, points", [
        "gameweek_id",
        "user_id",
      ]),
      fetchAll("user_picks", "user_id, gameweek_id, player_id, is_captain", [
        "gameweek_id",
        "user_id",
        "player_id",
      ]),
      fetchAll(
        "player_stats",
        "player_id, gameweek_id, points, minutes, is_motm, yellow_card, red_card, match_rating, goals, assists",
        ["gameweek_id", "player_id"]
      ),
      fetchAll("players", "id, name, position, teams(short_code)", ["id"]),
      supabase.from("game_settings").select("key, value").eq("key", "captain_multiplier"),
      fetchAll("gameweek_fixtures", "gameweek_id, team, opponent, is_home, team_score, opponent_score", [
        "gameweek_id",
        "team",
      ]),
      fetchAll("fixture_predictions", "user_id, gameweek_id, team, team_goals, opponent_goals", [
        "gameweek_id",
        "user_id",
        "team",
      ]),
    ]);

  const finishedIds = new Set(weeks.map((w) => w.id));

  // Aynı isimli oyuncu veritabanında birden fazla kayıtsa (ör. transfer
  // güncellemesinde yeniden eklenmişse) tek oyuncu sayılır; aksi halde
  // sahiplik yüzdeleri ve "farklı oyuncu" sayıları bozulur.
  const normName = (n: string) =>
    n.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
  const canonByName = new Map<string, string>();
  const canonById = new Map<string, string>();
  for (const r of playerRows) {
    const key = normName((r.name as string) ?? "");
    if (!canonByName.has(key)) canonByName.set(key, r.id as string);
    canonById.set(r.id as string, canonByName.get(key)!);
  }
  const canon = (id: string) => canonById.get(id) ?? id;

  const teams = new Map<string, GazeteTeam>();
  for (const p of profiles) {
    if (p.approved === false) continue; // onay bekleyenler gazetede görünmez
    const id = p.id as string;
    teams.set(id, {
      userId: id,
      name: ((p.squad_name as string) || (p.username as string) || "Takım") as string,
      emblem: ((p.emblem as EmblemId) || DEFAULT_EMBLEM) as EmblemId,
      color1: (p.team_color1 as string) || DEFAULT_COLOR1,
      color2: (p.team_color2 as string) || DEFAULT_COLOR2,
    });
  }

  const scores = new Map<string, Map<number, number>>();
  for (const r of scoreRows) {
    const gw = r.gameweek_id as number;
    if (!finishedIds.has(gw)) continue;
    const u = r.user_id as string;
    if (!scores.has(u)) scores.set(u, new Map());
    scores.get(u)!.set(gw, (r.points as number) ?? 0);
  }

  const picks = new Map<string, Map<number, PickSet>>();
  for (const r of pickRows) {
    const gw = r.gameweek_id as number;
    if (!finishedIds.has(gw)) continue;
    const u = r.user_id as string;
    if (!picks.has(u)) picks.set(u, new Map());
    const byWeek = picks.get(u)!;
    if (!byWeek.has(gw)) byWeek.set(gw, { playerIds: [], captainId: null });
    const set = byWeek.get(gw)!;
    const pid = canon(r.player_id as string);
    if (!set.playerIds.includes(pid)) set.playerIds.push(pid);
    if (r.is_captain) set.captainId = pid;
  }

  const stats = new Map<number, Map<string, StatRow>>();
  for (const r of statRows) {
    const gw = r.gameweek_id as number;
    if (!finishedIds.has(gw)) continue;
    if (!stats.has(gw)) stats.set(gw, new Map());
    const row: StatRow = {
      points: (r.points as number) ?? 0,
      minutes: (r.minutes as number) ?? 0,
      motm: !!r.is_motm,
      yellow: (r.yellow_card as number) ?? 0,
      red: (r.red_card as number) ?? 0,
      goals: (r.goals as number) ?? 0,
      assists: (r.assists as number) ?? 0,
      rating: r.match_rating === null || r.match_rating === undefined ? null : Number(r.match_rating),
    };
    const pid = canon(r.player_id as string);
    const prev = stats.get(gw)!.get(pid);
    if (!prev || row.minutes > prev.minutes) stats.get(gw)!.set(pid, row);
  }

  const players = new Map<string, PlayerInfo>();
  for (const r of playerRows) {
    const rel = r.teams as { short_code: string } | { short_code: string }[] | null;
    const club = Array.isArray(rel) ? rel[0]?.short_code : rel?.short_code;
    players.set(r.id as string, {
      id: r.id as string,
      name: r.name as string,
      club: club ?? "?",
      position: ((r.position as string) ?? "").toUpperCase(),
    });
  }

  let openGw: Row | null = null;
  try {
    const { data: og } = await supabase
      .from("gameweeks")
      .select("id, week_number")
      .in("status", ["open", "upcoming"])
      .order("week_number", { ascending: true })
      .limit(1)
      .maybeSingle();
    openGw = (og as Row | null) ?? null;
  } catch {
    openGw = null;
  }
  const currentWeek = openGw ? { id: openGw.id as number, weekNumber: openGw.week_number as number } : null;
  const fixtureWeekIds = new Set(finishedIds);
  if (currentWeek) fixtureWeekIds.add(currentWeek.id);

  const fixtures = new Map<number, FixtureResult[]>();
  for (const r of fixtureRows) {
    const gw = r.gameweek_id as number;
    if (!fixtureWeekIds.has(gw)) continue;
    if (!fixtures.has(gw)) fixtures.set(gw, []);
    fixtures.get(gw)!.push({
      team: r.team as string,
      opponent: (r.opponent as string) ?? "?",
      isHome: r.is_home !== false,
      ts: (r.team_score as number | null) ?? null,
      os: (r.opponent_score as number | null) ?? null,
    });
  }

  const predictions = new Map<string, Map<number, Map<string, { tg: number; og: number }>>>();
  for (const r of predRows) {
    const gw = r.gameweek_id as number;
    if (!fixtureWeekIds.has(gw)) continue;
    const u = r.user_id as string;
    if (!predictions.has(u)) predictions.set(u, new Map());
    const byWeek = predictions.get(u)!;
    if (!byWeek.has(gw)) byWeek.set(gw, new Map());
    byWeek.get(gw)!.set(r.team as string, { tg: r.team_goals as number, og: r.opponent_goals as number });
  }

  // Transfer penceresi kapandıysa, şu an oynanan haftanın kadroları artık gizli değil.
  // Pencere AÇIKKEN kimsenin kadrosu gösterilmez.
  let lockedWeek: GazeteData["lockedWeek"] = null;
  try {
    if (openGw) {
      const windowOpen = await fetchIsTransferWindowOpen();
      if (!windowOpen) {
        const lockedPicks = new Map<string, PickSet>();
        for (const r of pickRows) {
          if ((r.gameweek_id as number) !== (openGw.id as number)) continue;
          const u = r.user_id as string;
          if (!lockedPicks.has(u)) lockedPicks.set(u, { playerIds: [], captainId: null });
          const set = lockedPicks.get(u)!;
          const pid = canon(r.player_id as string);
          if (!set.playerIds.includes(pid)) set.playerIds.push(pid);
          if (r.is_captain) set.captainId = pid;
        }
        if (lockedPicks.size > 0) lockedWeek = { weekNumber: openGw.week_number as number, picks: lockedPicks };
      }
    }
  } catch {
    lockedWeek = null;
  }

  const mult = ((settingRows.data ?? []) as Row[])[0]?.value;
  const captainMult = typeof mult === "number" ? mult : Number(mult ?? 2) || 2;

  // Haftanın Takımı: her biten hafta için (Haftanın Takımı sayfasıyla aynı kural)
  const teamsOfWeek = new Map<number, TeamOfWeekResult>();
  await Promise.all(
    weeks.map(async (w) => {
      try {
        teamsOfWeek.set(w.id, await fetchTeamOfWeek(w.id));
      } catch {
        /* kart çıkmaz */
      }
    })
  );

  // Slogan değişiklik kaydı (tablo yoksa ya da boşsa kart çıkmaz)
  const sloganChanges: GazeteData["sloganChanges"] = new Map();
  try {
    const rows = await fetchAll("profile_slogan_log", "user_id, gameweek_id, old_slogan, new_slogan, changed_at", [
      "changed_at",
      "user_id",
    ]);
    for (const r of rows) {
      const gw = r.gameweek_id as number | null;
      const next = ((r.new_slogan as string | null) ?? "").trim();
      if (gw === null || gw === undefined || !next) continue;
      if (!sloganChanges.has(gw)) sloganChanges.set(gw, []);
      // Aynı kişi aynı hafta birkaç kez değiştirdiyse: ilk eski, son yeni slogan
      const list = sloganChanges.get(gw)!;
      const prev = list.find((x) => x.userId === (r.user_id as string));
      if (prev) prev.newSlogan = next;
      else list.push({ userId: r.user_id as string, oldSlogan: ((r.old_slogan as string | null) ?? "").trim() || null, newSlogan: next });
    }
  } catch {
    /* tablo yok */
  }

  // Meydan okumalar ve basın toplantısı (tablolar yoksa kartlar çıkmaz)
  const challenges: GazeteData["challenges"] = (
    await fetchAll("gazete_challenges", "challenger_id, rival_id, gameweek_id", ["gameweek_id", "challenger_id"])
  ).map((r) => ({
    challengerId: r.challenger_id as string,
    rivalId: r.rival_id as string,
    weekId: r.gameweek_id as number,
  }));
  const pressQA: GazeteData["pressQA"] = new Map();
  for (const r of await fetchAll("gazete_press_questions", "id, asker_id, target_id, gameweek_id, question, answer", ["id"])) {
    const gw = r.gameweek_id as number | null;
    const ans = ((r.answer as string | null) ?? "").trim();
    if (gw === null || gw === undefined || !ans) continue;
    if (!pressQA.has(gw)) pressQA.set(gw, []);
    pressQA.get(gw)!.push({ id: r.id as number, askerId: r.asker_id as string, targetId: r.target_id as string, question: r.question as string, answer: ans });
  }

  const statements: GazeteData["statements"] = new Map();
  for (const r of await fetchAll("gazete_statements", "user_id, gameweek_id, kind, body", ["gameweek_id", "user_id"])) {
    const body = ((r.body as string | null) ?? "").trim();
    if (body) statements.set(`${r.kind}:${r.gameweek_id}:${r.user_id}`, body);
  }

  return { weeks, teams, scores, picks, stats, players, captainMult, fixtures, predictions, lockedWeek, currentWeek, teamsOfWeek, sloganChanges, challenges, pressQA, statements };
}

// ───────────────────────── Gazete içeriği ─────────────────────────

export interface Part {
  text: string;
  hot?: boolean; // kırmızı vurgu
}

export interface Story {
  id: string;
  kicker: string;
  headline: Part[];
  deck?: string;
  team?: GazeteTeam;
  bigNumber?: string;
  bigLabel?: string;
  after?: string;
  bars?: { label: string; pct: number }[];
  rows?: { team: GazeteTeam; label: string; value: string; pts?: string }[];
  rowTabs?: { key: string; label: string; rows: { team: GazeteTeam; label: string; value: string; pts?: string }[]; empty?: string }[]; // filtreli puan durumu
  peak?: { leader: GazeteTeam; second: GazeteTeam; gap: number }; // Zirvenin sahibi görseli
  duels?: { challenger: GazeteTeam; rival: GazeteTeam; cs: number; rs: number }[]; // meydan okuma afişleri
  formgroups?: { formation: string; teams: GazeteTeam[] }[]; // diziliş → takımlar
  race?: { team: GazeteTeam; points: number; pct: number }[];
  quote?: Part[];
  fbars?: { label: string; pct: number; right: string; hot?: boolean }[];
  matrix?: { cols: string[]; rows: { team: GazeteTeam; cells: number[]; hiIdx: number }[] };
  table?: { head: string[]; rows: string[][] };
  // Yeni kart biçimleri
  stats?: { value: string; label: string }[]; // manşet şeridi / haber çipleri
  callout?: { label: string; title: string; text?: string; value: string };
  twoCol?: { title: string; tone: "up" | "down"; rows: { team: GazeteTeam; value: string }[] }[];
  ptable?: { head: string[]; rows: { cells: { text: string; pts?: number }[]; total?: boolean }[] };
  // Tahmin Köşesi (yeni tasarım)
  predheat?: {
    matches: { name: string; short: string; result: string }[];
    rows: { team: GazeteTeam; cells: { text: string; pts?: number }[]; total: number }[];
  };
  statement?: { kind: "weeknews" | "leader"; weekId: number; question: string; text: string | null }; // teknik direktör röportajı
  coupon?: { team: GazeteTeam; points: number; exact: number; weekNumber: number; rows: { match: string; pred: string; result: string; pts: number; exact: boolean }[] }; // kahinin haftalık kuponu
  feed?: { tag: string; parts: Part[] }[]; // parts içinde hot=true → kalın yazılacak isim
  seasonBoard?: { team: GazeteTeam; points: number; pct: number }[];
  slogans?: { team: GazeteTeam; old: string | null; now: string }[];
  qa?: { id: number; asker: GazeteTeam; target: GazeteTeam; question: string; answer: string }[];
  pitch?: { tag: string; name: string; value: string; cap?: boolean; club?: string; pts?: number; pos?: string; owners?: GazeteTeam[] }[][];
  // Takımlar Mercek Altında: her takım için haftanın hap bilgileri
  lens?: {
    team: GazeteTeam;
    points: number;
    rank: number;
    move: number; // + yükseldi, - düştü
    items: { tone: "warn" | "good" | "info"; text: string; sub?: string }[];
  }[];
  full?: boolean;
}

export interface Section {
  title: string;
  stories: Story[];
}

export interface Issue {
  weekNumber: number;
  weekName: string;
  hero: Story | null;
  sections: Section[];
}

interface Entry {
  userId: string;
  value: number;
  extra?: string;
}

const CLUB_NAMES: Record<string, string> = {
  GS: "Galatasaray",
  FB: "Fenerbahçe",
  BJK: "Beşiktaş",
  TS: "Trabzonspor",
};
const CLUB_ADJ: Record<string, string> = {
  GS: "Galatasaraylı",
  FB: "Fenerbahçeli",
  BJK: "Beşiktaşlı",
  TS: "Trabzonsporlu",
};

function sortDesc(list: Entry[]): Entry[] {
  return [...list].sort((a, b) => b.value - a.value);
}
function sortAsc(list: Entry[]): Entry[] {
  return [...list].sort((a, b) => a.value - b.value);
}

interface Facts {
  collector: Entry[];
  loyal: Entry[];
  transfers: Entry[];
  bestWeek: (Entry & { weekId: number; weekLabel: string }) | null;
  bestWeekRunners: Entry[];
  weekBest: { userId: string; value: number; isRecord: boolean } | null; // sadece bu haftanın en yüksek puanı
  weekBestRunners: Entry[];
  stable: (Entry & { min: number; max: number })[];
  champions: Entry[];
  longestStreak: Map<string, number>;
  riser: (Entry & { weekLabel: string }) | null;
  faller: (Entry & { weekLabel: string }) | null;
  captainHits: Entry[];
  captainGain: Entry[];
  ownership: { label: string; pct: number }[];
  differential: { userId: string; player: string; pct: number; points: number; weeks: number } | null;
  motmHunters: Entry[];
  cards: (Entry & { yellow: number; red: number })[];
  clubFans: { userId: string; club: string; pct: number }[];
  weekWinner: { userId: string; points: number } | null; // son haftanın birincisi
  closestWeek: { userId: string; secondId: string; diff: number; weekLabel: string; points: number; secondPoints: number } | null;
  comeback: { userId: string; gain: number; from: number; to: number; weekLabel: string } | null;
  comebackRunners: Entry[];
  worstWeek: { userId: string; points: number; weekLabel: string; avg: number } | null;
  // Yalnızca sayının kendi haftası (rekor tablosu için olanlar sezon geneli kalır)
  weekClosest: { userId: string; secondId: string; diff: number; points: number; secondPoints: number } | null;
  weekWorst: { userId: string; points: number; avg: number } | null;
  weekComeback: { userId: string; gain: number; from: number; to: number } | null;
  weekComebackRunners: Entry[];
  race: { userId: string; total: number }[];
  gapNow: number;
  gapBefore: number | null;
  gap23Now: number | null; // 2. ile 3. arasındaki puan farkı (şimdi)
  gap23Before: number | null; // ... geçen haftaki tabloda
  captainChangers: Entry[];
  weekAvg: number;
  latestCaptainStar: { userId: string; player: string; points: number } | null;
  formations: FormationFacts;
}

interface FormationFacts {
  total: number; // toplam kadro sayısı
  dist: { formation: string; count: number }[]; // çoktan aza
  avgPoints: { formation: string; avg: number; count: number }[]; // yüksekten düşüğe
  changers: (Entry & { list: string[] })[]; // en çok farklı diziliş
  loyal: (Entry & { formation: string })[]; // hep aynı diziliş
  attack: Entry[]; // ortalama forvet
  defence: Entry[]; // ortalama defans
  matrixCols: string[];
  matrix: { userId: string; cells: number[]; hiIdx: number }[];
  latest: { userId: string; formation: string }[]; // son haftanın dizilişleri
}

function weekLabel(w: WeekInfo): string {
  return w.name || `${w.weekNumber}. hafta`;
}

function computeFacts(data: GazeteData, W: WeekInfo[]): Facts {
  const weekIds = W.map((w) => w.id);
  const latest = W[W.length - 1];

  const coverage = new Map<string, number>();
  for (const [u, byWeek] of data.picks) {
    coverage.set(u, weekIds.filter((id) => byWeek.has(id)).length);
  }
  // Tüm haftalarda kadrosu kayıtlı olmayan takımlar sayı kartlarına girmez.
  const minCoverage = W.length;
  const eligible = new Set(
    [...coverage.entries()].filter(([, c]) => c >= minCoverage).map(([u]) => u)
  );

  // Koleksiyoncu / Sadık
  const collector: Entry[] = [];
  for (const u of eligible) {
    const set = new Set<string>();
    for (const id of weekIds) data.picks.get(u)?.get(id)?.playerIds.forEach((p) => set.add(p));
    collector.push({ userId: u, value: set.size });
  }

  // Transfer delisi
  const transfers: Entry[] = [];
  for (const u of eligible) {
    let count = 0;
    for (let i = 1; i < weekIds.length; i++) {
      const prev = data.picks.get(u)?.get(weekIds[i - 1]);
      const cur = data.picks.get(u)?.get(weekIds[i]);
      if (!prev || !cur) continue;
      const prevSet = new Set(prev.playerIds);
      count += cur.playerIds.filter((p) => !prevSet.has(p)).length;
    }
    transfers.push({ userId: u, value: count });
  }

  // Haftalık puan serileri
  let bestWeek: Facts["bestWeek"] = null;
  const bestPerUser = new Map<string, number>();
  const stable: Facts["stable"] = [];
  for (const [u, byWeek] of data.scores) {
    const pts = weekIds.filter((id) => byWeek.has(id)).map((id) => byWeek.get(id)!);
    if (pts.length === 0) continue;
    for (const w of W) {
      const p = byWeek.get(w.id);
      if (p === undefined) continue;
      if (p > (bestPerUser.get(u) ?? -1)) bestPerUser.set(u, p);
      if (!bestWeek || p > bestWeek.value) {
        bestWeek = { userId: u, value: p, weekId: w.id, weekLabel: weekLabel(w) };
      }
    }
    if (pts.length >= 3) {
      const mean = pts.reduce((a, b) => a + b, 0) / pts.length;
      const sd = Math.sqrt(pts.reduce((a, b) => a + (b - mean) ** 2, 0) / pts.length);
      stable.push({ userId: u, value: sd, min: Math.min(...pts), max: Math.max(...pts) });
    }
  }
  const bestWeekRunners = sortDesc(
    [...bestPerUser.entries()]
      .filter(([u]) => u !== bestWeek?.userId)
      .map(([u, v]) => ({ userId: u, value: v }))
  );

  // Bu haftanın en yüksek puanı (sezon rekoruysa işaretlenir)
  let weekBest: Facts["weekBest"] = null;
  const weekBestRunners: Entry[] = [];
  {
    const cur: Entry[] = [];
    for (const [u, byWeek] of data.scores) {
      const p = byWeek.get(latest.id);
      if (p !== undefined && p > 0) cur.push({ userId: u, value: p });
    }
    cur.sort((a, b) => b.value - a.value);
    if (cur[0]) {
      let prevMax = 0;
      for (const w of W.slice(0, -1))
        for (const [, byWeek] of data.scores) prevMax = Math.max(prevMax, byWeek.get(w.id) ?? 0);
      weekBest = { userId: cur[0].userId, value: cur[0].value, isRecord: W.length > 1 && cur[0].value > prevMax };
      weekBestRunners.push(...cur.slice(1));
    }
  }

  // Hafta şampiyonu + seri
  const winsByWeek: string[][] = [];
  const winCount = new Map<string, number>();
  let weekWinner: Facts["weekWinner"] = null;
  for (const w of W) {
    let max = -Infinity;
    for (const [, byWeek] of data.scores) {
      const p = byWeek.get(w.id);
      if (p !== undefined && p > max) max = p;
    }
    const winners: string[] = [];
    if (max > 0) {
      for (const [u, byWeek] of data.scores) if (byWeek.get(w.id) === max) winners.push(u);
    }
    winsByWeek.push(winners);
    winners.forEach((u) => winCount.set(u, (winCount.get(u) ?? 0) + 1));
    if (w.id === latest.id && winners.length > 0) weekWinner = { userId: winners[0], points: max };
  }
  const champions = sortDesc([...winCount.entries()].map(([u, v]) => ({ userId: u, value: v })));
  const longestStreak = new Map<string, number>();
  for (const [u] of winCount) {
    let best = 0;
    let run = 0;
    for (const winners of winsByWeek) {
      if (winners.includes(u)) {
        run += 1;
        best = Math.max(best, run);
      } else run = 0;
    }
    longestStreak.set(u, best);
  }

  // Yükselen / düşen (genel sıralamadaki yer değişimi)
  function rankAt(k: number): Map<string, number> {
    const totals: [string, number][] = [];
    for (const [u, byWeek] of data.scores) {
      let t = 0;
      let has = false;
      for (let i = 0; i <= k; i++) {
        const p = byWeek.get(weekIds[i]);
        if (p !== undefined) {
          t += p;
          has = true;
        }
      }
      if (has) totals.push([u, t]);
    }
    totals.sort((a, b) => b[1] - a[1]);
    return new Map(totals.map(([u], i) => [u, i + 1]));
  }
  let riser: Facts["riser"] = null;
  let faller: Facts["faller"] = null;
  for (let k = Math.max(1, weekIds.length - 1); k < weekIds.length; k++) {
    const before = rankAt(k - 1);
    const after = rankAt(k);
    for (const [u, r] of after) {
      const b = before.get(u);
      if (b === undefined) continue;
      const change = b - r;
      if (change > 0 && (!riser || change > riser.value))
        riser = { userId: u, value: change, weekLabel: weekLabel(W[k]) };
      if (change < 0 && (!faller || -change > faller.value))
        faller = { userId: u, value: -change, weekLabel: weekLabel(W[k]) };
    }
  }

  // Kaptan isabeti / geliri
  const captainHits: Entry[] = [];
  const captainGain: Entry[] = [];
  for (const u of eligible) {
    let hits = 0;
    let gain = 0;
    for (const w of W) {
      const cap = data.picks.get(u)?.get(w.id)?.captainId;
      const weekStats = data.stats.get(w.id);
      if (!cap || !weekStats) continue;
      const s = weekStats.get(cap);
      if (!s) continue;
      let maxPts = 0;
      for (const st of weekStats.values()) if (st.points > maxPts) maxPts = st.points;
      if (maxPts > 0 && s.points >= maxPts) hits += 1;
      if (s.minutes > 0) gain += s.points * (data.captainMult - 1);
    }
    captainHits.push({ userId: u, value: hits });
    captainGain.push({ userId: u, value: Math.round(gain) });
  }

  // Kalabalık seçimi + Farklı düşünen (son haftanın kadroları)
  const latestSquads: [string, PickSet][] = [];
  for (const [u, byWeek] of data.picks) {
    const s = byWeek.get(latest.id);
    if (s && s.playerIds.length > 0) latestSquads.push([u, s]);
  }
  const owners = new Map<string, number>();
  for (const [, s] of latestSquads) for (const p of s.playerIds) owners.set(p, (owners.get(p) ?? 0) + 1);
  const squadCount = latestSquads.length;
  const ownership = [...owners.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([p, c]) => ({
      label: data.players.get(p)?.name ?? "?",
      pct: Math.round((c / Math.max(1, squadCount)) * 100),
    }));

  // Farklı düşünen: her hafta, o haftanın kadrolarının en fazla %25'inde bulunan bir
  // oyuncuyu seçen takımın, o haftalarda o oyuncudan aldığı puanlar toplanır.
  // (Sahiplik her hafta kendi haftasının kadrolarına göre ölçülür; sezon boyunca
  // herkesin tuttuğu bir oyuncu, sonradan terk edilince "farklı düşünen" sayılmaz.)
  const diffMap = new Map<string, { userId: string; playerId: string; points: number; weeks: number; pctSum: number }>();
  for (const w of W) {
    const squads: [string, PickSet][] = [];
    for (const [u, byWeek] of data.picks) {
      const sq = byWeek.get(w.id);
      if (sq && sq.playerIds.length > 0) squads.push([u, sq]);
    }
    if (squads.length < 4) continue;
    const own = new Map<string, number>();
    for (const [, sq] of squads) for (const p of sq.playerIds) own.set(p, (own.get(p) ?? 0) + 1);
    for (const [u, sq] of squads) {
      for (const p of sq.playerIds) {
        const pct = ((own.get(p) ?? 0) / squads.length) * 100;
        const st = data.stats.get(w.id)?.get(p);
        if (pct > 25 || !st || st.minutes <= 0 || st.points <= 0) continue;
        const key = u + "|" + p;
        const cur = diffMap.get(key) ?? { userId: u, playerId: p, points: 0, weeks: 0, pctSum: 0 };
        cur.points += st.points;
        cur.weeks += 1;
        cur.pctSum += pct;
        diffMap.set(key, cur);
      }
    }
  }
  let differential: Facts["differential"] = null;
  for (const d of diffMap.values()) {
    if (!differential || d.points > differential.points) {
      differential = {
        userId: d.userId,
        player: data.players.get(d.playerId)?.name ?? "?",
        pct: Math.round(d.pctSum / d.weeks),
        points: d.points,
        weeks: d.weeks,
      };
    }
  }

  // Yıldız avcısı + Centilmen/Haşin
  const motmHunters: Entry[] = [];
  const cards: Facts["cards"] = [];
  for (const u of eligible) {
    let motm = 0;
    let yellow = 0;
    let red = 0;
    for (const w of [latest]) {
      const squad = data.picks.get(u)?.get(w.id);
      if (!squad) continue;
      for (const p of squad.playerIds) {
        const st = data.stats.get(w.id)?.get(p);
        if (!st) continue;
        if (st.motm) motm += 1;
        yellow += st.yellow;
        red += st.red;
      }
    }
    motmHunters.push({ userId: u, value: motm });
    cards.push({ userId: u, value: yellow + red, yellow, red });
  }

  // Kulüp hayranı (son hafta kadrosundaki kulüp yüzdesi)
  const clubBest = new Map<string, { userId: string; club: string; pct: number }>();
  for (const [u, s] of latestSquads) {
    const counts = new Map<string, number>();
    for (const p of s.playerIds) {
      const c = data.players.get(p)?.club;
      if (c && CLUB_NAMES[c]) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    for (const [club, n] of counts) {
      const pct = Math.round((n / s.playerIds.length) * 100);
      const cur = clubBest.get(club);
      if (!cur || pct > cur.pct) clubBest.set(club, { userId: u, club, pct });
    }
  }
  const clubFans = [...clubBest.values()].sort((a, b) => b.pct - a.pct);

  // Son dakika golü / Pes etmeyen / Kötü hafta
  let closestWeek: Facts["closestWeek"] = null;
  let worstWeek: Facts["worstWeek"] = null;
  const comebackAll: Entry[] = [];
  let comeback: Facts["comeback"] = null;
  const weekAvgOf = (id: number) => {
    const v = [...data.scores.values()].map((m) => m.get(id)).filter((x): x is number => x !== undefined && x > 0);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  for (const w of W) {
    const list = [...data.scores.entries()]
      .map(([u, m]) => ({ u, p: m.get(w.id) }))
      .filter((x): x is { u: string; p: number } => x.p !== undefined && x.p > 0)
      .sort((a, b) => b.p - a.p);
    if (list.length >= 2 && list[0].p > list[1].p) {
      const diff = list[0].p - list[1].p;
      if (!closestWeek || diff < closestWeek.diff)
        closestWeek = { userId: list[0].u, secondId: list[1].u, diff, weekLabel: weekLabel(w), points: list[0].p, secondPoints: list[1].p };
    }
    const low = list[list.length - 1];
    if (low && list.length >= 3 && (!worstWeek || low.p < worstWeek.points))
      worstWeek = { userId: low.u, points: low.p, weekLabel: weekLabel(w), avg: Math.round(weekAvgOf(w.id)) };
  }
  for (const [u, byWeek] of data.scores) {
    let best: { gain: number; from: number; to: number; w: WeekInfo } | null = null;
    for (let i = 1; i < W.length; i++) {
      const a = byWeek.get(W[i - 1].id);
      const b = byWeek.get(W[i].id);
      if (a === undefined || b === undefined || a <= 0) continue;
      if (b - a > 0 && (!best || b - a > best.gain)) best = { gain: b - a, from: a, to: b, w: W[i] };
    }
    if (best) {
      comebackAll.push({ userId: u, value: best.gain });
      if (!comeback || best.gain > comeback.gain)
        comeback = { userId: u, gain: best.gain, from: best.from, to: best.to, weekLabel: weekLabel(best.w) };
    }
  }
  const comebackRunners = sortDesc(comebackAll).filter((e) => e.userId !== comeback?.userId);

  // Yalnızca bu haftanın (ve bir önceki haftaya göre farkın) verisi
  let weekClosest: Facts["weekClosest"] = null;
  let weekWorst: Facts["weekWorst"] = null;
  {
    const list = [...data.scores.entries()]
      .map(([u, m]) => ({ u, p: m.get(latest.id) }))
      .filter((x): x is { u: string; p: number } => x.p !== undefined && x.p > 0)
      .sort((a, b) => b.p - a.p);
    if (list.length >= 2 && list[0].p > list[1].p)
      weekClosest = { userId: list[0].u, secondId: list[1].u, diff: list[0].p - list[1].p, points: list[0].p, secondPoints: list[1].p };
    const low = list[list.length - 1];
    if (low && list.length >= 3) weekWorst = { userId: low.u, points: low.p, avg: Math.round(weekAvgOf(latest.id)) };
  }
  let weekComeback: Facts["weekComeback"] = null;
  const weekComebackAll: Entry[] = [];
  if (W.length >= 2) {
    const prevW = W[W.length - 2];
    for (const [u, byWeek] of data.scores) {
      const a = byWeek.get(prevW.id);
      const b = byWeek.get(latest.id);
      if (a === undefined || b === undefined || a <= 0 || b - a <= 0) continue;
      weekComebackAll.push({ userId: u, value: b - a });
      if (!weekComeback || b - a > weekComeback.gain) weekComeback = { userId: u, gain: b - a, from: a, to: b };
    }
  }
  const weekComebackRunners = sortDesc(weekComebackAll).filter((e) => e.userId !== weekComeback?.userId);

  // Zirve yarışı
  const totalsAt = (k: number) =>
    [...data.scores.entries()]
      .map(([u, m]) => {
        let t = 0;
        for (let i = 0; i <= k; i++) t += m.get(weekIds[i]) ?? 0;
        return { userId: u, total: t };
      })
      .filter((x) => x.total > 0)
      .sort((a, b) => b.total - a.total);
  const race = totalsAt(weekIds.length - 1).slice(0, 3);
  const gapNow = race.length >= 2 ? race[0].total - race[1].total : 0;
  let gapBefore: number | null = null;
  let gap23Before: number | null = null;
  if (weekIds.length >= 3) {
    const t = totalsAt(weekIds.length - 2);
    if (t.length >= 2) gapBefore = t[0].total - t[1].total;
    if (t.length >= 3) gap23Before = t[1].total - t[2].total;
  }
  const gap23Now = race.length >= 3 ? race[1].total - race[2].total : null;

  // Kaptan değiştiren
  const captainChangers: Entry[] = [];
  for (const u of eligible) {
    const set = new Set<string>();
    for (const id of weekIds) {
      const c = data.picks.get(u)?.get(id)?.captainId;
      if (c) set.add(c);
    }
    captainChangers.push({ userId: u, value: set.size });
  }

  // Son haftanın kaptan yıldızı (Haftanın haberi için)
  let latestCaptainStar: Facts["latestCaptainStar"] = null;
  for (const [u, byWeek] of data.picks) {
    const cap = byWeek.get(latest.id)?.captainId;
    const st = cap ? data.stats.get(latest.id)?.get(cap) : undefined;
    if (cap && st && st.minutes > 0) {
      const pts = Math.round(st.points * data.captainMult);
      if (!latestCaptainStar || pts > latestCaptainStar.points)
        latestCaptainStar = { userId: u, player: data.players.get(cap)?.name ?? "?", points: pts };
    }
  }

  // Diziliş istatistikleri (DEF-MID-FWD sayısından)
  const formByUser = new Map<string, { w: number; f: string; def: number; fwd: number }[]>();
  for (const [u, byWeek] of data.picks) {
    for (const w of W) {
      const sq = byWeek.get(w.id);
      if (!sq) continue;
      let def = 0, mid = 0, fwd = 0;
      for (const p of sq.playerIds) {
        const pos = data.players.get(p)?.position;
        if (pos === "DEF") def++;
        else if (pos === "MID") mid++;
        else if (pos === "FWD") fwd++;
      }
      if (def + mid + fwd !== 10) continue;
      if (!formByUser.has(u)) formByUser.set(u, []);
      formByUser.get(u)!.push({ w: w.id, f: `${def}-${mid}-${fwd}`, def, fwd });
    }
  }
  const distMap = new Map<string, number>();
  const ptsMap = new Map<string, { sum: number; n: number }>();
  let totalSquads = 0;
  for (const [u, list] of formByUser) {
    for (const x of list) {
      totalSquads++;
      distMap.set(x.f, (distMap.get(x.f) ?? 0) + 1);
      const pts = data.scores.get(u)?.get(x.w);
      if (pts !== undefined && pts > 0) {
        const cur = ptsMap.get(x.f) ?? { sum: 0, n: 0 };
        cur.sum += pts;
        cur.n += 1;
        ptsMap.set(x.f, cur);
      }
    }
  }
  const dist = [...distMap.entries()].map(([formation, count]) => ({ formation, count })).sort((a, b) => b.count - a.count);
  const avgPoints = [...ptsMap.entries()]
    .filter(([, v]) => v.n >= 3)
    .map(([formation, v]) => ({ formation, avg: Math.round(v.sum / v.n), count: v.n }))
    .sort((a, b) => b.avg - a.avg);
  const fChangers: FormationFacts["changers"] = [];
  const fLoyal: FormationFacts["loyal"] = [];
  const fAttack: Entry[] = [];
  const fDefence: Entry[] = [];
  const matrixCols = dist.slice(0, 5).map((d) => d.formation);
  const matrix: FormationFacts["matrix"] = [];
  for (const [u, list] of formByUser) {
    if (!eligible.has(u)) continue;
    const set = [...new Set(list.map((x) => x.f))];
    fChangers.push({ userId: u, value: set.length, list: set });
    if (set.length === 1 && list.length >= 3) fLoyal.push({ userId: u, value: list.length, formation: set[0] });
    fAttack.push({ userId: u, value: list.reduce((a, x) => a + x.fwd, 0) / list.length });
    fDefence.push({ userId: u, value: list.reduce((a, x) => a + x.def, 0) / list.length });
  }
  for (const [u, list] of formByUser) {
    const cells = matrixCols.map((c) => list.filter((x) => x.f === c).length);
    const max = Math.max(...cells, 0);
    matrix.push({ userId: u, cells, hiIdx: max > 0 ? cells.indexOf(max) : -1 });
  }
  const formations: FormationFacts = {
    total: totalSquads,
    dist,
    avgPoints,
    changers: sortDesc(fChangers) as FormationFacts["changers"],
    loyal: [...fLoyal].sort((a, b) => b.value - a.value),
    attack: sortDesc(fAttack),
    defence: sortDesc(fDefence),
    matrixCols,
    matrix,
    latest: [...formByUser.entries()]
      .map(([u, list]) => ({ userId: u, formation: list.find((x) => x.w === latest.id)?.f ?? "" }))
      .filter((x) => x.formation),
  };

  return {
    collector,
    loyal: sortAsc(collector),
    transfers,
    bestWeek,
    bestWeekRunners,
    weekBest,
    weekBestRunners,
    stable: [...stable].sort((a, b) => a.value - b.value),
    champions,
    longestStreak,
    riser,
    faller,
    captainHits,
    captainGain,
    ownership,
    differential,
    motmHunters,
    cards,
    clubFans,
    weekWinner,
    closestWeek,
    comeback,
    comebackRunners,
    worstWeek,
    weekClosest,
    weekWorst,
    weekComeback,
    weekComebackRunners,
    race,
    gapNow,
    gapBefore,
    gap23Now,
    gap23Before,
    captainChangers,
    weekAvg: Math.round(weekAvgOf(latest.id)),
    latestCaptainStar,
    formations,
  };
}

// ───────────────────────── Başlık kalıpları ─────────────────────────
// Her kategori için birkaç farklı kalıp var; hafta numarasına göre sırayla
// seçilir ki aynı cümle her hafta tekrar etmesin.

function pick<T>(variants: T[], seed: number): T {
  return variants[((seed % variants.length) + variants.length) % variants.length];
}

function after(entries: Entry[], data: GazeteData, fmt: (e: Entry) => string, skip = 1): string | undefined {
  const rest = entries.slice(skip, skip + 2);
  if (rest.length === 0) return undefined;
  return (
    "Ardından: " +
    rest.map((e) => `${data.teams.get(e.userId)?.name ?? "?"} (${fmt(e)})`).join(" · ")
  );
}

function buildStories(data: GazeteData, W: WeekInfo[], facts: Facts, seed: number): Record<string, Story> {
  const T = (id: string) => data.teams.get(id);
  const out: Record<string, Story> = {};
  const add = (s: Story | null) => {
    if (s) out[s.id] = s;
  };
  const n = (v: number) => String(Math.round(v));
  const latest = W[W.length - 1];

  // Koleksiyoncu
  const c1 = facts.collector[0];
  if (c1 && T(c1.userId) && c1.value > 0) {
    const t = T(c1.userId)!;
    add({
      id: "collector",
      kicker: "Koleksiyoncu",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: `${c1.value} farklı futbolcuyla ` }, { text: t.name, hot: true }, { text: " rekor kırdı!" }],
          [{ text: t.name, hot: true }, { text: ` sezonda tam ` }, { text: `${c1.value} oyuncu`, hot: true }, { text: " kullandı" }],
          [{ text: "Kadro kapısı hiç kapanmadı: " }, { text: t.name, hot: true }, { text: ` ${c1.value} farklı oyuncu denedi` }],
        ],
        seed
      ),
      deck: "Sezon boyunca kadrosuna en çok farklı oyuncuyu katan takım.",
      bigNumber: String(c1.value),
      bigLabel: "farklı futbolcu kullandı",
      after: after(facts.collector, data, (e) => `${e.value} oyuncu`),
    });
  }

  // Sadık
  const l1 = facts.loyal[0];
  if (l1 && T(l1.userId) && facts.loyal.length > 1) {
    const t = T(l1.userId)!;
    add({
      id: "loyal",
      kicker: "Sadık",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: " kadrosuna " }, { text: `${l1.value} oyuncuyla`, hot: true }, { text: " yetindi" }],
          [{ text: "Değişime kapalı: " }, { text: t.name, hot: true }, { text: ` sadece ${l1.value} farklı oyuncu kullandı` }],
        ],
        seed + 1
      ),
      deck: "Kadrosunu en az değiştiren, aynı oyunculara güvenen takım.",
      after: after(facts.loyal, data, (e) => `${e.value} oyuncu`),
    });
  }

  // Transfer delisi
  const t1 = sortDesc(facts.transfers)[0];
  if (t1 && T(t1.userId) && t1.value > 0) {
    const t = T(t1.userId)!;
    add({
      id: "transfers",
      kicker: "Transfer delisi",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: " durmadı: " }, { text: `${t1.value} transfer!`, hot: true }],
          [{ text: t.name, hot: true }, { text: " transfer piyasasını salladı: " }, { text: `${t1.value} transfer`, hot: true }],
        ],
        seed + 2
      ),
      deck: "Haftalar arasında kadrosuna en çok yeni oyuncu alan takım.",
      after: after(sortDesc(facts.transfers), data, (e) => `${e.value} transfer`),
    });
  }

  // Haftanın en yüksek puanı (yalnızca bu hafta; sezon rekoruysa belirtilir)
  const bw = facts.weekBest;
  if (bw && T(bw.userId)) {
    const t = T(bw.userId)!;
    add({
      id: "bestweek",
      kicker: bw.isRecord ? "Sezon rekoru" : "Haftanın en yüksek puanı",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: bw.isRecord ? " rekor kırdı: " : " haftanın en iyisi: " }, { text: `${bw.value} puan`, hot: true }],
          [{ text: bw.isRecord ? "Rekor haftası: " : "Bu haftanın zirvesi: " }, { text: t.name, hot: true }, { text: " " }, { text: `${bw.value} puan!`, hot: true }],
        ],
        seed + 3
      ),
      deck: bw.isRecord
        ? `Bu hafta alınan en yüksek puan, aynı zamanda sezonun yeni rekoru.`
        : `Bu hafta tek başına alınan en yüksek puan.`,
      bigNumber: String(bw.value),
      bigLabel: "puan · bu hafta",
      after: facts.weekBestRunners[0]
        ? `Ardından: ${T(facts.weekBestRunners[0].userId)?.name ?? "?"} (${facts.weekBestRunners[0].value})`
        : undefined,
    });
  }

  // Hafta şampiyonu
  const ch = facts.champions[0];
  if (ch && T(ch.userId)) {
    const t = T(ch.userId)!;
    const streak = facts.longestStreak.get(ch.userId) ?? 1;
    add({
      id: "champion",
      kicker: "Hafta şampiyonu",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: " haftaların patronu: " }, { text: `${ch.value} kez 1.`, hot: true }],
          [{ text: t.name, hot: true }, { text: " zirveyi bırakmıyor: " }, { text: `${ch.value} haftalık birincilik`, hot: true }],
        ],
        seed + 5
      ),
      deck: `En çok hafta birinci bitiren takım. En uzun seri: üst üste ${streak} hafta.`,
      after: after(facts.champions, data, (e) => String(e.value)),
    });
  }

  // Yükselen / düşen
  if (facts.riser && T(facts.riser.userId)) {
    const t = T(facts.riser.userId)!;
    add({
      id: "riser",
      kicker: "Yükselen",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: " bir haftada " }, { text: `${facts.riser.value} basamak`, hot: true }, { text: " atladı" }],
          [{ text: "Roket gibi: " }, { text: t.name, hot: true }, { text: ` ${facts.riser.value} sıra yükseldi` }],
        ],
        seed + 6
      ),
      deck: "Bu hafta genel sıralamada en çok yer atlayan takım.",
      after:
        facts.faller && T(facts.faller.userId)
          ? `Düşen: ${T(facts.faller.userId)!.name} −${facts.faller.value}`
          : undefined,
    });
  }

  // Kaptan isabeti
  const k1 = sortDesc(facts.captainHits)[0];
  if (k1 && T(k1.userId) && k1.value > 0) {
    const t = T(k1.userId)!;
    add({
      id: "captainhit",
      kicker: "Kaptan isabeti",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: " kaptan seçiminde " }, { text: `${k1.value} kez`, hot: true }, { text: " tam isabet" }],
          [{ text: "Kaptanlık sanatı: " }, { text: t.name, hot: true }, { text: ` ${k1.value} haftada en iyiyi seçti` }],
        ],
        seed + 7
      ),
      deck: "Kaptanı, o haftanın en çok puan alan oyuncusu olan hafta sayısı.",
      after: after(sortDesc(facts.captainHits), data, (e) => String(e.value)),
    });
  }

  // Kaptan geliri
  const g1 = sortDesc(facts.captainGain)[0];
  if (g1 && T(g1.userId) && g1.value > 0) {
    const t = T(g1.userId)!;
    add({
      id: "captaingain",
      kicker: "Kaptan geliri",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: "Kaptanlık getirisi: " }, { text: t.name, hot: true }, { text: " " }, { text: `+${g1.value} puan`, hot: true }, { text: " kazandı" }],
          [{ text: t.name, hot: true }, { text: " kaptan bandıyla " }, { text: `+${g1.value} puan`, hot: true }, { text: " kopardı" }],
        ],
        seed + 8
      ),
      deck: "Kaptanlık çarpanından en çok puan toplayan takım.",
      after: after(sortDesc(facts.captainGain), data, (e) => `+${e.value}`),
    });
  }

  // Kalabalık seçimi
  if (facts.ownership.length > 0) {
    const top = facts.ownership[0];
    add({
      id: "crowd",
      kicker: "En çok tercih edilenler",
      headline: [{ text: "Kadroların gözdesi: " }, { text: `${top.label} %${top.pct}`, hot: true }, { text: " ile zirvede" }],
      deck: "En çok kadroda bulunan oyuncular — her çubuk, o oyuncuyu kadrosuna alan takımların yüzdesi.",
      bars: facts.ownership,
      full: true,
    });
  }

  // Farklı düşünen
  if (facts.differential && T(facts.differential.userId)) {
    const d = facts.differential;
    const t = T(d.userId)!;
    add({
      id: "differential",
      kicker: "Farklı düşünen",
      team: t,
      headline: [{ text: "Kalabalığa karışmadı: " }, { text: t.name, hot: true }, { text: " kadrosunda " }, { text: d.player, hot: true }, { text: " var" }],
      deck: `${d.weeks} hafta boyunca takımların ortalama yalnızca %${d.pct} oranında kadrosunda olan bu oyuncu, ona güvenen takıma ${d.points} puan getirdi.`,
      full: true,
    });
  }

  // Yıldız avcısı
  const m1 = sortDesc(facts.motmHunters)[0];
  if (m1 && T(m1.userId) && m1.value > 0) {
    const t = T(m1.userId)!;
    add({
      id: "motm",
      kicker: "Yıldız avcısı",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: ": oyuncuları " }, { text: `${m1.value} kez`, hot: true }, { text: " bu hafta Maçın Yıldızı seçildi" }],
          [{ text: "Haftanın yıldızları onda: " }, { text: t.name, hot: true }, { text: ` ${m1.value} Maçın Yıldızı` }],
        ],
        seed + 9
      ),
      deck: `${latest.weekNumber}. haftada kadrosundaki oyuncular en çok Maçın Yıldızı seçilen takım.`,
      after: after(sortDesc(facts.motmHunters), data, (e) => String(e.value)),
    });
  }

  // Centilmen / haşin
  if (facts.cards.length > 1) {
    const byCards = [...facts.cards].sort((a, b) => a.value - b.value);
    const min = byCards[0].value;
    const cleanest = byCards.filter((x) => x.value === min && T(x.userId));
    const rough = byCards[byCards.length - 1];
    if (cleanest.length > 0) {
      const gentle = cleanest[0];
      const t = T(gentle.userId)!;
      const others = cleanest.length - 1;
      const kartText = min === 0 ? "hiç kart görmedi" : `sadece ${min} kart gördü`;
      add({
        id: "gentle",
        kicker: "Centilmen",
        team: t,
        headline: [
          { text: "Fair play: " },
          { text: t.name, hot: true },
          { text: others > 0 ? ` ve ${others} takım daha bu hafta ` : " bu hafta " },
          { text: kartText, hot: true },
        ],
        deck: `${latest.weekNumber}. haftada kadrosundaki oyuncular en az kart gören takım.`,
        after:
          rough.value > min && T(rough.userId)
            ? `En haşin: ${T(rough.userId)!.name} · ${rough.yellow} sarı, ${rough.red} kırmızı`
            : undefined,
      });
    }
  }

  // Son dakika golü
  if (facts.weekClosest && T(facts.weekClosest.userId)) {
    const c = facts.weekClosest;
    const t = T(c.userId)!;
    add({
      id: "closest",
      kicker: "Son dakika golü",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: ", haftayı sadece " }, { text: `${c.diff} puan`, hot: true }, { text: " farkla kazandı" }],
          [{ text: "Nefes kesen hafta: " }, { text: t.name, hot: true }, { text: ` ${c.diff} puanla öne geçti` }],
        ],
        seed + 10
      ),
      deck: `Bu haftanın birincilik yarışı. İkinci: ${T(c.secondId)?.name ?? "?"} (${c.points} – ${c.secondPoints}).`,
      bigNumber: String(c.diff),
      bigLabel: "puan fark",
    });
  }

  // Pes etmeyen
  if (facts.weekComeback && T(facts.weekComeback.userId)) {
    const c = facts.weekComeback;
    const t = T(c.userId)!;
    add({
      id: "comeback",
      kicker: "Pes etmeyen",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: " bir haftada " }, { text: `+${c.gain} puan`, hot: true }, { text: " artırdı" }],
          [{ text: "Küllerinden doğdu: " }, { text: t.name, hot: true }, { text: ` ${c.from} → ${c.to}` }],
        ],
        seed + 11
      ),
      deck: `Bir önceki haftaya göre en büyük puan yükselişi (${c.from} → ${c.to}).`,
      bigNumber: `+${c.gain}`,
      bigLabel: "puan",
      after: after(facts.weekComebackRunners, data, (e) => `+${e.value}`, 0),
    });
  }

  // Kötü hafta
  if (facts.weekWorst && T(facts.weekWorst.userId)) {
    const c = facts.weekWorst;
    const t = T(c.userId)!;
    add({
      id: "worst",
      kicker: "Kötü hafta",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: "Bir türlü olmadı: " }, { text: t.name, hot: true }, { text: " bu hafta sadece " }, { text: `${c.points} puan`, hot: true }, { text: " alabildi" }],
          [{ text: "Unutulması gereken hafta: " }, { text: t.name, hot: true }, { text: ` ${c.points} puanda kaldı` }],
        ],
        seed + 12
      ),
      deck: `Bu haftanın en düşük puanı. Haftanın ortalaması ${c.avg} idi.`,
      bigNumber: String(c.points),
      bigLabel: "puan · haftanın en düşüğü",
    });
  }

  // Zirve yarışı
  if (facts.race.length >= 2) {
    const top = facts.race[0].total;
    const trend =
      facts.gapBefore === null
        ? ""
        : facts.gapNow < facts.gapBefore
        ? ` Fark geçen hafta ${facts.gapBefore} puandı, kapanıyor.`
        : facts.gapNow > facts.gapBefore
        ? ` Fark geçen hafta ${facts.gapBefore} puandı, açılıyor.`
        : ` Fark geçen haftayla aynı.`;
    const leader = T(facts.race[0].userId);
    if (leader) {
      add({
        id: "race",
        kicker: "Zirve yarışı",
        headline: [
          { text: "Liderle ikinci arasında " },
          { text: facts.gapNow === 0 ? "hiç fark" : `${facts.gapNow} puan`, hot: true },
          { text: facts.gapNow === 0 ? " yok" : " var" },
        ],
        deck: trend.trim() || "Genel sıralamada ilk üç takım.",
        stats: [
          {
            label: `1.–2. arası${facts.race[1] && T(facts.race[1].userId) ? ` (${leader.name} – ${T(facts.race[1].userId)!.name})` : ""}`,
            value: `${facts.gapNow} puan · geçen hafta ${facts.gapBefore === null ? "—" : facts.gapBefore}`,
          },
          ...(facts.gap23Now !== null && facts.race[2] && T(facts.race[1].userId) && T(facts.race[2].userId)
            ? [
                {
                  label: `2.–3. arası (${T(facts.race[1].userId)!.name} – ${T(facts.race[2].userId)!.name})`,
                  value: `${facts.gap23Now} puan · geçen hafta ${facts.gap23Before === null ? "—" : facts.gap23Before}`,
                },
              ]
            : []),
        ],
        race: facts.race
          .map((r) => ({ team: T(r.userId)!, points: r.total, pct: Math.round((r.total / top) * 100) }))
          .filter((r) => r.team),
      });
    }
  }

  // Kaptan değiştiren
  const cc = sortDesc(facts.captainChangers);
  if (cc[0] && T(cc[0].userId) && cc[0].value > 1) {
    const t = T(cc[0].userId)!;
    const least = sortAsc(facts.captainChangers)[0];
    add({
      id: "captainchanger",
      kicker: "Kaptan değiştiren",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: ` ${W.length} haftada ` }, { text: `${cc[0].value} farklı kaptan`, hot: true }, { text: " denedi" }],
          [{ text: "Kaptan bandı el değiştirdi: " }, { text: t.name, hot: true }, { text: ` ${cc[0].value} farklı isim` }],
        ],
        seed + 13
      ),
      deck: "Kaptanlığı en çok farklı oyuncuya veren takım.",
      bigNumber: String(cc[0].value),
      bigLabel: "farklı kaptan",
      after:
        least && T(least.userId) && least.userId !== cc[0].userId
          ? `En sadık: ${T(least.userId)!.name} (${least.value} kaptan)`
          : undefined,
    });
  }

  // Rekorlar tablosu
  {
    const rows: { team: GazeteTeam; label: string; value: string }[] = [];
    const addRow = (uid: string | undefined, label: string, value: string) => {
      const team = uid ? T(uid) : undefined;
      if (team) rows.push({ team, label, value });
    };
    addRow(facts.bestWeek?.userId, "En yüksek puan", facts.bestWeek ? `${facts.bestWeek.value} · ${facts.bestWeek.weekLabel}` : "");
    addRow(facts.worstWeek?.userId, "En düşük puan", facts.worstWeek ? `${facts.worstWeek.points} · ${facts.worstWeek.weekLabel}` : "");
    // En uzun liderlik: genel sıralamada üst üste en çok hafta zirvede kalan
    {
      const ranksAll = cumulativeTotals(data, W).map((c) => rankedUsers(data, c));
      let bestRun: { userId: string; len: number } | null = null;
      let curId: string | undefined;
      let curLen = 0;
      for (const r of ranksAll) {
        const top = r[0];
        if (!top) {
          curId = undefined;
          curLen = 0;
          continue;
        }
        if (top === curId) curLen += 1;
        else {
          curId = top;
          curLen = 1;
        }
        if (!bestRun || curLen > bestRun.len) bestRun = { userId: top, len: curLen };
      }
      if (bestRun && bestRun.len >= 1) addRow(bestRun.userId, "En uzun liderlik", `${bestRun.len} hafta`);
    }
    addRow(facts.collector[0]?.userId, "En çok futbolcu kullanan", facts.collector[0] ? `${facts.collector[0].value} futbolcu` : "");
    addRow(facts.champions[0]?.userId, "En çok hafta birinciliği", `${facts.champions[0]?.value ?? ""} hafta`);
    if (rows.length > 0)
      add({ id: "records", kicker: "Rekorlar tablosu", headline: [{ text: "Sezonun rekorları bir arada" }], rows, full: true });
  }

  // ── Diziliş kartları ──
  const F = facts.formations;
  const avg1 = (v: number) => (Math.round(v * 10) / 10).toString().replace(".", ",");

  if (F.changers[0] && T(F.changers[0].userId) && F.changers[0].value > 1) {
    const c = F.changers[0];
    const t = T(c.userId)!;
    add({
      id: "formchanger",
      kicker: "Diziliş delisi",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: ` ${W.length} haftada ` }, { text: `${c.value} farklı diziliş`, hot: true }, { text: " denedi" }],
          [{ text: "Taktik tahtası hiç boş kalmadı: " }, { text: t.name, hot: true }, { text: ` ${c.value} diziliş` }],
        ],
        seed + 14
      ),
      deck: `Dizilişi en çok değiştiren takım: ${c.list.join(", ")}.`,
      bigNumber: String(c.value),
      bigLabel: "farklı diziliş",
      after: after(F.changers, data, (e) => `${e.value} diziliş`),
    });
  }

  if (F.loyal[0] && T(F.loyal[0].userId)) {
    const c = F.loyal[0];
    const t = T(c.userId)!;
    const others = F.loyal.slice(1, 3).map((e) => T(e.userId)?.name).filter(Boolean);
    add({
      id: "formloyal",
      kicker: "Dizilişine sadık",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: t.name, hot: true }, { text: ` ${c.value} haftanın hepsinde ` }, { text: c.formation, hot: true }, { text: " oynadı" }],
          [{ text: "Değişmeyen tek şey: " }, { text: t.name, hot: true }, { text: " hep " }, { text: c.formation, hot: true }],
        ],
        seed + 15
      ),
      deck: "Hiç diziliş değiştirmeyen takım.",
      bigNumber: `${c.value}/${W.length}`,
      bigLabel: `hafta · ${c.formation}`,
      after: others.length ? `Ayrıca: ${others.join(" · ")}` : undefined,
    });
  }

  if (F.attack[0] && T(F.attack[0].userId)) {
    const a = F.attack[0];
    const t = T(a.userId)!;
    const least = F.attack[F.attack.length - 1];
    add({
      id: "formattack",
      kicker: "Hücum hattı",
      team: t,
      headline: [{ text: t.name, hot: true }, { text: " en çok forvet oynatan takım: haftada " }, { text: `${avg1(a.value)} forvet`, hot: true }],
      deck: "Sezon boyunca kadrosunda ortalama en çok forvet bulunduran takım.",
      bigNumber: avg1(a.value),
      bigLabel: "ortalama forvet",
      after:
        least && T(least.userId) && least.userId !== a.userId
          ? `En az forvet: ${T(least.userId)!.name} (${avg1(least.value)})`
          : undefined,
    });
  }

  if (F.defence[0] && T(F.defence[0].userId)) {
    const a = F.defence[0];
    const t = T(a.userId)!;
    add({
      id: "formdefence",
      kicker: "Defans duvarı",
      team: t,
      headline: [{ text: t.name, hot: true }, { text: " kadrosunu defansla kurdu: haftada " }, { text: `${avg1(a.value)} defans`, hot: true }],
      deck: "Sezon boyunca kadrosunda ortalama en çok defans oyuncusu bulunduran takım.",
      bigNumber: avg1(a.value),
      bigLabel: "ortalama defans",
    });
  }

  if (F.latest.length > 0) {
    const cnt = new Map<string, number>();
    for (const x of F.latest) cnt.set(x.formation, (cnt.get(x.formation) ?? 0) + 1);
    const ordered = [...cnt.entries()].sort((a, b) => b[1] - a[1]);
    const top = ordered[0];
    const groups = ordered.map(([formation]) => ({
      formation,
      teams: F.latest
        .filter((x) => x.formation === formation)
        .map((x) => T(x.userId))
        .filter((t): t is GazeteTeam => !!t)
        .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    })).filter((g) => g.teams.length > 0);
    add({
      id: "formweek",
      kicker: `${latest.weekNumber}. hafta dizilişleri`,
      headline: [{ text: "Bu hafta en çok " }, { text: top[0], hot: true }, { text: ` oynandı: ${top[1]} takım bu dizilişle çıktı` }],
      deck: `${latest.weekNumber}. haftada hangi diziliş, hangi takımlar.`,
      formgroups: groups,
      full: true,
    });
  }

  if (F.avgPoints.length >= 2) {
    const top = F.avgPoints[0];
    const second = F.avgPoints.find((x) => x.formation !== top.formation && x.formation === F.dist[0]?.formation) ?? F.avgPoints[1];
    const max = top.avg || 1;
    add({
      id: "formpoints",
      kicker: "En çok puan getiren diziliş",
      headline: [{ text: top.formation, hot: true }, { text: ` kullananlar haftada ortalama ` }, { text: `${top.avg} puan`, hot: true }, { text: ` aldı, ${second.formation} kullananlar ${second.avg}` }],
      deck: "Diziliş tek başına puanı belirlemez; sadece o dizilişi seçen takımların haftalık ortalaması (en az 3 kadro).",
      fbars: F.avgPoints.slice(0, 4).map((x, i) => ({
        label: x.formation,
        pct: Math.round((x.avg / max) * 100),
        right: `ort. ${x.avg}`,
        hot: i === 0,
      })),
      full: true,
    });
  }

  if (F.matrix.length > 0 && F.matrixCols.length > 0) {
    const rows = F.matrix
      .map((r) => ({ team: T(r.userId), cells: r.cells, hiIdx: r.hiIdx }))
      .filter((r): r is { team: GazeteTeam; cells: number[]; hiIdx: number } => !!r.team)
      .sort((a, b) => a.team.name.localeCompare(b.team.name, "tr"));
    add({
      id: "formmatrix",
      kicker: "Diziliş tablosu — takım takım kaç kez?",
      headline: [],
      deck: "Her satırda en çok tercih edilen diziliş kırmızıyla işaretli.",
      matrix: { cols: F.matrixCols, rows },
      full: true,
    });
  }

  return out;
}


// ───────────────────────── Tahmin Köşesi ─────────────────────────

// Tahmin puanlaması (kesin karar):
//  Tam skor = 5 puan. Aksi halde: doğru sonuç (1/X/2) = 2 puan + her takımın gol sayısını bilmek = 1 puan.
//  Örnek: maç 2-1, tahmin 2-0 → sonuç doğru (2) + 2 golü bilmek (1) = 3 puan. Tahmin 2-1 olsaydı 5 puan.
function predPoints(tg: number, og: number, ts: number, os: number): number {
  if (tg === ts && og === os) return 5;
  const resultRight = Math.sign(tg - og) === Math.sign(ts - os);
  return (resultRight ? 2 : 0) + (tg === ts ? 1 : 0) + (og === os ? 1 : 0);
}
const PRED_RULE = "Tam skor 5 puan. Aksi halde doğru sonuç (galibiyet/beraberlik) 2, her takımın gol sayısı 1 puan.";

interface PredWeek {
  userId: string;
  points: number;
  exact: number;
  scored: number; // puan getiren maç sayısı
  right: number; // sonucu (1-0-2) doğru bilinen maç sayısı
  rows: string[][]; // maç, tahmin, sonuç, puan
  exactMatches: string[]; // "Galatasaray 2–1 Kasımpaşa"
}

function predWeek(data: GazeteData, weekId: number): PredWeek[] {
  const fixtures = data.fixtures.get(weekId) ?? [];
  const out: PredWeek[] = [];
  for (const [u, byWeek] of data.predictions) {
    const preds = byWeek.get(weekId);
    if (!preds) continue;
    let points = 0;
    let exact = 0;
    let right = 0;
    let scored = 0;
    let played = 0;
    const rows: string[][] = [];
    const exactMatches: string[] = [];
    for (const f of fixtures) {
      const pr = preds.get(f.team);
      if (!pr || f.ts === null || f.os === null) continue;
      played += 1;
      const pts = predPoints(pr.tg, pr.og, f.ts, f.os);
      points += pts;
      if (pts > 0) scored += 1;
      if (Math.sign(pr.tg - pr.og) === Math.sign(f.ts - f.os)) right += 1;
      const clubName = CLUB_NAMES[f.team] ?? f.team;
      const home = f.isHome ? clubName : f.opponent;
      const away = f.isHome ? f.opponent : clubName;
      const fmt = (a: number, b: number) => (f.isHome ? `${a}–${b}` : `${b}–${a}`);
      rows.push([`${home} – ${away}`, fmt(pr.tg, pr.og), fmt(f.ts, f.os), String(pts)]);
      if (pts === 5) {
        exact += 1;
        exactMatches.push(`${home} ${fmt(f.ts, f.os)} ${away}`);
      }
    }
    if (played > 0) out.push({ userId: u, points, exact, scored, right, rows, exactMatches });
  }
  return out.sort((a, b) => b.points - a.points || b.scored - a.scored || b.exact - a.exact || b.right - a.right);
}

function buildPredictionStories(data: GazeteData, W: WeekInfo[], seed: number): Record<string, Story> {
  const T = (id: string) => data.teams.get(id);
  const out: Record<string, Story> = {};
  const latest = W[W.length - 1];
  const week = predWeek(data, latest.id);

  const best = week[0];
  if (best && best.points > 0 && T(best.userId)) {
    const t = T(best.userId)!;
    const tied = week.filter((x) => x.points === best.points && x.scored === best.scored && x.exact === best.exact && x.right === best.right && x.userId !== best.userId);
    out.kahin = {
      id: "kahin",
      kicker: "Kahin",
      team: t,
      headline: pick<Part[]>(
        [
          [{ text: "Haftanın kahini: " }, { text: t.name, hot: true }, { text: ` ${best.points} puan` }],
          [{ text: t.name, hot: true }, { text: " maçları okudu: " }, { text: `${best.exact} tam isabet`, hot: true }, { text: `, ${best.points} puan` }],
          [{ text: "Falcı gibi: " }, { text: t.name, hot: true }, { text: ` tahmin liginde ${best.points} puan topladı` }],
        ],
        seed + 20
      ),
      deck: `Bu haftanın en çok puan toplayan tahmincisi. ${PRED_RULE} Eşitlikte daha fazla maçtan puan alan üstte yer alır.`,
      table: { head: ["Maç", "Tahmin", "Sonuç", "P"], rows: best.rows },
      after: tied.length > 0 ? `Aynı puanda: ${tied.map((x) => T(x.userId)?.name ?? "?").slice(0, 3).join(" · ")}` : undefined,
      full: true,
    };
  }

  const exacts = week.filter((x) => x.exact > 0 && T(x.userId));
  if (exacts.length > 0) {
    const rows: { team: GazeteTeam; label: string; value: string }[] = [];
    for (const x of exacts) for (const m of x.exactMatches) rows.push({ team: T(x.userId)!, label: m, value: "tam skor" });
    out.exact = {
      id: "exact",
      kicker: "Tam isabet",
      headline: [{ text: `${exacts.length} kişi `, hot: true }, { text: "bu hafta skoru tam bildi" }],
      deck: "Maçın skorunu birebir tahmin edenler.",
      rows: rows.slice(0, 8),
      full: true,
    };
  }

  // Sezon kahini
  const total = new Map<string, { pts: number; exact: number; scored: number }>();
  for (const w of W) {
    for (const x of predWeek(data, w.id)) {
      const cur = total.get(x.userId) ?? { pts: 0, exact: 0, scored: 0 };
      cur.pts += x.points;
      cur.exact += x.exact;
      cur.scored += x.scored;
      total.set(x.userId, cur);
    }
  }
  const board = [...total.entries()]
    .filter(([u, v]) => T(u) && v.pts > 0)
    .sort((a, b) => b[1].pts - a[1].pts || b[1].scored - a[1].scored || b[1].exact - a[1].exact);
  if (board.length > 0) {
    const [lu, lv] = board[0];
    out.kahinseason = {
      id: "kahinseason",
      kicker: "Sezonun kahini",
      headline: [{ text: T(lu)!.name, hot: true }, { text: ` tahmin liginde önde: ${lv.pts} puan` }],
      deck: `Sezon boyunca toplam tahmin puanı (kademeli puanlama). Lider ${lv.exact} kez tam skoru buldu. Eşitlikte daha fazla maçtan puan alan üstte yer alır.`,
      fbars: board.slice(0, 5).map(([u, v], i) => ({
        label: `${i + 1}.`,
        pct: Math.round((v.pts / lv.pts) * 100),
        right: `${T(u)!.name} · ${v.pts}`,
        hot: i === 0,
      })),
      full: true,
    };
  }
  return out;
}


// Sayının KENDİ haftasının tahmin raporu: bitmiş maçlar için ligin en çok yazdığı
// skor, gerçek sonuç ve sonucu doğru bilenlerin oranı. (Sonraki haftanın tahminleri
// bu sayıya girmez.)
function buildPredictionReport(data: GazeteData, weekId: number, weekNumber: number): Story | null {
  const fixtures = data.fixtures.get(weekId) ?? [];
  const rows: string[][] = [];
  const participants = new Set<string>();
  let readRight = 0;
  for (const f of fixtures) {
    if (f.ts === null || f.os === null) continue;
    const list: { u: string; tg: number; og: number }[] = [];
    for (const [u, byWeek] of data.predictions) {
      const pr = byWeek.get(weekId)?.get(f.team);
      if (pr) list.push({ u, tg: pr.tg, og: pr.og });
    }
    if (list.length === 0) continue;
    list.forEach((x) => participants.add(x.u));
    const club = CLUB_NAMES[f.team] ?? f.team;
    const home = f.isHome ? club : f.opponent;
    const away = f.isHome ? f.opponent : club;
    const fmt = (a: number, b: number) => (f.isHome ? `${a}–${b}` : `${b}–${a}`);
    const count = new Map<string, number>();
    let right = 0;
    for (const x of list) {
      const key = fmt(x.tg, x.og);
      count.set(key, (count.get(key) ?? 0) + 1);
      if (Math.sign(x.tg - x.og) === Math.sign(f.ts - f.os)) right++;
    }
    const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if (right * 2 > list.length) readRight++;
    rows.push([`${home} – ${away}`, `${top[0]} (${top[1]} kişi)`, fmt(f.ts, f.os), `%${Math.round((right / list.length) * 100)}`]);
  }
  if (rows.length === 0) return null;
  let hardest: { label: string; pct: number } | null = null;
  for (const r of rows) {
    const pct = parseInt(r[3].replace("%", ""), 10);
    if (!hardest || pct < hardest.pct) hardest = { label: r[0], pct };
  }
  return {
    id: "predreport",
    kicker: "Tahmin raporu",
    headline: [
      { text: `${participants.size} kişi `, hot: true },
      { text: `${weekNumber}. hafta maçlarını tahmin etti; lig ${rows.length} maçın ${readRight}’ini doğru okudu` },
    ],
    deck: "Her maçta en çok yazılan skor, gerçek sonuç ve sonucu (1-0-2) doğru bilenlerin oranı.",
    table: { head: ["Maç", "En çok tahmin", "Sonuç", "Doğru"], rows },
    after: hardest && rows.length > 1 ? `En zor maç: ${hardest.label} (sonucu bilen %${hardest.pct})` : undefined,
    full: true,
  };
}

// Cesur tahmin: en az 3 kişinin tahmin ettiği maçta, sonucu (1-0-2) TEK başına bilen.
function buildBoldStory(data: GazeteData, weekId: number): Story | null {
  const fixtures = data.fixtures.get(weekId) ?? [];
  const T = (id: string) => data.teams.get(id);
  const rows: { team: GazeteTeam; label: string; value: string }[] = [];
  for (const f of fixtures) {
    if (f.ts === null || f.os === null) continue;
    const list: { u: string; tg: number; og: number }[] = [];
    for (const [u, byWeek] of data.predictions) {
      const pr = byWeek.get(weekId)?.get(f.team);
      if (pr && T(u)) list.push({ u, tg: pr.tg, og: pr.og });
    }
    if (list.length < 3) continue;
    const right = list.filter((x) => Math.sign(x.tg - x.og) === Math.sign(f.ts! - f.os!));
    if (right.length !== 1) continue;
    const club = CLUB_NAMES[f.team] ?? f.team;
    const home = f.isHome ? club : f.opponent;
    const away = f.isHome ? f.opponent : club;
    const fmt = (a: number, b: number) => (f.isHome ? `${a}–${b}` : `${b}–${a}`);
    const x = right[0];
    rows.push({
      team: T(x.u)!,
      label: `${home} – ${away} · ${fmt(x.tg, x.og)} dedi (sonuç ${fmt(f.ts, f.os)})`,
      value: `+${predPoints(x.tg, x.og, f.ts, f.os)} puan`,
    });
  }
  if (rows.length === 0) return null;
  return {
    id: "bold",
    kicker: "Cesur tahmin",
    headline: [
      { text: rows.length === 1 ? rows[0].team.name : `${rows.length} kişi`, hot: true },
      { text: rows.length === 1 ? " herkese karşı çıktı, haklı çıktı" : " yalnız başına sonucu bildi" },
    ],
    deck: "Maçın sonucunu (1-0-2) tek başına doğru bilen tahminciler.",
    rows: rows.slice(0, 6),
    full: true,
  };
}

// "Gol bildi": skoru tam tutturamayıp, bir takımın attığı gol sayısını doğru bilenler.
function buildHalfHitStory(data: GazeteData, weekId: number): Story | null {
  const fixtures = data.fixtures.get(weekId) ?? [];
  const T = (id: string) => data.teams.get(id);
  const rows: { team: GazeteTeam; label: string; value: string }[] = [];
  const people = new Set<string>();
  for (const f of fixtures) {
    if (f.ts === null || f.os === null) continue;
    const club = CLUB_NAMES[f.team] ?? f.team;
    const home = f.isHome ? club : f.opponent;
    const away = f.isHome ? f.opponent : club;
    const fmt = (a: number, b: number) => (f.isHome ? `${a}–${b}` : `${b}–${a}`);
    for (const [u, byWeek] of data.predictions) {
      const pr = byWeek.get(weekId)?.get(f.team);
      const t = T(u);
      if (!pr || !t) continue;
      if (pr.tg === f.ts && pr.og === f.os) continue; // tam isabet ayrı haber
      const pts = predPoints(pr.tg, pr.og, f.ts, f.os);
      let note = "";
      if (pr.tg === f.ts) note = `${club} ${f.ts} gol`;
      else if (pr.og === f.os) note = `${f.opponent} ${f.os} gol`;
      else continue;
      people.add(u);
      rows.push({ team: t, label: `${home} – ${away} · ${fmt(pr.tg, pr.og)} dedi (sonuç ${fmt(f.ts, f.os)})`, value: `${note} ✓ +${pts}` });
    }
  }
  if (rows.length === 0) return null;
  return {
    id: "halfhit",
    kicker: "Kahin",
    headline: [{ text: `${people.size} kişi `, hot: true }, { text: "skoru tutturamadı ama golü bildi" }],
    deck: "Skoru birebir bilemeyip bir takımın attığı gol sayısını doğru tahmin edenler (sonucu da bildiyse ek puan alır).",
    rows: rows.slice(0, 8),
    full: true,
  };
}

// ───────────────────────── Kadrolar Açıldı ─────────────────────────

function buildPickStories(
  data: GazeteData,
  squads: Map<string, PickSet>,
  seasonPts: Map<string, number>,
  lastWeekId: number | null = null
): Record<string, Story> {
  const T = (id: string) => data.teams.get(id);
  const out: Record<string, Story> = {};
  const list = [...squads.entries()].filter(([u, sq]) => T(u) && sq.playerIds.length > 0);
  if (list.length < 3) return out;
  const n = list.length;

  // Kaptan oylaması
  const caps = new Map<string, string[]>();
  for (const [u, sq] of list) {
    if (!sq.captainId) continue;
    if (!caps.has(sq.captainId)) caps.set(sq.captainId, []);
    caps.get(sq.captainId)!.push(u);
  }
  const capList = [...caps.entries()].sort((a, b) => b[1].length - a[1].length);
  if (capList.length > 0) {
    const [topId, topUsers] = capList[0];
    const name = data.players.get(topId)?.name ?? "?";
    out.pickcaptain = {
      id: "pickcaptain",
      kicker: "Kaptan oylaması",
      headline: [{ text: "Bandı en çok " }, { text: name, hot: true }, { text: ` taktı: %${Math.round((topUsers.length / n) * 100)}` }],
      deck: `${n} takımın kaptan seçimleri.`,
      fbars: capList.slice(0, 4).map(([id, us], i) => ({
        label: `${us.length}`,
        pct: Math.round((us.length / topUsers.length) * 100),
        right: data.players.get(id)?.name ?? "?",
        hot: i === 0,
      })),
      after: topUsers.length <= 5 ? `${name}: ${topUsers.map((u) => T(u)!.name).join(" · ")}` : undefined,
      full: true,
    };
  }

  // Tek başına seçilenler
  const owners = new Map<string, string[]>();
  for (const [u, sq] of list) for (const p of sq.playerIds) {
    if (!owners.has(p)) owners.set(p, []);
    owners.get(p)!.push(u);
  }
  const solo = [...owners.entries()]
    .filter(([, us]) => us.length === 1)
    .sort((a, b) => (seasonPts.get(b[0]) ?? 0) - (seasonPts.get(a[0]) ?? 0))
    .slice(0, 5);
  if (solo.length > 0) {
    out.picksolo = {
      id: "picksolo",
      kicker: "Tek başına seçilenler",
      headline: [{ text: "Bu hafta kimse " }, { text: "onlara güvenmedi", hot: true }, { text: ", bir takım hariç" }],
      deck: "Sadece tek bir takımın kadrosunda olan oyuncular.",
      rows: solo.map(([p, us]) => {
        const lastPts = lastWeekId !== null ? data.stats.get(lastWeekId)?.get(p)?.points ?? 0 : null;
        const tail = lastPts === null ? "" : ` (${lastPts > 0 ? "+" : lastPts < 0 ? "−" : ""}${Math.abs(lastPts)} son hafta)`;
        return { team: T(us[0])!, label: `${data.players.get(p)?.name ?? "?"}${tail}`, value: CLUB_NAMES[data.players.get(p)?.club ?? ""] ?? "" };
      }),
      full: true,
    };
  }

  // Kadro ikizleri
  const ov = (a: PickSet, b: PickSet) => {
    const set = new Set(a.playerIds);
    return b.playerIds.filter((p) => set.has(p)).length;
  };
  let most: { a: string; b: string; v: number } | null = null;
  let least: { a: string; b: string; v: number } | null = null;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const v = ov(list[i][1], list[j][1]);
      if (!most || v > most.v) most = { a: list[i][0], b: list[j][0], v };
      if (!least || v < least.v) least = { a: list[i][0], b: list[j][0], v };
    }
  }
  if (most && least) {
    const size = Math.max(...list.map(([, sq]) => sq.playerIds.length));
    out.picktwins = {
      id: "picktwins",
      kicker: "Kadro ikizleri",
      headline: [{ text: T(most.a)!.name, hot: true }, { text: " ve " }, { text: T(most.b)!.name, hot: true }, { text: ` kadroları ${most.v}/${size} aynı` }],
      deck: `En farklı iki kadro: ${T(least.a)!.name} – ${T(least.b)!.name} (${least.v}/${size} ortak).`,
      rows: [
        { team: T(most.a)!, label: "En benzer", value: `${T(most.b)!.name} · ${most.v}/${size}` },
        { team: T(least.a)!, label: "En farklı", value: `${T(least.b)!.name} · ${least.v}/${size}` },
      ],
      full: true,
    };
  }
  return out;
}

// ───────────────────────── Yeni düzen kartları ─────────────────────────

// ───────── Haftalık sıralama yardımcıları (podyum haberleri, mercek, puan durumu) ─────────
// Sıra sayısı + "idi" eki (ünlü uyumuna göre): 1.idi, 3.üydü, 6.ıydı, 9.uydu ...
function ordIdi(n: number): string {
  const d = n % 10;
  const last = d === 0 ? (n % 100 === 10 || n % 100 === 30 ? "u" : n % 100 === 40 ? "ı" : "i") : ["", "i", "i", "ü", "ü", "i", "ı", "i", "i", "u"][d];
  const suf = last === "i" ? "idi" : last === "ı" ? "ıydı" : last === "ü" ? "üydü" : "uydu";
  return `${n}.${suf}`;
}
// Bir haftanın puan tablosu (haftalık puana göre, eşit puanlar aynı sırayı paylaşır).
function weekTable(data: GazeteData, weekId: number): { u: string; pts: number; rank: number }[] {
  const arr = [...data.scores.entries()]
    .filter(([u, m]) => data.teams.has(u) && m.get(weekId) !== undefined)
    .map(([u, m]) => ({ u, pts: m.get(weekId)! }))
    .sort((a, b) => b.pts - a.pts || data.teams.get(a.u)!.name.localeCompare(data.teams.get(b.u)!.name, "tr"));
  return arr.map((x) => ({ ...x, rank: 1 + arr.filter((y) => y.pts > x.pts).length }));
}

// Haftanın 2.'si ve 3.'sü: puan, birinciyle fark, geçen haftaki sıra.
function buildPodiumStory(data: GazeteData, W: WeekInfo[], place: 2 | 3, seed: number): Story | null {
  const latest = W[W.length - 1];
  const prev = W[W.length - 2];
  const cur = weekTable(data, latest.id);
  const entry = cur[place - 1];
  if (!entry || cur.length < place) return null;
  const t = data.teams.get(entry.u);
  const leader = data.teams.get(cur[0].u);
  if (!t || !leader) return null;
  const diff = cur[0].pts - entry.pts;
  const prevTable = prev ? weekTable(data, prev.id) : [];
  const prevRank = prevTable.find((x) => x.u === entry.u)?.rank ?? null;
  const ordTitle = place === 2 ? "ikincisi" : "üçüncüsü";
  const headline: Part[] =
    place === 2
      ? pick<Part[]>(
          [
            [{ text: t.name, hot: true }, { text: " haftayı ikinci kapattı: " }, { text: `${entry.pts} puan`, hot: true }],
            [{ text: "Zirvenin hemen ardında: " }, { text: t.name, hot: true }, { text: ` ${entry.pts} puan` }],
          ],
          seed
        )
      : pick<Part[]>(
          [
            [{ text: t.name, hot: true }, { text: " podyumun son basamağında: " }, { text: `${entry.pts} puan`, hot: true }],
            [{ text: "Bronz madalya: " }, { text: t.name, hot: true }, { text: ` ${entry.pts} puan` }],
          ],
          seed
        );
  const deckParts: string[] = [
    diff > 0 ? `Haftanın birincisi ${leader.name} ile arasında ${diff} puan fark var.` : `Haftanın birincisi ${leader.name} ile aynı puanı yaptı.`,
  ];
  if (prev) deckParts.push(prevRank ? `Geçen hafta haftalık sıralamada ${prevRank}. sırada tamamlamıştı.` : "Geçen hafta puan tablosunda yer almıyordu.");
  return {
    id: place === 2 ? "weeksecond" : "weekthird",
    kicker: `${latest.weekNumber}. haftanın ${ordTitle}`,
    team: t,
    headline,
    deck: deckParts.join(" "),
    bigNumber: String(entry.pts),
    bigLabel: `puan · haftanın ${ordTitle}`,
    stats: [
      { label: "1. ile fark", value: diff > 0 ? `−${diff}` : "0" },
      { label: "Geçen hafta", value: prevRank ? `${prevRank}. sıra` : "—" },
    ],
  };
}

// Genel puan durumu: yalnızca basamaklar arası puan farkı + her hafta farklı 3 takıma yorum.
function buildStandingsStory(data: GazeteData, W: WeekInfo[], seed: number): Story | null {
  const T = (id: string) => data.teams.get(id);
  const cum = cumulativeTotals(data, W);
  const totals = cum[cum.length - 1];
  const ranked = rankedUsers(data, totals);
  if (ranked.length < 3) return null;
  const prevTotals = cum.length > 1 ? cum[cum.length - 2] : null;
  const prevRanked = prevTotals ? rankedUsers(data, prevTotals) : [];
  const tot = (u: string) => totals.get(u) ?? 0;

  const mkRows = (rk: string[], tt: Map<string, number>) =>
    rk.map((u, i) => {
      const gap = i === 0 ? 0 : (tt.get(rk[i - 1]) ?? 0) - (tt.get(u) ?? 0);
      return {
        team: T(u)!,
        label: `${i + 1}.`,
        pts: String(tt.get(u) ?? 0),
        value: i === 0 ? "Lider" : gap === 0 ? "berabere" : `−${gap}`,
      };
    });
  const rows = mkRows(ranked, totals);
  const periodRows = (from: number, to: number) => {
    const Wp = W.filter((w) => w.weekNumber >= from && w.weekNumber <= to);
    if (Wp.length === 0) return [];
    const tt = cumulativeTotals(data, Wp)[Wp.length - 1];
    return mkRows(rankedUsers(data, tt), tt);
  };
  const rowTabs = [
    { key: "season", label: "Genel sezon", rows },
    { key: "half1", label: "1. yarı", rows: periodRows(1, 17), empty: "1. yarı için henüz puan yok." },
    { key: "half2", label: "2. yarı", rows: periodRows(18, 34), empty: "2. yarı 18. haftada başlıyor." },
  ];

  // Hafta numarasından türeyen sabit "rastgelelik": aynı sayıda hep aynı 3 takım, her hafta farklı.
  let s = (seed * 2654435761 + 12345) >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const idx = ranked.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const chosen = idx.slice(0, 3).sort((a, b) => a - b);

  const feed: NonNullable<Story["feed"]> = chosen.map((i, k) => {
    const u = ranked[i];
    const name = T(u)!.name;
    const up = i > 0 ? ranked[i - 1] : null;
    const down = i < ranked.length - 1 ? ranked[i + 1] : null;
    const gapUp = up ? tot(up) - tot(u) : 0;
    const gapDown = down ? tot(u) - tot(down) : 0;
    const prevIdx = prevRanked.indexOf(u);
    const moved = prevIdx >= 0 ? prevIdx - i : 0; // + yükseldi
    const prevGapUp = up && prevTotals && prevTotals.has(up) && prevTotals.has(u) ? (prevTotals.get(up) ?? 0) - (prevTotals.get(u) ?? 0) : null;
    let tail = "";
    if (moved > 0) tail = ` Geçen haftaya göre ${moved} basamak yükseldi.`;
    else if (moved < 0) tail = ` Geçen haftaya göre ${-moved} basamak geriledi.`;
    else if (up && prevGapUp !== null && prevGapUp !== gapUp) tail = ` Bir üstle fark geçen hafta ${prevGapUp} puandı, ${gapUp < prevGapUp ? "kapanıyor" : "açılıyor"}.`;
    const v = seed + k + i;
    let parts: Part[];
    if (i === 0) {
      const second = T(ranked[1])!.name;
      parts = pick<Part[]>(
        [
          [{ text: name, hot: true }, { text: ` zirvede ve arkasındaki ` }, { text: second, hot: true }, { text: ` ile arasında ${gapDown} puan var.${tail}` }],
          [{ text: name, hot: true }, { text: ` koltuğunu koruyor: ikinci ` }, { text: second, hot: true }, { text: ` ${gapDown} puan geride.${tail}` }],
        ],
        v
      );
    } else if (!down) {
      const upName = T(up!)!.name;
      parts = pick<Part[]>(
        [
          [{ text: name, hot: true }, { text: ` son sırada; bir üstündeki ` }, { text: upName, hot: true }, { text: ` ile arası ${gapUp} puan.${tail}` }],
          [{ text: name, hot: true }, { text: ` tabloyu kapatıyor, ` }, { text: upName, hot: true }, { text: ` için ${gapUp} puanlık yol var.${tail}` }],
        ],
        v
      );
    } else {
      const upName = T(up!)!.name;
      const downName = T(down)!.name;
      parts = pick<Part[]>(
        [
          [{ text: name, hot: true }, { text: ` ${i + 1}. sırada: bir üstteki ` }, { text: upName, hot: true }, { text: ` ile ${gapUp} puan, bir alttaki ` }, { text: downName, hot: true }, { text: ` ile ${gapDown} puan var.${tail}` }],
          gapUp <= gapDown
            ? [{ text: name, hot: true }, { text: ` yukarı bakıyor: ` }, { text: upName, hot: true }, { text: ` ile arasında yalnızca ${gapUp} puan var.${tail}` }]
            : [{ text: name, hot: true }, { text: ` arkasını kollamalı: ` }, { text: downName, hot: true }, { text: ` yalnızca ${gapDown} puan geride.${tail}` }],
        ],
        v
      );
    }
    return { tag: `${i + 1}. sıra`, parts };
  });

  return {
    id: "standings",
    kicker: "Puan durumu",
    headline: [{ text: "Genel sıralama: " }, { text: "basamak basamak fark", hot: true }],
    deck: "Puan, takımın toplamıdır; fark ise bir üstündeki takımla arasındaki puan farkıdır.",
    rows,
    rowTabs,
    feed,
    full: true,
  };
}

function lastName(n: string): string {
  const parts = n.trim().split(/\s+/);
  return parts[parts.length - 1] ?? n;
}
function normKey(n: string): string {
  return n.toLocaleLowerCase("tr").replace(/\s+/g, " ").trim();
}
function kez(n: number): string {
  return n <= 1 ? "ilk kez" : `${n}. kez`;
}

// Her hafta sonrasındaki kümülatif toplam puanlar.
function cumulativeTotals(data: GazeteData, W: WeekInfo[]): Map<string, number>[] {
  const out: Map<string, number>[] = [];
  const run = new Map<string, number>();
  for (const w of W) {
    for (const [u, byWeek] of data.scores) {
      const p = byWeek.get(w.id);
      if (p !== undefined) run.set(u, (run.get(u) ?? 0) + p);
    }
    out.push(new Map(run));
  }
  return out;
}
function rankedUsers(data: GazeteData, totals: Map<string, number>): string[] {
  return [...totals.entries()]
    .filter(([u]) => data.teams.has(u))
    .sort((a, b) => b[1] - a[1] || data.teams.get(a[0])!.name.localeCompare(data.teams.get(b[0])!.name, "tr"))
    .map(([u]) => u);
}

// Manşet: genel puana göre lider. Kaç haftadır lider, 2.'yle fark, kaç farklı oyuncu.
function buildLeaderHero(data: GazeteData, W: WeekInfo[]): Story | null {
  const T = (id: string) => data.teams.get(id);
  const cum = cumulativeTotals(data, W);
  const ranks = cum.map((c) => rankedUsers(data, c));
  const last = ranks[ranks.length - 1];
  if (!last || last.length < 2) return null;
  const leaderId = last[0];
  const secondId = last[1];
  const t = T(leaderId)!;
  const second = T(secondId)!;
  const totals = cum[cum.length - 1];
  const total = totals.get(leaderId) ?? 0;
  const gap = total - (totals.get(secondId) ?? 0);
  let streak = 0;
  for (let k = ranks.length - 1; k >= 0 && ranks[k][0] === leaderId; k--) streak++;
  const distinct = new Set<string>();
  for (const w of W) data.picks.get(leaderId)?.get(w.id)?.playerIds.forEach((p) => distinct.add(p));
  const n = distinct.size;

  let headline: Part[];
  let deck: string;
  if (gap === 0) {
    headline = [{ text: t.name, hot: true }, { text: " ve " }, { text: second.name, hot: true }, { text: " zirvede " }, { text: "başa baş!", hot: true }];
    deck = `Genel puan tablosunda ${t.name} ile ${second.name} ${total} puanla eşit. Lider ${t.name} bu yolda ${n} farklı futbolcuyu kadrosuna kattı.`;
  } else if (streak >= 2) {
    headline = [{ text: t.name, hot: true }, { text: " tahtı bırakmıyor: " }, { text: `${streak} haftadır`, hot: true }, { text: " zirvede!" }];
    deck = `İkinci sıradaki ${second.name} ile arasına ${gap} puan koyan ${t.name}, bu yolda tam ${n} farklı futbolcuyu kadrosuna kattı.`;
  } else {
    const prevLeader = ranks.length >= 2 ? T(ranks[ranks.length - 2][0]) : undefined;
    headline = [{ text: t.name, hot: true }, { text: " zirveye yerleşti: " }, { text: `${gap} puan`, hot: true }, { text: " farkla lider!" }];
    deck =
      prevLeader && prevLeader.userId !== leaderId
        ? `Genel puan tablosunda ${prevLeader.name} tahtından edilirken ${t.name} liderliği aldı; ikinci ${second.name} ${gap} puan geride. Lider şimdiye kadar ${n} farklı futbolcuyu kadrosuna kattı.`
        : `Genel puan tablosunda lider ${t.name}, ikinci ${second.name} ile arasına ${gap} puan koydu. Şimdiye kadar ${n} farklı futbolcuyu kadrosuna kattı.`;
  }
  return {
    id: "leader",
    kicker: "Manşet · Zirvenin sahibi",
    team: t,
    statement: {
      kind: "leader",
      weekId: W[W.length - 1].id,
      question: "Zirvenin sahibi oldunuz. Değerlendirmelerinizi almak isteriz, neler söylemek istersiniz?",
      text: data.statements.get(`leader:${W[W.length - 1].id}:${leaderId}`) ?? null,
    },
    peak: { leader: t, second, gap },
    headline,
    deck,
    stats: [
      { value: String(streak), label: "hafta üst üste lider" },
      { value: gap === 0 ? "0" : `+${gap}`, label: "2.’ye puan farkı" },
      { value: String(n), label: "farklı oyuncu" },
      { value: String(total), label: "genel puan" },
    ],
  };
}

// Haftanın Haberi: son haftanın birincisi.
function buildWeekNews(data: GazeteData, W: WeekInfo[], seed: number): Story | null {
  const T = (id: string) => data.teams.get(id);
  const latest = W[W.length - 1];
  const weekRank = (w: WeekInfo) =>
    [...data.scores.entries()]
      .filter(([u, byWeek]) => T(u) && byWeek.has(w.id))
      .map(([u, byWeek]) => ({ u, p: byWeek.get(w.id)! }))
      .sort((a, b) => b.p - a.p);
  const rank = weekRank(latest);
  if (rank.length === 0) return null;
  const win = rank[0];
  const t = T(win.u)!;
  const second = rank[1];
  const gap = second ? win.p - second.p : 0;
  let times = 0;
  for (const w of W) if (weekRank(w)[0]?.u === win.u) times++;
  const avg = rank.reduce((s, x) => s + x.p, 0) / rank.length;
  const diff = Math.round(win.p - avg);

  // Başarının mimarı: kadrosunda o hafta en çok (kaptan çarpanı dahil) puan getiren oyuncu
  const squad = data.picks.get(win.u)?.get(latest.id);
  const stats = data.stats.get(latest.id);
  let arch: { name: string; club: string; eff: number; base: number; captain: boolean } | null = null;
  if (squad && stats) {
    for (const pid of squad.playerIds) {
      const st = stats.get(pid);
      const pl = data.players.get(pid);
      if (!st || !pl) continue;
      const isCap = squad.captainId === pid && st.minutes > 0;
      const eff = Math.round(st.points * (isCap ? data.captainMult : 1));
      if (!arch || eff > arch.eff) arch = { name: pl.name, club: pl.club, eff, base: st.points, captain: isCap };
    }
  }

  const headline = pick<Part[]>(
    [
      [{ text: t.name, hot: true }, { text: " haftaya mühür vurdu: " }, { text: `${win.p} puan!`, hot: true }],
      [{ text: t.name, hot: true }, { text: ` ${latest.weekNumber}. haftaya damga vurdu: ` }, { text: `${win.p} puan!`, hot: true }],
      [{ text: `${win.p} puanla `, hot: true }, { text: t.name, hot: true }, { text: " ligi sallandırdı!" }],
    ],
    seed
  );
  const deck = `${latest.weekNumber}. haftanın tartışmasız hâkimi ${t.name}, ligin tamamını geride bıraktı. Sezonda ${kez(times)} haftanın birincisi olan takım${
    second ? (gap > 0 ? `, ikinci ${T(second.u)!.name} ile arasına ${gap} puan koydu.` : `, ikinci ${T(second.u)!.name} ile aynı puanı yaptı.`) : "."
  }`;
  return {
    id: "weeknews",
    kicker: "Haftanın birincisi",
    team: t,
    statement: {
      kind: "weeknews",
      weekId: latest.id,
      question: "Haftanın birincisi oldunuz. Değerlendirmelerinizi almak isteriz, neler söylemek istersiniz?",
      text: data.statements.get(`weeknews:${latest.id}:${win.u}`) ?? null,
    },
    headline,
    deck,
    stats: [
      { value: `${times} kez`, label: "Haftalık birincilik" },
      ...(second ? [{ value: gap > 0 ? `+${gap}` : "0", label: `2. ile fark (${T(second.u)!.name} ${second.p})` }] : []),
      { value: `${Math.round(avg)} → ${diff >= 0 ? "+" : "−"}${Math.abs(diff)}`, label: "Lig ortalaması" },
    ],
    callout: arch
      ? {
          label: "Başarının mimarı",
          title: `${arch.name} · ${arch.club}`,
          text: arch.captain
            ? `Kaptan olarak ×${data.captainMult} puan yazdı (${arch.base} → ${arch.eff}).`
            : "Kadrosunda hafta boyu sahnedeydi.",
          value: `+${arch.eff} pt`,
        }
      : undefined,
    full: true,
  };
}

// Sıralamada yükselen ve düşen takımlar (genel sıralama, bir önceki haftaya göre).
function buildRankMove(data: GazeteData, W: WeekInfo[]): Story | null {
  if (W.length < 2) return null;
  const cum = cumulativeTotals(data, W);
  const prev = rankedUsers(data, cum[cum.length - 2]);
  const cur = rankedUsers(data, cum[cum.length - 1]);
  const moves: { u: string; delta: number; from: number; to: number }[] = [];
  cur.forEach((u, i) => {
    const j = prev.indexOf(u);
    if (j < 0) return;
    moves.push({ u, delta: j - i, from: j + 1, to: i + 1 });
  });
  const ups = moves.filter((m) => m.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 3);
  const downs = moves.filter((m) => m.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3);
  if (ups.length === 0 && downs.length === 0) return null;
  const T = (id: string) => data.teams.get(id)!;
  let headline: Part[];
  if (ups.length > 0 && downs.length > 0) {
    headline = [
      { text: "Tabloda deprem: " },
      { text: T(ups[0].u).name, hot: true },
      { text: ` ${ups[0].delta} basamak çıktı, ` },
      { text: T(downs[0].u).name, hot: true },
      { text: ` ${Math.abs(downs[0].delta)} basamak düştü` },
    ];
  } else if (ups.length > 0) {
    headline = [{ text: T(ups[0].u).name, hot: true }, { text: ` genel sıralamada ${ups[0].delta} basamak yükseldi` }];
  } else {
    headline = [{ text: T(downs[0].u).name, hot: true }, { text: ` genel sıralamada ${Math.abs(downs[0].delta)} basamak geriledi` }];
  }
  const fmt = (m: { delta: number; from: number; to: number }) => `${m.delta > 0 ? "▲" : "▼"}${Math.abs(m.delta)} · ${m.from}.→${m.to}.`;
  const twoCol: NonNullable<Story["twoCol"]> = [];
  if (ups.length > 0) twoCol.push({ title: "▲ Yükselenler", tone: "up", rows: ups.map((m) => ({ team: T(m.u), value: fmt(m) })) });
  if (downs.length > 0) twoCol.push({ title: "▼ Düşenler", tone: "down", rows: downs.map((m) => ({ team: T(m.u), value: fmt(m) })) });
  return {
    id: "rankmove",
    kicker: "Sıralamada hareket",
    headline,
    twoCol,
    after: "Genel sıralamada bir önceki haftaya göre yer değiştirenler.",
    full: true,
  };
}

// Haftanın en çok puan toplayan oyuncusunu (Haftanın Takımı'ndaki kaptan) kadrosuna alan takımlar.
function buildWeekStar(data: GazeteData, W: WeekInfo[]): Story | null {
  const T = (id: string) => data.teams.get(id);
  const latest = W[W.length - 1];
  const top = data.teamsOfWeek.get(latest.id)?.players[0];
  if (!top) return null;
  const key = normKey(top.name);
  const mult = data.captainMult;
  const rows: { team: GazeteTeam; label: string; value: string; c: number }[] = [];
  for (const [u, byWeek] of data.picks) {
    const t = T(u);
    const sq = byWeek.get(latest.id);
    if (!t || !sq) continue;
    const pid = sq.playerIds.find((p) => normKey(data.players.get(p)?.name ?? "") === key);
    if (!pid) continue;
    const st = data.stats.get(latest.id)?.get(pid);
    const isCap = sq.captainId === pid && (st?.minutes ?? 1) > 0;
    const c = Math.round(top.points * (isCap ? mult : 1));
    rows.push({ team: t, label: isCap ? `Kaptan (×${mult})` : "Kadroda", value: `+${c}`, c });
  }
  rows.sort((a, b) => b.c - a.c);
  const club = CLUB_NAMES[top.team] ?? top.team;
  const n = rows.length;
  let headline: Part[];
  if (n === 0) {
    headline = [{ text: "Haftanın oyuncusu " }, { text: top.name, hot: true }, { text: ` ${top.points} puan getirdi, ama kimse kadrosuna almadı` }];
  } else if (n <= 2) {
    headline = [{ text: "Haftanın en çok puanlı oyuncusuna " }, { text: `sadece ${n} takım`, hot: true }, { text: " güvendi: " }, { text: lastName(top.name), hot: true }];
  } else {
    headline = [{ text: top.name, hot: true }, { text: " haftanın yıldızı: " }, { text: `${n} takım`, hot: true }, { text: " kadrosunda tuttu" }];
  }
  const capOwners = rows.filter((r) => r.label.startsWith("Kaptan")).length;
  return {
    id: "weekstar",
    kicker: "Haftanın oyuncusu",
    headline,
    deck:
      `${top.name} (${club}) ${top.points} puanla haftanın en çok puan getiren futbolcusu.` +
      (n > 0 && capOwners > 0 ? ` Onu kaptan yapan takım sayısı: ${capOwners}.` : ""),
    rows: rows.length > 0 ? rows.map(({ team, label, value }) => ({ team, label, value })) : undefined,
    full: true,
  };
}

// Skor tahmini sonuçları: kim ne tahmin etti, skor ne oldu.
function buildPredResults(data: GazeteData, W: WeekInfo[]): Story | null {
  const T = (id: string) => data.teams.get(id);
  const latest = W[W.length - 1];
  const fixtures = (data.fixtures.get(latest.id) ?? []).filter((f) => f.ts !== null && f.os !== null);
  if (fixtures.length === 0) return null;
  const matches = fixtures.filter((f) => [...data.predictions.values()].some((byWeek) => byWeek.get(latest.id)?.has(f.team)));
  if (matches.length === 0) return null;
  const users = [...data.predictions.keys()].filter(
    (u) => T(u) && matches.some((f) => data.predictions.get(u)?.get(latest.id)?.has(f.team))
  );
  if (users.length === 0) return null;
  const totals = new Map<string, number>();
  const rowsRaw = matches.map((f) => {
    const club = CLUB_NAMES[f.team] ?? f.team;
    const home = f.isHome ? club : f.opponent;
    const away = f.isHome ? f.opponent : club;
    const fmt = (a: number, b: number) => (f.isHome ? `${a}–${b}` : `${b}–${a}`);
    let right = 0;
    let cnt = 0;
    const cells = new Map<string, { text: string; pts?: number }>();
    for (const u of users) {
      const pr = data.predictions.get(u)?.get(latest.id)?.get(f.team);
      if (!pr) {
        cells.set(u, { text: "–" });
        continue;
      }
      const pts = predPoints(pr.tg, pr.og, f.ts!, f.os!);
      totals.set(u, (totals.get(u) ?? 0) + pts);
      cnt++;
      if (Math.sign(pr.tg - pr.og) === Math.sign(f.ts! - f.os!)) right++;
      cells.set(u, { text: fmt(pr.tg, pr.og), pts });
    }
    return { match: `${home} – ${away}`, result: fmt(f.ts!, f.os!), cells, right, cnt };
  });
  const order = [...users].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0) || T(a)!.name.localeCompare(T(b)!.name, "tr"));
  const head = ["Maç", "Skor", ...order.map((u) => T(u)!.name)];
  const rows: NonNullable<Story["ptable"]>["rows"] = rowsRaw.map((r) => ({
    cells: [{ text: r.match }, { text: r.result }, ...order.map((u) => r.cells.get(u) ?? { text: "–" })],
  }));
  rows.push({ total: true, cells: [{ text: "Toplam" }, { text: "" }, ...order.map((u) => ({ text: String(totals.get(u) ?? 0) }))] });

  const worst = [...rowsRaw].filter((r) => r.cnt > 0).sort((a, b) => a.right / a.cnt - b.right / b.cnt)[0];
  const best = order[0];
  const bestPts = totals.get(best) ?? 0;
  const tops = order.filter((u) => (totals.get(u) ?? 0) === bestPts);
  let headline: Part[];
  if (worst && worst.right / worst.cnt < 0.5 && rowsRaw.length > 1) {
    headline = [
      { text: "Kim ne dedi, ne oldu? " },
      { text: worst.match, hot: true },
      { text: worst.right === 0 ? " herkesin tahminini şaşırttı" : " çoğunu yanılttı" },
    ];
  } else {
    headline = [{ text: "Kim ne dedi, ne oldu? " }, { text: `${users.length} kişi`, hot: true }, { text: ` ${rowsRaw.length} maçı tahmin etti` }];
  }
  return {
    id: "predresults",
    kicker: "Skor tahmini sonuçları",
    headline,
    deck: `Haftanın tahmin lideri ${tops.map((u) => T(u)!.name).join(" ve ")} (${bestPts} puan). ${PRED_RULE}`,
    predheat: {
      matches: rowsRaw.map((r) => {
        const [h, a] = r.match.split(" – ");
        return { name: r.match, short: `${h.slice(0, 3)}–${a.slice(0, 3)}`.toLocaleUpperCase("tr"), result: r.result };
      }),
      rows: order.map((u) => ({
        team: T(u)!,
        cells: rowsRaw.map((r) => r.cells.get(u) ?? { text: "–" }),
        total: totals.get(u) ?? 0,
      })),
    },
    full: true,
  };
}

// Tahmin Köşesi — "En başarılılar" haber akışı: haftanın kahini, kısa haberler, sezon tablosu.
function buildPredFeed(data: GazeteData, W: WeekInfo[], weekId: number): Story | null {
  const T = (id: string) => data.teams.get(id);
  const week = predWeek(data, weekId).filter((x) => T(x.userId));
  if (week.length === 0) return null;
  const best = week[0];
  const bt = T(best.userId)!;
  const tied = week.filter((x) => x.points === best.points && x.userId !== best.userId);
  const joinNames = (ids: string[]): Part[] => {
    const out: Part[] = [];
    ids.forEach((id, i) => {
      if (i > 0) out.push({ text: i === ids.length - 1 ? " ve " : ", " });
      out.push({ text: T(id)!.name, hot: true });
    });
    return out;
  };
  const fixtures = (data.fixtures.get(weekId) ?? []).filter((f) => f.ts !== null && f.os !== null);
  const perMatch = fixtures
    .map((f) => {
      const club = CLUB_NAMES[f.team] ?? f.team;
      const home = f.isHome ? club : f.opponent;
      const away = f.isHome ? f.opponent : club;
      const fmt = (a: number, b: number) => (f.isHome ? `${a}–${b}` : `${b}–${a}`);
      const list: { u: string; tg: number; og: number; pts: number; exact: boolean; right: boolean }[] = [];
      for (const [u, byWeek] of data.predictions) {
        const pr = byWeek.get(weekId)?.get(f.team);
        if (!pr || !T(u)) continue;
        list.push({
          u,
          tg: pr.tg,
          og: pr.og,
          pts: predPoints(pr.tg, pr.og, f.ts!, f.os!),
          exact: pr.tg === f.ts && pr.og === f.os,
          right: Math.sign(pr.tg - pr.og) === Math.sign(f.ts! - f.os!),
        });
      }
      return { name: `${home} – ${away}`, result: fmt(f.ts!, f.os!), fmt, list };
    })
    .filter((m) => m.list.length > 0);

  const feed: { tag: string; parts: Part[] }[] = [];

  // Tam skor
  const exacts = week.filter((x) => x.exact > 0);
  if (exacts.length > 0) {
    const counts = [...new Set(exacts.map((x) => x.exact))].sort((a, b) => b - a);
    const parts: Part[] = [];
    counts.forEach((c, gi) => {
      const ids = exacts.filter((x) => x.exact === c).map((x) => x.userId);
      if (gi > 0) parts.push({ text: ", " });
      parts.push(...joinNames(ids), { text: c === 1 ? " birer kez" : ` ${c} kez` });
    });
    parts.push({ text: " skoru birebir bildi." });
    feed.push({ tag: "Tam skor", parts });
  }

  // Zor maç: en düşük puan ortalamalı (en az 3 tahminli) maç
  const multi = perMatch.filter((m) => m.list.length >= 3);
  if (multi.length >= 2) {
    const avg = (m: (typeof multi)[number]) => m.list.reduce((a, x) => a + x.pts, 0) / m.list.length;
    const hard = [...multi].sort((a, b) => avg(a) - avg(b))[0];
    const k = hard.list.filter((x) => x.exact).length;
    feed.push({
      tag: "Zor maç",
      parts: [
        { text: `${hard.name} ${hard.result}: ${hard.list.length} kişiden ` },
        { text: k === 0 ? "hiçbiri skoru bilemedi." : `yalnızca ${k} kişi skoru bildi.` },
      ],
    });
  }

  // Cesur tahmin: sonucu tek başına bilen
  for (const m of multi) {
    const right = m.list.filter((x) => x.right);
    if (right.length === 1) {
      feed.push({
        tag: "Cesur",
        parts: [{ text: T(right[0].u)!.name, hot: true }, { text: ` ${m.name} maçında sonucu tek başına bildi (${right[0].pts} puan).` }],
      });
      break;
    }
  }

  // Sürpriz: herkes bilirken tek başına sonucu yanılan
  for (const m of perMatch.filter((x) => x.list.length >= 4)) {
    const wrong = m.list.filter((x) => !x.right);
    if (wrong.length === 1) {
      feed.push({
        tag: "Sürpriz",
        parts: [{ text: T(wrong[0].u)!.name, hot: true }, { text: ` ${m.name} maçında ${m.fmt(wrong[0].tg, wrong[0].og)} dedi, tek başına yanıldı.` }],
      });
      break;
    }
  }

  // Gol bilen: sonucu bilemeyip bir takımın golünü yakalayanlar
  const goalOnly = new Set<string>();
  for (const m of perMatch) for (const x of m.list) if (!x.right && x.pts === 1) goalOnly.add(x.u);
  if (goalOnly.size > 0) {
    feed.push({
      tag: "Gol bilen",
      parts: [...joinNames([...goalOnly].slice(0, 4)), { text: " sonucu bilemedi ama bir takımın golünü yakaladı (1 puan)." }],
    });
  }

  // Sezon tahmin tablosu
  const total = new Map<string, { pts: number; exact: number; scored: number }>();
  for (const w of W) {
    for (const x of predWeek(data, w.id)) {
      const cur = total.get(x.userId) ?? { pts: 0, exact: 0, scored: 0 };
      cur.pts += x.points;
      cur.exact += x.exact;
      cur.scored += x.scored;
      total.set(x.userId, cur);
    }
  }
  const board = [...total.entries()]
    .filter(([u, v]) => T(u) && v.pts > 0)
    .sort((a, b) => b[1].pts - a[1].pts || b[1].scored - a[1].scored || b[1].exact - a[1].exact);
  const lead = board[0]?.[1].pts ?? 0;

  const couponRows = perMatch
    .map((m) => {
      const x = m.list.find((y) => y.u === best.userId);
      return x ? { match: m.name, pred: m.fmt(x.tg, x.og), result: m.result, pts: x.pts, exact: x.exact } : null;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  const weekNumber = W.find((w) => w.id === weekId)?.weekNumber ?? 0;

  return {
    id: "predfeed",
    kicker: "En başarılılar",
    headline: [{ text: bt.name, hot: true }, { text: " haftanın kahini" }],
    deck:
      tied.length > 0
        ? `${tied.map((x) => T(x.userId)!.name).slice(0, 3).join(", ")} ile aynı puanda (eşitlikte tam skor sayısı belirler)`
        : undefined,
    coupon: { team: bt, points: best.points, exact: best.exact, weekNumber, rows: couponRows },
    feed: feed.slice(0, 5),
    seasonBoard: board.map(([u, v]) => ({ team: T(u)!, points: v.pts, pct: lead > 0 ? Math.round((v.pts / lead) * 100) : 0 })),
    full: true,
  };
}

// Son hafta slogan değiştirenler.
function buildSloganStory(data: GazeteData, W: WeekInfo[]): Story | null {
  const latest = W[W.length - 1];
  const list = (data.sloganChanges.get(latest.id) ?? []).filter((x) => data.teams.has(x.userId));
  if (list.length === 0) return null;
  const n = list.length;
  return {
    id: "slogans",
    kicker: "Slogan değiştirenler",
    headline: [{ text: "Tribünde " }, { text: "yeni marş", hot: true }, { text: n === 1 ? ": 1 takım sloganını yeniledi" : `: ${n} takım sloganını yeniledi` }],
    slogans: list.map((x) => ({ team: data.teams.get(x.userId)!, old: x.oldSlogan, now: x.newSlogan })),
    after: "Son hafta içinde sloganını değiştiren takımlar.",
    full: true,
  };
}

// Haftanın Takımı kartı (Haftanın Takımı sayfasıyla aynı 11).
function buildTeamOfWeekStory(data: GazeteData, W: WeekInfo[]): Story | null {
  const latest = W[W.length - 1];
  const tow = data.teamsOfWeek.get(latest.id);
  if (!tow || tow.players.length < 11) return null;
  const cap = tow.players[0]; // sıralamada en iyi oyuncu = kaptan
  const total = tow.players.reduce((sum, p) => sum + p.points, 0);
  // Oyuncuyu o hafta kadrosunda bulunduran takımlar (o haftaki puanı yüksek olan önce).
  const ownersOf = (playerId: string): GazeteTeam[] => {
    const out: { t: GazeteTeam; pts: number }[] = [];
    for (const [u, byWeek] of data.picks) {
      const t = data.teams.get(u);
      if (t && byWeek.get(latest.id)?.playerIds.includes(playerId)) out.push({ t, pts: data.scores.get(u)?.get(latest.id) ?? 0 });
    }
    return out.sort((a, b) => b.pts - a.pts || a.t.name.localeCompare(b.t.name, "tr")).map((x) => x.t);
  };
  const line = (pos: string) =>
    tow.players
      .filter((p) => p.position === pos)
      .map((p) => ({
        tag: `${p.position} · ${p.team}`,
        name: lastName(p.name),
        value: p.id === cap.id ? `${p.points} (K)` : String(p.points),
        cap: p.id === cap.id,
        club: p.team,
        pts: p.points,
        pos: p.position,
        owners: ownersOf(p.id),
      }));
  const clubs = new Set(tow.players.map((p) => p.team)).size;
  return {
    id: "teamofweek",
    kicker: "Haftanın Karması",
    headline: [
      { text: `${latest.weekNumber}. haftanın ` },
      { text: "rüya takımı", hot: true },
      { text: " açıklandı: " },
      { text: tow.formation, hot: true },
      { text: ", " },
      { text: `${total} puan`, hot: true },
    ],
    pitch: [line("FWD"), line("MID"), line("DEF"), line("GK")].filter((l) => l.length > 0),
    deck: `Takımın yıldızı ve kaptanı ${cap.name}: ${cap.points} puan. ${clubs} kulüpten oyuncu var.`,
    after: "Haftanın Kadrosu sayfasındaki karma; en çok puan alan oyuncu kaptandır.",
    full: true,
  };
}


// Meydan okuma sonuçları: bu haftanın meydan okumaları, kim kimi yendi.
function buildChallengeResults(data: GazeteData, W: WeekInfo[]): Story | null {
  const T = (id: string) => data.teams.get(id);
  const latest = W[W.length - 1];
  const scoreOf = (u: string, weekId: number) => data.scores.get(u)?.get(weekId);
  type Duel = { c: string; r: string; cs: number; rs: number };
  const duelsOf = (weekId: number): Duel[] => {
    const out: Duel[] = [];
    for (const ch of data.challenges) {
      if (ch.weekId !== weekId || !T(ch.challengerId) || !T(ch.rivalId)) continue;
      const cs = scoreOf(ch.challengerId, weekId);
      const rs = scoreOf(ch.rivalId, weekId);
      if (cs === undefined || rs === undefined) continue;
      out.push({ c: ch.challengerId, r: ch.rivalId, cs, rs });
    }
    return out;
  };
  const duels = duelsOf(latest.id);
  if (duels.length === 0) return null;

  const big = [...duels].sort((a, b) => Math.abs(b.cs - b.rs) - Math.abs(a.cs - a.rs))[0];
  const margin = Math.abs(big.cs - big.rs);
  const cn = T(big.c)!.name;
  const rn = T(big.r)!.name;
  let headline: Part[];
  if (big.cs === big.rs) {
    headline = [{ text: cn, hot: true }, { text: " – " }, { text: rn, hot: true }, { text: " meydan okumasında puanlar eşit!" }];
  } else if (big.cs > big.rs) {
    headline = [{ text: cn, hot: true }, { text: " meydan okudu, " }, { text: `${margin} puan farkla`, hot: true }, { text: " kazandı!" }];
  } else {
    headline = [{ text: cn, hot: true }, { text: " meydan okudu, " }, { text: rn, hot: true }, { text: ` ${margin} puan farkla cevabı verdi!` }];
  }

  // Sezon boyunca meydan okuma galibiyetleri (meydan okuyan ya da rakip olarak)
  const wins = new Map<string, number>();
  for (const w of W)
    for (const d of duelsOf(w.id)) {
      if (d.cs === d.rs) continue;
      const winner = d.cs > d.rs ? d.c : d.r;
      wins.set(winner, (wins.get(winner) ?? 0) + 1);
    }
  const leader = [...wins.entries()].sort((a, b) => b[1] - a[1])[0];
  const challengerWon = duels.filter((d) => d.cs > d.rs).length;
  const deck =
    `${duels.length} meydan okumadan ${challengerWon} tanesini meydan okuyan taraf kazandı.` +
    (leader ? ` Sezon boyu meydan okuma lideri: ${T(leader[0])!.name} (${leader[1]} galibiyet).` : "");
  return {
    id: "challengeresults",
    kicker: "Geçen haftanın meydan okuma sonuçları",
    headline,
    deck,
    duels: [...duels]
      .sort((a, b) => Math.abs(b.cs - b.rs) - Math.abs(a.cs - a.rs))
      .map((d) => ({ challenger: T(d.c)!, rival: T(d.r)!, cs: d.cs, rs: d.rs })),
    full: true,
  };
}

// Transfer haberi: önceki haftanın kilitlenmiş kadrosu ile bu haftanın (transfer penceresi kapanmış) kadrosu
// arasındaki fark — kaç farklı futbolcu değişti. Tüm kadrolar kayıt altındaki SON halleriyle karşılaştırılır.
function buildTransferWeek(
  data: GazeteData,
  cur: Map<string, PickSet>,
  prevOf: (u: string) => PickSet | undefined,
  weekNo: number
): Story | null {
  const T = (id: string) => data.teams.get(id);
  const list: { team: GazeteTeam; n: number }[] = [];
  for (const [u, sq] of cur) {
    const team = T(u);
    const prev = prevOf(u);
    if (!team || !prev || sq.playerIds.length === 0 || prev.playerIds.length === 0) continue;
    const prevSet = new Set(prev.playerIds);
    list.push({ team, n: sq.playerIds.filter((p) => !prevSet.has(p)).length });
  }
  if (list.length < 2) return null;
  list.sort((a, b) => b.n - a.n || a.team.name.localeCompare(b.team.name, "tr"));
  const top = list[0];
  const same = list.filter((x) => x.n === 0).length;
  const total = list.reduce((a, x) => a + x.n, 0);
  const headline: Part[] =
    top.n > 0
      ? [{ text: top.team.name, hot: true }, { text: " kadrosunu yeniledi: " }, { text: `${top.n} yeni futbolcu`, hot: true }]
      : [{ text: "Bu hafta kimse kadrosuna dokunmadı", hot: true }];
  return {
    id: "transferweek",
    kicker: `${weekNo}. hafta transferleri`,
    headline,
    deck: `Önceki haftanın kilitlenen kadrosuna göre ${weekNo}. haftada toplam ${total} futbolcu değişti. ${same} takım kadrosunu hiç değiştirmedi.`,
    rows: list.map((x, i) => ({ team: x.team, label: `${i + 1}.`, value: x.n === 0 ? "değişiklik yok" : `${x.n} futbolcu` })),
    full: true,
  };
}

// Oyuncu ve kulüp rekorları (sezon boyunca, o sayıya kadarki biten haftalar)
function buildPlayerRecords(data: GazeteData, W: WeekInfo[], facts: Facts): Story | null {
  const T = (id: string) => data.teams.get(id);
  const pname = (id: string) => data.players.get(id)?.name ?? "?";
  const club = (id: string) => CLUB_NAMES[data.players.get(id)?.club ?? ""] ?? "";
  const who = (id: string) => `${pname(id)}${club(id) ? ` (${club(id)})` : ""}`;

  const seasonPts = new Map<string, number>();
  const motm = new Map<string, number>();
  const cardsBy = new Map<string, { y: number; r: number }>();
  let bestSingle: { id: string; pts: number; week: WeekInfo } | null = null;
  for (const w of W) {
    for (const [pid, st] of data.stats.get(w.id) ?? []) {
      seasonPts.set(pid, (seasonPts.get(pid) ?? 0) + st.points);
      if (st.motm) motm.set(pid, (motm.get(pid) ?? 0) + 1);
      if (st.yellow + st.red > 0) {
        const c = cardsBy.get(pid) ?? { y: 0, r: 0 };
        c.y += st.yellow;
        c.r += st.red;
        cardsBy.set(pid, c);
      }
      if (st.minutes > 0 && (!bestSingle || st.points > bestSingle.pts)) bestSingle = { id: pid, pts: st.points, week: w };
    }
  }
  const topOf = (m: Map<string, number>, filter?: (id: string) => boolean) => {
    let best: [string, number] | null = null;
    for (const [id, v] of m) {
      if (filter && !filter(id)) continue;
      if (!best || v > best[1] || (v === best[1] && pname(id).localeCompare(pname(best[0]), "tr") < 0)) best = [id, v];
    }
    return best;
  };

  const rows: string[][] = [];
  // 1. Sezonun en çok puan getiren oyuncusu
  const overall = topOf(seasonPts);
  if (overall && overall[1] > 0) rows.push(["En çok puan getiren oyuncu", who(overall[0]), `${overall[1]} puan`]);
  // 2. Tek haftanın en yüksek oyuncu puanı
  if (bestSingle) rows.push(["Tek haftanın en yüksek oyuncu puanı", who(bestSingle.id), `${bestSingle.pts} puan · ${weekLabel(bestSingle.week)}`]);
  // 3. En çok Maçın Yıldızı
  const mt = topOf(motm);
  if (mt && mt[1] > 0) rows.push(["En çok Maçın Yıldızı seçilen oyuncu", who(mt[0]), `${mt[1]} kez`]);
  // 5. En çok seçilen oyuncu (kadro-hafta sayısı) + 8. en çok seçilen kulüp
  const picked = new Map<string, number>();
  const clubPicks = new Map<string, number>();
  let totalPicks = 0;
  for (const [, byWeek] of data.picks)
    for (const w of W) {
      for (const pid of byWeek.get(w.id)?.playerIds ?? []) {
        picked.set(pid, (picked.get(pid) ?? 0) + 1);
        const c = data.players.get(pid)?.club;
        if (c && CLUB_NAMES[c]) {
          clubPicks.set(c, (clubPicks.get(c) ?? 0) + 1);
          totalPicks += 1;
        }
      }
    }
  const pk = topOf(picked);
  if (pk) rows.push(["En çok seçilen oyuncu", who(pk[0]), `${pk[1]} kez kadroda`]);
  // 6. En çok kart gören oyuncu
  const cardTotals = new Map([...cardsBy].map(([id, c]) => [id, c.y + c.r] as [string, number]));
  const ck = topOf(cardTotals);
  if (ck && ck[1] > 0) {
    const c = cardsBy.get(ck[0])!;
    rows.push(["En çok kart gören oyuncu", who(ck[0]), `${c.y} sarı${c.r > 0 ? `, ${c.r} kırmızı` : ""}`]);
  }
  // 7. En çok puan getiren kulüp
  const clubPts = new Map<string, number>();
  for (const [pid, v] of seasonPts) {
    const c = data.players.get(pid)?.club;
    if (c && CLUB_NAMES[c]) clubPts.set(c, (clubPts.get(c) ?? 0) + v);
  }
  const cp = [...clubPts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (cp) rows.push(["En çok puan getiren kulüp", CLUB_NAMES[cp[0]], `${cp[1]} puan`]);
  // 8. En çok seçilen kulüp
  const cs = [...clubPicks.entries()].sort((a, b) => b[1] - a[1])[0];
  if (cs && totalPicks > 0) rows.push(["En çok seçilen kulüp", CLUB_NAMES[cs[0]], `%${Math.round((cs[1] / totalPicks) * 100)} kadro payı`]);
  // 9. En çok kulüp hayranı takım
  const fan = facts.clubFans[0];
  if (fan && T(fan.userId)) rows.push(["En çok kulüp hayranı takım", T(fan.userId)!.name, `%${fan.pct} ${CLUB_NAMES[fan.club] ?? fan.club}`]);
  // 10. Kulüp başına en iyi oyuncu
  for (const [code, name] of Object.entries(CLUB_NAMES)) {
    const b = topOf(seasonPts, (id) => data.players.get(id)?.club === code);
    if (b && b[1] > 0) rows.push([`En iyi oyuncu · ${name}`, pname(b[0]), `${b[1]} puan`]);
  }

  if (rows.length === 0) return null;
  return {
    id: "playerrecords",
    kicker: "Oyuncu ve kulüp rekorları",
    headline: [{ text: "Sahadaki rekorlar: oyuncular ve kulüpler" }],
    deck: "Sezon boyunca biten haftaların toplamı. Puanlar oyuncunun kendi puanıdır, kaptan çarpanı sayılmaz.",
    table: { head: ["Rekor", "Kim", "Değer"], rows },
    full: true,
  };
}

// Basın toplantısı: o haftanın cevaplanan soruları.
function buildPressStory(data: GazeteData, W: WeekInfo[]): Story | null {
  const latest = W[W.length - 1];
  const qa = (data.pressQA.get(latest.id) ?? [])
    .filter((x) => data.teams.has(x.askerId) && data.teams.has(x.targetId))
    .map((x) => ({ id: x.id, asker: data.teams.get(x.askerId)!, target: data.teams.get(x.targetId)!, question: x.question, answer: x.answer }));
  if (qa.length === 0) return null;
  const n = qa.length;
  return {
    id: "press",
    kicker: "Soru & cevap",
    headline:
      n === 1
        ? [{ text: "Basın toplantısında " }, { text: "1 soru, 1 cevap", hot: true }]
        : [{ text: "Basın toplantısı kızıştı: " }, { text: `${n} soru, ${n} cevap`, hot: true }],
    qa,
    after: "Sorular takımlardan, cevaplar takım sahiplerinden.",
    full: true,
  };
}

// weekNumber'a kadar olan tüm veriyle "o günkü" gazeteyi üretir — eski sayılar
// arşivde ayrıca saklanmaz, her seferinde o haftaya kadarki veriden yeniden çıkarılır.

// ───────── Takımlar Mercek Altında ─────────
// Her takım için sayının haftasına ait hap bilgiler. Adaylar "dikkat çekicilik" puanıyla
// sıralanır; en çok dikkat çeken 4 tanesi gösterilir.
function buildLensStory(data: GazeteData, W: WeekInfo[]): Story | null {
  const latest = W[W.length - 1];
  const prevWeek = W[W.length - 2];
  const stat = data.stats.get(latest.id);
  if (!stat) return null;
  const pname = (id: string) => data.players.get(id)?.name ?? "?";
  const f1 = (n: number) => n.toFixed(1).replace(".", ",");

  const cum = cumulativeTotals(data, W);
  const rankNow = rankedUsers(data, cum[cum.length - 1]);
  const rankPrev = cum.length > 1 ? rankedUsers(data, cum[cum.length - 2]) : [];

  // Her takımın kadrosu, haftalık puanı ve ortalama maç puanı
  const squads: { u: string; team: GazeteTeam; sq: PickSet; pts: number; ratings: number[] }[] = [];
  for (const [u, team] of data.teams) {
    const sq = data.picks.get(u)?.get(latest.id);
    if (!sq || sq.playerIds.length === 0) continue;
    const ratings: number[] = [];
    for (const p of sq.playerIds) {
      const st = stat.get(p);
      if (st && st.minutes > 0 && st.rating !== null && !isNaN(st.rating)) ratings.push(st.rating);
    }
    squads.push({ u, team, sq, pts: data.scores.get(u)?.get(latest.id) ?? 0, ratings });
  }
  if (squads.length < 2) return null;
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const teamAvgs = squads.map((s) => avg(s.ratings)).filter((x): x is number => x !== null);
  const leagueAvg = avg(teamAvgs);

  // Önceki haftaya göre değişen oyuncu sayısı
  const changed = new Map<string, number>();
  if (prevWeek) {
    for (const s of squads) {
      const prev = data.picks.get(s.u)?.get(prevWeek.id);
      if (!prev || prev.playerIds.length === 0) continue;
      const ps = new Set(prev.playerIds);
      changed.set(s.u, s.sq.playerIds.filter((p) => !ps.has(p)).length);
    }
  }
  const maxChanged = Math.max(0, ...changed.values());

  // Tahmin: o haftanın biten maçları (iki büyüğün oynadığı maç tek sayılır)
  const CODE_OF = (name: string): string | null => {
    const n = name.toLocaleLowerCase("tr").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ü/g, "u");
    if (n.includes("galatasaray")) return "GS";
    if (n.includes("fenerbahce")) return "FB";
    if (n.includes("besiktas")) return "BJK";
    if (n.includes("trabzonspor")) return "TS";
    return null;
  };
  const wfix = (data.fixtures.get(latest.id) ?? []).filter((f) => f.ts !== null && f.os !== null);
  const predFix = wfix.filter((f) => {
    const oc = CODE_OF(f.opponent);
    if (!oc) return true;
    return !(wfix.some((x) => x.team === oc) && f.team > oc);
  });

  // Ligde her oyuncuyu kaç takım seçmiş (tek seçen bilgisi için)
  const owners = new Map<string, number>();
  for (const s of squads) for (const p of s.sq.playerIds) owners.set(p, (owners.get(p) ?? 0) + 1);
  // Haftanın puan sıralaması
  const weekSorted = [...squads].sort((a, b) => b.pts - a.pts);
  const topPts = weekSorted[0].pts;
  const secondPts = weekSorted[1]?.pts ?? 0;
  const lowPts = weekSorted[weekSorted.length - 1].pts;
  const formOf = (set: PickSet | undefined): string | null => {
    if (!set || set.playerIds.length === 0) return null;
    const cnt = { DEF: 0, MID: 0, FWD: 0 } as Record<string, number>;
    for (const p of set.playerIds) { const pos = data.players.get(p)?.position; if (pos && pos in cnt) cnt[pos]++; }
    return `${cnt.DEF}-${cnt.MID}-${cnt.FWD}`;
  };

  // Son 3 haftanın haftalık sıralama tabloları (bu hafta, geçen hafta, ondan önceki)
  const wkTables = [0, 1, 2]
    .map((k) => W[W.length - 1 - k])
    .filter((w): w is WeekInfo => !!w)
    .map((w) => weekTable(data, w.id));

  const cards: NonNullable<Story["lens"]> = [];
  for (const s of squads) {
    type Cand = { score: number; tone: "warn" | "good" | "info"; text: string; sub?: string };
    const c: Cand[] = [];
    const ids = s.sq.playerIds;
    const played = ids.filter((p) => (stat.get(p)?.minutes ?? 0) > 0);
    const benched = ids.filter((p) => (stat.get(p)?.minutes ?? 0) <= 0);

    // 1) Hiç oynamayanlar
    if (benched.length > 0) {
      c.push({
        score: 85 + benched.length * 3,
        tone: "warn",
        text: benched.length === 1 ? "Bu hafta hiç oynamayan 1 futbolcu aldı" : `Bu hafta hiç oynamayan ${benched.length} futbolcu aldı`,
        sub: `Hiç forma giymeyen: ${benched.slice(0, 3).map((p) => lastName(pname(p))).join(", ")}${benched.length > 3 ? "…" : ""}`,
      });
    } else {
      const mins = ids.reduce((a, p) => a + (stat.get(p)?.minutes ?? 0), 0);
      c.push({ score: 30, tone: "good", text: ids.length === 11 ? "11 oyuncunun hepsi forma giydi" : "Kadrosundaki tüm oyuncular forma giydi", sub: `Toplam ${mins} dakika` });
    }

    // 2) Kaptan
    if (s.sq.captainId) {
      const cp = s.sq.captainId;
      const cs = stat.get(cp);
      if (!cs || cs.minutes <= 0) {
        c.push({ score: 100, tone: "warn", text: `Kaptanı ${lastName(pname(cp))} hiç oynamadı: çarpan boşa gitti`, sub: "Kaptan puanı yalnızca oynayan oyuncuya çarpan olur" });
      } else {
        const got = cs.points * data.captainMult;
        const share = s.pts > 0 ? Math.round((got / s.pts) * 100) : 0;
        if (cs.points <= 2) c.push({ score: 70, tone: "warn", text: `Kaptanı ${lastName(pname(cp))} yalnızca ${got} puan getirdi`, sub: "Kaptan seçimi bu hafta tutmadı" });
        else
          c.push({
            score: share >= 50 ? 62 : 32,
            tone: share >= 50 ? "good" : "info",
            text: `Kaptanı ${lastName(pname(cp))} ${got} puan getirdi`,
            sub: s.pts > 0 ? `Puanın %${Math.min(100, share)}'i kaptandan` : undefined,
          });
      }
    }

    // 3) Maç puanı ortalaması
    const my = avg(s.ratings);
    if (my !== null && leagueAvg !== null) {
      const d = my - leagueAvg;
      c.push({
        score: 22 + Math.abs(d) * 70,
        tone: d >= 0.3 ? "good" : d <= -0.3 ? "warn" : "info",
        text: `Kadrosundaki oyuncuların maç puanı ortalaması ${f1(my)}`,
        sub: `Lig ortalaması ${f1(leagueAvg)}`,
      });
    }

    // 4) Transfer
    const ch = changed.get(s.u);
    if (ch !== undefined) {
      if (ch > 0 && ch === maxChanged) c.push({ score: 80, tone: "info", text: `${ch} oyuncu değiştirdi: haftanın en çok transferi`, sub: "Önceki haftaya göre" });
      else if (ch >= 3) c.push({ score: 45, tone: "info", text: `${ch} oyuncu değiştirdi`, sub: "Önceki haftaya göre" });
      else if (ch === 0) c.push({ score: 20, tone: "info", text: "Kadrosuna hiç dokunmadı", sub: "Önceki haftanın kadrosuyla çıktı" });
    }

    // 5) Kartlar
    const yel = ids.reduce((a, p) => a + (stat.get(p)?.yellow ?? 0), 0);
    const red = ids.reduce((a, p) => a + (stat.get(p)?.red ?? 0), 0);
    if (yel + red > 0) {
      const pen = yel + red * 3;
      c.push({ score: 28 + (yel + red * 3) * 9, tone: "warn", text: `Kadroda ${yel > 0 ? `${yel} sarı` : ""}${yel > 0 && red > 0 ? " ve " : ""}${red > 0 ? `${red} kırmızı` : ""} kart: −${pen} puan` });
    }

    // 6) Gol / asist
    const goals = ids.reduce((a, p) => a + (stat.get(p)?.goals ?? 0), 0);
    const assists = ids.reduce((a, p) => a + (stat.get(p)?.assists ?? 0), 0);
    if (goals + assists >= 2) {
      const best = [...played].sort((a, b) => (stat.get(b)?.points ?? 0) - (stat.get(a)?.points ?? 0))[0];
      c.push({ score: 24 + (goals + assists) * 8, tone: "good", text: `Kadrosunda ${goals} gol, ${assists} asist var`, sub: best ? `En çok: ${lastName(pname(best))} ${stat.get(best)!.points} puan` : undefined });
    }

    // 7) Maçın Yıldızı
    const motm = ids.find((p) => stat.get(p)?.motm);
    if (motm) c.push({ score: 90, tone: "good", text: `${lastName(pname(motm))} Maçın Yıldızı seçildi`, sub: "Puanı ikiye katlandı" });

    // 8) Kulüp dağılımı
    const clubCount = new Map<string, number>();
    for (const p of ids) { const cl = data.players.get(p)?.club; if (cl && CLUB_NAMES[cl]) clubCount.set(cl, (clubCount.get(cl) ?? 0) + 1); }
    const missing = Object.keys(CLUB_NAMES).filter((k) => !clubCount.has(k));
    if (missing.length > 0) c.push({ score: 26, tone: "info", text: `Kadroda hiç ${missing.map((m) => CLUB_NAMES[m]).join(" / ")} oyuncusu yok` });
    else c.push({ score: 10, tone: "info", text: `Kulüp dağılımı: ${["GS", "FB", "BJK", "TS"].map((k) => `${clubCount.get(k) ?? 0} ${k}`).join(" · ")}` });

    // 9) Tahmin
    if (predFix.length > 0) {
      let made = 0, right = 0, exact = 0;
      for (const f of predFix) {
        const p = data.predictions.get(s.u)?.get(latest.id)?.get(f.team);
        if (!p) continue;
        made++;
        if (p.tg === f.ts && p.og === f.os) exact++;
        if (Math.sign(p.tg - p.og) === Math.sign((f.ts as number) - (f.os as number))) right++;
      }
      if (made > 0) c.push({ score: 24 + exact * 22 + right * 4, tone: exact > 0 || right === made ? "good" : "info", text: `Tahmin: ${made} maçta ${right} doğru sonuç`, sub: exact > 0 ? `${exact} tam skor 🎯` : undefined });
    }

    // 10) Haftanın en iyi / en kötü oyuncusu
    if (played.length > 0) {
      const byPts = [...played].sort((a, b) => (stat.get(b)?.points ?? 0) - (stat.get(a)?.points ?? 0));
      const top = byPts[0], low = byPts[byPts.length - 1];
      if ((stat.get(low)?.points ?? 0) < 0) c.push({ score: 52, tone: "warn", text: `${lastName(pname(low))} ${stat.get(low)!.points} puanla kadroya eksi yazdı` });
      else c.push({ score: 27, tone: "info", text: `En çok puan getiren: ${lastName(pname(top))} (${stat.get(top)!.points})` });
    }

    // 11) Sıra değişimi
    const nowIdx = rankNow.indexOf(s.u);
    const prevIdx = rankPrev.indexOf(s.u);
    const move = nowIdx >= 0 && prevIdx >= 0 ? prevIdx - nowIdx : 0;
    if (Math.abs(move) >= 2) c.push({ score: 55 + Math.abs(move) * 5, tone: move > 0 ? "good" : "warn", text: move > 0 ? `Genel sıralamada ${move} basamak yükseldi` : `Genel sıralamada ${-move} basamak düştü` });

    // ── Yeni hap bilgiler ──
    const prevSet = prevWeek ? data.picks.get(s.u)?.get(prevWeek.id) : undefined;
    const prevIds = prevSet?.playerIds ?? [];
    const curSet = new Set(ids);
    const prevSetIds = new Set(prevIds);
    const pts = (p: string) => stat.get(p)?.points ?? 0;

    // 12) Pişmanlık: kadrosundan çıkardığı oyuncu bu hafta çok puan yaptı
    if (prevIds.length > 0) {
      const removed = prevIds.filter((p) => !curSet.has(p));
      const bestOut = [...removed].sort((a, b) => pts(b) - pts(a))[0];
      if (bestOut && pts(bestOut) >= 8)
        c.push({ score: 58 + pts(bestOut) * 3, tone: "warn", text: `Kadrosundan çıkardığı ${lastName(pname(bestOut))} bu hafta ${pts(bestOut)} puan yaptı`, sub: "Pişmanlık" });

      // 13) Transferin getirisi
      const added = ids.filter((p) => !prevSetIds.has(p));
      if (added.length >= 2) {
        const sum = added.reduce((a, p) => a + pts(p), 0);
        if (sum <= 3) c.push({ score: 72, tone: "warn", text: `Haftaya aldığı ${added.length} yeni oyuncu toplam ${sum} puan getirdi`, sub: "Transfer tutmadı" });
        else if (sum / added.length >= 7) c.push({ score: 48 + sum, tone: "good", text: `Haftaya aldığı ${added.length} yeni oyuncu toplam ${sum} puan getirdi`, sub: "Transfer tuttu" });
      } else if (added.length === 1) {
        const a1 = added[0];
        if (pts(a1) <= 1 && (stat.get(a1)?.minutes ?? 0) <= 0) { /* hiç oynamayan zaten 1. maddede */ }
        else if (pts(a1) >= 10) c.push({ score: 44 + pts(a1), tone: "good", text: `Haftaya aldığı ${lastName(pname(a1))} ${pts(a1)} puan getirdi`, sub: "Transfer tuttu" });
      }
    }

    // 14) Tek oyuncuya bağımlılık
    {
      const total = played.reduce((a, p) => a + Math.max(0, pts(p)), 0);
      const topP = [...played].sort((a, b) => pts(b) - pts(a))[0];
      if (topP && total > 0) {
        const share = Math.round((pts(topP) / total) * 100);
        if (share >= 35) c.push({ score: 30 + share * 0.6, tone: "info", text: `Kadro puanının %${share}'i tek oyuncudan geldi`, sub: `${lastName(pname(topP))}: ${pts(topP)} puan` });
      }
    }

    // 15) Ligde tek seçen
    {
      const solo = played.filter((p) => owners.get(p) === 1 && squads.length >= 4);
      const best = [...solo].sort((a, b) => pts(b) - pts(a))[0];
      if (best) {
        if (pts(best) >= 6) c.push({ score: 50 + pts(best) * 2, tone: "good", text: `Ligde yalnızca o seçti: ${lastName(pname(best))}, ${pts(best)} puan getirdi`, sub: "Farklı seçim tuttu" });
        else if (pts(best) <= 1) c.push({ score: 40, tone: "warn", text: `Ligde yalnızca o seçti: ${lastName(pname(best))}, ${pts(best)} puan getirdi`, sub: "Farklı seçim tutmadı" });
      }
    }

    // 16) Bonus avcısı: 8,0 ve üstü maç puanı
    {
      const hi = played.filter((p) => (stat.get(p)?.rating ?? 0) >= 8);
      if (hi.length > 0) c.push({ score: 40 + hi.length * 12, tone: "good", text: `Kadrosunda 8,0 üstü maç puanı alan ${hi.length} oyuncu var`, sub: `+${hi.length * 2} puan bonus: ${hi.slice(0, 3).map((p) => lastName(pname(p))).join(", ")}` });
    }

    // 17) Düşük puanlılar
    {
      const low = played.filter((p) => pts(p) < 2);
      if (low.length >= 3) c.push({ score: 30 + low.length * 6, tone: "warn", text: `Kadrosunda ${low.length} oyuncu 2 puanın altında kaldı` });
    }

    // 18) Kendi ortalamasına göre
    {
      const own = W.slice(0, -1).map((w) => data.scores.get(s.u)?.get(w.id)).filter((x): x is number => x !== undefined);
      if (own.length >= 3) {
        const ownAvg = own.reduce((a, b) => a + b, 0) / own.length;
        const diff = Math.round(s.pts - ownAvg);
        if (Math.abs(diff) >= 8)
          c.push({ score: 33 + Math.abs(diff), tone: diff > 0 ? "good" : "warn", text: `Sezon ortalaması ${Math.round(ownAvg)}, bu hafta ${s.pts}: ortalamasının ${Math.abs(diff)} puan ${diff > 0 ? "üstünde" : "altında"}` });
      }
    }

    // 19) Haftanın farkı
    if (s.pts === topPts) c.push({ score: 78, tone: "good", text: `Haftanın birincisi${secondPts < topPts ? `: ikinciden ${topPts - secondPts} puan önde` : ""}` });
    else if (topPts - s.pts <= 3) c.push({ score: 58, tone: "info", text: `Haftanın birincisine yalnızca ${topPts - s.pts} puan kaldı` });
    else if (s.pts === lowPts) c.push({ score: 56, tone: "warn", text: `Haftanın son sırası: birinciden ${topPts - s.pts} puan geride` });

    // 20) Diziliş değişimi
    {
      const f = formOf(s.sq), fp = formOf(prevSet);
      if (f && fp && f !== fp) c.push({ score: 38, tone: "info", text: `Bu hafta ${f} dizdi, önceki hafta ${fp} kullanmıştı` });
    }

    // 21) Kulüp ağırlığı
    {
      const byClub = new Map<string, number>();
      let total = 0;
      for (const p of played) { const cl = data.players.get(p)?.club; const v = Math.max(0, pts(p)); if (cl && CLUB_NAMES[cl]) { byClub.set(cl, (byClub.get(cl) ?? 0) + v); total += v; } }
      const topC = [...byClub.entries()].sort((a, b) => b[1] - a[1])[0];
      if (topC && total > 0) {
        const share = Math.round((topC[1] / total) * 100);
        if (share >= 50) c.push({ score: 28 + share * 0.3, tone: "info", text: `Kadro puanının %${share}'i ${CLUB_NAMES[topC[0]]} oyuncularından geldi` });
      }
    }

    // Son 3 haftanın puan ve sıralaması: her takımda mutlaka gösterilir.
    {
      const hist = wkTables.map((tb) => tb.find((x) => x.u === s.u) ?? null);
      if (hist[0] && hist[1]) {
        const r0 = hist[0].rank;
        const r1 = hist[1].rank;
        const r2 = hist[2]?.rank;
        const lead =
          r0 > r1
            ? `Bu hafta ${r0}. ancak bir önceki hafta ${ordIdi(r1)}.`
            : `Bu hafta ${r0}., bir önceki hafta ise ${ordIdi(r1)}.`;
        const before = r2 !== undefined ? ` Onun öncesinde de ${r2}. sırada tamamlamıştı.` : "";
        const pts = hist.map((h) => (h ? `${h.pts} (${h.rank}.)` : "—")).join(" · ");
        c.push({
          score: 1000,
          tone: r0 < r1 ? "good" : r0 > r1 ? "warn" : "info",
          text: lead + before,
          sub: `Son ${hist.filter(Boolean).length} hafta, puan (sıra): ${pts}`,
        });
      }
    }

    c.sort((a, b) => b.score - a.score);
    const items = c.slice(0, 4).map(({ tone, text, sub }) => ({ tone, text, sub }));
    cards.push({ team: s.team, points: s.pts, rank: nowIdx >= 0 ? nowIdx + 1 : 0, move, items });
  }

  cards.sort((a, b) => b.points - a.points || a.team.name.localeCompare(b.team.name, "tr"));
  return {
    id: "lens",
    kicker: `${latest.weekNumber}. hafta · hap bilgiler`,
    headline: [],
    lens: cards,
    full: true,
  };
}

export function buildIssue(data: GazeteData, weekNumber: number): Issue | null {
  const W = data.weeks.filter((w) => w.weekNumber <= weekNumber);
  if (W.length === 0) return null;
  const latest = W[W.length - 1];

  const facts = computeFacts(data, W);
  const stories = buildStories(data, W, facts, latest.weekNumber);
  // Tahmin Köşesi: sayının haftasında henüz skor girilmiş tahminli maç yoksa (hafta yeni başladı),
  // bir önceki haftanın tahmin sonuçları gösterilir (en fazla 1 hafta geriye).
  const hasScoredPred = (wid: number) =>
    (data.fixtures.get(wid) ?? []).some(
      (f) => f.ts !== null && f.os !== null && [...data.predictions.values()].some((bw) => bw.get(wid)?.has(f.team))
    );
  let predW = W;
  if (!hasScoredPred(latest.id)) {
    // Yalnızca BİR önceki haftaya bak (hafta yeni başladıysa). Daha eski haftanın
    // tahminleri güncel sayıda gösterilmez; o durumda köşe sadece sezon tahmin tablosuyla kalır.
    for (let i = W.length - 2; i >= Math.max(0, W.length - 2); i--) {
      if (hasScoredPred(W[i].id)) {
        predW = W.slice(0, i + 1);
        break;
      }
    }
  }
  const predLatest = predW[predW.length - 1];
  const predFallback = predLatest.id !== latest.id;
  Object.assign(stories, buildPredictionStories(data, predW, predLatest.weekNumber));
  const rep = buildPredictionReport(data, predLatest.id, predLatest.weekNumber);
  if (rep) stories.predreport = rep;
  const half = buildHalfHitStory(data, predLatest.id);
  if (half) stories.halfhit = half;
  const bold = buildBoldStory(data, predLatest.id);
  if (bold) stories.bold = bold;
  const news = buildWeekNews(data, W, latest.weekNumber);
  if (news) stories.weeknews = news;
  const rm = buildRankMove(data, W);
  if (rm) stories.rankmove = rm;
  const p2 = buildPodiumStory(data, W, 2, latest.weekNumber);
  if (p2) stories.weeksecond = p2;
  const p3 = buildPodiumStory(data, W, 3, latest.weekNumber + 1);
  if (p3) stories.weekthird = p3;
  const sd = buildStandingsStory(data, W, latest.weekNumber);
  if (sd) stories.standings = sd;
  const ws = buildWeekStar(data, W);
  if (ws) stories.weekstar = ws;
  const pres = buildPredResults(data, predW);
  if (pres) stories.predresults = pres;
  const pfeed = buildPredFeed(data, predW, predLatest.id);
  if (pfeed) stories.predfeed = pfeed;
  const slg = buildSloganStory(data, W);
  if (slg) stories.slogans = slg;
  const tow = buildTeamOfWeekStory(data, W);
  if (tow) stories.teamofweek = tow;
  const cres = buildChallengeResults(data, W);
  if (cres) stories.challengeresults = cres;
  const prec = buildPlayerRecords(data, W, facts);
  if (prec) stories.playerrecords = prec;
  const press = buildPressStory(data, W);
  if (press) stories.press = press;
  const lens = buildLensStory(data, W);
  if (lens) stories.lens = lens;

  // Kadrolar açıldı: en yeni sayıda, pencere kapandıysa şu an oynanan haftanın kadroları;
  // aksi halde (ve eski sayılarda) o sayının kendi haftasının kadroları.
  const isNewest = latest.id === data.weeks[data.weeks.length - 1].id;
  const useLocked = isNewest && data.lockedWeek !== null;
  const squads = useLocked
    ? data.lockedWeek!.picks
    : new Map([...data.picks].map(([u, byWeek]) => [u, byWeek.get(latest.id)] as const).filter((x): x is [string, PickSet] => !!x[1]));
  const seasonPtsAll = new Map<string, number>();
  for (const w of W) for (const [p, st] of data.stats.get(w.id) ?? []) seasonPtsAll.set(p, (seasonPtsAll.get(p) ?? 0) + st.points);
  Object.assign(stories, buildPickStories(data, squads, seasonPtsAll, latest.id));
  {
    const prevWeek = W[W.length - 2];
    const tw = useLocked
      ? buildTransferWeek(data, squads, (u) => data.picks.get(u)?.get(latest.id), data.lockedWeek!.weekNumber)
      : prevWeek
      ? buildTransferWeek(data, squads, (u) => data.picks.get(u)?.get(prevWeek.id), latest.weekNumber)
      : null;
    if (tw) stories.transferweek = tw;
  }

  // Manşet: genel puana göre lider. (Lider hesaplanamazsa haftanın birincisi.)
  let hero: Story | null = buildLeaderHero(data, W);
  if (!hero && facts.weekWinner && data.teams.get(facts.weekWinner.userId)) {
    const t = data.teams.get(facts.weekWinner.userId)!;
    hero = {
      id: "weekwinner",
      kicker: "Manşet · Haftanın birincisi",
      team: t,
      headline: [{ text: t.name, hot: true }, { text: ` ${latest.weekNumber}. haftanın birincisi: ` }, { text: `${facts.weekWinner.points} puan!`, hot: true }],
      deck: `${latest.weekNumber}. haftayı en yüksek puanla kapatan takım.`,
      bigNumber: String(facts.weekWinner.points),
      bigLabel: "puan · haftanın birincisi",
    };
  }

  const layout: [string, string[]][] = [
    ["Haftanın Haberi", ["weeknews"]],
    ["Puan Durumu", ["weeksecond", "weekthird", "comeback", "worst", "champion", "riser", "race", "standings", "rankmove"]],
    ["Kadro Köşesi", ["weekstar", "teamofweek", "transferweek", "crowd", "motm", "gentle", "picksolo", "picktwins"]],
    ["Takımlar Mercek Altında", ["lens"]],
    ["Diziliş Servisi", ["formloyal", "formweek", "formmatrix"]],
    [predFallback ? `Tahmin Köşesi · ${predLatest.weekNumber}. hafta` : "Tahmin Köşesi", ["predfeed", "predresults"]],
    ["Meydan Okuma", ["challengeresults"]],
    ["Tribün Sloganları", ["slogans"]],
    ["Sezon Rekorları", ["records", "playerrecords"]],
    ["Basın Toplantısı", ["press"]],
  ];

  const sections: Section[] = [];
  for (const [title, ids] of layout) {
    const list = ids.map((id) => stories[id]).filter((s): s is Story => !!s);
    if (list.length === 0) continue;
    // Tam genişlikli haberler sona; tek kalan sütun boş kalmasın diye son haber de genişler.
    const normal = list.filter((s) => !s.full);
    const full = list.filter((s) => s.full);
    if (normal.length % 2 === 1 && normal.length > 0) normal[normal.length - 1] = { ...normal[normal.length - 1], full: true };
    sections.push({ title, stories: [...normal, ...full] });
  }

  return { weekNumber: latest.weekNumber, weekName: weekLabel(latest), hero, sections };
}
