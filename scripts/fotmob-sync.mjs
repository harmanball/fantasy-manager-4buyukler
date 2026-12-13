// FotMob -> Supabase otomatik maç verisi hattı. GitHub Actions'ta 15 dakikada bir çalışır.
// MODE=shadow : hiçbir puana dokunmaz; üretilen bloğu fotmob_sync_state tablosuna ve iş özetine yazar.
// MODE=live   : player_stats'a yazar, puanları hesaplar. Maç sürerken ara puan, bitince kesin puan.
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { discoverMatches, fetchMatch, parseMatch, toBlock, norm, FOTMOB_TEAM_IDS, SUPER_LIG_ID } from "./fotmob-lib.mjs";

const MODE = (process.env.MODE || "shadow").toLowerCase();
const DRY = process.env.DRY === "1";
const FORCE_IDS = (process.env.MATCH_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const summary = [];
const say = (s) => { console.log(s); summary.push(s); };
const hash = (s) => createHash("sha1").update(s).digest("hex");

async function main() {
  say(`### FotMob senkron — mod: **${MODE}**${DRY ? " (kuru çalışma)" : ""}`);
  const now = Date.now();
  let cands;
  if (FORCE_IDS.length) cands = FORCE_IDS.map((id) => ({ id, finished: null, utc: null }));
  else {
    const all = await discoverMatches();
    cands = all.filter((m) => {
      const t = m.utc ? Date.parse(m.utc) : NaN;
      if (isNaN(t)) return m.started && !m.finished;
      return t - now < 5 * 60e3 && now - t < 30 * 3600e3; // başlamasına <5 dk .. başlangıçtan 30 saat sonrasına
    });
  }
  if (!cands.length) { say("Şu an izlenecek maç yok."); return; }

  const { data: states } = await sb.from("fotmob_sync_state").select("*").in("match_id", cands.map((c) => Number(c.id)));
  const stateOf = Object.fromEntries((states ?? []).map((s) => [String(s.match_id), s]));
  const todo = cands.filter((c) => FORCE_IDS.length || stateOf[c.id]?.state !== "final");
  if (!todo.length) { say("İzlenen maçların hepsi zaten kesinleşmiş."); return; }

  const { data: dbPlayers, error: pe } = await sb.from("players").select("id, name, position, fotmob_id, teams(short_code)");
  if (pe) throw pe;
  const players = dbPlayers.map((p) => ({ ...p, code: (Array.isArray(p.teams) ? p.teams[0] : p.teams)?.short_code }));
  const gwsTouched = new Set();

  for (const c of todo) {
    try { await handleMatch(c, players, stateOf[c.id], gwsTouched); }
    catch (e) { say(`❌ Maç ${c.id}: ${e.message}`); process.exitCode = 1; }
  }
  // Gözlemci: başlangıçtan 4 saat (maç + ~2 saat) sonra hâlâ 'final' olmayan maç için BİR KEZ uyarır.
  // Uyarı = koşuyu kırmızı bitirmek; GitHub (mobil/e-posta) başarısız koşu bildirimi gönderir.
  if (!DRY && !FORCE_IDS.length) {
    const STUCK_MS = 4 * 3600e3;
    const ids = todo.map((c) => Number(c.id));
    const { data: fresh } = await sb.from("fotmob_sync_state").select("match_id, state, alerted_at").in("match_id", ids);
    const fm = Object.fromEntries((fresh ?? []).map((r) => [String(r.match_id), r]));
    for (const c of todo) {
      const t = c.utc ? Date.parse(c.utc) : NaN;
      if (isNaN(t) || now - t < STUCK_MS) continue;
      const st = fm[c.id];
      if (st?.state === "final") continue;
      say(`⚠️ Maç ${c.id}: başlangıçtan ${Math.floor((now - t) / 3600e3)} saat geçti, hâlâ 'final' değil (durum: ${st?.state ?? "kayıt yok"}). Eşleşmeyen oyuncu ya da FotMob verisi kontrol edilmeli.`);
      if (!st?.alerted_at) {
        await sb.from("fotmob_sync_state").upsert({ match_id: Number(c.id), alerted_at: new Date().toISOString() });
        process.exitCode = 1; // yalnızca ilk seferde: tek bildirim
      }
    }
  }
  if (MODE === "live" && !DRY) {
    for (const gw of gwsTouched) {
      const { error } = await sb.rpc("calculate_gameweek_points", { gw_id: gw });
      say(error ? `❌ Puan hesabı (hafta ${gw}): ${error.message}` : `✅ Puanlar yeniden hesaplandı (hafta ${gw})`);
      if (error) process.exitCode = 1;
    }
  }
}

// FotMob oyuncusunu oyundaki oyuncuyla eşle: önce fotmob_id, sonra aynı takımda isim.
function resolve(fp, code, players) {
  const byId = players.find((p) => p.fotmob_id === fp.id);
  if (byId) return { player: byId, how: "id" };
  const pool = players.filter((p) => p.code === code && !p.fotmob_id);
  const n = norm(fp.name);
  let hit = pool.filter((p) => norm(p.name) === n);
  if (hit.length === 1) return { player: hit[0], how: "isim" };
  // "Sidny Lopes Cabral" ~ "Sidny Cabral": bir isim diğerinin kelimelerini içeriyorsa
  const tk = new Set(n.split(" "));
  hit = pool.filter((p) => { const pt = norm(p.name).split(" "); return pt.every((t) => tk.has(t)) || [...tk].every((t) => pt.includes(t)); });
  if (hit.length === 1) return { player: hit[0], how: "kısmi isim" };
  return { player: null, how: hit.length > 1 ? "belirsiz" : "yok" };
}

async function handleMatch(c, players, prev, gwsTouched) {
  const pp = await fetchMatch(c.id);
  const lid = Number(pp.general.parentLeagueId ?? pp.general.leagueId);
  if (lid !== SUPER_LIG_ID) { say(`Maç ${c.id} (${pp.general.matchName}) Süper Lig değil (${pp.general.leagueName}), atlandı.`); return; }
  // 1) kadrodaki herkesi eşle (mevki için gerekli)
  const code = (tid) => Object.entries(FOTMOB_TEAM_IDS).find(([, id]) => id === tid)?.[0];
  const map = new Map(); // fotmobId -> {player, how}
  for (const side of ["homeTeam", "awayTeam"]) {
    const tm = pp.general[side]; const cd = code(tm.id); if (!cd) continue;
    for (const fp of [...(pp.content.lineup?.[side]?.starters ?? []), ...(pp.content.lineup?.[side]?.subs ?? [])])
      map.set(fp.id, { ...resolve(fp, cd, players), team: cd, name: fp.name });
  }
  const parsed = parseMatch(pp, (id) => map.get(id)?.player?.position ?? null);
  const block = toBlock(parsed);
  const h = hash(block);
  const label = `${parsed.home} – ${parsed.away} (${c.id})`;
  const unmatched = parsed.rows.filter((r) => !map.get(r.fotmobId)?.player).map((r) => `${r.team} — ${r.name} (FotMob ${r.fotmobId}, ${r.minutes} dk)`);
  const noPos = parsed.rows.filter((r) => map.get(r.fotmobId)?.player && !r.posKnown);

  say(`\n#### ${label} — ${parsed.finished ? "BİTTİ" : "OYNANIYOR (ara puan)"}`);
  say("```\n" + block + "\n```");
  if (unmatched.length) say(`⚠️ **Eşleşmeyen oyuncular** (puan yazılmadı, \`players.fotmob_id\` doldurulmalı):\n- ` + unmatched.join("\n- "));
  if (noPos.length) say(`ℹ️ Mevkisi bilinmeyen: ${noPos.map((r) => r.name).join(", ")}`);

  const finalState = parsed.finished ? (unmatched.length ? "final_pending" : "final") : "live";
  if (DRY) return;

  // 2) hafta bul: takım + maç tarihi ile gameweek_fixtures satırı
  let gw = prev?.gameweek_id ?? null;
  if (!gw) {
    const kick = c.utc ? new Date(c.utc) : new Date(pp.general.matchTimeUTCDate);
    const day = (d) => new Date(kick.getTime() + d * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
    const gws = new Set();
    for (const s of parsed.scoreLines) {
      const { data } = await sb.from("gameweek_fixtures").select("gameweek_id, match_date").eq("team", s.team).in("match_date", [day(-1), day(0), day(1)]);
      (data ?? []).forEach((r) => gws.add(r.gameweek_id));
    }
    if (gws.size !== 1) throw new Error(`Hafta bulunamadı/belirsiz (${[...gws]}). gameweek_fixtures tarihlerini kontrol et.`);
    gw = [...gws][0];
  }

  if (MODE === "live") {
    // eşleşen oyuncuların fotmob_id'sini kaydet (bir kerelik)
    for (const [fid, m] of map) if (m.player && m.how !== "id") await sb.from("players").update({ fotmob_id: fid }).eq("id", m.player.id);
    if (h !== prev?.last_hash || finalState !== prev?.state) {
      const stat = parsed.rows.filter((r) => map.get(r.fotmobId)?.player).map((r) => ({
        player_id: map.get(r.fotmobId).player.id, gameweek_id: gw, minutes: r.minutes, goals: r.goals, assists: r.assists,
        clean_sheet: r.cleanSheet, yellow_card: r.yellow, red_card: r.red, own_goals: r.ownGoal, penalty_missed: r.penMissed,
        match_rating: r.rating, is_motm: r.motm,
      }));
      if (stat.length) {
        const { error } = await sb.from("player_stats").upsert(stat, { onConflict: "player_id,gameweek_id" });
        if (error) throw error;
        gwsTouched.add(gw);
      }
    }
    // tahmin puanları ve gazete skoru yalnızca maç bitince
    if (parsed.finished) for (const s of parsed.scoreLines) {
      await sb.from("gameweek_fixtures").update({ team_score: s.teamScore, opponent_score: s.opponentScore, fotmob_match_id: Number(c.id) })
        .eq("gameweek_id", gw).eq("team", s.team);
    }
  }
  await sb.from("fotmob_sync_state").upsert({ match_id: Number(c.id), gameweek_id: gw, state: finalState, last_hash: h, block_text: block,
    unmatched, updated_at: new Date().toISOString() });
  say(`Durum: **${finalState}**, hafta ${gw}${MODE === "shadow" ? " — shadow: puanlara dokunulmadı" : ""}`);
}

try { await main(); } catch (e) { say(`❌ ${e.message}`); process.exitCode = 1; }
finally { if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n"); }
