import { useMemo, useState } from "react"
import { Download, Monitor, ScanLine, Search, Smartphone, X } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAnalyticsText } from "@/i18n/use-analytics-text"
import { cn } from "@/lib/utils"
import { PANEL } from "../page"
import { actionLabel, agoText, cityLabel, countText, deviceLabel, momentText, sourceLabel } from "./text"
import { downloadCsv, SCAN_COLUMNS, scanRows } from "./util"

/**
 * The latest activity (visits, link clicks, saved contacts), with search, a source filter and
 * its own export. `scans` is RECENT_SCANS-shaped; what each row says (the action, the device,
 * the source) is shown, searched and exported in the page's language.
 */
export function RecentScans({ scans, className }) {
  const { t, toastOptions } = useAnalyticsText()
  const [query, setQuery] = useState("")
  const [source, setSource] = useState("all")
  const [now] = useState(() => Date.now())

  // Each row as it reads in the chosen language. A source is known by its key (`source`);
  // an older answer without one is known by the label it came with (`via`).
  const rows = scans.map((scan) => ({
    ...scan,
    sourceId: scan.source || scan.via,
    action: actionLabel(scan.action, t),
    device: deviceLabel(scan.device, t),
    city: cityLabel(scan.city, t),
    via: sourceLabel(scan.source, t, scan.via),
    desktop: scan.device === "Desktop",
    printed: scan.source ? scan.source === "qr" : scan.via === "Printed Card QR",
  }))
  const sources = useMemo(() => [...new Map(scans.map((scan) => [scan.source || scan.via, scan])).entries()], [scans])
  const q = query.trim().toLowerCase()
  const visible = rows.filter((scan) =>
    (source === "all" || scan.sourceId === source) &&
    (!q || [scan.action, scan.device, scan.city, scan.via].some((field) => String(field).toLowerCase().includes(q))),
  )

  const filtered = query.trim() !== "" || source !== "all"
  const clear = () => { setQuery(""); setSource("all") }

  const exportVisible = () => {
    const columns = SCAN_COLUMNS.map((column) => ({ ...column, label: t(`column.${column.key === "via" ? "source" : column.key}`) }))
    const count = downloadCsv("qrcard-recent-activity", columns, scanRows(visible, now))
    toast.success(countText(t, "export.count", count), toastOptions)
  }

  return (
    <Card className={cn(PANEL, className)}>
      <CardHeader>
        <CardTitle className="text-base">{t("recent.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <InputGroup className="sm:max-w-64">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("recent.search")} aria-label={t("recent.search")} />
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label={t("recent.clearSearch")} onClick={() => setQuery("")}>
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <div className="flex items-center gap-2 sm:ml-auto">
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger aria-label={t("recent.filter")} className="flex-1 sm:flex-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">{t("recent.allSources")}</SelectItem>
                  {sources.map(([id, scan]) => <SelectItem key={id} value={id}>{sourceLabel(scan.source, t, scan.via)}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={exportVisible} disabled={visible.length === 0}>
              <Download data-icon="inline-start" />
              {t("recent.export")}
            </Button>
          </div>
        </div>

        {visible.length === 0 ? (
          <Empty className="border py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ScanLine aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>{filtered ? t("recent.noMatchTitle") : t("recent.emptyTitle")}</EmptyTitle>
              {filtered && <EmptyDescription>{t("recent.noMatchBody")}</EmptyDescription>}
            </EmptyHeader>
            {filtered && (
              <EmptyContent>
                <Button variant="outline" onClick={clear}>{t("recent.clearFilters")}</Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <div className="-mx-(--card-spacing) border-y sm:mx-0 sm:rounded-xl sm:border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4 text-muted-foreground">{t("column.time")}</TableHead>
                  <TableHead className="text-muted-foreground">{t("column.action")}</TableHead>
                  <TableHead className="text-muted-foreground">{t("column.device")}</TableHead>
                  <TableHead className="text-muted-foreground">{t("column.city")}</TableHead>
                  <TableHead className="pr-4 text-muted-foreground">{t("column.source")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((scan) => {
                  const DeviceIcon = scan.desktop ? Monitor : Smartphone
                  return (
                    <TableRow key={scan.id}>
                      <TableCell className="pl-4">
                        <span className="flex flex-col">
                          <span className="font-medium">{agoText(scan.minutesAgo, t)}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">{momentText(now - scan.minutesAgo * 6e4, t)}</span>
                        </span>
                      </TableCell>
                      <TableCell>{scan.action}</TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          <DeviceIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                          {scan.device}
                        </span>
                      </TableCell>
                      <TableCell>{scan.city}</TableCell>
                      <TableCell className="pr-4">
                        <Badge variant={scan.printed ? "secondary" : "outline"}>{scan.via}</Badge>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}

        <p className="text-xs text-muted-foreground tabular-nums">
          {countText(t, "recent.showing", scans.length, { shown: visible.length, total: scans.length })}
        </p>
      </CardContent>
    </Card>
  )
}
