"use client";

import { useState } from "react";
import { TeamEmblem } from "@/components/TeamEmblem";
import type { GazeteTeam, Story } from "@/lib/gazete";

export const MAX_STATEMENT_LENGTH = 300;

type Statement = NonNullable<Story["statement"]>;

// Teknik direktörün (takım sahibinin) röportaj tarzı değerlendirmesi:
// yayınlanmışsa sohbet balonlarıyla gösterilir; takımın sahibine ayrıca yazma alanı açılır.
export function TdStatement({
  statement,
  team,
  meId,
  canEdit,
  onSave,
}: {
  statement: Statement;
  team: GazeteTeam;
  meId?: string;
  canEdit: boolean;
  onSave: (st: Statement, text: string) => Promise<string | null>;
}) {
  const isOwner = !!meId && meId === team.userId;
  const [text, setText] = useState(statement.text ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const published = statement.text?.trim();

  async function save() {
    setBusy(true);
    setMsg(null);
    const err = await onSave(statement, text.trim());
    setBusy(false);
    setMsg(err ?? "Yayınlandı.");
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-[9.5px] font-bold uppercase tracking-[.14em] text-[#8a7a4a]">
        🎙️ Teknik direktöre mikrofon uzattık
        <span className="h-px flex-1 bg-charcoal/20" />
      </div>
      <div className="rounded-xl bg-[#e8e2d0] p-2.5">
        <div className="mb-2 flex items-end gap-2">
          <span className="flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full bg-charcoal text-[15px] text-white">🎤</span>
          <div className="max-w-[80%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-[12.5px] leading-snug">
            <small className="mb-0.5 block text-[9.5px] font-bold tracking-wider opacity-60">MUHABİR</small>
            {statement.question}
          </div>
        </div>
        <div className="flex flex-row-reverse items-end gap-2">
          <TeamEmblem emblem={team.emblem} color1={team.color1} color2={team.color2} size={30} />
          <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-pitch px-3 py-2 font-serif text-[13px] leading-snug text-white">
            <small className="mb-0.5 block font-sans text-[9.5px] font-bold uppercase tracking-wider opacity-70">
              {team.name} Tek. Dir.
            </small>
            {published ? (
              published
            ) : (
              <span className="flex items-center gap-2 font-sans text-[11.5px] text-white/65">
                <span className="flex gap-[3px]" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="inline-block h-1.5 w-1.5 animate-bounce rounded-full bg-gold"
                      style={{ animationDelay: `${i * 0.2}s` }}
                    />
                  ))}
                </span>
                henüz cevap vermedi
              </span>
            )}
          </div>
        </div>
      </div>

      {isOwner && canEdit && (
        <div className="rounded-xl border-2 border-dashed border-[#8d6bd6] bg-[#faf7ff] p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#5b2da3]">
            🎙️ Teknik direktör kürsüsü
            <span className="ml-auto text-[10px] font-semibold normal-case tracking-normal text-[#7a6aa3]">yalnızca sana görünür</span>
          </div>
          <p className="my-1.5 font-serif text-xs italic text-charcoal/70">“{statement.question}”</p>
          <textarea
            value={text}
            maxLength={MAX_STATEMENT_LENGTH}
            onChange={(e) => setText(e.target.value)}
            placeholder="Değerlendirmeni yaz…"
            className="h-16 w-full resize-none rounded-lg border-[1.5px] border-[#cdbfe8] bg-white px-2.5 py-2 text-xs outline-none focus:border-[#5b2da3]"
          />
          <div className="mt-1 flex items-center justify-between text-[10.5px] text-[#7a6aa3]">
            <span>
              {text.length} / {MAX_STATEMENT_LENGTH}
            </span>
            <button
              type="button"
              disabled={busy || text.trim().length < 3 || text.trim() === (statement.text ?? "").trim()}
              onClick={save}
              className="rounded-md bg-[#5b2da3] px-3.5 py-1.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {published ? "Güncelle" : "Yayınla"}
            </button>
          </div>
          <p className="mt-1 text-[10px] text-[#7a6aa3]">
            {msg ?? "Yayınlayınca haberde görünür; bir sonraki sayı çıkana kadar düzenleyebilirsin."}
          </p>
        </div>
      )}
    </div>
  );
}
