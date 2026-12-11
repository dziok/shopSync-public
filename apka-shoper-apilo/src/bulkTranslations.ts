import { handleTranslateCZ, handleTranslateSK } from './backendQueries/translate';
import { translateAdditionalFeatures } from './addProduct/additionalFeatures';

const aliases:Record<string,string[]> = {
    'Uwagi':['Uwaga','Uwagi do produktu','Dodatkowe informacje','Uwagi dodatkowe','Dodatkowe uwagi','Komentarz','Komentarze','Dodatkowa informacja','Dodatkowa informacja - 1'],
    'W zestawie':['wzestawie','Załączone wyposażenie','Wyposażenie','Zawartość zestawu'],
    'Dodatkowe cechy':[], 'Dodatkowy opis klawiatury':[], 'Dodatkowy opis matrycy':[], 'Dodatkowy opis obudowy':[],
};
const normalize=(s:string)=>s.trim().toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function translationField(name:string) {
    return Object.keys(aliases).find(key=>[key,...aliases[key]].some(s=>normalize(s)===normalize(name)));
}

export function bulkTranslator() {
    const cache=new Map<string,string>();
    return async (locale:string,field:string,text:string)=>{
        const translate=async (input:string)=>{
            if(!input.trim())return '';
            const key=JSON.stringify([locale,input]);
            if(cache.has(key))return cache.get(key)!;
            const result=await (locale==='cs_CZ'?handleTranslateCZ:handleTranslateSK)(input);
            if(!result?.trim())throw new Error('Nie udało się przetłumaczyć pola „'+field+'” ('+locale+'). Ponów podgląd.');
            cache.set(key,result);
            return result;
        };
        return field==='Dodatkowe cechy'?translateAdditionalFeatures(text,translate):translate(text);
    };
}
