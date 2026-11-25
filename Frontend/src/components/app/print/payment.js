import { paymentsApi } from "@/services/saasApi"

/* Paying for print orders: wording, small rules and the hand-over to the payment provider. */

export const PAYMENT_METHODS = {
  COD: { label: "Cash on Delivery", labelKey: "method.COD" },
  ESEWA: { label: "eSewa", labelKey: "method.ESEWA" },
  KHALTI: { label: "Khalti", labelKey: "method.KHALTI" },
  BANK_TRANSFER: { label: "Bank Transfer / Fonepay", labelKey: "method.BANK_TRANSFER" },
}

/* The providers that take the customer to their own page to pay. */
export const ONLINE_PROVIDERS = ["ESEWA", "KHALTI"]

export const methodLabel = (method) => PAYMENT_METHODS[method]?.label || "—"

/** The text key (`print` namespace) of a known payment method, or "". */
export const methodLabelKey = (method) => PAYMENT_METHODS[method]?.labelKey || ""

/** An amount in paisa as "Rs. 1,234", with decimals only when it is not a whole rupee. */
export function formatPaisa(paisa) {
  if (paisa === null || paisa === undefined || !Number.isFinite(Number(paisa))) return "—"
  const rupees = Number(paisa) / 100
  const whole = Number.isInteger(rupees)
  return `Rs. ${rupees.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** An online (eSewa or Khalti) order that has not been paid and can still be. */
export const canPayNow = (order) =>
  Boolean(order) && ONLINE_PROVIDERS.includes(order.payment_method) && order.payment_status === "UNPAID" && order.status !== "CANCELLED"

/** A bank transfer order that is still waiting for its money: the slip can be uploaded or replaced. */
export const canUploadProof = (order) =>
  Boolean(order) && order.payment_method === "BANK_TRANSFER" && order.payment_status === "UNPAID" && order.status !== "CANCELLED"

/** An admin may mark these paid by hand: cash on delivery and bank transfer, unpaid and not cancelled. */
export const canMarkPaid = (order) =>
  Boolean(order) && (order.payment_method === "COD" || order.payment_method === "BANK_TRANSFER") && order.payment_status === "UNPAID" && order.status !== "CANCELLED"

/** An order whose coupon and credit covered everything: paid, with no money collected. */
export const paidByDiscounts = (order) =>
  Boolean(order) && order.total_amount === 0 && order.payment_status === "PAID" && (order.coupon_discount > 0 || order.credit_used > 0)

/** What an order cost before its coupon and credit, or null when it had neither (or no price on record). */
export const totalBeforeDiscounts = (order) => {
  const off = (Number(order?.coupon_discount) || 0) + (Number(order?.credit_used) || 0)
  return off > 0 && Number.isInteger(order?.total_amount) ? order.total_amount + off : null
}

/** A payment was started and the provider has not said how it ended. */
export const isConfirming = (order) => canPayNow(order) && (order.payment?.open === true || order.payment?.status === "INITIATED")

/**
 * How an order's payment stands, for its badge:
 * PAID | CONFIRMING | UNPAID (online or bank, not paid) | PROOF (bank transfer slip uploaded, not checked yet)
 * | COD (cash, due on delivery) | NONE (cancelled unpaid).
 */
export function paymentState(order) {
  if (!order) return "NONE"
  if (order.payment_status === "PAID") return "PAID"
  if (order.status === "CANCELLED") return "NONE"
  if (order.payment_method === "COD") return "COD"
  if (order.payment_method === "BANK_TRANSFER") return order.has_payment_proof ? "PROOF" : "UNPAID"
  return isConfirming(order) ? "CONFIRMING" : "UNPAID"
}

export const PAYMENT_STATE = {
  PAID: { label: "Paid", labelKey: "payState.PAID", variant: "default" },
  CONFIRMING: { label: "Confirming", labelKey: "payState.CONFIRMING", variant: "secondary" },
  UNPAID: { label: "Unpaid", labelKey: "payState.UNPAID", variant: "destructive" },
  PROOF: { label: "Proof Uploaded", labelKey: "payState.PROOF", variant: "secondary" },
  COD: { label: "Pay on Delivery", labelKey: "payState.COD", variant: "outline" },
  NONE: { label: "Not Paid", labelKey: "payState.NONE", variant: "outline" },
}

/** What to say under a provider's name: checking, sandbox, or not set up. "" when it simply works. */
export function providerNote(provider, loading) {
  if (loading) return "Checking…"
  if (!provider?.available) return "Not Set Up Yet"
  return provider.test_mode ? "Test Mode" : ""
}

/** The same answer as a text key in the `print` namespace ("" gives no text). */
export function providerNoteKey(provider, loading) {
  if (loading) return "provider.checking"
  if (!provider?.available) return "provider.notSetUp"
  return provider.test_mode ? "provider.testMode" : ""
}

/* The only places a payment may send the browser. */
const PROVIDER_HOSTS = { ESEWA: /(^|\.)esewa\.com\.np$/i, KHALTI: /(^|\.)khalti\.com$/i }

function providerUrl(provider, value) {
  let url
  try { url = new URL(value) } catch { url = null }
  if (!url || url.protocol !== "https:" || !PROVIDER_HOSTS[provider]?.test(url.hostname)) {
    throw new Error("The payment page address was not recognised, so the payment was not started.")
  }
  return url.toString()
}

/** Posts a hidden form, which is how eSewa is opened. */
function postForm(action, fields) {
  const form = document.createElement("form")
  form.method = "POST"
  form.action = action
  form.style.display = "none"
  Object.entries(fields).forEach(([name, value]) => {
    const input = document.createElement("input")
    input.type = "hidden"
    input.name = name
    input.value = String(value)
    form.appendChild(input)
  })
  document.body.appendChild(form)
  form.submit()
}

/**
 * Starts paying for an order and sends the browser to the provider. Resolves once the
 * browser is on its way; rejects with a readable message when the payment could not start.
 */
export async function startPayment(orderId, provider) {
  const started = await paymentsApi.initiate(orderId, provider)
  return openProviderPage(provider, started)
}

/**
 * Sends the browser to the provider's page for a payment the server has just started
 * (`started` is the answer of POST /payments/initiate). Only eSewa's and Khalti's own
 * addresses are ever opened. Shared with plan purchases (components/app/plans).
 */
export function openProviderPage(provider, started) {
  if (started.method === "FORM") postForm(providerUrl(provider, started.url), started.fields)
  else window.location.assign(providerUrl(provider, started.url))
  return started
}

/** Brings a re-check or verification result into an order from the orders list. */
export function applyPaymentResult(order, result) {
  if (!result?.order || result.order.id !== order.id) return order
  return {
    ...order,
    payment_status: result.order.payment_status,
    payment_method: result.order.payment_method,
    total_amount: result.order.total_amount,
    paid_at: result.order.paid_at,
    // `open` is cleared: the attempts that were open have just been asked about.
    payment: result.payment ? { ...order.payment, ...result.payment, open: result.payment.status === "INITIATED" } : order.payment,
  }
}
