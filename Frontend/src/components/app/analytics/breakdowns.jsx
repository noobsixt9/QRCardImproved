import { Bar, BarChart, CartesianGrid, Pie, PieChart, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { cn } from "@/lib/utils"
import { formatHour, formatNumber, percent } from "./util"

const DEVICE_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"]

/**
 * Share of visits by device: a donut with the total in the middle and a labelled list beside it.
 * `rows` is [{ name, value }]. `centerLabel` and `nameOf(name)` (optional) give the word under
 * the total and the device names in the page's language; English without them.
 */
export function DeviceDonut({ rows, className, centerLabel = "Visits", nameOf }) {
  const total = rows.reduce((n, row) => n + row.value, 0)
  const data = rows.map((row, i) => ({ ...row, name: nameOf ? nameOf(row.name) : row.name, fill: DEVICE_COLORS[i % DEVICE_COLORS.length] }))
  const config = Object.fromEntries(data.map((row) => [row.name, { label: row.name, color: row.fill }]))

  return (
    <div className={cn("flex flex-col items-center gap-6", className)}>
      <div className="relative">
        <ChartContainer config={config} className="aspect-square h-44">
          <PieChart>
            <ChartTooltip content={<ChartTooltipContent hideLabel nameKey="name" />} />
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={2} cornerRadius={3} stroke="none" startAngle={90} endAngle={-270} />
          </PieChart>
        </ChartContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{formatNumber(total)}</span>
          <span className="text-xs text-muted-foreground">{centerLabel}</span>
        </div>
      </div>
      <ul className="flex w-full flex-col gap-2.5">
        {data.map((row) => (
          <li key={row.name} className="flex items-center gap-2.5 text-sm">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: row.fill }} />
            <span className="flex-1 truncate">{row.name}</span>
            <span className="font-medium tabular-nums">{formatNumber(row.value)}</span>
            <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{percent(row.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// english-ok: the default for the admin pages; customer pages pass `label`
const HOURS_CONFIG = { scans: { label: "Visits", color: "var(--chart-1)" } }

/**
 * Visits by hour of day. `rows` is 24 rows of { hour, scans }. `label`, `hourOf(hour)` and
 * `rangeOf(hour)` (optional) give the series name, an hour and "9 AM to 10 AM" in the page's
 * language; English without them.
 */
export function HoursChart({ rows, className, label, hourOf = formatHour, rangeOf }) {
  const config = label ? { scans: { ...HOURS_CONFIG.scans, label } } : HOURS_CONFIG
  return (
    <ChartContainer config={config} className={cn("aspect-auto h-56 w-full", className)}>
      <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="18%" accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="hour" tickLine={false} axisLine={false} tickMargin={10} interval={2} tickFormatter={hourOf} />
        <YAxis width={32} tickLine={false} axisLine={false} tickMargin={4} tickCount={4} allowDecimals={false} />
        <ChartTooltip
          cursor={{ radius: 4 }}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => {
                const hour = payload?.[0]?.payload?.hour
                if (hour === undefined) return ""
                return rangeOf ? rangeOf(hour) : `${formatHour(hour)} to ${formatHour(hour + 1)}`
              }}
            />
          }
        />
        <Bar dataKey="scans" fill="var(--color-scans)" radius={[4, 4, 0, 0]} maxBarSize={24} />
      </BarChart>
    </ChartContainer>
  )
}
