import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"

/**
 * A password field with a show/hide button and a Caps Lock warning.
 * Takes the same props as an input; `onCapsLock` reports the key's state. `showLabel` and
 * `hideLabel` name the eye button for screen readers (English unless the page passes its own).
 */
export function PasswordInput({ className, onCapsLock, showLabel = "Show password", hideLabel = "Hide password", ...props }) {
  const [visible, setVisible] = useState(false)
  const reportCaps = (e) => onCapsLock?.(Boolean(e.getModifierState?.("CapsLock")))

  return (
    <InputGroup className={className}>
      <InputGroupInput type={visible ? "text" : "password"} onKeyUp={reportCaps} onKeyDown={reportCaps} {...props} />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
        >
          {visible ? <EyeOff /> : <Eye />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
