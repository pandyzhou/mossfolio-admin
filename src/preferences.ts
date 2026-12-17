import { defineOverridesPreferences } from '@vben/preferences';

export const overridesPreferences = defineOverridesPreferences({
  app: {
    name: 'Mossfolio',
    defaultHomePath: '/works',
    defaultAvatar: '/favicon.ico',
    enableCheckUpdates: false,
    watermarkContent: 'Mossfolio',
  },
  logo: { source: '/favicon.ico' },
  copyright: { enable: false, icp: '', icpLink: '' },
  shortcutKeys: { globalLockScreen: false, globalLogout: false },
  widget: { notification: false, lockScreen: false, languageToggle: false },
});
