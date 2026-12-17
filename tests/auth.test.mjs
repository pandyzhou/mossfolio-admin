import '../scripts/ci-only.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Hono } from 'hono'
import { makeAccount, registerAdmin } from '../server/auth.mjs'
import { protect } from '../server/http.mjs'

test('HTTPS login uses a host-only session, checks origin, and expires after 12 hours', async () => {
  const username = 'ci'
  const password = randomBytes(24).toString('hex')
  const account = await makeAccount(username, password)
  const app = new Hono()
  let now = Date.now()
  const origin = 'https://studio.example.invalid'
  protect(app, origin, {}, account)
  registerAdmin(app, account, origin, () => now)
  const headers = { host: new URL(origin).host, origin, 'X-Mossfolio': '1', 'Content-Type': 'application/json' }
  const login = (extra, value = password) => app.request('/api/auth/login', {
    method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify({ username, password: value }),
  })
  assert.equal((await login({ origin: 'https://other.invalid' })).status, 403)
  assert.equal((await login({ 'X-Mossfolio': '' })).status, 403)
  assert.equal((await login({}, 'incorrect')).status, 401)
  const ok = await login({})
  assert.equal(ok.status, 200)
  const cookie = ok.headers.get('set-cookie')
  assert.match(cookie, /^__Host-mossfolio=/)
  for (const key of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/']) assert.ok(cookie.includes(key))
  assert.ok(!cookie.includes('Domain='))
  const read = () => app.request('/api/user/info', { headers: { ...headers, cookie: cookie.split(';')[0] } })
  assert.equal((await read()).status, 200)
  now += 12 * 3600 * 1000
  assert.equal((await read()).status, 401)
})
