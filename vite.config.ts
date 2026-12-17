import './scripts/ci-only.mjs'
import { defineConfig } from '@vben/vite-config';

export default defineConfig(async () => ({
  application: { archiver: false },
}));
