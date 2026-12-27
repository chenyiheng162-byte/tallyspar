import test from 'node:test'
import assert from 'node:assert/strict'
import { check, endpoints, summary } from '../lib/check.js'
import { run } from '../cli.js'
import { GAS, NEO } from '../lib/decode.js'
import sample from '../lib/example.js'
import en from '../locales/en.js'
import es from '../locales/es.js'
import ja from '../locales/ja.js'
import zh from '../locales/zh.js'

// Simulate operators independently, exercising the full request/response path.
const address = sample.address
function cluster(alter = () => {}) {
  const trace = []
  async function fetchImpl(url, { body }) {
    const node = Object.keys(endpoints).find(name => new URL(endpoints[name]).href === url)
    const { id, method, params } = JSON.parse(body)
    const field = ({
      getversion: 'version', getcommittee: 'committee',
      getblockcount: trace.filter(t => t.node === node).at(-1)?.field === 'version' ? 'before' : 'after',
      getunclaimedgas: 'pending', getnep17balances: 'index',
      invokefunction: params[1] === 'getAccountState' ? 'state' : params[0] === GAS ? 'gas' : 'neo'
    })[method]
    trace.push({ node, field })
    const initial = {
      ...sample, version: { protocol: { network: 860833102, addressversion: 53 } },
      before: 17_100_001, after: 17_100_001
    }[field]
    const data = structuredClone(initial)
    const value = await alter(node, field, data)
    return Response.json({ id, jsonrpc: '2.0', result: value === undefined ? data : value })
  }
  return { trace, fetchImpl, read: options => check(address, { fetchImpl, ...options }) }
}

test('healthy auto mode contacts only two operators and compares canonical committee sets', async () => {
  const { read, trace } = cluster((n, f, v) => {
    if (n === 'coz' && f === 'committee') v.reverse()
  })
  const r = await read()
  assert.equal(r.degraded, false)
  assert.deepEqual(r.checks, { neo: 'agreed', gas: 'agreed', pending: 'agreed' })
  assert.equal(r.vote.status, 'seated')
  assert.deepEqual([...new Set(trace.map(x => x.node))], ['coz', 'nspcc'])
  assert.equal(trace.length, 18)
})

test('a node on another network never receives the address and a third operator takes its place', async () => {
  const { read, trace } = cluster((n, f, v) => {
    if (n === 'coz' && f === 'version') v.protocol.network = 894710606
  })
  const r = await read()
  assert.equal(r.rows[0].excluded, 'wrongNetwork')
  assert.equal(trace.filter(x => x.node === 'coz').length, 1)
  assert.equal(r.rows.length, 3)
  assert.equal(r.checks.neo, 'agreed')
})

test('a stalled response cannot block fallback and cannot supply a zero', async () => {
  const r = await cluster((n, f) => {
    if (n === 'nspcc' && f === 'gas') return new Promise(() => {})
  }).read({ timeout: 40 })
  assert.equal(r.rows[1].errors.gas, 'timeout')
  assert.equal(r.rows[1].gas, undefined)
  assert.equal(r.checks.gas, 'agreed')
  assert.equal(r.gas, '87453844')
})

test('external cancellation stops the entire automatic check before failover', async () => {
  const controller = new AbortController()
  const { read, trace } = cluster((n, f) => { if (f === 'before') controller.abort() })
  await assert.rejects(read({ signal: controller.signal }), { message: 'cancelled' })
  assert.ok(trace.every(call => call.node !== 'ngd'))
})

test('one far-away height cannot replace two aligned observations', async () => {
  const r = await cluster((n, f) => {
    if (n === 'nspcc' && ['before', 'after'].includes(f)) return 4_000_000_000
  }).read()
  assert.equal(r.rows[1].excluded, 'heightGap')
  assert.equal(r.checks.neo, 'agreed')
  assert.equal(r.rows.length, 3)
})

test('overlapping pairs do not promote an inconsistent trio to agreement', async () => {
  const r = await cluster((n, f, v) => {
    if (['before', 'after'].includes(f)) return v + { coz: 0, nspcc: 10, ngd: 5 }[n]
  }).read()
  assert.ok(r.rows.every(row => row.excluded === 'heightGap'))
  assert.equal(r.status, 'noReading')
  assert.equal(r.pending, null)
})

test('backwards, extreme and impossible heights are excluded from the text report', async () => {
  for (const [field, value, error] of [
    ['after', 17_100_000, 'moved'], ['after', 17_100_012, 'heightGap'],
    ['before', 0, 'badReply'], ['after', 2 ** 32 + 1, 'badReply'], ['state', null, 'badReply']
  ]) {
    const { read, fetchImpl } = cluster((n, f, v) => {
      if (f !== field) return
      if (field === 'state') v.stack[0].value[1].value = '20000000'
      else return value
    })
    const r = await read({ node: 'coz' })
    assert.equal(r.rows[0].excluded, error)
    assert.equal(r.neo, null)
    const text = await run([address, '--node', 'coz'], fetchImpl)
    assert.ok(text.stdout.includes(en[error]))
    assert.doesNotMatch(text.stdout, /455 NEO|0\.87453844/)
  }
})

test('a disagreement with either secondary reading hides just the affected balance', async () => {
  for (const field of ['index', 'state']) {
    const r = await cluster((n, f, v) => {
      if (n !== 'coz' || f !== field) return
      if (f === 'index') v.balance.find(b => b.assethash === NEO).amount = '1'
      else v.stack[0].value[0].value = '1'
    }).read()
    assert.equal(r.status, 'conflict')
    assert.equal(r.neo, null)
    assert.equal(r.gas, '87453844')
    assert.equal(r.vote.status, 'unknown')
    assert.equal(r.rows.length, 3)
  }
})

test('a missing native call cannot be filled in by the index or account state', async () => {
  const r = await cluster((n, f, v) => {
    if (f === 'neo') v.stack = []
    if (f === 'pending') v.address = 'unrelated'
  }).read()
  assert.equal(r.neo, null)
  assert.equal(r.pending, null)
  assert.equal(r.status, 'partial')
  assert.equal(r.vote.status, 'unknown')
})

test('a block of growth in unclaimed GAS shows the lower reading, a wide gap stays unknown', async () => {
  const read = (coz, nspcc) => cluster((n, f, v) => {
    if (f === 'pending') v.unclaimed = { coz, nspcc, ngd: nspcc }[n]
  }).read()
  for (const pair of [['241801869', '241801824'], ['241801824', '241801869'], ['1000', '990']]) {
    const r = await read(...pair)
    assert.equal(r.pending, pair.toSorted((a, b) => a - b)[0])
    assert.equal(r.checks.pending, 'growing')
    assert.equal(r.changing, false)
    assert.equal(r.rows.length, 2)
  }
  for (const pair of [['1000', '989'], ['0', '1'], ['241801824', '0'], ['9', '10']]) {
    const r = await read(...pair)
    assert.equal(r.pending, null)
    assert.equal(r.checks.pending, 'different')
    assert.equal(r.changing, true)
    assert.equal(r.rows.length, 3)
  }
})

test('no node ever receives more than three requests at once', async () => {
  const open = {}
  let most = 0
  const r = await cluster(async n => {
    most = Math.max(most, open[n] = (open[n] ?? 0) + 1)
    await new Promise(done => setTimeout(done, 2))
    open[n]--
  }).read()
  assert.equal(most, 3)
  assert.equal(r.degraded, false)
})

test('positive unclaimed GAS with zero NEO is held back even if both nodes say it', async () => {
  const { read, fetchImpl } = cluster((n, f, v) => {
    if (f === 'neo') v.stack[0].value = '0'
    if (f === 'state') v.stack = [{ type: 'Any' }]
    if (f === 'index') v.balance = []
  })
  const r = await read()
  assert.equal(r.neo, '0')
  assert.equal(r.pending, null)
  assert.equal(r.pendingConflict, true)
  assert.equal(r.rows.length, 3)
  assert.equal(r.status, 'conflict')
  const result = await run([address, '--summary'], fetchImpl)
  assert.equal(result.code, 1)
  assert.ok(result.stdout.includes(en.different))
  assert.ok(!result.stdout.includes(en.pendingConflict))
})

test('an absent seat is distinct from a missing committee, an empty vote and a split vote', async () => {
  const outside = await cluster((n, f, v) => {
    if (f === 'committee') v[0] = '03' + 'a'.repeat(64)
  }).read()
  assert.equal(outside.vote.status, 'outside')
  assert.equal((await cluster((n, f) => { if (f === 'committee') return [] }).read()).vote.status, 'unseatedUnknown')
  const nobody = await cluster((n, f, v) => {
    if (f === 'state') v.stack[0].value[2] = { type: 'Any' }
  }).read()
  assert.equal(nobody.vote.status, 'noVote')
  for (const key of ['state', 'committee']) {
    const r = await cluster((n, f, v) => {
      if (n !== 'coz' || f !== key) return
      if (key === 'state') v.stack[0].value[2] = { type: 'Any' }
      else v[0] = '02' + 'a'.repeat(64)
    }).read()
    assert.equal(r.vote.status, 'voteConflict')
    assert.ok(summary(r, en).includes(en.voteConflict))
    assert.ok(!summary(r, en).includes(r.vote.candidate ?? address))
  }
})

test('redacted summaries keep alias disagreements but remove all identifiers and amounts', async () => {
  const r = await cluster((n, f, v) => {
    if (n === 'coz' && f === 'index') v.balance = []
  }).read()
  assert.equal(r.aliasConflict, true)
  for (const lang of [en, zh, ja, es]) {
    const report = summary(r, lang)
    assert.ok(report.includes(lang.aliasConflict))
    for (const secret of [address, r.hash, r.vote.candidate, r.neo, r.gas, '0.87453844', r.at, '0x']) {
      assert.ok(!report.includes(secret))
    }
  }
})

test('translations cover the complete diagnostic vocabulary', () => {
  for (const language of [zh, ja, es]) {
    assert.deepEqual(Object.keys(language), Object.keys(en))
    assert.ok(Object.values(language).every(s => typeof s === 'string' && s.trim()))
  }
})

test('a missing contract reading and split account states are order independent', async () => {
  for (const absent of ['coz', 'nspcc']) {
    const r = await cluster((n, f, v) => {
      if (f === 'index') v.balance = []
      if (f === 'neo') v.stack = []
      if (f === 'state' && n === absent) v.stack = [{ type: 'Any' }]
    }).read()
    assert.equal(r.checks.neo, 'different')
    assert.equal(r.neo, null)
    assert.equal(r.status, 'conflict')
  }
})
