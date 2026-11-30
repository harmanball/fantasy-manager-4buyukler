export type EmblemId =
  | "shield"
  | "star"
  | "crown"
  | "ball"
  | "lion"
  | "lightning"
  | "flame"
  | "trophy"
  | "eagle"
  | "wolf"
  | "diamond"
  | "target"
  | "shield_fr"
  | "shield_es"
  | "shield_de"
  | "banner"
  | "hexagon"
  | "lozenge"
  | "oval"
  | "armor"
  | "moon"
  | "sun"
  | "heart"
  | "sword"
  | "mountain"
  | "castle"
  | "paw"
  | "cross"
  | "chevron"
  | "stripes"
  | "split"
  | "checker"
  | "pentagon"
  | "octagon"
  | "triangle"
  | "ring"
  // Harfli amblem (isteğe bağlı): "harf:<şekil>:<yazı>", ör. "harf:altigen:SB".
  // Ayrıntı: lib/letterEmblem.ts
  | `harf:${string}`;

export const EMBLEMS: { id: EmblemId; label: string }[] = [
  { id: "shield", label: "Kalkan" },
  { id: "star", label: "Yıldız" },
  { id: "crown", label: "Taç" },
  { id: "ball", label: "Top" },
  { id: "lion", label: "Aslan" },
  { id: "lightning", label: "Yıldırım" },
  { id: "flame", label: "Alev" },
  { id: "trophy", label: "Kupa" },
  { id: "eagle", label: "Kartal" },
  { id: "wolf", label: "Kurt" },
  { id: "diamond", label: "Elmas" },
  { id: "target", label: "Hedef" },
  { id: "shield_fr", label: "Fransız Kalkan" },
  { id: "shield_es", label: "İspanyol Kalkan" },
  { id: "shield_de", label: "Alman Kalkan" },
  { id: "banner", label: "Şerit" },
  { id: "hexagon", label: "Altıgen" },
  { id: "lozenge", label: "Baklava" },
  { id: "oval", label: "Oval" },
  { id: "armor", label: "Zırh" },
  { id: "moon", label: "Ay Yıldız" },
  { id: "sun", label: "Güneş" },
  { id: "heart", label: "Kalp" },
  { id: "sword", label: "Kılıç" },
  { id: "mountain", label: "Dağ" },
  { id: "castle", label: "Kale" },
  { id: "paw", label: "Pati" },
  { id: "cross", label: "Haç" },
  { id: "chevron", label: "Çatı" },
  { id: "stripes", label: "Çizgili" },
  { id: "split", label: "Çapraz" },
  { id: "checker", label: "Dama" },
  { id: "pentagon", label: "Beşgen" },
  { id: "octagon", label: "Sekizgen" },
  { id: "triangle", label: "Üçgen" },
  { id: "ring", label: "Halka" },
];

export const DEFAULT_EMBLEM: EmblemId = "shield";
export const DEFAULT_COLOR1 = "#123524";
export const DEFAULT_COLOR2 = "#E8C766";
