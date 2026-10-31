/** Three list lines and a play triangle — "your watch list", without borrowing AniList's own logo. */
export default function AniListIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6h10M4 12h7M4 18h10" />
      <path d="M17 10l4 2.5-4 2.5z" fill="currentColor" />
    </svg>
  );
}
