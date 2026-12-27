// Loopback preview of the same files served by GitHub Pages.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const types = { json: 'application/json', html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png', md: 'text/plain', svg: 'image/svg+xml' }
const files = new Set([
  '/index.html', '/app.js', '/style.css', '/mark.svg', '/README.md', '/LICENSE', 
  '/tools/browser.html', '/tools/browser.js', '/proof/tallyspar.png', '/proof/mobile.png',
  '/proof/README.md', '/proof/mainnet.json', '/proof/checks.json', '/proof/checks.md'
])
export async function preview(req, res) {
  const path = req.url.split('?')[0].replace(/^\/$/, '/index.html')
  if (!files.has(path) && !/^\/(?:locales|lib)\/[\w-]+\.js$/.test(path)) {
    res.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(new URL('..' + path, import.meta.url))
    res.writeHead(200, { 'Content-Type': (types[path.split('.').at(-1)] ?? 'text/plain') + '; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(body)
  } catch { res.writeHead(404).end() }
}

if (import.meta.main) {
  const port = Number(process.argv[2] ?? 4173)
  const server = createServer(preview)
  server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
}
