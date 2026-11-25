import { clean, formatPrice, resolveUploadUrl, whatsappUrl } from "./helpers"

/* Reading a business's pictures and PDF for the public page: item photos, the gallery,
   the brochure button's word and the "Order on WhatsApp" link. Text keys named here are
   in the `bizmedia` namespace, except the price, which uses the public page's own `t`. */

const MAX_GALLERY = 8

/** The price list rows: { name, price, note, photo }. `photo` is a loadable address or null. */
export function businessItems(business, t) {
  return (Array.isArray(business?.items) ? business.items : [])
    .map((item) => ({
      name: clean(item?.name),
      price: formatPrice(item?.price, t),
      note: clean(item?.note),
      photo: resolveUploadUrl(item?.image_url),
    }))
    .filter((item) => item.name)
}

/** The gallery as [{ url, caption }], leaving out anything without a loadable address. */
export function galleryPhotos(business) {
  return (Array.isArray(business?.gallery) ? business.gallery : [])
    .map((photo) => ({ url: resolveUploadUrl(photo?.url), caption: clean(photo?.caption) }))
    .filter((photo) => photo.url)
    .slice(0, MAX_GALLERY)
}

/** The number orders go to: the profile's WhatsApp number while the owner's switch is on, else "". */
export function orderNumber(business, whatsapp) {
  return business?.order_on_whatsapp === true && whatsappUrl(whatsapp) ? clean(whatsapp) : ""
}

/**
 * The wa.me link that orders one item, with a message in the visitor's language naming
 * the business, the item and its price. `mt` is the bizmedia `t`. Null without a number.
 * `tableNote` is a ready sentence ("This is for Table 4.") added when the visitor opened the
 * page from a table's QR code.
 */
export function orderLink(number, item, businessName, mt, tableNote = "") {
  const vars = { business: clean(businessName), item: item.name, price: item.price }
  const message = mt(item.price ? "public.orderMessage" : "public.orderMessageNoPrice", vars)
  return whatsappUrl(number, tableNote ? `${message} ${tableNote}` : message)
}

const TABLE_ID = /^[A-Za-z0-9_-]{1,24}$/

/**
 * The table a `?t=<id>` in the address names, from the business's PUBLISHED list:
 * { id, label }, or null. An id that is not on the list is ignored without a word.
 */
export function findTable(business, id) {
  if (typeof id !== "string" || !TABLE_ID.test(id)) return null
  const table = (Array.isArray(business?.tables) ? business.tables : []).find((entry) => entry?.id === id)
  const label = clean(table?.label)
  return label ? { id, label: label.slice(0, 20) } : null
}

/** The word on the brochure button: the owner's own label, otherwise "Menu" or "Brochure" in the visitor's language. */
export function brochureLabel(business, mt) {
  return clean(business?.brochure_label) || mt(business?.items_title === "Menu" ? "brochure.default.menu" : "brochure.default.brochure")
}
