"use client";

import { useEffect, useState } from "react";
import { fetchVitrin, type VitrinBadge } from "@/lib/takimVitrin";

// Takım sayfasındaki başarı vitrini: altın rozet ızgarası (×adet).
export function TakimVitrin({ userId }: { userId: string }) {
  const [badges, setBadges] = useState<VitrinBadge[] | null>(null);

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
    <section className="rounded-xl bg-gradient-to-br from-[#0f3d2e] to-[#0a2a20] p-3">
      <p className="mb-2 text-[10px] font-extrabold tracking-[0.14em] text-gold">VİTRİN</p>
      <div className="grid grid-cols-4 gap-2">
        {(badges ?? Array.from({ length: 8 }, () => null)).map((b, i) =>
          b ? (
            <div
              key={b.key}
              title={b.desc}
              className={`rounded-xl border-2 border-[#8a5a1a] bg-gradient-to-br from-[#f7e08a] to-[#c99a22] px-0.5 py-2 text-center text-[#3a2605] shadow-[0_2px_6px_rgba(0,0,0,.4)] ${
                b.count === 0 ? "opacity-45 grayscale" : ""
              }`}
            >
              <span className="block text-2xl leading-tight">{b.icon}</span>
              <b className="block font-serif text-base font-black leading-tight">×{b.count}</b>
              <span className="block text-[8.5px] font-bold leading-[1.1]">{b.label}</span>
            </div>
          ) : (
            <div key={i} className="h-[74px] animate-pulse rounded-xl bg-white/10" />
          )
        )}
      </div>
    </section>
  );
}
