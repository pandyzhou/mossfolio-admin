<script setup lang="ts">
import { computed, onMounted, onDeactivated, ref, watch, toRef } from 'vue'
import { useRouter } from 'vue-router'
import { Page } from '@vben/common-ui'
import { NAlert,NButton,NCard,NCheckbox,NDrawer,NDrawerContent,NInput,NInputNumber,NModal,NSelect,NSpace,NSpin,NTag } from 'naive-ui'
import { Plus, RotateCw, ExternalLink, ImagePlus, Search, ChevronRight, Check, GripVertical, Eye } from '@vben/icons'
import { tabs, state, site, error, notice, busy, history, live, api, run, replace, status } from '../studio'
import type { Book, Entity, Resource, Tab, Work } from '../studio'

const props = defineProps<{ tab: Tab }>()
const tab = toRef(props,'tab')
const router = useRouter()
const go = (next: Tab) => router.push('/' + next)
const book = computed(() => state.value!.book)
const modal = ref(false), confirmText = ref('')
const navs:Record<string,string>={models:'模型',loras:'LoRA',artists:'画师',works:'作品',compare:'对比'}
const navOptions=Object.entries(navs).map(([value,label])=>({value,label}))
const names:Record<string,string>={name:'网站名称',title:'首页大标题',subtitle:'首页副标题与 SEO 标题',description:'首页介绍与默认 SEO 描述',footer:'页脚署名',icon:'网站图标（HTTPS 或 /favicon.svg）'}
const siteKeys=['name','title','subtitle','description','footer','icon'] as const
const title=computed(()=>tabs.find(t=>t[0]===tab.value)![1])
let confirmAction:()=>void
const drawer=ref<'work'|'entity'|'batch'|'tag'|''>('')
const editIndex=ref(-1), entry=ref<Entity>({id:'',name:''}), row=ref<Work>(), params=ref('')
const resource=computed(()=>tab.value as Resource)
const models=computed(()=>options(book.value.models)), artists=computed(()=>options(book.value.artists))
const loras=(model?:string)=>options(book.value.loras.filter(l=>!model||l.model===model))
const options=(items:Entity[])=>items.map(x=>({label:x.name+(x.version?' · '+x.version:''),value:x.id}))
const tagList=computed(()=>[...new Set(book.value.works.flatMap(w=>w.tags))].sort())
const tags=computed(()=>tagList.value.map(value=>({value,label:value})))
const topics=computed(()=>[...new Set(book.value.works.map(w=>w.compare).filter((v):v is string=>!!v))].map(value=>({label:value,value})))
const selected=ref<string[]>([]), q=ref(''), filterModel=ref<string|null>(null), filterLora=ref<string|null>(null), filterArtist=ref<string|null>(null), filterTags=ref<string[]>([])
const batchTags=ref<string[]>([]), batchRemove=ref<string[]>([]), batchArtists=ref<string[]>([]), batchModel=ref<string|null>(null), batchTopic=ref(''), batchLora=ref<string|null>(null), batchWeight=ref<number|null>(null)
const tagFrom=ref(''),tagTo=ref('')
const page=ref(1),input=ref<HTMLInputElement>(),drag=ref(false)
const key=(w:Work)=>[w.folder,w.id].filter(Boolean).join('/')
const thumb=(w:Work)=>'/api/thumb/'+w.hash
const perPage=36
const matches=(s:string)=>s.toLowerCase().includes(q.value.trim().toLowerCase())
const filtered=computed(()=>book.value.works.filter(w=>
  (!filterModel.value||filterModel.value===w.model)&&(!filterArtist.value||w.artists.includes(filterArtist.value))&&
  (!filterLora.value||w.loras.some(l=>l.id===filterLora.value))&&filterTags.value.every(t=>w.tags.includes(t))&&
  matches([w.title,key(w),w.file,w.model,...w.artists,...w.tags,w.compare,w.params?.prompt].join(' '))))
const visible=computed(()=>filtered.value.slice((page.value-1)*perPage,page.value*perPage))
const clone=<T,>(v:T):T=>JSON.parse(JSON.stringify(v))
const isResource=computed(()=>['models','loras','artists'].includes(tab.value))
watch(() => state.value?.book.works, works => {
  if (!works) return
  const ids = new Set(works.map(key))
  selected.value = selected.value.filter(id => ids.has(id))
})
watch([q,filterModel,filterArtist,filterLora,filterTags],()=>{page.value=1;selected.value=[]})
watch(()=>state.value?.book.works.length,()=>{if(state.value)page.value=Math.min(page.value,Math.max(1,Math.ceil(filtered.value.length/perPage)))})
async function action(path:string,label:string,data:object={}){
  await run(label,async()=>{
    replace(await api(path,data))
    drawer.value=''
    notice.value=({save:'草稿已保存',sync:'已同步 GitHub',restore:'历史内容已载入草稿，尚未发布',discard:'已载入远端内容',preview:'已构建预览，请检查后再发布',publish:'已推送 GitHub，等待 Pages 发布'} as Record<string,string>)[path] ?? ''
    if(tab.value==='publish')await status()
  })
}
const save=(patch:Partial<Book>)=>action('save','保存草稿',{book:{...book.value,...patch}})
function confirm(text:string,fn:()=>void){
  confirmText.value=text;confirmAction=fn;modal.value=true
}
function entity(i=-1){
  editIndex.value=i
  entry.value=i===-1?{id:'',name:'',...(tab.value==='artists'?{aliases:[]}: {})}:clone(book.value[resource.value][i]!)
  drawer.value='entity'
}
function saveEntity(){
  const value=Object.fromEntries(Object.entries(entry.value).filter(([,v])=>v!=null&&v!=='')) as Entity
  if(!value.id||!value.name|| (tab.value==='artists'&&!value.trigger)||(tab.value==='loras'&&!value.model)){error.value='请补齐编号、名称和必填关联信息';return}
  const list=clone(book.value[resource.value])
  if(editIndex.value<0)list.push(value)
  else list[editIndex.value]=value
  void save({[resource.value]:list})
}
function deleteEntity(){
  const id=entry.value.id,t=resource.value
  if(book.value.works.some(w=>t==='models'?w.model===id:t==='loras'?w.loras.some(l=>l.id===id):w.artists.includes(id))||
      (t==='models'&&book.value.loras.some(l=>l.model===id))){error.value='仍有关联项，请解除关联后再删除';return}
  confirm('从草稿中移除「'+entry.value.name+'」？',()=>save({[t]:book.value[t].filter(e=>e.id!==id)}))
}
function editWork(w:Work){
  row.value=clone(w);params.value=JSON.stringify(w.params??{},null,2);drawer.value='work'
}
function saveWork(){
  const w=clone(row.value!)
  try{w.params=JSON.parse(params.value||'{}')}catch{error.value='生成参数需要填写有效的 JSON 对象';return}
  if(!w.title)delete w.title
  if(!w.compare)delete w.compare
  if(!w.featured)delete w.featured
  for(const l of w.loras)if(l.weight==null)delete l.weight
  void save({works:book.value.works.map(x=>key(x)===key(w)?w:x)})
}
function setLoras(ids:string[]){
  const w=row.value!
  w.loras=ids.map(id=>w.loras.find(l=>l.id===id)??{id,weight:book.value.loras.find(l=>l.id===id)?.weight})
}
function deselectOrRemove(ids:string[]){
  confirm('从草稿中移除 '+ids.length+' 幅作品？发布后才会从公开图库下架。',()=>save({
    works:book.value.works.filter(w=>!ids.includes(key(w))),
    loras:book.value.loras.map(l=>l.cover&&ids.includes(l.cover)?{...l,cover:undefined}:l)
  }))
}
function batch(){
  batchTags.value=[];batchRemove.value=[];batchArtists.value=[];batchModel.value=null;batchTopic.value='';batchLora.value=null;batchWeight.value=null
  drawer.value='batch'
}
function applyBatch(){
  const works=clone(book.value.works)
  for(const w of works.filter(x=>selected.value.includes(key(x)))){
    if(batchModel.value)w.model=batchModel.value
    if(batchTopic.value.trim())w.compare=batchTopic.value.trim()
    if(batchLora.value){
      const id=batchLora.value
      w.loras=[...w.loras.filter(l=>l.id!==id),{id,weight:batchWeight.value??undefined}]
    }
    w.tags=[...new Set([...w.tags,...batchTags.value])].filter(t=>!batchRemove.value.includes(t))
    w.artists=[...new Set([...w.artists,...batchArtists.value])]
    if(w.loras.some(x=>book.value.loras.find(l=>l.id===x.id)?.model!==w.model)){error.value='所选作品的模型和 LoRA 不匹配，请分开编辑';return}
  }
  void save({works})
}
function changeTag(){
  const value=tagTo.value.trim()
  const apply=()=>save({works:book.value.works.map(w=>({...w,tags:[...new Set(w.tags.map(t=>t===tagFrom.value?value:t).filter(Boolean))]}))})
  if(value)void apply()
  else confirm('从所有作品移除标签「'+tagFrom.value+'」？',apply)
}
async function upload(files:FileList|null){
  drag.value=false
  if(!files?.length)return
  const list=[...files]
  if(input.value)input.value.value=''
  await run('上传',async()=>{
    const errors:string[]=[]
    for(const [i,file] of list.entries()){
      busy.value='导入 '+(i+1)+' / '+list.length
      try{
        if(file.size>25*1024*1024)throw Error('超过 25 MiB')
        replace(await api('upload?rev='+state.value!.rev+'&title='+encodeURIComponent(file.name.replace(/\.[^.]+$/,'')),{},file))
      }catch(e){errors.push(file.name+' · '+(e as Error).message)}
    }
    notice.value='已导入 '+(list.length-errors.length)+' 幅作品，保存在草稿中'
    error.value=errors.join('，');page.value=1
  })
}
function exportDraft(){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(book.value,null,2)],{type:'application/json'}))
  a.download='mossfolio-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function move(index:number,delta:number){
  const list=site.value!.nav
  list.splice(index+delta,0,...list.splice(index,1))
}
onMounted(() => {
  if (!state.value) void run('打开图库', async () => {
    replace(await api('state'))
    if (tab.value === 'publish') await status()
  })
})
watch(() => tab.value === 'publish' && state.value?.base, base => {
  if (base && !busy.value) void run('查询部署', status)
}, { immediate: true })
onDeactivated(() => { drawer.value = ''; modal.value = false })
</script>
<template>
  <Page :title="tab === 'works' ? '作品库' : title">
    <template #extra>
      <n-space align="center" size="small">
        <n-tag v-if="state?.changes.length" type="warning" :bordered="false">{{state.changes.length}} 项待发布</n-tag>
        <n-button :disabled="!!busy" @click="action('sync','同步 GitHub')"><template #icon><RotateCw /></template>同步</n-button>
        <n-button v-if="tab!=='publish'" :disabled="!!busy" @click="go('publish')">发布中心</n-button>
      </n-space>
    </template>
    <section class="workspace" :data-studio="tab">
      <n-alert v-if="error&&!drawer" type="error" closable @close="error=''">{{error}}</n-alert>
      <n-alert v-if="notice" type="success" closable @close="notice=''">{{notice}}</n-alert>
      <div v-if="busy" class="progress"><n-spin :size="18"/> {{busy}}…</div>
      <template v-if="state && site">
        <n-card v-if="tab!=='publish'" :bordered="false" :title="tab==='works' ? '全部作品 · '+book.works.length : isResource ? title+'列表' : tab==='site' ? '基本信息' : '作品标签'">
          <template #header-extra>
          <n-button v-if="tab==='works'" type="primary" :disabled="!!busy" @click="input?.click()"><Plus :size="17"/>导入图片</n-button>
          <n-button v-if="isResource" type="primary" @click="entity()"><Plus :size="17"/>新建{{title}}</n-button>
          </template>
        <template v-if="tab==='works'">
          <input ref="input" hidden type="file" multiple accept=".png,.jpg,.jpeg,.webp,.avif" @change="upload(($event.target as HTMLInputElement).files)"/>
          <div v-if="book.works.length" class="filters">
            <n-input v-model:value="q" clearable placeholder="搜索标题、标签或提示词"><template #prefix><Search :size="16"/></template></n-input>
            <n-select v-model:value="filterModel" filterable clearable :options="models" placeholder="模型"/>
            <n-select v-model:value="filterLora" filterable clearable :options="loras()" placeholder="LoRA"/>
            <n-select v-model:value="filterArtist" filterable clearable :options="artists" placeholder="画师"/>
            <n-select v-model:value="filterTags" multiple filterable clearable :options="tags" placeholder="全部标签" max-tag-count="responsive"/>
          </div>
          <div v-if="book.works.length" class="tools">
            <n-checkbox :checked="!!visible.length&&visible.every(w=>selected.includes(key(w)))" @update:checked="v=>selected=v?visible.map(key):[]">本页全选</n-checkbox>
            <span class="quiet">{{selected.length?'已选 '+selected.length+' 幅':filtered.length+' 幅作品'}}</span>
            <template v-if="selected.length"><n-button size="small" @click="batch">批量编辑</n-button><n-button size="small" type="error" text @click="deselectOrRemove(selected)">移除</n-button></template>
          </div>
          <div class="drop" :class="{drag}" @dragover.prevent="drag=true" @dragleave.self="drag=false" @drop.prevent="upload($event.dataTransfer?.files??null)">
            <div v-if="!book.works.length" class="welcome">
              <button class="dropzone" :disabled="!!busy" @click="input?.click()">
                <span class="upload-icon"><ImagePlus :size="29"/></span>
                <strong>拖入图片，或点击选择文件</strong>
                <span>支持 PNG、JPEG、WebP 和 AVIF，每张最多 25 MiB</span>
              </button>
              <h2>开始整理图库</h2>
              <button v-for="([id,label,icon]) of tabs.slice(1,4)" :key="id" class="setup" @click="go(id)">
                <component :is="icon" :size="20"/><b>{{label}}</b>
                <span>{{id==='models'?'先添加一个基础模型，发布时需要选择':id==='loras'?'设置适用模型、触发词和推荐权重':'添加画师、别名和触发词'}}</span>
                <ChevronRight :size="17"/>
              </button>
            </div>
            <div v-else-if="!visible.length" class="empty">没有匹配的作品</div>
            <div v-else class="works-grid">
              <article v-for="w in visible" :key="key(w)" :class="{selected:selected.includes(key(w))}">
                <button @click="editWork(w)"><img :src="thumb(w)" loading="lazy" :alt="w.title||w.id"/>
                <b>{{w.title||w.id}}</b><small>{{book.models.find(m=>m.id===w.model)?.name||'待选模型'}} · {{w.tags.length}} 个标签</small></button>
                <label><input type="checkbox" :value="key(w)" v-model="selected" :aria-label="'选择 '+(w.title||w.id)"/></label>
              </article>
            </div>
          </div>
          <div v-if="filtered.length>perPage" class="tools"><n-button :disabled="page===1" @click="page--;selected=[]">上一页</n-button>{{page}} / {{Math.ceil(filtered.length/perPage)}}<n-button :disabled="page*perPage>=filtered.length" @click="page++;selected=[]">下一页</n-button></div>
        </template>
        <template v-else-if="isResource">
          <n-input v-model:value="q" clearable :placeholder="'搜索'+title+'名称或编号'"/>
          <div class="panel">
            <template v-for="(v,i) in book[resource]" :key="v.id">
              <button class="record" v-if="matches([v.name,v.id,v.trigger,v.aliases].join(' '))" @click="entity(i)"><b>{{v.name}}</b><span>{{v.id}}</span><span>{{v.model||v.trigger}}</span><ChevronRight :size="16"/></button>
            </template>
            <p v-if="!book[resource].length" class="empty">还没有{{title}}，点击右上角新建。</p>
          </div>
        </template>
        <div v-else-if="tab==='tags'" class="panel">
          <p v-if="!tags.length" class="empty">在作品中输入新标签并按回车，保存后就会显示在这里。</p>
          <button v-for="t of tagList" :key="t" class="record" @click="tagFrom=t;tagTo=t;drawer='tag'"><b>{{t}}</b><span>{{book.works.filter(w=>w.tags.includes(t)).length}} 幅作品</span><ChevronRight :size="16"/></button>
        </div>
        <div v-else-if="tab==='site'" class="form">
          <label v-for="k of siteKeys" :key="k">{{names[k]}}<n-input v-model:value="site[k]" :type="k==='description'?'textarea':'text'"/></label>
          <label>主题色 <input type="color" v-model="site.accent"/> {{site.accent}}</label>
          <label>导航栏目<n-select v-model:value="site.nav" multiple :options="navOptions"/></label>
          <div class="tools" v-for="(id,i) of site.nav" :key="id"><GripVertical :size="16"/>{{navs[id]}}<span class="spacer"/><n-button size="small" :disabled="i===0" @click="move(i,-1)">上移</n-button><n-button size="small" :disabled="i===site.nav.length-1" @click="move(i,1)">下移</n-button></div>
          <n-button type="primary" :disabled="!!busy" @click="save({site})">保存站点草稿</n-button>
        </div>
        </n-card>
        <template v-else>
          <n-card class="mb-4" :bordered="false"><template #header>生产分支 · main</template><p class="quiet">{{state.base.slice(0,8)}}　{{live}}</p>
            <n-space><n-button @click="run('查询部署',status)">刷新状态</n-button>
              <n-button @click="action('preview','构建预览')"><Eye :size="16"/>构建预览</n-button>
              <a v-if="state.review" href="http://127.0.0.1:18741/" target="_blank" rel="noopener" class="open-preview">打开预览 <ExternalLink :size="16"/></a>
              <n-button type="primary" :disabled="!state.review||!state.changes.length||!!busy" @click="confirm('推送当前预览对应的内容到 main 并公开发布？图片中的原始元数据也会公开。',()=>action('publish','正在推送',{confirm:state?.review?.tree}))">确认发布</n-button>
            </n-space>
            <p v-if="state.pending">上次推送结果待确认，请先同步远端。</p>
            <p v-if="state.restore">已载入历史内容 {{state.restore.slice(0,8)}}，发布时会创建新提交。</p>
          </n-card>
          <n-card class="mb-4" :bordered="false"><template #header>待发布修改 · {{state.changes.length}}</template>
            <details v-for="change of state.changes" :key="change.kind+change.key"><summary>{{change.op}}　{{change.kind}}　{{change.key}}</summary><pre>{{JSON.stringify(change,null,2)}}</pre></details>
            <p v-if="!state.changes.length" class="quiet">草稿与当前仓库副本一致。</p>
            <details v-if="state.review"><summary>预览涉及的文件</summary><pre>{{state.review.files.join('\n')}}</pre></details>
            <n-space v-if="state.changes.length||state.restore"><n-button @click="exportDraft">导出草稿清单</n-button><n-button text type="error" @click="confirm('放弃当前全部草稿并重新载入 GitHub 最新内容？',()=>action('discard','重新载入'))">放弃草稿</n-button></n-space>
          </n-card>
          <n-card class="mb-4" :bordered="false"><template #header>内容历史</template>
            <div v-for="v of history" :key="v.sha" class="history"><code>{{v.sha.slice(0,8)}}</code><span>{{v.title}}<small>{{new Date(v.date).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}} 北京时间</small></span>
              <n-button size="small" :disabled="!!state.changes.length||v.sha===state.base" @click="confirm('将此版本的内容载入草稿？前端代码不变。',()=>action('restore','载入历史',{sha:v.sha}))">恢复到草稿</n-button>
            </div>
          </n-card>
        </template>
      </template>
    </section>

  <n-drawer :show="!!drawer" :width="'min(460px, 100vw)'" :mask-closable="!busy" @update:show="v=>{if(!v)drawer='';error=''}">
    <n-drawer-content :title="drawer==='work'?'编辑作品':drawer==='batch'?'批量编辑 · '+selected.length+' 幅':drawer==='tag'?'修改标签':(editIndex<0?'新建':'编辑')+title" closable>
      <div class="form" v-if="state">
        <n-alert v-if="error" type="error">{{error}}</n-alert>
        <template v-if="drawer==='entity'">
          <label>名称 *<n-input v-model:value="entry.name"/></label>
          <label>编号 *<n-input v-model:value="entry.id" :disabled="editIndex!==-1" placeholder="小写字母、数字、短横线或下划线"/></label>
          <template v-if="tab==='loras'">
            <label>基础模型 *<n-select v-model:value="entry.model" :options="models" filterable/></label>
            <label>版本<n-input v-model:value="entry.version"/></label>
            <label>推荐权重<n-input-number v-model:value="entry.weight" :step="0.05" :min="0.001"/></label>
            <label>封面<n-select v-model:value="entry.cover" clearable filterable :options="book.works.map(w=>({value:key(w),label:w.title||w.id}))"/></label>
          </template>
          <label v-if="tab!=='models'">触发词{{tab==='artists'?' *':''}}<n-input v-model:value="entry.trigger"/></label>
          <label v-if="tab==='artists'">别名<n-select v-model:value="entry.aliases" multiple filterable tag :options="[]" placeholder="输入后按回车"/></label>
          <label v-else>下载链接<n-input v-model:value="entry.url" placeholder="https://"/></label>
          <label>简介<n-input type="textarea" v-model:value="entry.description"/></label>
        </template>
        <template v-if="drawer==='tag'"><label>标签名<n-input v-model:value="tagTo" placeholder="清空后保存可移除标签"/></label></template>
        <template v-if="drawer==='batch'">
          <p>留空的字段保持原样。画师和标签会追加，模型和对比组会替换。</p>
          <label>模型<n-select v-model:value="batchModel" filterable clearable :options="models"/></label>
          <label>添加或更新 LoRA<n-select v-model:value="batchLora" filterable clearable :options="loras(batchModel||undefined)"/></label>
          <label v-if="batchLora">权重<n-input-number v-model:value="batchWeight" :step="0.05" :min="0.001"/></label>
          <label>添加画师<n-select v-model:value="batchArtists" multiple filterable :options="artists"/></label>
          <label>添加标签<n-select v-model:value="batchTags" multiple tag filterable :options="tags" placeholder="输入后按回车"/></label>
          <label>移除标签<n-select v-model:value="batchRemove" multiple filterable :options="tags"/></label>
          <label>对比组<n-input v-model:value="batchTopic"/></label>
        </template>
        <template v-if="drawer==='work'&&row">
          <img class="editor-image" :src="thumb(row)" :alt="row.title"/>
          <label>标题<n-input v-model:value="row.title"/></label>
          <label>基础模型 *<n-select v-model:value="row.model" filterable :options="models"/></label>
          <label>LoRA<n-select :value="row.loras.map(l=>l.id)" @update:value="setLoras" multiple filterable :options="loras(row.model)"/></label>
          <label v-for="l in row.loras" :key="l.id">{{l.id}} 权重<n-input-number v-model:value="l.weight" :min="0.001" :step="0.05"/></label>
          <label>画师<n-select v-model:value="row.artists" multiple filterable :options="artists"/></label>
          <label>标签<n-select v-model:value="row.tags" multiple tag filterable :options="tags" placeholder="输入后按回车"/></label>
          <label>对比组<n-select v-model:value="row.compare" tag filterable clearable :options="topics"/></label>
          <label>首页精选顺序<n-input-number v-model:value="row.featured" :min="1" :precision="0" placeholder="留空则不精选"/></label>
          <label>生成参数 · JSON<n-input v-model:value="params" type="textarea" :autosize="{minRows:4,maxRows:18}"/></label>
        </template>
      </div>
      <template #footer>
        <n-button v-if="drawer==='entity'&&editIndex>=0" type="error" text @click="deleteEntity">删除</n-button>
        <n-button v-if="drawer==='work'&&row" type="error" text @click="deselectOrRemove([key(row)])">移除作品</n-button>
        <span class="spacer"></span>
        <n-button type="primary" :disabled="!!busy" @click="drawer==='entity'?saveEntity():drawer==='work'?saveWork():drawer==='tag'?changeTag():applyBatch()"><Check :size="16"/>保存草稿</n-button>
      </template>
    </n-drawer-content>
  </n-drawer>
  <n-modal v-model:show="modal" preset="dialog" title="确认操作" :content="confirmText" positive-text="确认" negative-text="取消" @positive-click="confirmAction()"/>
  </Page>
</template>

<style scoped src="./studio.css"></style>
