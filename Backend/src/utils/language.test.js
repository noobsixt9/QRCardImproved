/* Run with: node --test src/utils/language.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const language = require('./language')

test('asLanguage accepts exactly the two languages', () => {
  assert.equal(language.asLanguage('en'), 'en')
  assert.equal(language.asLanguage('ne'), 'ne')
  assert.equal(language.asLanguage(' NE '), 'ne')
  for (const bad of [undefined, null, '', 'np', 'nep', 'ne-NP', 'en_US', 'hi', 0, 1, true, {}, [], ['ne'], '<script>', '__proto__', 'constructor']) {
    assert.equal(language.asLanguage(bad), null, String(bad))
  }
})

test('languageOf: the stored language, else the fallback, else English', () => {
  assert.equal(language.languageOf({ language: 'ne' }), 'ne')
  assert.equal(language.languageOf({ language: 'en' }, 'ne'), 'en', 'the account wins over the request')
  assert.equal(language.languageOf({ language: null }, 'ne'), 'ne')
  assert.equal(language.languageOf(null, 'ne'), 'ne')
  assert.equal(language.languageOf(undefined), 'en')
  assert.equal(language.languageOf({}), 'en')
  assert.equal(language.languageOf({ language: 'fr' }, 'de'), 'en')
  assert.equal(language.languageOf({ language: '<img>' }, {}), 'en')
  assert.equal(language.languageOf('ne'), 'en', 'a bare string is not a user')
})

test('fromAcceptLanguage reads the first choice only', () => {
  assert.equal(language.fromAcceptLanguage('ne'), 'ne')
  assert.equal(language.fromAcceptLanguage('ne-NP,ne;q=0.9,en;q=0.8'), 'ne')
  assert.equal(language.fromAcceptLanguage('en-GB,en;q=0.9,ne;q=0.8'), 'en')
  assert.equal(language.fromAcceptLanguage('NE;q=1'), 'ne')
  for (const none of ['hi-IN,ne;q=0.5', '*', '', 'new', 'nepali', undefined, null, 5, 'ne'.padEnd(300, 'x')]) {
    assert.equal(language.fromAcceptLanguage(none), null, String(none))
  }
})

test('requestLanguage reads the header and nothing else', () => {
  assert.equal(language.requestLanguage({ headers: { 'accept-language': 'ne' } }), 'ne')
  assert.equal(language.requestLanguage({ headers: {}, query: { lang: 'ne' }, body: { lang: 'ne' } }), null)
  assert.equal(language.requestLanguage(null), null)
})

test('the request language is kept for the length of the request and not beyond it', async () => {
  assert.equal(language.currentRequestLanguage(), null)
  const seen = []
  await new Promise((resolve) => {
    language.rememberRequestLanguage({ headers: { 'accept-language': 'ne-NP' } }, {}, async () => {
      seen.push(language.currentRequestLanguage())
      await new Promise((r) => setImmediate(r))
      seen.push(language.currentRequestLanguage())
      resolve()
    })
  })
  assert.deepEqual(seen, ['ne', 'ne'])
  assert.equal(language.currentRequestLanguage(), null)
  // Two requests at once do not see each other's language.
  const both = await Promise.all(['ne', 'en', 'xx'].map((lang) => language.withRequestLanguage(lang, async () => {
    await new Promise((r) => setTimeout(r, 5))
    return language.currentRequestLanguage()
  })))
  assert.deepEqual(both, ['ne', 'en', null])
})
