import { Globe, Link2, Mail, Phone, QrCode } from "lucide-react"

/* Relative luminance of a #rrggbb colour, 0 (black) to 1 (white). */
function luminance(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return 0
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const SHELL = "relative flex aspect-[7/4] w-full overflow-hidden shadow-2xl shadow-ink/40 ring-1 ring-ink/5 transition-[border-radius] duration-300"

/**
 * The printed card as it will look, front or back. The accent is the colour
 * the user picked, so it is applied inline rather than from a token.
 */
export function CardPreview({ side, accent, fontFamily, cornerRadius, layout, showLogo, initials, name, role, phone, email, website, username, frontQrUrl, backQrUrl }) {
  const onAccent = luminance(accent) > 0.45 ? "var(--ink)" : "var(--paper)"

  if (side === "back") {
    return (
      <div
        className={`${SHELL} flex-col items-center justify-between gap-2 p-4 text-center sm:p-6`}
        style={{ backgroundColor: accent, color: onAccent, borderRadius: cornerRadius, fontFamily }}
      >
        <span aria-hidden="true" className="absolute -top-[40%] -right-[12%] aspect-square w-[55%] rounded-full bg-paper/15" />
        <span aria-hidden="true" className="absolute -bottom-[50%] -left-[14%] aspect-square w-[50%] rounded-full bg-ink/10" />

        <div className="relative flex flex-col items-center gap-0.5">
          {showLogo && <span className="font-mono text-[8px] font-medium tracking-[0.24em] uppercase opacity-70 sm:text-[9px]">QR Card</span>}
          <span className="max-w-full truncate text-sm font-semibold tracking-tight sm:text-lg">{name || "Your Name"}</span>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          {backQrUrl ? (
            <div className="aspect-square h-full rounded-xl bg-paper p-1.5 sm:p-2">
              <img src={backQrUrl} alt="vCard QR" className="size-full" />
            </div>
          ) : (
            <div className="flex aspect-square h-full items-center justify-center rounded-xl border border-dashed border-current/40">
              <QrCode className="size-1/2 opacity-70" aria-hidden="true" />
            </div>
          )}
        </div>

        <p className="relative font-mono text-[8px] tracking-[0.14em] uppercase opacity-75 sm:text-[10px]">Scan to connect · qrcard.dev</p>
      </div>
    )
  }

  return (
    <div
      className={`${SHELL} items-stretch gap-4 bg-paper p-4 text-ink sm:gap-7 sm:p-7`}
      style={{ borderRadius: cornerRadius, fontFamily }}
    >
      {/* Accent shapes: a disc rising behind the code, and a faint echo above it. */}
      <span aria-hidden="true" className="absolute -right-[16%] -bottom-[62%] aspect-square w-[66%] rounded-full transition-colors duration-500" style={{ backgroundColor: accent }} />
      <span aria-hidden="true" className="absolute -top-[34%] right-[4%] aspect-square w-[30%] rounded-full opacity-20 transition-colors duration-500" style={{ backgroundColor: accent }} />

      <div className="relative flex min-w-0 flex-1 flex-col justify-between">
        <div className="flex items-center gap-2.5">
          <span
            className="flex size-8 items-center justify-center rounded-lg text-[11px] font-semibold tracking-wide transition-colors duration-500 sm:size-10 sm:text-sm"
            style={{ backgroundColor: accent, color: onAccent }}
          >
            {initials}
          </span>
          {showLogo && <span className="font-mono text-[8px] font-medium tracking-[0.24em] uppercase opacity-55 sm:text-[9px]">QR Card</span>}
        </div>

        <div className="flex flex-col gap-0.5 sm:gap-1">
          <p className="truncate text-base leading-tight font-semibold tracking-tight sm:text-[1.75rem]">{name || "Your Name"}</p>
          <p className="flex items-center gap-2 text-[10px] opacity-65 sm:text-sm">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
            <span className="truncate">{role || "Job Title"}</span>
          </p>
        </div>

        <ul className="flex flex-col gap-0.5 font-mono text-[8px] sm:gap-1 sm:text-[11px]" style={{ color: accent }}>
          {layout === "standard" && phone && <ContactLine icon={Phone}>{phone}</ContactLine>}
          {layout === "standard" && email && <ContactLine icon={Mail}>{email}</ContactLine>}
          {layout === "standard" && website && <ContactLine icon={Globe}>{website.replace(/^https?:\/\//, "")}</ContactLine>}
          <ContactLine icon={Link2}>qrcard.dev/u/{username || "you"}</ContactLine>
        </ul>
      </div>

      <div className="relative flex w-[33%] shrink-0 flex-col items-center justify-center gap-1.5 sm:gap-2.5">
        {frontQrUrl ? (
          <div className="w-full rounded-xl bg-paper p-1.5 shadow-lg shadow-ink/25 sm:p-2">
            <img src={frontQrUrl} alt="QR Code" className="aspect-square w-full" />
          </div>
        ) : (
          <div className="flex aspect-square w-full items-center justify-center rounded-xl bg-paper shadow-lg shadow-ink/25 ring-1 ring-ink/10">
            <QrCode className="size-1/2" style={{ color: accent }} aria-hidden="true" />
          </div>
        )}
        <span className="font-mono text-[7px] font-medium tracking-[0.22em] whitespace-nowrap uppercase sm:text-[8px]" style={{ color: onAccent }}>Scan Me</span>
      </div>
    </div>
  )
}

function ContactLine({ icon: Icon, children }) {
  return (
    <li className="flex items-center gap-1.5 sm:gap-2">
      <Icon className="size-2.5 shrink-0 sm:size-3" aria-hidden="true" />
      <span className="truncate text-ink/70">{children}</span>
    </li>
  )
}
