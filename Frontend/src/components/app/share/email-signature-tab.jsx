import { useEffect, useState } from "react"
import QRCode from "qrcode"
import { Check, Code2, Copy } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCommonText } from "@/i18n/use-common-text"
import { useShareText } from "@/i18n/use-share-text"
import { cn } from "@/lib/utils"
import { ACCENTS, buildSignatureHtml } from "./signature-html"

/** An email signature with the person's details and QR, to paste into a mail app. */
export function EmailSignatureTab({ person }) {
  const [layout, setLayout] = useState("executive")
  const [accent, setAccent] = useState(ACCENTS[0].hex)
  const [showQr, setShowQr] = useState(true)
  const [showPhone, setShowPhone] = useState(true)
  const [showWebsite, setShowWebsite] = useState(true)
  const [copied, setCopied] = useState(false)
  const [qrPngUrl, setQrPngUrl] = useState("")
  const { t } = useShareText()
  const { t: tc } = useCommonText()

  // Tagged, so visits from the signature are counted as Email Signature.
  const sigUrl = `${person.profileUrl}?src=email-sig`

  useEffect(() => {
    let live = true
    QRCode.toDataURL(sigUrl, { width: 240, margin: 1, color: { dark: "#0b0f0d", light: "#ffffff" } })
      .then((url) => { if (live) setQrPngUrl(url) })
      .catch(() => {})
    return () => { live = false }
  }, [sigUrl])

  const signatureHtml = buildSignatureHtml({
    name: person.name,
    role: person.role,
    company: person.company,
    email: person.email,
    phone: person.phone,
    website: person.website,
    profileUrl: sigUrl,
    qrDataUrl: qrPngUrl,
    layout,
    accent,
    showQr,
    showPhone,
    showWebsite,
  })

  const copyRich = async () => {
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        const plain = [[person.name, person.tagline].filter(Boolean).join(" — "), sigUrl].join("\n")
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([signatureHtml], { type: "text/html" }),
            "text/plain": new Blob([plain], { type: "text/plain" }),
          }),
        ])
      } else {
        await navigator.clipboard.writeText(signatureHtml)
      }
      setCopied(true)
      toast.success(t("signature.toast.copied"), { description: t("signature.toast.copiedHint") })
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t("signature.toast.copyFailed"))
    }
  }

  const copyHtml = async () => {
    try {
      await navigator.clipboard.writeText(signatureHtml)
      toast.success(t("signature.toast.htmlCopied"))
    } catch {
      toast.error(t("signature.toast.htmlCopyFailed"))
    }
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("signature.style.title")}</CardTitle>
          <CardDescription>{t("signature.style.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>{t("signature.layout")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={layout} onValueChange={(v) => v && setLayout(v)} className="w-full">
                <ToggleGroupItem value="executive" className="flex-1">{t("signature.layout.executive")}</ToggleGroupItem>
                <ToggleGroupItem value="classic" className="flex-1">{t("signature.layout.classic")}</ToggleGroupItem>
                <ToggleGroupItem value="compact" className="flex-1">{t("signature.layout.compact")}</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field>
              <FieldLabel>{t("signature.accent")}</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {ACCENTS.map((a) => (
                  <button
                    key={a.hex}
                    type="button"
                    onClick={() => setAccent(a.hex)}
                    aria-label={t(a.nameKey)}
                    aria-pressed={accent === a.hex}
                    className={cn(
                      "size-7 rounded-full ring-2 ring-offset-2 ring-offset-card transition-transform hover:scale-105",
                      accent === a.hex ? "ring-foreground" : "ring-transparent",
                    )}
                    style={{ backgroundColor: a.hex }}
                  />
                ))}
              </div>
            </Field>

            <Separator />

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="sig-qr">{t("signature.includeQr")}</FieldLabel>
              </FieldContent>
              <Switch id="sig-qr" checked={showQr} onCheckedChange={setShowQr} />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="sig-phone">{t("signature.showPhone")}</FieldLabel>
              </FieldContent>
              <Switch id="sig-phone" checked={showPhone} onCheckedChange={setShowPhone} />
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="sig-web">{t("signature.showWebsite")}</FieldLabel>
              </FieldContent>
              <Switch id="sig-web" checked={showWebsite} onCheckedChange={setShowWebsite} />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("signature.preview.title")}</CardTitle>
          <CardAction>
            <Badge variant="outline" className="font-mono text-[11px]">?src=email-sig</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          {/* A mock mail window. It stays light in both themes, because the signature is built for a white email. */}
          <div className="overflow-hidden rounded-2xl border bg-white text-zinc-900 shadow-sm">
            <div className="flex items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs text-zinc-500">
              <span className="size-2.5 rounded-full bg-zinc-300" />
              <span className="size-2.5 rounded-full bg-zinc-300" />
              <span className="size-2.5 rounded-full bg-zinc-300" />
              <span className="ml-2 font-medium text-zinc-700">{t("signature.preview.newMessage")}</span>
            </div>
            <div className="flex flex-col gap-4 p-4 text-sm sm:p-6">
              <p className="text-zinc-600">{t("signature.preview.sampleBody")}</p>
              <div className="overflow-x-auto border-t border-zinc-100 pt-4" dangerouslySetInnerHTML={{ __html: signatureHtml }} />
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button className="rounded-full px-5" onClick={copyRich}>
            {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            {copied ? tc("action.copied") : t("signature.copy")}
          </Button>
          <Button variant="outline" className="rounded-full px-4" onClick={copyHtml}>
            <Code2 data-icon="inline-start" />
            {t("signature.copyHtml")}
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
