import { createHash } from 'node:crypto'
import { readFile, readdir, realpath } from 'node:fs/promises'
import { join, resolve, sep, relative } from 'node:path'
import { z } from 'zod'
import { parameters } from './perch.ts'

export const slug = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, 'ID 仅支持小写字母、数字、短横线和下划线')
const label = z.string().trim().min(1)
const url = z.url({ protocol: /^https$/ })
const uniqueLabels = z.array(label).default([]).transform(values => [...new Set(values)])
const imageFile = /[.](png|jpg|jpeg|webp|avif)$/i
const weight = z.number().positive()

const model = z.strictObject({
  id: slug, name: label, description: label.optional(), url: url.optional(), demo: z.boolean().default(false),
})
const lora = z.strictObject({
  id: slug, name: label, model: slug, version: label.optional(), trigger: label.regex(/^[^\r\n]+$/).optional(),
  weight: weight.optional(), description: label.optional(), url: url.optional(), cover: label.optional(),
  demo: z.boolean().default(false),
})
const artist = z.strictObject({
  id: slug, name: label, aliases: uniqueLabels, trigger: label.regex(/^[^\r\n]+$/), description: label.optional(),
})
const work = z.strictObject({
  file: label.regex(/^[^\\:]+[.](png|jpg|jpeg|webp|avif)$/i).refine(path =>
    path.split('/').every(segment => segment && segment !== '.' && segment !== '..'), '图片路径必须在 works.json 所在目录内'),
  id: slug.optional(),
  title: label.optional(),
  model: slug,
  loras: z.array(z.strictObject({ id: slug, weight: weight.optional() })).default([]),
  artists: z.array(slug).default([]),
  tags: uniqueLabels,
  compare: label.optional(),
  featured: z.number().int().positive().optional(),
  params: parameters.optional(),
})

export type Model = z.infer<typeof model>
export type Lora = z.infer<typeof lora>
export type Artist = z.infer<typeof artist>
export type ParsedWork = Omit<z.infer<typeof work>, 'id'> & {
  id: string
  key: string
  // The works.json that declares it, for error messages.
  source: string
}
export interface Content<W = ParsedWork> { models: Model[]; loras: Lora[]; artists: Artist[]; works: W[] }

function checkUnique(items: string[], label: string) {
  const seen = new Set<string>()
  for (const item of items) {
    if (seen.has(item)) throw new Error(`${label}重复 · ${item}`)
    seen.add(item)
  }
}

export const parseModels = (data: unknown) => z.array(model).parse(data)
export const parseLoras = (data: unknown) => z.array(lora).parse(data)
export const parseArtists = (data: unknown) => z.array(artist).parse(data)

// `folder` is the folder of this works.json relative to content/works, with forward slashes ('' for the root).
export function parseWorks(data: unknown, folder: string): ParsedWork[] {
  const segments = folder.split('/').filter(Boolean)
  for (const segment of segments) {
    if (!slug.safeParse(segment).success) throw new Error(`文件夹名不是有效的 ID · ${segment}（仅支持小写字母、数字、短横线和下划线）`)
  }
  const source = ['works', ...segments, 'works.json'].join('/')
  return z.array(work).parse(data).map(({ id, ...rest }) => {
    let own = id
    if (!own) {
      const base = rest.file.split('/').pop()!.replace(/[.][^.]+$/, '').toLowerCase()
      if (!slug.safeParse(base).success) throw new Error(`${source} · 图片 ${rest.file} 的文件名不能直接作为 ID，请在 works.json 里为它写一个明确的 id`)
      own = base
    }
    return { ...rest, id: own, key: [...segments, own].join('/'), source }
  })
}

export function validate<W extends ParsedWork>(content: Content<W>): Content<W> {
  const { models, loras, artists, works } = content
  checkUnique(models.map(m => m.id), '模型 ID')
  checkUnique(loras.map(l => l.id), 'LoRA ID')
  checkUnique(artists.map(a => a.id), '画师 ID')
  checkUnique(works.map(w => w.key), '作品 ID')
  const modelIds = new Set(models.map(m => m.id))
  const loraIds = new Set(loras.map(l => l.id))
  const artistIds = new Set(artists.map(a => a.id))
  const keys = new Set(works.map(w => w.key))
  for (const l of loras) {
    if (!modelIds.has(l.model)) throw new Error(`loras.json · LoRA ${l.id} 的基础模型不存在 · ${l.model}`)
    if (l.cover && !keys.has(l.cover)) throw new Error(`loras.json · LoRA ${l.id} 的封面不存在 · ${l.cover}`)
  }
  for (const w of works) {
    const at = `${w.source} · 作品 ${w.key}`
    if (!modelIds.has(w.model)) throw new Error(`${at} 的基础模型不存在 · ${w.model}`)
    for (const { id } of w.loras) if (!loraIds.has(id)) throw new Error(`${at} 用到的 LoRA 不存在 · ${id}`)
    for (const id of w.artists) if (!artistIds.has(id)) throw new Error(`${at} 用到的画师不存在 · ${id}`)
    checkUnique(w.loras.map(l => l.id), `${at} 的 LoRA `)
    checkUnique(w.artists, `${at} 的画师`)
  }
  return content
}

// Compare groups: one per name shared by at least two works, in order of first appearance.
export function compareGroups(works: { key: string; compare?: string }[]) {
  const names = new Map<string, string[]>()
  for (const { key, compare } of works) if (compare) names.set(compare, [...names.get(compare) ?? [], key])
  const groups: { slug: string; name: string; keys: string[] }[] = []
  const single: string[] = []
  const used = new Map<string, string>()
  for (const [name, keys] of names) {
    if (keys.length < 2) { single.push(name); continue }
    const id = createHash('sha256').update(name).digest('hex').slice(0, 10)
    if (used.has(id)) throw new Error(`对比组「${name}」与「${used.get(id)}」的页面地址冲突，请改名`)
    used.set(id, name)
    groups.push({ slug: id, name, keys })
  }
  return { groups, single }
}

export async function verifyLocal(path: string, dir: string) {
  if (!(await realpath(path)).startsWith(dir + sep)) throw new Error(`文件超出内容目录 · ${path}`)
}

export async function readJson(path: string, dir: string) {
  await verifyLocal(path, dir)
  return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
}

export type LoadedWork = ParsedWork & { dir: string }

export async function loadContent(contentDir = 'content'): Promise<Content<LoadedWork>> {
  const root = await realpath(contentDir)
  const load = async <T>(path: string, dir: string, parse: (data: unknown) => T) => {
    try {
      return parse(await readJson(path, dir))
    } catch (error) {
      throw new Error(`无法加载 ${path} · ${error}`)
    }
  }
  const models = await load(join(root, 'models.json'), root, parseModels)
  const loras = await load(join(root, 'loras.json'), root, parseLoras)
  const artists = await load(join(root, 'artists.json'), root, parseArtists)

  const worksRoot = join(root, 'works')
  const folders: string[] = []
  const found: string[] = []
  for (const entry of await readdir(worksRoot, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name)
    const rel = relative(worksRoot, path).split(sep)
    if (rel.some(part => part.startsWith('.')) || !entry.isFile()) continue
    if (entry.name === 'works.json') folders.push(rel.slice(0, -1).join('/'))
    else if (imageFile.test(entry.name)) found.push(resolve(path))
  }
  folders.sort((a, b) => a < b ? -1 : a > b ? 1 : 0)
  const works: LoadedWork[] = []
  for (const folder of folders) {
    const dir = join(worksRoot, folder)
    for (const item of await load(join(dir, 'works.json'), dir, data => parseWorks(data, folder))) works.push({ ...item, dir })
  }
  validate({ models, loras, artists, works })

  const listed = new Set(works.map(w => resolve(w.dir, w.file)))
  const unlisted = found.filter(path => !listed.has(path)).map(path => relative(worksRoot, path).split(sep).join('/'))
  if (unlisted.length) console.warn(`有 ${unlisted.length} 张图片没有写进任何 works.json，已跳过 · ${unlisted.join('、')}`)
  return { models, loras, artists, works }
}
