import { FieldSeparator } from "@/components/ui/field"
import { BrochureField } from "./brochure-field"
import { GalleryEditor } from "./gallery-editor"

/**
 * The brochure or menu PDF and the photo gallery, for the Business section. `value` is the
 * section's business object and `set(patch)` changes it; the brochure file itself is live
 * as soon as it is uploaded, so its address comes in separately.
 */
export function BusinessMediaFields({ value, set, brochureUrl, onBrochureChange }) {
  return (
    <>
      <BrochureField
        url={brochureUrl}
        onUrlChange={onBrochureChange}
        label={value.brochure_label}
        onLabelChange={(brochure_label) => set({ brochure_label })}
        itemsTitle={value.items_title}
      />
      <FieldSeparator />
      <GalleryEditor photos={value.gallery} onChange={(gallery) => set({ gallery })} />
      <FieldSeparator />
    </>
  )
}
