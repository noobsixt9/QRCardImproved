const PRIVACY_DEFAULT = { phone: 'public', public_email: 'public', website: 'public', address: 'public', cv: 'public' }
const PRIVACY_VALUES = {
  phone: ['public', 'request', 'hidden'],
  public_email: ['public', 'hidden'],
  website: ['public', 'hidden'],
  address: ['public', 'hidden'],
  // The CV file: 'request' works like the phone's (see profile.career.js).
  cv: ['public', 'request', 'hidden'],
}

// Reads the stored privacy object. A missing object, key or unknown value means "public".
function readPrivacy(profile) {
  const stored = profile?.privacy && typeof profile.privacy === 'object' ? profile.privacy : {}
  const out = { ...PRIVACY_DEFAULT }
  for (const key of Object.keys(PRIVACY_VALUES)) {
    if (PRIVACY_VALUES[key].includes(stored[key])) out[key] = stored[key]
  }
  return out
}

module.exports = { PRIVACY_DEFAULT, PRIVACY_VALUES, readPrivacy }
