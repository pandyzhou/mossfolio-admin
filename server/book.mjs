import { z } from 'zod'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir, rm, copyFile, access } from 'node:fs/promises'
import { join, dirname, relative, resolve, sep } from 'node:path'
import sharp from 'sharp'
import { loadContent, parseArtists, parseModels, parseLoras, parseWorks, validate, compareGroups } from './catalog.ts'
import { readPerch } from './perch.ts'

sharp.cache(false)
sharp.concurrency(2)
export const hash = data => createHash('sha256').update(data).digest('hex')
const clean = z.string().trim().min(1).max(500)
export const siteSchema = z.strictObject({
  name: clean.max(48), title: clean.max(100), subtitle: clean.max(100), description: clean,
  footer: clean, accent: z.string().regex(/^#[0-9a-f]{6}$/i),
  icon: z.union([z.literal('/favicon.svg'), z.url({ protocol: /^https$/ })]),
  nav: z.array(z.enum(['models','loras','artists','works','compare'])).min(1).refine(v => new Set(v).size === v.length)
})
const folderSchema = z.string().regex(/^(?:[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*)?$/)
const blob = z.string().regex(/^[0-9a-f]{64}$/)
const filename = z.string().regex(/^[^\\:\0]+[.](png|webp|avif|jpe?g)$/i).refine(s =>
  s.split('/').every(p => p && !p.startsWith('.') && p === p.trim()))
const workKey = w => [w.folder,w.id].filter(Boolean).join('/')
export const exists = async path => {try {await access(path);return true} catch(e){if(e.code !== 'ENOENT') throw e;return false}}
const variants = {png:'png',jpeg:'jpg',webp:'webp',heif:'avif'}

export async function ingest(root, bytes, inspect = true) {
  const digest = hash(bytes)
  const dir = join(root,'blobs')
  await mkdir(dir, {recursive:true})
  const original = join(dir,digest)
  const mini = original + '.webp'
  const img = sharp(bytes,{limitInputPixels: 48000000})
  const {format,compression,pages} = await img.metadata()
  const ext = variants[format]
  if(!ext || (format === 'heif' && compression !== 'av1') || (pages ?? 1) !== 1) throw Error('只支持单帧 PNG、JPEG、WebP 或 AVIF')
  const params = inspect ? readPerch(bytes) : {}
  if(!await exists(mini)) {
    const thumb = await img.rotate().resize(440,550,{fit:'inside',withoutEnlargement:true}).webp({quality:84}).toBuffer()
    await writeFile(mini,thumb)
  }
  if(!await exists(original)) await writeFile(original,bytes)
  return {hash:digest,file:digest.slice(0,24)+'.'+ext,params}
}

const normalize = s => (s ?? '').split(/[\\/]/).pop().replace(/\.(safetensors|gguf|ckpt|pt)$/i,'').normalize('NFKC').toLowerCase().replace(/[\s_-]+/g,'')
export function suggest({models,loras,artists}, params) {
  const find = (arr,name) => {
    const key = normalize(name)
    const matches = arr.filter(v => key && [v.name,v.id,v.version && v.name+' '+v.version].some(n => normalize(n) === key))
    return matches.length === 1 ? matches[0] : undefined
  }
  const model = find(models,params.unet)?.id ?? ''
  const prompt = params.prompt ?? ''
  const found = new Map()
  for(const item of params.loras ?? []) {
    const l = find(loras.filter(l => !model || l.model === model),item.name)
    if(l) found.set(l.id,{id:l.id,weight:Number(item.strength)>0 ? Number(item.strength) : l.weight})
  }
  const tokens = prompt.split(/[\s,，]+/)
  const tags = [...prompt.matchAll(/<\|artist\|>(.*?)<\|\/artist\|>/g)].map(m => normalize(m[1]))
  const selected = artists.filter(a => (a.trigger.startsWith('<|artist|>') ? prompt.includes(a.trigger) : tokens.includes(a.trigger)) ||
    [a.id,a.name,...a.aliases].some(v => tags.includes(normalize(v))))
  return {model,loras:[...found.values()],artists:selected.map(a=>a.id)}
}

export async function readBook(root,dir) {
  const {models,loras,artists,works} = await loadContent(dir)
  const site = siteSchema.parse(JSON.parse(await readFile(join(dir,'site.json'),'utf8')))
  const rows = []
  for(const {dir:base,key,source,...work} of works) {
    const folder = relative(join(dir,'works'),base).split(sep).join('/')
    const {hash} = await ingest(root,await readFile(join(base,work.file)),false)
    rows.push({...work,folder,hash})
  }
  return {site,models,loras,artists,works:rows}
}

export function bookOf(input, final = false) {
  const site = siteSchema.parse(input.site)
  const models = parseModels(input.models)
  const loras = parseLoras(input.loras)
  const artists = parseArtists(input.artists)
  const keys = new Set(), files = new Set()
  const works = input.works.map(({hash,folder,...row})=>{
    folderSchema.parse(folder)
    blob.parse(hash)
    filename.parse(row.file)
    const [parsed] = parseWorks([{...row,model:row.model || 'unassigned'}],folder)
    if(keys.has(parsed.key)) throw Error('作品编号重复 · '+parsed.key)
    keys.add(parsed.key)
    const file = [folder,row.file].filter(Boolean).join('/')
    if(files.has(file)) throw Error('同一文件只能关联一幅作品 · '+file)
    files.add(file)
    if(final && !row.model) throw Error('请先选择模型 · '+parsed.key)
    const {key,source,...work} = parsed
    return {...work,model:row.model || '',folder,hash}
  })
  validate({models,loras,artists,works:[]})
  if(final) {
    const entries = works.map(w=>({...w,source:'作品',key:workKey(w)}))
    validate({models,loras,artists,works:entries})
    compareGroups(entries)
    for(const w of works) for(const l of w.loras) {
      if(loras.find(item=>item.id===l.id)?.model!==w.model) throw Error('LoRA 与模型不匹配 · '+workKey(w))
    }
  }
  return {site,models,loras,artists,works}
}

export function changes(before,after) {
  const result = []
  const add = (kind,key,a,b) => {
    if(JSON.stringify(a) !== JSON.stringify(b)) result.push({kind,key,op:!a?'新增':!b?'删除':'修改',before:a,after:b})
  }
  add('站点','site',before.site,after.site)
  for(const [type,name] of Object.entries({models:'模型',loras:'LoRA',artists:'画师',works:'作品'})) {
    const map = rows => new Map(rows.map(v=>[type==='works'?workKey(v):v.id,v]))
    const a = map(before[type]), b = map(after[type])
    for(const key of new Set([...a.keys(),...b.keys()])) add(name,key,a.get(key),b.get(key))
  }
  return result
}

export async function materialize(root,dir,input) {
  const book = bookOf(input,true)
  const works = join(dir,'works')
  const save = async(path,value) => {
    await mkdir(dirname(path),{recursive:true})
    const data = JSON.stringify(value,null,2)+'\n'
    if(!await exists(path) || JSON.stringify(JSON.parse(await readFile(path,'utf8'))) !== JSON.stringify(value))
      await writeFile(path,data)
  }
  const old = await loadContent(dir)
  for(const name of ['models','loras','artists','site']) await save(join(dir,name+'.json'),book[name])
  const folders = new Map([['',[]]])
  const keep = new Set()
  for(const {folder,hash:digest,...work} of book.works) {
    const path = resolve(works,folder,work.file)
    const src = join(root,'blobs',digest)
    if(!path.startsWith(resolve(works)+sep) || hash(await readFile(src))!==digest) throw Error('图片校验失败')
    if(await exists(path)) {
      if(hash(await readFile(path))!==digest) throw Error('禁止覆盖同名图片 · '+work.file)
    } else {
      await mkdir(dirname(path),{recursive:true})
      await copyFile(src,path)
    }
    keep.add(path)
    if(!folders.has(folder)) folders.set(folder,[])
    folders.get(folder).push(work)
  }
  for(const w of old.works) {
    const path = resolve(w.dir,w.file)
    if(!keep.has(path)) {
      await rm(path,{force:true})
      await rm(path+'.json',{force:true})
    }
  }
  for(const entry of await readdir(works,{recursive:true,withFileTypes:true})) {
    if(entry.name === 'works.json' && entry.isFile()) {
      const folder = relative(works,entry.parentPath).split(sep).join('/')
      if(!folders.has(folder)) await save(join(entry.parentPath,'works.json'),[])
    }
  }
  for(const [folder,rows] of folders) await save(join(works,folder,'works.json'),rows)
  await loadContent(dir)
}
