import { ArrowUpCircle, Gauge, Lock } from "lucide-react"
import { useNavigate } from "react-router-dom"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { closeUpgradePrompt, promptWords, upgradePath, useUpgradePrompt } from "@/components/app/plans/upgrade-prompt-store"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { usePlansText } from "@/i18n/use-plans-text"

/**
 * The one window shown when the server refuses something because of the account's plan: what
 * ran out, when it starts again, and the way to more of it. Mounted once for the whole app
 * (App.jsx); the API client opens it (upgrade-prompt-store.js), so no page needs code for it.
 * "Upgrade to <plan>" opens that plan's checkout when the server named a plan on sale;
 * otherwise the button leads to the plans page.
 */
export function UpgradePrompt() {
  const { t, isNepali, containerProps } = usePlansText()
  const navigate = useNavigate()
  const { open, refusal } = useUpgradePrompt()
  const words = promptWords(refusal)
  if (!words) return null

  const text = (key, values) => { const out = t(key, values); return out === key ? "" : out }
  const thing = text(words.thing)
  const planName = refusal.upgrade ? (isNepali && refusal.upgrade.name_ne) || refusal.upgrade.name : ""
  const Icon = refusal.kind === "feature" ? Lock : Gauge

  const go = () => {
    closeUpgradePrompt()
    navigate(upgradePath(refusal))
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) closeUpgradePrompt() }}>
      <DialogContent {...containerProps()} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="size-4 shrink-0 text-signal" aria-hidden="true" />
            {t(words.title)}
          </DialogTitle>
          <DialogDescription className="text-pretty">
            {thing ? t(words.body.key, { ...words.body.values, thing }) : t(words.plain)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 text-sm text-pretty text-muted-foreground">
          {words.reset && <p>{t(words.reset.key, { date: planDate(refusal.resets_at, isNepali) })}</p>}
          {refusal.plan && <p>{t("limit.prompt.onPlan", { plan: refusal.plan })}</p>}
          <p className="text-foreground">{t(words.more.key, { ...words.more.values, plan: planName })}</p>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="rounded-full" onClick={closeUpgradePrompt}>{t("limit.prompt.close")}</Button>
          <Button type="button" className="rounded-full" onClick={go}>
            <ArrowUpCircle data-icon="inline-start" />
            {words.action === "upgrade" ? t("limit.prompt.upgradeTo", { plan: planName }) : t("limit.prompt.seePlans")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
