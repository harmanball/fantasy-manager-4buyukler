"use client";

import { useEffect, useRef, useState } from "react";
import { fetchUpcomingFixtures, TrackedFixture, TrackedTeamCode } from "@/lib/fixtures";
import {
  dedupeFixtures,
  fetchUserPredictions,
  savePrediction,
  deletePrediction,
} from "@/lib/predictions";
import { TEAMS } from "@/lib/teams";
import { TeamWeekPointsModal } from "./TeamWeekPointsModal";

const TEAM_LABELS: Record<TrackedTeamCode, string> = {
  GS: "Galatasaray",
  FB: "Fenerbahçe",
  BJK: "Beşiktaş",
  TS: "Trabzonspor",
};

function formatDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
  });
}


// Rozet için: 4 büyükten biriyse kulüp renkleri + kısaltma, değilse nötr rozet + baş harfler.
function codeOfName(name: string): TrackedTeamCode | null {
  const n = name
    .toLocaleLowerCase("tr")
    .replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g")
    .replace(/ı/g, "i").replace(/ö/g, "o").replace(/ü/g, "u");
  if (n.includes("galatasaray")) return "GS";
  if (n.includes("fenerbahce")) return "FB";
  if (n.includes("besiktas")) return "BJK";
  if (n.includes("trabzonspor")) return "TS";
  return null;
}

function Badge({ code, name }: { code: TrackedTeamCode | null; name: string }) {
  if (code) {
    const t = TEAMS[code];
    return (
      <span
        className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold text-white"
        style={{
          background: `linear-gradient(90deg, ${t.c1} 50%, ${t.c2} 50%)`,
          textShadow: "0 0 3px #000, 0 0 3px #000",
        }}
      >
        {code}
      </span>
    );
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toLocaleUpperCase("tr");
  return (
    <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-ivory/15 text-[12px] font-extrabold text-white">
      {initials}
    </span>
  );
}

const CIRCLE =
  "flex h-[50px] w-[50px] shrink-0 items-center sm:h-[62px] sm:w-[62px] justify-center rounded-full border-2 border-gold bg-[#0a2c20] font-display text-3xl font-black text-ivory sm:text-4xl shadow-[0_0_14px_rgba(212,165,55,0.28)]";

// Kutular EKRANDA her zaman "ev sahibi - deplasman" sırasındadır: l = soldaki
// (ev sahibi) takımın golü, r = sağdaki (deplasman). Veritabanında ise
// "fikstürdeki takımın golü / rakibin golü" saklanır — çevirme burada yapılır.
type Box = { l: string; r: string };

// "4 Büyükler Kimlerle Oynuyor - Tahmin Yap": maç başına skor tahmini.
// Oyunun gerçek puanlamasıyla ilgisi yoktur. userId verilirse kutular açılır;
// locked true ise (transfer penceresi kapalı) kutular pasif kalır.
export function WeeklyFixtures({
  userId,
  locked = false,
}: {
  userId?: string | null;
  locked?: boolean;
}) {
  const [fixtures, setFixtures] = useState<TrackedFixture[] | null>(null);
  const [openTeam, setOpenTeam] = useState<TrackedFixture | null>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const [status, setStatus] = useState<string | null>(null);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchUpcomingFixtures().then((f) => setFixtures(dedupeFixtures(f)));
  }, []);

  useEffect(() => {
    if (!userId || !fixtures || fixtures.length === 0) return;
    let cancelled = false;
    fetchUserPredictions(userId, fixtures[0].gameweekId).then((preds) => {
      if (cancelled) return;
      const next: Record<string, Box> = {};
      for (const f of fixtures) {
        const p = preds[f.team];
        if (!p) continue;
        const home = f.isHome ? p.teamGoals : p.opponentGoals;
        const away = f.isHome ? p.opponentGoals : p.teamGoals;
        next[f.team] = { l: String(home), r: String(away) };
      }
      setBoxes(next);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, fixtures]);

  function flash(msg: string) {
    setStatus(msg);
    if (statusTimer.current) clearTimeout(statusTimer.current);
    statusTimer.current = setTimeout(() => setStatus(null), 1800);
  }

  function handleChange(f: TrackedFixture, side: "l" | "r", raw: string) {
    if (!userId || locked) return;
    const value = raw.replace(/\D/g, "").slice(0, 2);
    const cur = boxes[f.team] ?? { l: "", r: "" };
    const next: Box = { ...cur, [side]: value };
    setBoxes((prev) => ({ ...prev, [f.team]: next }));

    if (timers.current[f.team]) clearTimeout(timers.current[f.team]);
    timers.current[f.team] = setTimeout(async () => {
      // İkisi de doluysa kaydet, ikisi de boşsa tahmini sil, biri boşsa bekle.
      if (next.l !== "" && next.r !== "") {
        const home = Number(next.l);
        const away = Number(next.r);
        const err = await savePrediction(
          userId,
          f.gameweekId,
          f.team,
          f.isHome ? home : away,
          f.isHome ? away : home
        );
        flash(err ? "Kaydedilemedi" : "Kaydedildi ✓");
      } else if (next.l === "" && next.r === "") {
        const err = await deletePrediction(userId, f.gameweekId, f.team);
        if (err) {
          // Kadro kaydedildiyse tahmin silinemez (sunucu reddeder): eski skoru geri getir.
          flash("Kayıtlı tahmin silinemez, değiştirebilirsin");
          const preds = await fetchUserPredictions(userId, f.gameweekId);
          const p = preds[f.team];
          if (p) {
            const home = f.isHome ? p.teamGoals : p.opponentGoals;
            const away = f.isHome ? p.opponentGoals : p.teamGoals;
            setBoxes((prev) => ({ ...prev, [f.team]: { l: String(home), r: String(away) } }));
          }
        } else {
          flash("Kaydedildi ✓");
        }
      }
    }, 600);
  }

  if (!fixtures || fixtures.length === 0) return null;

  const showBoxes = !!userId;

  return (
    <>
      <div className="rounded-xl bg-pitch px-4 py-[1.1rem]">
        <h3 className="text-center text-[13px] font-medium uppercase tracking-wide text-gold">
          4 Büyükler Kimlerle Oynuyor -{" "}
          <span className="text-sm font-bold text-red-400">Tahmin Yap</span>
        </h3>
        {showBoxes && !locked && (
          <p className="mb-3.5 mt-1.5 text-center text-[11px] text-ivory/60">
            Skorları yaz, otomatik kaydedilir. Transfer penceresi kapanınca
            kilitlenir.
          </p>
        )}
        {(!showBoxes || locked) && <div className="mb-3.5" />}

        <div className="flex flex-col gap-2">
          {fixtures.map((f) => {
            const finished = f.teamScore !== null && f.opponentScore !== null;
            const teamName = TEAM_LABELS[f.team];
            const leftName = f.isHome ? teamName : f.opponent;
            const rightName = f.isHome ? f.opponent : teamName;
            const leftCode = f.isHome ? f.team : codeOfName(f.opponent);
            const rightCode = f.isHome ? codeOfName(f.opponent) : f.team;
            const box = boxes[f.team] ?? { l: "", r: "" };
            const hasPred = box.l !== "" && box.r !== "";
            const realL = finished ? (f.isHome ? f.teamScore! : f.opponentScore!) : null;
            const realR = finished ? (f.isHome ? f.opponentScore! : f.teamScore!) : null;
            let mark: { text: string; cls: string } | null = null;
            if (finished && hasPred) {
              const pl = Number(box.l);
              const pr = Number(box.r);
              if (pl === realL && pr === realR) mark = { text: "🎯 Tam skor", cls: "text-green-300" };
              else if (Math.sign(pl - pr) === Math.sign(realL! - realR!))
                mark = { text: "✓ Doğru sonuç", cls: "text-green-300" };
              else mark = { text: "✗ Sonuç tutmadı", cls: "text-red-300" };
            }
            const dateLine = `${formatDate(f.date)}${f.time ? ` ${f.time}` : ""}`;
            return (
              <div
                key={f.team}
                className="overflow-hidden rounded-[14px] border border-gold/20 bg-gradient-to-b from-[#245a46] to-[#1d4a3a] pb-2.5"
              >
                <div
                  className={`px-2 py-[3px] text-center text-[9px] font-black tracking-[0.1em] sm:text-[10px] sm:tracking-[0.2em] ${
                    finished ? "bg-gold text-pitch" : "bg-ivory/15 text-white"
                  }`}
                >
                  {finished ? "MAÇ SONUCU" : `YAKINDA · ${dateLine.toLocaleUpperCase("tr")}`}
                </div>

                <div className="flex items-center justify-between gap-1 px-2 pb-1.5 pt-2.5 sm:gap-1.5 sm:px-3">
                  <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center text-[11px] font-bold leading-tight text-ivory sm:text-[12px]">
                    <Badge code={leftCode} name={leftName} />
                    <span className="max-w-full break-words [overflow-wrap:anywhere] hyphens-auto">{leftName}</span>
                  </div>

                  <div className="flex flex-col items-center gap-1">
                    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                      {finished ? (
                        <>
                          <div className={CIRCLE}>{realL}</div>
                          <div className={CIRCLE}>{realR}</div>
                        </>
                      ) : showBoxes ? (
                        <>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="?"
                            disabled={locked}
                            value={box.l}
                            onChange={(e) => handleChange(f, "l", e.target.value)}
                            aria-label={`${leftName} skoru`}
                            className={`${CIRCLE} text-center placeholder:text-ivory/30 focus:border-white focus:outline-none disabled:opacity-60`}
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="?"
                            disabled={locked}
                            value={box.r}
                            onChange={(e) => handleChange(f, "r", e.target.value)}
                            aria-label={`${rightName} skoru`}
                            className={`${CIRCLE} text-center placeholder:text-ivory/30 focus:border-white focus:outline-none disabled:opacity-60`}
                          />
                        </>
                      ) : (
                        <>
                          <div className={`${CIRCLE} !border-ivory/25 !text-2xl !text-ivory/30`}>?</div>
                          <div className={`${CIRCLE} !border-ivory/25 !text-2xl !text-ivory/30`}>?</div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center text-[11px] font-bold leading-tight text-ivory sm:text-[12px]">
                    <Badge code={rightCode} name={rightName} />
                    <span className="max-w-full break-words [overflow-wrap:anywhere] hyphens-auto">{rightName}</span>
                  </div>
                </div>

                {/* Tahmin satırı */}
                {finished ? (
                  <div className="mx-auto flex w-max max-w-full items-center gap-2 rounded-full bg-black/25 px-3.5 py-1 text-[11.5px] font-extrabold text-ivory">
                    {hasPred ? (
                      <>
                        <span className="text-[10px] font-bold tracking-[0.1em] text-ivory/60">TAHMİNİN</span>
                        <span>
                          {box.l} – {box.r}
                        </span>
                        {mark && <span className={mark.cls}>{mark.text}</span>}
                      </>
                    ) : (
                      <span className="text-[10.5px] font-bold text-ivory/60">Bu maça tahmin girmedin</span>
                    )}
                  </div>
                ) : (
                  showBoxes && (
                    <p className="text-center text-[10px] font-bold tracking-[0.12em] text-ivory/60">
                      TAHMİNİN
                    </p>
                  )
                )}

                {/* Alt satır: bilgi + Puanlar butonu (yalnızca maç bittiyse) */}
                <div className="mt-2 flex items-center justify-between gap-2 px-3 text-[10.5px] leading-snug text-ivory/60">
                  <span>
                    {teamName} {f.isHome ? "iç sahada" : "deplasmanda"}
                    {finished && ` · ${dateLine}`}
                  </span>
                  {finished && (
                    <button
                      onClick={() => setOpenTeam(f)}
                      className="shrink-0 rounded-full border border-gold/60 px-3 py-1 text-[11px] font-semibold text-gold hover:bg-gold/10"
                    >
                      Puanlar ›
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-2.5 h-4 text-center text-[11px] text-green-300">
          {status ?? ""}
        </p>
        {showBoxes && locked && (
          <p className="text-center text-[11px] text-red-300">
            Transfer penceresi kapandı, tahminler kilitlendi.
          </p>
        )}
        <div className="mt-3 flex flex-col items-center gap-2">
          <a
            href="https://www.fotmob.com/tr/leagues/71/table/super-lig"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-gold/50 px-3.5 py-1.5 text-[11px] font-medium text-gold hover:bg-gold/10"
          >
            Süper Lig Tablosu ↗
          </a>
          <a
            href="https://sakat-ve-cezali.com/turkiye-super-lig.php"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-gold/50 px-3.5 py-1.5 text-[11px] font-medium text-gold hover:bg-gold/10"
          >
            Sakat ve Cezalılar Listesi ↗
          </a>
          <p className="max-w-xs text-center text-[10.5px] leading-snug text-ivory/55">
            Sakat ve cezalı bilgileri dış bir kaynaktan alınmaktadır; güncel olmayabilir veya hata içerebilir.
          </p>
        </div>
      </div>

      {openTeam && (
        <TeamWeekPointsModal
          gameweekId={openTeam.gameweekId}
          team={openTeam.team}
          opponent={openTeam.opponent}
          teamScore={openTeam.teamScore}
          opponentScore={openTeam.opponentScore}
          onClose={() => setOpenTeam(null)}
        />
      )}
    </>
  );
}
