import example from '../lib/example.js'
import { GAS } from '../lib/decode.js'

const frame = document.querySelector('iframe')
const win = frame.contentWindow
const get = id => win.document.getElementById(id)
const status = document.querySelector('#status')
const pause = () => new Promise(resolve => setTimeout(resolve, 20))

function assert(condition, message) {
  if (!condition) throw Error(message)
}
function record(message) {
  const item = document.createElement('li')
  item.textContent = message
  document.querySelector('ol').append(item)
}
async function until(predicate) {
  for (let i = 0; i < 150; i++) {
    if (predicate()) return
    await pause()
  }
  throw Error('Timed out waiting for the page')
}
function change(id, value) {
  get(id).value = value
  get(id).dispatchEvent(new win.Event('change'))
}
function submit(address = example.address) {
  get('address').value = address
  get('address').dispatchEvent(new win.Event('input'))
  get('submit').click()
}

function layout() {
  const doc = win.document
  assert(doc.documentElement.scrollWidth <= win.innerWidth, 'Horizontal overflow')
  for (const e of doc.querySelectorAll('body *')) {
    const bounds = e.getBoundingClientRect()
    assert(bounds.left >= -0.1 && bounds.right <= win.innerWidth + 0.1, 'Out of view · ' + (e.id || e.tagName))
  }
  const ids = [...doc.querySelectorAll('[id]')].map(el => el.id)
  assert(new Set(ids).size === ids.length, 'Duplicate ID')
  for (const e of doc.querySelectorAll('input,select')) assert(e.labels?.length, 'Missing label · ' + e.id)
  for (const attr of ['aria-labelledby', 'aria-describedby']) {
    for (const e of doc.querySelectorAll('[' + attr + ']')) {
      for (const id of e.getAttribute(attr).split(' ')) assert(get(id), 'Missing reference · ' + id)
    }
  }
  assert(!doc.body.innerText.includes('undefined'), 'Missing translation')
}

function calc(id) {
  get(id).querySelector('button').click()
  return get(id).querySelector('output')
}
function exercise() {
  const sections = win.document.querySelectorAll('details')
  for (const d of sections) d.open = false
  layout()
  for (const d of sections) d.open = true
  get('walletNeo').value = '456'
  get('walletGas').value = '0'
  const diff = calc('compare').textContent
  assert(diff.includes('-1') && diff.includes('0.87453844'), 'Wallet difference')
  get('fee').value = '0.00000001'
  get('send').value = '0.8'
  get('reserve').value = '0.07453844'
  assert(calc('fees').textContent.includes('0.00000001'), 'One-atom shortfall')
  get('fee').value = '0.000000001'
  assert(calc('fees').classList.contains('warning'), 'Ninth decimal place')
  get('walletGas').value = '9'.repeat(60)
  calc('compare')
  layout()
  assert(!get('support').innerText.includes(example.address), 'Address in support text')
}

async function matrix() {
  for (const width of [320, 360, 390, 460, 480, 768, 811, 900, 1024, 1280, 1440]) {
    frame.width = width
    await until(() => win.innerWidth === width)
    for (const language of ['en', 'zh', 'ja', 'es']) {
      change('lang', language)
      exercise()
      get('theme').click()
      exercise()
    }
    record(width + ' px · four languages, two themes')
  }
}

async function simulatedNodes() {
  change('lang', 'en')
  frame.width = 320
  let mode = 'normal'
  let hits = 0
  // Only the isolated frame gets this transport. No calls are forwarded.
  win.fetch = async (url, { body }) => {
    const { id, method, params } = JSON.parse(body)
    hits++
    if (mode === 'down') throw Error('offline')
    if (mode === 'slow') return new Promise(() => {})
    const key = {
      getversion: 'version', getblockcount: 'tip', getcommittee: 'committee',
      getnep17balances: 'index', getunclaimedgas: 'pending',
      invokefunction: params[1] === 'getAccountState' ? 'state' : params[0] === GAS ? 'gas' : 'neo'
    }[method]
    const source = { ...example, tip: 17000000, version: { protocol: { network: 860833102, addressversion: 53 } } }
    const result = JSON.parse(JSON.stringify(source[key]))
    if (mode === 'split' && url.includes('nspcc') && key === 'gas') result.stack[0].value = '0'
    return new win.Response(JSON.stringify({ jsonrpc: '2.0', id, result }))
  }
  const ready = () => until(() => !get('output').hidden)
  for (const bad of ['wrong', example.address.slice(0, -1) + 'c', 'ANeo2toNeo3MigrationAddressxwPB2Hz']) {
    submit(bad)
    await until(() => get('address').getAttribute('aria-invalid') === 'true')
    assert(!hits && get('output').hidden, 'Invalid input sent or old reading retained')
  }
  submit()
  await ready()
  assert(hits === 18 && get('record').innerText.includes('0.87453844'), 'Two-node check')
  assert(win.document.activeElement === get('sheet-title'), 'Result focus')
  change('node', 'coz')
  assert(get('output').hidden, 'Stale report')
  submit()
  await ready()
  assert(hits === 27, 'Single-node check')
  mode = 'split'
  change('node', 'auto')
  submit()
  await ready()
  assert(hits === 54 && !get('fees') && win.document.querySelectorAll('.metric dd')[1].innerText === 'Unknown', 'Split balances')
  mode = 'down'
  submit()
  await ready()
  assert(hits === 57 && !get('compare') && !get('fees'), 'Outage')
  assert([...win.document.querySelectorAll('.metric dd')].every(e => e.innerText === 'Unknown'), 'Outage shown as zero')
  mode = 'slow'
  submit()
  await until(() => hits > 57)
  get('cancel').click()
  assert(get('output').hidden && get('notice').innerText === 'Check cancelled', 'Cancellation')
  get('demo').click()
  await ready()
  assert(get('output').classList.contains('saved'), 'Restore example')
  get('clear').click()
  assert(win.document.activeElement === get('address') && !get('record').innerHTML, 'Clear and focus')
  frame.remove()
  record('Local input checks, node selection, disagreement, outage, cancellation and reset')
}

try {
  await until(() => get('output') && !get('output').hidden)
  await matrix()
  await simulatedNodes()
  status.textContent = 'Passed · 88 layouts and simulated RPC checks'
} catch (error) {
  status.textContent = 'Failed · ' + frame.width + ' px · ' + error.message
}
