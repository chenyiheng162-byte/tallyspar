import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { run } from '../cli.js'
import { GAS } from '../lib/decode.js'
import sample from '../lib/example.js'
import en from '../locales/en.js'
import zh from '../locales/zh.js'
import ja from '../locales/ja.js'
import es from '../locales/es.js'

const recipient = 'NWf1NLqnUEe55eq4TW3V1DwUhhhzJfrDTe'
const txid = '0x' + 'a'.repeat(64)
const blockhash = '0x' + 'b'.repeat(64)
const alias = '0x53186ae99546421509079d44a5383ed26e3bca44'
const version = { protocol: { network: 860833102, addressversion: 53 } }

function payment(contract = GAS, vmstate = 'HALT') {
  const value = [
    { type: 'ByteString', value: '9JKxZqLQ3F9BZ6xyxuqi4Bs7UFI=' },
    { type: 'ByteString', value: 'ddT3USf5CRNhdPsbq2qTTMp5CWc=' },
    { type: 'Integer', value: '100000001' },
  ]
  const notifications = [{ contract, eventname: 'Transfer', state: { type: 'Array', value } }]
  return (_, { body }) => {
    const { id, method } = JSON.parse(body)
    const result = {
      getversion: version,
      getrawtransaction: { hash: txid, blockhash, vmstate, confirmations: 3 },
      getapplicationlog: { txid, executions: [{ trigger: 'Application', vmstate, exception: null, notifications }] },
    }[method]
    return Response.json({ jsonrpc: '2.0', id, result })
  }
}

function balances(_, { body }) {
  const { id, method, params } = JSON.parse(body)
  const result = {
    getversion: version, getblockcount: 17_000_001, getcommittee: sample.committee,
    getnep17balances: sample.index, getunclaimedgas: sample.pending,
    invokefunction: params[1] === 'getAccountState' ? sample.state : params[0] === GAS ? sample.gas : sample.neo,
  }[method]
  return Response.json({ jsonrpc: '2.0', id, result })
}

async function files(t) {
  const dir = await mkdtemp(join(process.cwd(), '.tallyspar-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const old = join(dir, 'old.json')
  const fresh = join(dir, 'new.json')
  const before = {
    format: 'tallyspar', version: 1, network: 'Neo N3 MainNet',
    address: sample.address, at: '2024-01-01T00:00:00.000Z', units: { neo: 0, gas: 8, pending: 8 },
    neo: '454', gas: '87453845', pending: null,
  }
  await writeFile(old, JSON.stringify(before))
  return { old, fresh, before }
}

test('receipt text includes the recipient, ID, verified block and exact native amount in four languages', async () => {
  const args = [recipient, '--tx', txid]
  for (const [lang, t] of Object.entries({ en, zh, ja, es })) {
    const { code, stdout } = await run([...args, '--lang', lang], payment())
    assert.equal(code, 0)
    for (const item of [recipient, txid, blockhash, t.txReceived, t.txGas, '1.00000001', t.txNote]) {
      assert.ok(stdout.includes(item), item)
    }
    assert.doesNotMatch(stdout, /undefined|null/)
  }
  const report = JSON.parse((await run([...args, '--json'], payment())).stdout)
  assert.equal(report.status, 'received')
  assert.equal(report.network, 'Neo N3 MainNet')
  assert.equal(report.gas, '100000001')
  assert.equal(report.units.gas, '0.00000001 GAS')
  assert.equal(report.neo, null)
})

test('namesakes, wrong recipients, failure and missing evidence never return receipt success', async () => {
  for (const [address, fetch, status, message] of [
    [recipient, payment(alias), 'noMatch', en.txAlias],
    [sample.address, payment(), 'noMatch', en.txNoMatch],
    [recipient, payment(GAS, 'FAULT'), 'failed', en.txFailed],
    [recipient, () => { throw Error('PRIVATE') }, 'unknown', en.txUnknown],
  ]) {
    const args = [address, '--tx', txid]
    const { code, stdout } = await run(args, fetch)
    assert.equal(code, 1)
    assert.ok(stdout.includes(message))
    assert.ok(!stdout.includes(en.txReceived))
    assert.doesNotMatch(stdout, /1\.00000001|PRIVATE/)
    if (message === en.txAlias) assert.ok(stdout.includes(alias))
    const json = await run([...args, '--json'], fetch)
    assert.equal(json.code, 1)
    const result = JSON.parse(json.stdout)
    assert.equal(result.status, status)
    assert.equal(result.gas, null)
  }
})

test('reject invalid IDs and incompatible options without a request or disclosure', async () => {
  let calls = 0
  const tx = [recipient, '--tx', txid]
  for (const args of [
    [recipient, '--tx='], [recipient, '--tx', 'PRIVATE'], [...tx, '--tx', txid],
    [...tx, '--node', 'auto'], [...tx, '--node', 'coz'], [...tx, '--fee', '1'],
    [...tx, '--wallet-neo', '1'], [...tx, '--summary'], [...tx, '--save', 'PRIVATE'],
    [...tx, '--compare', 'PRIVATE'], ['--demo', '--tx', txid], ['--demo', '--save', 'PRIVATE'],
    ['--demo', '--compare', 'PRIVATE'], [recipient, '--summary', '--save', 'PRIVATE'],
    [recipient, '--summary', '--compare', 'PRIVATE'], [recipient, '--save='], [recipient, '--compare='],
  ]) {
    const result = await run(args, () => { calls++ })
    assert.equal(result.code, 2)
    assert.equal(result.stdout, undefined)
    assert.ok(result.stderr)
    assert.doesNotMatch(result.stderr, /PRIVATE|0xaaaa|NWf1/)
  }
  assert.equal(calls, 0)
})

test('Legacy guidance works before any file or node access in all four languages', async () => {
  let calls = 0
  const legacy = 'ANeo2toNeo3MigrationAddressxwPB2Hz'
  for (const [lang, t] of Object.entries({ en, zh, ja, es })) {
    for (const options of [[], ['--tx', txid], ['--tx', 'bad'], ['--compare', 'missing.json']]) {
      const result = await run([legacy, '--lang', lang, ...options], () => { calls++ })
      assert.deepEqual(result, { code: 2, stderr: t.legacyAddress })
      for (const detail of ['2025-10-31', '2026-07-08', '2026-12-27',
        'https://neo.org/blog/details/4320', 'https://x.com/ngd_neo/status/2062776789496463787']) {
        assert.ok(result.stderr.includes(detail), detail)
      }
      assert.ok(!result.stderr.includes(legacy))
    }
  }
  assert.equal(calls, 0)
})

test('save only the current balances, refuse an existing destination and restrict file permissions', async t => {
  const { fresh } = await files(t)
  const args = [sample.address, '--node', 'coz', '--save', fresh, '--fee', '0.5', '--wallet-gas', '987654']
  assert.equal((await run(args, balances)).code, 0)
  const text = await readFile(fresh, 'utf8')
  const data = JSON.parse(text)
  assert.deepEqual(data, {
    format: 'tallyspar', version: 1, network: 'Neo N3 MainNet', address: sample.address,
    at: new Date(data.at).toISOString(), units: { neo: 0, gas: 8, pending: 8 },
    neo: '455', gas: '87453844', pending: '241233235',
  })
  if (process.platform !== 'win32') assert.equal((await stat(fresh)).mode & 0o777, 0o600)
  assert.deepEqual(await run(args, balances), { code: 1, stderr: en.snapshotWrite })
  assert.equal(await readFile(fresh, 'utf8'), text)
})

test('compare and save together with exact signed deltas, including unavailable unclaimed GAS', async t => {
  const { old, fresh, before } = await files(t)
  const args = [sample.address, '--node', 'coz', '--compare', old]
  const { code, stdout } = await run([...args, '--save', fresh, '--json'], balances)
  assert.equal(code, 0)
  const { history } = JSON.parse(stdout)
  assert.deepEqual(history.before, before)
  assert.deepEqual(history.after, JSON.parse(await readFile(fresh, 'utf8')))
  assert.deepEqual(history.delta, { neo: '1', gas: '-1', pending: null })
  for (const [lang, t] of Object.entries({ en, zh, ja, es })) {
    const output = (await run([...args, '--lang', lang], balances)).stdout
    for (const item of [t.before, t.after, before.at, t.delta, '-0.00000001', t.unknown, t.fileHint]) {
      assert.ok(output.includes(item), item)
    }
    assert.doesNotMatch(output, /undefined|null/)
  }
})

test('an outage keeps the saved and compared balances unknown', async t => {
  const { old, fresh } = await files(t)
  const args = [sample.address, '--compare', old, '--save', fresh, '--json']
  const { code, stdout } = await run(args, () => { throw Error('offline') })
  assert.equal(code, 1)
  const { history } = JSON.parse(stdout)
  assert.equal(history.after.gas, null)
  assert.deepEqual(history.delta, { neo: null, gas: null, pending: null })
  assert.deepEqual(history.after, JSON.parse(await readFile(fresh, 'utf8')))
})

test('refuse invalid, oversized, future or mismatched files before querying any address', async t => {
  const { old, fresh, before } = await files(t)
  let calls = 0
  const compare = path => run([sample.address, '--compare', path], () => { calls++ })
  assert.deepEqual(await compare(fresh), { code: 2, stderr: en.invalidSnapshot })
  for (const [data, stderr] of [
    ['PRIVATE', en.invalidSnapshot],
    [JSON.stringify(before).padEnd(4097), en.invalidSnapshot],
    [JSON.stringify({ ...before, at: '2999-01-01T00:00:00Z' }), en.snapshotOrder],
    [JSON.stringify({ ...before, address: recipient }), en.snapshotMismatch],
  ]) {
    await writeFile(old, data)
    assert.deepEqual(await compare(old), { code: 2, stderr })
  }
  assert.equal(calls, 0)
})

test('a NEO receipt answers the GAS question explicitly in all four languages', async () => {
  const neo = '0xef4073a0f2b305a38ec4050e4d3d28bc40ea63f5'
  const neoOnly = async (url, init) => {
    const reply = await payment(neo)(url, init).json()
    if (reply.result.executions) {
      reply.result.executions[0].notifications[0].state.value[2].value = '121'
    }
    return Response.json(reply)
  }
  for (const [lang, t] of Object.entries({ en, zh, ja, es })) {
    const args = [recipient, '--tx', txid, '--lang', lang]
    const { code, stdout } = await run(args, neoOnly)
    assert.equal(code, 0)
    assert.ok(stdout.includes(t.txNeo + ' · 121'))
    assert.ok(stdout.includes(t.txNoGas))
    assert.ok(!(await run(args, payment())).stdout.includes(t.txNoGas))
  }
})
