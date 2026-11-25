const prisma = require('../../config/db')
const { getGroqClient, GROQ_MODEL } = require('../../config/groq')
const { calculateCompleteness, getCompletenessLevel } = require('../../utils/completeness')

async function generateBio(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })

  if (!profile?.full_name || !profile?.job_title) {
    const err = new Error('Profile incomplete: full_name and job_title are required')
    err.status = 400
    throw err
  }

  const groq = getGroqClient()
  if (!groq) {
    const err = new Error('AI service is not configured')
    err.status = 502
    throw err
  }

  const details = [
    `Name: ${profile.full_name}`,
    `Job Title: ${profile.job_title}`,
    profile.company      ? `Company: ${profile.company}`   : null,
    profile.website      ? `Website: ${profile.website}`   : null,
    profile.address      ? `Location: ${profile.address}`  : null,
    profile.bio          ? `Current bio hint: ${profile.bio}` : null,
  ].filter(Boolean).join('\n')

  const messages = [
    {
      role: 'system',
      content: `You are a professional bio writer for digital business cards.
Write concise, engaging, third-person professional bios.
Rules:
- 2-3 sentences maximum
- Third person (use the person's name)
- Warm, confident, and specific — not generic
- Mention their role and company naturally
- End with what makes them valuable or their passion
- Under 400 characters total
- Output ONLY the bio text — no quotes, no labels, no extra text`,
    },
    {
      role: 'user',
      content: `Write a professional bio for:\n${details}`,
    },
  ]

  try {
    const completion = await groq.chat.completions.create({
      model:       GROQ_MODEL,
      messages,
      // Room for the model's own reasoning as well as the bio: with a tight limit a
      // reasoning model spends it all thinking and returns no text.
      max_tokens:  700,
      reasoning_effort: 'low',
      temperature: 0.7,
    })
    const bio = completion.choices[0]?.message?.content?.trim().replace(/^["']|["']$/g, '') || ''
    if (!bio) throw new Error('The model returned no text')
    return { bio }
  } catch (err) {
    console.error('Groq AI error:', err.message)
    const error = new Error('AI service unavailable')
    error.status = 502
    throw error
  }
}

function parseSuggestions(text) {
  return text
    .split('\n')
    .map((line) => line.replace(/^\d+[\).\s]+/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 3)
}

async function getCompletenessSuggestions(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })

  if (!profile) {
    const err = new Error('Profile not found')
    err.status = 404
    throw err
  }

  const { score, missing } = calculateCompleteness(profile)
  const level = getCompletenessLevel(score)

  if (score === 100) {
    return {
      score,
      level,
      missing_fields: [],
      suggestions: ['Your profile is complete! Great job.'],
    }
  }

  const groq = getGroqClient()
  if (!groq) {
    return {
      score,
      level,
      missing_fields: missing,
      suggestions: missing.map((f) => `Complete your ${f.replace(/_/g, ' ')} to improve your profile.`),
    }
  }

  try {
    const completion = await groq.chat.completions.create({
      model: GROQ_MODEL,
      messages: [
        {
          role: 'system',
          content: 'You give short, actionable profile improvement tips. Output exactly 3 numbered suggestions, one sentence each, no extra text.',
        },
        {
          role: 'user',
          content: `A user's digital visiting card profile is ${score}% complete. Missing fields: ${missing.join(', ')}. Give 3 specific tips to improve it.`,
        },
      ],
      max_tokens: 600,
      reasoning_effort: 'low',
      temperature: 0.5,
    })
    const suggestions = parseSuggestions(completion.choices[0]?.message?.content || '')
    return {
      score,
      level,
      missing_fields: missing,
      suggestions: suggestions.length ? suggestions : missing.map((f) => `Add your ${f.replace(/_/g, ' ')}.`),
    }
  } catch {
    return {
      score,
      level,
      missing_fields: missing,
      suggestions: missing.map((f) => `Complete your ${f.replace(/_/g, ' ')} to improve your profile.`),
    }
  }
}

// `templateOnly`: the account's monthly AI allowance is used up (plans/plan.guard.js), so the
// built-in template is returned without calling the AI.
async function generateFollowUp(userId, payload = {}, { templateOnly = false } = {}) {
  const { name, role, company, note, channel = 'whatsapp' } = payload
  if (!name || !String(name).trim()) {
    const err = new Error('Contact name is required')
    err.status = 400
    throw err
  }

  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  const senderName = profile?.full_name || 'me'
  const senderRole = [profile?.job_title, profile?.company].filter(Boolean).join(' at ')
  const firstName = String(name).trim().split(/\s+/)[0]
  const cleanChannel = ['email', 'whatsapp', 'linkedin'].includes(channel) ? channel : 'whatsapp'

  const fallbackSubject = `Great connecting, ${firstName}!`
  const fallbackBody =
    cleanChannel === 'email'
      ? `Hi ${firstName},\n\nIt was great connecting with you${company ? ` from ${company}` : ''}${note ? ` — ${note}` : ''}. I'd love to stay in touch and explore how we can work together.\n\nBest,\n${senderName}${senderRole ? `\n${senderRole}` : ''}`
      : `Hi ${firstName}! Great connecting with you${company ? ` (${company})` : ''}${note ? ` — ${note}` : ''}. Here's my contact so we can stay in touch. — ${senderName}`

  const groq = templateOnly ? null : getGroqClient()
  if (!groq) {
    return { subject: cleanChannel === 'email' ? fallbackSubject : null, message: fallbackBody, channel: cleanChannel, provider: 'template' }
  }

  try {
    const completion = await groq.chat.completions.create({
      model: GROQ_MODEL,
      messages: [
        {
          role: 'system',
          content: `You are an executive networking assistant drafting a warm, concise post-meeting follow-up for a digital business card user.
Channel: ${cleanChannel}.
Rules:
- Keep it natural, human, zero fluff, no placeholders like [Date]
- If channel is whatsapp or linkedin: 2-3 short sentences max, conversational
- If channel is email: include a crisp first line "Subject: ..." then a blank line, then a short 3-4 sentence email body signed by the sender
- Output ONLY the message text.`,
        },
        {
          role: 'user',
          content: [
            `Sender: ${senderName}${senderRole ? ` (${senderRole})` : ''}`,
            `Recipient: ${name}${role ? `, ${role}` : ''}${company ? ` at ${company}` : ''}`,
            note ? `Context / meeting note: ${note}` : 'Context: Exchanged QR business cards recently.',
          ].join('\n'),
        },
      ],
      max_tokens: 800,
      reasoning_effort: 'low',
      temperature: 0.65,
    })

    const raw = completion.choices[0]?.message?.content?.trim()
    // No text from the model: the template below, marked as such (and so not counted as an AI use).
    if (!raw) throw new Error('The model returned no text')
    if (cleanChannel === 'email' && /^subject:/i.test(raw)) {
      const [firstLine, ...rest] = raw.split('\n')
      return {
        subject: firstLine.replace(/^subject:\s*/i, '').trim(),
        message: rest.join('\n').trim(),
        channel: cleanChannel,
        provider: 'groq',
      }
    }
    return {
      subject: cleanChannel === 'email' ? fallbackSubject : null,
      message: raw,
      channel: cleanChannel,
      provider: 'groq',
    }
  } catch {
    return { subject: cleanChannel === 'email' ? fallbackSubject : null, message: fallbackBody, channel: cleanChannel, provider: 'template' }
  }
}

module.exports = { generateBio, generateFollowUp, getCompletenessSuggestions }
