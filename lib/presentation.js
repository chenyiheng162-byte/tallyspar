import { format } from './amount.js'

export function formatReading(value, key, t) {
  return value == null ? t.unknown : format(value, key === 'neo' ? 0 : 8)
}

export function receiptLines(r, t) {
  const status = { received: t.txReceived, noMatch: t.txNoMatch, failed: t.txFailed, unknown: t.txUnknown }
  const lines = [status[r.status]]
  if (r.neo != null) lines.push(t.txNeo + ' · ' + formatReading(r.neo, 'neo', t))
  if (r.gas != null) lines.push(t.txGas + ' · ' + formatReading(r.gas, 'gas', t))
  if (r.aliases.length) lines.push(t.txAlias, ...r.aliases)
  if (r.other) lines.push(t.txOther)
  if (r.reward) lines.push(t.txReward)
  if (r.self) lines.push(t.txSelf)
  if (r.outgoing) lines.push(t.txOutgoing)
  lines.push(t.txNote)
  return lines
}
