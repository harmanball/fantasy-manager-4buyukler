import { ImageResponse } from "next/og";

export const runtime = "edge";

const INK = "#1A1A1A";
const RED = "#B3261E";
const PAPER = "#F5F1E8";

// Gazete kupürü görünümü: çift çerçeve, künye şeridi, manşet (vurgulu kısımlar *...* içinde) ve özet.
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const kicker = (sp.get("k") ?? "").slice(0, 60);
  const headline = (sp.get("h") ?? "Lig Gazetesi").slice(0, 140);
  const deck = (sp.get("d") ?? "").slice(0, 200);
  const n = (sp.get("n") ?? "").slice(0, 4);
  const parts = headline.split("*");
  const size = headline.length > 90 ? 60 : headline.length > 60 ? 70 : 80;

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          padding: "26px",
          background: PAPER,
          color: INK,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ flex: 1, display: "flex", border: `3px solid ${INK}`, padding: 6 }}>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            border: `2px solid ${INK}`,
            padding: "30px 46px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderBottom: `3px solid ${INK}`,
              paddingBottom: 10,
              fontSize: 26,
              fontWeight: 800,
              letterSpacing: 4,
            }}
          >
            <span>LİG GAZETESİ</span>
            <span style={{ color: RED }}>{n ? `${n}. SAYI` : ""}</span>
          </div>
          {kicker && (
            <div style={{ marginTop: 26, fontSize: 26, fontWeight: 800, letterSpacing: 3, color: RED }}>
              {kicker.toLocaleUpperCase("tr")}
            </div>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", marginTop: 14, fontSize: size, fontWeight: 900, lineHeight: 1.12 }}>
            {parts.map((p, i) => (
              <span key={i} style={{ color: i % 2 === 1 ? RED : INK, whiteSpace: "pre-wrap" }}>
                {p}
              </span>
            ))}
          </div>
          {deck && <div style={{ marginTop: 20, fontSize: 30, color: "#555", lineHeight: 1.3 }}>{deck}</div>}
          <div style={{ marginTop: "auto", fontSize: 22, fontWeight: 700, letterSpacing: 4, color: "#8A7A4A" }}>
            FANTASY MANAGER · 4 BÜYÜKLER
          </div>
        </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
