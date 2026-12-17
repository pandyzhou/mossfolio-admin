import { DatabaseSync } from 'node:sqlite'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve,join } from 'node:path'
import { mkdir,readFile,rm,rename,writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { exists, readBook, bookOf, changes, materialize, hash, ingest, suggest } from './book.mjs'

const exec = promisify(execFile)
const config = ['-c','core.autocrlf=false','-c','core.hooksPath=/dev/null','-c','user.name=Mossfolio','-c','user.email=mossfolio@users.noreply.github.com']
async function git(dir,...args) {
  const {stdout} = await exec('git',[...config,...args],{
    cwd:dir, timeout:90000,maxBuffer:16*1024*1024,windowsHide:true,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}
  })
  return stdout.trim()
}

export async function openStore({root,remote,jobs,results,build}) {
  root = resolve(root)
  await mkdir(root,{recursive:true})
  const repo = join(root,'repository')
  const stage = join(root,'stage')
  const db = new DatabaseSync(join(root,'admin.db'))
  db.exec('CREATE TABLE IF NOT EXISTS draft (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
  let state = JSON.parse(db.prepare('SELECT data FROM draft WHERE id=1').get()?.data ?? 'null')
  const save = data => {
    const next = {...state,...data,rev:(state?.rev??0)+1,updated:new Date().toISOString()}
    db.prepare('INSERT OR REPLACE INTO draft VALUES (1,?)').run(JSON.stringify(next))
    state = next
  }
  if(!await exists(join(repo,'HEAD'))) await git(root,'clone','--bare','--single-branch','--branch','main',remote,repo)
  if(await git(repo,'remote','get-url','origin')!==remote) throw Error('仓库地址与持久化目录不符')
  const head = () => git(repo,'rev-parse','refs/heads/main')
  async function fetchHead() {
    await git(repo,'fetch','--no-tags','origin','refs/heads/main:refs/heads/main')
    return head()
  }
  const allowed = /^(?:content\/(?:site|models|loras|artists)\.json|content\/works\/(?:[^/]+\/)*(?:works\.json|[^/]+\.(?:jpe?g|png|avif|webp)(?:\.json)?))$/i
  async function checkout(sha) {
    await rm(stage,{force:true,recursive:true})
    await git(root,'clone','--quiet','--shared','--no-checkout',repo,stage)
    await git(stage,'checkout','--quiet','--detach',sha)
    const types = await git(stage,'ls-files','--stage','--','content')
    if(types.split('\n').some(line=>!line.startsWith('100644 ') && !line.startsWith('100755 '))) throw Error('内容目录只接受普通文件')
  }
  const dir = join(stage,'content')
  async function reset(sha) {
    await checkout(sha)
    const book = bookOf(await readBook(root,dir))
    save({base:sha,original:book,book,restore:null,preview:null,pending:null})
  }
  if(!state) await reset(await head())
  const dirty = () => state.restore || changes(state.original,state.book).length
  const view = () => ({
    rev:state.rev,base:state.base,book:state.book,updated:state.updated,restore:state.restore,
    changes:changes(state.original,state.book),preview:!!state.preview,pending:state.pending,
  })
  async function history() {
    const lines = await git(repo,'log','--max-count=30','--format=%H%x09%aI%x09%s','refs/heads/main','--','content')
    const items = []
    for (const line of lines.split('\n').filter(Boolean)) {
      const [sha,date,title] = line.split('\t')
      const ok = await git(repo,'ls-tree','--name-only',sha,'content/site.json')
      if(ok) items.push({sha,date,title})
    }
    return items
  }
  async function prepare() {
    await checkout(state.base)
    if(state.restore) await git(stage,'restore','--source='+state.restore,'--worktree','--','content')
    await materialize(root,dir,state.book)
    await git(stage,'add','-A','--','content')
    const diff = await git(stage,'diff','--cached','--no-renames','--name-only','-z')
    for(const p of diff.split('\0').filter(Boolean)) if(!allowed.test(p)) throw Error('不允许修改 '+p)
    const tree = await git(stage,'write-tree')
    return {tree,files:diff.split('\0').filter(Boolean)}
  }
  async function preview(tree) {
    if(build) return build(stage,tree)
    await mkdir(jobs,{recursive:true})
    const id = crypto.randomUUID()
    await git(stage,'archive','--format=tar','--output='+join(jobs,'source.tmp'),tree)
    await rename(join(jobs,'source.tmp'),join(jobs,'source.tar'))
    await writeFile(join(jobs,'job.tmp'),id)
    await rename(join(jobs,'job.tmp'),join(jobs,'job'))
    for(let i=0;i<300;i++) {
      await delay(1000)
      if(!await exists(join(results,'status'))) continue
      const result = JSON.parse(await readFile(join(results,'status'),'utf8'))
      if(result.id!==id) continue
      if(!result.ok) throw Error('预览构建失败 · '+result.error)
      return id
    }
    throw Error('预览构建超时，请检查预览容器')
  }
  async function operate(action,body,bytes) {
    if(body.rev!==state.rev) throw Error('草稿已在其他窗口更新，请刷新后重试')
    if(action==='sync') {
      const sha=await fetchHead()
      if(state.pending && sha===state.pending) await reset(sha)
      else if(sha!==state.base) {
        if(!dirty()) await reset(sha)
        else if(!await git(repo,'diff','--name-only',state.base,sha,'--','content')) save({base:sha,preview:null,pending:null})
        else throw Error('远端内容已更新，草稿已保留。请先导出草稿，核对后再载入远端版本。')
      }
    } else if(action==='discard') {
      await reset(await fetchHead())
    } else if(action==='save') {
      const book = bookOf(body.book)
      if(JSON.stringify(book)!==JSON.stringify(state.book)) save({book,preview:null,pending:null})
    } else if(action==='upload') {
      const item = await ingest(root,bytes)
      if(state.book.works.some(w=>w.hash===item.hash)) throw Error('图片已存在，已跳过')
      const id = item.file.split('.')[0]
      const work = {id,file:item.file,hash:item.hash,folder:'uploads',title:body.title?.trim() || id,
        ...suggest(state.book,item.params),tags:[],params:item.params}
      const book = bookOf({...state.book,works:[work,...state.book.works]})
      save({book,preview:null,pending:null})
    } else if(action==='restore') {
      if(dirty()) throw Error('请先处理当前草稿')
      if(!(await history()).some(x=>x.sha===body.sha)) throw Error('该版本无法恢复')
      await checkout(body.sha)
      save({book:bookOf(await readBook(root,dir)),restore:body.sha,preview:null,pending:null})
    } else if(action==='preview') {
      const {tree,files} = await prepare()
      const id=await preview(tree)
      save({preview:{tree,id,files}})
    } else if(action==='publish') {
      if(!state.preview || body.confirm!==state.preview.tree || !dirty()) throw Error('请先构建并确认当前草稿')
      if(state.base!==await fetchHead()) throw Error('远端已更新，请先同步。草稿已保留。')
      const {tree,files} = await prepare()
      if(tree!==state.preview.tree || !files.length) throw Error('预览已过期或没有可发布的修改')
      await git(stage,'commit','-qm',state.restore?'content: restore selected gallery version':'content: publish gallery changes')
      const sha = await git(stage,'rev-parse','HEAD')
      save({pending:sha})
      await git(stage,'push',remote,'HEAD:refs/heads/main')
      await reset(await fetchHead())
    } else throw Error('未知操作')
    return current()
  }
  function current() {
    return {...view(),review:state.preview}
  }
  let busy=false
  return {
    current,history,close:()=>db.close(),
    async action(...args) {
      if(busy) throw Error('操作进行中，请稍后再试')
      busy=true
      try {return await operate(...args)} finally {busy=false}
    },
    thumb(digest) {
      if(!/^[a-f0-9]{64}$/.test(digest) || !state.book.works.some(w=>w.hash===digest)) throw Error('找不到缩略图')
      return readFile(join(root,'blobs',digest+'.webp'))
    },
    async live(url) {
      const r=await fetch(new URL('/version.json',url),{cache:'no-store',signal:AbortSignal.timeout(6000)})
      return r.ok && (await r.json()).revision===hash(state.base)
    }
  }
}
