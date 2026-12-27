#!/usr/bin/env node
import { constants, open, writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { check, endpoints, replay, summary } from './lib/check.js'
import { compare, format, units } from './lib/amount.js'
import { checkReceipt } from './lib/receipt.js'
import { parseAddress } from './lib/address.js'
import { makeSnapshot, parseSnapshot, compareSnapshots, SNAPSHOT_LIMIT } from './lib/snapshot.js'
import { formatReading, paymentDetails } from './lib/presentation.js'
import { help } from './lib/help.js'
import sample from './lib/example.js'
import en from './locales/en.js'
import zh from './locales/zh.js'
import ja from './locales/ja.js'
import es from './locales/es.js'

const languages = { en, zh, ja, es }
const amounts = {
  'wallet-neo': 'walletNeo', 'wallet-gas': 'walletGas',
  fee: 'fee', send: 'send', reserve: 'reserve',
}
const options = {
  help: { type: 'boolean', short: 'h' }, demo: { type: 'boolean' },
  summary: { type: 'boolean' }, json: { type: 'boolean' },
  tx: { type: 'string' }, save: { type: 'string' }, compare: { type: 'string' },
  node: { type: 'string' }, lang: { type: 'string', default: 'en' },
  ...Object.fromEntries(Object.keys(amounts).map(key => [key, { type: 'string' }])),
}

function parse(args) {
  const { values, positionals, tokens } = parseArgs({ args, options, allowPositionals: true, tokens: true })
  const names = tokens.filter(token => token.kind === 'option').map(token => token.name)
  if (new Set(names).size !== names.length ||
      !Object.hasOwn(languages, values.lang) ||
      (values.node !== undefined && values.node !== 'auto' && !Object.hasOwn(endpoints, values.node)) ||
      (values.demo && values.node !== undefined && values.node !== 'auto') ||
      (!values.help && positionals.length !== (values.demo ? 0 : 1))) {
    throw Error('usage')
  }
  return { ...values, address: positionals[0]?.trim() }
}

// Even a parser error can contain a private argument. Recover only an
// unambiguous language option before the end-of-options marker.
function usageError(args) {
  let language
  if (!Array.isArray(args)) return en.invalidOptions
  for (const [i, arg] of args.entries()) {
    if (arg === '--') break
    if (typeof arg !== 'string' || !/^--lang(?:=|$)/.test(arg)) continue
    const value = arg === '--lang' ? args[i + 1] : arg.slice(7)
    if (language || typeof value !== 'string' || !Object.hasOwn(languages, value)) return en.invalidOptions
    language = languages[value]
  }
  return (language ?? en).invalidOptions
}

function validateOptions(flags) {
  const tx = flags.tx !== undefined
  const files = flags.save !== undefined || flags.compare !== undefined
  if (tx && (flags.node !== undefined || flags.demo || flags.summary ||
      Object.keys(amounts).some(key => flags[key] !== undefined))) throw Error('invalidOptions')
  if (files && flags.demo) throw Error('snapshotDemo')
  if (files && (tx || flags.summary || flags.save?.trim() === '' || flags.compare?.trim() === '')) {
    throw Error('invalidOptions')
  }
}

function localAmounts(flags) {
  const input = {}
  for (const [key, field] of Object.entries(amounts)) {
    if (flags[key] === undefined) continue
    units(flags[key], field === 'walletNeo' ? 0 : 8)
    input[field] = flags[key]
  }
  compare({}, input) // Enforce the fee requirement before contacting a node.
  return input
}

function amount(value, key, missing) {
  if (value == null) return missing
  return key === 'neo' ? format(value, 0) + ' NEO' : format(value) + ' GAS'
}

function evidence(row, t) {
  const lines = [row.node.toUpperCase() + ' · ' + endpoints[row.node]]
  if (row.start != null) lines.push('  ' + t.range + '  ' + row.start + '–' + (row.end ?? t.unknown))
  if (row.excluded) lines.push('  ' + t[row.excluded])
  for (const [key, error] of Object.entries(row.errors)) lines.push('  ' + t[key] + ' — ' + t[error])
  if (row.excluded) return lines
  for (const key of ['neo', 'gas', 'pending']) {
    if (row[key] != null) lines.push('  ' + t[key] + '  ' + amount(row[key], key))
  }
  if (row.index) {
    const balances = ['neo', 'gas'].map(key =>
      key.toUpperCase() + ' ' + (row.index[key] == null ? t.noEntry : format(row.index[key], key === 'neo' ? 0 : 8)))
    lines.push('  ' + t.index + '  ' + balances.join(' · '))
    if (row.index.aliases.length) lines.push('  ' + t.aliases)
    for (const { symbol, hash } of row.index.aliases) lines.push('    ' + symbol + '  ' + hash)
  }
  if (row.state) {
    const vote = row.state.balance == null ? '' : ' · ' + (row.state.vote ?? t.noVote)
    lines.push('  ' + t.state + '  ' + amount(row.state.balance, 'neo', t.noEntry) + vote)
  }
  if (row.committee) lines.push('  ' + t.committee + ' — ' + t.returned)
  return lines
}

function report(r, t, input, diff) {
  const lines = [
    'Tallyspar · ' + t.mainnet + ' · ' + (r.saved ? t.offline : t.live),
    r.address + ' · ' + r.at, r.saved ? t.offlineNote : t[r.status], '',
  ]
  for (const key of ['neo', 'gas', 'pending']) {
    lines.push(t[key] + '  ' + amount(r[key], key, t.unknown) + ' · ' + t[r.checks[key]])
  }
  lines.push(t.feeNote, (r.saved ? t.savedVote : t.vote) + ' — ' + t[r.vote.status])
  if (r.vote.candidate) lines.push(t.candidate + '  ' + r.vote.candidate)
  if (r.changing) lines.push(t.changing)
  if (r.pendingConflict) lines.push(t.pendingConflict)
  if (r.aliases.length) lines.push(t.aliases, t.aliasNote)
  if (r.aliasConflict) lines.push(t.aliasConflict)
  if (r.degraded) lines.push(t.partialNode)
  if (input.walletNeo || input.walletGas) {
    lines.push('', t.difference)
    if (input.walletNeo) lines.push('  NEO  ' + (diff.neoDelta == null ? t.unknown : format(diff.neoDelta, 0)))
    if (input.walletGas) lines.push('  GAS  ' + (diff.gasDelta == null ? t.unknown : format(diff.gasDelta)))
  }
  if (input.fee) {
    const short = diff.remainder?.startsWith('-')
    lines.push('', (short ? t.short : t.left) + '  ' +
      amount(short ? diff.remainder.slice(1) : diff.remainder, 'gas', t.unknown), t.feeHint)
    if (diff.remainder === '0' && units(input.reserve ?? '0') === '0') lines.push(t.noSpare)
  }
  lines.push('', t.evidence, t.methodNote)
  for (const row of r.rows) lines.push(...evidence(row, t))
  lines.push('', t.details, t.tagline)
  return lines.join('\n')
}

async function earlierFile(path, address) {
  await parseAddress(address)
  let before
  try {
    await using file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > SNAPSHOT_LIMIT) throw Error('invalidSnapshot')
    // Cap the actual bytes as well, even if the file grows after stat().
    const buffer = Buffer.alloc(SNAPSHOT_LIMIT + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length)
      if (!bytesRead) break
      length += bytesRead
    }
    if (length > SNAPSHOT_LIMIT) throw Error('invalidSnapshot')
    before = await parseSnapshot(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)))
  } catch {
    throw Error('invalidSnapshot')
  }
  // The command line alone decides which address to query.
  if (before.network !== 'Neo N3 MainNet' || before.address !== address) throw Error('snapshotMismatch')
  if (Date.parse(before.at) > Date.now()) throw Error('snapshotOrder')
  return before
}

async function saveFile(path, after) {
  try {
    await writeFile(path, JSON.stringify(after, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  } catch {
    throw Error('snapshotWrite')
  }
}

function changes({ before, after, delta }, t) {
  const lines = ['', t.before + '  ' + before.at, t.after + '  ' + after.at]
  for (const key of Object.keys(delta)) {
    const value = reading => formatReading(reading[key], key, t)
    lines.push(t[key] + '  ' + value(before) + ' → ' + value(after) +
      ' · ' + t.delta + '  ' + value(delta))
  }
  lines.push(t.fileHint)
  return lines.join('\n')
}

function receipt(r, flags, t) {
  if (flags.json) return JSON.stringify({
    ...r, network: 'Neo N3 MainNet', units: { neo: '1 NEO', gas: '0.00000001 GAS' },
    sources: { coz: endpoints.coz, nspcc: endpoints.nspcc },
  }, null, 2)
  const { conclusion, amounts, warnings } = paymentDetails(r, t)
  const lines = [
    'Tallyspar · ' + t.mainnet + ' · ' + t.receiptMode,
    t.recipient + '  ' + r.address, t.txid + '  ' + r.txid,
    conclusion, ...amounts, ...warnings, ...r.aliases, t.txNote,
  ]
  if (r.blockHash) lines.push(t.txBlock + '  ' + r.blockHash)
  return lines.join('\n')
}

function render(r, flags, t, input, history) {
  if (flags.summary) {
    const text = summary(r, t)
    return flags.json ? JSON.stringify({ summary: text }) : text
  }
  const comparison = compare(r, input)
  if (!flags.json) {
    const text = report(r, t, input, comparison)
    return history ? text + '\n' + changes(history, t) : text
  }
  const atom = '0.00000001 GAS'
  return JSON.stringify({
    ...r, comparison, history, network: 'Neo N3 MainNet',
    units: { neo: '1 NEO', gas: atom, pending: atom, neoDelta: '1 NEO', gasDelta: atom, remainder: atom },
    sources: Object.fromEntries(r.rows.map(row => [row.node, endpoints[row.node]])),
  }, null, 2)
}

export async function run(args, fetchImpl = globalThis.fetch) {
  let flags
  try {
    flags = parse(args)
  } catch {
    return { code: 2, stderr: usageError(args) }
  }
  const t = languages[flags.lang]
  if (flags.help) return { code: 0, stdout: help(flags.lang, t) }
  try {
    validateOptions(flags)
    if (flags.tx !== undefined) {
      const r = await checkReceipt(flags.address, flags.tx, { fetchImpl })
      return { code: r.status === 'received' ? 0 : 1, stdout: receipt(r, flags, t) }
    }
    const input = localAmounts(flags)
    const before = flags.compare ? await earlierFile(flags.compare, flags.address) : undefined
    const r = flags.demo ? await replay(sample) : await check(flags.address, { node: flags.node, fetchImpl })
    const after = before || flags.save ? makeSnapshot(r) : undefined
    const history = before ? { before, after, delta: compareSnapshots(before, after) } : undefined
    if (flags.save) await saveFile(flags.save, after)
    const problem = r.pendingConflict || r.neo == null || r.gas == null ||
      r.aliasConflict || r.changing || r.vote.status === 'voteConflict'
    return { code: problem ? 1 : 0, stdout: render(r, flags, t, input, history) }
  } catch (error) {
    const invalid = ['invalidAddress', 'evmAddress', 'legacyAddress', 'invalidAmount', 'needFee',
      'invalidOptions', 'invalidTx', 'invalidSnapshot', 'snapshotMismatch', 'snapshotOrder', 'snapshotDemo']
    if (error.message === 'snapshotWrite') return { code: 1, stderr: t.snapshotWrite }
    if (invalid.includes(error.message)) return { code: 2, stderr: t[error.message] }
    return { code: 1, stderr: t.badReply }
  }
}

if (import.meta.main) {
  const { code, stdout, stderr } = await run(process.argv.slice(2))
  if (stdout) console.log(stdout)
  if (stderr) console.error(stderr)
  process.exitCode = code
}
