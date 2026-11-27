import { Copy } from "lucide-react"
import { QrMatrix } from "@/components/landing/qr-matrix"
import { StyledQr } from "@/components/app/share/styled-qr"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { usePublicText } from "@/i18n/use-public-text"

/** The profile's own QR code, for showing the card to the next person. */
export function QrDialog({ open, onOpenChange, name, pageUrl, design = null, onCopy }) {
  const { t, isNepali, containerProps } = usePublicText()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-sans sm:max-w-xs" {...containerProps()}>
        <DialogHeader className="items-center text-center">
          <DialogTitle className={isNepali ? "leading-snug" : undefined}>{name}</DialogTitle>
          <DialogDescription>{t("qr.description")}</DialogDescription>
        </DialogHeader>
        <div className="mx-auto w-56 rounded-2xl bg-paper p-4 text-ink shadow-inner ring-1 ring-border">
          {design ? (
            <StyledQr design={design} value={pageUrl} size={240} className="[&_canvas]:aspect-square [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:aspect-square [&_svg]:h-auto [&_svg]:w-full aspect-square w-full" />
          ) : (
            <QrMatrix value={pageUrl} className="w-full" aria-label={t("qr.alt", { name })} />
          )}
        </div>
        <p className="truncate text-center font-mono text-xs text-muted-foreground">{pageUrl.replace(/^https?:\/\//, "")}</p>
        <DialogFooter className="sm:justify-center">
          <Button variant="outline" className="w-full rounded-full" onClick={() => onCopy("qr-url", pageUrl, t("contact.profileLink"))}>
            <Copy data-icon="inline-start" />
            {t("qr.copyLink")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
