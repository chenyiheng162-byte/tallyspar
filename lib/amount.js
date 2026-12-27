// GAS has eight decimal places. NEO is indivisible.
// Keep all calculations in atomic units. Null means we lack a reading or quote.
function invalid() {
  throw new Error('invalidAmount')
}

function checkDecimals(decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 8) invalid()
}

export function format(raw, decimals = 8) {
  checkDecimals(decimals)
  if (typeof raw !== 'bigint' && (typeof raw !== 'string' || !/^[+-]?[0-9]+$/.test(raw))) invalid()
  const value = BigInt(raw)
  if (decimals === 0) return value.toString()
  const digits = (value < 0n ? -value : value).toString().padStart(decimals + 1, '0')
  const fraction = digits.slice(-decimals).replace(/0+$/, '')
  return (value < 0n ? '-' : '') + digits.slice(0, -decimals) + (fraction ? '.' + fraction : '')
}

export function units(text, decimals = 8) {
  checkDecimals(decimals)
  // Bound pasted input before trimming or converting to BigInt.
  if (typeof text !== 'string' || text.length > 128) invalid()
  const amount = text.trim()
  if (!/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(amount)) invalid()
  const [whole, fraction = ''] = amount.split('.')
  if (fraction.length > decimals) invalid()
  const atoms = BigInt(whole + fraction.padEnd(decimals, '0')).toString()
  // A 256-bit integer needs at most 78 decimal digits.
  if (atoms.length > 78) invalid()
  return atoms
}

function optional(text, decimals = 8) {
  if (text === undefined || (typeof text === 'string' && !text.trim())) return null
  return BigInt(units(text, decimals))
}

function difference(raw, subtract) {
  if (raw == null || subtract === null) return null
  if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) invalid()
  return (BigInt(raw) - subtract).toString()
}

export function compare(reading, input = {}) {
  const walletNeo = optional(input.walletNeo, 0)
  const walletGas = optional(input.walletGas)
  const fee = optional(input.fee)
  const send = optional(input.send)
  const reserve = optional(input.reserve)
  if (fee === null && (send !== null || reserve !== null)) throw new Error('needFee')
  const budget = fee === null ? null : fee + (send ?? 0n) + (reserve ?? 0n)
  return {
    neoDelta: difference(reading.neo, walletNeo),
    gasDelta: difference(reading.gas, walletGas),
    remainder: difference(reading.gas, budget)
  }
}
