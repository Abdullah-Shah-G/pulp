export default function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className="shrink-0">
      <rect x="22" y="22" width="468" height="468" rx="104" fill="#121816" />
      <rect x="96" y="96" width="320" height="320" rx="56" fill="none" stroke="#ff5a36" strokeWidth="46" />
      <rect x="186" y="186" width="140" height="140" rx="26" fill="#f4f1e6" />
      <circle cx="256" cy="256" r="24" fill="#6ee7c8" />
    </svg>
  );
}
