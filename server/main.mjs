import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { openStore } from './store.mjs'
import { protect,listen } from './http.mjs'
import { readAccount, registerAdmin } from './auth.mjs'

const env=process.env
const app=new Hono()
const origin = env.ADMIN_ORIGIN ?? 'http://127.0.0.1:18740'
const account = await readAccount(env.ADMIN_ACCOUNT_FILE ?? '/run/auth/account.json')
protect(app, origin, env, account)
const store=await openStore({root:env.DATA_DIR??'data',remote:env.REMOTE,jobs:env.JOBS??'/jobs',results:env.RESULTS??'/results'})
app.onError((err,c)=>{
  if(err.cmd) {
    console.error('Git operation failed',err.code)
    return c.json({error:'Git 操作失败，草稿仍在。请同步并核对仓库权限。'},409)
  }
  return c.json({error:err.issues?.map(i=>i.path.join('.')+' '+i.message).join('，') || err.message.slice(0,500)},400)
})
registerAdmin(app, account, origin)
app.get('/api/gallery', c => {
  const { book, changes, updated } = store.current()
  const names = entries => new Map(entries.map(({ id, name }) => [id, name]))
  const models = names(book.models), loras = names(book.loras), artists = names(book.artists)
  const works = book.works.map(w => ({
    id: [w.folder, w.id].filter(Boolean).join('/'), title: w.title || w.id,
    thumb: '/api/thumb/' + w.hash, model: models.get(w.model) || w.model || '待选模型', unassigned: !w.model,
    loras: w.loras.map(l => loras.get(l.id) || l.id), artists: w.artists.map(id => artists.get(id) || id), tags: w.tags,
  }))
  return c.json({code: 0, data: { works, updated, pending: changes.length,
    models: models.size, loras: loras.size, artists: artists.size }})
})
app.get('/api/thumb/:id',async c=>new Response(new Uint8Array(await store.thumb(c.req.param('id'))),{headers:{'Content-Type':'image/webp'}}))
app.all('/api/*', c => c.json({ code: 404, error: '接口不存在' }, 404))
app.use('*',serveStatic({root:'./dist'}))
listen(app,env.SOCKET,18740)
