type BlossomKind = "petal" | "phka-sla" | "blossom";

interface FallingItem {
  readonly kind: BlossomKind;
  readonly left: string;
  readonly size: number;
  readonly duration: string;
  readonly delay: string;
  readonly sway: string;
  readonly tint: string;
  readonly opacity: number;
  readonly flip: number;
}

/**
 * Abundant, deterministic Khmer wedding floral shower:
 * - `phka-sla`: Traditional Cambodian areca palm blossom sprigs (ផ្កាស្លា)
 * - `blossom`: Ivory/gold jasmine-style wedding flowers
 * - `petal`: Tumbling blush, white, lilac, and champagne petals
 */
const ITEMS: ReadonlyArray<FallingItem> = [
  // Left side (softly tinted so they show clearly on the light canvas)
  {
    kind: "phka-sla",
    left: "2%",
    size: 28,
    duration: "14s",
    delay: "0s",
    sway: "26px",
    tint: "#d9b95f",
    opacity: 0.78,
    flip: 1,
  },
  {
    kind: "petal",
    left: "5%",
    size: 16,
    duration: "11.5s",
    delay: "-3s",
    sway: "32px",
    tint: "#f5d0fe",
    opacity: 0.78,
    flip: -1,
  },
  {
    kind: "blossom",
    left: "8%",
    size: 20,
    duration: "13s",
    delay: "-7s",
    sway: "-24px",
    tint: "#fde68a",
    opacity: 0.76,
    flip: 1,
  },
  {
    kind: "petal",
    left: "11%",
    size: 14,
    duration: "10.5s",
    delay: "-1.5s",
    sway: "28px",
    tint: "#fbcfe8",
    opacity: 0.75,
    flip: 1,
  },
  {
    kind: "phka-sla",
    left: "14%",
    size: 24,
    duration: "15.5s",
    delay: "-9s",
    sway: "-30px",
    tint: "#e2c46d",
    opacity: 0.72,
    flip: -1,
  },
  {
    kind: "petal",
    left: "17%",
    size: 18,
    duration: "12.5s",
    delay: "-5s",
    sway: "22px",
    tint: "#ddd6fe",
    opacity: 0.7,
    flip: 1,
  },
  {
    kind: "blossom",
    left: "21%",
    size: 18,
    duration: "14.2s",
    delay: "-2s",
    sway: "-26px",
    tint: "#e9d5ff",
    opacity: 0.72,
    flip: -1,
  },
  {
    kind: "petal",
    left: "24%",
    size: 15,
    duration: "11.2s",
    delay: "-8.5s",
    sway: "30px",
    tint: "#fecdd3",
    opacity: 0.72,
    flip: 1,
  },
  {
    kind: "phka-sla",
    left: "27%",
    size: 26,
    duration: "16s",
    delay: "-4s",
    sway: "24px",
    tint: "#cfa94c",
    opacity: 0.68,
    flip: -1,
  },
  {
    kind: "petal",
    left: "30%",
    size: 13,
    duration: "10.8s",
    delay: "-6.5s",
    sway: "-20px",
    tint: "#c4b5fd",
    opacity: 0.66,
    flip: 1,
  },
  {
    kind: "blossom",
    left: "33%",
    size: 22,
    duration: "13.8s",
    delay: "-11s",
    sway: "34px",
    tint: "#f5d0fe",
    opacity: 0.68,
    flip: -1,
  },
  {
    kind: "petal",
    left: "36%",
    size: 16,
    duration: "12s",
    delay: "-0.8s",
    sway: "-28px",
    tint: "#f9a8d4",
    opacity: 0.68,
    flip: 1,
  },
  {
    kind: "phka-sla",
    left: "39%",
    size: 25,
    duration: "14.8s",
    delay: "-6s",
    sway: "22px",
    tint: "#d9b95f",
    opacity: 0.66,
    flip: 1,
  },
  {
    kind: "petal",
    left: "42%",
    size: 14,
    duration: "11.6s",
    delay: "-10s",
    sway: "-24px",
    tint: "#e0e7ff",
    opacity: 0.72,
    flip: -1,
  },
  {
    kind: "blossom",
    left: "45%",
    size: 19,
    duration: "13.4s",
    delay: "-3.5s",
    sway: "26px",
    tint: "#fde68a",
    opacity: 0.7,
    flip: 1,
  },
  {
    kind: "petal",
    left: "48%",
    size: 17,
    duration: "12.2s",
    delay: "-7.5s",
    sway: "-30px",
    tint: "#fbcfe8",
    opacity: 0.74,
    flip: -1,
  },

  // Right side (bright ivory, champagne & warm gold Phka Sla over the 3D hero)
  {
    kind: "phka-sla",
    left: "52%",
    size: 30,
    duration: "13.5s",
    delay: "-1s",
    sway: "28px",
    tint: "#fef08a",
    opacity: 0.9,
    flip: 1,
  },
  {
    kind: "petal",
    left: "55%",
    size: 18,
    duration: "10.6s",
    delay: "-5.5s",
    sway: "-26px",
    tint: "#ffffff",
    opacity: 0.88,
    flip: -1,
  },
  {
    kind: "blossom",
    left: "58%",
    size: 22,
    duration: "12.8s",
    delay: "-9.2s",
    sway: "32px",
    tint: "#fffbeb",
    opacity: 0.9,
    flip: 1,
  },
  {
    kind: "petal",
    left: "61%",
    size: 15,
    duration: "11.4s",
    delay: "-2.8s",
    sway: "-22px",
    tint: "#f5d0fe",
    opacity: 0.84,
    flip: -1,
  },
  {
    kind: "phka-sla",
    left: "64%",
    size: 28,
    duration: "15.2s",
    delay: "-6.8s",
    sway: "34px",
    tint: "#fde68a",
    opacity: 0.88,
    flip: -1,
  },
  {
    kind: "petal",
    left: "67%",
    size: 19,
    duration: "12.1s",
    delay: "-0.4s",
    sway: "-28px",
    tint: "#ffffff",
    opacity: 0.9,
    flip: 1,
  },
  {
    kind: "blossom",
    left: "70%",
    size: 24,
    duration: "14s",
    delay: "-8s",
    sway: "24px",
    tint: "#fef3c7",
    opacity: 0.92,
    flip: -1,
  },
  {
    kind: "petal",
    left: "73%",
    size: 14,
    duration: "10.2s",
    delay: "-4.5s",
    sway: "-24px",
    tint: "#fce7f3",
    opacity: 0.85,
    flip: 1,
  },
  {
    kind: "phka-sla",
    left: "76%",
    size: 32,
    duration: "14.4s",
    delay: "-11.5s",
    sway: "30px",
    tint: "#fde047",
    opacity: 0.88,
    flip: 1,
  },
  {
    kind: "petal",
    left: "79%",
    size: 16,
    duration: "11.8s",
    delay: "-3.2s",
    sway: "-32px",
    tint: "#ffffff",
    opacity: 0.9,
    flip: -1,
  },
  {
    kind: "blossom",
    left: "82%",
    size: 20,
    duration: "13.2s",
    delay: "-7.2s",
    sway: "28px",
    tint: "#fff7ed",
    opacity: 0.88,
    flip: 1,
  },
  {
    kind: "phka-sla",
    left: "85%",
    size: 29,
    duration: "15.8s",
    delay: "-2.2s",
    sway: "-26px",
    tint: "#fef08a",
    opacity: 0.9,
    flip: -1,
  },
  {
    kind: "petal",
    left: "88%",
    size: 18,
    duration: "11s",
    delay: "-9.8s",
    sway: "24px",
    tint: "#f5d0fe",
    opacity: 0.84,
    flip: 1,
  },
  {
    kind: "blossom",
    left: "91%",
    size: 23,
    duration: "12.6s",
    delay: "-5.2s",
    sway: "-22px",
    tint: "#ffffff",
    opacity: 0.92,
    flip: -1,
  },
  {
    kind: "phka-sla",
    left: "94%",
    size: 26,
    duration: "14.6s",
    delay: "-8.8s",
    sway: "20px",
    tint: "#fde68a",
    opacity: 0.86,
    flip: 1,
  },
  {
    kind: "petal",
    left: "97%",
    size: 15,
    duration: "13.1s",
    delay: "-1.8s",
    sway: "-26px",
    tint: "#fef3c7",
    opacity: 0.82,
    flip: -1,
  },
];

const SPARKLES: ReadonlyArray<{
  readonly left: string;
  readonly top: string;
  readonly size: number;
  readonly delay: string;
  readonly duration: string;
  readonly color: string;
}> = [
  { left: "9%", top: "20%", size: 5, delay: "0s", duration: "3.1s", color: "#fbbf24" },
  { left: "18%", top: "68%", size: 4, delay: "-1.4s", duration: "3.7s", color: "#a78bfa" },
  { left: "34%", top: "14%", size: 5, delay: "-0.7s", duration: "3.4s", color: "#f472b6" },
  { left: "44%", top: "76%", size: 4, delay: "-2.1s", duration: "3.9s", color: "#818cf8" },
  { left: "53%", top: "22%", size: 6, delay: "-0.4s", duration: "3.2s", color: "#fef08a" },
  { left: "60%", top: "54%", size: 5, delay: "-1.7s", duration: "3.8s", color: "#ffffff" },
  { left: "66%", top: "12%", size: 6, delay: "-2.4s", duration: "3.5s", color: "#fde68a" },
  { left: "71%", top: "38%", size: 5, delay: "-1.0s", duration: "4.0s", color: "#f5d0fe" },
  { left: "78%", top: "20%", size: 6, delay: "-0.9s", duration: "3.3s", color: "#fde047" },
  { left: "83%", top: "62%", size: 5, delay: "-2.0s", duration: "3.6s", color: "#ffffff" },
  { left: "89%", top: "34%", size: 6, delay: "-1.2s", duration: "4.1s", color: "#fde68a" },
  { left: "93%", top: "74%", size: 5, delay: "-0.5s", duration: "3.4s", color: "#fef08a" },
  { left: "63%", top: "86%", size: 5, delay: "-1.9s", duration: "3.7s", color: "#e0e7ff" },
  { left: "75%", top: "82%", size: 4, delay: "-2.6s", duration: "3.2s", color: "#fde68a" },
];

function PhkaSlaIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className="drop-shadow-[0_4px_10px_rgba(202,138,4,0.35)]"
    >
      {/* Curved golden-cream areca blossom stem */}
      <path
        d="M16 3C16 9 15 15 16 28"
        stroke={tint}
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.9"
      />
      <path
        d="M16 10C12 12 9 15 8 19"
        stroke={tint}
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />
      <path
        d="M16 11C20 13 23 16 24 20"
        stroke={tint}
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />
      {/* Traditional Phka Sla buds clustered along the sprig */}
      <ellipse cx="16" cy="5.5" rx="2.6" ry="3.4" fill="#fffbeb" stroke={tint} strokeWidth="0.7" />
      <ellipse cx="11.5" cy="11.5" rx="2.3" ry="3" transform="rotate(-28 11.5 11.5)" fill={tint} />
      <ellipse cx="20.5" cy="12" rx="2.3" ry="3" transform="rotate(28 20.5 12)" fill="#fffbeb" />
      <ellipse
        cx="8.5"
        cy="17.5"
        rx="2.2"
        ry="3"
        transform="rotate(-40 8.5 17.5)"
        fill="#fef3c7"
        stroke={tint}
        strokeWidth="0.6"
      />
      <ellipse cx="23.5" cy="18.2" rx="2.2" ry="3" transform="rotate(40 23.5 18.2)" fill={tint} />
      <ellipse
        cx="13.5"
        cy="19.5"
        rx="2.1"
        ry="2.8"
        transform="rotate(-15 13.5 19.5)"
        fill="#ffffff"
      />
      <ellipse
        cx="18.8"
        cy="20.2"
        rx="2.1"
        ry="2.8"
        transform="rotate(15 18.8 20.2)"
        fill="#fef3c7"
      />
      <ellipse cx="16" cy="26.2" rx="2.3" ry="3.1" fill="#fffbeb" stroke={tint} strokeWidth="0.6" />
    </svg>
  );
}

function BlossomIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      className="drop-shadow-[0_4px_8px_rgba(190,24,93,0.22)]"
    >
      <circle cx="14" cy="7.5" r="4.6" fill={tint} fillOpacity="0.95" />
      <circle cx="20.2" cy="12" r="4.6" fill={tint} fillOpacity="0.92" />
      <circle cx="17.8" cy="19.2" r="4.6" fill={tint} fillOpacity="0.95" />
      <circle cx="10.2" cy="19.2" r="4.6" fill={tint} fillOpacity="0.92" />
      <circle cx="7.8" cy="12" r="4.6" fill={tint} fillOpacity="0.95" />
      <circle cx="14" cy="14" r="3" fill="#f59e0b" />
      <circle cx="14" cy="14" r="1.4" fill="#fef9c3" />
    </svg>
  );
}

function PetalIcon({ size, tint }: { readonly size: number; readonly tint: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="drop-shadow-[0_4px_8px_rgba(219,39,119,0.22)]"
    >
      <path
        d="M12 2C7.5 6 4 10.5 6.5 16.5C8 20 11 22 12 22C13 22 16 20 17.5 16.5C20 10.5 16.5 6 12 2Z"
        fill={tint}
        fillOpacity="0.92"
      />
      <path d="M12 5C10.5 9.5 10.8 14 12 19" stroke="#ffffff" strokeOpacity="0.6" />
    </svg>
  );
}

/**
 * Decorative abundant falling wedding flowers, Khmer Phka Sla (ផ្កាស្លា), and sparkles for `/login`.
 * Deterministic (SSR-safe), non-interactive, and hidden for reduced-motion users.
 */
export function WeddingPetals() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 overflow-hidden motion-reduce:hidden"
    >
      {ITEMS.map((item, index) => (
        <span
          key={index}
          className="wgms-petal absolute -top-10"
          style={{
            left: item.left,
            opacity: item.opacity,
            animationDuration: item.duration,
            animationDelay: item.delay,
            ["--wgms-sway" as string]: item.sway,
            ["--wgms-flip" as string]: item.flip,
          }}
        >
          {item.kind === "phka-sla" ? (
            <PhkaSlaIcon size={item.size} tint={item.tint} />
          ) : item.kind === "blossom" ? (
            <BlossomIcon size={item.size} tint={item.tint} />
          ) : (
            <PetalIcon size={item.size} tint={item.tint} />
          )}
        </span>
      ))}

      {SPARKLES.map((sparkle, index) => (
        <span
          key={index}
          className="wgms-sparkle absolute rounded-full"
          style={{
            left: sparkle.left,
            top: sparkle.top,
            width: sparkle.size,
            height: sparkle.size,
            backgroundColor: sparkle.color,
            boxShadow: `0 0 ${sparkle.size * 2.5}px ${sparkle.color}`,
            animationDelay: sparkle.delay,
            animationDuration: sparkle.duration,
          }}
        />
      ))}
    </div>
  );
}
