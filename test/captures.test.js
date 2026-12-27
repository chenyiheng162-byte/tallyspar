import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import checks from '../proof/checks.json' with { type: 'json' }
import { format } from '../lib/amount.js'
import { decode } from '../lib/decode.js'
import { checkReceipt } from '../lib/receipt.js'
import { compareSnapshots, makeSnapshot, parseSnapshot } from '../lib/snapshot.js'

const NEO = '0xef4073a0f2b305a38ec4050e4d3d28bc40ea63f5'
const GAS = '0xd2a4cff31913016155e38e474a2c06d08be276cf'
const account = 'NNUGdmqVs215jYMQP4FEKq8RBPLuK7vaWb'

// Independently encode a log's serialized script hash as an N3 address.
function address(bytes) {
  assert.equal(bytes.length, 20)
  const payload = Buffer.concat([Buffer.of(53), bytes])
  const sha = b => createHash('sha256').update(b).digest()
  const checked = Buffer.concat([payload, sha(sha(payload)).subarray(0, 4)])
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  let text = ''
  for (let n = BigInt('0x' + checked.toString('hex')); n; n /= 58n) {
    text = alphabet[Number(n % 58n)] + text
  }
  return text
}

function transfers(record, size) {
  const events = record.response.result.executions[0].notifications
  assert.equal(events.length, size)
  return events.filter(e => e.eventname === 'Transfer').map(({ contract, state }) => {
    const [from, to, amount] = state.value
    const party = item => address(Buffer.from(item.value, 'base64'))
    return [contract, from.type === 'Any' ? null : party(from), party(to), BigInt(amount.value)]
  })
}

// This is one COZ capture replayed for both nodes. Only the request IDs change.
async function replay(recipient, tx, log) {
  const records = [checks.version, tx, log]
  const calls = new Set()
  const fetchImpl = async (url, { body }) => {
    const { method, params, id } = JSON.parse(body)
    const record = records.find(r => r.request.method === method)
    assert.deepEqual(params, record.request.params)
    calls.add(url + method)
    return Response.json({ ...record.response, id })
  }
  const result = await checkReceipt(recipient, tx.request.params[0], { fetchImpl })
  assert.equal(calls.size, 6)
  assert.equal(result.blockHash, tx.response.result.blockhash)
  return result
}

test('the 13 dated MainNet observations came from one COZ endpoint', () => {
  assert.equal(Object.keys(checks).length, 13)
  for (const record of Object.values(checks)) {
    assert.equal(record.net, 'n3-main')
    assert.equal(record.node, 'https://mainnet1.neo.coz.io:443')
    assert.match(record.at, /^2026-12-27T06:5[1-5]:\d\dZ$/)
  }
  assert.equal(checks.version.response.result.protocol.network, 860833102)
})

test('MainNet batch sent 121 NEO to this recipient and minted GAS separately', async () => {
  const who = 'NWf1NLqnUEe55eq4TW3V1DwUhhhzJfrDTe'
  const { n3tx, n3log } = checks
  const rows = transfers(n3log, 11)
  assert.equal(rows.filter(r => r[0] === NEO && r[3] === 121n).length, 2)
  assert.deepEqual(rows.filter(r => r[2] === who), [
    [NEO, n3tx.response.result.sender, who, 121n], [GAS, null, who, 4091743n]
  ])
  const result = await replay(who, n3tx, n3log)
  assert.equal(result.status, 'received')
  assert.equal(result.neo, '121')
  assert.equal(result.reward, true)
  assert.equal(result.gas, null)
})

test('MainNet transfer paid 2.22153845 native GAS to the example address', async () => {
  const { incometx, incomelog } = checks
  const rows = transfers(incomelog, 1)
  assert.deepEqual(rows, [[GAS, incometx.response.result.sender, account, 2n * 100_000_000n + 22_153_845n]])
  const result = await replay(account, incometx, incomelog)
  assert.equal(result.status, 'received')
  assert.equal(result.reward, false)
  assert.equal(result.gas, rows[0][3].toString())
  assert.equal(format(result.gas), '2.22153845')
})

test('MainNet GAS deposit went to the contract and was outgoing for the sender', async () => {
  const who = 'NSy3Gffa2X45rzEP8x5wwLBbukEUVCg4KE'
  const { gastx, gaslog } = checks
  const rows = transfers(gaslog, 6)
  assert.deepEqual(rows, [[GAS, account, who, 22n * 100_000_000n + 53_865_656n]])
  const result = await replay(who, gastx, gaslog)
  assert.equal(result.status, 'received')
  assert.equal(result.neo, null)
  assert.equal(result.gas, rows[0][3].toString())
  assert.equal(format(result.gas), '22.53865656')
  const sender = await replay(account, gastx, gaslog)
  assert.equal(sender.status, 'noMatch')
  assert.equal(sender.outgoing, true)
  assert.equal(sender.gas, null)
})

function snapshot(prefix) {
  const pending = checks[prefix + 'pending']
  assert.deepEqual(pending.request, { method: 'getunclaimedgas', params: [account] })
  function balance(key, contract) {
    const { request, response } = checks[prefix + key]
    const [hash, method, [arg]] = request.params
    assert.equal(request.method, 'invokefunction')
    assert.equal(hash, contract)
    assert.equal(method, 'balanceOf')
    assert.equal(address(Buffer.from(arg.value.slice(2), 'hex').reverse()), account)
    return decode(key, response.result)
  }
  return makeSnapshot({
    address: account, at: pending.at, neo: balance('neo', NEO), gas: balance('gas', GAS),
    pending: decode('pending', pending.response.result, account)
  })
}

test('two MainNet readings 30 seconds apart gained 410 unclaimed atoms only', async () => {
  const saved = await parseSnapshot(JSON.stringify(snapshot('first')))
  const next = snapshot('second')
  assert.equal(Date.parse(next.at) - Date.parse(saved.at), 30_000)
  assert.deepEqual([saved.neo, saved.gas, saved.pending], ['455', '87453844', '242369320'])
  assert.deepEqual([next.neo, next.gas, next.pending], ['455', '87453844', '242369730'])
  const delta = compareSnapshots(saved, next)
  assert.deepEqual(delta, { neo: '0', gas: '0', pending: '410' })
  assert.equal(format(delta.pending), '0.0000041')
})
