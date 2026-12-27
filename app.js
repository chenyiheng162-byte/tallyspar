import en from './locales/en.js'
import zh from './locales/zh.js'
import es from './locales/es.js'
import ja from './locales/ja.js'
import { check, endpoints, replay, summary } from './lib/check.js'
import { format, compare, units } from './lib/amount.js'
import { NEO, GAS } from './lib/decode.js'
import example from './lib/example.js'

const languages = { en, zh, es, ja }
const $ = id => document.getElementById(id)
let t = en, active = null, result = null, message = '', error = false
const address = $('address')
const source = $('node')

function el(tag, text, cls) {
  const e = document.createElement(tag)
  if (text != null) e.textContent = text
  if (cls) e.className = cls
  return e
}

function disclosure(title, id, cls) {
  const d = el('details', null, cls)
  d.append(el('summary', title))
  d.id = id
  return d
}

function notice(key = '', warning = false) {
  message = key
  error = warning
  $('notice').textContent = t[key] || ''
  $('notice').classList.toggle('warning', warning)
}

function localize() {
  const lang = $('lang').value
  t = languages[lang]
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang
  document.title = 'Tallyspar · ' + t.receipt
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t[e.dataset.t] })
  $('theme').title = t.theme
  $('print').title = t.print
  address.placeholder = t.placeholder
  $('title').textContent = t.title
  if (lang === 'en') {
    $('title').replaceChildren('Wallet looks ', el('em', 'empty?'))
  }
  notice(message, error)
  if (result) render(result, true)
}

function amount(raw, key) {
  return raw == null ? t.unknown : format(raw, key === 'neo' ? 0 : 8)
}

function metric(r, key) {
  const item = el('div', null, 'metric')
  const term = el('dt', t[key])
  const v = el('dd', amount(r[key], key))
  const checkText = el('small', t[r.checks[key]])
  if (r[key] == null) item.classList.add('warning')
  term.append(checkText)
  item.append(term, v)
  return item
}

function evidence(r) {
  const d = disclosure(t.evidence, 'evidence')
  d.append(el('p', t.methodNote, 'small'))
  for (const row of r.rows) {
    const section = el('section', null, 'reading')
    section.append(el('h3', endpoints[row.node]))
    if (row.excluded) section.append(el('p', t[row.excluded], 'warning'))
    if (row.start != null && row.end != null) {
      section.append(el('p', t.range + ' · ' + row.start + ' – ' + row.end, 'small'))
    }
    for (const [key, reason] of Object.entries(row.errors)) {
      section.append(el('p', t[key] + ' · ' + t[reason], 'warning'))
    }
    if (row.excluded) {
      d.append(section)
      continue
    }
    const list = el('dl')
    function entry(label, value) {
      const line = el('div', null, 'line')
      line.append(el('dt', label), el('dd', value))
      list.append(line)
    }
    for (const key of ['neo', 'gas']) {
      const asset = key.toUpperCase()
      entry(asset + ' · ' + t.contract, amount(row[key], key))
      entry(asset + ' · ' + t.index, !row.index ? t.unknown
        : row.index[key] == null ? t.noEntry : amount(row.index[key], key))
    }
    entry(t.pending, amount(row.pending, 'pending'))
    entry(t.state, row.state ? (row.state.balance ?? t.noEntry) : t.unknown)
    entry(t.committee, row.committee ? row.committee.length : t.unknown)
    if (row.state?.vote) {
      entry(t.vote, !row.committee ? t.unseatedUnknown
        : row.committee.includes(row.state.vote) ? t.seated : t.outside)
      section.append(el('div', t.candidate, 'small'), el('code', row.state.vote))
    }
    section.append(list)
    d.append(section)
  }
  d.append(el('h3', t.contract), el('code', 'NEO · ' + NEO), el('code', 'GAS · ' + GAS))
  return d
}

function calculator(r, isFee) {
  const key = isFee ? 'fees' : 'compare'
  const d = disclosure(t[key], key)
  const form = el('form')
  form.autocomplete = 'off'
  const fields = isFee ? ['fee', 'send', 'reserve'] : ['walletNeo', 'walletGas']
  if (r.saved) form.append(el('p', t.sampleTip, 'warning small'))
  const answer = el('output')
  answer.setAttribute('aria-live', 'polite')
  form.append(el('p', t[isFee ? 'feeHint' : 'compareHint'], 'small'))
  for (const id of fields) {
    const label = el('label', t[id])
    label.htmlFor = id
    const input = el('input')
    input.id = id
    if (id === 'fee') input.setAttribute('aria-required', 'true')
    input.inputMode = id === 'walletNeo' ? 'numeric' : 'decimal'
    input.autocomplete = 'off'
    input.spellcheck = false
    input.dir = 'ltr'
    if (id === 'reserve' || id === 'send') input.placeholder = '0'
    form.append(label, input)
  }
  const button = el('button', t.calculate, 'secondary')
  button.type = 'submit'
  form.append(button, answer)
  form.addEventListener('input', () => { answer.replaceChildren() })
  form.addEventListener('submit', event => {
    event.preventDefault()
    answer.replaceChildren()
    answer.className = ''
    const data = Object.fromEntries(fields.map(id => [id, $(id).value]))
    try {
      if (!Object.values(data).some(v => v.trim())) throw Error('fill')
      const c = compare(r, data)
      if (isFee) {
        const rest = c.remainder
        const short = rest != null && rest.startsWith('-')
        answer.classList.toggle('warning', short || rest == null)
        answer.textContent = (short ? t.short : t.left) + ' · ' + amount(short ? rest.slice(1) : rest, 'gas')
        if (rest === '0' && units(data.reserve.trim() || '0') === '0') {
          answer.append(el('div', t.noSpare, 'warning'))
        }
      } else {
        answer.append(el('div', t.difference))
        for (const [currency, diff, value] of [['NEO', c.neoDelta, data.walletNeo], ['GAS', c.gasDelta, data.walletGas]]) {
          if (!value.trim()) continue
          const delta = diff == null ? t.unknown : diff === '0' ? t.same
            : (diff.startsWith('-') ? '' : '+') + amount(diff, currency.toLowerCase())
          answer.append(el('div', currency + ' · ' + delta))
        }
      }
    } catch (issue) {
      answer.className = 'warning'
      answer.textContent = t[issue.message] || t.invalidAmount
    }
  })
  d.append(form)
  return d
}

function support(r) {
  const panel = disclosure(t.support, 'support')
  const copy = el('button', t.copy, 'secondary')
  const text = el('pre', summary(r, t))
  const msg = el('p', null, 'small')
  msg.setAttribute('role', 'status')
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text.textContent)
      msg.textContent = t.copied
    } catch {
      msg.textContent = t.copyFailed
    }
  }
  panel.append(el('p', t.safeNote, 'small'), text, copy, msg)
  return panel
}

function render(r, preserve = false) {
  const content = $('record')
  const opened = preserve ? [...content.querySelectorAll('details[open]')].map(e => e.id) : []
  const inputs = preserve ? [...content.querySelectorAll('input')].map(e => [e.id, e.value]) : []
  $('kind').textContent = r.saved ? t.offline : t.live
  $('output').classList.toggle('saved', r.saved)
  const meta = el('div', null, 'meta')
  meta.append(el('code', r.address), el('div', (r.saved ? t.saved : t.observed) +
    ' · ' + r.at.slice(0, 19).replace('T', ' ') + ' UTC'))
  const status = el('p', r.saved ? t.offlineNote : t[r.status], 'outcome')
  status.id = 'outcome'
  if (r.status !== 'found') status.classList.add('warning')
  content.replaceChildren(meta, status)
  if (r.degraded || r.changing || r.status === 'conflict' || r.aliasConflict || r.vote.status === 'voteConflict') {
    if (r.degraded) content.append(el('p', t.partialNode, 'warning small'))
    if (r.pendingConflict) content.append(el('p', t.pendingConflict, 'warning small'))
    if (r.changing) content.append(el('p', t.changing, 'small'))
    const again = el('button', t.reset, 'link')
    again.onclick = () => source.focus()
    content.append(again)
  }
  const money = el('dl', null, 'money')
  for (const key of ['neo', 'gas', 'pending']) money.append(metric(r, key))
  content.append(money, el('p', t.feeNote, 'small fee-note'))
  const vote = el('p', null, 'vote')
  vote.append(el('strong', r.saved ? t.savedVote : t.vote), ' · ' + t[r.vote.status])
  if (r.vote.status === 'voteConflict') vote.classList.add('warning')
  content.append(vote)
  if (r.aliases.length) {
    const other = disclosure(t.aliases + ' (' + r.aliases.length + ')', 'aliases', 'aliases')
    other.append(el('p', t.aliasNote, 'small'))
    for (const a of r.aliases) other.append(el('code', a.symbol + ' · ' + a.hash))
    content.append(other)
  }
  if (r.aliasConflict) content.append(el('p', t.aliasConflict, 'warning small'))
  if (r.neo != null || r.gas != null) content.append(calculator(r, false))
  if (r.gas != null) content.append(calculator(r, true))
  content.append(evidence(r), support(r))
  if (r.saved) content.append(el('p', t.sampleTip, 'sample-tip small'))
  for (const id of opened) if ($(id)) $(id).open = true
  for (const [id, value] of inputs) if ($(id)) $(id).value = value
  $('output').hidden = false
}

function busy(state) {
  $('submit').disabled = state
  $('demo').hidden = state
  $('cancel').hidden = !state
  $('output').setAttribute('aria-busy', String(state))
}

function reset() {
  active?.abort()
  active = null
  busy(false)
  result = null
  $('record').replaceChildren()
  $('output').hidden = true
  address.removeAttribute('aria-invalid')
  notice()
}

async function run(sample, focus = true) {
  reset()
  const operation = new AbortController()
  active = operation
  if (!sample) {
    busy(true)
    notice('loading')
  }
  try {
    const reading = sample ? await replay(example)
      : await check(address.value, { node: source.value, signal: operation.signal })
    if (active !== operation) return
    result = reading
    notice()
    render(reading)
    if (focus) $('sheet-title').focus()
  } catch (issue) {
    if (active !== operation) return
    const code = Object.hasOwn(t, issue.message) ? issue.message : 'badReply'
    notice(code, true)
    if (['invalidAddress', 'legacyAddress', 'evmAddress'].includes(code)) {
      address.setAttribute('aria-invalid', 'true')
      address.focus()
    }
  } finally {
    if (active === operation) {
      active = null
      busy(false)
    }
  }
}

for (const [node, url] of Object.entries(endpoints)) {
  source.add(new Option(node.toUpperCase() + ' · ' + new URL(url).hostname, node))
}

$('query').onsubmit = event => {
  event.preventDefault()
  if (!active) run(false)
}
$('clear').onclick = () => { reset(); address.value = ''; address.focus() }
$('cancel').onclick = () => { reset(); notice('cancelled'); address.focus() }
$('demo').onclick = () => { address.value = ''; run(true) }
address.oninput = reset
source.onchange = () => {
  $('automatic').hidden = source.value !== 'auto'
  if (source.value === 'auto') source.setAttribute('aria-describedby', 'automatic')
  else source.removeAttribute('aria-describedby')
  if (!result?.saved) {
    reset()
    if (address.value) notice('checkAgain')
  }
}
$('print').onclick = () => window.print()
$('lang').onchange = localize
$('theme').onclick = () => {
  const root = document.documentElement
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  root.dataset.theme = dark ? 'light' : 'dark'
}

// Fine ruled lines on the top of the paper slip.
for (let i = 0; i < 21; i++) {
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  p.setAttribute('d', 'M 0 ' + (100 + 3 * i) + ' C 76 ' + (64 - 6 * i) + ' 112 ' +
    (-72 + i * 11) + ' 260 ' + (14 + i * 4))
  $('waves').append(p)
}
localize()
run(true, false)
