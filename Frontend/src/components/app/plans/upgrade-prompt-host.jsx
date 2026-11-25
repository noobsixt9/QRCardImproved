import { lazy, Suspense } from "react"
import { useUpgradePrompt } from "@/components/app/plans/upgrade-prompt-store"

// The window and its words are only fetched the first time a plan limit is actually reached,
// so pages that never meet one (the landing page, public profiles) do not carry them.
const UpgradePrompt = lazy(() => import("@/components/app/plans/upgrade-prompt").then((module) => ({ default: module.UpgradePrompt })))

/** Mounted once, in App.jsx. Renders nothing until the API client reports a plan refusal. */
export function UpgradePromptHost() {
  const { refusal } = useUpgradePrompt()
  if (!refusal) return null
  return <Suspense fallback={null}><UpgradePrompt /></Suspense>
}
