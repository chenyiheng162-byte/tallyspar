import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { preview } from '../tools/serve.js'
import { page } from '../tools/portable.js'
import { endpoints } from '../lib/check.js'

async function get(url) {
  const response = {
    writeHead(code, headers) {
      this.code = code
      this.type = headers?.['Content-Type']
      return this
    },
    end(body) { this.text = body?.toString() }
  }
  await preview({ url }, response)
  return response
}

test('the loopback preview resolves the site, its module graph and browser checks', async () => {
  const queue = new Set(['/', '/tools/browser.html', '/proof/mainnet.json', '/proof/README.md'])
  for (const url of queue) {
    const { code, type, text } = await get(url)
    assert.equal(code, 200, url)
    if (url.endsWith('.js')) assert.match(type, /javascript/)
    if (!/javascript|html/.test(type)) continue
    for (const [, ref] of text.matchAll(/(?:src="|href="|^import .+ from ')([^'"]+)/gm)) {
      const target = new URL(ref, 'http://localhost' + url)
      if (target.host === 'localhost') queue.add(target.pathname)
    }
  }
  for (const file of ['/lib/check.js', '/locales/ja.js', '/mark.svg', '/tools/browser.js']) assert.ok(queue.has(file))
  for (const path of ['/.git/config', '/proof/../cli.js', '/unavailable', '/test/cli.test.js']) {
    assert.equal((await get(path)).code, 404)
  }
})

test('the portable copy includes scripts, styles and images, with exact CSP hashes', () => {
  assert.doesNotMatch(page, /(?:src|href)="(?!data:)/)
  const csp = page.match(/Content-Security-Policy" content="([^"]+)"/)[1]
  for (const endpoint of Object.values(endpoints)) assert.ok(csp.includes(new URL(endpoint).origin))
  for (const tag of ['style', 'script']) {
    const text = page.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]+?)</' + tag + '>'))[1]
    const hash = createHash('sha256').update(text).digest('base64')
    assert.ok(csp.includes("'sha256-" + hash + "'"))
  }
  assert.match(page, /from 'data:text\/javascript;base64,/)
  assert.doesNotMatch(page, /from '[.]/)
})
