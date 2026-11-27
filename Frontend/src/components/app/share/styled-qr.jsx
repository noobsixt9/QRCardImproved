import { useEffect, useRef } from "react"
import QRCodeStyling from "qr-code-styling"
import { toStylingOptions } from "./qr-design"

/*
 * A QR code drawn in the browser with the account's style (qr-design.js). This renders the
 * live preview; the matching high-resolution download lives in `downloadStyledQr` there. The
 * code is generated here on the device — nothing is sent anywhere.
 */
export function StyledQr({ design, value, size = 320, className }) {
  const holder = useRef(null)
  const instance = useRef(null)

  useEffect(() => {
    const options = toStylingOptions(design, { value, size, image: design?.logo_url || null })
    if (!instance.current) {
      instance.current = new QRCodeStyling(options)
      if (holder.current) {
        holder.current.replaceChildren()
        instance.current.append(holder.current)
      }
    } else {
      instance.current.update(options)
    }
  }, [design, value, size])

  return <div ref={holder} className={className} aria-hidden="true" />
}
