/**
 * The verified mark: a solid badge in the current text colour with a white tick.
 * Bolder than the outline icon, so it reads at a glance beside a name.
 */
export function VerifiedIcon({ className, style, ...props }) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" {...props}>
      <path
        fill="currentColor"
        d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"
      />
      <path d="m8.6 12.2 2.3 2.3 4.5-4.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
