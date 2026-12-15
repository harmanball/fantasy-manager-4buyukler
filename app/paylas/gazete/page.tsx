import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

interface Props {
  searchParams: Promise<{ s?: string; n?: string; k?: string; h?: string; d?: string }>;
}

async function resolveSiteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? "4buyukler.vercel.app";
  const protocol = host.includes("localhost") ? "http" : "https";
  return `${protocol}://${host}`;
}

const clean = (v: string | undefined, max: number) => (v ?? "").slice(0, max);

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const sp = await searchParams;
  const k = clean(sp.k, 60);
  const h = clean(sp.h, 140);
  const d = clean(sp.d, 200);
  const n = clean(sp.n, 4);
  const origin = await resolveSiteOrigin();

  const title = h.replace(/\*/g, "") || "Lig Gazetesi";
  const description = `Lig Gazetesi${n ? ` · ${n}. sayı` : ""}${k ? ` · ${k}` : ""}`;
  const q = new URLSearchParams({ k, h, n });
  if (d) q.set("d", d);
  const imageUrl = `${origin}/api/og/gazete?${q.toString()}`;

  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: imageUrl, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [imageUrl] },
  };
}

export default async function PaylasGazetePage({ searchParams }: Props) {
  const sp = await searchParams;
  const k = clean(sp.k, 60);
  const h = clean(sp.h, 140);
  const d = clean(sp.d, 200);
  const n = clean(sp.n, 4);
  const parts = h.split("*");

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="text-xs uppercase tracking-wide text-foreground/50">Lig Gazetesi{n ? ` · ${n}. sayı` : ""}</p>
      {k && <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">{k}</p>}
      <h1 className="font-serif text-2xl font-black leading-tight">
        {parts.map((p, i) => (i % 2 === 1 ? <span key={i} className="text-red-700">{p}</span> : <span key={i}>{p}</span>))}
      </h1>
      {d && <p className="text-sm text-foreground/70">{d}</p>}
      <Link
        href={n ? `/lig-gazetesi?w=${encodeURIComponent(n)}` : "/lig-gazetesi"}
        className="mt-2 rounded-lg bg-gold px-5 py-2.5 text-sm font-bold text-charcoal"
      >
        Gazetenin tamamını oku
      </Link>
    </main>
  );
}
