import { fetchTeamsProgress } from "./teamsProgress";

// Bir takımın her haftaki kendi sırası (o hafta kaçıncı oldu) ve takım sayısı.
// Sıralama: haftalık puan → o haftaya kadar toplam puan → kullanıcı kimliği
// ("Haftalık sıralama" grafiğiyle aynı kural).
export async function fetchUserWeeklyRanks(
  userId: string
): Promise<{ ranks: Record<number, number>; teamCount: number }> {
  const { teams, lastWeek } = await fetchTeamsProgress();
  const run = new Map<string, number>(teams.map((t) => [t.userId, 0]));
  const ranks: Record<number, number> = {};
  for (let w = 1; w <= lastWeek; w++) {
    if (!teams.some((t) => t.weekly[w] !== undefined)) continue; // o hafta hiç puan yok
    for (const t of teams) run.set(t.userId, run.get(t.userId)! + (t.weekly[w] ?? 0));
    const order = [...teams].sort(
      (a, b) =>
        (b.weekly[w] ?? 0) - (a.weekly[w] ?? 0) ||
        run.get(b.userId)! - run.get(a.userId)! ||
        a.userId.localeCompare(b.userId)
    );
    const idx = order.findIndex((t) => t.userId === userId);
    if (idx >= 0) ranks[w] = idx + 1;
  }
  return { ranks, teamCount: teams.length };
}
