import { useEffect, useState } from "react"
import { Copy, IdCard } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { useIdcheckText } from "@/i18n/use-idcheck-text"
import { idCheckApi } from "@/services/saasApi"
import { IdCardView } from "./id-card"

/**
 * The signed-in member's own ID on the Teams page: shown only while their team has the
 * public ID check switched on. Renders nothing otherwise, or when it cannot be loaded.
 */
export function MemberId() {
  const { t, containerProps, toastOptions } = useIdcheckText()
  const [id, setId] = useState(null)

  useEffect(() => {
    let live = true
    idCheckApi.mine().then((data) => { if (live) setId(data) }).catch(() => {})
    return () => { live = false }
  }, [])

  if (!id || !id.enabled) return null
  const kind = id.kind === "SCHOOL" ? "SCHOOL" : "BUSINESS"

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id.url)
      toast.success(t("action.copied"), toastOptions)
    } catch {
      toast.error(t("action.copyFailed"), toastOptions)
    }
  }

  return (
    <Card className={PANEL} {...containerProps()}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <IdCard className="size-5 text-signal" aria-hidden="true" />
          {t("mine.title")}
        </CardTitle>
        <CardDescription>{t("mine.description", { role: t(`mine.role.${kind}`) })}</CardDescription>
      </CardHeader>
      <CardContent>
        <IdCardView id={id} />
      </CardContent>
      {id.url && (
        <CardFooter>
          <Button type="button" variant="outline" className="rounded-full px-5" onClick={copy}>
            <Copy data-icon="inline-start" />
            {t("action.copyLink")}
          </Button>
        </CardFooter>
      )}
    </Card>
  )
}
