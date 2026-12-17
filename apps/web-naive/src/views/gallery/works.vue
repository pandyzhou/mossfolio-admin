<script setup lang="ts">
import type { DataTableColumns } from 'naive-ui';
import type { Gallery, Work } from '#/api/gallery';

import { computed, h, onMounted, shallowRef } from 'vue';
import { useRoute } from 'vue-router';
import { Page } from '@vben/common-ui';
import { NDataTable, NImage } from 'naive-ui';
import { getGallery } from '#/api/gallery';

const gallery = shallowRef<Gallery>();
const columns: DataTableColumns<Work> = [
  {
    key: 'thumb', title: '预览', width: 96,
    render: (work) => h(NImage, {
      alt: work.title, src: work.thumb, width: 58, height: 72, objectFit: 'contain',
    }),
  },
  { key: 'title', title: '作品名称', sorter: 'default' },
  { key: 'model', title: '模型', sorter: 'default' },
  { key: 'loras', title: 'LoRA', render: (work) => work.loras.join('、') || '—' },
  { key: 'artists', title: '画师', render: (work) => work.artists.join('、') || '—' },
  { key: 'tags', title: '标签', render: (work) => work.tags.join('、') || '—' },
];
const route = useRoute();
const loading = shallowRef(true);
const rows = computed(() => {
  const all = gallery.value?.works ?? [];
  switch (route.query.filter) {
    case 'unassigned': return all.filter(work => work.unassigned);
    case 'untagged': return all.filter(work => work.tags.length === 0);
    case 'artists': return all.filter(work => work.artists.length > 0);
    case 'loras': return all.filter(work => work.loras.length > 0);
  }
  return route.query.sort === 'model'
    ? [...all].sort((a, b) => a.model.localeCompare(b.model, 'zh-CN'))
    : all;
});
const description = computed(() => {
  if (loading.value) return '读取图库中';
  if (!gallery.value) return '未能读取图库，请刷新重试';
  return `共 ${rows.value.length} 幅作品 · 只读`;
});

onMounted(async () => {
  try { gallery.value = await getGallery(); }
  finally { loading.value = false; }
});
</script>

<template>
  <Page :description="description" title="作品列表">
    <template #extra>
      <RouterLink v-if="route.query.filter || route.query.sort" class="vben-link" to="/works">全部作品</RouterLink>
    </template>
    <NDataTable
      :key="route.fullPath"
      :columns="columns"
      :data="rows"
      :loading="loading"
      :pagination="{ pageSize: 20 }"
      :row-key="(work: Work) => work.id"
      :scroll-x="840"
    />
  </Page>
</template>
