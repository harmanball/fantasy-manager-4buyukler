"use client";

import { useEffect, useState } from "react";
import { fetchVitrin, type VitrinBadge } from "@/lib/takimVitrin";

// "Sezon pasaportu": eğik mühür damgaları + adet rozetleri.
const COLORS: Record<string, string> = {
  cup: "#b3261e",
  win: "#1b6b46",
  oracle: "#2a4a9a",
  exact: "#8a2a8a",
  duel: "#b3261e",
  potw: "#a67b1e",
  streak: "#c0561a",
  lead: "#444444",
};
const ROT = [-8, 5, -3, 9, -6, 4, -9, 6];

export function TakimVitrin({ userId }: { userId: string }) {
  const [badges, setBadges] = useState<VitrinBadge[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchVitrin(userId)
      .then((b) => !cancelled && setBadges(b))
      .catch(() => !cancelled && setBadges([]));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (badges && badges.length === 0) return null;

  return (
    <section
      className="relative rounded-xl border-2 border-[#8a6a2a] bg-[#f1e6c8] p-3 text-[#5a3a12]"
      style={{
        backgroundImage: "repeating-linear-gradient(0deg,transparent 0 22px,rgba(0,0,0,.03) 22px 23px)",
      }}
    >
      <h2 className="mb-3 border-b border-dashed border-[#8a6a2a] pb-1.5 text-center font-serif text-lg tracking-[0.2em]">
        SEZON PASAPORTU
      </h2>
      <div className="grid grid-cols-4 gap-x-1 gap-y-3">
        {(badges ?? Array.from({ length: 8 }, () => null)).map((b, i) =>
          b ? (
            <button
              key={b.key}
              type="button"
              title={`${b.label}: ${b.desc}`}
              aria-label={`${b.label}: ${b.desc}. ${b.count} kez`}
              onClick={() => setOpen(open === b.key ? null : b.key)}
              onMouseEnter={() => setOpen(b.key)}
              onMouseLeave={() => setOpen((o) => (o === b.key ? null : o))}
              className={`relative flex flex-col items-center text-center ${b.count === 0 ? "opacity-30" : ""}`}
            >
              {open === b.key && (
                <span
                  className={`absolute bottom-[calc(100%+6px)] z-20 w-[150px] rounded-lg bg-charcoal px-2 py-1.5 text-left text-[10px] font-normal leading-snug text-white/80 shadow-lg ${
                    i % 4 === 0 ? "left-0" : i % 4 === 3 ? "right-0" : "left-1/2 -translate-x-1/2"
                  }`}
                >
                  <b className="mb-0.5 block text-[11px] text-white">{b.label}</b>
                  {b.desc}
                </span>
              )}
              <span
                className="relative grid h-14 w-14 place-items-center rounded-full text-[22px]"
                style={{
                  border: `3px double ${COLORS[b.key]}`,
                  color: COLORS[b.key],
                  transform: `rotate(${ROT[i % 8]}deg)`,
                  opacity: 0.92,
                }}
              >
                {b.icon}
                <span
                  className="absolute -bottom-1 -right-1 rounded-full px-1.5 text-[11px] font-black leading-[16px] text-white"
                  style={{ background: COLORS[b.key] }}
                >
                  ×{b.count}
                </span>
              </span>
              <span className="mt-1 text-[8.5px] font-bold leading-[1.1]">{b.label}</span>
            </button>
          ) : (
            <div key={i} className="mx-auto h-14 w-14 animate-pulse rounded-full bg-[#8a6a2a]/15" />
          )
        )}
      </div>
    </section>
  );
}
