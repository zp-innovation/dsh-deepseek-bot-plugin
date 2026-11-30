export function BotPanelIcon({ size }: { size: number; active?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4.5" width="10" height="7.5" rx="2.2" />
      <path d="M8 2v2.5" />
      <circle cx="8" cy="1.8" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="6" cy="8.2" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="10" cy="8.2" r="0.85" fill="currentColor" stroke="none" />
      <path d="M5.5 13.8h5" />
    </svg>
  )
}
