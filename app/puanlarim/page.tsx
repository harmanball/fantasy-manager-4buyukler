"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Puanlarım sayfası kaldırıldı — içeriği Kadro sayfasına taşındı.
export default function PuanlarimRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/kadro");
  }, [router]);
  return null;
}
