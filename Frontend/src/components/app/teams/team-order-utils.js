/* Ordering cards for a whole team: the small rules of the form. Prices and the allowed quantities come from the server. */

/* Used until the server's price rules (GET /orders/pricing → team.quantity_steps) have loaded. */
export const FALLBACK_STEPS = { PAPER_PACK: [50, 100, 200, 500], NFC: [1, 2, 3, 5] }

export const TEAM_PAPERS = ["Standard", "Premium", "Matte", "Glossy"]

export const TEAM_NFC = [
  { value: "NFC_PVC", labelKey: "checkout.nfc.NFC_PVC" },
  { value: "NFC_BAMBOO", labelKey: "checkout.nfc.NFC_BAMBOO" },
  { value: "NFC_METAL", labelKey: "checkout.nfc.NFC_METAL" },
]

/* `provider` is the id the server lists (GET /payments/providers); cash on delivery needs none. */
export const TEAM_PAYMENT_METHODS = [
  { value: "cod", labelKey: "method.COD" },
  { value: "esewa", labelKey: "method.ESEWA", provider: "ESEWA", online: true },
  { value: "khalti", labelKey: "method.KHALTI", provider: "KHALTI", online: true },
  { value: "bank", labelKey: "method.BANK_TRANSFER", provider: "BANK_TRANSFER" },
]

/** Members who can be given cards: those who joined and those still invited. */
export const orderableMembers = (team) => (team?.members || []).filter((member) => member.status === "ACTIVE" || member.status === "INVITED")

/** The quantities one member may be given for a product. */
export function quantitySteps(catalog, productType) {
  const steps = catalog?.team?.quantity_steps || FALLBACK_STEPS
  const list = productType === "PAPER_PACK" ? steps.PAPER_PACK : steps.NFC
  return Array.isArray(list) && list.length > 0 ? list : productType === "PAPER_PACK" ? FALLBACK_STEPS.PAPER_PACK : FALLBACK_STEPS.NFC
}

/** The quantity a newly ticked member starts with: 100 paper cards, or one smart card. */
export const defaultQuantity = (steps) => (steps.includes(100) ? 100 : steps[0])

/** [{ member_id, quantity }] for the chosen members, in the team's own order. */
export function memberLines(members, chosen) {
  return members.filter((member) => chosen[member.id]).map((member) => ({ member_id: member.id, quantity: chosen[member.id] }))
}
