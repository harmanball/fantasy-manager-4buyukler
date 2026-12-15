"use client";

import { Formation, FORMATION_LAYOUT } from "@/lib/teams";
import { Player, Position } from "@/lib/players";
import { JerseyIcon } from "./JerseyIcon";
import { positionLabel } from "@/lib/positionLabels";

export interface SquadSlot {
  id: string;
  position: Position;
  player: Player | null;
}

export function buildSlots(formation: Formation): SquadSlot[] {
  const layout = FORMATION_LAYOUT[formation];
  const slots: SquadSlot[] = [];
  (["FWD", "MID", "DEF", "GK"] as Position[]).forEach((pos) => {
    for (let i = 0; i < layout[pos]; i++) {
      slots.push({ id: `${pos}-${i}`, position: pos, player: null });
    }
  });
  return slots;
}

// Sahadaki her satırın dikey konumu (yüzde, üstten alta: FWD -> MID -> DEF -> GK)
const ROW_Y: Record<Position, number> = {
  FWD: 15,
  MID: 39,
  DEF: 63,
  GK: 87,
};

// Bir satırdaki n oyuncu için eşit aralıklı yatay konumlar (yüzde)
function rowX(count: number): number[] {
  if (count === 1) return [50];
  const margin = 14;
  const span = 100 - margin * 2;
  return Array.from({ length: count }, (_, i) => margin + (span * i) / (count - 1));
}

interface PositionedSlot extends SquadSlot {
  x: number;
  y: number;
}

function layoutSlots(slots: SquadSlot[]): PositionedSlot[] {
  const positioned: PositionedSlot[] = [];
  (["FWD", "MID", "DEF", "GK"] as Position[]).forEach((pos) => {
    const inRow = slots.filter((s) => s.position === pos);
    const xs = rowX(inRow.length);
    inRow.forEach((s, i) => {
      positioned.push({ ...s, x: xs[i], y: ROW_Y[pos] });
    });
  });
  return positioned;
}

// Puana göre parlama rengi: 20+ altın, 9+ yeşil, pozitif nötr, negatif kırmızı.
function glowOf(p: number | undefined): { color: string; shadow: string } {
  if (p === undefined) return { color: "#c9ccd8", shadow: "0 0 6px rgba(255,255,255,.25)" };
  if (p >= 20) return { color: "#ffd76a", shadow: "0 0 22px #ffd76a" };
  if (p >= 9) return { color: "#7dff9a", shadow: "0 0 14px #7dff9a" };
  if (p < 0) return { color: "#ff8a80", shadow: "0 0 10px #ff8a80" };
  return { color: "#c9ccd8", shadow: "0 0 6px rgba(201,204,216,.6)" };
}

// Not: dolu bir slota (avatara ya da puan rozetine) dokunmak AYNI eylemi
// tetikler — onSlotTap(slot) — ve üst bileşen (kadro/takım sayfası) tek,
// birleşik bir pop-up açar. Puan rozeti artık ayrı bir tıklama alanı değil,
// sadece görsel bir gösterge.
export function Pitch({
  slots,
  captainId,
  lastWeekPoints,
  onSlotTap,
}: {
  slots: SquadSlot[];
  captainId: string | null;
  lastWeekPoints?: Record<string, number>;
  onSlotTap: (slot: SquadSlot) => void;
}) {
  const positioned = layoutSlots(slots);

  return (
    <div className="mx-auto w-full max-w-[360px] sm:max-w-[440px]">
      <div
        className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-pitch"
        style={{ background: "radial-gradient(ellipse at 50% 0%, #1a6a48, #0c2f23 75%)" }}
      >
        {/* Saha çizgileri — viewBox konteynerle aynı 3:4 oranında, bu yüzden bozulma olmaz */}
        <svg
          viewBox="0 0 300 400"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.18]"
          aria-hidden="true"
        >
          <rect x="6" y="6" width="288" height="388" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          <line x1="6" y1="200" x2="294" y2="200" stroke="#F5F1E8" strokeWidth="1.5" />
          <circle cx="150" cy="200" r="38" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          <circle cx="150" cy="200" r="2" fill="#F5F1E8" />
          {/* üst kale alanı */}
          <rect x="90" y="6" width="120" height="46" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          <rect x="122" y="6" width="56" height="18" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          <circle cx="150" cy="40" r="2" fill="#F5F1E8" />
          <path d="M 118 52 A 34 34 0 0 0 182 52" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          {/* alt kale alanı */}
          <rect x="90" y="348" width="120" height="46" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          <rect x="122" y="376" width="56" height="18" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          <circle cx="150" cy="360" r="2" fill="#F5F1E8" />
          <path d="M 118 348 A 34 34 0 0 1 182 348" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
        </svg>

        {positioned.map((slot) => (
          <div
            key={slot.id}
            role="button"
            tabIndex={0}
            onClick={() => onSlotTap(slot)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onSlotTap(slot);
            }}
            className="absolute flex -translate-x-1/2 -translate-y-1/2 cursor-pointer flex-col items-center gap-0.5 active:scale-95 transition-transform"
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
            aria-label={
              slot.player
                ? `${slot.player.name}, ${positionLabel(slot.position)} — detay ve düzenle`
                : `Boş ${positionLabel(slot.position)} slotu — oyuncu ekle`
            }
          >
            {slot.player ? (
              <div
                className="relative grid h-[54px] w-[54px] place-items-center rounded-[14px] border-2 border-[#6b4412]"
                style={{
                  background:
                    "linear-gradient(135deg,#fff3b0 0%,#f2c94c 28%,#c8962a 55%,#f7e08a 80%,#b8841f)",
                  boxShadow: "0 0 0 2px #f7e08a, 0 0 0 3px #8a5a1a, 0 3px 8px rgba(0,0,0,.65)",
                }}
              >
                <div
                  className="pointer-events-none absolute inset-0 rounded-[12px]"
                  style={{ background: "linear-gradient(120deg,rgba(255,255,255,.35),transparent 45%)" }}
                />
                <JerseyIcon team={slot.player.team} size={36} />
                {slot.player.id === captainId && (
                  <svg
                    viewBox="0 0 24 24"
                    aria-label="Kaptan"
                    className="absolute -right-4 -top-2 z-10 h-[25px] w-[38px] rotate-12 drop-shadow-[0_1px_2px_rgba(0,0,0,.65)]"
                  >
                    <rect x="2" y="7" width="20" height="10" rx="2" fill="#e53935" stroke="#7a0d0a" strokeWidth="1.6" />
                    <text x="12" y="15" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="900" fontSize="9" fill="#fff">
                      C
                    </text>
                  </svg>
                )}
              </div>
            ) : (
              <div className="flex h-[30px] w-[30px] items-center justify-center rounded-full border-2 border-dashed border-ivory/40 text-ivory/50">
                <span className="text-base leading-none">+</span>
              </div>
            )}
            <span className="max-w-[62px] truncate text-[10.5px] font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,.7)]">
              {slot.player ? slot.player.name.split(" ").pop() : positionLabel(slot.position)}
            </span>
            {slot.player && lastWeekPoints?.[slot.player.id] !== undefined && (
              <div className="h-[6px] w-[56px] overflow-hidden rounded-[3px] bg-white/15" aria-hidden="true">
                <div
                  className="h-full rounded-[3px]"
                  style={{
                    width: `${Math.max(4, Math.min(100, Math.round((Math.abs(lastWeekPoints[slot.player.id]) / 30) * 100)))}%`,
                    background:
                      lastWeekPoints[slot.player.id] < 0
                        ? "#ff8a80"
                        : `linear-gradient(90deg,#1b9e5a,${glowOf(lastWeekPoints[slot.player.id]).color})`,
                  }}
                />
              </div>
            )}
            {slot.player && (
              <span className="flex flex-col items-center gap-0.5">
                {lastWeekPoints?.[slot.player.id] !== undefined && (
                  <span
                    className="-mt-0.5 rounded-full border px-1.5 py-px text-[10.5px] font-black leading-tight"
                    style={{
                      color: glowOf(lastWeekPoints[slot.player.id]).color,
                      borderColor: glowOf(lastWeekPoints[slot.player.id]).color,
                      background: "#0b0b12",
                    }}
                  >
                    {lastWeekPoints[slot.player.id] > 0 ? "+" : ""}
                    {lastWeekPoints[slot.player.id]}
                  </span>
                )}
                <span className="text-[9px] font-bold text-white/70">{slot.player.team}</span>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
