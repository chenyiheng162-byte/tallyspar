#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { check, endpoints, replay, summary } from './lib/check.js'
import { compare, format, units } from './lib/amount.js'
import sample from './lib/example.js'
import en from './locales/en.js'
import zh from './locales/zh.js'
import ja from './locales/ja.js'
import es from './locales/es.js'

const help = `Tallyspar · Check native NEO and GAS on Neo N3 MainNet
  node cli.js ADDRESS [options]
  node cli.js --demo [options]

Use a public N3 address only. Never enter keys or recovery phrases.
Nodes see your address and IP. Your shell may keep command history.

  --demo                     Replay a saved MainNet example offline.
  --node auto|coz|nspcc|ngd  Auto checks COZ and NSPCC, then NGD if needed.
  --lang en|zh|ja|es         Choose the report language. Default is English.
  --wallet-neo N             Compare whole NEO shown in your wallet.
  --wallet-gas N             Compare GAS shown in your wallet.
  --fee N                    Check a quoted total fee in GAS.
  --send N                   Include GAS to send. Requires --fee.
  --reserve N                Set GAS aside. Requires --fee.
  --json                     Write JSON with integer strings and units.
  --summary                  Print only a redacted support summary.
  --help, -h                 Show this help.

Amounts stay local. Use a decimal point and up to eight places for GAS.
Exit 0 for both balances, 1 for missing balances or conflicts, 2 for bad input.`

const languages = { en, zh, ja, es }
const amounts = {
  'wallet-neo': 'walletNeo', 'wallet-gas': 'walletGas',
  fee: 'fee', send: 'send', reserve: 'reserve',
}
const options = {
  help: { type: 'boolean', short: 'h' }, demo: { type: 'boolean' },
  summary: { type: 'boolean' }, json: { type: 'boolean' },
  node: { type: 'string', default: 'auto' }, lang: { type: 'string', default: 'en' },
  ...Object.fromEntries(Object.keys(amounts).map(key => [key, { type: 'string' }])),
}

function parse(args) {
  const { values, positionals, tokens } = parseArgs({ args, options, allowPositionals: true, tokens: true })
  const names = tokens.filter(token => token.kind === 'option').map(token => token.name)
  if (new Set(names).size !== names.length ||
      !Object.hasOwn(languages, values.lang) ||
      (values.node !== 'auto' && !Object.hasOwn(endpoints, values.node)) ||
      (values.demo && values.node !== 'auto') ||
      (!values.help && positionals.length !== (values.demo ? 0 : 1))) {
    throw Error('usage')
  }
  return { ...values, address: positionals[0] }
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

function render(r, flags, t, input) {
  if (flags.summary) {
    const text = summary(r, t)
    return flags.json ? JSON.stringify({ summary: text }) : text
  }
  const comparison = compare(r, input)
  if (!flags.json) return report(r, t, input, comparison)
  const atom = '0.00000001 GAS'
  return JSON.stringify({
    ...r, comparison, network: 'Neo N3 MainNet',
    units: { neo: '1 NEO', gas: atom, pending: atom, neoDelta: '1 NEO', gasDelta: atom, remainder: atom },
    sources: Object.fromEntries(r.rows.map(row => [row.node, endpoints[row.node]])),
  }, null, 2)
}

export async function run(args, fetchImpl = globalThis.fetch) {
  let flags
  try {
    flags = parse(args)
  } catch {
    return { code: 2, stderr: 'Invalid arguments. Run node cli.js --help.' }
  }
  if (flags.help) return { code: 0, stdout: help }
  const t = languages[flags.lang]
  try {
    const input = localAmounts(flags)
    const r = flags.demo ? await replay(sample) : await check(flags.address, { node: flags.node, fetchImpl })
    const problem = r.pendingConflict || r.neo == null || r.gas == null || r.aliasConflict || r.changing || r.vote.status === 'voteConflict'
    return { code: problem ? 1 : 0, stdout: render(r, flags, t, input) }
  } catch (error) {
    const invalid = ['invalidAddress', 'evmAddress', 'legacyAddress', 'invalidAmount', 'needFee']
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
