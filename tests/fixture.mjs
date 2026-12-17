import '../scripts/ci-only.mjs'
import { mkdir,mkdtemp,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

export const git=(dir,...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',...args],{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
export async function fixture(){
  const dir=await mkdtemp(join(tmpdir(),'moss-test-'))
  const repo=join(dir,'content-repo'),root=join(dir,'data'),remote=join(dir,'origin.git')
  await mkdir(join(repo,'content','works'),{recursive:true})
  git(repo,'init','-b','main')
  for(const name of ['models','artists','loras','works/works'])await writeFile(join(repo,'content',name+'.json'),'[]\n')
  const site={name:'Mossfolio',title:'首页',subtitle:'画集',description:'图库',icon:'/favicon.svg',nav:['works'],footer:'画集',accent:'#426553'}
  await writeFile(join(repo,'content/site.json'),JSON.stringify(site))
  await writeFile(join(repo,'app.js'),'// outside content')
  git(repo,'add','.')
  git(repo,'commit','-m','initial')
  git(dir,'clone','--bare',repo,remote)
  return {dir,repo,root,remote,build:async()=> 'test'}
}
