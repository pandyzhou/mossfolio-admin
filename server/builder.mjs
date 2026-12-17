import { Hono } from 'hono'
import { serveStatic } from '@hono/node-server/serve-static'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir,readFile,writeFile,rename,rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { listen,protect } from './http.mjs'
import { join } from 'node:path'

const app=new Hono()
protect(app,process.env.PREVIEW_ORIGIN??'http://127.0.0.1:18741')
const jobs=process.env.JOBS??'/jobs'
const results=process.env.RESULTS??'/results'
const dir=process.env.BUILD_DIR??'/build'
const status=join(results,'status')
const run=promisify(execFile)
const exec=(command,args)=>run(command,args,{cwd:dir,timeout:120000,maxBuffer:4*1024*1024})
let ready=false
app.use('*',async(c,next)=>ready ? next() : c.text('请在后台构建预览',503))
app.use('*',serveStatic({root:join(dir,'dist')}))
listen(app,process.env.SOCKET,18741)
let last=''
for(;;) {
  const id=await readFile(join(jobs,'job'),'utf8').catch(()=>'')
  if(!id || id===last) {await delay(500);continue}
  last=id
  ready=false
  let error=''
  try {
    await rm(dir,{force:true,recursive:true})
    await mkdir(dir,{recursive:true})
    await exec('tar',['-xf',join(jobs,'source.tar')])
    await exec('npm',['ci','--ignore-scripts','--no-fund','--no-audit','--prefer-offline'])
    await exec('npm',['run','build'])
    ready=true
  } catch(e) {error=(e.stderr||e.message).slice(-700);console.error(error)}
  await writeFile(status+'.tmp',JSON.stringify({id,ok:ready,error}))
  await rename(status+'.tmp',status)
}
