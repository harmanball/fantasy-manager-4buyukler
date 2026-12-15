"use client";

import { TeamsRaceChart } from "@/components/TeamsRaceChart";
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { TeamEmblem } from "@/components/TeamEmblem";
import { JerseyIcon } from "@/components/JerseyIcon";
import type { TeamCode } from "@/lib/teams";
import { PressConference } from "@/components/PressConference";
import { GazeteArena } from "@/components/GazeteArena";
import { LeaderPeak } from "@/components/LeaderPeak";
import { GazeteInbox } from "@/components/GazeteInbox";
import { TdStatement } from "@/components/TdStatement";
import { ShareMenu, ShareInfo } from "@/components/ShareMenu";
import { supabase } from "@/lib/supabase";
import { GAZETE_SCROLL } from "@/lib/gazeteBildirim";
import { Pirata_One } from "next/font/google";
import { useSession } from "@/lib/useSession";
import { loadGazeteData, buildIssue, GazeteData, Part, Story } from "@/lib/gazete";
import { REACTIONS, ReactionId, ReactionState, fetchReactions, setReaction } from "@/lib/gazeteReactions";

const mastheadFont = Pirata_One({ subsets: ["latin"], weight: "400", display: "swap" });

function Headline({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.hot ? (
          <span key={i} className="text-red-700">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  );
}

function ReactionBar({
  storyId,
  state,
  canReact,
  onReact,
  nameOf,
}: {
  storyId: string;
  state: ReactionState;
  canReact: boolean;
  onReact: (storyId: string, r: ReactionId) => void;
  nameOf: (userId: string) => string;
}) {
  const counts = state.counts[storyId] ?? {};
  const mine = state.mine[storyId];
  const who = state.who[storyId] ?? [];
  return (
    <div className="mt-2 border-t border-charcoal/10 pt-2">
    <div className="flex flex-wrap items-center gap-1.5">
      {REACTIONS.map((r) => {
        const n = counts[r.id] ?? 0;
        const active = mine === r.id;
        return (
          <button
            key={r.id}
            type="button"
            disabled={!canReact}
            onClick={() => onReact(storyId, r.id)}
            aria-label={r.label}
            aria-pressed={active}
            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors ${
              active
                ? "border-red-700 bg-red-700/10 text-red-700"
                : "border-charcoal/20 bg-white/50 text-charcoal/70"
            } ${canReact ? "hover:border-charcoal/50" : "cursor-default opacity-80"}`}
          >
            <span>{r.emoji}</span>
            {n > 0 && <span className="font-semibold">{n}</span>}
          </button>
        );
      })}
    </div>
    {who.length > 0 && (
      <ul className="mt-1.5 space-y-0.5 text-[10px] leading-snug text-charcoal/70">
        {REACTIONS.map((r) => {
          const names = who.filter((x) => x.reaction === r.id).map((x) => nameOf(x.userId).toLocaleUpperCase("tr"));
          if (names.length === 0) return null;
          const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3} KİŞİ` : "");
          return (
            <li key={r.id}>
              <span>{r.emoji}</span> <span className="font-bold">{shown}</span> {r.verb.toLocaleUpperCase("tr")}
            </li>
          );
        })}
      </ul>
    )}
    </div>
  );
}

function StandingsTable({ tabs, meId }: { tabs: NonNullable<Story["rowTabs"]>; meId?: string }) {
  const [key, setKey] = useState(tabs[0].key);
  const tab = tabs.find((t) => t.key === key) ?? tabs[0];
  return (
    <div>
      <div className="mb-2 flex gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setKey(t.key)}
            className={`rounded-full border px-3 py-1 text-[12px] font-bold transition-colors ${
              t.key === key ? "border-charcoal bg-charcoal text-white" : "border-charcoal/25 bg-white hover:border-charcoal"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab.rows.length === 0 ? (
        <p className="py-3 text-center text-[12.5px] text-charcoal/60">{tab.empty ?? "Henüz veri yok."}</p>
      ) : (
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-charcoal/30 text-[10px] uppercase tracking-wider text-charcoal/55">
              <th className="w-8 py-1 text-left font-bold">Sıra</th>
              <th className="py-1 text-left font-bold">Takım</th>
              <th className="py-1 text-right font-bold">Puan</th>
              <th className="py-1 pl-3 text-right font-bold">Fark</th>
            </tr>
          </thead>
          <tbody>
            {tab.rows.map((r) => (
              <tr key={`${r.label}-${r.team.userId}`} className="border-b border-charcoal/10 last:border-0">
                <td className="py-1.5 pr-2 text-charcoal/65">{r.label}</td>
                <td className="py-1.5">
                  <Link href={r.team.userId === meId ? "/kadro" : `/takim/${r.team.userId}`} className="flex items-center gap-2">
                    <TeamEmblem emblem={r.team.emblem} color1={r.team.color1} color2={r.team.color2} size={22} />
                    <span className="truncate">{r.team.name}</span>
                  </Link>
                </td>
                <td className="whitespace-nowrap py-1.5 text-right font-bold tabular-nums">{r.pts}</td>
                <td className="whitespace-nowrap py-1.5 pl-3 text-right font-serif font-bold tabular-nums text-charcoal/80">{r.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// Paylaşım için manşetin düz metni (vurgulu kısımlar *...* içinde).
function shareInfoOf(story: Story, weekNumber: number): ShareInfo {
  const headline = story.headline.map((p) => (p.hot ? `*${p.text}*` : p.text)).join("") || story.kicker;
  return { storyId: story.id, weekNumber, kicker: story.kicker, headline, deck: story.deck };
}

function StoryCard({
  story,
  meId,
  reactions,
  onReact,
  nameOf,
  canEdit,
  onSaveStatement,
  weekNumber,
}: {
  story: Story;
  meId?: string;
  reactions: ReactionState;
  onReact: (storyId: string, r: ReactionId) => void;
  nameOf: (userId: string) => string;
  canEdit?: boolean;
  onSaveStatement?: (st: NonNullable<Story["statement"]>, userId: string, text: string) => Promise<string | null>;
  weekNumber?: number;
}) {
  const t = story.team;
  const body = (
    <div className="flex h-full flex-col gap-2">
      <div className="text-[10.5px] font-bold uppercase tracking-wider text-red-700">
        {story.kicker}
      </div>
      {story.headline.length > 0 && (
        <h3 className="font-serif text-lg font-bold leading-snug text-charcoal">
          <Headline parts={story.headline} />
        </h3>
      )}
      {story.id === "weeknews" && t && <PressConference team={t} />}
      {(t || story.bigNumber) && story.id !== "weeknews" && (
        <div className="flex items-center gap-3">
          {t && <TeamEmblem emblem={t.emblem} color1={t.color1} color2={t.color2} size={34} />}
          {t && <span className="min-w-0 break-words text-sm font-semibold text-charcoal">{t.name}</span>}
          {story.bigNumber && (
            <div className="ml-auto flex-none text-right font-serif text-3xl font-bold leading-none text-charcoal">
              {story.bigNumber}
              {story.bigLabel && (
                <small className="mt-1 block font-sans text-[10px] font-medium text-charcoal/60">
                  {story.bigLabel}
                </small>
              )}
            </div>
          )}
        </div>
      )}
      {story.deck && <p className="text-xs leading-relaxed text-charcoal/75">{story.deck}</p>}
      {story.stats && (
        <div className="flex flex-wrap gap-1.5">
          {story.stats.map((st) => (
            <span key={st.label} className="rounded-full border border-charcoal/30 bg-white px-2 py-0.5 text-[11px]">
              {st.label}: <b className="font-serif">{st.value}</b>
            </span>
          ))}
        </div>
      )}
      {story.callout && (
        <div className="flex items-center gap-3 border-l-[3px] border-red-700 bg-red-700/5 px-3 py-2">
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-wider">{story.callout.label}</div>
            <div className="text-sm font-bold">{story.callout.title}</div>
            {story.callout.text && <div className="text-[11.5px] text-charcoal/75">{story.callout.text}</div>}
          </div>
          <b className="ml-auto flex-none font-serif text-xl">{story.callout.value}</b>
        </div>
      )}
      {story.statement && t && onSaveStatement && (
        <TdStatement
          key={`${story.statement.kind}-${story.statement.weekId}`}
          statement={story.statement}
          team={t}
          meId={meId}
          canEdit={!!canEdit}
          onSave={(st, text) => onSaveStatement(st, t.userId, text)}
        />
      )}
      {story.twoCol && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {story.twoCol.map((col) => (
            <div key={col.title}>
              <div className={`mb-1 text-[11px] font-bold uppercase tracking-wider ${col.tone === "up" ? "text-green-700" : "text-red-700"}`}>
                {col.title}
              </div>
              <table className="w-full text-[12.5px]">
                <tbody>
                  {col.rows.map((r) => (
                    <tr key={r.team.userId} className="border-b border-charcoal/10 last:border-0">
                      <td className="py-1.5">
                        <div className="flex items-center gap-2">
                          <TeamEmblem emblem={r.team.emblem} color1={r.team.color1} color2={r.team.color2} size={22} />
                          <span className="truncate">{r.team.name}</span>
                        </div>
                      </td>
                      <td className={`whitespace-nowrap py-1.5 text-right font-serif font-bold ${col.tone === "up" ? "text-green-700" : "text-red-700"}`}>
                        {r.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
      {story.predheat && (() => {
        const ph = story.predheat;
        const ptsCls = (p?: number) =>
          p === undefined
            ? "bg-charcoal/5 text-charcoal/40"
            : p >= 5
            ? "bg-green-700 text-white"
            : p === 3
            ? "bg-green-500 text-white"
            : p === 2
            ? "bg-amber-400 text-amber-950"
            : p === 1
            ? "bg-amber-200 text-amber-900"
            : "bg-charcoal/15 text-charcoal/55";
        const meRow = ph.rows.find((r) => r.team.userId === meId) ?? null;
        const rank = meRow ? 1 + ph.rows.filter((r) => r.total > meRow.total).length : 0;
        let bestMatch = "";
        if (meRow) {
          let bp = 0;
          meRow.cells.forEach((c, i) => {
            if ((c.pts ?? 0) > bp) {
              bp = c.pts ?? 0;
              bestMatch = `${ph.matches[i].name} (${bp} puan)`;
            }
          });
        }
        return (
          <div className="flex flex-col gap-2">
            {meRow && (
              <div className="flex items-center gap-3 rounded-lg bg-charcoal px-3 py-2.5 text-white">
                <div className="font-serif text-4xl font-bold leading-none text-amber-400">{meRow.total}</div>
                <div className="text-[12px] leading-snug">
                  <b>Senin haftan</b>
                  <br />
                  {ph.rows.length} kişi içinde <b>{rank}.</b> sırada · en yüksek {ph.rows[0]?.total}
                  {bestMatch && (
                    <>
                      <br />
                      En iyi maçın: {bestMatch}
                    </>
                  )}
                </div>
              </div>
            )}
            <div className="-mx-1 overflow-x-auto">
              <table className="w-full min-w-[300px] border-separate border-spacing-y-1 text-center text-[11px]">
                <thead>
                  <tr className="text-charcoal/60">
                    <th className="px-1 py-0.5 text-left font-semibold">Takım</th>
                    {ph.matches.map((m) => (
                      <th key={m.name} className="px-0.5 py-0.5 font-semibold">
                        {m.short}
                        <div className="font-serif text-[13px] font-bold text-charcoal">{m.result}</div>
                      </th>
                    ))}
                    <th className="px-1 py-0.5 font-semibold">Top.</th>
                  </tr>
                </thead>
                <tbody>
                  {ph.rows.map((r) => {
                    const isMe = r.team.userId === meId;
                    return (
                      <tr key={r.team.userId} className={isMe ? "bg-amber-100" : ""}>
                        <td className={`max-w-[110px] truncate px-1 py-1 text-left text-[12px] ${isMe ? "font-bold" : ""}`}>{r.team.name}</td>
                        {r.cells.map((c, i) => (
                          <td key={i} className="px-0.5">
                            <div className={`rounded-md py-1 ${ptsCls(c.pts)}`}>
                              <b className="font-serif text-[13px]">{c.text}</b>
                              {c.pts !== undefined && <div className="text-[9px] opacity-90">+{c.pts}</div>}
                            </div>
                          </td>
                        ))}
                        <td className="px-1 font-serif text-[15px] font-bold">{r.total}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-charcoal/65">
              {([[5, "Tam skor"], [3, "Sonuç + gol"], [2, "Sonuç"], [1, "Gol"], [0, "Yok"]] as [number, string][]).map(([p, l]) => (
                <span key={p} className="flex items-center gap-1">
                  <span className={`inline-block min-w-[18px] rounded px-1 text-center font-bold ${ptsCls(p)}`}>{p}</span>
                  {l}
                </span>
              ))}
            </div>
          </div>
        );
      })()}
      {story.coupon && (
        <div className="rounded-xl bg-[#2a1050] p-3">
          <div className="relative rounded-[10px] bg-[#fffaf0] px-3 py-2.5 text-[#2a1a00] shadow-[0_6px_16px_rgba(0,0,0,.35)]">
            <span className="absolute -left-2 top-[62%] h-4 w-4 rounded-full bg-[#2a1050]" />
            <span className="absolute -right-2 top-[62%] h-4 w-4 rounded-full bg-[#2a1050]" />
            <div className="flex items-center gap-2 border-b-2 border-dashed border-[#cdb98a] pb-2">
              <TeamEmblem emblem={story.coupon.team.emblem} color1={story.coupon.team.color1} color2={story.coupon.team.color2} size={34} />
              <div>
                <b className="font-serif text-[15px] font-black">{story.coupon.team.name}</b>
                <small className="block text-[9.5px] tracking-wider text-[#7a6a3a]">
                  {story.coupon.weekNumber}. HAFTA · KAHİNİN KUPONU
                </small>
              </div>
            </div>
            <div className="grid grid-cols-[1fr_50px_50px_42px] gap-1 border-b border-[#cdb98a] pb-1 pt-2 text-center text-[9px] font-bold tracking-[.12em] text-[#8a7a4a]">
              <span className="text-left">MAÇ</span>
              <span>TAHMİN</span>
              <span>SKOR</span>
              <span>PUAN</span>
            </div>
            {story.coupon.rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_50px_50px_42px] items-center gap-1 border-b border-dotted border-[#d8c9a0] py-1.5 text-[11.5px]">
                <span className="truncate">{r.match}</span>
                <span
                  className={`rounded-[7px] py-0.5 text-center font-serif text-[13px] font-extrabold ${
                    r.exact ? "bg-[#d8efd9] text-[#1b5e20]" : "bg-[#efe6cc] text-[#6b5a2a]"
                  }`}
                >
                  {r.pred}
                </span>
                <span
                  className={`rounded-[7px] py-0.5 text-center font-serif text-[13px] font-extrabold ${
                    r.exact ? "bg-[#1b5e20] text-white" : "bg-[#2a1a00] text-[#ffe9a6]"
                  }`}
                >
                  {r.result}
                </span>
                <span
                  className={`rounded-[9px] py-px text-center text-[11px] font-extrabold ${
                    r.exact ? "bg-green-700 text-white" : "bg-[#eadfc0]"
                  }`}
                >
                  {r.exact ? "🎯 " : "+"}
                  {r.pts}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-2 font-extrabold">
              <span>TOPLAM</span>
              {story.coupon.exact > 0 && (
                <span className="-rotate-[8deg] rounded border-2 border-green-700 px-1.5 text-[10px] font-black tracking-wider text-green-700">
                  {story.coupon.exact} TAM SKOR
                </span>
              )}
              <b className="font-serif text-2xl font-black text-[#6a2fb0]">{story.coupon.points} puan</b>
            </div>
          </div>
        </div>
      )}
      {story.feed && (
        <div className="flex flex-col text-[12.5px] leading-snug">
          {story.feed.map((f, i) => (
            <div key={i} className="flex gap-2.5 border-t border-charcoal/15 py-2 last:border-b">
              <span className="h-fit w-[60px] flex-none rounded-sm bg-charcoal px-1.5 py-1 text-center text-[9px] font-bold uppercase leading-tight tracking-wider text-white">
                {f.tag}
              </span>
              <span>
                {f.parts.map((p, j) => (p.hot ? <b key={j}>{p.text}</b> : <span key={j}>{p.text}</span>))}
              </span>
            </div>
          ))}
        </div>
      )}
      {story.seasonBoard && story.seasonBoard.length > 0 && (() => {
        const board = story.seasonBoard;
        const meIdx = board.findIndex((b) => b.team.userId === meId);
        const shown = board.slice(0, 4).map((b, i) => ({ ...b, rank: i + 1 }));
        if (meIdx >= 4) shown.push({ ...board[meIdx], rank: meIdx + 1 });
        return (
          <div>
            <div className="mb-1 text-[12px] font-bold">Sezon tahmin tablosu</div>
            <table className="w-full text-[12px]">
              <tbody>
                {shown.map((b) => {
                  const isMe = b.team.userId === meId;
                  return (
                    <tr key={b.team.userId} className={isMe ? "bg-amber-100" : ""}>
                      <td className="w-5 py-0.5 pl-1 font-semibold">{b.rank}</td>
                      <td className={`truncate py-0.5 ${isMe ? "font-bold" : ""}`}>
                        {b.team.name}
                        {isMe ? " (sen)" : ""}
                      </td>
                      <td className="w-[38%] py-0.5">
                        <div className="h-1.5 overflow-hidden rounded bg-charcoal/10">
                          <i className={`block h-full ${b.rank === 1 ? "bg-red-700" : "bg-charcoal/50"}`} style={{ width: `${b.pct}%` }} />
                        </div>
                      </td>
                      <td className="w-8 py-0.5 pr-1 text-right font-serif font-bold">{b.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })()}
      {story.ptable && (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[420px] text-[12px]">
            <thead>
              <tr className="text-[10.5px] font-semibold uppercase tracking-wide text-charcoal/60">
                {story.ptable.head.map((h, i) => (
                  <th key={`${h}-${i}`} className={`py-1 ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {story.ptable.rows.map((row, ri) => (
                <tr key={ri} className={`border-b border-charcoal/10 last:border-0 ${row.total ? "font-bold" : ""}`}>
                  {row.cells.map((c, i) => (
                    <td key={i} className={`py-1.5 ${i === 0 ? "pr-2" : "text-right font-serif"} ${i === 1 && !row.total ? "font-bold" : ""}`}>
                      {c.text}
                      {c.pts !== undefined && (
                        <span
                          className={`ml-1 inline-block min-w-[22px] rounded-sm px-1 text-center font-serif text-[11px] font-bold ${
                            c.pts >= 5 ? "bg-green-800 text-white" : c.pts === 3 ? "bg-green-600 text-white" : c.pts === 2 ? "bg-amber-400 text-amber-950" : c.pts === 1 ? "bg-amber-200 text-amber-950" : "bg-charcoal/15 text-charcoal/60"
                          }`}
                        >
                          {c.pts}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {story.qa && (
        <div className="flex flex-col gap-3">
          {story.qa.map((x, i) => (
            <div key={x.id ?? i} className="flex flex-col gap-1.5 border-l-[3px] border-charcoal pl-3">
              <div className="text-[13px] leading-relaxed">
                <b className="font-serif">{x.asker.name}</b> muhabiri soruyor → <b className="font-serif">{x.target.name} Tek. Dir.</b>: “{x.question}”
              </div>
              <div className="rounded bg-amber-500/15 px-2.5 py-2 font-serif text-sm italic leading-relaxed">
                <small className="mb-0.5 block font-sans text-[10.5px] font-bold uppercase not-italic tracking-wide text-amber-600">
                  {x.target.name} Tek. Dir. cevapladı
                </small>
                “{x.answer}”
              </div>
              <ReactionBar storyId={`qa-${x.id}`} state={reactions} canReact={!!meId} onReact={onReact} nameOf={nameOf} />
            </div>
          ))}
        </div>
      )}
      {story.slogans && (
        <div className="flex flex-col">
          {story.slogans.map((sl) => (
            <div key={sl.team.userId} className="flex flex-col gap-0.5 border-b border-charcoal/10 py-2 last:border-0">
              <div className="flex items-center gap-2">
                <TeamEmblem emblem={sl.team.emblem} color1={sl.team.color1} color2={sl.team.color2} size={22} />
                <b className="text-[13px]">{sl.team.name}</b>
              </div>
              {sl.old && <div className="text-xs italic text-charcoal/50 line-through">“{sl.old}”</div>}
              <div className="font-serif text-[15px] italic">“{sl.now}”</div>
              <ReactionBar storyId={`slogan-${sl.team.userId}`} state={reactions} canReact={!!meId} onReact={onReact} nameOf={nameOf} />
            </div>
          ))}
        </div>
      )}
      {story.pitch && (
        <div className="rounded-lg bg-gradient-to-br from-[#16213a] to-[#2a1747] px-2 py-3 text-white">
          <div className="flex flex-col gap-2.5">
            {story.pitch.map((line, li) => (
              <div key={li} className="flex justify-center gap-1.5">
                {line.map((pl) => {
                  const pts = pl.pts ?? 0;
                  const bg =
                    pts >= 20
                      ? "linear-gradient(135deg,#fff4bf,#e0b84a 35%,#fff0a8 55%,#c99a2b 80%,#fff4bf)"
                      : pts >= 10
                      ? "linear-gradient(135deg,#f5f5f5,#cfd3da 40%,#f2f2f2 60%,#b9bec8)"
                      : "linear-gradient(135deg,#f3d6b0,#c58a52 40%,#efc999 60%,#a87038)";
                  const owners = pl.owners ?? [];
                  return (
                    <div
                      key={`${pl.tag}-${pl.name}`}
                      className="relative min-w-0 max-w-[78px] flex-1 rounded-[9px] px-0.5 pb-1 pt-1.5 text-center text-[#2b1d00]"
                      style={{ background: bg }}
                    >
                      {pl.cap && (
                        <span className="absolute -right-1 -top-1.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] border-[#ffd76a] bg-[#111] text-[10px] font-black text-[#ffd76a]">
                          K
                        </span>
                      )}
                      <div className="font-serif text-[22px] font-black leading-none">{pts}</div>
                      <div className="text-[8px] font-bold tracking-wider opacity-70">{pl.tag}</div>
                      <div className="flex justify-center py-0.5">
                        {pl.club && <JerseyIcon team={pl.club as TeamCode} size={30} />}
                      </div>
                      <div className="truncate px-0.5 text-[9.5px] font-extrabold">{pl.name}</div>
                      <div
                        className="mt-0.5 flex min-h-[19px] items-center justify-center border-t border-[#2b1d00]/25 pt-[3px]"
                        title={owners.map((o) => o.name).join(", ")}
                      >
                        {owners.slice(0, 3).map((o, i) => (
                          <span key={o.userId} className={`rounded-full bg-white/80 ${i > 0 ? "-ml-1" : ""}`}>
                            <TeamEmblem emblem={o.emblem} color1={o.color1} color2={o.color2} size={15} />
                          </span>
                        ))}
                        {owners.length > 3 && <span className="ml-0.5 text-[9px] font-bold">+{owners.length - 3}</span>}
                        {owners.length === 0 && <span className="text-[9px] opacity-50">—</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="mt-2 text-center text-[11px] text-[#a8a5d4]">
            <b className="font-serif text-[20px] text-[#ffd76a]">{story.pitch.flat().reduce((t, x) => t + (x.pts ?? 0), 0)}</b>{" "}
            puanlık karma · logolar oyuncuyu kadrosunda tutan takımlar
          </p>
        </div>
      )}
      {story.quote && (
        <p className="px-2 py-1 text-center font-serif text-lg italic leading-snug text-charcoal sm:text-xl">
          “<Headline parts={story.quote} />”
        </p>
      )}
      {story.race && (
        <div className="flex flex-col gap-2">
          {story.race.map((r, i) => (
            <div key={r.team.userId} className="flex items-center gap-2 text-xs">
              <span className="w-28 flex-none truncate text-charcoal/70">
                {i + 1}. {r.team.name}
              </span>
              <div className="h-2 flex-1 overflow-hidden rounded bg-charcoal/15">
                <i className={`block h-full ${i === 1 ? "bg-red-700" : "bg-charcoal"}`} style={{ width: `${r.pct}%` }} />
              </div>
              <b className="w-10 flex-none text-right font-serif">{r.points}</b>
            </div>
          ))}
        </div>
      )}
      {story.formgroups && (
        <div>
          {story.formgroups.map((g) => (
            <div key={g.formation} className="flex items-start gap-3 border-t border-charcoal/15 py-2 first:border-0">
              <div className="w-[72px] flex-none">
                <div className="font-serif text-xl font-bold leading-none">{g.formation}</div>
                <div className="mt-1 text-[11px] text-charcoal/60">{g.teams.length} takım</div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {g.teams.map((tm) => (
                  <Link
                    key={tm.userId}
                    href={tm.userId === meId ? "/kadro" : `/takim/${tm.userId}`}
                    className="flex items-center gap-1.5 rounded-full border border-charcoal/25 bg-white py-0.5 pl-0.5 pr-2 text-xs"
                  >
                    <TeamEmblem emblem={tm.emblem} color1={tm.color1} color2={tm.color2} size={18} />
                    <span className="max-w-[120px] truncate">{tm.name}</span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {story.rowTabs ? (
        <StandingsTable tabs={story.rowTabs} meId={meId} />
      ) : (
        story.rows && (
          <table className="w-full text-[12.5px]">
            <tbody>
              {story.rows.map((r) => (
                <tr key={`${r.label}-${r.team.userId}`} className="border-b border-charcoal/10 last:border-0">
                  <td className="w-2/5 py-1.5 pr-2 text-charcoal/65">{r.label}</td>
                  <td className="py-1.5">
                    <Link
                      href={r.team.userId === meId ? "/kadro" : `/takim/${r.team.userId}`}
                      className="flex items-center gap-2"
                    >
                      <TeamEmblem emblem={r.team.emblem} color1={r.team.color1} color2={r.team.color2} size={22} />
                      <span className="truncate">{r.team.name}</span>
                    </Link>
                  </td>
                  <td className="whitespace-nowrap py-1.5 text-right font-serif font-bold">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      {story.duels && (
        <div className="flex flex-col gap-2.5">
          {story.duels.map((d, i) => {
            const diff = Math.abs(d.cs - d.rs);
            const tie = d.cs === d.rs;
            const side = (tm: typeof d.challenger, score: number, won: boolean) => (
              <Link
                href={tm.userId === meId ? "/kadro" : `/takim/${tm.userId}`}
                className={`flex min-w-0 flex-1 flex-col items-center gap-1 text-center ${won || tie ? "" : "opacity-60"}`}
              >
                <span className={won ? "rounded-full ring-2 ring-[#ffe9a6]" : ""}>
                  <TeamEmblem emblem={tm.emblem} color1={tm.color1} color2={tm.color2} size={44} />
                </span>
                <span className="w-full truncate font-serif text-[13px] font-bold uppercase tracking-wide">{tm.name}</span>
                <span className="font-sans text-2xl font-bold leading-none">{score}</span>
              </Link>
            );
            return (
              <div key={i} className="flex items-center gap-2 bg-gradient-to-br from-[#3a0d12] to-[#7a1a24] px-3 py-3 text-[#ffe9a6]">
                {side(d.challenger, d.cs, d.cs > d.rs)}
                <span className="flex-none -rotate-3 bg-[#ffe9a6] px-2.5 py-1 font-sans text-[11px] font-black uppercase tracking-widest text-[#7a1a24]">
                  {tie ? "BERABERE" : `KAZANDI +${diff}`}
                </span>
                {side(d.rival, d.rs, d.rs > d.cs)}
              </div>
            );
          })}
        </div>
      )}
      {story.table && (
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-[10.5px] font-semibold text-charcoal/60">
              {story.table.head.map((h, i) => (
                <th key={h} className={`py-1 ${i === 0 ? "text-left" : "text-center"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {story.table.rows.map((row, ri) => (
              <tr key={ri} className="border-b border-charcoal/10 last:border-0">
                {row.map((c, i) => (
                  <td
                    key={i}
                    className={`py-1.5 ${i === 0 ? "pr-2" : "text-center font-serif font-bold"} ${
                      i === row.length - 1 && c === "3" ? "text-red-700" : ""
                    }`}
                  >
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {story.fbars && (
        <div className="flex flex-col gap-2">
          {story.fbars.map((b) => (
            <div key={b.label} className="flex items-center gap-2 text-xs">
              <span className="w-12 flex-none font-serif font-bold">{b.label}</span>
              <div className="h-2 flex-1 overflow-hidden rounded bg-charcoal/15">
                <i className={`block h-full ${b.hot ? "bg-red-700" : "bg-charcoal"}`} style={{ width: `${b.pct}%` }} />
              </div>
              <b className="w-24 flex-none text-right font-serif text-[12px]">{b.right}</b>
            </div>
          ))}
        </div>
      )}
      {story.matrix && (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[420px] text-xs">
            <thead>
              <tr className="text-[10.5px] font-semibold text-charcoal/60">
                <th className="py-1 text-left">Takım</th>
                {story.matrix.cols.map((c) => (
                  <th key={c} className="py-1 text-center">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {story.matrix.rows.map((r) => (
                <tr key={r.team.userId} className="border-b border-charcoal/10 last:border-0">
                  <td className="py-1.5 pr-2">
                    <Link
                      href={r.team.userId === meId ? "/kadro" : `/takim/${r.team.userId}`}
                      className="flex items-center gap-2"
                    >
                      <TeamEmblem emblem={r.team.emblem} color1={r.team.color1} color2={r.team.color2} size={20} />
                      <span className="truncate">{r.team.name}</span>
                    </Link>
                  </td>
                  {r.cells.map((n, i) => (
                    <td
                      key={i}
                      className={`py-1.5 text-center font-serif font-bold ${
                        i === r.hiIdx ? "bg-red-700/10 text-red-700" : n === 0 ? "text-charcoal/25" : ""
                      }`}
                    >
                      {n === 0 ? "–" : n}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {story.bars && (
        <div className="flex flex-col gap-2">
          {story.bars.map((b) => (
            <div key={b.label} className="flex items-center gap-2 text-xs">
              <span className="w-32 flex-none truncate">{b.label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded bg-charcoal/15">
                <i className="block h-full bg-charcoal" style={{ width: `${b.pct}%` }} />
              </div>
              <b className="w-9 flex-none text-right">%{b.pct}</b>
            </div>
          ))}
        </div>
      )}
      {story.after && (
        <p className="mt-auto border-t border-charcoal/15 pt-2 text-xs font-bold text-charcoal">
          {story.after}
        </p>
      )}
    </div>
  );
  const cls = `flex flex-col rounded-sm border border-charcoal/20 bg-white/60 p-3 ${story.full ? "sm:col-span-2" : ""}`;
  return (
    <div className={cls}>
      <div className="flex-1">
        {t ? (
          <Link href={t.userId === meId ? "/kadro" : `/takim/${t.userId}`} className="block h-full">
            {body}
          </Link>
        ) : (
          body
        )}
      </div>
      {/* Basın toplantısında tepki, her soru-cevabın altında verilir */}
      {!story.qa && !story.slogans && <ReactionBar storyId={story.id} state={reactions} canReact={!!meId} onReact={onReact} nameOf={nameOf} />}
      {weekNumber ? (
        <div className="mt-1 flex justify-end">
          <ShareMenu info={shareInfoOf(story, weekNumber)} />
        </div>
      ) : null}
    </div>
  );
}

// Bölüm başlıkları: bazı bölümler Meydan Okuma / Basın Toplantısı gibi renkli banner alır.
const SECTION_BANNERS: { match: string; icon: string; from: string; to: string; ink: string; sub: string; note?: string }[] = [
  { match: "Puan Durumu", icon: "🏆", from: "#0b2e22", to: "#1d7a57", ink: "#b9f0d4", sub: "Genel sıralama, haftanın en iyileri ve yükselenler." },
  { match: "Veri-Grafik", icon: "📈", from: "#3a0b1f", to: "#b0264f", ink: "#ffd0de", sub: "Sıralama yarışı, haftalık sıralama ve puan yarışı grafikleri." },
  { match: "Takımlar Mercek Altında", icon: "🔍", from: "#1c1c1c", to: "#6b4a1f", ink: "#ffe9b8", sub: "Bu hafta her takımın kadrosunda neler oldu? Hap bilgiler." },
  { match: "Kadro Köşesi", icon: "👕", from: "#0b2b3f", to: "#1e6a94", ink: "#bfe6ff", sub: "Haftanın oyuncusu, karması ve kadroların gözdeleri." },
  { match: "Diziliş Servisi", icon: "📋", from: "#1d2433", to: "#4a5a7a", ink: "#d6e0f5", sub: "Hangi takım hangi dizilişle sahaya çıktı?" },
  { match: "Tahmin Köşesi", icon: "🔮", from: "#25083f", to: "#6a2fb0", ink: "#e3ccff", sub: "Skor tahminleri ve haftanın en başarılı kahinleri.", note: "Not: Tahmin puanları lig sıralamasına etki etmez. Tamamen keyfi, eğlence amaçlı bir hesaplamadır." },
  { match: "Tribün Sloganları", icon: "📣", from: "#4a2005", to: "#c8601a", ink: "#ffd9b3", sub: "Takımların yeni sloganları, tepkini ver." },
  { match: "Sezon Rekorları", icon: "🏅", from: "#3a2a05", to: "#a8800f", ink: "#ffeaa0", sub: "Sezonun rekorları bir arada." },
];


// Yazı rengi: koyu zeminde beyaz, açık zeminde siyah.
function readableOn(hex: string): string {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const r = parseInt(n.slice(0, 2), 16), g = parseInt(n.slice(2, 4), 16), b = parseInt(n.slice(4, 6), 16);
  if ([r, g, b].some((x) => isNaN(x))) return "#ffffff";
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#1a1a1a" : "#ffffff";
}

// Takımlar Mercek Altında: her takım için haftanın hap bilgileri (kart görünümü).
function LensCards({ story, weekNumber }: { story: Story; weekNumber?: number }) {
  const ICON = { warn: "⚠️", good: "✅", info: "🔎" } as const;
  const TONE = { warn: "font-bold text-red-800", good: "font-bold text-green-800", info: "text-charcoal" } as const;
  return (
    <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
      {story.lens?.map((c) => {
        const ink = readableOn(c.team.color1);
        return (
          <div key={c.team.userId} className="overflow-hidden rounded-sm border border-charcoal/15 bg-white">
            <div className="flex items-center gap-2 px-2.5 py-2" style={{ background: c.team.color1, color: ink }}>
              <TeamEmblem emblem={c.team.emblem} color1={c.team.color1} color2={c.team.color2} size={28} />
              <b className="min-w-0 break-words font-serif text-[15px] leading-tight">{c.team.name}</b>
              <span
                className="ml-auto flex-none rounded-full px-2 py-0.5 text-[11px] font-bold"
                style={{ background: ink === "#ffffff" ? "rgba(0,0,0,0.3)" : "rgba(255,255,255,0.55)" }}
              >
                {c.points} puan{c.rank > 0 ? ` · ${c.rank}. sıra` : ""}
                {c.move !== 0 ? (c.move > 0 ? ` (↑${c.move})` : ` (↓${-c.move})`) : ""}
              </span>
            </div>
            <ul className="flex flex-col gap-1.5 px-3 py-2.5 text-[12.5px] leading-snug">
              {c.items.map((it, i) => (
                <li key={i} className="flex gap-2">
                  <span className="w-[18px] flex-none">{ICON[it.tone]}</span>
                  <span className={TONE[it.tone]}>
                    {it.text}
                    {it.sub && <span className="block text-[11.5px] font-normal text-charcoal/60">{it.sub}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {weekNumber ? (
        <div className="flex justify-end sm:col-span-2">
          <ShareMenu info={shareInfoOf(story, weekNumber)} />
        </div>
      ) : null}
    </div>
  );
}

function SectionHead({ title }: { title: string }) {
  const b = SECTION_BANNERS.find((x) => title.startsWith(x.match));
  if (!b) {
    return (
      <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
        {title}
        <span className="h-px flex-1 bg-charcoal/30" />
      </div>
    );
  }
  return (
    <div
      className="mb-3 flex items-center gap-3.5 rounded-sm p-4"
      style={{ background: `linear-gradient(135deg, ${b.from}, ${b.to})`, color: b.ink }}
    >
      <span className="text-4xl leading-none">{b.icon}</span>
      <div>
        <div className="font-serif text-xl font-bold uppercase tracking-wide text-[#ffe9a6]">{title}</div>
        <p className="mt-0.5 text-xs opacity-90">{b.sub}</p>
        {b.note && <p className="mt-1.5 text-[11px] italic opacity-80">{b.note}</p>}
      </div>
    </div>
  );
}

export default function LigGazetesiPage() {
  const { session } = useSession();
  const [data, setData] = useState<GazeteData | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [reactions, setReactions] = useState<ReactionState>({ counts: {}, mine: {}, who: {} });
  const [reactionError, setReactionError] = useState<string | null>(null);

  useEffect(() => {
    loadGazeteData().then((d) => {
      setData(d);
      if (d.weeks.length > 0) {
        // Paylaşılan bağlantıdan (?w=<sayı>) geldiyse o sayıyı aç
        const w = Number(new URLSearchParams(window.location.search).get("w"));
        const found = d.weeks.find((x) => x.weekNumber === w);
        setSelected(found ? found.weekNumber : d.weeks[d.weeks.length - 1].weekNumber);
      }
    });
  }, []);

  // Zil / "Sana özel" kutusundan gelen yönlendirme: ilgili alana kaydır (bölüm geç yüklenebilir, kısa süre dener).
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    function scrollTo(id: string) {
      if (timer) clearInterval(timer);
      let tries = 0;
      timer = setInterval(() => {
        const el = document.getElementById(id);
        tries += 1;
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "start" });
          clearInterval(timer);
        } else if (tries > 25) clearInterval(timer);
      }, 150);
    }
    const onEvent = (e: Event) => scrollTo((e as CustomEvent<string>).detail);
    window.addEventListener(GAZETE_SCROLL, onEvent);
    if (data && window.location.hash.startsWith("#arena-")) scrollTo(window.location.hash.slice(1));
    return () => {
      window.removeEventListener(GAZETE_SCROLL, onEvent);
      if (timer) clearInterval(timer);
    };
  }, [data]);

  const issue = useMemo(
    () => (data && selected !== null ? buildIssue(data, selected) : null),
    [data, selected]
  );

  const meId = session?.user.id;
  const arenaShown =
    !!data && !!meId && selected !== null && data.weeks.length > 0 && selected === data.weeks[data.weeks.length - 1].weekNumber;
  // Güncel sayı mı? (Teknik direktör değerlendirmesi yalnızca güncel sayıda düzenlenir.)
  const isLatest = !!data && data.weeks.length > 0 && selected === data.weeks[data.weeks.length - 1].weekNumber;

  async function saveStatement(st: NonNullable<Story["statement"]>, userId: string, text: string): Promise<string | null> {
    if (!meId || meId !== userId) return "Bu alanı yalnızca takımın sahibi yazabilir.";
    const { error } = await supabase
      .from("gazete_statements")
      .upsert(
        { user_id: userId, gameweek_id: st.weekId, kind: st.kind, body: text.slice(0, 300), updated_at: new Date().toISOString() },
        { onConflict: "user_id,gameweek_id,kind" }
      );
    if (error) return "Kaydedilemedi, tekrar dene.";
    setData((prev) => {
      if (!prev) return prev;
      const m = new Map(prev.statements);
      m.set(`${st.kind}:${st.weekId}:${userId}`, text);
      return { ...prev, statements: m };
    });
    return null;
  }

  const challengeStories = issue?.sections.find((sec) => sec.title === "Meydan Okuma")?.stories ?? [];
  const pressStories = issue?.sections.find((sec) => sec.title === "Basın Toplantısı")?.stories ?? [];
  const nameOf = (userId: string) => data?.teams.get(userId)?.name ?? "Bir takım";

  // Seçili sayının tepkilerini yükle.
  useEffect(() => {
    if (selected === null) return;
    let cancelled = false;
    fetchReactions(selected, meId).then((r) => {
      if (!cancelled) setReactions(r);
    });
    return () => {
      cancelled = true;
    };
  }, [selected, meId]);

  async function handleReact(storyId: string, r: ReactionId) {
    if (!meId || selected === null) return;
    const prev = reactions;
    const current = prev.mine[storyId];
    const next: ReactionState = { counts: { ...prev.counts }, mine: { ...prev.mine }, who: { ...prev.who } };
    const c = { ...(next.counts[storyId] ?? {}) };
    if (current) c[current] = Math.max(0, (c[current] ?? 1) - 1);
    if (current === r) {
      delete next.mine[storyId];
    } else {
      c[r] = (c[r] ?? 0) + 1;
      next.mine[storyId] = r;
    }
    next.counts[storyId] = c;
    next.who[storyId] = [
      ...(prev.who[storyId] ?? []).filter((x) => x.userId !== meId),
      ...(current === r ? [] : [{ userId: meId, reaction: r }]),
    ];
    setReactions(next); // anında göster, hata olursa geri al
    setReactionError(null);
    const err = await setReaction(meId, selected, storyId, current === r ? null : r);
    if (err) {
      setReactions(prev);
      setReactionError("Tepki kaydedilemedi, tekrar dene.");
    }
  }

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-3xl px-3 py-4 sm:px-6 sm:py-6">
        <div className="rounded-xl bg-[#f3ecd9] p-4 text-charcoal sm:p-6">
          <div className="mb-3 rounded-lg bg-[radial-gradient(circle_at_30%_20%,#f7f0db,#e8dcb8_70%,#d9c999)] p-3 shadow-[inset_0_0_40px_rgba(138,106,42,0.25)]">
            <div className="relative border-2 border-charcoal px-2 pb-1.5 pt-3 text-center outline outline-1 outline-offset-[3px] outline-charcoal sm:px-4">
              {issue && (
                <span className="absolute right-1.5 top-1 rotate-12 rounded-[3px] border-2 border-[#b3261e] px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.1em] text-[#b3261e] opacity-85 sm:right-3 sm:top-2 sm:text-xs">
                  SAYI {issue.weekNumber}
                </span>
              )}
              <div
                className={`${mastheadFont.className} text-5xl leading-none tracking-[0.01em] [text-shadow:1px_1px_0_rgba(26,26,26,0.13)] sm:text-6xl`}
              >
                Lig Gazetesi
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-charcoal pt-1 text-[11px] text-charcoal/80">
                <span>4 Büyükler Fantasy</span>
                <span>{issue ? `✦ Sayı: ${issue.weekNumber} ✦` : ""}</span>
                <span>{issue?.weekName ?? ""}</span>
              </div>
            </div>
          </div>

          {!data && <p className="py-10 text-center text-sm text-charcoal/60">Gazete basılıyor…</p>}

          {data && data.weeks.length === 0 && (
            <p className="py-10 text-center text-sm text-charcoal/60">
              İlk sayı, ilk hafta tamamlandığında çıkacak.
            </p>
          )}

          {data && data.weeks.length > 0 && (
            <label className="mt-3 flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal/60">Arşiv</span>
              <select
                value={selected ?? ""}
                onChange={(e) => setSelected(Number(e.target.value))}
                className="min-w-[9rem] rounded-md border border-charcoal/40 bg-white/70 px-3 py-1.5 text-sm font-semibold text-charcoal outline-none focus:border-charcoal"
              >
                {[...data.weeks].reverse().map((w, i) => (
                  <option key={w.id} value={w.weekNumber}>
                    {w.weekNumber}. sayı{i === 0 ? " (güncel)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}

          {issue?.hero && (
            <div className="mt-4 border-b-2 border-charcoal pb-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-red-700">
                {issue.hero.kicker}
              </div>
              <h2 className="mt-1 font-serif text-2xl font-black leading-tight sm:text-3xl">
                <Headline parts={issue.hero.headline} />
              </h2>
              {issue.hero.peak && (
                <div className="mt-3">
                  <LeaderPeak leader={issue.hero.peak.leader} second={issue.hero.peak.second} gap={issue.hero.peak.gap} />
                </div>
              )}
              <div className="mt-3 flex items-center gap-3">
                {issue.hero.team && (
                  <TeamEmblem
                    emblem={issue.hero.team.emblem}
                    color1={issue.hero.team.color1}
                    color2={issue.hero.team.color2}
                    size={48}
                  />
                )}
                {issue.hero.deck && <p className="text-sm text-charcoal/75">{issue.hero.deck}</p>}
                {issue.hero.bigNumber && (
                  <div className="ml-auto flex-none text-right font-serif text-4xl font-black leading-none">
                    {issue.hero.bigNumber}
                    <small className="mt-1 block font-sans text-[10px] font-medium text-charcoal/60">
                      {issue.hero.bigLabel}
                    </small>
                  </div>
                )}
              </div>
              {issue.hero.stats && (
                <div className="mt-3 grid grid-cols-2 border-y border-charcoal sm:grid-cols-4">
                  {issue.hero.stats.map((st) => (
                    <div key={st.label} className="border-r border-charcoal/20 px-1.5 py-2 text-center last:border-r-0">
                      <b className="block font-serif text-2xl leading-tight">{st.value}</b>
                      <small className="text-[10px] uppercase tracking-wide text-charcoal/65">{st.label}</small>
                    </div>
                  ))}
                </div>
              )}
              {issue.hero.statement && issue.hero.team && (
                <div className="mt-3">
                  <TdStatement
                    key={`${issue.hero.statement.kind}-${issue.hero.statement.weekId}`}
                    statement={issue.hero.statement}
                    team={issue.hero.team}
                    meId={meId}
                    canEdit={isLatest}
                    onSave={(st, text) => saveStatement(st, issue.hero!.team!.userId, text)}
                  />
                </div>
              )}
              <ReactionBar storyId={issue.hero.id} state={reactions} canReact={!!meId} onReact={handleReact} nameOf={nameOf} />
              <div className="mt-1 flex justify-end">
                <ShareMenu info={shareInfoOf(issue.hero, issue.weekNumber)} />
              </div>
            </div>
          )}

          {reactionError && <p className="mt-2 text-center text-xs text-red-700">{reactionError}</p>}
          {data && !meId && data.weeks.length > 0 && (
            <p className="mt-2 text-center text-[11px] text-charcoal/60">Habere tepki vermek için giriş yap.</p>
          )}

          {data && meId && <GazeteInbox meId={meId} />}

          {issue?.sections.filter((sec) => !(arenaShown && (sec.title === "Basın Toplantısı" || sec.title === "Meydan Okuma"))).map((sec) => (
            <Fragment key={sec.title}>
              {/* Veri-Grafik: Kadro Köşesi'nin hemen üstünde; Lig Sıralaması'ndaki grafiklerin aynısı. */}
              {sec.title.startsWith("Kadro Köşesi") && selected !== null && selected >= 2 && (
                <section className="mt-5">
                  <SectionHead title="Veri-Grafik" />
                  <div className="rounded-sm border border-charcoal/15 bg-white/60 p-3">
                    <TeamsRaceChart
                      startWeek={1}
                      endWeek={selected}
                      subtitle={`Haftalar 1–${selected}`}
                      meId={meId}
                    />
                  </div>
                </section>
              )}
              <section className="mt-5">
                <SectionHead title={sec.title} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {sec.stories.map((s) =>
                    s.lens ? (
                      <LensCards key={s.id} story={s} weekNumber={issue?.weekNumber} />
                    ) : (
                      <StoryCard key={s.id} story={s} meId={meId} reactions={reactions} onReact={handleReact} nameOf={nameOf} canEdit={isLatest} onSaveStatement={saveStatement} weekNumber={issue?.weekNumber} />
                    )
                  )}
                </div>
              </section>
            </Fragment>
          ))}

          {arenaShown && (
            <GazeteArena
              meId={meId!}
              teams={[...data!.teams.values()]}
              challengeSlot={
                challengeStories.length > 0 ? (
                  <div className="mb-3 grid grid-cols-1 gap-3">
                    {challengeStories.map((s) => (
                      <StoryCard key={s.id} story={s} meId={meId} reactions={reactions} onReact={handleReact} nameOf={nameOf} canEdit={isLatest} onSaveStatement={saveStatement} weekNumber={issue?.weekNumber} />
                    ))}
                  </div>
                ) : undefined
              }
              pressSlot={
                pressStories.length > 0 ? (
                  <div className="mb-3 grid grid-cols-1 gap-3">
                    {pressStories.map((s) => (
                      <StoryCard key={s.id} story={s} meId={meId} reactions={reactions} onReact={handleReact} nameOf={nameOf} canEdit={isLatest} onSaveStatement={saveStatement} weekNumber={issue?.weekNumber} />
                    ))}
                  </div>
                ) : undefined
              }
            />
          )}
        </div>
      </main>
    </>
  );
}
