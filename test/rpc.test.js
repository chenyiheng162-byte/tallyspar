import test from 'node:test'
import assert from 'node:assert/strict'
import { rpc } from '../lib/rpc.js'

const endpoint = 'https://node.invalid/rpc'
const limit = 1024 * 1024
const reply = (id, result = 42) => ({ jsonrpc: '2.0', id, result })
const mock = make => (_, init) => make(JSON.parse(init.body).id, init.signal)
const query = (fetchImpl, options) => rpc(endpoint, 'getblockcount', [], { fetchImpl, ...options })
const bytes = text => new TextEncoder().encode(text)
const stream = (...chunks) => new Response(new ReadableStream({
  start(controller) {
    for (const chunk of chunks) controller.enqueue(chunk)
    controller.close()
  },
}))

test('only read methods, private POST options, unique numeric IDs, unmodified result', async () => {
  const calls = []
  const methods = ['getversion', 'getblockcount', 'invokefunction', 'getnep17balances',
    'getunclaimedgas', 'getcommittee']
  const fetchImpl = (url, init) => {
    calls.push({ url, init })
    const { id } = JSON.parse(init.body)
    return Response.json(reply(id, { value: '9007199254740993' }))
  }
  const results = await Promise.all(methods.map(method => rpc(endpoint, method, ['a'], { fetchImpl })))
  assert.equal(calls.length, methods.length)
  let previous = 0
  for (const [i, { url, init }] of calls.entries()) {
    assert.equal(url, endpoint)
    assert.equal(init.method, 'POST')
    assert.equal(new Headers(init.headers).get('Content-Type'), 'application/json')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.referrerPolicy, 'no-referrer')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.redirect, 'error')
    const { id } = JSON.parse(init.body)
    assert.ok(Number.isSafeInteger(id) && id > previous)
    previous = id
    assert.deepEqual(JSON.parse(init.body), { jsonrpc: '2.0', id, method: methods[i], params: ['a'] })
    assert.deepEqual(results[i], { value: '9007199254740993' })
  }
})

test('reject unsupported requests before contacting any host', async () => {
  let hits = 0
  const fetchImpl = () => { hits++ }
  for (const url of ['http://node.invalid', 'bad url', 'https://name@node.invalid', 'file:///rpc']) {
    await assert.rejects(rpc(url, 'getversion', [], { fetchImpl }), { message: 'network' })
  }
  for (const method of ['sendrawtransaction', 'getblock', 'toString', 'GETVERSION']) {
    await assert.rejects(rpc(endpoint, method, [], { fetchImpl }), { message: 'rpcError' })
  }
  assert.equal(hits, 0)
})

test('strict envelope and non-leaking node errors', async () => {
  const error = { code: -32601, message: 'private payload' }
  for (const change of [
    id => ({ ...reply(id), jsonrpc: '1.0' }), id => reply(id + 1), id => reply(String(id)),
    id => ({ jsonrpc: '2.0', id }), id => ({ ...reply(id), error }),
    id => ({ jsonrpc: '2.0', id, error: { message: 'no code' } }),
    id => ({ jsonrpc: '2.0', id, error: null }), id => [reply(id)], () => null,
  ]) {
    await assert.rejects(query(mock(id => Response.json(change(id)))), { message: 'badReply' })
  }
  await assert.rejects(query(mock(id => Response.json({ jsonrpc: '2.0', id, error }))), { message: 'rpcError' })
  await assert.rejects(query(() => new Response('private payload')), { message: 'badReply' })
  await assert.rejects(query(() => new Response(null, { status: 204 })), { message: 'badReply' })
  await assert.rejects(query(() => new Response('private payload', { status: 503 })), { message: 'network' })
  await assert.rejects(query(() => { throw new Error(endpoint) }), { message: 'network' })
  await assert.rejects(query(() => new Response(new ReadableStream({
    start(controller) { controller.error(new Error('private payload')) },
  }))), { message: 'network' })
})

test('byte cap on declared and streamed bodies, including untrusted length headers', async () => {
  await assert.rejects(query(mock(id => Response.json(reply(id), {
    headers: { 'Content-Length': String(limit + 1) },
  }))), { message: 'tooLarge' })
  await assert.rejects(query(() => {
    const response = stream(new Uint8Array(limit), new Uint8Array(1))
    response.headers.set('Content-Length', '1')
    return response
  }), { message: 'tooLarge' })
  assert.equal(await query(mock(id => stream(bytes(JSON.stringify(reply(id, 0)).padEnd(limit))))), 0)
})

test('split multibyte UTF-8 is decoded, invalid UTF-8 is refused', async () => {
  const result = await query(mock(id => {
    const body = bytes(JSON.stringify(reply(id, '日')))
    const split = body.indexOf(0xe6) + 1
    return stream(body.subarray(0, split), body.subarray(split))
  }))
  assert.equal(result, '日')
  await assert.rejects(query(mock(id => {
    const body = bytes(JSON.stringify(reply(id, 'x')))
    body[body.indexOf(120)] = 0xff
    return stream(body)
  })), { message: 'badReply' })
})

test('timeout covers a stalled fetch and a stalled stream', async () => {
  let observed, cancelled = false
  await assert.rejects(query(mock((_, signal) => {
    observed = signal
    return new Promise(() => {})
  }), { timeout: 20 }), { message: 'timeout' })
  assert.equal(observed.aborted, true)
  await assert.rejects(query(() => new Response(new ReadableStream({
    start(controller) { controller.enqueue(bytes('{')) },
    cancel() { cancelled = true },
  })), { timeout: 20 }), { message: 'timeout' })
  assert.equal(cancelled, true)
})

test('external abort before and during a request, without exposing the reason', async () => {
  const controller = new AbortController()
  let hits = 0, observed
  const run = () => query(mock((_, signal) => {
    hits++
    observed = signal
    return new Promise(() => {})
  }), { signal: controller.signal })
  const active = run()
  controller.abort(new Error('private reason'))
  await assert.rejects(active, { message: 'cancelled' })
  await assert.rejects(run(), { message: 'cancelled' })
  assert.equal(hits, 1)
  assert.equal(observed.aborted, true)
})
