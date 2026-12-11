import { monitorTemplate } from './addProduct/templates/monitorTemplate';
import { monitorTemplateCZ } from './addProduct/templatesCZ/monitorTemplateCZ';
import { monitorTemplateSK } from './addProduct/templatesSK/monitorTemplateSK';
import { pcTemplateNew } from './addProduct/templates/pcTemplateNew';
import { pcTemplateCZ } from './addProduct/templatesCZ/pcTemplateCZ';
import { pcTemplateSK } from './addProduct/templatesSK/pcTemplateSK';
import { gamingTemplate } from './addProduct/templates/gamingTemplate';
import { gamingTemplateCZ } from './addProduct/templatesCZ/gamingTemplateCZ';
import { gamingTemplateSK } from './addProduct/templatesSK/gamingTemplateSK';
import { AndroidTemplate } from './addProduct/templates/androidTemplate';
import { AndroidTemplateCZ } from './addProduct/templatesCZ/androidTemplateCZ';
import { AndroidTemplateSK } from './addProduct/templatesSK/androidTemplateSK';
import { IOSTemplate } from './addProduct/templates/iosTemplate';
import { damagedLaptopTemplate } from './addProduct/templates/damagedLaptops';
import { formatPhoneMatrixGrade, phoneFieldForAttribute, type PhoneAttributeField } from './addProduct/phoneShoperAttributes';
import { createPcPortGroups } from './addProduct/pcPortGroups';
import { getCpuTypeDescription } from './addProduct/additionalDescriptions/pcAdditionalDescription';
import { additionalTranslationsCZ, additionalTranslationsSK, additionalTranslationsPL, conditionCZ, conditionSK } from './addProduct/additionalDescriptions/visualConditionDescriptions';
import { templateDictionaries } from './templateDescriptionCatalog';
import { backlightOn } from './addProduct/keyboardBacklight';
import { resolveShoperSelectValue } from './addProduct/allegroComponents/importShoperAttribute';
import { escapeCopy } from './templateCopy';
import type { Language, TemplateKey } from './templateSettings';
import type { Attribute } from './types';

export const normalizeName = (s:string) => s.trim().toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function templateInputs(values:Record<string,string>,catalog:Attribute[]) {
    const id = (i:number) => {
        const raw = values[i] ?? '', a = catalog.find(a=>Number(a.attribute_id)===i);
        return a && String(a.type)==='2' && a.options?.length ? resolveShoperSelectValue(a,raw) ?? '' : raw;
    };
    const named = (...names:string[]) => {
        for(const n of names) {
            const a = catalog.find(a=>normalizeName(a.name)===normalizeName(n));
            if(a) return id(Number(a.attribute_id));
        }
        return '';
    };
    return {get:(i:number)=>escapeCopy(id(i)),named:(...names:string[])=>escapeCopy(named(...names)),catalog};
}
type Inputs = ReturnType<typeof templateInputs>;
export function renderCatalogTemplate(key:TemplateKey, lang:Language, {get:g,named:n,catalog}:Inputs, title:string, category?:string) {
    const dict = templateDictionaries(key);
    const suffix = lang === 'pl' ? '' : lang.toUpperCase();
    const d = (table:string, value:string) => dict[table]?.[value] ?? '';
    if(key==='damaged-laptop' && lang==='pl') {
        const bios=backlightOn(g(912));
        return damagedLaptopTemplate(n('Model'),n('Producent'),n('Stan wizualny'),bios?'':'none',bios?'none':'',g(907),
            g(909)+' '+g(908),g(911)+' '+g(910),n('Karta graficzna'),n('Ekran'),n('Bateria'));
    }
    if (key === 'monitor') {
        const condition=n('Stan obudowy','Stan wizualny obudowy'), grade=g(856), ports=g(853), panel=g(852);
        const translate = (v:string,t:string) => lang==='pl' ? v+' ('+d(t,v)+')' : d(t+'_'+suffix,v);
        const info=n('Uwagi','Uwaga','Dodatkowa informacja','Dodatkowa informacja - 1');
        return ({pl:monitorTemplate,cz:monitorTemplateCZ,sk:monitorTemplateSK})[lang](g(846),title,g(847),translate(grade,'monitorVC'),g(849),
            translate(condition,'monitorCaseVC'),g(848),g(854),g(851),g(850),g(855),n('Kontrast'),ports,n('HDR'),n('Pivot')==='Tak'?'':'none',
            info?'<li>'+info+'</li>':'',panel==='IPS'?'':'none',panel==='TN'?'':'none',ports.split(',').map(p=>'<li>'+p.trim()+'</li>').join('\n'),
            n('Dodatkowe cechy'),backlightOn(n('Głośniki')),backlightOn(n('Ekran dotykowy')));
    }
    if (key === 'pc') {
        const series=g(762), prefix=/\bi[3579]$/i.exec(series)?.[0];
        const model=prefix?g(771).replace(new RegExp('^(?:Intel\\s+Core\\s+)?'+prefix+'\\s*-\\s*(?=\\d)','i'),''):g(771);
        const tr=lang==='pl'?additionalTranslationsPL:lang==='cz'?additionalTranslationsCZ:additionalTranslationsSK;
        const {casePorts,motherboardPorts,gpuPorts}=createPcPortGroups(g(869),g(1258),g(1255));
        const condition=n('Stan') || g(291), grade=g(894);
        const spec=[g(913),g(1245),g(773),g(774).replace(/^\s*(\d+(?:[.,]\d+)?)\s*GB\s*$/i,'$1'),g(768),g(763),g(766),
            lang==='pl'?g(775):tr[g(775)] ?? g(775),{casePorts,motherboardPorts,gpuPorts},n('Uwagi','Uwagi dodatkowe','Dodatkowe uwagi','Komentarz','Komentarze'),getCpuTypeDescription(series,lang),
            d('ramTypesDescriptions'+suffix,g(763)),d('diskTypesDescriptions'+suffix,g(773)),d('systemType'+suffix,g(768)),
            n('W zestawie','Wzestawie','Załączone wyposażenie','Wyposażenie','Zawartość zestawu'),'__BRAK_ZDJECIA__',d('desktopStatus'+suffix,condition),g(1246),g(1252),g(1247),g(1253),g(1251),
            tr[g(1250)] ?? g(1250),tr[g(1249)] ?? g(1249),tr[g(1248)] ?? g(1248)] as const;
        const extra=n('Dodatkowe cechy'), stand=n('Podstawka AIO');
        if(lang==='pl') return pcTemplateNew(title,grade,d('pcVC',grade),series,model,condition,...spec,backlightOn(g(1254)),extra,stand);
        const localizedGrade=d('pcCaseVC_'+suffix,grade);
        return lang==='cz'?pcTemplateCZ(title,localizedGrade,series,model,conditionCZ[condition]??condition,...spec,tr[g(1254)]??'',extra,stand)
            :pcTemplateSK(title,localizedGrade,series,model,conditionSK[condition]??condition,...spec,extra,stand);
    }
    if(key==='gaming') {
        const series=n('Seria','Seria procesora'),gpu=n('Chipset karty graficznej'),type=n('Rodzaj karty graficznej');
        const ram=n('Typ pamięci RAM'), disk=n('Typ dysku twardego');
        const find=(table:string,value:string)=>Object.keys(dict[table]??{}).find(k=>value.toLowerCase().includes(k.toLowerCase()))??'';
        const gpuKey=find('gaming_gpu',gpu),cpuKey=find('gaming_cpuTypesDescriptions',series),end=lang==='pl'?'':'_'+suffix;
        return ({pl:gamingTemplate,cz:gamingTemplateCZ,sk:gamingTemplateSK})[lang](n('Model procesora'),gpu,n('Producent płyty głównej')+' '+n('Model płyty głównej'),
            n('Moc zasilacza'),ram+' '+n('Wielkość pamięci RAM'),n('Typ obudowy'),n('Liczba rdzeni procesora'),n('Liczba wątków procesora'),
            n('Taktowanie maksymalne procesora'),n('Złącza obudowy')+n('Złącza zewnętrzne płyty głównej')+n('Złącza karty graficznej'),n('System operacyjny'),
            d('gaming_gpu'+end,type==='dedykowana'?gpuKey:'Integrated'),d('gaming_cpuTypesDescriptions'+end,cpuKey),gpuKey||'g_gpui',series.includes('Intel')?'g_cpu_intel':'g_cpu_amd',
            d('gaming_ramTypesDescriptions'+end,ram),d('gaming_diskTypesDescriptions'+end,disk),disk+' '+n('Pojemność dysku'),
            disk.includes('NVMe')?'g_disk_nvme':disk.includes('SSD (M.2)')?'g_disk_m2':'g_disk_ssd',series,type,n('Uwagi'),n('Komponenty'),
            backlightOn(n('Ray tracing')),n('Model zasilacza'),n('Model pamięci RAM'),n('Model obudowy'),n('Chłodzenie CPU'),
            n('Zestaw') || (String(category)==='321'?'brak':''), backlightOn(n('Wyłącz grafiki z grami')),backlightOn(n('System nie aktywowany','System nieaktywowany')));
    }
    if(key==='ios'||key==='android') {
        if(key==='ios' && lang!=='pl') return null;
        const field=(f:PhoneAttributeField)=>{const a=catalog.find(a=>phoneFieldForAttribute(a)===f);return a?g(Number(a.attribute_id)):'';};
        const on=(f:PhoneAttributeField)=>backlightOn(field(f));
        const grade=field('matrixGrade'), matrix=formatPhoneMatrixGrade(grade,d('monitorVC'+(suffix?'_'+suffix:''),grade));
        const render=key==='ios'?IOSTemplate:({pl:AndroidTemplate,cz:AndroidTemplateCZ,sk:AndroidTemplateSK})[lang];
        return render(field('additionalInfo'),on('G5'),on('NFC'),on('wirelessCharging'),on('dualSim'),on('waterproof'),field('screenName'),field('screen'),
            key==='ios'?'Stan matrycy - '+matrix:matrix,field('resolution'),field('diagonal'),on('lens_ultraWide'),on('lens_tele'),on('lens_lidar'),
            key==='ios'?(String(category)==='314'?'Iphone':'Ipad'):'',field('backCamera'),field('frontCamera'));
    }
    return null;
}
