/** The message with the profile link at the end. */
export function shareText(message, url) {
  return [message.trim(), url].filter(Boolean).join(" ")
}

/** Opens WhatsApp with the text ready, so the person picks who to send it to. */
export function whatsappShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}

/** Opens the Viber app with the text ready to forward. Does nothing where Viber is not installed. */
export function viberShareUrl(text) {
  return `viber://forward?text=${encodeURIComponent(text)}`
}
