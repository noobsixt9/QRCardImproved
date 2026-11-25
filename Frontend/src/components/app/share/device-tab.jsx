import { useEffect, useRef, useState } from "react"
import { Check, Copy, Download, Info, Nfc, Smartphone, WifiOff } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { surfaces } from "@/config/surfaces"
import { useCards } from "@/data/store"
import { useCardsText } from "@/i18n/use-cards-text"
import { nfcCardUrl, nfcSupport, writeNfcTag } from "@/lib/nfc"
import { offlineCardSupported, readOfflineCard, removeOfflineCard } from "@/lib/offline-card"
import { promptInstall } from "@/lib/pwa"
import { useInstallState } from "@/lib/use-install"
import { saveCardOffline } from "./offline-save"

/**
 * The Phone & NFC tab of the QR & Share page: write the card's address to an NFC tag,
 * install the app, and keep a copy of the card for when there is no signal. All three act
 * on the card chosen at the top (the account's own profile unless another card is picked).
 */
export function DeviceTab() {
  const { t, containerProps } = useCardsText()
  const { cards, active } = useCards()
  const [chosenId, setChosenId] = useState("")
  const card = cards.find((item) => item.id === chosenId) || active

  return (
    <div className="flex flex-col gap-6" {...containerProps()}>
      {cards.length > 1 && (
        <Field className="max-w-sm">
          <FieldLabel htmlFor="device-card">{t("device.card")}</FieldLabel>
          <Select value={card.id} onValueChange={setChosenId}>
            <SelectTrigger id="device-card" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {cards.map((item) => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      )}

      {card.live === false && (
        <Alert>
          <Info aria-hidden="true" />
          <AlertDescription>{t("device.cardOff")}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <NfcWriter key={`nfc-${card.id}`} card={card} />
        <div className="flex flex-col gap-6">
          <OfflineCard key={`offline-${card.id}`} card={card} />
          <InstallApp />
        </div>
      </div>
    </div>
  )
}

/* ── NFC ─────────────────────────────────────────────────────────────────── */

const browserEnv = () => (typeof window === "undefined" ? {} : { navigator: window.navigator, isSecureContext: window.isSecureContext, NDEFReader: window.NDEFReader })

function NfcWriter({ card }) {
  const { t, toastOptions } = useCardsText()
  const [support] = useState(() => nfcSupport(browserEnv()))
  const [lock, setLock] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [writing, setWriting] = useState(false)
  const [result, setResult] = useState(null)
  const [copied, setCopied] = useState(false)
  const abort = useRef(null)
  // Built by the app from the site address and the card's own username: never typed in.
  const url = nfcCardUrl(surfaces.urls.site, card.username)

  // Leaving the page stops a write that is still waiting for a tag.
  useEffect(() => () => abort.current?.abort(), [])

  const write = async () => {
    setConfirmOpen(false)
    setResult(null)
    setWriting(true)
    const controller = new AbortController()
    abort.current = controller
    const outcome = await writeNfcTag({ NDEFReader: window.NDEFReader, url, makeReadOnly: lock, signal: controller.signal })
    abort.current = null
    setWriting(false)
    if (outcome.ok) {
      setResult({ ok: true, text: t(outcome.locked ? "nfc.doneLocked" : outcome.lockUnsupported ? "nfc.lockUnsupported" : "nfc.done") })
    } else if (outcome.wrote) {
      setResult({ ok: true, text: t("nfc.wroteNotLocked") })
    } else {
      setResult({ ok: false, text: t(`nfc.error.${outcome.kind}`) })
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      toast.success(t("nfc.copied"), toastOptions)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t("toast.copyFailed"), toastOptions)
    }
  }

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5 text-base">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-signal"><Nfc className="size-4" aria-hidden="true" /></span>
          {t("nfc.title")}
        </CardTitle>
        <CardDescription>{t("nfc.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!url ? (
          <Alert variant="destructive"><AlertDescription>{t("nfc.noAddress")}</AlertDescription></Alert>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">{t("nfc.address")}</p>
              <div className="flex items-center gap-1 rounded-lg border py-1 pr-1 pl-3">
                <span className="min-w-0 flex-1 truncate font-mono text-xs" lang="en">{url}</span>
                <Button type="button" variant="ghost" size="sm" onClick={copy}>
                  {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                  {t("nfc.copy")}
                </Button>
              </div>
            </div>

            {support.supported ? (
              <>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="nfc-lock">{t("nfc.lock")}</FieldLabel>
                    <FieldDescription>{t("nfc.lockHelp")}</FieldDescription>
                  </FieldContent>
                  <Switch id="nfc-lock" checked={lock} disabled={writing} onCheckedChange={setLock} />
                </Field>
                {writing && (
                  <p className="flex items-center gap-2 text-sm" role="status">
                    <Spinner className="size-4" aria-hidden="true" />
                    {t("nfc.waiting")}
                  </p>
                )}
              </>
            ) : (
              <Alert>
                <Info aria-hidden="true" />
                <AlertTitle>{t(`nfc.cannot.${support.reason}.title`)}</AlertTitle>
                <AlertDescription>{t(`nfc.cannot.${support.reason}.body`)}</AlertDescription>
              </Alert>
            )}

            {result && (
              <Alert variant={result.ok ? "default" : "destructive"} aria-live="polite">
                <AlertDescription>{result.text}</AlertDescription>
              </Alert>
            )}
          </>
        )}
      </CardContent>
      {url && support.supported && (
        <CardFooter className="gap-2">
          {writing ? (
            <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>{t("nfc.cancel")}</Button>
          ) : (
            <Button type="button" onClick={() => (lock ? setConfirmOpen(true) : write())}>
              <Nfc data-icon="inline-start" />
              {t("nfc.write")}
            </Button>
          )}
        </CardFooter>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("nfc.lockConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("nfc.lockConfirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("action.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={write}>{t("nfc.lockConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

/* ── Offline card ────────────────────────────────────────────────────────── */

function OfflineCard({ card }) {
  const { t, lang, toastOptions } = useCardsText()
  const [supported] = useState(() => offlineCardSupported())
  const [snapshot, setSnapshot] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    readOfflineCard().then((saved) => { if (live) setSnapshot(saved) })
    return () => { live = false }
  }, [])

  // The copy on this device may be of another card: the switch is on only for the one shown.
  const mine = Boolean(snapshot) && snapshot.card?.username === card.username

  const save = async () => {
    try {
      setBusy(true)
      setSnapshot(await saveCardOffline(card, lang))
      toast.success(t("offline.saved"), toastOptions)
    } catch (err) {
      toast.error(t(err?.reason === "off" ? "offline.cardOff" : "offline.failed"), toastOptions)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    await removeOfflineCard()
    setSnapshot(null)
    setBusy(false)
    toast.success(t("offline.removed"), toastOptions)
  }

  const savedOn = mine ? new Intl.DateTimeFormat(lang === "ne" ? "ne-NP-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(snapshot.saved_at)) : ""

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5 text-base">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-signal"><WifiOff className="size-4" aria-hidden="true" /></span>
          {t("offline.title")}
        </CardTitle>
        <CardDescription>{t("offline.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!supported ? (
          <Alert><AlertDescription>{t("offline.unsupported")}</AlertDescription></Alert>
        ) : (
          <>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="offline-card">{t("offline.switch")}</FieldLabel>
              </FieldContent>
              <Switch id="offline-card" checked={mine} disabled={busy} onCheckedChange={(on) => (on ? save() : remove())} />
            </Field>
            {busy && <p className="flex items-center gap-2 text-sm" role="status"><Spinner className="size-4" aria-hidden="true" />{t("offline.saving")}</p>}
            {mine && !busy && (
              <div className="flex flex-col gap-1 text-sm">
                <p className="font-medium">{t("offline.savedOn", { date: savedOn })}</p>
                <p className="text-xs text-pretty text-muted-foreground">{t("offline.stale")}</p>
              </div>
            )}
          </>
        )}
      </CardContent>
      {supported && mine && (
        <CardFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={save}>
            <Download data-icon="inline-start" />
            {t("offline.refresh")}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}

/* ── Install ─────────────────────────────────────────────────────────────── */

function InstallApp() {
  const { t, toastOptions } = useCardsText()
  const state = useInstallState()

  const install = async () => {
    const outcome = await promptInstall()
    if (outcome === "accepted") toast.success(t("install.accepted"), toastOptions)
    else if (outcome === "dismissed") toast(t("install.dismissed"), toastOptions)
  }

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5 text-base">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-signal"><Smartphone className="size-4" aria-hidden="true" /></span>
          {t("install.title")}
        </CardTitle>
        <CardDescription>{t("install.description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {state === "installed" && (
          <p className="flex items-center gap-2"><Check className="size-4 shrink-0 text-signal" aria-hidden="true" />{t("install.installed")}</p>
        )}
        {state === "ios" && (
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t("install.ios.title")}</p>
            <p className="text-pretty text-muted-foreground">{t("install.ios.body")}</p>
          </div>
        )}
        {state === "manual" && (
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t("install.manual.title")}</p>
            <p className="text-pretty text-muted-foreground">{t("install.manual.body")}</p>
          </div>
        )}
      </CardContent>
      {state === "prompt" && (
        <CardFooter>
          <Button type="button" onClick={install}>
            <Download data-icon="inline-start" />
            {t("install.button")}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
