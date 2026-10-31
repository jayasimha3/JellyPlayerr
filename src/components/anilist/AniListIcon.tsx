/**
 * Single-color "AL" mark: a solid A and L, tinted by `currentColor`. Drawn to
 * echo AniList's logo, not copied from it.
 */
export default function AniListIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path
        fillRule="evenodd"
        d="M2 19.5 7.4 4.5h2.7l5.4 15h-2.8l-1-2.9H5.8l-1 2.9H2ZM6.6 14.3h4.2L8.7 8.2l-2.1 6.1Z"
      />
      <path d="M17 4.5h2.5v12.7H22v2.3h-5V4.5Z" />
    </svg>
  );
}
