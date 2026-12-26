"use client";

import { Fragment, useEffect, useState } from "react";
import { TeamEmblem } from "@/components/TeamEmblem";
import { EmblemId } from "@/lib/emblems";
import {
  Announcement,
  OptionEmblem,
  PollState,
  Voter,
  fetchAnnouncement,
  fetchOptionEmblems,
  fetchPoll,
  fetchVoters,
  markAnnouncementRead,
  submitVote,
} from "@/lib/duyuru";

function Medal() {
  return (
    <svg viewBox="0 0 100 120" className="h-[74px] w-[62px] flex-none drop-shadow-[0_3px_6px_rgba(0,0,0,0.6)]" aria-hidden="true">
      <defs>
        <radialGradient id="duyuru-medal" cx=".35" cy=".3" r=".9">
          <stop offset="0" stopColor="#fff3b0" />
          <stop offset=".55" stopColor="#d9b13f" />
          <stop offset="1" stopColor="#8d6a1c" />
        </radialGradient>
      </defs>
      <path d="M30 2h16l14 38H44zM70 2H54L40 40h16z" fill="#b3261e" />
      <path d="M38 2h8l10 28-8 6zM62 2h-8L44 30l8 6z" fill="#d3202a" />
      <circle cx="50" cy="76" r="38" fill="url(#duyuru-medal)" stroke="#6b4e10" strokeWidth="3" />
      <circle cx="50" cy="76" r="30" fill="none" stroke="#6b4e10" strokeWidth="1.5" strokeDasharray="2 3" />
      <text x="50" y="72" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="32" fill="#5a400b">
        1
      </text>
      <text x="50" y="90" textAnchor="middle" fontFamily="system-ui" fontWeight="800" fontSize="9" fill="#5a400b" letterSpacing="1">
        ŞAMPİYON
      </text>
    </svg>
  );
}

function highlight(body: string, options: string[]) {
  const labels = options.filter((o) => o.trim().length > 0);
  if (labels.length === 0) return body;
  const esc = labels.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${esc.join("|")})`, "gi");
  return body.split(re).map((part, i) =>
    labels.some((l) => l.toLowerCase() === part.toLowerCase()) ? (
      <span key={i} className="text-[#1d9bf0]">
        {part}
      </span>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    )
  );
}

const FALLBACK_COLORS = ["#b3261e", "#1d6fb8", "#7a4fb3", "#0f766e", "#b45309"];

export function AnnouncementModal({
  announcementId,
  meId,
  onClose,
  onChanged,
}: {
  announcementId: number;
  meId: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [ann, setAnn] = useState<Announcement | null | undefined>(undefined);
  const [poll, setPoll] = useState<PollState | null>(null);
  const [emblems, setEmblems] = useState<(OptionEmblem | null)[]>([]);
  const [voters, setVoters] = useState<Voter[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const a = await fetchAnnouncement(announcementId);
      if (cancelled) return;
      setAnn(a);
      if (!a) return;
      markAnnouncementRead(meId, a.id).then(() => onChanged?.());
      const [p, e] = await Promise.all([fetchPoll(a.id, a.options.length, meId), fetchOptionEmblems(a.options)]);
      if (cancelled) return;
      setPoll(p);
      setEmblems(e);
      if (p.mine !== null) fetchVoters(a.id).then((v) => !cancelled && setVoters(v));
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announcementId, meId]);

  async function vote(i: number) {
    if (!ann || !poll || poll.mine !== null || busy) return;
    setBusy(true);
    setErr(null);
    const msg = await submitVote(ann.id, meId, i);
    if (msg) setErr("Oy kaydedilemedi. Biraz sonra tekrar dene.");
    setPoll(await fetchPoll(ann.id, ann.options.length, meId));
    setVoters(await fetchVoters(ann.id));
    setBusy(false);
    onChanged?.();
  }

  const voted = poll?.mine !== null && poll?.mine !== undefined;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Duyuru"
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-[18px] bg-black px-3.5 pb-8 pt-3.5 text-[#e7e9ea] sm:max-w-md sm:rounded-[18px]"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#444] sm:hidden" />
        <button
          onClick={onClose}
          aria-label="Kapat"
          className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-sm text-white"
        >
          ✕
        </button>

        {ann === undefined && <p className="py-10 text-center text-sm text-[#71767b]">Yükleniyor…</p>}
        {ann === null && <p className="py-10 text-center text-sm text-[#71767b]">Bu duyuru artık yayında değil.</p>}

        {ann && (
          <>
            <div className="mb-2.5 flex items-center gap-2">
              <span className="flex items-center gap-1.5 rounded bg-[#d3202a] px-2 py-1 text-[11px] font-extrabold tracking-widest text-white">
                <span className="h-[7px] w-[7px] animate-pulse rounded-full bg-white" />
                SON DAKİKA
              </span>
              <span className="text-xs text-[#71767b]">Lig Gazetesi</span>
            </div>

            <div className="rounded-2xl border border-[#2f3336] p-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-11 w-11 flex-none items-center justify-center rounded-full border-2 border-[#c9a24b] bg-pitch text-xl">
                  📰
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-[15px] font-bold text-white">
                    Lig Gazetesi
                    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                      <circle cx="12" cy="12" r="10" fill="#1d9bf0" />
                      <path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                  <div className="text-[13px] text-[#71767b]">@liggazetesi</div>
                </div>
              </div>

              <p className="mt-3 text-xl font-extrabold leading-tight text-white">{ann.headline}</p>
              <p className="mt-1.5 whitespace-pre-line text-base leading-snug">{highlight(ann.body, ann.options)}</p>

              {ann.countdown_number !== null && (
                <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#3a0b0e] to-[#7a1218] px-3 py-2.5">
                  <span className="text-4xl font-black leading-none text-white">{ann.countdown_number}</span>
                  <span className="whitespace-pre-line text-[12.5px] uppercase leading-snug tracking-wide text-[#ffd9db]">
                    {ann.countdown_text}
                  </span>
                </div>
              )}

              {ann.badge_title && (
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-[#3a2f12] bg-gradient-to-br from-[#17120a] to-[#2a2110] px-3 py-2.5">
                  <Medal />
                  <div>
                    <b className="mb-0.5 block text-sm text-[#f6dd8a]">{ann.badge_title}</b>
                    <span className="text-[12.5px] leading-snug text-[#d8cfae]">{ann.badge_text}</span>
                  </div>
                </div>
              )}

              <p className="mt-3 text-base font-bold text-white">{ann.question}</p>

              <div className="mt-3 flex flex-col gap-2">
                {ann.options.map((label, i) => {
                  const pct = poll && poll.total > 0 ? Math.round((poll.counts[i] / poll.total) * 100) : 0;
                  const mine = poll?.mine === i;
                  const em = emblems[i];
                  const chips = voted ? voters.filter((v) => v.option_index === i).sort((a, b) => (a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0)) : [];
                  return (
                    <div key={i} className="flex flex-col">
                    <button
                      onClick={() => vote(i)}
                      disabled={!poll || voted || busy}
                      className={`relative flex items-center gap-2.5 overflow-hidden rounded-[10px] border-[1.5px] px-3 py-2.5 text-left text-sm font-semibold ${
                        mine ? "border-[#1d9bf0]" : "border-[#2f3336]"
                      } ${voted ? "cursor-default" : "hover:border-[#536471]"} bg-[#16181c]`}
                    >
                      <span
                        className={`absolute inset-y-0 left-0 transition-[width] duration-500 ${mine ? "bg-[#1d5d8f]" : "bg-[#1c3b53]"}`}
                        style={{ width: voted ? `${pct}%` : 0 }}
                        aria-hidden="true"
                      />
                      <span className="relative z-10 flex flex-none items-center">
                        {em ? (
                          <TeamEmblem emblem={em.emblem as EmblemId} color1={em.team_color1} color2={em.team_color2} size={30} />
                        ) : (
                          <span
                            className="flex h-[30px] w-[30px] items-center justify-center rounded-full text-xs font-extrabold text-white"
                            style={{ background: FALLBACK_COLORS[i % FALLBACK_COLORS.length] }}
                          >
                            {label.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </span>
                      <span className="relative z-10">{label}</span>
                      {mine && <span className="relative z-10 text-[#1d9bf0]">✓</span>}
                      {voted && <span className="relative z-10 ml-auto tabular-nums">%{pct}</span>}
                    </button>
                    {chips.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-1 pb-0.5 pt-2">
                        {chips.map((v) => (
                          <span
                            key={v.user_id}
                            className={`flex items-center gap-1 rounded-full border py-0.5 pl-1 pr-2 text-[11.5px] ${
                              v.user_id === meId ? "border-[#1d9bf0] bg-[#10263a] text-white" : "border-[#2f3336] bg-[#16181c] text-[#cfd3d6]"
                            }`}
                          >
                            <TeamEmblem emblem={v.emblem as EmblemId} color1={v.team_color1} color2={v.team_color2} size={18} />
                            {v.squad_name}
                            {v.user_id === meId && <span className="text-[#1d9bf0]">(sen)</span>}
                          </span>
                        ))}
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>

              <p className="mt-2.5 text-[11.5px] text-[#71767b]">
                {voted ? `${poll!.total} oy · her seçeneğin altında oy veren takımlar` : "Oyunu seç · her kullanıcı bir oy kullanabilir · oy verince kimin ne dediği açılır"}
              </p>
              {err && <p className="mt-1 text-xs text-red-400">{err}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
