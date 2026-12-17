import { defineOverridesPreferences } from '@vben/preferences';

export const overridesPreferences = defineOverridesPreferences({
  app: {
    name: import.meta.env.VITE_APP_TITLE,
    accessMode: 'backend',
    defaultHomePath: '/dashboard/workspace',
    defaultAvatar: '/favicon.ico',
  },
  logo: { source: '/favicon.ico' },
  copyright: { enable: false, icp: '', icpLink: '' },
  widget: { notification: false },
});
