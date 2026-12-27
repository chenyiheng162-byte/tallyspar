import assert from 'node:assert/strict'
import test from 'node:test'
import { decode, GAS, NEO } from '../lib/decode.js'

const address = 'NgZg2GCEbTmJHJpRjkJbtzZQEym9nTDCkh'
const halt = (...stack) => ({ state: 'HALT', exception: null, stack })
const integer = value => ({ type: 'Integer', value })
const empty = { type: 'Any' }
const vote = { type: 'ByteString', value: 'A5L70dgJo8Yvfc3o8lRUoVcIMKIeSwFLPzYqebr0E+EV' }
const fields = [integer('1'), integer('16057652'), vote, integer('22496158546758571')]
const state = value => halt({ type: 'Struct', value })
const index = balance => ({ address, balance })
const reject = (key, reply) => assert.throws(() => decode(key, reply, address), { message: 'badReply' })

test('preserves atomic zero and exact integers above Number.MAX_SAFE_INTEGER', () => {
  assert.equal(decode('neo', halt(integer('0'))), '0')
  assert.equal(decode('gas', halt(integer('9007199254740993'))), '9007199254740993')
  assert.equal(decode('pending', { address, unclaimed: '130' }, address), '130')
})

test('requires one Integer and a successful VM execution', () => {
  const ok = halt(integer('1'))
  for (const reply of [
    { ...ok, state: 'FAULT' }, { ...ok, state: 'HALT, BREAK' }, { ...ok, exception: 'oops' },
    halt(), halt(empty), halt(integer('1'), integer('1')), halt({ type: 'ByteString', value: '1' })
  ]) {
    reject('neo', reply)
    reject('gas', reply)
  }
})

test('rejects invalid amounts consistently across methods', () => {
  for (const bad of [undefined, null, false, 1, ['0'], '', '-1', ' 0', '00', '+1', '0.0', '1e3',
    '1\n', (1n << 255n).toString(), '1'.repeat(10000)]) {
    reject('gas', halt(integer(bad)))
    reject('pending', { address, unclaimed: bad })
    reject('index', index([{ assethash: NEO, amount: bad }]))
  }
})

test('distinguishes missing account state from a holder with no vote', () => {
  assert.deepEqual(decode('state', halt(empty)), { balance: null, vote: null })
  assert.deepEqual(decode('state', state([integer('109'), integer('15986727'), empty, integer('0')])),
    { balance: '109', height: 15986727, vote: null })
  assert.deepEqual(decode('state', state(fields)), {
    balance: '1', height: 16057652, vote: '0392fbd1d809a3c62f7dcde8f25454a1570830a21e4b014b3f362a79baf413e115'
  })
})

test('rejects malformed Struct, Any, height and candidate encodings', () => {
  reject('state', { ...state(fields), state: 'FAULT' })
  reject('state', halt({ type: 'Array', value: fields }))
  reject('state', halt({ type: 'Any', value: '1' }))
  reject('state', state(fields.slice(0, 3)))
  reject('state', state([...fields, empty]))
  reject('state', state([fields[0], integer('4294967296'), vote, fields[3]]))
  reject('state', state([...fields.slice(0, 3), integer('-1')]))
  for (const bad of [null, { ...empty, value: '' }, integer('1'), { ...vote, value: 'A'.repeat(44) },
    { ...vote, value: vote.value + '=' }, { ...vote, value: '!'.repeat(44) }]) {
    reject('state', state([fields[0], fields[1], bad, fields[3]]))
  }
})

test('normalizes an unordered N3 committee and rejects duplicate or incomplete replies', () => {
  const keys = Array.from({ length: 21 }, (_, i) => '02' + (i + 1).toString(16).padStart(64, '0'))
  const reversed = keys.map(key => key.toUpperCase()).reverse()
  assert.deepEqual(decode('committee', reversed), keys)
  reject('committee', keys.slice(1))
  reject('committee', [...keys, '03' + '1'.repeat(64)])
  for (const bad of [keys[20].toUpperCase(), '04' + 'a'.repeat(64), '03', null]) {
    reject('committee', [bad, ...keys.slice(1)])
  }
})

test('matches by native hash and exposes only normalized symbols and hashes for lookalikes', () => {
  const other = '0x53186ae99546421509079d44a5383ed26e3bca44'
  const second = '0xb249c1c038545a9e9d223f54accd85e457e4909e'
  const rows = [
    { assethash: second, symbol: 'neo', amount: '12', name: 'untrusted' },
    { assethash: GAS, symbol: 'NEO', amount: '0' },
    { assethash: other.toUpperCase(), symbol: 'GAS', amount: '10000000000000000' },
    { assethash: '0x' + '1'.repeat(40), symbol: 'GAS ticket', amount: '1' }
  ]
  assert.deepEqual(decode('index', index(rows), address), {
    neo: null, gas: '0', aliases: [{ symbol: 'GAS', hash: other }, { symbol: 'NEO', hash: second }]
  })
  assert.deepEqual(decode('index', index([]), address), { neo: null, gas: null, aliases: [] })
  reject('index', index([...rows, { ...rows[1], assethash: GAS.toUpperCase() }]))
  reject('index', index([{ assethash: 'GAS', amount: '1' }]))
  reject('index', index(null))
})

test('requires an explicit, matching address from both address-based RPC methods', () => {
  const reply = { balance: [], unclaimed: '0' }
  for (const key of ['pending', 'index']) {
    reject(key, reply)
    reject(key, { ...reply, address: address.toLowerCase() })
    assert.throws(() => decode(key, reply), { message: 'badReply' })
  }
})

test('unknown methods and missing replies return a single safe error', () => {
  for (const key of ['neo', 'gas', 'state', 'pending', 'index', 'committee', 'unknown']) {
    for (const bad of [undefined, null, 0, 'input', [], {}]) reject(key, bad)
  }
})

test('NEO supply bound applies to all native NEO paths and leaves GAS untouched', () => {
  const tooMany = integer('100000001')
  reject('neo', halt(tooMany))
  reject('state', state([tooMany, ...fields.slice(1)]))
  reject('index', index([{ assethash: NEO, amount: tooMany.value }]))
  assert.equal(decode('neo', halt(integer('100000000'))), '100000000')
  assert.equal(decode('gas', halt(tooMany)), tooMany.value)
})
