import { ref } from 'vue';
import { Grid, LayoutGrid, Paintbrush, Settings, SwatchBook, ExternalLink, Inbox } from '@vben/icons';

export type Resource = 'models'|'loras'|'artists'
export type Tab = Resource|'works'|'tags'|'site'|'publish'
export type Entity = {id:string;name:string;model?:string;version?:string;trigger?:string;aliases?:string[];description?:string;weight?:number;url?:string;cover?:string}
export type Work = {id:string;hash:string;file:string;folder:string;title?:string;model:string;artists:string[];tags:string[];loras:{id:string;weight?:number}[];compare?:string;featured?:number;params?:Record<string,unknown>}
export type Site = {name:string;title:string;subtitle:string;description:string;accent:string;footer:string;icon:string;nav:string[]}
export type Book = Record<Resource,Entity[]> & {works:Work[];site:Site}
export type State = {rev:number;base:string;book:Book;changes:{kind:string;op:string;key:string;before?:unknown;after?:unknown}[];updated:string;restore?:string;review?:{tree:string;files:string[]};pending?:string}
export type Commit = {sha:string;date:string;title:string}

export const tabs = [
  ['works', '作品', Grid],
  ['models', '模型', LayoutGrid],
  ['loras', 'LoRA', SwatchBook],
  ['artists', '画师', Paintbrush],
  ['tags', '标签', Inbox],
  ['site', '站点设置', Settings],
  ['publish', '发布中心', ExternalLink],
] as const;

export const state = ref<State>();
export const busy = ref('');
export const error = ref('');
export const notice = ref('');
export const site = ref<Site>();
export const live = ref('');
export const history = ref<Commit[]>([]);
export async function api(path:string,data?:unknown,file?:File){
  const response=await fetch('/api/'+path,data===undefined?{}:{
    method:'POST',headers:{'X-Mossfolio':'1','Content-Type':file?'application/octet-stream':'application/json'},
    body:file??JSON.stringify({rev:state.value?.rev,...(data as object)})
  })
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'请求失败')
  return result
}
export async function run(label:string,fn:()=>Promise<void>){
  if(busy.value)return
  busy.value=label;error.value='';notice.value=''
  try{await fn()}catch(e){error.value=(e as Error).message}finally{busy.value=''}
}
export async function status(){
  history.value=await api('history')
  const {live:ok}=await api('live')
  live.value=ok===null?'暂时无法查询':ok?'线上版本与仓库副本一致':'线上版本与副本不同，请稍后刷新'
}

export function replace(next: State) {
  const previous = state.value?.book.site;
  if (!site.value || !previous || JSON.stringify(previous) !== JSON.stringify(next.book.site)) {
    site.value = JSON.parse(JSON.stringify(next.book.site));
  }
  state.value = next;
}
