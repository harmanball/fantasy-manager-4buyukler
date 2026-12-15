"use client";

import { useEffect, useRef, useState } from "react";
import { shareText, getSiteUrl } from "@/lib/share";

export interface ShareInfo {
  storyId: string;
  weekNumber: number;
  kicker: string;
  headline: string; // vurgulu kısımlar *...* içinde
  deck?: string;
}

// Paylaşım bağlantısı: /paylas/gazete sayfası, WhatsApp önizlemesi için meta etiketlerini üretir.
export function buildShareUrl(info: ShareInfo): string {
  const q = new URLSearchParams({
    s: info.storyId,
    n: String(info.weekNumber),
    k: info.kicker.slice(0, 60),
    h: info.headline.slice(0, 140),
  });
  if (info.deck) q.set("d", info.deck.slice(0, 200));
  return `${getSiteUrl()}/paylas/gazete?${q.toString()}`;
}

const WA_PATH =
  "M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 004.74 1.2c5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm5.8 14.1c-.24.68-1.42 1.3-1.96 1.35-.5.05-1.13.07-1.82-.11-.42-.13-.96-.31-1.65-.6-2.9-1.25-4.8-4.17-4.95-4.36-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.78-.36l.56.01c.18.01.42-.07.66.5.24.6.83 2.07.9 2.22.07.15.12.32.02.51-.1.2-.15.32-.29.49l-.44.51c-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.03 1.12 1 2.07 1.31 2.36 1.46.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.29.39-.24.66-.15.27.1 1.7.8 1.99.95.29.15.49.22.56.34.07.12.07.7-.17 1.38z";

function WaIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d={WA_PATH} />
    </svg>
  );
}

// Her gazete alanının altındaki küçük paylaşma ikonu: dokununca menü açılır.
export function ShareMenu({ info }: { info: ShareInfo }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
    };
  }, [open]);

  const plain = info.headline.replace(/\*/g, "");

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Paylaş"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[#25d366] text-white transition-shadow ${
          open ? "shadow-[0_0_0_3px_rgba(37,211,102,.25)]" : ""
        }`}
      >
        <WaIcon size={14} />
      </button>
      {open && (
        <div className="absolute bottom-[34px] right-0 z-20 w-[190px] rounded-[10px] bg-white p-1 shadow-[0_8px_24px_rgba(0,0,0,.25)]">
          <button
            type="button"
            onClick={() => {
              shareText(`${plain}\n${buildShareUrl(info)}`);
              setOpen(false);
            }}
            className="flex w-full items-center gap-2 rounded-md bg-[#e9fbef] px-2.5 py-2 text-left text-[12.5px] font-bold"
          >
            <WaIcon size={16} className="text-[#128c4a]" />
            {"WhatsApp'ta paylaş"}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(buildShareUrl(info));
                setCopied(true);
                setTimeout(() => {
                  setCopied(false);
                  setOpen(false);
                }, 1200);
              } catch {
                window.prompt("Bağlantıyı kopyala:", buildShareUrl(info));
                setOpen(false);
              }
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px]"
          >
            🔗 {copied ? "Kopyalandı" : "Bağlantıyı kopyala"}
          </button>
        </div>
      )}
    </div>
  );
}
