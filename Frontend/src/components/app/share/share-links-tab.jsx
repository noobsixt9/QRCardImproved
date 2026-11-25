import { useState } from "react"
import { Check, Copy, MessageCircle, RotateCcw, Send, Share2 } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Textarea } from "@/components/ui/textarea"
import { useCommonText } from "@/i18n/use-common-text"
import { useShareText } from "@/i18n/use-share-text"
import { cn } from "@/lib/utils"
import { shareText, viberShareUrl, whatsappShareUrl } from "./share-links"

// The phone's own share sheet. Missing in some desktop browsers.
const CAN_SHARE = typeof navigator !== "undefined" && typeof navigator.share === "function"

/** The profile link with a message, ready to send through WhatsApp, Viber, or the phone's share sheet. */
export function ShareLinksTab({ person, copied, onCopyLink }) {
  // Null until the person edits the message, so the suggestion can still pick up their name once it loads.
  const [draft, setDraft] = useState(null)
  const { t } = useShareText()
  const { t: tc } = useCommonText()
  // The message a person sends with their link, in the language they are using. They can edit it before sharing.
  const suggestion = person.name === person.handle
    ? t("links.default.noName")
    : t("links.default.withName", { name: person.name })
  const message = draft ?? suggestion
  const text = shareText(message, person.profileUrl)

  const shareNative = async () => {
    try {
      await navigator.share({ title: t("links.shareTitle", { name: person.name }), text: message.trim(), url: person.profileUrl })
    } catch (err) {
      // Closing the share sheet is not an error.
      if (err?.name !== "AbortError") toast.error(t("links.toast.shareFailed"))
    }
  }

  return (
    <Card className={cn(PANEL, "max-w-2xl")}>
      <CardHeader>
        <CardTitle className="text-base">{t("links.title")}</CardTitle>
        <CardDescription>{t("links.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="share-link">{t("links.profileLink")}</FieldLabel>
            <InputGroup>
              <InputGroupInput id="share-link" readOnly value={person.profileUrl} onFocus={(e) => e.target.select()} />
              <InputGroupAddon align="inline-end">
                <InputGroupButton onClick={onCopyLink}>
                  {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                  {copied ? tc("action.copied") : tc("action.copy")}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </Field>

          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="share-message">{t("links.message")}</FieldLabel>
              {draft !== null && draft !== suggestion && (
                <Button type="button" variant="ghost" size="xs" onClick={() => setDraft(null)}>
                  <RotateCcw data-icon="inline-start" />
                  {t("links.reset")}
                </Button>
              )}
            </div>
            <Textarea id="share-message" rows={3} maxLength={300} value={message} onChange={(e) => setDraft(e.target.value)} />
            <FieldDescription>{t("links.messageHelp")}</FieldDescription>
          </Field>
        </FieldGroup>
      </CardContent>
      <CardFooter className="flex-col items-start gap-3">
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full px-4" asChild>
            <a href={whatsappShareUrl(text)} target="_blank" rel="noopener noreferrer">
              <MessageCircle data-icon="inline-start" />
              {t("links.whatsapp")}
            </a>
          </Button>
          <Button variant="outline" className="rounded-full px-4" asChild>
            <a href={viberShareUrl(text)}>
              <Send data-icon="inline-start" />
              {t("links.viber")}
            </a>
          </Button>
          {CAN_SHARE && (
            <Button type="button" variant="outline" className="rounded-full px-4" onClick={shareNative}>
              <Share2 data-icon="inline-start" />
              {t("links.moreApps")}
            </Button>
          )}
        </div>
        <p className="text-xs text-pretty text-muted-foreground">
          {t("links.viberNote")}
        </p>
      </CardFooter>
    </Card>
  )
}
