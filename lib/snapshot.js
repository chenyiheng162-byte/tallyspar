import { parseAddress } from './address.js'

export const SNAPSHOT_LIMIT = 4096
const n3 = 'Neo N3 MainNet'
const precision = { neo: 0, gas: 8, pending: 8 }
const fields = Object.keys(precision)

function check(ok) {
  if (!ok) throw Error('invalidSnapshot')
}

function validate(file) {
  check(file?.format === 'tallyspar' && file.version === 1)
  const { network, at, address, units } = file
  check(network === n3 && Object.keys(file).length === 6 + fields.length)
  check(units && Object.keys(units).length === fields.length)
  check(typeof address === 'string' && /^N[1-9A-HJ-NP-Za-km-z]{33}$/.test(address))
  check(typeof at === 'string' && Number.isFinite(Date.parse(at)) &&
    new Date(at).toISOString() === at.replace(/(T\d\d:\d\d:\d\d)Z$/, '$1.000Z'))
  for (const key of fields) {
    check(units[key] === precision[key])
    const value = file[key]
    if (value === null) continue
    check(typeof value === 'string' && /^(0|[1-9][0-9]{0,76})$/.test(value))
    check(BigInt(value) < (1n << 255n))
    if (key === 'neo') check(BigInt(value) <= 100_000_000n)
  }
  // A zero NEO reading and positive pending GAS would conflict in reconcile().
  check(file.neo !== '0' || file.pending === null || file.pending === '0')
  return file
}

// Keep only the public account and readings. Never include wallet inputs or node replies.
export function makeSnapshot(reading) {
  if (reading?.saved) throw Error('snapshotDemo')
  const { network = n3, address, at, neo, gas, pending } = reading ?? {}
  return validate({ format: 'tallyspar', version: 1, network, address, at,
    units: { ...precision }, neo, gas, pending })
}

export async function parseSnapshot(text) {
  check(typeof text === 'string' && text.length <= SNAPSHOT_LIMIT &&
    new TextEncoder().encode(text).length <= SNAPSHOT_LIMIT)
  try {
    const file = validate(JSON.parse(text))
    // Our writer uses literal ASCII. Reject duplicate keys and rounded JSON numbers.
    check(JSON.stringify(file).replace(/\s/g, '') === text.replace(/\s/g, ''))
    await parseAddress(file.address)
    return file
  } catch {
    throw Error('invalidSnapshot')
  }
}

export function compareSnapshots(before, after) {
  validate(before)
  validate(after)
  if (before.address !== after.address) throw Error('snapshotMismatch')
  if (Date.parse(before.at) >= Date.parse(after.at)) throw Error('snapshotOrder')
  const delta = {}
  for (const key of fields) {
    delta[key] = before[key] === null || after[key] === null
      ? null : (BigInt(after[key]) - BigInt(before[key])).toString()
  }
  return delta
}
