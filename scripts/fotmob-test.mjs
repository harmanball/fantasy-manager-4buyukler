// FotMob erişim testi: bir maçın verisini çekebiliyor muyuz, içinde ne var?
// Çalıştırma: GitHub > Actions > "FotMob testi" > Run workflow
import { writeFileSync, mkdirSync } from "node:fs";

const IDS = (process.env.MATCH_IDS || "5904819,5904816").split(",").map((s) => s.trim()).filter(Boolean);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
mkdirSync("out", { recursive: true });

const log = (...a) => console.log(...a);

async function get(url, accept) {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept, "accept-language": "tr-TR,tr;q=0.9,en;q=0.8" }, redirect: "follow" });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text, url: r.url };
  } catch (e) {
    return { ok: false, status: 0, text: "", error: String(e) };
  }
}

async function fetchMatch(id) {
  const tried = [];
  // 1) JSON uç noktaları
  for (const url of [
    `https://www.fotmob.com/api/data/matchDetails?matchId=${id}`,
    `https://www.fotmob.com/api/matchDetails?matchId=${id}`,
  ]) {
    const r = await get(url, "application/json");
    tried.push(`${r.status} ${url}${r.error ? " " + r.error : ""}`);
    if (r.ok) {
      try {
        return { via: url, data: JSON.parse(r.text), tried };
      } catch {
        tried.push("  (JSON değil)");
      }
    }
  }
  // 2) Sayfanın içine gömülü veri (__NEXT_DATA__)
  const page = await get(`https://www.fotmob.com/match/${id}`, "text/html");
  tried.push(`${page.status} ${page.url ?? ""}`);
  if (page.ok) {
    const m = page.text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (m) {
      try {
        const nd = JSON.parse(m[1]);
        return { via: "sayfa (__NEXT_DATA__)", data: nd?.props?.pageProps ?? nd, tried };
      } catch {
        tried.push("  (__NEXT_DATA__ ayrıştırılamadı)");
      }
    } else tried.push("  (sayfada __NEXT_DATA__ yok)");
  }
  return { via: null, data: null, tried };
}

// Anahtar yolu araması: yapıyı bilmediğimiz için "rating" geçen yolları listeler.
function findPaths(obj, re, path = "", out = [], depth = 0) {
  if (out.length > 12 || depth > 9 || obj === null || typeof obj !== "object") return out;
  for (const [k, v] of Object.entries(obj)) {
    const p = path ? `${path}.${k}` : k;
    if (re.test(k)) out.push(`${p} = ${typeof v === "object" ? "{…}" : JSON.stringify(v)}`);
    findPaths(v, re, p, out, depth + 1);
  }
  return out;
}

function summarize(d) {
  const c = d?.content ?? d?.pageProps?.content ?? {};
  const h = d?.header ?? d?.pageProps?.header ?? {};
  const g = d?.general ?? d?.pageProps?.general ?? {};
  const teams = (h.teams ?? []).map((t) => `${t.name} ${t.score ?? "?"}`).join(" - ");
  const status = h.status ?? {};
  const lineup = c.lineup ?? {};
  const sides = [lineup.homeTeam, lineup.awayTeam].filter(Boolean);
  let players = 0, rated = 0;
  const sample = [];
  for (const s of sides) {
    for (const p of [...(s.starters ?? []), ...(s.subs ?? [])]) {
      players++;
      const r = p?.performance?.rating ?? p?.rating;
      if (r) rated++;
      if (sample.length < 4) sample.push(`${p.name?.fullName ?? p.name ?? "?"} (id ${p.id}) puan ${r ?? "yok"}`);
    }
  }
  const mf = c.matchFacts ?? {};
  const events = mf.events?.events ?? [];
  const cards = events.filter((e) => e.type === "Card").length;
  const goals = events.filter((e) => e.type === "Goal").length;
  return {
    "maç": g.matchName ?? teams,
    "skor": teams,
    "durum": `bitti=${status.finished ?? "?"} başladı=${status.started ?? "?"} ${status.reason?.long ?? ""}`.trim(),
    "üst anahtarlar": Object.keys(d ?? {}).slice(0, 12).join(", "),
    "kadro anahtarı var mı": sides.length > 0,
    "oyuncu sayısı": players,
    "puanı olan oyuncu": rated,
    "örnek oyuncular": sample,
    "gol olayı": goals,
    "kart olayı": cards,
    "maçın adamı": JSON.stringify(mf.playerOfTheMatch?.name ?? mf.playerOfTheMatch ?? "bulunamadı"),
    "'rating' geçen yollar": findPaths(d, /rating/i),
    "'playerOfTheMatch' yolları": findPaths(d, /playerOfTheMatch|motm/i),
  };
}

for (const id of IDS) {
  log(`\n===== Maç ${id} =====`);
  const r = await fetchMatch(id);
  log("Denenen adresler:\n  " + r.tried.join("\n  "));
  if (!r.data) {
    log("SONUÇ: veri ÇEKİLEMEDİ.");
    continue;
  }
  log(`SONUÇ: veri alındı. Yol: ${r.via}`);
  writeFileSync(`out/match-${id}.json`, JSON.stringify(r.data));
  log(JSON.stringify(summarize(r.data), null, 2));
}
log("\nBitti. Ham veri 'fotmob-ham-veri' dosyası olarak indirilebilir.");
