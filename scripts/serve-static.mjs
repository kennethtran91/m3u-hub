#!/usr/bin/env node
// Zero-dependency static file server for the m3u-hub build (dist/).
// Binds loopback only: the public/HTTPS side is a tunnel or reverse proxy in front.
//
//   node scripts/serve-static.mjs            # 127.0.0.1:8090
//   PORT=9000 ROOT=dist node scripts/serve-static.mjs
//
// Why not `vite preview` or `npm run preview` in a service: those pull the whole
// dev toolchain into the unit and re-resolve node_modules on every start.
import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'

const ROOT = resolve(process.env.ROOT ?? 'dist')
const PORT = Number(process.env.PORT ?? 8090)
const HOST = process.env.HOST ?? '127.0.0.1'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  // The VLC installer must download, never render.
  '.cmd': 'application/octet-stream',
  '.bat': 'application/octet-stream',
  '.ps1': 'application/octet-stream',
  '.m3u': 'audio/x-mpegurl',
  '.zip': 'application/zip',
}

function safeJoin(root, urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0])
  const target = join(root, normalize(decoded))
  // Refuse anything that escapes ROOT via ../ or an absolute path.
  return target === root || target.startsWith(root + sep) ? target : null
}

async function resolveFile(root, urlPath) {
  const target = safeJoin(root, urlPath)
  if (!target) return null
  try {
    const info = await stat(target)
    if (info.isDirectory()) {
      const index = join(target, 'index.html')
      return (await stat(index)).isFile() ? index : null
    }
    return info.isFile() ? target : null
  } catch {
    return null
  }
}

const server = createServer(async (req, res) => {
  const started = Date.now()
  const urlPath = req.url ?? '/'
  const method = req.method ?? 'GET'

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('405 Method Not Allowed\n')
  }

  const file = await resolveFile(ROOT, urlPath)
  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('404 Not Found\n')
  }

  const info = await stat(file)
  const ext = extname(file).toLowerCase()
  const headers = {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': String(info.size),
    // Assets are content-hashed by Vite; index.html must always revalidate.
    'Cache-Control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=604800',
    'X-Content-Type-Options': 'nosniff',
  }
  res.writeHead(200, headers)
  if (method === 'HEAD') return res.end()
  createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res)
    .on('finish', () => {
      if (process.env.LOG_REQUESTS !== '0') {
        console.log(`${method} ${urlPath} ${res.statusCode} ${info.size}b ${Date.now() - started}ms`)
      }
    })
})

server.listen(PORT, HOST, () => {
  console.log(`m3u-hub static server: http://${HOST}:${PORT} (root ${ROOT})`)
})
