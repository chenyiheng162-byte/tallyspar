// Native contract hashes on Neo N3. Token names and symbols are not identities.
export const NEO = '0xef4073a0f2b305a38ec4050e4d3d28bc40ea63f5'
export const GAS = '0xd2a4cff31913016155e38e474a2c06d08be276cf'

function check(condition) {
  if (!condition) throw new Error('badReply')
}

// A NeoVM Integer fits in 32 signed bytes. Keep atomic units as strings, even
// where the current value happens to fit in a JavaScript number.
function amount(value) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,76})$/.test(value))
  check(BigInt(value) < (1n << 255n))
  return value
}

function neoAmount(value) {
  check(BigInt(value) <= 100_000_000n)
  return value
}

function integer(item) {
  check(item?.type === 'Integer')
  return amount(item.value)
}

function singleItem(result) {
  check(result?.state === 'HALT' && result.exception == null)
  check(Array.isArray(result.stack) && result.stack.length === 1)
  return result.stack[0]
}

function publicKey(hex) {
  check(typeof hex === 'string' && /^0[23][a-f0-9]{64}$/i.test(hex))
  return hex.toLowerCase()
}

function voteKey(item) {
  if (item?.type === 'Any' && item.value == null) return null
  // A compressed voting key is exactly 33 bytes, with no base64 padding.
  const value = item?.value
  check(item?.type === 'ByteString' && typeof value === 'string' && /^[a-zA-Z0-9+/]{44}$/.test(value))
  const hex = Array.from(atob(value), c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
  return publicKey(hex)
}

function accountState(item) {
  if (item?.type === 'Any' && item.value == null) return { balance: null, vote: null }
  check(item?.type === 'Struct' && Array.isArray(item.value) && item.value.length === 4)
  const [balance, height, vote, lastGasPerVote] = item.value
  check(BigInt(integer(height)) <= 0xffffffffn)
  integer(lastGasPerVote)
  return { balance: neoAmount(integer(balance)), height: Number(height.value), vote: voteKey(vote) }
}

function committee(result) {
  check(Array.isArray(result) && result.length === 21)
  const keys = Array.from(result, publicKey)
  check(new Set(keys).size === keys.length)
  return keys.sort()
}

function indexedBalances(rows) {
  check(Array.isArray(rows))
  const seen = new Set()
  const balances = { neo: null, gas: null, aliases: [] }
  for (const entry of rows) {
    const raw = entry?.assethash
    check(typeof raw === 'string' && /^0x[0-9a-f]{40}$/i.test(raw))
    const hash = raw.toLowerCase()
    check(!seen.has(hash))
    seen.add(hash)
    const value = amount(entry.amount)
    if (hash === NEO) balances.neo = neoAmount(value)
    else if (hash === GAS) balances.gas = value
    else if (typeof entry.symbol === 'string' && /^(NEO|GAS)$/i.test(entry.symbol)) {
      balances.aliases.push({ symbol: entry.symbol.toUpperCase(), hash })
    }
  }
  // RPC implementations may enumerate tokens in different orders.
  balances.aliases.sort((a, b) => a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0)
  return balances
}

// Accept only the result field of a successful JSON-RPC call.
export function decode(key, result, address) {
  switch (key) {
    case 'neo':
      return neoAmount(integer(singleItem(result)))
    case 'gas':
      return integer(singleItem(result))
    case 'state':
      return accountState(singleItem(result))
    case 'committee':
      return committee(result)
    case 'pending':
    case 'index':
      check(typeof address === 'string' && address.length > 0 && result?.address === address)
      return key === 'pending' ? amount(result.unclaimed) : indexedBalances(result.balance)
    default:
      throw new Error('badReply')
  }
}
