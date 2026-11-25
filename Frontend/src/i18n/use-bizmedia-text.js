import en from "./bizmedia.en"
import ne from "./bizmedia.ne"
import { translate } from "./language"
import { useTranslation } from "./use-language"

const BIZMEDIA_TEXT = { en, ne }

/**
 * Interface text for a business's pictures and PDF (the `bizmedia` namespace): item photos,
 * Order on WhatsApp, the brochure and the photo gallery, in the editor and on the public page.
 */
export function useBizmediaText() {
  return useTranslation(BIZMEDIA_TEXT)
}

/** The text of a key in one language, for helpers in plain .js files. */
export const bizmediaText = (lang, key, vars) => translate(BIZMEDIA_TEXT, lang, key, vars)
