import { Copy, Download } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useAccountText } from "@/i18n/use-account-text"
import { RECOVERY_FILENAME, recoveryCodesText } from "@/lib/account-security"
import { saveFile } from "./describe-error"

/** The ten recovery codes, shown once, with Copy and Download. */
export function RecoveryCodes({ codes, account }) {
  const { t, toastOptions } = useAccountText()
  const text = () => recoveryCodesText(codes, { account })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text())
      toast.success(t("recovery.copied"), toastOptions)
    } catch { /* no clipboard: the codes are on screen and can be downloaded */ }
  }
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/50 p-4 font-mono text-sm" lang="en" translate="no">
        {codes.map((code) => <li key={code} className="tracking-wider">{code}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={copy}>
          <Copy data-icon="inline-start" />
          {t("recovery.copy")}
        </Button>
        <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => saveFile(text(), RECOVERY_FILENAME)}>
          <Download data-icon="inline-start" />
          {t("recovery.download")}
        </Button>
      </div>
    </div>
  )
}
