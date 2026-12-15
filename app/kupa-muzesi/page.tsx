"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { PageHeader } from "@/components/PageHeader";
import { Skeleton } from "@/components/Skeleton";
import { TeamEmblem } from "@/components/TeamEmblem";
import { fetchTrophies, Trophy, ChampionStats, SEASON_LABEL, HALF2_START } from "@/lib/kupaMuzesi";

const nf = (n: number) => n.toLocaleString("tr-TR");

const MILESTONE: Record<Trophy["key"], string> = {
  half1: "1. YARI SONU",
  half2: "2. YARI SONU",
  season: "SEZON SONU",
};

function Cup({ size, locked }: { size: number; locked?: boolean }) {
  return (
    <svg
      width={size}
      height={size * 1.2}
      viewBox="0 0 100 120"
      aria-hidden="true"
      style={locked ? { filter: "grayscale(1) brightness(.6)", opacity: 0.75 } : undefined}
    >
      <use href="#km-cup" />
    </svg>
  );
}

// Şampiyonun ikinciyle kümülatif puan çizgisi (altın kartın içinde).
function Spark({ a, b }: { a: number[]; b: number[] }) {
  if (a.length < 2) return null;
  const max = Math.max(...a, ...b, 1);
  const pts = (arr: number[]) =>
    arr.map((v, i) => `${(i / (arr.length - 1)) * 200},${36 - (v / max) * 32}`).join(" ");
  return (
    <div className="mt-2.5">
      <svg width="100%" height="38" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">
        <polyline fill="none" stroke="rgba(90,62,8,.35)" strokeWidth="2" vectorEffect="non-scaling-stroke" points={pts(b)} />
        <polyline fill="none" stroke="#4a3208" strokeWidth="2.5" vectorEffect="non-scaling-stroke" points={pts(a)} />
      </svg>
      <div className="flex justify-between text-[9.5px] font-semibold text-[#5a3e08]/80">
        <span>● Şampiyon</span>
        <span className="opacity-70">● İkinci</span>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-2 border-t border-[#2b1d00]/30 py-[3px] text-[11px] first:border-t-0">
      <span className="min-w-0 truncate">{k}</span>
      <b className="shrink-0 tabular-nums">{v}</b>
    </div>
  );
}

function GoldCard({ t, c }: { t: Trophy; c: ChampionStats }) {
  return (
    <div
      className="km-card relative overflow-hidden rounded-2xl p-3.5 text-[#2b1d00] shadow-[0_8px_20px_rgba(0,0,0,.28)]"
      style={{
        background:
          "linear-gradient(135deg,#fff4bf,#e0b84a 35%,#fff0a8 55%,#c99a2b 80%,#fff4bf)",
      }}
    >
      <span className="km-shine" />
      <div className="relative flex items-center gap-3">
        <div className="shrink-0">
          <Cup size={64} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[9.5px] font-extrabold tracking-[.14em]">⭐ {t.title.toUpperCase()}</p>
          <Link
            href={`/takim/${c.userId}`}
            className="mt-0.5 flex items-center gap-1.5 font-display text-[17px] font-black leading-tight hover:underline"
          >
            <TeamEmblem emblem={c.emblem} color1={c.color1} color2={c.color2} size={22} />
            <span className="truncate">{c.name}</span>
          </Link>
          <div className="mt-1">
            <Row k="Toplam puan" v={nf(c.total)} />
            {c.second && <Row k={`2. ${c.second.name}`} v={`+${nf(c.second.gap)} puan`} />}
            {c.third && <Row k={`3. ${c.third.name}`} v={`+${nf(c.third.gap)} puan`} />}
            <Row k="Lider kaldığı hafta" v={String(c.weeksLeader)} />
            <Row k="En iyi hafta" v={`${nf(c.bestWeek)} · ${c.bestWeekNo}. hf`} />
            <Row k="Haftalık birincilik" v={String(c.weeklyWins)} />
            <Row k="Hafta ortalaması" v={String(c.avg).replace(".", ",")} />
            {c.playerCount !== null && <Row k="Kullandığı farklı oyuncu" v={String(c.playerCount)} />}
            {c.captainCount !== null && <Row k="Kullandığı farklı kaptan" v={String(c.captainCount)} />}
          </div>
        </div>
      </div>
      <div className="relative">
        <Spark a={c.series} b={c.seriesSecond} />
      </div>
    </div>
  );
}

function LockedCard({ t }: { t: Trophy }) {
  const c = t.champion;
  const notStarted = t.weeksPlayed === 0;
  return (
    <div
      className="flex items-center gap-3 rounded-2xl p-3.5 text-[#9a9ab0]"
      style={{ background: "linear-gradient(135deg,#3a3a4a,#23232e)" }}
    >
      <div className="shrink-0">
        <Cup size={52} locked />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-display text-[15px] font-extrabold text-[#c9c9d8]">🔒 {t.title}</p>
        {notStarted ? (
          <p className="mt-0.5 text-[11.5px]">
            {t.key === "half2" ? `${HALF2_START}. haftada başlıyor` : "Yarış başlayınca burada görünecek"}
          </p>
        ) : (
          <>
            <p className="mt-0.5 text-[11.5px]">
              Yarış sürüyor · {t.weeksLeft} hafta kaldı
            </p>
            {c && (
              <p className="mt-1 text-[11.5px] text-[#c9c9d8]">
                Şu anki lider: <b>{c.name}</b> · {nf(c.total)} puan
                {c.gap > 0 ? ` (+${nf(c.gap)})` : ""}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function KupaMuzesiPage() {
  const [trophies, setTrophies] = useState<Trophy[] | null>(null);

  useEffect(() => {
    fetchTrophies().then(setTrophies);
  }, []);

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl px-3 py-4 sm:px-6 sm:py-6">
        <style>{`
          .km-shine{position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,transparent 30%,rgba(255,255,255,.55) 45%,transparent 60%);transform:translateX(-120%);animation:kmshine 3.6s infinite}
          @keyframes kmshine{60%,100%{transform:translateX(120%)}}
          @media (prefers-reduced-motion:reduce){.km-shine{animation:none;display:none}}
        `}</style>
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
          <defs>
            <linearGradient id="km-gd" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fff2a8" />
              <stop offset=".45" stopColor="#d9b13f" />
              <stop offset="1" stopColor="#8d6a1c" />
            </linearGradient>
            <symbol id="km-cup" viewBox="0 0 100 120">
              <path d="M28 10h44v24c0 20-10 32-22 34-12-2-22-14-22-34z" fill="url(#km-gd)" stroke="#6b4e10" strokeWidth="2.5" />
              <path d="M28 16H12c0 18 8 28 20 30M72 16h16c0 18-8 28-20 30" fill="none" stroke="url(#km-gd)" strokeWidth="5" strokeLinecap="round" />
              <rect x="44" y="66" width="12" height="16" fill="url(#km-gd)" />
              <path d="M30 82h40l5 14H25z" fill="url(#km-gd)" stroke="#6b4e10" strokeWidth="2" />
              <rect x="22" y="96" width="56" height="12" rx="3" fill="#6b4e10" />
              <path d="M50 22l4 9 10 1-7.5 6.5 2.5 10-9-5.5-9 5.5 2.5-10L36 32l10-1z" fill="#fff6c8" opacity=".85" />
            </symbol>
          </defs>
        </svg>

        <div className="flex flex-col gap-4 rounded-xl bg-background p-4 sm:p-6">
          <PageHeader icon="trophy" title="Kupa Müzesi" />
          <p className="-mt-1 text-center text-[11px] font-semibold tracking-[.2em] text-charcoal/60">
            {SEASON_LABEL} SEZONU
          </p>

          {!trophies ? (
            <div className="flex flex-col gap-4">
              <Skeleton className="h-52 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          ) : (
            <div className="relative ml-[14px] border-l-[3px] border-dashed border-gold pl-6">
              {trophies.map((t) => {
                const won = t.done && t.champion;
                return (
                  <section key={t.key} className="relative mb-6 last:mb-0">
                    <span
                      className={`absolute -left-[41px] top-1 h-[18px] w-[18px] rounded-full border-[3px] border-background ${
                        won ? "bg-gold ring-2 ring-gold" : "bg-[#cfc8b2] ring-2 ring-[#cfc8b2]"
                      }`}
                    />
                    <p className="mb-1 text-[10px] font-bold tracking-[.16em] text-charcoal/60">
                      {t.endWeek}. HAFTA · {MILESTONE[t.key]}
                    </p>
                    {won ? <GoldCard t={t} c={t.champion!} /> : <LockedCard t={t} />}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
