"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "@/lib/useSession";
import { supabase } from "@/lib/supabase";
import { useInstallPrompt } from "@/lib/useInstallPrompt";
import { useNotificationPermission } from "@/lib/useNotificationPermission";
import { ADMIN_EMAILS } from "@/lib/adminConfig";
import { Icon, IconName } from "./Icon";
import { TeamEmblem } from "./TeamEmblem";
import { DEFAULT_EMBLEM, EmblemId } from "@/lib/emblems";
import { NotificationBell } from "./NotificationBell";

// Puanlarım ve Lig Sıralaması hem üst barda hem hamburger menüsünde yer alır.
const NAV_ITEMS: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Ana sayfa", icon: "home" },
  { href: "/guncellemeler", label: "Güncellemeler", icon: "info" },
  { href: "/nasil-oynanir", label: "Nasıl Oynanır?", icon: "info" },
  { href: "/kadro", label: "Kadro", icon: "shirt" },
  { href: "/puanlarim", label: "Puanlarım", icon: "chart" },
  { href: "/siralama", label: "Lig Sıralaması", icon: "trophy" },
  { href: "/lig-gazetesi", label: "Lig Gazetesi", icon: "trophy" },
  { href: "/futbolcu-puanlari", label: "Futbolcu Puanları", icon: "users" },
  { href: "/haftanin-takimi", label: "Haftanın Kadrosu", icon: "star" },
  { href: "/profil", label: "Profil", icon: "user" },
];

// Hex rengin algısal parlaklığı (0-255). Buton yazı rengini seçmek için.
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}
// Beyaz butonun üstünde okunur yazı rengi: Ana renk koyuysa o, değilse Vurgu/siyah.
function readableInk(c1: string, c2: string): string {
  if (luminance(c1) < 150) return c1;
  return luminance(c2) < 150 ? c2 : "#111111";
}
// Şeridin iki ucundaki hız çizgileri (kuyruğu silinen yatay çizgiler) — [merkezden dikey kayma px, uzunluk px]
const SPEED_LINES: [number, number][] = [[-14, 42], [-3, 32], [8, 48]];

function PitchLogo() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 100 100"
      className="shrink-0 rounded-md"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="92" height="92" rx="10" fill="#0F3D2E" />
      <rect x="12" y="12" width="76" height="76" fill="none" stroke="#F5F1E8" strokeWidth="4" />
      <line x1="12" y1="50" x2="88" y2="50" stroke="#F5F1E8" strokeWidth="4" />
      <circle cx="50" cy="50" r="14" fill="none" stroke="#F5F1E8" strokeWidth="4" />
      <circle cx="50" cy="50" r="3" fill="#F5F1E8" />
      <rect x="30" y="12" width="40" height="14" fill="none" stroke="#F5F1E8" strokeWidth="4" />
      <rect x="30" y="74" width="40" height="14" fill="none" stroke="#F5F1E8" strokeWidth="4" />
    </svg>
  );
}

function InstallIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3v12m0 0l-4-4m4 4l4-4M5 17v2a2 2 0 002 2h10a2 2 0 002-2v-2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 8a6 6 0 1112 0c0 4 1.5 5.5 2 6H4c.5-.5 2-2 2-6zM9.5 18a2.5 2.5 0 005 0"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppHeader() {
  const { session } = useSession();
  const router = useRouter();
  const isAdmin = !!session?.user.email && ADMIN_EMAILS.includes(session.user.email);
  const [menuOpen, setMenuOpen] = useState(false);
  const [squadName, setSquadName] = useState<string | null>(null);
  const pathname = usePathname();
  const [myEmblem, setMyEmblem] = useState<EmblemId | null>(null);
  const [teamColors, setTeamColors] = useState<{ c1: string; c2: string }>({ c1: "#123524", c2: "#E8C766" });
  const [approved, setApproved] = useState<boolean | null>(null); // null: bilinmiyor (engelleme yok)
  const [iosInstructionsOpen, setIosInstructionsOpen] = useState(false);
  const { canInstall, promptInstall } = useInstallPrompt();
  const { canPrompt: canAskNotifications, requestPermission } = useNotificationPermission();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!session) {
        setSquadName(null);
        setApproved(null);
        setMyEmblem(null);
        setTeamColors({ c1: "#123524", c2: "#E8C766" });
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("squad_name, username, approved, team_color1, team_color2, emblem")
        .eq("id", session.user.id)
        .maybeSingle();
      if (cancelled) return;
      if (data) {
        setSquadName(data.squad_name || data.username);
        setMyEmblem(((data.emblem as string | null) || DEFAULT_EMBLEM) as EmblemId);
        const hex = /^#[0-9a-fA-F]{6}$/;
        setTeamColors({
          c1: hex.test(data.team_color1 ?? "") ? (data.team_color1 as string) : "#123524",
          c2: hex.test(data.team_color2 ?? "") ? (data.team_color2 as string) : "#E8C766",
        });
        setApproved(typeof data.approved === "boolean" ? data.approved : null);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [session]);

  // Başka bir takımın sayfasındayken (/takim/<id>) şerit o takımın renklerini gösterir;
  // diğer sayfalarda kullanıcının kendi takım renkleri kullanılır.
  const viewedTeamId = (() => {
    const m = pathname?.match(/^\/takim\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  })();
  const [viewedColors, setViewedColors] = useState<{ id: string; c1: string; c2: string } | null>(null);
  useEffect(() => {
    if (!viewedTeamId) {
      setViewedColors(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("profiles")
        .select("team_color1, team_color2")
        .eq("id", viewedTeamId)
        .maybeSingle();
      if (cancelled || !data) return;
      const hex = /^#[0-9a-fA-F]{6}$/;
      setViewedColors({
        id: viewedTeamId,
        c1: hex.test(data.team_color1 ?? "") ? (data.team_color1 as string) : "#123524",
        c2: hex.test(data.team_color2 ?? "") ? (data.team_color2 as string) : "#E8C766",
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [viewedTeamId]);
  const stripColors = viewedTeamId && viewedColors?.id === viewedTeamId ? viewedColors : teamColors;

  // Onay bekleyen kullanıcı: onaylanınca sayfa kendiliğinden açılsın.
  useEffect(() => {
    if (!session || approved !== false) return;
    const uid = session.user.id;
    async function check() {
      const { data } = await supabase.from("profiles").select("approved").eq("id", uid).maybeSingle();
      if (data?.approved === true) window.location.reload();
    }
    const timer = setInterval(check, 20000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [session, approved]);

  async function handleLogout() {
    await supabase.auth.signOut();
    setMenuOpen(false);
    router.push("/giris");
  }

  async function handleInstallClick() {
    setMenuOpen(false);
    const result = await promptInstall();
    if (result === "ios") setIosInstructionsOpen(true);
  }

  async function handleNotificationClick() {
    setMenuOpen(false);
    if (!session) return;
    const granted = await requestPermission(session.user.id);
    if (!granted) {
      alert(
        "Bildirimlere izin verilmedi. Tarayıcı ayarlarından bu site için bildirimleri açabilirsin."
      );
    }
  }

  return (
    <div className="sticky top-0 z-40">
      {session && approved === false && !isAdmin && (
        <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-background px-6 text-center">
          <div className="text-5xl">⏳</div>
          <h1 className="font-display text-2xl font-semibold">Üyeliğin onay bekliyor</h1>
          <p className="max-w-sm text-sm text-charcoal/70">
            Oyuna katılman için yönetici onayı gerekiyor. Onaylandığında bu ekran kendiliğinden kapanır ve oyuna girebilirsin.
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-md border border-charcoal/30 px-4 py-2 text-sm font-semibold"
          >
            Çıkış yap
          </button>
        </div>
      )}
      <header className="relative flex items-center justify-between border-b border-charcoal/10 bg-background px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Menü"
            aria-expanded={menuOpen}
            className="relative flex h-11 w-11 items-center justify-center rounded-md text-charcoal hover:bg-charcoal/5"
          >
            <svg width="26" height="26" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M2 5h16M2 10h16M2 15h16"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <Link href="/" className="flex items-center gap-2">
            <PitchLogo />
            <span className="flex flex-col font-display font-semibold leading-tight">
              <span className="text-[11px] sm:text-lg">Fantasy Manager:</span>
              <span className="text-[11px] sm:text-lg">4 Büyükler</span>
            </span>
          </Link>
        </div>

        <div className="flex items-center gap-2">
          {canInstall && (
            <button
              onClick={handleInstallClick}
              aria-label="Uygulamayı ana ekrana ekle"
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-gold px-3 py-2 text-[11px] font-semibold text-charcoal sm:text-sm"
            >
              <InstallIcon />
              Uyg. Yükle
            </button>
          )}

          {session && <NotificationBell />}

          {session && myEmblem && (
            <Link href="/profil" aria-label="Profil" title="Profil" className="flex shrink-0 items-center">
              <TeamEmblem emblem={myEmblem} color1={teamColors.c1} color2={teamColors.c2} size={34} />
            </Link>
          )}

          {session ? (
            <Link
              href="/kadro"
              title={squadName ? `${squadName} Kadro` : "Kadro"}
              className="min-w-0 max-w-[96px] truncate rounded-full bg-charcoal px-3 py-2 text-[11px] font-medium text-ivory sm:max-w-[220px] sm:px-4 sm:text-sm"
            >
              Kadro
            </Link>
          ) : (
            <Link
              href="/giris"
              className="whitespace-nowrap rounded-full bg-charcoal px-3 py-2 text-[11px] font-medium text-ivory sm:px-4 sm:text-sm"
            >
              Giriş yap
            </Link>
          )}
        </div>
      </header>

      {/* Takım renkli şerit: zemin = Ana renk, üst-alt çizgi + iki uçta simetrik hız çizgileri = Vurgu rengi */}
      <div
        className="relative flex items-center justify-center gap-2 overflow-hidden px-9 py-2"
        style={{
          background: stripColors.c1,
          borderTop: `4px solid ${stripColors.c2}`,
          borderBottom: `4px solid ${stripColors.c2}`,
        }}
      >
        {SPEED_LINES.map(([dy, w]) => (
          <span
            key={`l${dy}`}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 h-[5px]"
            style={{ top: `calc(50% + ${dy}px)`, width: w, background: `linear-gradient(90deg, ${stripColors.c2}, ${stripColors.c2}00)` }}
          />
        ))}
        {SPEED_LINES.map(([dy, w]) => (
          <span
            key={`r${dy}`}
            aria-hidden="true"
            className="pointer-events-none absolute right-0 h-[5px]"
            style={{ top: `calc(50% + ${dy}px)`, width: w, background: `linear-gradient(270deg, ${stripColors.c2}, ${stripColors.c2}00)` }}
          />
        ))}
        <Link
          href="/puanlarim"
          className="relative whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold border-b-[3px] active:translate-y-[2px] active:border-b-[1px]"
          style={{ color: readableInk(stripColors.c1, stripColors.c2), borderBottomColor: stripColors.c2 }}
        >
          Puanlarım
        </Link>
        <Link
          href="/siralama"
          className="relative whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold border-b-[3px] active:translate-y-[2px] active:border-b-[1px]"
          style={{ color: readableInk(stripColors.c1, stripColors.c2), borderBottomColor: stripColors.c2 }}
        >
          Lig Sıralaması
        </Link>
        <Link
          href="/lig-gazetesi"
          className="relative whitespace-nowrap rounded-lg border-b-[3px] border-[#8f1414] bg-gradient-to-b from-[#ef4444] to-[#c81e1e] px-2.5 py-1.5 text-xs font-bold text-white active:translate-y-[2px] active:border-b-[1px]"
        >
          Lig Gazetesi
        </Link>
      </div>

      {menuOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-charcoal/20"
            onClick={() => setMenuOpen(false)}
          />
          <nav className="absolute left-0 top-full z-50 w-56 overflow-hidden rounded-b-xl border border-t-0 border-charcoal/10 bg-white shadow-lg">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-charcoal/5"
              >
                <Icon name={item.icon} size={16} className="shrink-0 text-pitch" />
                {item.label}
                {item.href === "/guncellemeler" && (
                  <span
                    className="ml-auto h-2 w-2 shrink-0 rounded-full bg-red-500"
                    aria-hidden="true"
                  />
                )}
              </Link>
            ))}
            {isAdmin && (
              <Link
                href="/admin"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-3 border-t border-charcoal/10 px-4 py-2.5 text-sm text-foreground hover:bg-charcoal/5"
              >
                <Icon name="info" size={16} className="shrink-0 text-pitch" />
                Admin
              </Link>
            )}
            {canInstall && (
              <button
                onClick={handleInstallClick}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-foreground hover:bg-charcoal/5"
              >
                <InstallIcon />
                Uygulama Yükle
              </button>
            )}
            {session && canAskNotifications && (
              <button
                onClick={handleNotificationClick}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-foreground hover:bg-charcoal/5"
              >
                <BellIcon />
                Bildirimleri Aç
              </button>
            )}
            {session && (
              <button
                onClick={handleLogout}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-charcoal/5"
              >
                <Icon name="logout" size={16} className="shrink-0" />
                Çıkış
              </button>
            )}
          </nav>
        </>
      )}

      {iosInstructionsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/50"
          onClick={() => setIosInstructionsOpen(false)}
        >
          <div
            className="mx-4 max-w-xs rounded-2xl bg-background px-6 py-6 text-center shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="font-display text-base font-semibold">
              Ana ekrana ekle
            </p>
            <ol className="mt-3 flex flex-col gap-2 text-left text-sm text-foreground/70">
              <li>
                1. Alttaki paylaşım simgesine{" "}
                <span aria-hidden="true">⬆️</span> dokun
              </li>
              <li>2. &quot;Ana Ekrana Ekle&quot; seçeneğini seç</li>
              <li>3. Sağ üstteki &quot;Ekle&quot;ye dokun</li>
            </ol>
            <button
              onClick={() => setIosInstructionsOpen(false)}
              className="mt-5 w-full rounded-lg bg-pitch py-2.5 text-sm font-medium text-ivory"
            >
              Anladım
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
