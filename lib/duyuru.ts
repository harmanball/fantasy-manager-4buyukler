import { supabase } from "./supabase";

// Duyuru + anket: tablolar duyuru.sql ile kurulur. Kullanıcı başına tek oy (birincil anahtar).

export interface Announcement {
  id: number;
  created_at: string;
  headline: string;
  body: string;
  countdown_number: number | null;
  countdown_text: string | null;
  badge_title: string | null;
  badge_text: string | null;
  question: string;
  options: string[];
}

const COLS =
  "id, created_at, headline, body, countdown_number, countdown_text, badge_title, badge_text, question, options";

function normalize(r: Announcement): Announcement {
  return { ...r, options: Array.isArray(r.options) ? r.options.map(String) : [] };
}

export async function fetchAnnouncement(id: number): Promise<Announcement | null> {
  const { data, error } = await supabase.from("announcements").select(COLS).eq("id", id).maybeSingle();
  if (error || !data) return null;
  return normalize(data as unknown as Announcement);
}

// Zil için: aktif duyurular + bu kullanıcının okuduğu / oy verdiği duyurular.
export async function fetchAnnouncementsForBell(
  meId: string
): Promise<{ list: Announcement[]; doneIds: Set<number> }> {
  const [anns, reads, votes] = await Promise.all([
    supabase.from("announcements").select(COLS).order("created_at", { ascending: false }).limit(5),
    supabase.from("announcement_reads").select("announcement_id").eq("user_id", meId),
    supabase.from("announcement_votes").select("announcement_id").eq("user_id", meId),
  ]);
  const done = new Set<number>();
  for (const r of (reads.data ?? []) as { announcement_id: number }[]) done.add(r.announcement_id);
  for (const r of (votes.data ?? []) as { announcement_id: number }[]) done.add(r.announcement_id);
  return {
    list: ((anns.data ?? []) as unknown as Announcement[]).map(normalize),
    doneIds: done,
  };
}

export async function markAnnouncementRead(meId: string, announcementId: number): Promise<void> {
  await supabase
    .from("announcement_reads")
    .upsert(
      { announcement_id: announcementId, user_id: meId },
      { onConflict: "announcement_id,user_id", ignoreDuplicates: true }
    );
}

export interface PollState {
  counts: number[]; // seçenek -> oy sayısı
  total: number;
  mine: number | null; // benim oyum (seçenek indeksi)
}

export async function fetchPoll(announcementId: number, optionCount: number, meId: string): Promise<PollState> {
  const counts = new Array<number>(optionCount).fill(0);
  let mine: number | null = null;
  const { data } = await supabase
    .from("announcement_votes")
    .select("user_id, option_index")
    .eq("announcement_id", announcementId)
    .range(0, 4999);
  for (const r of (data ?? []) as { user_id: string; option_index: number }[]) {
    if (r.option_index >= 0 && r.option_index < optionCount) counts[r.option_index]++;
    if (r.user_id === meId) mine = r.option_index;
  }
  return { counts, total: counts.reduce((a, b) => a + b, 0), mine };
}

// Oy verir. Aynı kullanıcı ikinci kez oy veremez (birincil anahtar). Hata varsa mesajı döndürür.
export async function submitVote(
  announcementId: number,
  meId: string,
  optionIndex: number
): Promise<string | null> {
  const { error } = await supabase
    .from("announcement_votes")
    .insert({ announcement_id: announcementId, user_id: meId, option_index: optionIndex });
  if (!error) return null;
  if (error.code === "23505") return null; // zaten oy kullanmış; sonuç yeniden okunacak
  return error.message;
}

export interface OptionEmblem {
  emblem: string;
  team_color1: string;
  team_color2: string;
}

// Seçenek adı bir takım adıyla eşleşiyorsa gerçek amblemini getirir (büyük/küçük harf fark etmez).
export async function fetchOptionEmblems(options: string[]): Promise<(OptionEmblem | null)[]> {
  return Promise.all(
    options.map(async (label) => {
      const { data } = await supabase
        .from("profiles")
        .select("emblem, team_color1, team_color2")
        .ilike("squad_name", label.replace(/[%_]/g, "\\$&"))
        .limit(1);
      const p = (data ?? [])[0] as OptionEmblem | undefined;
      return p ?? null;
    })
  );
}

export interface Voter {
  user_id: string;
  option_index: number;
  squad_name: string;
  emblem: string;
  team_color1: string;
  team_color2: string;
}

// Oy verdikten sonra "kim ne dedi" görünümü için: her oyun sahibi takım (ad + amblem).
export async function fetchVoters(announcementId: number): Promise<Voter[]> {
  const { data: votes } = await supabase
    .from("announcement_votes")
    .select("user_id, option_index, created_at")
    .eq("announcement_id", announcementId)
    .order("created_at", { ascending: true })
    .range(0, 4999);
  const rows = (votes ?? []) as { user_id: string; option_index: number }[];
  if (rows.length === 0) return [];
  const { data: profs } = await supabase
    .from("profiles")
    .select("user_id, squad_name, username, emblem, team_color1, team_color2")
    .in("user_id", rows.map((r) => r.user_id));
  const byId = new Map<string, { squad_name: string | null; username: string | null; emblem: string; team_color1: string; team_color2: string }>();
  for (const p of (profs ?? []) as { user_id: string; squad_name: string | null; username: string | null; emblem: string; team_color1: string; team_color2: string }[]) {
    byId.set(p.user_id, p);
  }
  return rows.map((r) => {
    const p = byId.get(r.user_id);
    return {
      user_id: r.user_id,
      option_index: r.option_index,
      squad_name: p?.squad_name || p?.username || "Takım",
      emblem: p?.emblem ?? "shield",
      team_color1: p?.team_color1 ?? "#888888",
      team_color2: p?.team_color2 ?? "#ffffff",
    };
  });
}
