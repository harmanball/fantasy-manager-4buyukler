"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { ADMIN_EMAILS } from "./adminConfig";
import { fetchAnnouncementsForBell } from "./duyuru";

// Lig Gazetesi bildirimleri: meydan okuma (ve düello sonucu), basın toplantısı sorusu ve cevap.
// Ayrı bildirim tablosu yok; mevcut tablolardan hesaplanır, sadece "gördü" bilgisi tutulur.

export type NotifKind = "challenge" | "duel" | "question" | "answer" | "approval" | "announce";
export type NotifTarget = "arena-meydan" | "arena-basin" | "admin-onay" | "duyuru";

export interface Notif {
  key: string; // "<kind>:<id>"
  kind: NotifKind;
  refId: number;
  title: string;
  sub: string;
  at: string; // ISO
  unread: boolean;
  pending: boolean; // cevap bekleyen soru (cevaplanana kadar aksiyon gerekir)
  target: NotifTarget;
}

export const NOTIF_CHANGED = "gazete-notif-changed";
export const GAZETE_SCROLL = "gazete-scroll";

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "dün" : `${d} gün önce`;
}

export async function fetchNotifications(meId: string): Promise<Notif[]> {
  const [ch, qs, an, seen] = await Promise.all([
    supabase
      .from("gazete_challenges")
      .select("id, challenger_id, gameweek_id, created_at")
      .eq("rival_id", meId)
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("gazete_press_questions")
      .select("id, asker_id, question, created_at")
      .eq("target_id", meId)
      .is("answer", null)
      .order("created_at", { ascending: false })
      .limit(15),
    supabase
      .from("gazete_press_questions")
      .select("id, target_id, answered_at, created_at")
      .eq("asker_id", meId)
      .not("answer", "is", null)
      .order("answered_at", { ascending: false })
      .limit(10),
    supabase.from("gazete_notif_seen").select("kind, ref_id").eq("user_id", meId).range(0, 999),
  ]);

  const seenSet = new Set(((seen.data ?? []) as { kind: string; ref_id: number }[]).map((r) => `${r.kind}:${r.ref_id}`));
  const chRows = (ch.data ?? []) as { id: number; challenger_id: string; gameweek_id: number; created_at: string }[];
  const qRows = (qs.data ?? []) as { id: number; asker_id: string; question: string; created_at: string }[];
  const aRows = (an.data ?? []) as { id: number; target_id: string; answered_at: string | null; created_at: string }[];

  const ids = [...new Set([...chRows.map((r) => r.challenger_id), ...qRows.map((r) => r.asker_id), ...aRows.map((r) => r.target_id)])];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data } = await supabase.from("profiles").select("id, squad_name, username").in("id", ids);
    for (const p of (data ?? []) as { id: string; squad_name: string | null; username: string | null }[])
      names.set(p.id, p.squad_name || p.username || "Bir takım");
  }
  const nm = (id: string) => names.get(id) ?? "Bir takım";

  const out: Notif[] = [
    ...chRows.map<Notif>((r) => ({
      key: `challenge:${r.id}`,
      kind: "challenge",
      refId: r.id,
      title: `${nm(r.challenger_id)} sana meydan okudu`,
      sub: `Gazete · ${timeAgo(r.created_at)}`,
      at: r.created_at,
      unread: !seenSet.has(`challenge:${r.id}`),
      pending: false,
      target: "arena-meydan",
    })),
    ...qRows.map<Notif>((r) => ({
      key: `question:${r.id}`,
      kind: "question",
      refId: r.id,
      title: `${nm(r.asker_id)} takımına soru sordu`,
      sub: `“${r.question}” · ${timeAgo(r.created_at)}`,
      at: r.created_at,
      unread: !seenSet.has(`question:${r.id}`),
      pending: true,
      target: "arena-basin",
    })),
    ...aRows.map<Notif>((r) => ({
      key: `answer:${r.id}`,
      kind: "answer",
      refId: r.id,
      title: `Sorun cevaplandı: ${nm(r.target_id)}`,
      sub: `Basın toplantısı · ${timeAgo(r.answered_at ?? r.created_at)}`,
      at: r.answered_at ?? r.created_at,
      unread: !seenSet.has(`answer:${r.id}`),
      pending: false,
      target: "arena-basin",
    })),
  ];
  // Düello sonuçları: kapanmış son 2 haftada benim dahil olduğum meydan okumalar.
  try {
    const { data: fin } = await supabase
      .from("gameweeks")
      .select("id, week_number")
      .eq("status", "finished")
      .order("week_number", { ascending: false })
      .limit(2);
    const finRows = (fin ?? []) as { id: number; week_number: number }[];
    if (finRows.length > 0) {
      const gwIds = finRows.map((g) => g.id);
      const { data: duels } = await supabase
        .from("gazete_challenges")
        .select("id, challenger_id, rival_id, gameweek_id, created_at")
        .in("gameweek_id", gwIds)
        .or(`challenger_id.eq.${meId},rival_id.eq.${meId}`);
      const dRows = (duels ?? []) as { id: number; challenger_id: string; rival_id: string; gameweek_id: number; created_at: string }[];
      if (dRows.length > 0) {
        const uids = [...new Set(dRows.flatMap((d) => [d.challenger_id, d.rival_id]))];
        const [{ data: sc }, { data: pr }] = await Promise.all([
          supabase.from("user_gameweek_scores").select("user_id, gameweek_id, points").in("gameweek_id", gwIds).in("user_id", uids),
          supabase.from("profiles").select("id, squad_name, username").in("id", uids),
        ]);
        const pts = new Map<string, number>();
        for (const r of (sc ?? []) as { user_id: string; gameweek_id: number; points: number }[]) pts.set(`${r.user_id}:${r.gameweek_id}`, r.points);
        const dn = new Map<string, string>();
        for (const p of (pr ?? []) as { id: string; squad_name: string | null; username: string | null }[]) dn.set(p.id, p.squad_name || p.username || "Bir takım");
        const wkNo = new Map(finRows.map((g) => [g.id, g.week_number]));
        const latestFin = Math.max(...finRows.map((g) => g.week_number));
        for (const d of dRows) {
          const oppId = d.challenger_id === meId ? d.rival_id : d.challenger_id;
          const ms = pts.get(`${meId}:${d.gameweek_id}`);
          const os = pts.get(`${oppId}:${d.gameweek_id}`);
          if (ms === undefined || os === undefined) continue;
          const wn = wkNo.get(d.gameweek_id) ?? 0;
          const opp = dn.get(oppId) ?? "Bir takım";
          const pre = wn === latestFin ? "Bu haftaki" : `${wn}. haftadaki`;
          const title =
            ms === os
              ? `${pre} düelloda ${opp} ile berabere kaldın`
              : ms > os
                ? `${pre} düelloda ${opp} karşısında kazandın`
                : `${pre} düelloda ${opp} karşısında kaybettin`;
          out.push({
            key: `duel:${d.id}`,
            kind: "duel",
            refId: d.id,
            title,
            sub: `Meydan okuma sonucu · sen ${ms} – ${os} ${opp}`,
            at: d.created_at,
            unread: !seenSet.has(`duel:${d.id}`),
            pending: false,
            target: "arena-meydan",
          });
        }
      }
    }
  } catch {
    /* sessizce atla */
  }
  // Yönetici için: onay bekleyen yeni üyeler (onaylanana ya da reddedilene kadar zilde kalır).
  try {
    const { data: sess } = await supabase.auth.getSession();
    const email = sess.session?.user.email;
    if (email && ADMIN_EMAILS.includes(email)) {
      const { data } = await supabase.rpc("admin_pending_users");
      for (const p of (data ?? []) as { id: string; email: string | null; username: string | null; squad_name: string | null; created_at: string }[]) {
        out.push({
          key: `approval:${p.id}`,
          kind: "approval",
          refId: 0,
          title: `Yeni üye onay bekliyor: ${p.squad_name || p.username || "İsimsiz takım"}`,
          sub: `${p.email ?? ""} · ${timeAgo(p.created_at)}`,
          at: p.created_at,
          unread: true,
          pending: true,
          target: "admin-onay",
        });
      }
    }
  } catch {
    /* yetki ya da ağ hatasında sessizce atla */
  }
  // Duyurular: okunmamış / oy verilmemiş olanlar zilde kırmızı bildiri olarak en üstte durur.
  try {
    const { list, doneIds } = await fetchAnnouncementsForBell(meId);
    for (const a of list) {
      out.push({
        key: `announce:${a.id}`,
        kind: "announce",
        refId: a.id,
        title: a.headline,
        sub: `Lig Gazetesi · ${timeAgo(a.created_at)}`,
        at: a.created_at,
        unread: !doneIds.has(a.id),
        pending: false,
        target: "duyuru",
      });
    }
  } catch {
    /* tablo henüz kurulmadıysa sessizce atla */
  }
  const rank = (n: Notif) => (n.kind === "announce" && n.unread ? 1 : 0);
  return out.sort((a, b) => rank(b) - rank(a) || +new Date(b.at) - +new Date(a.at));
}

export async function markSeen(meId: string, all: Pick<Notif, "kind" | "refId">[]): Promise<void> {
  // Üyelik onayı bildirimleri "okundu" olmaz; onaylanınca ya da reddedilince kendiliğinden kalkar.
  // Duyurular kendi tablosunda (announcement_reads) okundu olur.
  const items = all.filter((i) => i.kind !== "approval" && i.kind !== "announce");
  if (items.length === 0) return;
  await supabase
    .from("gazete_notif_seen")
    .upsert(
      items.map((i) => ({ user_id: meId, kind: i.kind, ref_id: i.refId })),
      { onConflict: "user_id,kind,ref_id", ignoreDuplicates: true }
    );
  if (typeof window !== "undefined") window.dispatchEvent(new Event(NOTIF_CHANGED));
}

// Zil ve gazete kutusu aynı veriyi kullanır: periyodik + odak + olay ile yenilenir.
export function useGazeteNotifications(meId: string | undefined) {
  const [items, setItems] = useState<Notif[]>([]);

  const reload = useCallback(async () => {
    if (!meId) {
      setItems([]);
      return;
    }
    try {
      setItems(await fetchNotifications(meId));
    } catch {
      /* tablo yoksa ya da ağ hatasında sessizce boş bırak */
    }
  }, [meId]);

  useEffect(() => {
    reload();
    if (!meId) return;
    const t = setInterval(reload, 60000);
    const onVis = () => document.visibilityState === "visible" && reload();
    window.addEventListener(NOTIF_CHANGED, reload);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      window.removeEventListener(NOTIF_CHANGED, reload);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [meId, reload]);

  return { items, reload };
}
