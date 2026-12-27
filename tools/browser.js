import example from '../lib/example.js'
import { GAS } from '../lib/decode.js'
import en from '../locales/en.js'
import zh from '../locales/zh.js'
import ja from '../locales/ja.js'
import es from '../locales/es.js'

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
function type(id, value) {
  get(id).value = value
  get(id).dispatchEvent(new win.Event('input', { bubbles: true }))
}
function submit(address = example.address) {
  type('address', address)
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
  for (const e of doc.querySelectorAll('button,summary')) {
    assert(e.textContent.trim() || e.getAttribute('aria-label'), 'Unnamed control · ' + e.id)
  }
  for (const attr of ['aria-labelledby', 'aria-describedby']) {
    for (const e of doc.querySelectorAll('[' + attr + ']')) {
      if (e.closest('[hidden]')) continue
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
  assert(get('output').classList.contains('saved') && !get('history'), 'Restore example')
  get('clear').click()
  assert(win.document.activeElement === get('address') && !get('record').innerHTML, 'Clear and focus')
  mode = 'normal'
  record('Local input checks, node selection, disagreement, outage, cancellation and reset')
}

// Only the iframe's transport and download controls are replaced.
function simulate(answer) {
  const calls = []
  win.fetch = async (url, { body }) => {
    const { id, method, params } = JSON.parse(body)
    calls.push({ url, method, params })
    const result = answer(method, url)
    return new win.Response(JSON.stringify({ jsonrpc: '2.0', id, result }))
  }
  return calls
}
async function slip() {
  await until(() => !get('output').hidden)
  assert(win.document.activeElement === get('sheet-title'), 'New result focus')
  for (const d of win.document.querySelectorAll('details')) d.open = true
  layout()
  return get('record').innerText
}

async function snapshot(t) {
  submit()
  await slip()
  const calls = simulate(() => null)
  let file, download
  win.URL.createObjectURL = blob => { file = blob; return 'blob:local' }
  win.HTMLAnchorElement.prototype.click = function () { download = this.download }
  get('saveSnapshot').click()
  await until(() => file && download)
  const saved = JSON.parse(await file.text())
  assert(saved.address === example.address && saved.gas === '87453844' && !saved.rows, 'Saved file')
  assert(get('changes').matches('[role=status],[aria-live],output'), 'Comparison announcements')
  function choose(contents, read) {
    const transfer = new win.DataTransfer()
    transfer.items.add(new win.File([contents], 'earlier.json', { type: 'application/json' }))
    const input = get('oldSnapshot')
    input.files = transfer.files
    if (read) input.files[0].text = read
    input.dispatchEvent(new win.Event('change', { bubbles: true }))
  }
  async function load(contents, expected) {
    choose(contents)
    await until(() => get('changes').innerText.includes(expected))
    layout()
  }
  const before = { ...saved, at: '2021-01-01T00:00:00.000Z', gas: '87453845', pending: null }
  await load(JSON.stringify(before), '-0.00000001')
  assert(get('changes').innerText.includes(t.unknown), 'Missing old value treated as zero')
  const original = get('lang').value
  change('lang', original === 'en' ? 'ja' : 'en')
  assert(get('changes').innerText.includes('-0.00000001'), 'Lost comparison on language change')
  change('lang', original)
  let release
  choose('{}', () => new Promise(resolve => { release = resolve }))
  await load('{', t.invalidSnapshot)
  release(JSON.stringify(before))
  await pause()
  assert(get('changes').innerText.includes(t.invalidSnapshot) &&
    !get('changes').innerText.includes('-0.00000001'), 'Stale comparison')
  await load(JSON.stringify({ ...before, address: 'NWf1NLqnUEe55eq4TW3V1DwUhhhzJfrDTe' }), t.snapshotMismatch)
  await load(JSON.stringify(saved), t.snapshotOrder)
  let opened = false
  choose(' '.repeat(4097), () => { opened = true })
  assert(!opened && get('changes').innerText.includes(t.invalidSnapshot), 'Read oversized file')
  assert(!calls.length, 'File action contacted a node')
}

async function receipt(t) {
  change('mode', 'receipt')
  assert(get('output').hidden && get('address').value === example.address, 'Receipt mode reset')
  const txid = '0x' + 'a'.repeat(64)
  const alias = '0x53186ae99546421509079d44a5383ed26e3bca44'
  // The demo balanceOf script starts with a 20-byte account argument.
  const to = btoa(atob(example.gas.script).slice(2, 22))
  function transfer(contract) {
    return { contract, eventname: 'Transfer', state: { type: 'Array', value: [
      { type: 'ByteString', value: '9JKxZqLQ3F9BZ6xyxuqi4Bs7UFI=' },
      { type: 'ByteString', value: to }, { type: 'Integer', value: '123456789' }
    ] } }
  }
  let split = false
  const calls = simulate((method, url) => {
    if (method === 'getversion') return { protocol: { network: 860833102, addressversion: 53 } }
    if (method === 'getrawtransaction') {
      return { hash: txid, blockhash: '0x' + 'b'.repeat(64), confirmations: 2, vmstate: 'HALT' }
    }
    if (method === 'getapplicationlog') {
      const notifications = split && url.includes('nspcc') ? [] : [transfer(GAS), transfer(alias)]
      return { txid, executions: [{ trigger: 'Application', vmstate: 'HALT', notifications }] }
    }
  })
  type('txid', txid.slice(0, -1))
  get('submit').click()
  await until(() => get('txid').getAttribute('aria-invalid') === 'true')
  assert(win.document.activeElement === get('txid'), 'Invalid transaction focus')
  assert(!calls.length && get('notice').innerText.includes(t.invalidTx), 'Invalid transaction sent')
  type('txid', txid)
  get('submit').click()
  const text = await slip()
  assert(text.includes(t.txReceived) && text.includes('1.23456789'), 'Native payment')
  assert(text.includes(t.txAlias) && text.includes(alias) && !get('history'), 'Same-symbol token')
  assert(calls.length === 6 && calls.every(c => c.params.every(p => p === txid || p === 1)), 'Recipient sent')
  split = true
  get('submit').click()
  const unknown = await slip()
  assert(unknown.includes(t.txUnknown) && !unknown.includes('1.23456789'), 'Conflicting logs')
  change('mode', 'balance')
  assert(get('output').hidden, 'Stale receipt')
}

async function legacy(lang) {
  const address = 'ANeo2toNeo3MigrationAddressxwPB2Hz'
  const calls = simulate(() => null)
  const links = ['https://neo.org/blog/details/4320', 'https://x.com/ngd_neo/status/2062776789496463787']
  const notice = get('notice')
  function guidance() {
    const anchors = [...notice.querySelectorAll('a')]
    assert(links.every(url => anchors.some(a => a.href === url && a.innerText.trim() && a.tabIndex >= 0)),
      'Missing Legacy source')
    assert(['2025-10-31', '2026-07-08', '2026-12-27'].every(date => notice.innerText.includes(date)),
      'Missing Legacy dates')
    assert(get('output').hidden && notice.matches('[role=status],[aria-live]'), 'Legacy announcement')
    layout()
  }
  type('address', address)
  get('clear').click()
  await pause()
  assert(!notice.innerText && !calls.length, 'Stale guidance after clearing the address')
  type('address', address)
  await until(() => notice.querySelector('a'))
  guidance()
  assert(!calls.length, 'Pasting a Legacy address sent a request')
  change('mode', 'receipt')
  type('txid', '0x')
  guidance()
  get('submit').click()
  await until(() => win.document.activeElement === get('address') && notice.querySelector('a'))
  guidance()
  change('mode', 'balance')
  get('submit').click()
  await until(() => get('address').getAttribute('aria-invalid') === 'true')
  assert(win.document.activeElement === get('address'), 'Legacy focus')
  guidance()
  const original = notice.innerText
  change('lang', lang === 'en' ? 'zh' : 'en')
  guidance()
  assert(notice.innerText !== original, 'Legacy language switch')
  change('lang', lang)
  submit(address.slice(0, -1) + 'y')
  await until(() => get('address').getAttribute('aria-invalid') === 'true')
  assert(!calls.length && !notice.querySelector('a') && !notice.innerText.includes('2025-10-31'),
    'Invalid checksum got Legacy advice or input left the page')
  layout()
}

async function mobileFlows() {
  const balances = win.fetch
  for (const [lang, t] of Object.entries({ en, zh, ja, es })) {
    change('lang', lang)
    for (let i = 0; i < 2; i++) {
      win.fetch = balances
      await snapshot(t)
      await receipt(t)
      await legacy(lang)
      get('clear').click()
      assert(get('output').hidden && !get('record').textContent && !get('address').value &&
        !get('txid').value && win.document.activeElement === get('address'), 'Clear all inputs and results')
      get('theme').click()
    }
    record('320 px · ' + lang + ' · local files, receipt and Legacy · two themes')
  }
}

try {
  await until(() => get('output') && !get('output').hidden)
  await matrix()
  await simulatedNodes()
  await mobileFlows()
  frame.remove()
  status.textContent = 'Passed · 88 example layouts and 8 mobile file, receipt and Legacy runs with simulated nodes'
} catch (error) {
  status.textContent = 'Failed · ' + frame.width + ' px · ' + error.message
}
