import type { CostRule, RetailPrice, RouteSnapshot } from '../../video-contracts/src/internal.ts'

function positive(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0
}

export function estimateCost(rule: CostRule, seconds: number): number {
  if (rule.billingUnit !== 'per_second' || rule.currency !== 'USD' || !rule.version.trim()
    || !positive(rule.unitPriceMicros) || !positive(seconds)) throw new Error('unsupported_cost_rule')
  const micros = rule.unitPriceMicros * seconds
  if (!positive(micros)) throw new Error('invalid_cost')
  return micros
}

export function resolveRetail(defaults: RetailPrice, override: Partial<RetailPrice> = {}): RetailPrice {
  const price = { ...defaults, ...override }
  if (!positive(price.creditCost) || !positive(price.singlePriceCents) || !/^[A-Z]{3}$/.test(price.currency)) {
    throw new Error('invalid_retail_price')
  }
  return price
}

export function estimateSnapshotCost(snapshot: RouteSnapshot): number {
  if (!snapshot.execution) throw new Error('missing_cost_rule')
  return estimateCost(snapshot.execution.costRule, snapshot.input.parameters.durationSeconds)
}
