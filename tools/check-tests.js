// Run a few deliberate mistakes against offline tests, one at a time.
// The child process substitutes a single expression in memory. No file is patched.
import { spawnSync } from 'node:child_process'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

const cases = [
  ['Ignore node disagreement', 'receipt', 'lib/receipt.js', 'JSON.stringify(a) !== JSON.stringify(b)', 'false'],
  ['Accept zero confirmations', 'receipt', 'lib/receipt.js', 'tx.confirmations > 0', 'tx.confirmations >= 0'],
  ['Count a namesake as GAS', 'receipt', 'lib/receipt.js', 'contract !== GAS && contract !== NEO',
    'contract !== GAS && contract !== NEO && !gasNamesakes.has(contract)'],
  ['Count transfers to other recipients', 'captures', 'lib/receipt.js', 'else if (to === hash) {', 'else if (to) {'],
  ['Count minted GAS as a payment', 'captures', 'lib/receipt.js', 'to === hash && !from', 'false'],
  ['Hide the missing GAS warning', 'commands', 'lib/presentation.js', 'warnings.push(t.txNoGas)', 'void 0'],
  ['Reverse the balance change', 'snapshot', 'lib/snapshot.js',
    'BigInt(after[key]) - BigInt(before[key])', 'BigInt(before[key]) - BigInt(after[key])'],
  ['Report an unknown change as zero', 'snapshot', 'lib/snapshot.js', '? null :', "? '0' :"],
  ['Compare different accounts', 'snapshot', 'lib/snapshot.js', 'before.address !== after.address', 'false'],
  ['Check a malformed transaction ID before a Legacy address', 'commands', 'lib/receipt.js',
    'const account = await parseAddress(address)', "const account = hash256(txid?.trim()) ? await parseAddress(address) : null"],
  ['Drop the registration deadline in Spanish', 'commands', 'locales/es.js', '2026-07-08', '2026-07-09'],
  ['Always show English help', 'help', 'lib/help.js', 'const h = copy[lang]', 'const h = copy.en']
]

if (import.meta.main) {
  const cwd = fileURLToPath(new URL('../', import.meta.url))
  const tests = [...new Set(cases.map(([, suite]) => 'test/' + suite + '.test.js'))]
  const options = ['--test', '--test-concurrency=1', '--test-reporter=tap']
  const baseline = spawnSync(process.execPath, [...options, ...tests], { cwd, encoding: 'utf8' })
  if (baseline.status !== 0) throw Error('Original tests failed. Run the unmodified suite first.')
  for (const [i, [label, suite]] of cases.entries()) {
    const result = spawnSync(process.execPath, [
      '--import', './tools/check-tests.js', ...options, 'test/' + suite + '.test.js'
    ], { cwd, encoding: 'utf8', env: { ...process.env, TALLYSPAR_CASE: String(i) } })
    if (result.status !== 1 || !result.stdout.includes('ERR_ASSERTION')) {
      throw Error('Expected an assertion failure for “' + label + '”\n' + result.stdout + result.stderr)
    }
    console.log(label + ' → ' + result.stdout.match(/^not ok .+/m)[0])
  }
} else if (Object.hasOwn(process.env, 'TALLYSPAR_CASE')) {
  const [, , path, find, replacement] = cases[Number(process.env.TALLYSPAR_CASE)]
  const target = new URL('../' + path, import.meta.url).href
  registerHooks({
    load(url, context, next) {
      const original = next(url, context)
      if (url !== target) return original
      const text = original.source.toString()
      if (text.split(find).length !== 2) throw Error('Expected one match in ' + path)
      return { ...original, source: text.replace(find, replacement) }
    }
  })
}
