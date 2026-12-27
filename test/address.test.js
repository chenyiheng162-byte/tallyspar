import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAddress } from '../lib/address.js'

// MainNet getnep17balances response address and GAS balanceOf Hash160 argument.
const address = 'NUWq8bh6HcctnSW4ag8JJKE7438AcstUMT'
const hash = '0x50c8e964b3c241d27a2da01d7806211b68d7585e'

test('matches public N3 account and RPC display order, trimming outside spaces only', async () => {
  assert.deepEqual(await parseAddress(' \n' + address + '\t'), { address, hash })
  assert.deepEqual(await parseAddress('NgZg2GCEbTmJHJpRjkJbtzZQEym9nTDCkh'), {
    address: 'NgZg2GCEbTmJHJpRjkJbtzZQEym9nTDCkh',
    hash: '0x7fb4e2ee78537d1629c904f0f929303da5fe83e2'
  })
})

test('only a checksum-valid Legacy address gets a Legacy hint', async () => {
  const legacy = 'ANeo2toNeo3MigrationAddressxwPB2Hz'
  await assert.rejects(parseAddress(legacy), { message: 'legacyAddress' })
  await assert.rejects(parseAddress(legacy.slice(0, -1) + 'y'), { message: 'invalidAddress' })
})

test('a 20-byte hex string is ambiguous and must never be used as an N3 address', async () => {
  await assert.rejects(parseAddress(hash), { message: 'evmAddress' })
  await assert.rejects(parseAddress(hash.slice(0, -1)), { message: 'invalidAddress' })
})

test('rejects malformed input, checksum errors and case edits without echoing the input', async () => {
  for (const bad of [
    null, 0, [address], { toString: () => address }, '', ' ', '1'.repeat(34), 'N'.repeat(100000),
    '1' + address, address.slice(1), address.replace('W', 'w'), address.replace('W', '0'),
    address.replace('W', ' '), address.replace('W', '\u200b'), address.slice(0, -1) + 'U'
  ]) {
    await assert.rejects(parseAddress(bad), { message: 'invalidAddress' })
  }
})

test('unavailable Web Crypto never bypasses checksum validation', async t => {
  t.mock.getter(globalThis, 'crypto', () => undefined)
  await assert.rejects(parseAddress(address), { message: 'needHttps' })
})
