import { useSyncExternalStore } from "react"
import { hasInstallPrompt, installState, isStandalone, subscribeInstall } from "./pwa.js"

/** How this device can install the app right now: "installed" | "prompt" | "ios" | "manual" (lib/pwa.js). */
export function useInstallState() {
  const hasPrompt = useSyncExternalStore(subscribeInstall, hasInstallPrompt, () => false)
  return installState({ navigator: typeof navigator === "undefined" ? {} : navigator, standalone: isStandalone(), hasPrompt })
}
