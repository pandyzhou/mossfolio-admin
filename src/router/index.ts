import type { RouteRecordRaw } from 'vue-router';
import { defineComponent, h } from 'vue';
import { createRouter, createWebHashHistory } from 'vue-router';
import { preferences } from '@vben/preferences';
import { useAccessStore } from '@vben/stores';
import { generateMenus, startProgress, stopProgress } from '@vben/utils';
import BasicLayout from '../layouts/basic.vue';
import { tabs } from '../studio';

// A distinct component name per route lets Vben keep each tab's filters and position.
const pages: RouteRecordRaw[] = tabs.map(([id, title, icon], order) => ({
  name: id,
  path: '/' + id,
  meta: { title, icon, order, affixTab: id === 'works', keepAlive: true },
  component: async () => {
    const { default: Studio } = await import('../views/Studio.vue');
    return defineComponent({ name: id, setup: () => () => h(Studio, { tab: id }) });
  },
}));
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'Root', redirect: '/works', component: BasicLayout, children: pages, meta: { title: '首页', hideInBreadcrumb: true } },
    { path: '/:pathMatch(.*)*', redirect: '/works' },
  ],
  scrollBehavior: (_, __, saved) => saved ?? { top: 0 },
});

const loaded = new Set<string>();
router.beforeEach((to) => {
  // The existing private transport and Hono middleware enforce access on every request.
  const access = useAccessStore();
  if (!access.isAccessChecked) {
    access.setAccessMenus(generateMenus(pages, router));
    access.setAccessRoutes(pages);
    access.setIsAccessChecked(true);
  }
  to.meta.loaded = loaded.has(to.path);
  if (!to.meta.loaded && preferences.transition.progress) startProgress();
});
router.afterEach((to) => {
  loaded.add(to.path);
  stopProgress();
});
export { router };
