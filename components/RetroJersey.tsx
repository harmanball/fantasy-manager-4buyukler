import { useId } from "react";
import { TEAMS, TeamCode } from "@/lib/teams";

// Retro (70'ler) forma: yakalı, bağcıklı, kol manşetli, çapraz şeritli.
// Takım renkleri TEAMS.c1 / c2'den gelir.
const BODY = "M12 4 L16 6 Q20 9 24 6 L28 4 L38 10 L34 18 L30 16 L30 36 L10 36 L10 16 L6 18 L2 10 Z";

export function RetroJersey({ team, size = 56 }: { team: TeamCode; size?: number }) {
  const id = useId().replace(/:/g, "");
  const t = TEAMS[team];
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} role="img" aria-label={`${t.name} forması`}>
      <defs>
        <clipPath id={id}>
          <path d={BODY} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect width="40" height="40" fill={t.c1} />
        <polygon points="8,0 22,0 14,40 0,40" fill={t.c2} transform="translate(7,0)" />
      </g>
      <path d="M16 6 Q20 11 24 6" fill="none" stroke={t.c2} strokeWidth="2.4" />
      <path d="M2 10 L6 18 M38 10 L34 18" stroke={t.c2} strokeWidth="2.4" />
      <path d="M20 9 V14 M18.5 11 H21.5" stroke={t.c2} strokeWidth="1" />
      <path d={BODY} fill="none" stroke="#111" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}
