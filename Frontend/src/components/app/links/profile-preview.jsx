import { Smartphone } from "lucide-react"
import { useHasActiveVerification } from "@/components/app/account/use-verified-email"
import { PhonePreview } from "@/components/app/profile/phone-preview"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { useProfileText } from "@/i18n/use-profile-text"

/*
 * The live preview of the public profile, shared by the Links and Appearance
 * pages. `preview` is { profile, loading, username, links, theme, options }.
 */

function Phone({ preview }) {
  const { t } = useProfileText()
  const { profile, loading, username, links, theme, options } = preview
  const verified = useHasActiveVerification()
  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-[19rem] flex-col" role="status" aria-label={t("preview.loading")}>
        <Skeleton className="h-[37.25rem] w-full rounded-[2.75rem]" />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <PhonePreview profile={profile || {}} links={links} theme={theme} username={username} options={options} verified={verified} />
      {!profile && (
        <p className="mx-auto max-w-[19rem] text-center text-xs text-pretty text-muted-foreground">
          {t("preview.placeholders")}
        </p>
      )}
    </div>
  )
}

/** The sticky right-hand column on large screens. Hidden below `lg`; use PreviewButton there. */
export function PreviewColumn({ preview }) {
  const { t } = useProfileText()
  return (
    <aside className="hidden lg:block" aria-label={t("preview.asideLabel")}>
      <div className="sticky top-20 flex flex-col gap-4">
        <h3 className="px-1 font-sans text-sm font-medium tracking-tight">{t("preview.title")}</h3>
        <Phone preview={preview} />
      </div>
    </aside>
  )
}

/** A header button that opens the same preview in a panel, for screens below `lg`. */
export function PreviewButton({ preview }) {
  const { t } = useProfileText()
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className="h-9 rounded-full px-4 lg:hidden">
          <Smartphone data-icon="inline-start" />
          {t("preview.button")}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[92svh] gap-0 overflow-y-auto rounded-t-2xl">
        <SheetHeader className="p-4">
          <SheetTitle>{t("preview.title")}</SheetTitle>
          <SheetDescription className="sr-only">{t("preview.sheetDescription")}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-8">
          <Phone preview={preview} />
        </div>
      </SheetContent>
    </Sheet>
  )
}
