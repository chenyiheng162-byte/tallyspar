import test from 'node:test'
import assert from 'node:assert/strict'
import { checkReceipt } from '../lib/receipt.js'
import { endpoints } from '../lib/check.js'
import { GAS, NEO } from '../lib/decode.js'

// Recipient bytes and a NEO transfer from the public 121 NEO example.
// Replies in this file simulate two independent nodes.
const address = 'NWf1NLqnUEe55eq4TW3V1DwUhhhzJfrDTe'
const to = 'ddT3USf5CRNhdPsbq2qTTMp5CWc='
const from = '9JKxZqLQ3F9BZ6xyxuqi4Bs7UFI='
const third = 'QjciRDNXC6QUBNJIxM1Wm9tA13g='
const txid = '0xd3c2736d0563e23b8dbeb05bd5112e5ff5b19a4f33ec09c76d49c61f23e7e333'
const blockHash = '0x0024dd47577bdc0e4b7dc2c606ac216fbc46f891b3516be69897b6305698e8c3'
const alias1 = '0x53186ae99546421509079d44a5383ed26e3bca44'
const alias2 = '0xb249c1c038545a9e9d223f54accd85e457e4909e'
const unknown = {
  address, txid, status: 'unknown', blockHash: null, neo: null, gas: null,
  aliases: [], other: false, reward: false, self: false, outgoing: false
}

function transfer(contract = GAS, amount = '1', sender = from, receiver = to) {
  const party = value => value === null ? { type: 'Any' } : { type: 'ByteString', value }
  const value = [party(sender), party(receiver), { type: 'Integer', value: amount }]
  return { contract, eventname: 'Transfer', state: { type: 'Array', value } }
}

function cluster(events = [transfer()], mutate = () => {}) {
  const calls = []
  async function fetchImpl(url, { body }) {
    const node = ['coz', 'nspcc'].find(n => new URL(endpoints[n]).href === url)
    const { id, method, params } = JSON.parse(body)
    calls.push({ node, method, params })
    const protocol = { network: 860833102, addressversion: 53 }
    const tx = { hash: txid, blockhash: blockHash, vmstate: 'HALT', confirmations: node === 'coz' ? 1 : 2 }
    const exec = { trigger: 'Application', vmstate: 'HALT', exception: null, notifications: structuredClone(events) }
    const log = { txid, executions: [exec] }
    mutate({ node, protocol, tx, log, exec, method })
    const result = { getversion: { protocol }, getrawtransaction: tx, getapplicationlog: log }[method]
    return Response.json({ id, jsonrpc: '2.0', result })
  }
  return { calls, fetchImpl, read: () => checkReceipt(address, txid, { fetchImpl }) }
}

test('only the normalized txid goes to each node, after it proves the network', async () => {
  const { calls, fetchImpl } = cluster([transfer(NEO, '121'), transfer(GAS, '4091743', null)])
  const r = await checkReceipt(' ' + address, ' 0x' + txid.slice(2).toUpperCase() + ' ', { fetchImpl })
  assert.deepEqual(r, { ...unknown, blockHash, status: 'received', neo: '121', reward: true })
  assert.equal(calls.length, 6)
  for (const node of ['coz', 'nspcc']) {
    assert.deepEqual(calls.filter(call => call.node === node), [
      { node, method: 'getversion', params: [] },
      { node, method: 'getrawtransaction', params: [txid, 1] },
      { node, method: 'getapplicationlog', params: [txid] }
    ])
  }
})

test('invalid transaction IDs and invalid recipients never go online', async () => {
  const { calls, fetchImpl } = cluster()
  for (const id of [txid.slice(2), txid.slice(0, -1), txid + '0', txid + ' '.repeat(128),
    txid.slice(0, -1) + 'g', null, [txid], {}, address]) {
    await assert.rejects(checkReceipt(address, id, { fetchImpl }), { message: 'invalidTx' })
  }
  for (const bad of [address.slice(0, -1) + 'X', 'N', null, [address]]) {
    await assert.rejects(checkReceipt(bad, txid, { fetchImpl }), { message: 'invalidAddress' })
  }
  assert.deepEqual(calls, [])
})

test('a node on another chain never sees the txid and one good node is insufficient', async () => {
  for (const patch of [{ network: 894710606 }, { addressversion: 23 }]) {
    const { calls, read } = cluster(undefined, ({ node, protocol }) => {
      if (node === 'nspcc') Object.assign(protocol, patch)
    })
    assert.deepEqual(await read(), unknown)
    assert.equal(calls.filter(call => call.node === 'nspcc').length, 1)
  }
})

test('offline or missing evidence from either operator withholds all amounts and flags', async () => {
  for (const op of ['coz', 'nspcc']) {
    for (const missing of ['getversion', 'getrawtransaction', 'getapplicationlog']) {
      const result = await cluster([transfer(), transfer(alias1)], ({ node, method }) => {
        if (node === op && method === missing) throw Error('untrusted node message')
      }).read()
      assert.deepEqual(result, unknown)
    }
  }
})

test('cancellation does not return a stale payment verdict', async () => {
  const controller = new AbortController()
  const { fetchImpl } = cluster(undefined, ({ method }) => {
    if (method === 'getrawtransaction') controller.abort()
  })
  await assert.rejects(checkReceipt(address, txid, { fetchImpl, signal: controller.signal }), { message: 'cancelled' })
})

test('a transaction and its single application log must identify this same confirmed execution', async () => {
  for (const mutate of [
    ({ tx }) => { tx.hash = blockHash },
    ({ tx }) => { tx.hash = [txid] },
    ({ log }) => { log.txid = blockHash },
    ({ log }) => { log.executions = [] },
    ({ log, exec }) => { log.executions.push(exec) },
    ({ tx }) => { delete tx.blockhash },
    ({ tx }) => { tx.blockhash = '0x' + '0'.repeat(64) },
    ({ tx }) => { tx.blockhash = 'invalid' },
    ({ tx }) => { tx.confirmations = 0 },
    ({ tx }) => { tx.confirmations = '1' },
    ({ tx }) => { tx.confirmations = 2 ** 32 + 1 },
    ({ tx }) => { tx.confirmations = 1.5 },
    ({ tx }) => { tx.vmstate = 'FAULT' },
    ({ exec }) => { exec.trigger = 'PostPersist' },
    ({ exec }) => { exec.vmstate = 'FAULT' },
    ({ exec }) => { exec.exception = 'error' },
    ({ exec }) => { delete exec.notifications },
    ({ exec, tx }) => { exec.vmstate = tx.vmstate = 'BREAK' }
  ]) {
    assert.deepEqual(await cluster(undefined, mutate).read(), unknown, String(mutate))
  }
})

test('agreed FAULT ignores rolled-back transfers even when notification logs differ', async () => {
  const result = await cluster([transfer(), transfer(alias1)], ({ tx, exec, node }) => {
    tx.vmstate = exec.vmstate = 'FAULT'
    exec.exception = 'failure'
    if (node === 'coz') exec.notifications = []
  }).read()
  assert.deepEqual(result, { ...unknown, blockHash, status: 'failed' })
})

test('a different block, execution status or event list forces unknown, even for equal totals', async () => {
  for (const mutate of [
    ({ tx }) => { tx.blockhash = '0x' + '1'.repeat(64) },
    ({ tx, exec }) => { tx.vmstate = exec.vmstate = 'FAULT' },
    ({ exec }) => { exec.notifications = [] },
    ({ exec }) => { exec.notifications[0] = transfer(NEO, '2') },
    ({ exec }) => { exec.notifications[0] = transfer(GAS, '2', third) },
    ({ exec }) => { exec.notifications[0] = transfer(GAS, '2', from, third) },
    ({ exec }) => { exec.notifications[0] = transfer(GAS, '3') },
    ({ exec }) => { exec.notifications = [transfer(), transfer()] },
    ({ exec }) => { exec.notifications.push(transfer(alias2)) }
  ]) {
    const result = await cluster([transfer(GAS, '2')], data => {
      if (data.node === 'coz') mutate(data)
    }).read()
    assert.deepEqual(result, unknown, String(mutate))
  }
})

test('external native payments are summed exactly in atomic units, separately from outgoing transfers', async () => {
  const result = await cluster([
    transfer(GAS, '9007199254740993'), transfer(), transfer(NEO, '73'), transfer(NEO, '48'),
    transfer(GAS, '13', to, third), transfer(GAS, '9', to, to), transfer(GAS, '5', null),
    transfer(GAS, '100', from, third), transfer(alias1)
  ]).read()
  assert.deepEqual(result, {
    ...unknown, blockHash, status: 'received', neo: '121', gas: '9007199254740994',
    outgoing: true, self: true, reward: true, aliases: [alias1]
  })
})

test('namesakes and other contract notifications never count as native GAS', async () => {
  const result = await cluster([
    transfer(alias1), transfer(alias2, '123', null), transfer(alias1),
    transfer(GAS.slice(0, -1) + 'a'), transfer(NEO.slice(0, -1) + '0')
  ]).read()
  assert.deepEqual(result, { ...unknown, blockHash, status: 'noMatch', aliases: [alias1, alias2], other: true })
})

test('namesakes are distinguished from unknown contracts, including mixed-case hash digits', async () => {
  for (const alias of [alias1, alias2]) {
    const result = await cluster([transfer('0x' + alias.slice(2).toUpperCase())]).read()
    assert.deepEqual(result, { ...unknown, blockHash, status: 'noMatch', aliases: [alias] })
  }
})

test('mint, self, outgoing and burn events have separate meanings from external payments', async () => {
  for (const [event, flags] of [
    [transfer(GAS, '12', null), { reward: true }],
    [transfer(NEO, '12', null), {}],
    [transfer(NEO, '12', to, to), { self: true }],
    [transfer(GAS, '12', to, null), { outgoing: true }],
    [transfer(NEO, '12', to, third), { outgoing: true }]
  ]) {
    assert.deepEqual(await cluster([event]).read(), { ...unknown, blockHash, status: 'noMatch', ...flags })
  }
})

test('no positive payment event for this exact recipient is distinct from missing evidence', async () => {
  for (const events of [[], [transfer(GAS, '0')], [transfer(alias2, '1', from, third)],
    [transfer(NEO, '121', from, third)], [{ ...transfer(), eventname: 'Vote' }]]) {
    assert.deepEqual(await cluster(events).read(), { ...unknown, blockHash, status: 'noMatch' })
  }
})

test('a malformed transfer invalidates the whole log, including earlier good payments', async () => {
  const unsupported = transfer()
  unsupported.state.value.push({ type: 'ByteString', value: 'YQ==' })
  const mistyped = transfer()
  mistyped.state.value[2].type = 'ByteString'
  for (const bad of [
    unsupported, mistyped, null, { ...transfer(), contract: 'GAS' }, { ...transfer(), eventname: null },
    { ...transfer(), state: null }, { ...transfer(), state: { type: 'Array', value: [] } },
    transfer(NEO, '100000001'), transfer(GAS, '1', null, null),
    transfer(GAS, '1', false), transfer(GAS, '1', from, to.slice(0, -1)),
    transfer(GAS, '1', from, to.slice(0, -2) + 'd='),
    ...[-1, 1, '-1', '01', '1.0', '1e2', '1'.repeat(78), (1n << 255n).toString()].map(n => transfer(GAS, n))
  ]) {
    assert.deepEqual(await cluster([transfer(), bad]).read(), unknown, JSON.stringify(bad))
  }
})
