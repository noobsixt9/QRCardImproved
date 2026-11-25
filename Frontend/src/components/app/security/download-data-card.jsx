import { useEffect, useState } from "react"
import { Download } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { SettingList, SettingRow } from "@/components/app/account/setting-row"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { useAccountText } from "@/i18n/use-account-text"
import { exportFilename, isCodeReady } from "@/lib/account-security"
import { accountApi, sessionApi } from "@/services/saasApi"
import { describeAccountError, saveFile } from "./describe-error"
import { ProofError, ProofFields } from "./proof-fields"

/** Settings → Privacy: "Download My Data". The password (and the code) first, then one JSON file. */
export function DownloadDataCard() {
  const { t, containerProps, toastOptions } = useAccountText()
  const [open, setOpen] = useState(false)
  const [twoStep, setTwoStep] = useState(false)
  const [password, setPassword] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    let live = true
    sessionApi.me().then((me) => { if (live) setTwoStep(Boolean(me?.two_step_enabled)) }).catch(() => {})
    return () => { live = false }
  }, [])

  const close = () => { setOpen(false); setPassword(""); setCode(""); setError("") }

  const submit = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (busy || !password || (twoStep && !isCodeReady(code))) return
    setBusy(true); setError("")
    try {
      const blob = await accountApi.exportData({ password, ...(twoStep ? { code } : {}) })
      saveFile(blob, exportFilename(), "application/json")
      toast.success(t("export.done"), toastOptions)
      close()
    } catch (err) {
      setCode("")
      setError(describeAccountError(err, t))
    } finally { setBusy(false) }
  }

  return (
    <Card className={PANEL} {...containerProps()}>
      <CardHeader>
        <CardTitle className="text-base">{t("export.title")}</CardTitle>
        <CardDescription>{t("export.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <SettingList>
          <SettingRow title={t("export.title")}>
            <Button type="button" variant="outline" className="h-9 rounded-full px-4" onClick={() => setOpen(true)}>
              <Download data-icon="inline-start" />
              {t("export.button")}
            </Button>
          </SettingRow>
        </SettingList>
      </CardContent>
      <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) close() }}>
        <DialogContent className="font-sans sm:max-w-md" {...containerProps()}>
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{t("export.dialogTitle")}</DialogTitle>
              <DialogDescription>{t("export.dialogBody")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <ProofFields idPrefix="export" password={password} onPassword={setPassword} code={code} onCode={setCode} needCode={twoStep} disabled={busy} autoFocus />
              <ProofError message={error} />
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={busy}>{t("proof.cancel")}</Button>
              <Button type="submit" disabled={busy || !password || (twoStep && !isCodeReady(code))}>
                {busy && <Spinner data-icon="inline-start" />}
                {t(busy ? "export.preparing" : "export.submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
