import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { serveStatic } from '@hono/node-server/serve-static'
import { openStore } from './store.mjs'
import { protect,listen } from './http.mjs'

const env=process.env
const app=new Hono()
protect(app,env.ADMIN_ORIGIN??'http://127.0.0.1:18740')
const store=await openStore({root:env.DATA_DIR??'data',remote:env.REMOTE,jobs:env.JOBS??'/jobs',results:env.RESULTS??'/results'})
app.onError((err,c)=>{
  if(err.cmd) {
    console.error('Git operation failed',err.code)
    return c.json({error:'Git 操作失败，草稿仍在。请同步并核对仓库权限。'},409)
  }
  return c.json({error:err.issues?.map(i=>i.path.join('.')+' '+i.message).join('，') || err.message.slice(0,500)},400)
})
app.use('/api/*',bodyLimit({maxSize:25*1024*1024,onError:c=>c.json({error:'单个请求不能超过 25 MiB'},413)}))
app.get('/api/state',c=>c.json(store.current()))
app.get('/api/history',async c=>c.json(await store.history()))
app.get('/api/live',async c=>c.json({live:await store.live(env.SITE_URL).catch(()=>null)}))
app.get('/api/thumb/:id',async c=>new Response(new Uint8Array(await store.thumb(c.req.param('id'))),{headers:{'Content-Type':'image/webp'}}))
app.post('/api/upload',async c=>{
  const body={rev:Number(c.req.query('rev')),title:c.req.query('title')?.slice(0,160)}
  return c.json(await store.action('upload',body,Buffer.from(await c.req.arrayBuffer())))
})
app.post('/api/:action',async c=>c.json(await store.action(c.req.param('action'),await c.req.json())))
app.use('*',serveStatic({root:'./dist'}))
listen(app,env.SOCKET,18740)
