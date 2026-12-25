export default function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M256 76 407 160 407 337 256 421 105 337 105 160Z"
        fill="#0c100f"
        stroke="#0c100f"
        strokeWidth="76"
        strokeLinejoin="round"
      />
      <path
        d="M88 196L108 180C100 205 96 220 96 236C96 250 102 272 120 282C148 292 170 310 178 338C183 360 192 383 208 400C184 388 152 364 128 352C92 334 70 310 70 276V258C70 232 78 210 88 196Z"
        fill="#ff5a36"
      />
      <path
        d="M424 196L404 180C412 205 416 220 416 236C416 250 410 272 392 282C364 292 342 310 334 338C329 360 320 383 304 400C328 388 360 364 384 352C420 334 442 310 442 276V258C442 232 434 210 424 196Z"
        fill="#6ee7c8"
      />

      <g transform="translate(256 158)">
        <rect x="-61" y="-86" width="122" height="172" rx="22" fill="#17201e" stroke="#44514d" strokeWidth="4" />
        <circle cx="-14" cy="-57" r="9" fill="#f4f1e6" />
        <path
          d="M-46 -14L-27 -37Q-23 -42 -19 -37L-10 -27L7 -52Q11 -57 15 -52L45 -14Q48 -9 42 -9H-42Q-47 -9 -46 -14Z"
          fill="#f4f1e6"
        />
      </g>

      <g transform="translate(162 190) rotate(-14)">
        <rect x="-49" y="-69" width="98" height="138" rx="20" fill="#17201e" stroke="#44514d" strokeWidth="4" />
        <rect x="-27" y="-36" width="54" height="62" rx="12" fill="#f4f1e6" />
        <g transform="translate(0 -4)" fill="none" stroke="#17201e" strokeWidth="4.6" strokeLinejoin="round">
          <path d="M0 0C-9 -6 -10 -18 -3 -22C3 -25 8 -21 8 -15C8 -8 4 -3 0 0Z" />
          <path
            d="M0 0C-9 -6 -10 -18 -3 -22C3 -25 8 -21 8 -15C8 -8 4 -3 0 0Z"
            transform="rotate(120)"
          />
          <path
            d="M0 0C-9 -6 -10 -18 -3 -22C3 -25 8 -21 8 -15C8 -8 4 -3 0 0Z"
            transform="rotate(240)"
          />
        </g>
      </g>

      <g transform="translate(350 190) rotate(14)">
        <rect x="-49" y="-69" width="98" height="138" rx="20" fill="#17201e" stroke="#44514d" strokeWidth="4" />
        <rect x="-27" y="-36" width="54" height="64" rx="12" fill="#f4f1e6" />
        <g fill="#17201e">
          <rect x="-22" y="-28" width="20" height="13" rx="2.5" />
          <rect x="2" y="-28" width="20" height="13" rx="2.5" />
          <rect x="-22" y="-11" width="20" height="13" rx="2.5" />
          <rect x="2" y="-11" width="20" height="13" rx="2.5" />
          <rect x="-22" y="6" width="20" height="13" rx="2.5" />
          <rect x="2" y="6" width="20" height="13" rx="2.5" />
        </g>
      </g>

      <g transform="translate(256 222)">
        <rect x="-51" y="-62" width="102" height="144" rx="21" fill="#17201e" stroke="#44514d" strokeWidth="4" />
        <g transform="translate(0 -10) rotate(-4) scale(2.9) translate(-12 -12)">
          <path
            d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"
            fill="#f4f1e6"
            stroke="#f4f1e6"
            strokeWidth="1.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>

      <g transform="translate(160 248) rotate(-7)">
        <rect x="-46" y="-57" width="92" height="114" rx="19" fill="#17201e" stroke="#44514d" strokeWidth="4" />
        <g
          transform="translate(0 -16)"
          fill="none"
          stroke="#f4f1e6"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M-12 -16L-26 -4L-12 8" />
          <path d="M12 -16L26 -4L12 8" />
          <path d="M5 -22L-5 14" />
        </g>
      </g>

      <g transform="translate(352 248) rotate(7)">
        <rect x="-46" y="-57" width="92" height="114" rx="19" fill="#17201e" stroke="#44514d" strokeWidth="4" />
        <g transform="translate(0 -16)">
          <path
            d="M-21 -28H21V-12H14V-20H6V4H13V11H-13V4H-6V-20H-14V-12H-21Z"
            fill="#f4f1e6"
            stroke="#f4f1e6"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </g>
      </g>

      <path
        d="M104 243Q104 230 117 230C150 230 162 267 256 267C350 267 362 230 395 230Q408 230 408 243V264Q408 276 397 283L279 364Q256 381 233 364L115 283Q104 276 104 264Z"
        fill="#f4f1e6"
      />
      <circle cx="256" cy="316" r="26" fill="#0c100f" />
      <circle cx="256" cy="316" r="17.5" fill="#6ee7c8" />
    </svg>
  );
}
