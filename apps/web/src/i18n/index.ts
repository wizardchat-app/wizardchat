import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { STORAGE_KEY_LANGUAGE, STORAGE_KEY_MIRROR_RTL } from '@/const/storageKeys';
import { LOCALES, detectBrowserLanguage } from '@/i18n/languages';

const STORAGE_KEY = STORAGE_KEY_LANGUAGE;
const savedLang = localStorage.getItem(STORAGE_KEY) ?? detectBrowserLanguage();

export function applyDocumentDirection(lng: string = i18n.language) {
  const mirror = localStorage.getItem(STORAGE_KEY_MIRROR_RTL) !== 'false';
  document.documentElement.lang = lng;
  document.documentElement.dir = mirror ? i18n.dir(lng) : 'ltr';
}

i18n.on('languageChanged', applyDocumentDirection);

void i18n.use(initReactI18next).init({
  resources: Object.fromEntries(
    Object.entries(LOCALES).map(([code, translation]) => [code, { translation }])
  ),
  lng: savedLang,
  fallbackLng: 'en',
  returnEmptyString: false,
  interpolation: {
    escapeValue: false,
  },
});

export { STORAGE_KEY };
export default i18n;
