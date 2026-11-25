/*
 * The plan comparison table as data. Plain functions over GET /api/plans/public
 * ({ plans, config }); the table component and the tests read the same rows.
 *
 * Only ACCOUNT plans carry limits and switches. A product (printed cards) is bought per order
 * on any plan and a team tier is arranged per team, so neither is a column of this table.
 */

/** The plans that can be compared for an audience. Only "individuals" has any: account plans. */
export function comparablePlans(plans, audience = "individuals") {
  if (audience !== "individuals" || !Array.isArray(plans)) return []
  return plans.filter((plan) => plan && plan.kind === "ACCOUNT" && plan.limits && typeof plan.limits === "object" && plan.features && typeof plan.features === "object")
}

/** Entries of the audience that are left out of the table, for its caption: { products, teams }. */
export function leftOut(plans, audience = "individuals") {
  const list = Array.isArray(plans) ? plans : []
  return {
    products: audience === "individuals" && list.some((plan) => plan?.kind === "PRODUCT"),
    teams: audience === "teams" && list.some((plan) => plan?.kind === "TEAM"),
  }
}

/**
 * One cell: what a plan gives of a row.
 *   { type: "count", count, per: "month" | null }   a number ("10 / month", "Up to 6")
 *   { type: "any" }                                 no limit
 *   { type: "yes" } | { type: "no" }                a switch
 */
export function cellOf(plan, row) {
  if (row.kind === "feature") return { type: plan.features?.[row.key] === false ? "no" : "yes" }
  const value = plan.limits?.[row.key]
  if (!Number.isInteger(value)) return { type: "any" }
  return { type: "count", count: value, per: row.kind === "counter" ? "month" : null }
}

/**
 * The table: { plans, rows: [{ key, kind, label, cells[] }] }, rows in the order of the
 * server's config (monthly allowances, caps, then switches), one cell per plan.
 * `label` is the server's English label, for when the page has no words of its own.
 * Empty rows when there is nothing to compare or the config did not arrive.
 */
export function compareTable(plans, config, audience = "individuals") {
  const columns = comparablePlans(plans, audience)
  const defs = [
    ...(Array.isArray(config?.limits) ? config.limits : []).map((limit) => ({ key: limit.key, kind: limit.kind === "counter" ? "counter" : "cap", label: limit.label || limit.key })),
    ...(Array.isArray(config?.features) ? config.features : []).map((feature) => ({ key: feature.key, kind: "feature", label: feature.label || feature.key })),
  ].filter((row) => typeof row.key === "string" && row.key)
  if (!columns.length) return { plans: [], rows: [] }
  return { plans: columns, rows: defs.map((row) => ({ ...row, cells: columns.map((plan) => cellOf(plan, row)) })) }
}

/** Is there a table worth showing? One plan alone is still a list of what it includes. */
export const hasComparison = (table) => table.plans.length > 0 && table.rows.length > 0

/** Do the plans differ on this row? (A row where every plan gives the same can be drawn quieter.) */
export const rowDiffers = (row) => new Set(row.cells.map((cell) => `${cell.type}:${cell.count ?? ""}`)).size > 1
