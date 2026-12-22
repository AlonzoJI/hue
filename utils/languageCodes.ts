// BCP 47 codes for the languages in the picker, for lang attributes and speech voices.
const LANGUAGE_CODES: Record<string, string> = {
  English: 'en',
  Spanish: 'es',
  French: 'fr',
  German: 'de',
  Italian: 'it',
  Japanese: 'ja',
  'Mandarin Chinese': 'zh',
  Portuguese: 'pt',
  Russian: 'ru',
  Hindi: 'hi',
  Arabic: 'ar',
  Yoruba: 'yo',
};

export const languageCode = (language: string) => LANGUAGE_CODES[language] ?? 'und';
