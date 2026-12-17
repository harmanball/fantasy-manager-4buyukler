"use client";

import { useEffect, useState } from "react";
import { fetchTrophies } from "./kupaMuzesi";

// Takım → kazandığı sezon kupası sayısı (yarı sezon + genel sezon). Oturum boyunca bir kez çekilir.
let cache: Promise<Map<string, number>> | null = null;

function load(): Promise<Map<string, number>> {
  if (!cache) {
    cache = fetchTrophies()
      .then((ts) => {
        const m = new Map<string, number>();
        for (const t of ts) {
          if (t.done && t.champion) m.set(t.champion.userId, (m.get(t.champion.userId) ?? 0) + 1);
        }
        return m;
      })
      .catch(() => {
        cache = null;
        return new Map<string, number>();
      });
  }
  return cache;
}

export function useChampionStars(): Map<string, number> {
  const [m, setM] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let cancelled = false;
    load().then((r) => !cancelled && setM(r));
    return () => {
      cancelled = true;
    };
  }, []);
  return m;
}
