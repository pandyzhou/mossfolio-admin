import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Keep the template, workspace packages and lockfile at exactly the same revision.
const revision = 'd3651295f788ea189566106f4b951ddfcf5e3be1'
const root = fileURLToPath(new URL('../', import.meta.url))
const dir = resolve(root, '.cache', 'vben-' + revision)
const app = join(dir, 'apps/web-naive')
const pnpm = join(root, 'node_modules/pnpm/bin/pnpm.cjs')
const run = (cmd, ...args) => execFileSync(cmd, args, {cwd:dir, stdio:'inherit'})
const workspace = (...args) => run(process.execPath, pnpm, '--filter', '@vben/web-naive...', '--filter', 'vben-admin-monorepo...', ...args)
mkdirSync(dir, {recursive:true})
if (!existsSync(join(dir, '.ready'))) {
  const upstream = join(root,'.cache/upstream')
  mkdirSync(upstream, {recursive:true})
  const git = (...args) => run('git','-C',upstream,...args)
  if (!existsSync(join(upstream,'.git'))) git('init','-q')
  try {
    git('cat-file','-e',revision+'^{commit}')
  } catch {
    git('fetch','--depth=1','--no-tags','https://github.com/vbenjs/vue-vben-admin.git',revision)
  }
  git('archive','--format=tar','--output='+join(dir,'source.tar'),revision)
  run('tar','-xf','source.tar')
  rmSync(join(dir,'source.tar'))
  rmSync(join(dir,'.npmrc'),{force:true})
  // Retain web-naive's bootstrap, adapters, translations, styles and providers.
  for (const part of ['api','views','layouts','router','store']) {
    rmSync(join(app,'src',part),{recursive:true,force:true})
  }
  cpSync(join(dir,'LICENSE'),join(app,'public/VBEN-LICENSE.txt'))
  workspace('install','--frozen-lockfile','--ignore-scripts')
  workspace('-r','run','--if-present','stub')
  writeFileSync(join(dir,'.ready'),revision)
}
if (process.argv.includes('--prepare')) process.exit(0)

const project = JSON.parse(readFileSync(join(app,'package.json'),'utf8'))
if (project.name!=='@vben/web-naive' || project.version!=='5.8.0') throw Error('Vben 版本不匹配')
for (const part of ['views','layouts','router']) rmSync(join(app,'src',part),{recursive:true,force:true})
cpSync(join(root,'src'),join(app,'src'),{recursive:true})
for(const file of ['index.html','vite.config.ts']) cpSync(join(root,file),join(app,file))
writeFileSync(join(app,'.env'), 'VITE_APP_TITLE=Mossfolio\nVITE_APP_NAMESPACE=mossfolio-admin\nVITE_APP_VERSION=1\n')
writeFileSync(join(app,'.env.production'), 'VITE_BASE=/\nVITE_GLOB_API_URL=/api\nVITE_ROUTER_HISTORY=hash\nVITE_INJECT_APP_LOADING=true\nVITE_PWA=false\nVITE_ARCHIVER=false\nVITE_COMPRESS=none\n')
for (const task of ['typecheck','build']) run(process.execPath,pnpm,'--filter','@vben/web-naive','run',task)
rmSync(join(root,'dist'),{recursive:true,force:true})
cpSync(join(app,'dist'),join(root,'dist'),{recursive:true})
