// Learner settings that live only in this browser. Cleared at sign-out so the next person starts fresh.
export const DEVICE_SETTING_KEYS = ['hue-username', 'hue-language', 'hue-background', 'hue-proficiency', 'hue-settings-at'] as const;

export const clearDeviceSettings = (store: Pick<Storage, 'removeItem'>) => {
  DEVICE_SETTING_KEYS.forEach(key => store.removeItem(key));
};
