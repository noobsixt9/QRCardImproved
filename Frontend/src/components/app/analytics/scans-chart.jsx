import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { cn } from "@/lib/utils"
import { formatDay } from "./util"

const CONFIG = {
  // english-ok: defaults for the admin pages; customer pages pass `labels`
  scans: { label: "Visits", color: "var(--chart-1)" },
  // english-ok: defaults for the admin pages; customer pages pass `labels`
  unique: { label: "Estimated Unique Visitors", color: "var(--chart-2)" },
}

/**
 * Daily visits as an area chart. `data` is rows of { date, scans, unique };
 * `series` picks which of those to draw, back to front. `labels` ({ scans, unique })
 * replaces the English series names, for a page that has its own wording. `labelFor(row)`
 * replaces the tooltip heading, for rows that are not single days (a week). `dayOf(iso, long)`
 * writes a day in the page's language (the axis, and the tooltip heading); English without it.
 */
export function ScansChart({ data, series = ["scans"], className, labels, labelFor, dayOf = formatDay }) {
  const config = labels
    ? Object.fromEntries(Object.entries(CONFIG).map(([key, entry]) => [key, { ...entry, label: labels[key] || entry.label }]))
    : CONFIG
  return (
    <div className="flex flex-col gap-3">
      {series.length > 1 && (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((key) => (
            <li key={key} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ background: config[key].color }} />
              {config[key].label}
            </li>
          ))}
        </ul>
      )}
      <ChartContainer config={config} className={cn("aspect-auto h-64 w-full", className)}>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
          <defs>
            {series.map((key, i) => (
              <linearGradient key={key} id={`scans-fill-${key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={`var(--color-${key})`} stopOpacity={i === 0 ? 0.28 : 0.18} />
                <stop offset="100%" stopColor={`var(--color-${key})`} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={10} minTickGap={36} tickFormatter={(value) => dayOf(value)} />
          <YAxis width={32} tickLine={false} axisLine={false} tickMargin={4} tickCount={5} allowDecimals={false} />
          <ChartTooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={<ChartTooltipContent indicator="line" labelFormatter={(_, payload) => (labelFor ? labelFor(payload?.[0]?.payload) : dayOf(payload?.[0]?.payload?.date, true))} />}
          />
          {series.map((key) => (
            <Area
              key={key}
              dataKey={key}
              type="monotone"
              stroke={`var(--color-${key})`}
              strokeWidth={2}
              fill={`url(#scans-fill-${key})`}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
            />
          ))}
        </AreaChart>
      </ChartContainer>
    </div>
  )
}
