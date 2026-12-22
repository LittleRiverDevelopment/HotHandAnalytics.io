import { americanToDecimal } from './odds-utils'
import type { ArbitrageLeg, ArbitrageOpportunity } from './types'

/** Dollars for one leg at the stake typed on the Arbitrage view. */
export function arbLegStake(stakeTotal: number, stakePercent: number): number {
  if (!Number.isFinite(stakeTotal) || !Number.isFinite(stakePercent) || stakeTotal <= 0) return 0
  return (stakeTotal * stakePercent) / 100
}

/** What that book returns if this leg wins, from the American price already on screen. */
export function arbLegPayout(legStake: number, americanOdds: number): number {
  if (!Number.isFinite(legStake) || !Number.isFinite(americanOdds) || americanOdds === 0 || legStake <= 0) {
    return 0
  }
  return legStake * americanToDecimal(americanOdds)
}

/**
 * Guaranteed return for this arbitrage at the current stake.
 * Uses the legs already on screen. A larger stake scales the same prices.
 */
export function arbGuaranteedPayout(
  arb: Pick<ArbitrageOpportunity, 'legs'>,
  stakeTotal: number
): number {
  if (arb.legs.length === 0) return 0
  const payouts = arb.legs.map(leg => arbLegPayout(arbLegStake(stakeTotal, leg.stakePercent), leg.odds))
  return Math.min(...payouts)
}

export function formatArbMoney(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0
  return `$${value.toFixed(2)}`
}

export function arbLegPayoutFromStake(
  leg: Pick<ArbitrageLeg, 'odds' | 'stakePercent'>,
  stakeTotal: number
): number {
  return arbLegPayout(arbLegStake(stakeTotal, leg.stakePercent), leg.odds)
}
