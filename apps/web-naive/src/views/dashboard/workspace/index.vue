<script setup lang="ts">
import type { WorkbenchProjectItem, WorkbenchQuickNavItem } from '@vben/common-ui';
import type { Gallery } from '#/api/gallery';

import { computed, onMounted, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import { WorkbenchHeader, WorkbenchProject, WorkbenchQuickNav } from '@vben/common-ui';
import { Grid, ImagePlus, LayoutGrid, Paintbrush, SwatchBook } from '@vben/icons';
import { useUserStore } from '@vben/stores';
import { NEmpty, NSpin } from 'naive-ui';
import { getGallery } from '#/api/gallery';

const userStore = useUserStore();
const router = useRouter();
const gallery = shallowRef<Gallery>();
const projects = computed<WorkbenchProjectItem[]>(() => {
  const data = gallery.value;
  if (!data) return [];
  return [
    { title: '模型', color: '#1fdaca', icon: LayoutGrid, content: `${data.models} 个模型`, group: '按模型查看', date: '', url: '/works?sort=model' },
    { title: 'LoRA', color: '#e18525', icon: SwatchBook, content: `${data.loras} 个 LoRA`, group: '查看关联作品', date: '', url: '/works?filter=loras' },
    { title: '画师', color: '#4daf1bc9', icon: Paintbrush, content: `${data.artists} 位画师`, group: '查看关联作品', date: '', url: '/works?filter=artists' },
  ];
});
const quickNavItems: WorkbenchQuickNavItem[] = [
  { title: '全部作品', color: '#1fdaca', icon: Grid, url: '/works' },
  { title: '待选模型', color: '#e18525', icon: ImagePlus, url: '/works?filter=unassigned' },
  { title: '未打标签', color: '#3fb27f', icon: SwatchBook, url: '/works?filter=untagged' },
];
function navTo(item: WorkbenchProjectItem | WorkbenchQuickNavItem) {
  if (item.url) void router.push(item.url);
}
const loading = shallowRef(true);
onMounted(async () => {
  try { gallery.value = await getGallery(); }
  finally { loading.value = false; }
});
</script>

<template>
  <div class="p-5">
    <NSpin :show="loading">
      <template v-if="gallery">
        <WorkbenchHeader :avatar="userStore.userInfo?.avatar">
          <template #title>你好，{{ userStore.userInfo?.realName }}</template>
          <template #description>图库更新于 {{ new Date(gallery.updated).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) }}（北京时间）</template>
          <template #actions>
            <div class="flex flex-col justify-center text-right">
              <span class="text-foreground/80">作品</span>
              <span class="text-2xl">{{ gallery.works.length }}</span>
            </div>
            <div class="mx-12 flex flex-col justify-center text-right md:mx-16">
              <span class="text-foreground/80">待发布修改</span>
              <span class="text-2xl">{{ gallery.pending }}</span>
            </div>
          </template>
        </WorkbenchHeader>
        <div class="mt-5 flex flex-col lg:flex-row">
          <div class="mr-4 w-full lg:w-3/5">
            <WorkbenchProject :items="projects" title="图库概览" @click="navTo" />
          </div>
          <div class="w-full lg:w-2/5">
            <WorkbenchQuickNav :items="quickNavItems" class="mt-5 lg:mt-0" title="快捷导航" @click="navTo" />
          </div>
        </div>
      </template>
      <NEmpty v-else-if="!loading" description="未能读取图库，请刷新重试" />
    </NSpin>
  </div>
</template>
