import assert from 'node:assert/strict'
import test from 'node:test'
import { compare, format, units } from '../lib/amount.js'
import { check, replay } from '../lib/check.js'
import example from '../lib/example.js'
import capture from '../proof/mainnet.json' with { type: 'json' }

const { cases, committee, roster } = capture
const members = new Set(roster.response.result.stack[0].value.map(k => k.value))

async function readCapture(c) {
  // Keep the single source of these captures explicit. Only getversion and
  // getblockcount are synthetic. Heights here are not evidence of capture time.
  const records = [c.neo, c.gas, c.state, c.index, c.pending, committee]
  const key = ({ method, params }) => JSON.stringify([method, params])
  const replies = new Map(records.map(r => [key(r.request), r.response]))
  const counts = []
  async function fetchImpl(url, { body }) {
    const request = JSON.parse(body)
    const { id, method } = request
    assert.equal(url, new URL(c.neo.node).href)
    if (method === 'getversion' || method === 'getblockcount') {
      counts.push(method)
      const result = method === 'getversion'
        ? { protocol: { network: 860833102, addressversion: 53 } }
        : 17_000_001
      return Response.json({ jsonrpc: '2.0', id, result })
    }
    const reply = replies.get(key(request))
    assert.ok(replies.delete(key(request)), 'Unexpected or repeated request')
    return Response.json({ ...reply, id })
  }

  const result = await check(c.address, { node: 'coz', fetchImpl })
  assert.deepEqual(counts, ['getversion', 'getblockcount', 'getblockcount'])
  assert.equal(replies.size, 0, c.address)
  assert.equal(result.degraded, false, c.address)
  assert.equal(result.saved, false)
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].start, 17_000_000)
  assert.equal(result.rows[0].end, 17_000_000)
  return result
}

// Independent of the decimal string slicing in format().
function gasText(raw) {
  const scale = 100_000_000n
  const whole = BigInt(raw) / scale
  const remainder = BigInt(raw) % scale
  if (!remainder) return String(whole)
  return whole + '.' + String(remainder).padStart(8, '0').replace(/0+$/, '')
}

function checkNumbers(c, result) {
  const neo = c.neo.response.result.stack[0].value
  const gas = c.gas.response.result.stack[0].value
  const pending = c.pending.response.result.unclaimed
  assert.equal(result.address, c.address)
  assert.equal(result.hash, c.gas.request.params[2][0].value)
  assert.equal(result.status, gas === '0' && neo === '0' ? 'empty' : 'found')
  assert.equal(result.neo, neo)
  assert.equal(format(result.neo, 0), neo)
  assert.equal(result.gas, gas)
  assert.equal(result.pending, pending)
  assert.equal(result.checks.pending, 'single')
  for (const raw of [gas, pending]) {
    assert.equal(format(raw), gasText(raw))
    assert.equal(units(gasText(raw)), raw)
  }

  const entries = c.index.response.result.balance
  const native = [c.neo.request.params[0], c.gas.request.params[0]]
  for (const [i, token] of ['neo', 'gas'].entries()) {
    const entry = entries.find(b => b.assethash === native[i])
    assert.equal(result.checks[token], entry ? 'matched' : 'contractOnly')
    if (entry) assert.equal(result[token], entry.amount)
  }
  const aliases = entries.filter(b => !native.includes(b.assethash) && ['GAS', 'NEO'].includes(b.symbol))
  assert.equal(aliases.length, 2)
  assert.equal(result.aliases.length, aliases.length)
  assert.deepEqual(new Set(result.aliases), new Set(aliases.map(b => ({ hash: b.assethash, symbol: b.symbol }))))

  // Match raw Base64 vote bytes against the separate native getCommittee call.
  const target = c.state.response.result.stack[0].value?.[2]?.value
  const status = neo === '0' ? 'noNeo' : !target ? 'noVote' : members.has(target) ? 'seated' : 'outside'
  assert.equal(result.vote.status, status)
  assert.equal(result.vote.candidate, target ? Buffer.from(target, 'base64').toString('hex') : undefined)

  // Synthetic wallet entries and budget. Recover the original spendable
  // amounts by addition. Pending GAS must never enter either calculation.
  const delta = compare(result, {
    walletNeo: '311', walletGas: '4.00000003', fee: '0.00000001', send: '2.4', reserve: '0.15'
  })
  assert.equal(BigInt(delta.neoDelta) + 311n, BigInt(neo))
  assert.equal(BigInt(delta.gasDelta) + 400_000_003n, BigInt(gas))
  assert.equal(BigInt(delta.remainder) + 1n + 240_000_000n + 15_000_000n, BigInt(gas))
  assert.deepEqual(compare(result, { walletNeo: neo, walletGas: gasText(gas), fee: '0', send: gasText(gas) }),
    { neoDelta: '0', gasDelta: '0', remainder: '0' })
}

test('check() reads all 42 captured accounts through an offline JSON-RPC transport', async () => {
  assert.equal(new Set(cases.map(c => c.address)).size, 42)
  const votes = {}
  for (const c of cases) {
    const result = await readCapture(c)
    checkNumbers(c, result)
    const key = result.vote.status
    votes[key] = (votes[key] ?? 0) + 1
  }
  assert.deepEqual(votes, { seated: 21, noVote: 4, noNeo: 17 })
})

test('the bundled example retains the captured numbers and replays offline', async () => {
  assert.equal(example.address, 'NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb')
  const sample = cases.find(c => c.address === example.address)
  assert.equal(example.at, sample.state.at)
  assert.deepEqual(example.committee, committee.response.result)
  for (const key of ['neo', 'gas', 'pending', 'state']) {
    assert.deepEqual(example[key], sample[key].response.result)
  }
  const result = await replay(example)
  checkNumbers(sample, result)
  assert.equal(result.saved, true)
  assert.equal(result.at, sample.state.at)
  assert.deepEqual([result.neo, format(result.gas), format(result.pending)], ['455', '0.87453844', '2.41233235'])
})
