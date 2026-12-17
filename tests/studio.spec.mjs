import { test,expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { fixture } from './fixture.mjs'
import sharp from 'sharp'
const url='http://127.0.0.1:18740'
let child,env
test.beforeAll(async({request})=>{
  env=await fixture()
  child=spawn(process.execPath,['server/main.mjs'],{env:{...process.env,DATA_DIR:env.root,REMOTE:env.remote},stdio:'inherit'})
  await expect.poll(async()=>request.get(url+'/api/state').then(r=>r.status()).catch(()=>0)).toBe(200)
})
test.afterAll(async()=>{
  if(child&&child.exitCode===null){child.kill();await once(child,'exit')}
  if(env)await rm(env.dir,{recursive:true,force:true})
})
test('导入、修改、刷新草稿与发布保护',async({page},info)=>{
  await page.goto(url)
  await expect(page.getByText('开始整理图库')).toBeVisible()
  await page.screenshot({path:info.outputPath('home.png')})
  await page.locator('aside button').filter({hasText:'模型'}).click()
  await page.getByText('新建模型',{exact:true}).click()
  await page.locator('.n-drawer input').nth(0).fill('水墨')
  await page.locator('.n-drawer input').nth(1).fill('brush')
  await page.getByText('保存草稿',{exact:true}).click()
  await expect(page.getByText('草稿已保存')).toBeVisible()
  await page.locator('aside button').filter({hasText:'作品'}).click()
  const buffer=await sharp({create:{width:96,height:120,channels:3,background:'#638c7e'}}).png().toBuffer()
  await page.locator('input[type=file]').setInputFiles({name:'雨.png',mimeType:'image/png',buffer})
  await expect(page.locator('article')).toHaveCount(1)
  await page.locator('article input').check()
  await page.getByText('批量编辑').click()
  await page.locator('.n-drawer .n-base-selection').first().click()
  await page.getByText('水墨',{exact:true}).last().click()
  await page.getByText('保存草稿',{exact:true}).click()
  await expect(page.locator('article small')).toContainText('水墨')
  await page.reload()
  await expect(page.locator('article small')).toContainText('水墨')
  await page.setViewportSize({width:390,height:844})
  await page.screenshot({path:info.outputPath('mobile.png')})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.locator('header').getByText('发布中心').click()
  await expect(page.getByText('确认发布',{exact:true})).toBeDisabled()
  await expect(page.getByText(/待发布修改 · 2/)).toBeVisible()
})
