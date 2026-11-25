import { useRef } from "react"

/**
 * Sends the keyboard back to whatever opened a detail panel. A panel opened from the page
 * address has no trigger of its own, so the dialog underneath would leave the focus on
 * nothing when it closes.
 *
 *   remember()            call it when the panel is opened by a click or a key press
 *   returnFocus(event)    pass it to the panel's `onCloseAutoFocus`
 */
export function usePanelOpener() {
  const opener = useRef(null)
  return {
    remember: () => { opener.current = typeof document === "undefined" ? null : document.activeElement },
    returnFocus: (event) => {
      const element = opener.current
      opener.current = null
      // Still on the page (the row may have left a filtered list after an action).
      if (element?.isConnected && typeof element.focus === "function") {
        event.preventDefault()
        element.focus()
      }
    },
  }
}
