import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rm,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { Hono } from 'hono'
import { protect } from '../server/http.mjs'
import { suggest,bookOf } from '../server/book.mjs'
import { openStore } from '../server/store.mjs'
import { fixture,git } from './fixture.mjs'

const pixel=()=>sharp({create:{width:32,height:56,channels:3,background:'#729980'}}).png().toBuffer()
test('metadata matches exact model, LoRA version and multiple artist tokens',()=>{
  const book={models:[{id:'m',name:'My Model'}],loras:[{model:'m',id:'rain',name:'Umbrella',version:'v2'}],
    artists:[{id:'a',name:'A',aliases:[],trigger:'<|artist|>a<|/artist|>'},{id:'b',name:'B',aliases:[],trigger:'ink'}]}
  assert.deepEqual(suggest(book,{unet:'MY_model.safetensors',loras:[{name:'Umbrella v2',strength:0.7}],prompt:'<|artist|>a<|/artist|>, ink'}),
    {model:'m',loras:[{id:'rain',weight:0.7}],artists:['a','b']})
  assert.deepEqual(suggest(book,{prompt:'pink'}).artists,[])
})
test('loopback checks host and rejects cross-site writes',async()=>{
  const app=new Hono()
  protect(app,'http://127.0.0.1:18740')
  app.post('/',c=>c.text('ok'))
  const headers={host:'127.0.0.1:18740',origin:'http://127.0.0.1:18740','X-Mossfolio':'1'}
  for(const [change,code] of [[{},200],[{origin:'https://other.invalid'},403],[{host:'other.invalid'},403],[{'X-Mossfolio':''},403]]){
    assert.equal((await app.request('/',{method:'POST',headers:{...headers,...change}})).status,code)
  }
  assert.throws(()=>protect(new Hono(),'https://example.invalid',{}))
})
test('isolated import, restart, review, publish and history recovery', async t=>{
  const env=await fixture()
  let s=await openStore(env)
  t.after(async()=>{s.close();await rm(env.dir,{recursive:true,force:true})})
  const act=(op,args={},data)=>s.action(op,{rev:s.current().rev,...args},data)
  const base=s.current().base
  const image=await pixel()
  await act('upload',{title:'山色'},image)
  await assert.rejects(act('upload',{},image),/已存在/)
  await assert.rejects(act('preview'),/选择模型/)
  await assert.rejects(s.action('save',{rev:1}),/其他窗口/)
  s.close()
  s=await openStore(env)
  const book=structuredClone(s.current().book)
  const w=book.works[0]
  assert.equal(w.title,'山色')
  assert.ok((await s.thumb(w.hash)).length)
  assert.throws(()=>bookOf({...book,works:[{...w,folder:'../../src'}]}))
  assert.throws(()=>bookOf({...book,works:[{...w,file:'../bad.png'}]}))
  assert.throws(()=>bookOf({...book,site:{...book.site,accent:'red;}'}}))
  book.models.push({id:'test',name:'测试'})
  w.model='test'
  await act('save',{book})
  const review=await act('preview')
  assert.equal(git(env.remote,'rev-parse','main'),base)
  w.tags=['晴天']
  await act('save',{book})
  await assert.rejects(act('publish',{confirm:review.review.tree}))
  const p=await act('preview')
  const result=await act('publish',{confirm:p.review.tree})
  assert.equal(result.changes.length,0)
  assert.notEqual(result.base,base)
  assert.equal(git(env.remote,'show','main:app.js'),'// outside content')
  assert.equal(JSON.parse(git(env.remote,'show','main:content/works/uploads/works.json'))[0].tags[0],'晴天')
  await act('restore',{sha:base})
  assert.equal(s.current().book.works.length,0)
  assert.equal(git(env.remote,'rev-parse','main'),result.base)
  const rollback=await act('preview')
  await act('publish',{confirm:rollback.review.tree})
  assert.equal(git(env.remote,'rev-parse','main^'),result.base)
  assert.equal(git(env.remote,'ls-tree','-r','--name-only','main','content/works'),'content/works/works.json')
})
test('remote conflicts preserve drafts and block pushes',async t=>{
  const env=await fixture()
  const s=await openStore(env)
  t.after(async()=>{s.close();await rm(env.dir,{recursive:true,force:true})})
  const act=(op,args={})=>s.action(op,{rev:s.current().rev,...args})
  const book=structuredClone(s.current().book)
  book.site.title='草稿'
  await act('save',{book})
  const p=await act('preview')
  await writeFile(join(env.repo,'content/artists.json'),'[ ]')
  git(env.repo,'commit','-am','remote change')
  git(env.repo,'push',env.remote,'main')
  await assert.rejects(act('publish',{confirm:p.review.tree}),/远端/)
  await assert.rejects(act('sync'),/草稿已保留/)
  assert.equal(s.current().book.site.title,'草稿')
})
