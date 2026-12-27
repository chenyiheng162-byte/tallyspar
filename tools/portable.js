// Optional single-file copy. Keep the source modules intact, including
// lexical scope, by resolving their relative imports to embedded ES modules.
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const encoded = text => Buffer.from(text).toString('base64')
const hash = text => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'"

function embed(path) {
  return read(path).replace(/from '([.][^']+[.]js)'/g, (_, relative) => {
    const target = posix.join(posix.dirname(path), relative)
    return "from 'data:text/javascript;base64," + encoded(embed(target)) + "'"
  })
}

const app = embed('app.js')
const css = read('style.css')
const mark = 'data:image/svg+xml;base64,' + encoded(read('mark.svg'))
export const page = read('index.html')
  .replace("default-src 'self'", "default-src 'none'; script-src data: " + hash(app) + "; style-src " + hash(css))
  .replaceAll('mark.svg', mark)
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + '</style>')
  .replace('<script type="module" src="app.js"></script>', () => '<script type="module">' + app + '</script>')
  .replace('<a href="https://github.com/chenyiheng162-byte/tallyspar#readme" data-t="help"></a> · ', 'Tallyspar · ')

if (import.meta.main) process.stdout.write(page)
