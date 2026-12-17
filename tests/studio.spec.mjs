import { test, expect } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { join } from 'node:path'
import { rm, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { fixture, git } from './fixture.mjs'

const url = 'http://127.0.0.1:18740'
const username = 'studio-ci'
const password = randomBytes(24).toString('hex')
const headers = { Origin: url, 'X-Mossfolio': '1' }
let child, env

test.beforeAll(async ({ request }) => {
  env = await fixture()
  const content = join(env.repo, 'content')
  const json = (path, value) => writeFile(join(content, path + '.json'), JSON.stringify(value))
  await json('models', [{ id: 'mist', name: '山雾' }])
  await json('artists', [{ id: 'ink', name: '青墨', trigger: 'ink' }])
  await json('loras', [{ id: 'rain', name: '细雨', model: 'mist' }])
  const works = []
  for (let i = 1; i <= 21; i++) {
    const id = String(i).padStart(2, '0')
    const file = `rain-${id}.png`
    await sharp({ create: { width: 96, height: 120, channels: 3, background: { r: 80, g: 90 + i * 5, b: 140 } } })
      .png().toFile(join(content, 'works', file))
    works.push({ file, title: `Rain ${id}`, model: 'mist', tags: i === 1 ? [] : ['山水'],
      artists: i === 1 ? ['ink'] : [], loras: i === 1 ? [{ id: 'rain' }] : [] })
  }
  await json('works/works', works)
  git(env.repo, 'add', 'content')
  git(env.repo, 'commit', '-m', 'CI gallery')
  git(env.repo, 'push', env.remote, 'main')
  const config = { ...process.env, DATA_DIR: env.root, REMOTE: env.remote, ADMIN_ACCOUNT_FILE: join(env.dir, 'account.json') }
  execFileSync(process.execPath, ['server/init-admin.mjs'], { env: config, input: `${username}\n${password}\n` })
  child = spawn(process.execPath, ['server/main.mjs'], { env: config, stdio: 'inherit' })
  await expect.poll(() => request.get(url + '/api/gallery').then(r => r.status()).catch(() => 0), { timeout: 15000 }).toBe(401)
})

test.afterAll(async () => {
  if (child && child.exitCode === null) { child.kill(); await once(child, 'exit') }
  if (env) await rm(env.dir, { recursive: true, force: true })
})

test('未授权时拒绝读取，登录后可查看但不能写入，退出后缩略图也受保护', async ({ request }) => {
  const get = path => request.get(`${url}/api/${path}`)
  const post = (path, data = {}) => request.post(`${url}/api/${path}`, { headers, data })
  for (const path of ['gallery', 'user/info', 'auth/codes', 'menu/all', 'thumb/test']) {
    expect((await get(path)).status()).toBe(401)
  }
  expect((await post('auth/login', { username, password })).ok()).toBe(true)
  const menus = (await (await get('menu/all')).json()).data
  expect(menus.map(item => item.path)).toEqual(['/dashboard/workspace', '/works'])
  const { data } = await (await get('gallery')).json()
  expect(data.works).toHaveLength(21)
  const thumb = url + data.works[0].thumb
  expect((await request.get(thumb)).headers()['content-type']).toContain('image/webp')
  for (const action of ['save', 'upload', 'sync', 'preview', 'publish', 'discard', 'restore']) {
    expect((await post(action)).status()).toBe(405)
  }
  expect((await post('auth/logout')).ok()).toBe(true)
  expect((await get('gallery')).status()).toBe(401)
  expect((await request.get(thumb)).status()).toBe(401)
})

test('官方登录、工作台、只读作品表和移动端', async ({ page }, info) => {
  const errors = []
  const loginTargets = []
  const externalApi = []
  await page.route('**/*', route => {
    const req = route.request()
    const target = new URL(req.url())
    if (target.pathname.endsWith('/auth/login') && req.method() === 'POST') loginTargets.push(target.origin + target.pathname)
    if (target.origin === url) return route.continue()
    if (req.method() === 'POST' || target.pathname.startsWith('/api/')) externalApi.push(target.origin)
    return route.abort()
  })
  page.on('pageerror', error => { errors.push(error.name); console.error(error.message.slice(0, 220)) })
  page.on('response', r => { if (r.url().startsWith(url + '/api/')) console.log(new URL(r.url()).pathname, r.status()) })
  await page.goto(url)
  await expect(page.getByPlaceholder('管理员账号')).toBeVisible({ timeout: 15000 })
  await expect(page.getByPlaceholder('管理员账号')).toHaveValue('')
  await expect(page.getByPlaceholder('登录密码')).toHaveValue('')
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('login.png') })
  await page.getByPlaceholder('管理员账号').fill(username)
  await page.getByPlaceholder('登录密码').fill(password)
  await page.locator('[aria-label="login"]').click()
  await expect(page.getByText('图库概览', { exact: true })).toBeVisible({ timeout: 15000 })
  expect(loginTargets).toEqual([url + '/api/auth/login'])
  await expect(page.getByText('1 个模型', { exact: true })).toBeVisible()
  await expect(page.getByText('1 个 LoRA', { exact: true })).toBeVisible()
  await expect(page.getByText('1 位画师', { exact: true })).toBeVisible()
  await expect(page.getByText('21', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('workspace.png') })
  await page.getByText('未打标签', { exact: true }).click()
  await expect(page.getByText('共 1 幅作品 · 只读')).toBeVisible()
  const table = page.locator('.n-data-table:visible')
  for (const label of ['Rain 01', '山雾', '细雨', '青墨']) await expect(table.getByText(label, { exact: true }).first()).toBeVisible()
  await expect.poll(() => table.locator('img').first().evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole('link', { name: '全部作品' }).click()
  await expect(page.getByText('共 21 幅作品 · 只读')).toBeVisible()
  // Vben briefly mounts the previous and next tabs together during the transition.
  await expect(table).toHaveCount(1)
  const pager = table.locator('.n-pagination:visible')
  await expect(pager).toHaveCount(1)
  await pager.getByText('2', { exact: true }).click()
  await expect(table.getByText('Rain 21')).toBeVisible()
  await pager.getByText('1', { exact: true }).click()
  await expect(table.getByText('Rain 01')).toBeVisible()
  const title = table.getByText('作品名称', { exact: true })
  const firstRow = table.locator('tbody tr').first()
  // Naive UI cycles from unsorted to descending, then ascending.
  await title.click()
  await expect(firstRow).toContainText('Rain 21')
  await title.click()
  await expect(firstRow).toContainText('Rain 01')
  await page.reload()
  await expect(page.getByText('共 21 幅作品 · 只读')).toBeVisible({ timeout: 10000 })
  await page.screenshot({ path: info.outputPath('works.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('mobile.png') })
  expect(externalApi).toEqual([])
  expect(errors).toEqual([])
})
