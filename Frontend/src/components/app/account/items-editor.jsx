import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { useProfileText } from "@/i18n/use-profile-text"
import { businessMediaApi } from "@/services/saasApi"
import { MAX_ITEM_PHOTOS } from "./business-media"
import { ItemPhotoField } from "./item-photo-field"
import { OrderSwitch } from "./order-switch"
import { ITEM_TITLE_KEYS, ITEM_TITLES, MAX_ITEMS } from "./profile-extras"

/**
 * The menu, price list or services: a heading choice, rows of name, price, note and an
 * optional photo, and the Order on WhatsApp switch. `errors` is keyed by row index.
 * `hasWhatsapp` says whether the profile has a WhatsApp number for orders to go to.
 */
export function ItemsEditor({ title, items, errors = {}, onTitleChange, onItemsChange, orderOnWhatsapp = false, onOrderChange, hasWhatsapp = false }) {
  const { t } = useProfileText()
  const { t: mt } = useBizmediaText()
  const full = items.length >= MAX_ITEMS
  const photoCount = items.filter((item) => item.image_url).length
  const photosFull = photoCount >= MAX_ITEM_PHOTOS
  const setItem = (index, patch) => onItemsChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const add = () => { if (!full) onItemsChange([...items, { name: "", price: "", note: "", image_url: "" }]) }
  const remove = (index) => {
    // A photo that was never saved goes with its row; one still in use is kept by the server.
    const photo = items[index]?.image_url
    if (photo) businessMediaApi.releaseItemPhoto(photo).catch(() => {})
    onItemsChange(items.filter((_, i) => i !== index))
  }

  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel id="dp-items-title-label">{t("items.listTitle")}</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-labelledby="dp-items-title-label"
          value={title}
          onValueChange={(next) => next && onTitleChange(next)}
          className="flex-wrap"
        >
          {ITEM_TITLES.map((option) => (
            <ToggleGroupItem key={option} value={option}>{t(ITEM_TITLE_KEYS[option])}</ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>

      {items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {items.map((item, index) => {
            const error = errors[index]
            const n = index + 1
            return (
              <li key={index} data-invalid={error ? true : undefined} className="flex flex-col gap-2 rounded-xl border p-3">
                <div className="flex items-start gap-2">
                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_2fr]">
                    <Input
                      type="text"
                      className="col-span-2 h-10 sm:col-span-1"
                      value={item.name}
                      onChange={(e) => setItem(index, { name: e.target.value })}
                      placeholder={t("items.namePlaceholder")}
                      maxLength={80}
                      aria-label={t("items.nameAria", { n })}
                      aria-invalid={error ? true : undefined}
                    />
                    <Input
                      type="text"
                      className="h-10"
                      value={item.price}
                      onChange={(e) => setItem(index, { price: e.target.value })}
                      placeholder="Rs. 250"
                      maxLength={30}
                      aria-label={t("items.priceAria", { n })}
                    />
                    <Input
                      type="text"
                      className="h-10"
                      value={item.note}
                      onChange={(e) => setItem(index, { note: e.target.value })}
                      placeholder={t("items.notePlaceholder")}
                      maxLength={120}
                      aria-label={t("items.noteAria", { n })}
                    />
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" onClick={() => remove(index)} aria-label={t("items.removeAria", { n })}>
                    <Trash2 />
                  </Button>
                </div>
                <ItemPhotoField
                  url={item.image_url || ""}
                  n={n}
                  name={item.name.trim()}
                  canAdd={!photosFull}
                  onChange={(image_url) => setItem(index, { image_url })}
                />
                {error && <FieldError>{error}</FieldError>}
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={add} disabled={full}>
          <Plus data-icon="inline-start" />
          {t("items.add")}
        </Button>
        <p className="text-sm text-muted-foreground tabular-nums">
          {t(full ? "items.countFull" : "items.count", { count: items.length, max: MAX_ITEMS })}
        </p>
      </div>

      {items.length > 0 && (
        <p className="text-sm text-pretty text-muted-foreground">
          {mt(photosFull ? "itemPhoto.full" : "itemPhoto.help", { max: MAX_ITEM_PHOTOS })}
        </p>
      )}

      {onOrderChange && <OrderSwitch checked={orderOnWhatsapp} hasWhatsapp={hasWhatsapp} onChange={onOrderChange} />}
    </div>
  )
}
