import { Plus } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { useProfileText } from "@/i18n/use-profile-text"

/**
 * The server's completeness score (published details only) with the saved fields,
 * draft included, that are still empty.
 * `missing` is [{ key, label }]; `onPick(key)` takes the user to that field.
 */
export function ProfileCompleteness({ score, missing, total, onPick }) {
  const { t } = useProfileText()
  const filled = total - missing.length
  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("completeness.title")}</CardTitle>
        {missing.length > 0 && <CardDescription>{t("completeness.description")}</CardDescription>}
        <CardAction>
          <Badge variant="secondary" className="tabular-nums">{t("completeness.saved", { filled, total })}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <span className="font-sans text-3xl font-semibold tracking-tight tabular-nums">{score}%</span>
          <Progress value={score} className="h-1.5" aria-label={t("completeness.aria")} />
        </div>
        {missing.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("completeness.missing")}</span>
            <ul className="flex flex-wrap gap-2">
              {missing.map((item) => (
                <li key={item.key}>
                  <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => onPick(item.key)}>
                    <Plus data-icon="inline-start" />
                    {item.label}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
