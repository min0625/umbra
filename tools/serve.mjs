// A tiny static file server for trying the page locally: npm start
import { createReadStream, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.PORT ?? 8080)
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
}

createServer((request, response) => {
  // Only the pages and the two folders they load from.
  const { pathname } = new URL(request.url, 'http://localhost')
  const path = pathname === '/' ? '/index.html' : normalize(pathname)
  const type = TYPES[extname(path)]
  if (type && /^\/((index|moon)\.html|web\/[\w.-]+|src\/[\w./-]+)$/.test(path) &&
      statSync(join(root, path), { throwIfNoEntry: false })?.isFile()) {
    response.writeHead(200, { 'content-type': type })
    createReadStream(join(root, path)).pipe(response)
  } else {
    response.writeHead(404).end('Not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`))
