import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { bodyLimit } from 'hono/body-limit'
import { getCookie, setCookie } from 'hono/cookie'

const derive = promisify(scrypt)
const cost = { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }
const usernameOK = name => typeof name === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(name)
const lifetime = 12 * 60 * 60
const homePath = '/dashboard/workspace'
const menu = [
  { name: 'Workspace', path: homePath, component: '/dashboard/workspace/index', meta: { title: '工作台', icon: 'lucide:layout-dashboard', affixTab: true } },
  { name: 'Works', path: '/works', component: '/gallery/works', meta: { title: '作品列表', icon: 'lucide:images', keepAlive: true } },
]

export async function makeAccount(username, password) {
  if (!usernameOK(username) || typeof password !== 'string' || password.trim().length < 12 || Buffer.byteLength(password) > 512) {
    throw Error('用户名限 1–64 位字母、数字、点、短横线和下划线，密码至少 12 个字符且不超过 512 字节')
  }
  const salt = randomBytes(16)
  const digest = await derive(password, salt, 64, cost)
  return { version: 1, username, salt: salt.toString('hex'), digest: digest.toString('hex') }
}

export async function readAccount(path) {
  const account = JSON.parse(await readFile(path, 'utf8'))
  if (account?.version !== 1 || !usernameOK(account.username) || typeof account.salt !== 'string' ||
    !/^[a-f0-9]{32}$/.test(account.salt) || typeof account.digest !== 'string' || !/^[a-f0-9]{128}$/.test(account.digest)) {
    throw Error('管理员配置无效')
  }
  return account
}

export function registerAdmin(app, account, origin, now = Date.now) {
  const secure = new URL(origin).protocol === 'https:'
  const name = secure ? '__Host-mossfolio' : 'mossfolio-local'
  const attrs = { httpOnly: true, secure, sameSite: 'Strict', path: '/' }
  const sessions = new Map()
  let attempts = []
  let verifying = false
  const success = (c, data) => c.json({ code: 0, data })
  const denied = c => c.json({ code: 401, error: '账号或密码错误' }, 401)

  app.post('/api/auth/login', bodyLimit({ maxSize: 4096 }), async c => {
    const body = await c.req.json().catch(() => null)
    if (!usernameOK(body?.username) || typeof body?.password !== 'string' || Buffer.byteLength(body.password) > 512) return denied(c)
    attempts = attempts.filter(time => time > now() - 60_000)
    if (verifying || attempts.length >= 8) {
      c.header('Retry-After', '60')
      return c.json({ code: 429, error: '登录尝试过多，请稍后再试' }, 429)
    }
    verifying = true
    attempts.push(now())
    try {
      const candidate = await derive(body.password, Buffer.from(account.salt, 'hex'), 64, cost)
      if (!timingSafeEqual(candidate, Buffer.from(account.digest, 'hex')) || body.username !== account.username) return denied(c)
      attempts = []
      sessions.delete(getCookie(c, name))
      for (const [key, expiry] of sessions) if (expiry <= now()) sessions.delete(key)
      if (sessions.size >= 16) sessions.delete(sessions.keys().next().value)
      const id = randomBytes(32).toString('hex')
      sessions.set(id, now() + lifetime * 1000)
      setCookie(c, name, id, { ...attrs, maxAge: lifetime })
      // Vben needs a truthy store marker. Only the HttpOnly cookie authorizes requests.
      return success(c, { accessToken: 'cookie-session' })
    } finally { verifying = false }
  })
  app.post('/api/auth/logout', c => {
    sessions.delete(getCookie(c, name))
    setCookie(c, name, '', { ...attrs, maxAge: 0 })
    return success(c, null)
  })
  app.use('/api/*', async (c, next) => {
    const id = getCookie(c, name)
    if ((sessions.get(id) ?? 0) <= now()) {
      sessions.delete(id)
      return c.json({ code: 401, error: '请登录' }, 401)
    }
    if (!['GET', 'HEAD'].includes(c.req.method)) return c.json({ code: 405, error: '图库为只读模式' }, 405)
    await next()
  })
  app.get('/api/user/info', c => success(c, {
    userId: '1', username: account.username, realName: account.username, roles: ['admin'],
    avatar: '/favicon.ico', desc: '图库管理员', homePath, token: '',
  }))
  app.get('/api/auth/codes', c => success(c, ['gallery:read']))
  app.get('/api/menu/all', c => success(c, menu))
}
