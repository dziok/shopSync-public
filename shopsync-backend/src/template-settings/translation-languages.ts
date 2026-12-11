import { readFile } from 'fs/promises';
import { join } from 'path';

export type TranslationLanguages = { CS:boolean; SK:boolean };
export const defaultLanguages:TranslationLanguages={CS:true,SK:true};

export async function readTranslationLanguages():Promise<TranslationLanguages> {
  try {
    const data=JSON.parse(await readFile(join(process.cwd(),'template-settings.json'),'utf8'));
    return {CS:data.translationLanguages?.CS!==false,SK:data.translationLanguages?.SK!==false};
  } catch(error) {
    if(error.code==='ENOENT')return defaultLanguages;
    throw error;
  }
}

export function localeEnabled(locale:string,languages:TranslationLanguages) {
  switch(locale.toLowerCase().split(/[-_]/)[0]){
    case 'cz': case 'cs':return languages.CS;
    case 'sk':return languages.SK;
    default:return true;
  }
}

export async function filterShoperLanguages(payload:Record<string,any>) {
  if(!payload.translations)return;
  const languages=await readTranslationLanguages();
  const entries=Object.entries(payload.translations).filter(([locale])=>localeEnabled(locale,languages));
  if(entries.length)payload.translations=Object.fromEntries(entries);
  else delete payload.translations;
}
