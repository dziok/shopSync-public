export type TranslationLanguages={CS:boolean;SK:boolean};
export const defaultLanguages:TranslationLanguages={CS:true,SK:true};
let active=defaultLanguages;
export const setTranslationLanguages=(value?:TranslationLanguages)=>{active=value??defaultLanguages;};
export function languageEnabled(locale:string){
    if(locale==='cs_CZ'||locale==='CS')return active.CS;
    if(locale==='sk_SK'||locale==='SK')return active.SK;
    return true;
}
