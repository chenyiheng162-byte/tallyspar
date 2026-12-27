import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../cli.js'
import en from '../locales/en.js'
import zh from '../locales/zh.js'
import ja from '../locales/ja.js'
import es from '../locales/es.js'

const languages = { en, zh, ja, es }

test('offline help in each language covers payment, file restrictions, privacy and exit codes', async () => {
  let calls = 0
  const offline = args => run(args, () => { calls++ })
  const exit = { en: 'Exit 0', zh: '退出码 0', ja: '終了コード 0', es: 'Código de salida 0' }
  for (const [lang, t] of Object.entries(languages)) {
    const result = await offline(['--lang', lang, '--help'])
    assert.equal(result.code, 0)
    assert.deepEqual(await offline(['-h', '--lang=' + lang]), result)
    if (lang === 'en') assert.deepEqual(await offline(['--help']), result)
    const { stdout } = result
    for (const item of [t.protect, t.receiptMode, t.txHint, t.txPrivacy, t.txNote, t.fileHint, exit[lang],
      '0x', '64', 'COZ', 'NSPCC', 'IP', '--node auto|coz|nspcc|ngd', '--lang en|zh|ja|es',
      '--wallet-neo', '--wallet-gas', '--json', '--help', '--send', '--reserve']) {
      assert.ok(stdout.includes(item), item)
    }
    assert.match(stdout, /node cli\.js \S+ --tx \S+/)
    assert.match(stdout, /node cli\.js \S+ \[--save NEW\] \[--compare OLD\]/)
    assert.match(stdout, /--demo .*--save .*--compare/)
    assert.match(stdout, /--summary .*--save .*--compare/)
    assert.match(stdout, /--send N .*--fee/)
    assert.match(stdout, /--reserve N .*--fee/)
    assert.doesNotMatch(stdout, /undefined|null/)
  }
  assert.equal(calls, 0)
})

test('syntax errors use the requested language without echoing the invalid arguments', async () => {
  let calls = 0
  for (const [lang, t] of Object.entries(languages)) {
    for (const args of [
      ['--lang', lang, '--PRIVATE'],
      ['--PRIVATE', '--lang=' + lang],
      ['--lang', lang, '--tx'],
      ['--lang=' + lang, '--node', 'PRIVATE', '--demo'],
      ['PRIVATE', 'PRIVATE', '--lang', lang],
      ['--lang', lang, '--demo', '--demo'],
    ]) {
      assert.deepEqual(await run(args, () => { calls++ }), { code: 2, stderr: t.invalidOptions })
    }
  }
  for (const args of [
    ['--lang=__proto__'], ['--lang', 'constructor'], ['--lang=es', '--lang=zh'],
    ['--PRIVATE', '--', '--lang=zh'], ['--PRIVATE', '--langish=es'],
  ]) {
    assert.deepEqual(await run(args, () => { calls++ }), { code: 2, stderr: en.invalidOptions })
  }
  assert.equal(calls, 0)
})
