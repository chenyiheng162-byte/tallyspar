import test from 'node:test'
import assert from 'node:assert/strict'
import { SNAPSHOT_LIMIT, makeSnapshot, parseSnapshot, compareSnapshots } from '../lib/snapshot.js'
import { replay } from '../lib/check.js'
import sample from '../lib/example.js'

const at = '2026-12-27T06:10:33Z'
const later = '2026-12-27T06:10:33.001Z'
const address = 'NUWq8bh6HcctnSW4ag8JJKE7438AcstUMT'
const n3 = { address, at, neo: '10', gas: '9007199254740993', pending: '1' }
const invalid = { message: 'invalidSnapshot' }
const read = obj => parseSnapshot(JSON.stringify(obj, null, 2))

test('save only account, time, network and atomic readings, excluding private inputs and the demo', async () => {
  const file = makeSnapshot({ ...n3, saved: false, vote: { candidate: 'private' }, rows: [], walletGas: '123' })
  assert.deepEqual(file, { ...n3, format: 'tallyspar', version: 1, network: 'Neo N3 MainNet',
    units: { neo: 0, gas: 8, pending: 8 } })
  assert.deepEqual(await read(file), file)
  const demo = await replay(sample)
  assert.throws(() => makeSnapshot(demo), { message: 'snapshotDemo' })
  await assert.rejects(read(demo), invalid)
})

test('subtract old N3 readings from new without rounding or adding pending GAS', async () => {
  const before = await read(makeSnapshot(n3))
  const after = makeSnapshot({ ...n3, at: later, neo: '0', gas: '9007199254740994', pending: '0' })
  assert.deepEqual(compareSnapshots(before, after), { neo: '-10', gas: '1', pending: '-1' })
})

test('a missing value on either side stays unknown, an unchanged zero stays zero', async () => {
  const before = await read(makeSnapshot({ ...n3, neo: null, pending: '0' }))
  const after = makeSnapshot({ ...n3, at: later, gas: null, pending: '0' })
  assert.deepEqual(compareSnapshots(before, after), { neo: null, gas: null, pending: '0' })
})

test('preserve all 255 value bits and never substitute zero for a failed check', async () => {
  const max = ((1n << 255n) - 1n).toString()
  const before = await read(makeSnapshot({ ...n3, gas: max, pending: null }))
  const after = makeSnapshot({ ...n3, at: later, gas: '0' })
  assert.deepEqual(compareSnapshots(before, after), { neo: '0', gas: '-' + max, pending: null })
  const missing = { neo: null, gas: null, pending: null }
  assert.deepEqual(compareSnapshots(before, makeSnapshot({ address, at: later, ...missing })), missing)
})

test('reject positive unclaimed GAS alongside an explicit zero NEO reading', async () => {
  const file = makeSnapshot({ ...n3, neo: '0', pending: null })
  assert.deepEqual(await read(file), file)
  await assert.rejects(read({ ...file, pending: '1' }), invalid)
  assert.throws(() => makeSnapshot({ ...n3, neo: '0' }), invalid)
  assert.equal(makeSnapshot({ ...n3, neo: null }).pending, '1')
})

test('refuse other accounts, other networks and records from the same time or later', () => {
  const before = makeSnapshot(n3)
  const other = makeSnapshot({ ...n3, address: sample.address, at: later })
  assert.throws(() => compareSnapshots(before, other), { message: 'snapshotMismatch' })
  assert.throws(() => makeSnapshot({ ...n3, network: 'Neo N3 TestNet' }), invalid)
  assert.throws(() => compareSnapshots(before, { ...before, network: null, at: later }), invalid)
  for (const sameOrEarlier of ['2026-12-27T06:10:33.000Z', '2026-12-27T06:10:32.999Z']) {
    assert.throws(() => compareSnapshots(before, makeSnapshot({ ...n3, at: sameOrEarlier })),
      { message: 'snapshotOrder' })
  }
})

test('reject oversized, ambiguous or malformed files, including duplicate amounts', async () => {
  const text = JSON.stringify(makeSnapshot(n3))
  assert.deepEqual(await parseSnapshot(text.padEnd(SNAPSHOT_LIMIT)), makeSnapshot(n3))
  for (const bad of [null, {}, 'null', '[1]', 'oops', text.padEnd(SNAPSHOT_LIMIT + 1),
    text.replace('"gas":"', '"gas":"0","gas":"'), text.replace('"version":1', '"version":1.00000000000000001')]) {
    await assert.rejects(parseSnapshot(bad), invalid)
  }
})

test('require the exact schema, UTC date, network, precision and N3 checksum', async () => {
  const file = makeSnapshot(n3)
  for (const edit of [
    { format: 'wallet' }, { version: 2 }, { network: undefined }, { network: 'Neo N3 TestNet' },
    { saved: false }, { units: null }, { units: { ...file.units, gas: 7 } },
    { units: { ...file.units, usd: 2 } }, { pending: undefined }, { at: '2026-02-30T12:30:00Z' },
    { at: '2026-01-01' }, { at: 'invalid' }, { address: address.slice(0, -1) + 'U' },
    { address: ' ' + address }, { address: 'ANeo2toNeo3MigrationAddressxwPB2Hz' }
  ]) await assert.rejects(read({ ...file, ...edit }), invalid)
})

test('reject signed, fractional, non-string and out-of-range balances before arithmetic', async () => {
  const file = makeSnapshot(n3)
  for (const gas of [0, [], {}, false, '', '-1', '00', '1e2', ' 1', '+0', '1.0', '1'.repeat(79),
    (1n << 255n).toString()]) {
    await assert.rejects(read({ ...file, gas }), invalid)
    assert.throws(() => makeSnapshot({ ...n3, gas }), invalid)
  }
  await assert.rejects(read({ ...file, neo: '100000001' }), invalid)
  assert.throws(() => compareSnapshots(file, { ...file, at: later, pending: false }), invalid)
})
