import en from "./blog.en"
import ne from "./blog.ne"
import { useTranslation } from "./use-language"

const BLOG_TEXT = { en, ne }

/** Interface text for the public blog (the `blog` namespace). */
export function useBlogText() {
  return useTranslation(BLOG_TEXT)
}
