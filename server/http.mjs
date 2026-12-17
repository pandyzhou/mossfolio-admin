import { createServer } from 'node:http'
import { chmodSync,rmSync } from 'node:fs'
import { createAdaptorServer } from '@hono/node-server'
import { jwtVerify, createRemoteJWKSet } from 'jose'

export function protect(app, origin, access=process.env, account) {
  const url=new URL(origin)
  const local=url.protocol==='http:' && ['127.0.0.1','localhost'].includes(url.hostname)
  const issuer='https://'+access.ACCESS_TEAM+'.cloudflareaccess.com'
  if (!local && url.protocol !== 'https:') throw Error('非本机地址必须使用 HTTPS')
  const useAccess = !local && (!account || access.ACCESS_AUD || access.ACCESS_EMAIL || access.ACCESS_TEAM)
  if (useAccess && (!access.ACCESS_AUD || !access.ACCESS_EMAIL || !/^[a-z0-9-]+$/.test(access.ACCESS_TEAM ?? ''))) throw Error('请配置 Cloudflare Access')
  const jwks = useAccess ? createRemoteJWKSet(new URL(issuer+'/cdn-cgi/access/certs')) : null
  app.use('*',async(c,next)=>{
    c.header('Cache-Control','no-store')
    c.header('X-Content-Type-Options','nosniff')
    c.header('Referrer-Policy','no-referrer')
    c.header('X-Frame-Options','DENY')
    c.header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'")
    if(c.req.header('host')!==url.host) return c.text('地址不匹配',403)
    if(jwks) {
      try {
        const {payload}=await jwtVerify(c.req.header('Cf-Access-Jwt-Assertion')??'',jwks,{
          issuer,audience:access.ACCESS_AUD,algorithms:['RS256'],requiredClaims:['exp','email']
        })
        if(payload.email!==access.ACCESS_EMAIL) return c.text('无权访问',403)
      } catch {return c.text('请登录 Cloudflare Access',403)}
    }
    if(c.req.method!=='GET' && c.req.method!=='HEAD' &&
       (c.req.header('Origin')!==url.origin || c.req.header('X-Mossfolio')!=='1')) return c.text('请求来源不符',403)
    await next()
  })
}

export function listen(app,socket,port) {
  const server=createAdaptorServer({fetch:app.fetch,createServer})
  server.requestTimeout=360000
  if(socket) {
    rmSync(socket,{force:true})
    server.listen(socket,()=>chmodSync(socket,0o600))
  } else server.listen(port,'127.0.0.1')
  return server
}
