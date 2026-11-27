interface Props {
  size?: number;
  /** Draws the trace on a loop; used by the loader. */
  animated?: boolean;
  title?: string;
}

/**
 * The Pulse mark: a rounded viewport with one heartbeat trace running through it,
 * the baseline continuing past the beat like a scanline.
 */
export function LogoMark({ size = 22, animated = false, title }: Props) {
  return (
    <svg
      className={animated ? 'mark mark--animated' : 'mark'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect x="1.75" y="1.75" width="20.5" height="20.5" rx="5.25" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
      <path
        className="mark__trace"
        d="M4 13.5h4.25l1.6-5.25 2.9 9.5 1.9-6.25 1.05 2h4.3"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
      />
    </svg>
  );
}
