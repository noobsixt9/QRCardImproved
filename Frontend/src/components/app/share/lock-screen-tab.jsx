import { useState } from "react"
import { Download, Smartphone } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { QrMatrix } from "@/components/landing/qr-matrix"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { useShareText } from "@/i18n/use-share-text"
import { StyledQr } from "./styled-qr"
import { downloadCanvas, renderLockScreenImage } from "./share-images"

/** A phone wallpaper with the person's QR, to download and set as a lock screen. */
export function LockScreenTab({ person, design = null }) {
  const [busy, setBusy] = useState(false)
  const { t } = useShareText()

  const download = async () => {
    setBusy(true)
    try {
      const canvas = await renderLockScreenImage(person, design)
      downloadCanvas(canvas, `qrcard-lock-screen-${person.handle}.png`)
      toast.success(t("lock.toast.downloaded"), { description: t("lock.toast.downloadedHint") })
    } catch {
      toast.error(t("lock.toast.failed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Smartphone className="size-4 text-signal" aria-hidden="true" />
            {t("lock.title")}
          </CardTitle>
          <CardDescription>{t("lock.description")}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button className="rounded-full px-5" onClick={download} disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
            {t("lock.download")}
          </Button>
        </CardFooter>
      </Card>

      {/* A preview of the lock screen image. Its colours and text are the image's own, so they follow neither the theme nor the language. */}
      <div className="mx-auto w-full max-w-xs">
        <div className="surface-sheen flex flex-col items-center gap-4 rounded-3xl bg-linear-to-br from-[#0e1b16] to-[#172e25] p-6 text-center text-[#f4f7f5] shadow-2xl ring-1 ring-white/10">
          <span className="text-[11px] font-medium tracking-wider text-emerald-300 uppercase">QRCard</span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="font-sans text-xl font-semibold tracking-tight break-words">{person.name}</p>
            {person.tagline && <p className="text-xs text-emerald-100/70">{person.tagline}</p>}
          </div>
          <div className="w-44 rounded-2xl bg-white p-3 text-zinc-950 shadow-inner">
            {design ? (
              <StyledQr design={design} value={person.scanUrl} size={200} className="[&_canvas]:aspect-square [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:aspect-square [&_svg]:h-auto [&_svg]:w-full aspect-square w-full" />
            ) : (
              <QrMatrix value={person.scanUrl} className="w-full" />
            )}
          </div>
          <p className="max-w-full font-mono text-[11px] break-all text-emerald-100/75">{person.host}/u/{person.handle}</p>
        </div>
      </div>
    </div>
  )
}
