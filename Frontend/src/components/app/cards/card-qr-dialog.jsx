import { useEffect, useState } from "react"
import { Download, Info } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { useCardsText } from "@/i18n/use-cards-text"
import { cardsApi } from "@/services/saasApi"
import { qrFileName } from "./card-utils"

/** Starts a download of a data: image the server made. */
function download(dataUrl, name) {
  const link = document.createElement("a")
  link.href = dataUrl
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
}

/** One card's two QR codes, made for its own address: view and download. */
export function CardQrDialog({ card, onOpenChange }) {
  const { t, containerProps } = useCardsText()
  return (
    <Dialog open={Boolean(card)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl" {...containerProps()}>
        <DialogHeader>
          <DialogTitle>{t("qr.title", { card: card?.label || "" })}</DialogTitle>
          <DialogDescription>{t("qr.description")}</DialogDescription>
        </DialogHeader>
        {card && <Codes key={card.id} card={card} />}
      </DialogContent>
    </Dialog>
  )
}

function Codes({ card }) {
  const { t } = useCardsText()
  const [state, setState] = useState({ codes: null, failed: false })

  useEffect(() => {
    let live = true
    cardsApi.qr(card.id)
      .then((codes) => { if (live) setState({ codes, failed: false }) })
      .catch(() => { if (live) setState({ codes: null, failed: true }) })
    return () => { live = false }
  }, [card.id])

  if (state.failed) return <Alert variant="destructive"><AlertDescription>{t("qr.failed")}</AlertDescription></Alert>

  const kinds = [
    { kind: "online", title: t("qr.online"), hint: t("qr.onlineHint"), alt: t("qr.onlineAlt", { card: card.label }) },
    { kind: "offline", title: t("qr.offline"), hint: t("qr.offlineHint"), alt: t("qr.offlineAlt", { card: card.label }) },
  ]

  return (
    <div className="flex flex-col gap-4">
      {!card.live && !card.primary && (
        <Alert>
          <Info aria-hidden="true" />
          <AlertDescription>{t("qr.offNote")}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2" aria-busy={!state.codes}>
        {kinds.map((item) => {
          const image = state.codes?.[item.kind]?.qr_data_url
          return (
            <section key={item.kind} className="flex flex-col items-center gap-3 rounded-2xl border p-4 text-center">
              <h3 className="text-sm font-medium">{item.title}</h3>
              {image
                ? <img src={image} alt={item.alt} className="aspect-square w-full max-w-52 rounded-lg bg-white" />
                : <Skeleton className="aspect-square w-full max-w-52 rounded-lg" aria-label={t("qr.loading")} />}
              <p className="text-xs text-pretty text-muted-foreground">{item.hint}</p>
              <Button type="button" variant="outline" size="sm" disabled={!image} onClick={() => download(image, qrFileName(state.codes.username, item.kind))}>
                <Download data-icon="inline-start" />
                {t("qr.download")}
              </Button>
            </section>
          )
        })}
      </div>
      {state.codes?.url && <p className="truncate text-center font-mono text-xs text-muted-foreground" lang="en">{state.codes.url}</p>}
    </div>
  )
}
