import { cn } from "@/lib/utils"
import { Loader2Icon } from "lucide-react"
import { useCommonText } from "@/i18n/use-common-text"

function Spinner({
  className,
  ...props
}) {
  const { t } = useCommonText()
  return (
    <Loader2Icon data-slot="spinner" role="status" aria-label={t("state.loadingPage")} className={cn("size-4 animate-spin", className)} {...props} />
  )
}

export { Spinner }
