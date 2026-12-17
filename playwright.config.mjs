import './scripts/ci-only.mjs'
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 60000,
  use: { screenshot: 'only-on-failure' },
})
