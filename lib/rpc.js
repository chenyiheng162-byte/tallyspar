// Shared by the browser and CLI. Never turn an endpoint's error text into UI text.
const methods = new Set([
  'getversion', 'getblockcount', 'invokefunction',
  'getnep17balances', 'getunclaimedgas', 'getcommittee',
  'getrawtransaction', 'getapplicationlog',
])
const maxBytes = 1024 * 1024
let nextId = 1

function unpack(text, id) {
  let reply
  try {
    reply = JSON.parse(text)
  } catch {
    throw new Error('badReply')
  }
  if (!reply || Array.isArray(reply) || reply.jsonrpc !== '2.0' || reply.id !== id ||
      Object.hasOwn(reply, 'result') === Object.hasOwn(reply, 'error')) {
    throw new Error('badReply')
  }
  if (Object.hasOwn(reply, 'error')) {
    const error = reply.error
    if (!Number.isSafeInteger(error?.code) || typeof error.message !== 'string') {
      throw new Error('badReply')
    }
    throw new Error('rpcError')
  }
  return reply.result
}

async function readBody(reader) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0
  let text = ''
  for (;;) {
    let chunk
    try {
      chunk = await reader.read()
    } catch {
      throw new Error('network')
    }
    if (!chunk.done) {
      if (!(chunk.value instanceof Uint8Array)) throw new Error('badReply')
      size += chunk.value.byteLength
      if (size > maxBytes) throw new Error('tooLarge')
    }
    try {
      text += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
    } catch {
      throw new Error('badReply')
    }
    if (chunk.done) return text
  }
}

export async function rpc(url, method, params = [], {
  signal, timeout = 5500, fetchImpl = globalThis.fetch,
} = {}) {
  if (signal?.aborted) throw new Error('cancelled')
  if (!Number.isFinite(timeout) || timeout <= 0) throw new Error('timeout')
  if (!methods.has(method) || !Array.isArray(params)) throw new Error('rpcError')
  let endpoint
  try {
    endpoint = new URL(url)
  } catch {
    throw new Error('network')
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
    throw new Error('network')
  }

  const id = nextId++
  const controller = new AbortController()
  let timer, cancel, reader
  // Race the entire operation so even a stalled response body cannot hold up failover.
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(new Error('cancelled'))
    signal?.addEventListener('abort', cancel, { once: true })
    timer = setTimeout(() => reject(new Error('timeout')), timeout)
  })
  try {
    const request = async () => {
      try {
        return await fetchImpl(endpoint.href, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
          credentials: 'omit', referrerPolicy: 'no-referrer',
          cache: 'no-store', redirect: 'error', signal: controller.signal,
        })
      } catch {
        throw new Error('network')
      }
    }
    const response = await Promise.race([request(), stopped])
    if (!response?.ok) throw new Error('network')
    if (!response.body) throw new Error('badReply')
    try {
      reader = response.body.getReader()
    } catch {
      throw new Error('badReply')
    }
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('tooLarge')
    const text = await Promise.race([readBody(reader), stopped])
    return unpack(text, id)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
    controller.abort()
    // Do not wait for a misbehaving stream to acknowledge cancellation.
    reader?.cancel().catch(() => {})
  }
}
