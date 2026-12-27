import { parseAddress } from './address.js'
import { NEO, GAS, decode } from './decode.js'
import { rpc } from './rpc.js'

export const endpoints = {
  coz: 'https://mainnet1.neo.coz.io:443',
  nspcc: 'https://rpc10.n3.nspcc.ru:10331',
  ngd: 'https://n3seed1.ngd.network:10332'
}

function calls({ address, hash }) {
  const invoke = (token, name) => ['invokefunction', [token, name, [{ type: 'Hash160', value: hash }]]]
  return {
    neo: invoke(NEO, 'balanceOf'),
    gas: invoke(GAS, 'balanceOf'),
    state: invoke(NEO, 'getAccountState'),
    index: ['getnep17balances', [address]],
    pending: ['getunclaimedgas', [address]],
    committee: ['getcommittee', []]
  }
}

const problems = new Set(['timeout', 'cancelled', 'network', 'badReply', 'tooLarge', 'rpcError', 'wrongNetwork', 'moved', 'heightGap'])
function reason(error) {
  return problems.has(error?.message) ? error.message : 'badReply'
}

async function readNode(account, node, options) {
  const row = { node, errors: {} }
  const request = (method, params = []) => rpc(endpoints[node], method, params, options)
  async function tip() {
    const n = await request('getblockcount')
    if (!Number.isSafeInteger(n) || n < 1 || n > 2 ** 32) throw Error('badReply')
    return n - 1
  }
  try {
    // Check network first, before sending the public address.
    const version = await request('getversion')
    if (version?.protocol?.network !== 860833102 || version.protocol.addressversion !== 53) {
      throw Error('wrongNetwork')
    }
    row.start = await tip()
    // Some public nodes stall when one visitor opens more than a few requests at once.
    const queue = Object.entries(calls(account))
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let next; (next = queue.shift());) {
        const [key, args] = next
        try {
          row[key] = decode(key, await request(...args), account.address)
        } catch (error) {
          row.errors[key] = reason(error)
        }
      }
    }))
    row.end = await tip()
    if (row.end < row.start) throw Error('moved')
    if (row.end - row.start > 10) throw Error('heightGap')
    if (row.state?.height > row.end) throw Error('badReply')
  } catch (error) {
    row.excluded = reason(error)
  }
  return row
}

function unique(values) {
  return [...new Set(values.filter(v => v != null))]
}

// Do not let a single absurd height overrule two closely aligned nodes.
// Isolated heights have no trusted clock. When no pair is close, report a gap.
function markHeights(rows) {
  const usable = rows.filter(r => !r.excluded)
  if (usable.length < 2) return
  const near = (a, b) => Math.max(a.start, b.start) - Math.min(a.end, b.end) <= 5
  const paired = usable.filter(r => usable.some(s => s !== r && near(s, r)))
  // If A is close to B and B to C, but A and C are far apart, a choice
  // between the pairs would be arbitrary. Require a fresh check instead.
  const ambiguous = paired.some(a => paired.some(b => !near(a, b)))
  for (const row of usable) {
    if (ambiguous || !paired.includes(row)) row.excluded = 'heightGap'
  }
}

function balance(rows, key) {
  const reads = rows.filter(r => r[key] != null)
  const index = unique(rows.map(r => r.index?.[key]))
  const all = unique([...reads.map(r => r[key]), ...index])
  if (key === 'neo') {
    // Any can contradict a positive reading but cannot establish zero.
    const states = rows.map(r => r.state).filter(Boolean)
    all.push(...unique(states.map(state => state.balance)))
    if (states.some(state => state.balance == null) && all.some(n => n !== '0')) {
      return { value: null, status: 'different' }
    }
  }
  if (unique(all).length > 1) return { value: null, status: 'different' }
  if (!reads.length) return { value: null, status: 'missing' }
  return {
    value: reads[0][key],
    status: reads.length > 1 ? 'agreed' : index.length ? 'matched' : 'contractOnly'
  }
}

function voteInfo(rows, neo) {
  if (neo == null) return { status: 'unknown' }
  if (neo === '0') return { status: 'noNeo' }
  const votes = new Set(rows.filter(r => r.state?.balance === neo).map(r => r.state.vote))
  if (!votes.size) return { status: 'unknown' }
  if (votes.size > 1) return { status: 'voteConflict' }
  const [candidate] = votes
  if (!candidate) return { status: 'noVote' }
  const lists = unique(rows.map(r => r.committee?.join(',')))
  if (lists.length > 1) return { status: 'voteConflict', candidate }
  if (!lists.length) return { status: 'unseatedUnknown', candidate }
  return { status: lists[0].split(',').includes(candidate) ? 'seated' : 'outside', candidate }
}

export function reconcile(account, observations, { saved = false, at = new Date().toISOString() } = {}) {
  const rows = observations.map(r => ({ ...r }))
  if (!saved) markHeights(rows)
  const current = rows.filter(r => !r.excluded)
  const neo = balance(current, 'neo')
  const gas = balance(current, 'gas')
  const pending = unique(current.map(r => r.pending))
  const pendingConflict = neo.value === '0' && pending.some(n => n !== '0')
  // Unclaimed GAS grows with every block, so nodes one block apart differ slightly.
  // Show the lowest reading for a gap within 1%. A wider gap stays a disagreement.
  const [low, high] = [...pending].map(BigInt).sort((a, b) => a < b ? -1 : a > b ? 1 : 0).filter((_, i, all) => i === 0 || i === all.length - 1)
  const growing = pending.length > 1 && !pendingConflict && low > 0n && (high - low) * 100n <= high
  const changing = pending.length > 1 && !pendingConflict && !growing
  const indexes = current.filter(r => r.index).map(r => r.index)
  const aliases = [...new Map(indexes.flatMap(i => i.aliases).map(a => [a.hash, a])).values()]
  const aliasConflict = unique(indexes.map(i => JSON.stringify(i.aliases))).length > 1
  const status = pendingConflict || [neo.status, gas.status].includes('different') ? 'conflict'
    : neo.value == null && gas.value == null ? 'noReading'
    : neo.value == null || gas.value == null ? 'partial'
    : neo.value === '0' && gas.value === '0' ? 'empty' : 'found'
  return {
    ...account, at, saved, status, rows, neo: neo.value, gas: gas.value,
    pending: growing ? low.toString() : pending.length === 1 && !pendingConflict ? pending[0] : null,
    checks: { neo: neo.status, gas: gas.status, pending: (changing || pendingConflict) ? 'different'
      : growing ? 'growing' : !pending.length ? 'missing' : current.filter(r => r.pending != null).length > 1 ? 'agreed' : 'single' },
    changing, pendingConflict, aliases, aliasConflict, vote: voteInfo(current, neo.value),
    degraded: rows.some(r => r.excluded || Object.keys(r.errors).length)
  }
}

export async function check(input, { node = 'auto', ...options } = {}) {
  const account = await parseAddress(input)
  if (node !== 'auto' && !Object.hasOwn(endpoints, node)) throw Error('network')
  const auto = node === 'auto'
  const nodes = auto ? ['coz', 'nspcc'] : [node]
  const rows = await Promise.all(nodes.map(n => readNode(account, n, options)))
  if (options.signal?.aborted) throw Error('cancelled')
  let result = reconcile(account, rows)
  if (auto && (result.degraded || result.status === 'conflict' || result.aliasConflict ||
      result.vote.status === 'voteConflict' || result.changing)) {
    rows.push(await readNode(account, 'ngd', options))
    if (options.signal?.aborted) throw Error('cancelled')
    result = reconcile(account, rows)
  }
  return result
}

// Replay saved results through the same decoders, without a network call.
export async function replay(sample) {
  const account = await parseAddress(sample.address)
  const row = { node: 'coz', errors: {} }
  for (const key of Object.keys(calls(account))) {
    row[key] = decode(key, sample[key], account.address)
  }
  return reconcile(account, [row], { saved: true, at: sample.at })
}

export function summary(r, t) {
  // Deliberately omit the address, time, amounts, public key and any user input.
  const lines = ['Tallyspar · ' + t.mainnet + ' · ' + (r.saved ? t.offline : t.live)]
  for (const key of ['neo', 'gas', 'pending']) lines.push(t[key] + ' — ' + t[r.checks[key]])
  if (r.aliases.length) lines.push(t.aliases)
  if (r.aliasConflict) lines.push(t.aliasConflict)
  if (r.vote.status === 'voteConflict') lines.push(t.voteConflict)
  for (const row of r.rows) {
    const issues = Object.entries(row.errors).map(([key, why]) => t[key] + ' — ' + t[why])
    if (row.excluded) issues.unshift(t[row.excluded])
    lines.push(row.node.toUpperCase() + ' · ' + (issues.join(' / ') || t.returned))
  }
  return lines.join('\n')
}
