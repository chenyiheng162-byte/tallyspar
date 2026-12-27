import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../cli.js'
import { GAS } from '../lib/decode.js'
import sample from '../lib/example.js'
import en from '../locales/en.js'
import zh from '../locales/zh.js'
import es from '../locales/es.js'
import ja from '../locales/ja.js'

function node(change = () => {}, requests = []) {
  return async (url, init) => {
    requests.push({ url, body: init.body })
    const { id, method, params } = JSON.parse(init.body)
    const key = {
      getversion: 'version', getblockcount: 'height', getcommittee: 'committee',
      getnep17balances: 'index', getunclaimedgas: 'pending',
      invokefunction: params[1] === 'getAccountState' ? 'state' : params[0] === GAS ? 'gas' : 'neo',
    }[method]
    const data = { ...sample, version: { protocol: { network: 860833102, addressversion: 53 } }, height: 17_000_001 }
    const reply = { jsonrpc: '2.0', id, result: structuredClone(data[key]) }
    change(key, reply, url)
    return Response.json(reply)
  }
}

test('help and demo read no network and all four reports are localized', async () => {
  const calls = []
  const fetch = node(undefined, calls)
  assert.match((await run(['--help'], fetch)).stdout, /--reserve/)
  for (const [lang, t] of Object.entries({ en, zh, es, ja })) {
    const { code, stdout } = await run(['--demo', '--lang', lang], fetch)
    assert.equal(code, 0)
    for (const text of [t.offline, t.matched, t.aliases, t.feeNote, t.evidence, t.tagline, 'COZ',
      sample.address, sample.at, '455 NEO', '0.87453844 GAS', '2.41233235 GAS']) {
      assert.ok(stdout.includes(text), text)
    }
    assert.doesNotMatch(stdout, /undefined|null/)
  }
  assert.deepEqual(calls, [])
})

test('exact integer JSON, wallet differences and a one-atom shortfall, excluding unclaimed GAS', async () => {
  const args = ['--demo', '--wallet-neo', '454', '--wallet-gas', '1', '--fee', '0.00000001',
    '--send', '0.8', '--reserve', '0.07453844']
  const result = JSON.parse((await run([...args, '--json'])).stdout)
  assert.equal(result.gas, '87453844')
  assert.equal(result.units.gas, '0.00000001 GAS')
  assert.equal(result.units.neo, '1 NEO')
  assert.deepEqual(result.comparison, { neoDelta: '1', gasDelta: '-12546156', remainder: '-1' })
  assert.equal(result.aliases.length, 2)
  assert.equal(result.saved, true)
  assert.match((await run(args)).stdout, /GAS short +0\.00000001 GAS/)
})

test('summary takes precedence over the full report, including in JSON', async () => {
  const args = ['--demo', '--summary', '--wallet-gas', '1734.56', '--fee', '9']
  const { stdout } = await run(args)
  assert.match(stdout, /COZ/)
  assert.doesNotMatch(stdout, /[0-9]{2}|0x/)
  assert.deepEqual(JSON.parse((await run([...args, '--json'])).stdout), { summary: stdout })
})

test('reject malformed input locally without echoing addresses, flags or values', async () => {
  const calls = []
  for (const args of [
    [], ['--unknown=PRIVATE'], ['PRIVATE'], ['--demo', 'PRIVATE'], ['--node', 'PRIVATE', sample.address],
    [sample.address, '--lang', '__proto__'], ['--demo', '--fee', '1', '--fee', '2'],
    [sample.address, '--wallet-neo', '1.2'], [sample.address, '--wallet-gas=PRIVATE'],
    [sample.address, '--fee='], [sample.address, '--fee', '0.000000001'], [sample.address, '--reserve', '1'],
    [sample.address, '--send', '0'], [sample.address, '--send', '7', '--fee', '-4'],
    ['--demo', '--node', 'ngd'], ['--demo', '--fee', '1e2'],
  ]) {
    const result = await run(args, node(undefined, calls))
    assert.equal(result.code, 2)
    assert.equal(result.stdout, undefined)
    assert.ok(result.stderr)
    assert.ok(!result.stderr.includes('PRIVATE') && !result.stderr.includes(sample.address))
  }
  assert.equal(calls.length, 0)
  assert.equal((await run(['ANeo2toNeo3MigrationAddressxwPB2Hz'])).stderr, en.legacyAddress)
})

test('only the chosen node gets requests, with no wallet or fee inputs', async () => {
  const calls = []
  const { code, stdout } = await run([sample.address, '--node', 'nspcc', '--json', '--fee', '0.34152678',
    '--wallet-neo', '178912', '--wallet-gas', '0.77665544'], node(undefined, calls))
  assert.equal(code, 0)
  assert.ok(calls.length > 0)
  for (const { url, body } of calls) {
    assert.match(url, /nspcc/)
    assert.doesNotMatch(body, /34152678|178912|77665544/)
  }
  assert.equal(JSON.parse(stdout).rows.length, 1)
})

test('failed balance and conflicting balances remain unknown in calculations and exit 1', async () => {
  for (const conflict of [false, true]) {
    const fetch = node((key, reply, url) => {
      if (key !== 'gas') return
      if (!conflict) reply.result.state = 'FAULT'
      else if (url.includes('nspcc')) reply.result.stack[0].value = '0'
    })
    const args = [sample.address, '--wallet-gas', '1', '--fee', '0.02']
    const { code, stdout } = await run([...args, '--json'], fetch)
    assert.equal(code, 1)
    const report = JSON.parse(stdout)
    assert.equal(report.status, conflict ? 'conflict' : 'partial')
    assert.equal(report.gas, null)
    assert.equal(report.comparison.gasDelta, null)
    assert.equal(report.comparison.remainder, null)
    assert.equal(report.rows.length, 3)
    const text = (await run(args, fetch)).stdout
    assert.ok(text.includes(conflict ? en.conflict : en.badReply))
    assert.match(text, /GAS balance +Unknown/)
  }
})

test('missing index and changing pending amounts show separate diagnostics', async () => {
  const fetch = node((key, reply, url) => {
    if (key === 'pending' && url.includes('nspcc')) reply.result.unclaimed = '12'
    if (key === 'index') reply.result.balance = []
  })
  const { code, stdout } = await run([sample.address], fetch)
  assert.equal(code, 1)
  assert.ok(stdout.includes(en.changing) && stdout.includes(en.noEntry))
  assert.match(stdout, /Unclaimed GAS +Unknown/)
  assert.match(stdout, /0\.00000012 GAS/)
})

test('no readings after all nodes fail, with no relay of endpoint errors', async () => {
  const result = await run([sample.address], async () => { throw Error('PRIVATE') })
  assert.equal(result.code, 1)
  assert.ok(result.stdout.includes(en.noReading) && result.stdout.includes(en.network))
  assert.doesNotMatch(result.stdout, /PRIVATE|0 GAS/)
})
