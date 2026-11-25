import { formatUntil } from "@/components/app/public/helpers"
import { usePublicText } from "@/i18n/use-public-text"
import { formatEnd } from "./event-utils"

/**
 * `(iso) => string`: when an event ends. English is formatEnd ("Fri, 20 Nov, 6:30 pm" in the
 * reader's locale). Nepali reads as the public profile does: "नोभेम्बर 20, बेलुका 6:30".
 */
export function useFormatEnd() {
  const { t, lang, isNepali } = usePublicText()
  return (iso) => {
    if (!isNepali) return formatEnd(iso)
    const end = new Date(iso).getTime()
    // A `now` of 0 is never the same day, so the date is always written out.
    return Number.isNaN(end) ? "" : formatUntil(end, 0, t, lang)
  }
}
