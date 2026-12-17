import './ci-only.mjs'
import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Both checkouts live only on the hosted runner. The workflow pins Vben's revision.
const root = fileURLToPath(new URL('../', import.meta.url))
const dir = join(root, '.cache', 'vben')
const app = join(dir, 'apps/web-naive')
const project = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
if (project.name !== '@vben/web-naive' || project.version !== '5.8.0') throw Error('Vben 版本不匹配')

const pnpm = (...args) => execFileSync(process.execPath, [join(root, 'node_modules/pnpm/bin/pnpm.cjs'), ...args], {
  cwd: dir, stdio: 'inherit',
})
const workspace = ['--filter', '@vben/web-naive...', '--filter', 'vben-admin-monorepo...']
rmSync(join(dir, '.npmrc'), { force: true })
for (const part of ['api', 'views', 'layouts', 'router', 'store']) {
  rmSync(join(app, 'src', part), { recursive: true, force: true })
}
cpSync(join(dir, 'LICENSE'), join(app, 'public/VBEN-LICENSE.txt'))
cpSync(join(root, 'src'), join(app, 'src'), { recursive: true })
for (const file of ['index.html', 'vite.config.ts', 'scripts/ci-only.mjs']) {
  cpSync(join(root, file), join(app, file))
}
writeFileSync(join(app, '.env'), 'VITE_APP_TITLE=Mossfolio\nVITE_APP_NAMESPACE=mossfolio-admin\nVITE_APP_VERSION=1\n')
writeFileSync(join(app, '.env.production'), 'VITE_BASE=/\nVITE_GLOB_API_URL=/api\nVITE_ROUTER_HISTORY=hash\nVITE_INJECT_APP_LOADING=true\nVITE_PWA=false\nVITE_ARCHIVER=false\nVITE_COMPRESS=none\n')
pnpm(...workspace, 'install', '--frozen-lockfile', '--ignore-scripts')
pnpm(...workspace, '-r', 'run', '--if-present', 'stub')
for (const task of ['typecheck', 'build']) pnpm('--filter', '@vben/web-naive', 'run', task)
cpSync(join(app, 'dist'), join(root, 'dist'), { recursive: true })
