import { format } from './amount.js'

export function formatReading(value, key, t) {
  return value == null ? t.unknown : format(value, key === 'neo' ? 0 : 8)
}

// Keep the spoken verdict, the printed slip and the CLI in agreement.
export function paymentDetails(r, t) {
  const status = { received: t.txReceived, noMatch: t.txNoMatch, failed: t.txFailed, unknown: t.txUnknown }
  const amounts = []
  if (r.neo != null) amounts.push(t.txNeo + ' · ' + formatReading(r.neo, 'neo', t))
  if (r.gas != null) amounts.push(t.txGas + ' · ' + formatReading(r.gas, 'gas', t))
  const warnings = []
  if (r.neo != null && r.gas == null) warnings.push(t.txNoGas)
  if (r.aliases.length) warnings.push(t.txAlias)
  if (r.other) warnings.push(t.txOther)
  if (r.reward) warnings.push(t.txReward)
  if (r.self) warnings.push(t.txSelf)
  if (r.outgoing) warnings.push(t.txOutgoing)
  return { conclusion: status[r.status], amounts, warnings }
}
