/*
 * The one way server-side text is looked up in a language (emails, notifications, receipts).
 *
 *   const text = translator({ en: require('./x.en'), ne: require('./x.ne') })
 *   const t = text(lang)            // "en" | "ne"; anything else is English
 *   t('some.key', { name })         // the text with its {placeholders} filled in
 *
 * A key missing in Nepali is answered in English; a key missing everywhere is answered as the
 * key itself. A placeholder with no value is left as written. Placeholders are filled in one
 * pass, so a value can never bring in another placeholder. Only a dictionary's own keys count
 * ("constructor" is not a text). The result is plain text: whoever shows it escapes it.
 */
const { asLanguage, DEFAULT_LANGUAGE } = require('../utils/language')

const own = (dictionary, key) => (Object.prototype.hasOwnProperty.call(dictionary, key) ? dictionary[key] : undefined)

function translator(dictionaries) {
  return (lang) => {
    const chosen = dictionaries[asLanguage(lang) || DEFAULT_LANGUAGE] || dictionaries[DEFAULT_LANGUAGE]
    return (key, vars) => {
      const template = own(chosen, key) ?? own(dictionaries[DEFAULT_LANGUAGE], key) ?? String(key)
      if (!vars) return template
      return template.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined || vars[name] === null ? match : String(vars[name])))
    }
  }
}

/** True when `key` has its own text in `lang` (not an English fallback). */
const hasText = (dictionaries, lang, key) => own(dictionaries[asLanguage(lang) || DEFAULT_LANGUAGE] || {}, key) !== undefined

module.exports = { translator, hasText }
