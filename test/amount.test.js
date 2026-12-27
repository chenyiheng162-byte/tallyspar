import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, format, units } from '../lib/amount.js'

const invalid = { message: 'invalidAmount' }
const unknown = { neoDelta: null, gasDelta: null, remainder: null }

test('format keeps signs and strips only fractional zeros', () => {
  assert.equal(format('0'), '0')
  assert.equal(format('-0'), '0')
  assert.equal(format('1'), '0.00000001')
  assert.equal(format(-1n), '-0.00000001')
  assert.equal(format('1200000000'), '12')
  assert.equal(format('-1200090000'), '-12.0009')
  assert.equal(format('+1230', 2), '12.3')
  assert.equal(format(-12000n, 0), '-12000')
  assert.equal(format('900719925474099312345678'), '9007199254740993.12345678')
})

test('format does not coerce empty, malformed or imprecise readings to amounts', () => {
  for (const raw of ['', ' ', '0x10', '1e5', '1.0', '2\n', '+', null, undefined, 1, [], false]) {
    assert.throws(() => format(raw), invalid)
  }
})

test('units accepts ordinary unsigned decimal input and trims outer whitespace', () => {
  assert.equal(units('0'), '0')
  assert.equal(units('  0.00000001\n'), '1')
  assert.equal(units('0.00000000'), '0')
  assert.equal(units('2.4'), '240000000')
  assert.equal(units('1.01000000'), '101000000')
  assert.equal(units(' 100000000 ', 0), '100000000')
  assert.equal(units('9007199254740993.12345678'), '900719925474099312345678')
})

test('reject ambiguous, signed, overlong or overprecise user input', () => {
  for (const value of [
    '', '  ', '.', '.5', '5.', '1..1', '00', '01.2', '00.1', '0.000000001',
    '1.000000000', '1,00', '1 000', '1_000', '1\n2', '1e-8', '0x01',
    '+1', '-0', '-0.1', '１', 'NaN', 'Infinity', '1'.repeat(79),
    ' '.repeat(129) + '1', undefined, null, [], {}, 1n, 1, false
  ]) assert.throws(() => units(value), invalid)
  assert.throws(() => units('1.0', 0), invalid)
  assert.throws(() => units('0.01', 0), invalid)
  for (const decimals of [-1, 9, 0.5, '8', Infinity]) {
    assert.throws(() => format(1n, decimals), invalid)
    assert.throws(() => units('1', decimals), invalid)
  }
})

test('amounts round-trip across the safe integer boundary and up to 256 bits', () => {
  for (const decimals of [0, 8]) {
    for (const n of [0n, 1n, 100000000n, 2n ** 53n - 1n, 2n ** 53n + 1n, 2n ** 255n - 1n]) {
      assert.equal(units(format(n, decimals), decimals), n.toString())
    }
  }
})

test('missing fields stay unknown and explicit zeros stay zero', () => {
  const reading = { neo: '0', gas: '0' }
  assert.deepEqual(compare(reading), unknown)
  assert.deepEqual(compare(reading, { walletNeo: ' ', walletGas: '', fee: '\t', reserve: ' ', send: '' }), unknown)
  assert.deepEqual(compare({ neo: null, gas: null }, { walletNeo: '0', walletGas: '0', fee: '0' }), unknown)
  assert.deepEqual(compare(reading, { walletNeo: '0', walletGas: '0', fee: '0' }),
    { neoDelta: '0', gasDelta: '0', remainder: '0' })
  assert.deepEqual(compare({ neo: null, gas: '1' }, { walletNeo: '1', fee: '0.00000001' }),
    { ...unknown, remainder: '0' })
  assert.deepEqual(compare({ neo: '7', gas: null }, { walletNeo: '4', walletGas: '5', fee: '1' }),
    { ...unknown, neoDelta: '3' })
})

test('deltas use confirmed balance minus wallet entry, with a separate budget', () => {
  const reading = { neo: '12', gas: '900719925474099312345678', unclaimed: '7000000000' }
  const input = { walletNeo: '13', walletGas: '9007199254740993.12345677',
    fee: '0.02345678', send: '9007199254740993', reserve: '0.10000001' }
  assert.deepEqual(compare(reading, input), { neoDelta: '-1', gasDelta: '1', remainder: '-1' })
  assert.deepEqual(compare({ neo: '1', gas: '1' }, { walletGas: '0.5', fee: '1' }),
    { neoDelta: null, gasDelta: '-49999999', remainder: '-99999999' })
  assert.deepEqual(compare({ neo: '1', gas: '300000000' }, { fee: '0.1', reserve: '0.2' }),
    { ...unknown, remainder: '270000000' })
})

test('validate supplied inputs even if the corresponding chain reading is unknown', () => {
  const reading = { neo: null, gas: null }
  for (const entry of [{ send: '0' }, { reserve: '1' }, { send: '1', reserve: '0', fee: ' ' }]) {
    assert.throws(() => compare(reading, entry), { message: 'needFee' })
  }
  for (const entry of [{ walletNeo: '1.0' }, { walletGas: '-1' }, { fee: '3,' },
    { send: '2.000000001', fee: '1' }, { reserve: 1, fee: '1' }]) {
    assert.throws(() => compare(reading, entry), invalid)
  }
  for (const gas of ['', ' ', '-1', '0x01', 0]) {
    assert.throws(() => compare({ neo: '1', gas }, { fee: '0' }), invalid)
  }
})
