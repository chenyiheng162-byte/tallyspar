// Loopback preview of the same files served by GitHub Pages.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png', md: 'text/plain', svg: 'image/svg+xml' }
const port = Number(process.argv[2] ?? 4173)
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0].replace(/^\/$/, '/index.html')
  if (!/^\/(index\.html|app\.js|style\.css|mark\.svg|README\.md|proof\/.*\.png|(?:locales|lib)\/[\w-]+\.js)$/.test(path) || path.includes('..')) {
    res.writeHead(404).end()
    return
  }
  try {
    const body = await readFile(new URL('..' + path, import.meta.url))
    res.writeHead(200, { 'Content-Type': types[path.split('.').at(-1)] + '; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(body)
  } catch { res.writeHead(404).end() }
})
server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port))
