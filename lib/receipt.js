import { parseAddress } from './address.js'
import { endpoints } from './check.js'
import { GAS, NEO } from './decode.js'
import { rpc } from './rpc.js'

const gasNamesakes = new Set([
  '0x53186ae99546421509079d44a5383ed26e3bca44',
  '0xb249c1c038545a9e9d223f54accd85e457e4909e'
])

function requireField(ok) {
  if (!ok) throw Error('badReply')
}

function hash256(value) {
  return typeof value === 'string' && /^0x[A-Fa-f0-9]{64}$/.test(value)
}

function party(item) {
  if (item?.type === 'Any' && item.value == null) return null
  const value = item?.value
  requireField(item?.type === 'ByteString' && typeof value === 'string' && /^[A-Za-z0-9+/]{27}=$/.test(value))
  // A script hash is exactly 20 bytes in serialized order, with canonical padding.
  const bytes = atob(value)
  requireField(btoa(bytes) === value)
  return '0x' + Array.from(bytes, c => c.charCodeAt(0).toString(16).padStart(2, '0')).reverse().join('')
}

function transfers(notifications) {
  const events = []
  for (const event of notifications) {
    requireField(typeof event?.contract === 'string' && /^0x[A-Fa-f0-9]{40}$/.test(event.contract))
    requireField(typeof event.eventname === 'string' && event.eventname.length > 0)
    requireField(event.state?.type === 'Array' && Array.isArray(event.state.value))
    if (event.eventname !== 'Transfer') continue
    // Unsupported Transfer shapes cannot establish that a payment was absent.
    requireField(event.state.value.length === 3)
    const [sender, recipient, amount] = event.state.value
    const from = party(sender)
    const to = party(recipient)
    requireField(from || to)
    const contract = event.contract.toLowerCase()
    requireField(amount?.type === 'Integer' && typeof amount.value === 'string' &&
      /^(0|[1-9][0-9]{0,76})$/.test(amount.value))
    const value = BigInt(amount.value)
    requireField(value < (1n << 255n) && (contract !== NEO || value <= 100_000_000n))
    events.push({ contract, from, to, atoms: amount.value })
  }
  return events
}

async function readReceipt(node, txid, options) {
  const request = (method, params) => rpc(endpoints[node], method, params, options)
  const version = await request('getversion', [])
  requireField(version?.protocol?.network === 860833102 && version.protocol.addressversion === 53)
  const [tx, log] = await Promise.all([
    request('getrawtransaction', [txid, 1]).catch(() => null),
    request('getapplicationlog', [txid]).catch(() => null)
  ])
  requireField(hash256(tx?.hash) && tx.hash.toLowerCase() === txid)
  requireField(hash256(tx.blockhash) && !/^0x0+$/.test(tx.blockhash))
  requireField(Number.isSafeInteger(tx.confirmations) && tx.confirmations > 0 && tx.confirmations <= 2 ** 32)
  requireField(hash256(log?.txid) && log.txid.toLowerCase() === txid)
  requireField(Array.isArray(log.executions) && log.executions.length === 1)
  const execution = log.executions[0]
  requireField(execution?.trigger === 'Application' && execution.vmstate === tx.vmstate)
  requireField(Array.isArray(execution.notifications))
  const blockHash = tx.blockhash.toLowerCase()
  // A failed execution rolls back transfers, even if one node retained notifications.
  if (tx.vmstate === 'FAULT') return { blockHash, failed: true }
  requireField(tx.vmstate === 'HALT' && execution.exception == null)
  return { blockHash, events: transfers(execution.notifications) }
}

function summarize(result, events, hash) {
  for (const { contract, from, to, atoms } of events) {
    if (atoms === '0') continue
    if (contract !== GAS && contract !== NEO) {
      if (to !== hash) continue
      if (!gasNamesakes.has(contract)) result.other = true
      else if (!result.aliases.includes(contract)) result.aliases.push(contract)
      continue
    }
    if (from === hash) {
      if (to === hash) result.self = true
      else result.outgoing = true
    } else if (to === hash && !from) {
      if (contract === GAS) result.reward = true
    } else if (to === hash) {
      const key = contract === GAS ? 'gas' : 'neo'
      result[key] = (BigInt(result[key] ?? 0) + BigInt(atoms)).toString()
      result.status = 'received'
    }
  }
}

export async function checkReceipt(address, txid, { signal, fetchImpl } = {}) {
  if (typeof txid !== 'string' || txid.length > 128 || !hash256(txid.trim())) throw Error('invalidTx')
  txid = txid.trim().toLowerCase()
  const account = await parseAddress(address)
  const [a, b] = await Promise.all(['coz', 'nspcc'].map(node =>
    readReceipt(node, txid, { signal, fetchImpl }).catch(() => null)))
  if (signal?.aborted) throw Error('cancelled')
  const result = {
    address: account.address, txid, status: 'unknown', blockHash: null, neo: null, gas: null,
    aliases: [], other: false, reward: false, self: false, outgoing: false
  }
  // Compare ordered events before summing. Equal totals can hide different senders.
  if (!a || !b || JSON.stringify(a) !== JSON.stringify(b)) return result
  result.blockHash = a.blockHash
  result.status = a.failed ? 'failed' : 'noMatch'
  if (!a.failed) summarize(result, a.events, account.hash)
  return result
}
