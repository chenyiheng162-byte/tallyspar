const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const N3 = 53
const LEGACY = 23

// Both Neo versions encode one version byte, 20 script hash bytes and a
// four-byte checksum in exactly 34 Base58 characters.
function decode(address) {
  if (address.length !== 34) throw new Error('invalidAddress')
  let number = 0n
  for (const char of address) {
    const digit = ALPHABET.indexOf(char)
    if (digit < 0) throw new Error('invalidAddress')
    number = number * 58n + BigInt(digit)
  }

  const bytes = new Uint8Array(25)
  for (let i = bytes.length - 1; i >= 0; i--) {
    bytes[i] = Number(number & 255n)
    number >>= 8n
  }
  return bytes
}

async function checksum(payload) {
  try {
    const subtle = globalThis.crypto.subtle
    const first = await subtle.digest('SHA-256', payload)
    const second = await subtle.digest('SHA-256', first)
    return new Uint8Array(second, 0, 4)
  } catch {
    throw new Error('needHttps')
  }
}

export async function parseAddress(input) {
  if (typeof input !== 'string') throw new Error('invalidAddress')
  const address = input.trim()
  if (/^0x[0-9a-f]{40}$/i.test(address)) throw new Error('evmAddress')

  const bytes = decode(address)
  const version = bytes[0]
  if (version !== N3 && version !== LEGACY) throw new Error('invalidAddress')
  const expected = await checksum(bytes.subarray(0, 21))
  if (expected.some((byte, i) => byte !== bytes[21 + i])) throw new Error('invalidAddress')
  if (version === LEGACY) throw new Error('legacyAddress')

  // The RPC displays UInt160 in the reverse of its serialized byte order.
  const scriptHash = bytes.slice(1, 21).reverse()
  const hash = '0x' + Array.from(scriptHash, byte => byte.toString(16).padStart(2, '0')).join('')
  return { address, hash }
}
