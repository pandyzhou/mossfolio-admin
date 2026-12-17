<script lang="ts" setup>
import { watchEffect } from 'vue';
import { useWatermark } from '@vben/hooks';
import { BasicLayout } from '@vben/layouts';
import { preferences, usePreferences } from '@vben/preferences';

const { isDark } = usePreferences();
const { destroyWatermark, updateWatermark } = useWatermark();
watchEffect(() => {
  if (!preferences.app.watermark) {
    destroyWatermark();
    return;
  }
  const color = isDark.value ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
  void updateWatermark({
    advancedStyle: {
      type: 'linear',
      colorStops: [{ offset: 0, color }, { offset: 1, color }],
    },
    content: preferences.app.watermarkContent || 'Mossfolio',
  });
});
const reload = () => window.location.reload();
</script>

<template>
  <BasicLayout @clear-preferences-and-logout="reload" />
</template>
