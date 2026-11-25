const Groq = require('groq-sdk')

let client = null

function getGroqClient() {
  if (!process.env.GROQ_API_KEY) return null
  if (!client) {
    client = new Groq({ apiKey: process.env.GROQ_API_KEY })
  }
  return client
}

// The model that writes text (bio and follow-up writers). Groq retires models from time to
// time; when it does, set GROQ_TEXT_MODEL to a current one instead of changing code.
// Default checked against the account's model list on 2026-11-22.
const GROQ_MODEL = (process.env.GROQ_TEXT_MODEL || '').trim() || 'openai/gpt-oss-120b'

// The model that reads images (Scan Paper Card). Groq changes which models accept
// images, so this can be replaced with GROQ_VISION_MODEL without a code change.
// Default taken from https://console.groq.com/docs/vision (checked 2026-11-21).
const DEFAULT_VISION_MODEL = 'qwen/qwen3.8-27b'
const getVisionModel = () => (process.env.GROQ_VISION_MODEL || '').trim() || DEFAULT_VISION_MODEL

module.exports = { getGroqClient, GROQ_MODEL, getVisionModel }
