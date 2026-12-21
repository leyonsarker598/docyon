function DocYonLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="docyon-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#047857" />
          <stop offset="55%" stopColor="#059669" />
          <stop offset="100%" stopColor="#0f766e" />
        </linearGradient>
        <linearGradient id="docyon-page" x1="18" y1="12" x2="48" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#f0f7f4" />
        </linearGradient>
      </defs>

      {/* Rounded squircle badge */}
      <rect width="64" height="64" rx="18" fill="url(#docyon-bg)" />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="16.5"
        stroke="white"
        strokeOpacity="0.28"
        strokeWidth="1.5"
      />

      {/* Back layered sheet (create/stack) */}
      <rect
        x="14"
        y="15"
        width="28"
        height="36"
        rx="5"
        fill="white"
        fillOpacity="0.28"
        transform="rotate(-8 14 15)"
      />

      {/* Front folded document page */}
      <path
        d="M21 15C21 12.7909 22.7909 11 25 11H38.5L49 21.5V47C49 49.2091 47.2091 51 45 51H25C22.7909 51 21 49.2091 21 47V15Z"
        fill="url(#docyon-page)"
      />
      {/* Corner fold */}
      <path
        d="M38.5 11V18.5C38.5 20.1569 39.8431 21.5 41.5 21.5H49L38.5 11Z"
        fill="#a7f3d0"
      />

      {/* Stylized D + Play spark (present) */}
      <path
        d="M30 27.5C30 26.6974 30.8965 26.2211 31.5618 26.6704L40.3118 32.5802C40.8998 32.9773 40.8998 33.8427 40.3118 34.2398L31.5618 40.1496C30.8965 40.5989 30 40.1226 30 39.32V27.5Z"
        fill="#047857"
      />

      {/* Minimal accent edit pen slash */}
      <path
        d="M27.5 44.5H42.5"
        stroke="#0f766e"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeOpacity="0.6"
      />
    </svg>
  );
}

export function Header() {
  return (
    <header className="mb-5 flex flex-col items-center text-center">
      <div className="mb-3.5 transition-transform duration-200 hover:scale-[1.03]">
        <DocYonLogo className="h-14 w-14 sm:h-15 sm:w-15 drop-shadow-[0_6px_14px_rgba(4,120,87,0.16)]" />
      </div>
      <h1
        className="font-display bg-gradient-to-r from-emerald-950 via-emerald-800 to-teal-800 bg-clip-text text-4xl sm:text-5xl font-bold italic tracking-tight text-transparent pb-0.5"
        style={{ fontFamily: "var(--font-playfair), Georgia, serif" }}
      >
        DocYon
      </h1>
      <p className="mt-1.5 text-sm sm:text-base font-normal tracking-[0.04em] text-zinc-500">
        Create, Edit and Present
      </p>
    </header>
  );
}
