"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Formation, TEAM_LIMIT, SQUAD_SIZE } from "@/lib/teams";
import { fetchPlayers, Player, Position } from "@/lib/players";
import {
  fetchOpenGameweek,
  fetchUserSquad,
  fetchPreviousWeekSquad,
  saveSquad,
  buildSquadFromPicks,
  OpenGameweek,
} from "@/lib/squad";
import { fetchPlayerPointsMap, fetchUserLastWeekPlayerPoints } from "@/lib/playerPoints";
import { fetchGameweekResult, fetchUserWeeklySeries, WeeklyPoint } from "@/lib/gameweekResult";
import { fetchMaxPossibleScore, fetchWeeklyMaxSeries } from "@/lib/maxScore";
import { PerformanceChart } from "@/components/PerformanceChart";
import { fetchUserOverallRank, fetchUserGameweekRank } from "@/lib/leaderboard";
import { useSession } from "@/lib/useSession";
import { supabase } from "@/lib/supabase";
import { AppHeader } from "@/components/AppHeader";
import { FormationPicker } from "@/components/FormationPicker";
import { Pitch, SquadSlot, buildSlots } from "@/components/Pitch";
import { StatCards } from "@/components/StatCards";
import { PlayerSheet } from "@/components/PlayerSheet";
import { PlayerPointsModal } from "@/components/PlayerPointsModal";
import { CaptainPickerSheet } from "@/components/CaptainPickerSheet";
import { Skeleton } from "@/components/Skeleton";
import { shareText, getSiteUrl } from "@/lib/share";
import { fetchIsTransferWindowOpen, fetchOpenGameweekDeadline } from "@/lib/transferWindow";
import { WeeklyFixtures } from "@/components/WeeklyFixtures";
import { fetchUpcomingFixtures } from "@/lib/fixtures";
import { dedupeFixtures, fetchUserPredictions } from "@/lib/predictions";
import { UpdateNotesModal } from "@/components/UpdateNotesModal";
import { TeamEmblem } from "@/components/TeamEmblem";
import { GazeteBanner } from "@/components/GazeteBanner";
import { EmblemId, DEFAULT_EMBLEM, DEFAULT_COLOR1, DEFAULT_COLOR2 } from "@/lib/emblems";

// Gerçek deadline'ı ("4 Eylül Cuma 17:00" gibi) okunaklı Türkçe metne
// çevirir. Artık kendi başına bir tarih HESAPLAMIYOR — sadece
// lib/transferWindow.ts'den gelen, veritabanındaki gerçek deadline'ı
// biçimlendiriyor. Eskiden burada "her zaman bir sonraki Cuma 00:00"
// varsayan, gerçek deadline'dan bağımsız bir hesaplama vardı — bu, DB'deki
// deadline ne olursa olsun ekranda hep yanlış bir saat göstermesine
// sebep oluyordu.
function formatDeadline(deadline: Date): string {
  const dateStr = deadline.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
  });
  const timeStr = deadline.toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dateStr} ${timeStr}`;
}

const TEAM_NAMES: Record<string, string> = {
  GS: "Galatasaray",
  FB: "Fenerbahçe",
  BJK: "Beşiktaş",
  TS: "Trabzonspor",
};

export default function KadroPage() {
  const { session, loading: sessionLoading } = useSession();
  const router = useRouter();

  const [players, setPlayers] = useState<Player[]>([]);
  const [playersLoading, setPlayersLoading] = useState(true);
  const [pointsMap, setPointsMap] = useState<Record<string, number>>({});
  const [lastWeekPoints, setLastWeekPoints] = useState<Record<string, number>>({});
  const [lastWeekName, setLastWeekName] = useState<string | null>(null);
  const [lastWeekGameweekId, setLastWeekGameweekId] = useState<number | null>(null);
  const [lastWeekTotal, setLastWeekTotal] = useState<number | null>(null);
  const [weekMaxScore, setWeekMaxScore] = useState<number | null>(null);
  const [weeklySeries, setWeeklySeries] = useState<WeeklyPoint[]>([]);
  const [maxByWeek, setMaxByWeek] = useState<Record<number, number> | undefined>(undefined);
  const [overallRank, setOverallRank] = useState<number | null>(null);
  const [squadName, setSquadName] = useState<string | null>(null);
  const [emblem, setEmblem] = useState<EmblemId>(DEFAULT_EMBLEM);
  const [slogan, setSlogan] = useState<string | null>(null);
  const [editingSlogan, setEditingSlogan] = useState(false);
  const [sloganDraft, setSloganDraft] = useState("");
  const [sloganSaving, setSloganSaving] = useState(false);
  const [sloganError, setSloganError] = useState<string | null>(null);
  const [teamColor1, setTeamColor1] = useState(DEFAULT_COLOR1);
  const [teamColor2, setTeamColor2] = useState(DEFAULT_COLOR2);
  const [overallTotal, setOverallTotal] = useState<number | null>(null);
  const [weeklyRank, setWeeklyRank] = useState<number | null>(null);
  const [gameweek, setGameweek] = useState<OpenGameweek | null>(null);
  const [gameweekLoading, setGameweekLoading] = useState(true);

  const [formation, setFormation] = useState<Formation>("4-3-3");
  const [slots, setSlots] = useState<SquadSlot[]>(() => buildSlots("4-3-3"));
  const [captainId, setCaptainId] = useState<string | null>(null);
  const [pickerPosition, setPickerPosition] = useState<Position | null>(null);
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null);
  const [modalPlayer, setModalPlayer] = useState<Player | null>(null);
  const [captainPickerOpen, setCaptainPickerOpen] = useState(false);
  const [windowOpen, setWindowOpen] = useState<boolean | null>(null);
  const [windowDeadline, setWindowDeadline] = useState<Date | null>(null);
  const showEditor = windowOpen === true;

  // Bu hafta için hiç kayıtlı seçim yoksa (yeni açılan hafta) ve önceki
  // haftanın kadrosu başlangıç noktası olarak gösterildiyse true olur —
  // sadece ekranda bir bilgi notu göstermek için, kaydetme davranışını
  // etkilemez (KAYDET her zaman mevcut haftaya yazar).
  const [carriedOverFromPrevWeek, setCarriedOverFromPrevWeek] = useState(false);

  useEffect(() => {
    fetchIsTransferWindowOpen().then(setWindowOpen);
    fetchOpenGameweekDeadline().then(setWindowDeadline);
  }, []);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [squadLoaded, setSquadLoaded] = useState(false);

  useEffect(() => {
    if (!sessionLoading && !session) {
      router.push("/giris");
    }
  }, [sessionLoading, session, router]);

  useEffect(() => {
    fetchPlayers().then((p) => {
      setPlayers(p);
      setPlayersLoading(false);
    });
    fetchOpenGameweek().then((gw) => {
      setGameweek(gw);
      setGameweekLoading(false);
    });
    fetchPlayerPointsMap().then(setPointsMap);
  }, []);

  // Kadro sahasındaki rozetler artık kişiye özel: kaptan ve Maçın Yıldızı
  // çarpanlarını benim seçimlerime göre hesaba katıyor — bu yüzden session
  // hazır olmadan çekilemez (fetchPlayerPointsMap ile pointsMap kişiden
  // bağımsız olduğu için o hâlâ yukarıdaki effect'te kalıyor).
  useEffect(() => {
    if (!session) return;
    fetchUserLastWeekPlayerPoints(session.user.id).then(
      ({ gameweekId, gameweekName, map }) => {
        setLastWeekGameweekId(gameweekId);
        setLastWeekName(gameweekName);
        setLastWeekPoints(map);
      }
    );
  }, [session]);

  // Kullanıcının son bitmiş haftadaki gerçek (çarpanlı) toplam puanı
  useEffect(() => {
    if (!session || !lastWeekGameweekId) return;
    fetchGameweekResult(session.user.id, lastWeekGameweekId).then(({ total }) => {
      setLastWeekTotal(total);
    });
  }, [session, lastWeekGameweekId]);

  // Haftalık form grafiği: kendi puanların + her haftanın alınabilecek en yüksek puanı
  useEffect(() => {
    if (!session) return;
    fetchUserWeeklySeries(session.user.id).then(setWeeklySeries);
  }, [session]);
  useEffect(() => {
    if (weeklySeries.length === 0) return;
    fetchWeeklyMaxSeries(weeklySeries.map((w) => w.weekNumber)).then(setMaxByWeek);
  }, [weeklySeries]);

  // O haftada alınabilecek en yüksek puan (en iyi 11 + kaptan çarpanı)
  useEffect(() => {
    if (!lastWeekGameweekId) return;
    fetchMaxPossibleScore(lastWeekGameweekId).then(setWeekMaxScore);
  }, [lastWeekGameweekId]);

  // Genel lig sıralaman ve genel toplam puanın
  useEffect(() => {
    if (!session) return;
    fetchUserOverallRank(session.user.id).then((r) => {
      if (r) {
        setOverallRank(r.rank);
        setOverallTotal(r.total);
      }
    });
  }, [session]);

  async function saveSlogan() {
    if (!session) return;
    setSloganSaving(true);
    setSloganError(null);
    const value = sloganDraft.trim() || null;
    const { error } = await supabase.from("profiles").update({ slogan: value }).eq("id", session.user.id);
    setSloganSaving(false);
    if (error) {
      setSloganError(`Hata: ${error.message}`);
      return;
    }
    setSlogan(value);
    setEditingSlogan(false);
  }

  // Takım adı, amblemi, sloganı ve renkleri (profil)
  useEffect(() => {
    if (!session) return;
    supabase
      .from("profiles")
      .select("squad_name, username, emblem, slogan, team_color1, team_color2")
      .eq("id", session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setSquadName(data.squad_name || data.username);
          setEmblem((data.emblem as EmblemId) || DEFAULT_EMBLEM);
          setSlogan(data.slogan || null);
          setTeamColor1(data.team_color1 || DEFAULT_COLOR1);
          setTeamColor2(data.team_color2 || DEFAULT_COLOR2);
        }
      });
  }, [session]);

  // Bu haftaki lig sıralaman
  useEffect(() => {
    if (!session || !lastWeekGameweekId) return;
    fetchUserGameweekRank(session.user.id, lastWeekGameweekId).then((r) => {
      if (r) setWeeklyRank(r.rank);
    });
  }, [session, lastWeekGameweekId]);

  // Kaydedilmiş kadroyu bir kez geri yükle (oyuncular ve hafta bilgisi
  // hazır olunca). Bu hafta için hiç kayıtlı seçim yoksa — yani hafta
  // yeni açılmış ve kullanıcı henüz hiç kaydetmemişse — önceki haftanın
  // kadrosunu başlangıç noktası olarak gösteriyoruz. Bu SADECE ekranı
  // doldurur; "KADROMU KAYDET"e basılmadan veritabanına hiçbir şey
  // yazılmaz, yani kullanıcı dilediği gibi değiştirip öyle kaydedebilir.
  useEffect(() => {
    if (playersLoading || gameweekLoading || squadLoaded || !session) return;

    async function loadSavedSquad() {
      if (!gameweek) {
        setSquadLoaded(true);
        return;
      }
      const saved = await fetchUserSquad(session!.user.id, gameweek.id);
      let result = buildSquadFromPicks(saved, players);
      let fromPrevWeek = false;

      if (!result) {
        const prevPicks = await fetchPreviousWeekSquad(
          session!.user.id,
          gameweek.week_number
        );
        result = buildSquadFromPicks(prevPicks, players);
        fromPrevWeek = result !== null;
      }

      if (result) {
        setFormation(result.formation);
        setSlots(result.slots);
        setCaptainId(result.captainId);
      }
      setCarriedOverFromPrevWeek(fromPrevWeek);
      setSquadLoaded(true);
    }

    loadSavedSquad();
  }, [playersLoading, gameweekLoading, squadLoaded, session, gameweek, players]);

  // Kadrondaki tüm oyuncuları ve kaptanı kaldırır (diziliş aynı kalır) —
  // hem ekrandaki durumu hem veritabanındaki kaydedilmiş kadroyu siler,
  // bu yüzden sayfa yenilense bile eski kadro geri gelmez.
  async function handleReset() {
    setResetConfirmOpen(false);
    if (session && gameweek) {
      await supabase
        .from("user_picks")
        .delete()
        .eq("user_id", session.user.id)
        .eq("gameweek_id", gameweek.id);
    }
    setSlots(buildSlots(formation));
    setCaptainId(null);
    setCarriedOverFromPrevWeek(false);
    setSaveMessage("Kadron sıfırlandı ✓");
  }

  function changeFormation(f: Formation) {
    const newSlots = buildSlots(f);
    const existing = slots.filter((s) => s.player);
    for (const pos of ["GK", "DEF", "MID", "FWD"] as Position[]) {
      const ps = existing.filter((s) => s.position === pos);
      const targets = newSlots.filter((s) => s.position === pos);
      ps.forEach((p, i) => {
        if (targets[i]) targets[i].player = p.player;
      });
    }
    setFormation(f);
    setSlots(newSlots);
  }

  // Dolu bir slota (avatar ya da puan rozeti — ikisi de aynı alan) dokunmak
  // birleşik puan detayı + kaptan/çıkarma penceresini açar. Boş slot ise
  // oyuncu ekleme panelini açar. Transfer penceresi kapalıyken (showEditor
  // false) sadece görüntüleme yapılır, değişiklik yaptırılmaz.
  function handleSlotTap(slot: SquadSlot) {
    if (!showEditor) {
      if (slot.player) setModalPlayer(slot.player);
      return;
    }
    if (slot.player) {
      setModalPlayer(slot.player);
      setActiveSlotId(slot.id);
    } else {
      setActiveSlotId(slot.id);
      setPickerPosition(slot.position);
    }
  }

  function assignPlayer(p: Player) {
    setSlots((prev) =>
      prev.map((s) => (s.id === activeSlotId ? { ...s, player: p } : s))
    );
    setPickerPosition(null);
    setActiveSlotId(null);
  }

  function removeFromSlot() {
    if (!activeSlotId) return;
    setSlots((prev) =>
      prev.map((s) => (s.id === activeSlotId ? { ...s, player: null } : s))
    );
    if (modalPlayer?.id === captainId) setCaptainId(null);
    setModalPlayer(null);
    setActiveSlotId(null);
  }

  const teamCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of slots) {
      if (s.player) counts[s.player.team] = (counts[s.player.team] ?? 0) + 1;
    }
    return counts;
  }, [slots]);

  const usedPlayerIds = useMemo(
    () => slots.filter((s) => s.player).map((s) => s.player!.id),
    [slots]
  );

  const squadPlayers = useMemo(
    () => slots.filter((s) => s.player).map((s) => s.player!),
    [slots]
  );

  const filledCount = slots.filter((s) => s.player).length;
  const captainName =
    slots.find((s) => s.player?.id === captainId)?.player?.name ?? null;

  const overLimit = Object.values(teamCounts).some((c) => c > TEAM_LIMIT);

  // 4 büyüklerin bu haftaki maçlarından tahmini girilmemiş olanların adları.
  async function missingPredictionNames(userId: string): Promise<string[]> {
    const fixtures = dedupeFixtures(await fetchUpcomingFixtures());
    if (fixtures.length === 0) return [];
    const preds = await fetchUserPredictions(userId, fixtures[0].gameweekId);
    return fixtures
      .filter((f) => !preds[f.team])
      .map((f) => (f.isHome ? `${TEAM_NAMES[f.team]} - ${f.opponent}` : `${f.opponent} - ${TEAM_NAMES[f.team]}`));
  }

  async function handleSave() {
    if (!session || !gameweek || saving) return;
    setSaveMessage(null);

    if (filledCount < SQUAD_SIZE) {
      setSaveMessage(`Uyarı: Kadronu tamamla (${filledCount}/${SQUAD_SIZE} oyuncu seçili).`);
      return;
    }
    if (overLimit) {
      setSaveMessage(`Uyarı: Aynı takımdan en fazla ${TEAM_LIMIT} oyuncu seçebilirsin.`);
      return;
    }
    if (!captainId) {
      setSaveMessage("Uyarı: Kaptan seçiniz.");
      return;
    }

    setSaving(true);
    // Tahmin kutuları yazıldıktan ~0,6 sn sonra otomatik kaydedilir; bu yüzden
    // eksik görünürse kısa bir süre bekleyip bir kez daha kontrol ediyoruz.
    let missing: string[] = [];
    try {
      missing = await missingPredictionNames(session.user.id);
      if (missing.length > 0) {
        await new Promise((r) => setTimeout(r, 900));
        missing = await missingPredictionNames(session.user.id);
      }
    } catch {
      missing = [];
    }
    if (missing.length > 0) {
      setSaving(false);
      setSaveMessage(
        `Uyarı: Tahmin yapmadan kadro kaydedilemez. Şu maçlara skor tahmini gir: ${missing.join(", ")}.`
      );
      return;
    }

    const picks = slots
      .filter((s) => s.player)
      .map((s) => ({
        playerId: s.player!.id,
        isCaptain: s.player!.id === captainId,
      }));
    const { error } = await saveSquad({
      userId: session.user.id,
      gameweekId: gameweek.id,
      picks,
    });
    setSaving(false);
    if (!error) setCarriedOverFromPrevWeek(false);
    setSaveMessage(error ? `Hata: ${error}` : "Kadron kaydedildi ✓");
  }

  if (sessionLoading || !session) {
    return (
      <>
        <AppHeader />
        <main className="mx-auto flex min-h-[calc(100dvh-57px)] max-w-3xl items-center justify-center px-3 py-4">
          <p className="rounded-xl bg-background px-6 py-4 text-sm text-foreground/50">
            Yükleniyor…
          </p>
        </main>
      </>
    );
  }

  return (
    <>
      <AppHeader />
      <UpdateNotesModal />
      <main className="mx-auto max-w-3xl px-3 py-4 sm:px-6 sm:py-6">
      <div className="flex flex-col gap-4 rounded-xl bg-background p-4 sm:p-6">

      {squadName && (
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={() => router.push("/profil")}
            aria-label="Profil sayfasına git"
            title="Profil"
            className="rounded-full transition-transform hover:scale-105 active:scale-95"
          >
            <TeamEmblem emblem={emblem} color1={teamColor1} color2={teamColor2} size={56} />
          </button>
          <h2 className="text-center font-display text-2xl font-bold text-charcoal sm:text-3xl">
            {squadName} Takım Kadro
          </h2>
          {editingSlogan ? (
            <div className="flex w-full max-w-sm flex-col items-center gap-1.5">
              <input
                type="text"
                value={sloganDraft}
                onChange={(e) => setSloganDraft(e.target.value)}
                maxLength={75}
                autoFocus
                placeholder="Kısa bir slogan yaz"
                className="h-9 w-full rounded-lg border border-charcoal/15 px-3 text-center text-sm outline-none focus:border-pitch"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={saveSlogan}
                  disabled={sloganSaving}
                  className="rounded-full bg-pitch px-3.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                >
                  {sloganSaving ? "Kaydediliyor…" : "Kaydet"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSlogan(false);
                    setSloganError(null);
                  }}
                  disabled={sloganSaving}
                  className="rounded-full border border-charcoal/20 px-3.5 py-1 text-[11px] font-medium text-foreground/70"
                >
                  Vazgeç
                </button>
              </div>
              {sloganError && <p className="text-[11px] text-red-600">{sloganError}</p>}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              {slogan && <p className="text-center text-xs italic text-foreground/60">{slogan}</p>}
              <button
                type="button"
                onClick={() => {
                  setSloganDraft(slogan ?? "");
                  setSloganError(null);
                  setEditingSlogan(true);
                }}
                className="rounded-full border border-gold/50 px-2.5 py-0.5 text-[10.5px] font-medium text-gold hover:bg-gold/10"
              >
                {slogan ? "Güncelle" : "Slogan ekle"}
              </button>
            </div>
          )}
        </div>
      )}

      {(overallRank !== null || lastWeekTotal !== null) && (
        <div className="flex flex-col divide-y divide-gold/25 rounded-lg border border-gold/40 bg-gold/10 px-4 py-1">
          <div className="flex items-center justify-between py-2 text-sm">
            <span className="text-foreground/60">Genel Lig Sıralaman:</span>
            <span className="font-display font-semibold text-charcoal">
              {overallRank !== null ? `#${overallRank}` : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 text-sm">
            <span className="text-foreground/60">Bu Haftaki Lig Sıralaman:</span>
            <span className="font-display font-semibold text-charcoal">
              {weeklyRank !== null ? `#${weeklyRank}` : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 text-sm">
            <span className="text-foreground/60">Genel Toplam Puanın:</span>
            <span className="font-display font-semibold text-charcoal">
              {overallTotal ?? "—"}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 text-sm">
            <span className="text-foreground/60">Bu Haftaki Toplam Puanın:</span>
            <span className="font-display font-semibold text-charcoal">
              {lastWeekTotal ?? "—"}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 text-sm">
            <span className="text-foreground/60">Bu Hafta Alınabilecek En Yüksek Puan:</span>
            <span className="font-display font-semibold text-charcoal">
              {weekMaxScore ?? "—"}
            </span>
          </div>
        </div>
      )}

      {weeklySeries.length >= 2 && <PerformanceChart data={weeklySeries} maxByWeek={maxByWeek} userId={session?.user.id} />}

      <GazeteBanner />

      {!gameweek && !playersLoading && (
        <p className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-charcoal">
          Henüz açık bir hafta yok — kadro kaydı yakında açılacak.
        </p>
      )}

      {squadLoaded && carriedOverFromPrevWeek && filledCount > 0 && (
        <p className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-charcoal">
          Bu, önceki haftaki kadron — henüz bu hafta için kaydetmedin.
          Dilersen değiştir, dilersen aynen bırakıp kaydet.
        </p>
      )}

      {squadLoaded && windowOpen !== null && !showEditor && (
        <div className="relative overflow-hidden rounded-lg bg-pitch px-5 py-7 text-center">
          <svg
            viewBox="0 0 300 160"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.15]"
            aria-hidden="true"
          >
            <circle cx="150" cy="80" r="40" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          </svg>
          <div className="relative">
            <div className="mx-auto flex h-[34px] w-[34px] items-center justify-center rounded-full bg-red-500/25">
              <svg width="20" height="20" viewBox="0 0 24 24" className="text-red-300" aria-hidden="true">
                <path
                  d="M6 6 L18 18 M18 6 L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <p className="mt-2 font-display text-base font-semibold text-ivory sm:text-lg">
              Transfer penceresi kapalı
            </p>
            <p className="mx-auto mt-1.5 max-w-[260px] text-xs leading-relaxed text-red-300">
              Bu hafta için kadro güncelleme ve transfer zamanı kapalı. Kadro
              değişiklikleri yalnızca Salı, Çarşamba ve Perşembe günleri
              yapılabilir.
            </p>
          </div>
        </div>
      )}

      {squadLoaded && showEditor && filledCount === 0 && (
        <div className="relative overflow-hidden rounded-lg bg-pitch px-5 py-7 text-center">
          <svg
            viewBox="0 0 300 160"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.15]"
            aria-hidden="true"
          >
            <circle cx="150" cy="80" r="40" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          </svg>
          <div className="relative">
            <svg width="34" height="34" viewBox="0 0 24 24" className="mx-auto text-gold" aria-hidden="true">
              <path
                d="M8 3 L12 5 L16 3 L20 6 L18 9 L16 8 L16 20 L8 20 L8 8 L6 9 L4 6 Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <p className="mt-2 font-display text-base font-semibold text-ivory sm:text-lg">
              Henüz kadron boş
            </p>
            <p className="mx-auto mt-1.5 max-w-[220px] text-xs leading-relaxed text-ivory/65">
              11 oyuncunu seç, kaptanını belirle, ilk haftana hazırlan.
            </p>
          </div>
        </div>
      )}

      {squadLoaded && showEditor && filledCount > 0 && (
        <div className="relative overflow-hidden rounded-lg bg-pitch px-5 py-7 text-center">
          <svg
            viewBox="0 0 300 160"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.15]"
            aria-hidden="true"
          >
            <circle cx="150" cy="80" r="40" fill="none" stroke="#F5F1E8" strokeWidth="1.5" />
          </svg>
          <div className="relative">
            <div className="mx-auto flex h-[34px] w-[34px] items-center justify-center rounded-full bg-green-500/25">
              <svg width="20" height="20" viewBox="0 0 24 24" className="text-green-300" aria-hidden="true">
                <path
                  d="M5 13 L10 18 L19 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <p className="mt-2 font-display text-base font-semibold text-ivory sm:text-lg">
              {gameweek
                ? `${gameweek.name || `${gameweek.week_number}. Hafta`} Transfer Penceresi Açık`
                : "Transfer penceresi açık"}
            </p>
            <p className="mx-auto mt-1.5 max-w-[240px] text-xs leading-relaxed text-green-300">
              {windowDeadline ? (
                <>
                  Transfer penceresi{" "}
                  <span className="text-sm font-bold">
                    {formatDeadline(windowDeadline)}
                  </span>
                  &apos;da kapanacak. Kaydetmeyi unutma!
                </>
              ) : (
                "Kaydetmeyi unutma!"
              )}
            </p>
          </div>
        </div>
      )}

      <WeeklyFixtures userId={session.user.id} locked={windowOpen !== true} />

      <FormationPicker value={formation} onChange={showEditor ? changeFormation : () => {}} />

      {lastWeekName && (
        <p className="text-center text-[11px] text-foreground/50">
          Oyuncu rozetlerindeki puanlar son hafta ({lastWeekName}) sonuçlarını gösterir
        </p>
      )}

      {playersLoading || !squadLoaded ? (
        <Skeleton className="mx-auto aspect-[3/4] w-full max-w-[360px] sm:max-w-[440px]" />
      ) : (
        <Pitch
          slots={slots}
          captainId={captainId}
          lastWeekPoints={lastWeekPoints}
          onSlotTap={handleSlotTap}
        />
      )}

      <StatCards
        filledCount={filledCount}
        totalSlots={SQUAD_SIZE}
        captainName={captainName}
        onCaptainClick={showEditor ? () => setCaptainPickerOpen(true) : undefined}
      />

      {showEditor && (
        <button
          disabled={saving || !gameweek}
          onClick={handleSave}
          className="rounded-lg bg-pitch py-3 text-sm font-medium text-ivory disabled:cursor-not-allowed disabled:opacity-30"
        >
          {saving ? "Kaydediliyor…" : "KADROMU KAYDET"}
        </button>
      )}

      {showEditor && (
        <button
          onClick={() => setResetConfirmOpen(true)}
          className="rounded-lg border-2 border-red-600 py-3 text-sm font-medium text-red-600"
        >
          KADROYU SIFIRLA
        </button>
      )}

      {lastWeekTotal !== null && (
        <button
          onClick={() =>
            shareText(
              `Fantasy Manager: 4 Büyükler'de ${lastWeekName ?? "bu hafta"} ${lastWeekTotal} puan aldım! ${getSiteUrl()}`
            )
          }
          className="rounded-lg border border-charcoal/15 py-2.5 text-sm font-medium text-foreground hover:bg-charcoal/5"
        >
          Sonucunu paylaş
        </button>
      )}

      {resetConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/50"
          onClick={() => setResetConfirmOpen(false)}
        >
          <div
            className="mx-4 rounded-2xl bg-background px-6 py-8 text-center shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="font-display text-lg font-semibold">Emin misin?</p>
            <p className="mt-2 max-w-[260px] text-sm text-foreground/60">
              Kadrondaki tüm oyuncular ve kaptan seçimin kalıcı olarak
              silinecek — bu işlem geri alınamaz.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setResetConfirmOpen(false)}
                className="flex-1 rounded-lg border border-charcoal/15 py-2.5 text-sm font-medium text-foreground"
              >
                Vazgeç
              </button>
              <button
                onClick={handleReset}
                className="flex-1 rounded-lg bg-red-600 py-2.5 text-sm font-medium text-white"
              >
                Evet, Sıfırla
              </button>
            </div>
          </div>
        </div>
      )}

      {saveMessage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/50"
          onClick={() => setSaveMessage(null)}
        >
          <div
            className="mx-4 rounded-2xl bg-background px-6 py-8 text-center shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            {saveMessage.startsWith("Uyarı: ") ? (
              <>
                <p className="font-display text-lg font-semibold text-red-600">Uyarı</p>
                <p className="mt-2 max-w-[280px] text-sm text-foreground/80">
                  {saveMessage.slice("Uyarı: ".length)}
                </p>
              </>
            ) : (
              <p
                className={`font-display text-lg font-semibold ${
                  saveMessage.startsWith("Hata") ? "text-red-600" : "text-pitch"
                }`}
              >
                {saveMessage}
              </p>
            )}
            <button
              onClick={() => setSaveMessage(null)}
              className="mt-4 rounded-lg bg-pitch px-6 py-2 text-sm font-medium text-ivory"
            >
              Tamam
            </button>
          </div>
        </div>
      )}

      {pickerPosition && (
        <PlayerSheet
          position={pickerPosition}
          players={players}
          teamCounts={teamCounts}
          excludeIds={usedPlayerIds}
          pointsMap={pointsMap}
          onPick={assignPlayer}
          onClose={() => {
            setPickerPosition(null);
            setActiveSlotId(null);
          }}
        />
      )}

      {modalPlayer && (
        <PlayerPointsModal
          player={modalPlayer}
          gameweekId={lastWeekGameweekId}
          totalPoints={pointsMap[modalPlayer.id] ?? 0}
          isCaptain={modalPlayer.id === captainId}
          onMakeCaptain={
            showEditor
              ? () => {
                  setCaptainId(modalPlayer.id);
                  setModalPlayer(null);
                }
              : undefined
          }
          onRemove={showEditor ? removeFromSlot : undefined}
          onClose={() => setModalPlayer(null)}
        />
      )}

      {captainPickerOpen && (
        <CaptainPickerSheet
          players={squadPlayers}
          captainId={captainId}
          onPick={(id) => {
            setCaptainId(id);
            setCaptainPickerOpen(false);
          }}
          onClose={() => setCaptainPickerOpen(false)}
        />
      )}
      </div>
      </main>
    </>
  );
}
