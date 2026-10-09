interface SeerrIconProps {
  size?: number;
  className?: string;
}

/**
 * Seerr's eye logo, recolored to the app's monochrome icon system (same
 * approach as SonarrIcon/RadarrIcon): the purple outer disc and pupil dot
 * render flat in icon color (currentColor), and the dark iris is cut out as
 * transparent. The pupil dot sits at the iris's upper-left and overlaps its
 * edge so it merges into the outer ring, like the original. Single nonzero
 * path with winding directions doing the cutout: disc clockwise, iris
 * counter-clockwise (hole), dot clockwise (fills back in, and stays filled
 * where it overlaps the disc — evenodd would punch that overlap out).
 */
export default function SeerrIcon({ size = 19, className }: SeerrIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className}>
      <path
        fill="currentColor"
        d="M12 1a11 11 0 1 1 0 22a11 11 0 1 1 0-22Z M13.5 6a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15Z M10 7a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z"
      />
    </svg>
  );
}
