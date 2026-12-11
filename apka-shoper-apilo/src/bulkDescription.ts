import { mergeTemplateSections } from './mergeTemplateSections';
import { keyboardDescriptionNote } from './addProduct/keyboardDescriptionNote';
import { parseFragment, type DefaultTreeAdapterTypes } from 'parse5';
import { LaptopTemplateNew } from './addProduct/templates/laptopTemplateNew';
import { LaptopTemplateCZ } from './addProduct/templatesCZ/laptopTemplateCZ';
import { LaptopTemplateSK } from './addProduct/templatesSK/laptopTemplateSK';
import { backlightNames, backlightNote, backlightOn } from './addProduct/keyboardBacklight';
import { templateDictionaries } from './templateDescriptionCatalog';
import { escapeCopy } from './templateCopy';
import { templateInputs, renderCatalogTemplate, normalizeName as norm } from './bulkTemplateRender';
import type { Attribute as ShoperAttribute } from './types';
import { applyDescriptionSettings, type Language, type TemplateKey, type TemplateSettingsFile } from './templateSettings';

type Attribute = { id: number; name: string; group?: number };
type Product = { before?: string | null; values?: Record<string,string>; name?: string; titles?:Record<string,string>; code?: string; categoryId?: string };
const languages: Record<string,Language> = {pl_PL:'pl', cs_CZ:'cz', sk_SK:'sk'};
const manual = 'Sprawdź, czy opis wymaga zmiany. Nie rozpoznano jednoznacznego powiązania.';

function laptop(values: Record<string,string>, catalog: ShoperAttribute[], lang: Language) {
    const {get,named:field} = templateInputs(values,catalog);
    const named = (name:string, fallback = '') => field(name) || fallback;
    const dict = templateDictionaries('laptop-new');
    const suffix = lang === 'pl' ? '' : lang.toUpperCase();
    const lookup = (key:string, value:string) => dict[key + suffix]?.[value] ?? value;
    const os = get(178), keyboard = field('Układ klawiatury') || get(824) || get(340);
    const trimGrade=(v:string,skip:string)=>backlightOn(named(skip))?v.split(/ - | na /)[0].trim():v;
    const args = [os, get(172), get(816), get(821), get(176), get(822), get(341), get(174), get(169),
        backlightOn(get(330)), backlightOn(named('Libre Office','1')), lookup('batteryDescription',get(825)),
        trimGrade(lookup('matrixGradeDescriptios',get(315)),'bez opisu matrycy'), trimGrade(lookup(lang === 'pl' ? 'GradeDescriptios' : 'GradeDescriptions',named('Stan wizualny',get(314))),'bez opisu obudowy'),
        lookup('keyboardDescription',keyboard), os.includes('Windows 11'), os.includes('Windows 10'), os.includes('macOS'),
        values[catalog.find(a=>norm(a.name)===norm('Dodatkowy opis klawiatury'))?.attribute_id ?? -1] ?? '',named('Dodatkowy opis obudowy'),named('Dodatkowy opis matrycy'),
        named('Ekran dotykowy',get(171)),backlightOn(get(328))] as const;
    const backlight=backlightOn(field(...backlightNames,'Klawiatura'));
    return lang === 'pl' ? LaptopTemplateNew(...args,backlightOn(named('Informacja o Windows 11')),backlightOn(named('Informacja o haśle BIOS')),backlight)
        : lang === 'cz' ? LaptopTemplateCZ(...args,backlight) : LaptopTemplateSK(...args,backlight);
}

type El = DefaultTreeAdapterTypes.Element;
// Locate disk fields by their template roles; keep offsets into the original
// HTML so Shoper formatting and unrelated hand-written content stay intact.
function pcDiskParts(html:string) {
    const all=(root:DefaultTreeAdapterTypes.ParentNode):El[]=>root.childNodes.flatMap(n=>'tagName' in n?[n,...all(n)]:[]);
    const unique=(els:El[])=>els.length===1?els[0]:undefined;
    const cls=(e:El)=>e.attrs.find(a=>a.name==='class')?.value.split(/\s+/)??[];
    const normText=(s:string)=>s.replace(/\s+/g,' ').trim();
    const scalar=(e:El)=>normText(e.childNodes.map(n=>'value' in n?n.value:'').join(''));
    const els=all(parseFragment(html,{sourceCodeLocationInfo:true}));
    const dt=unique(els.filter(e=>e.tagName==='dt' && /^(Dysk|Disk)$/i.test(scalar(e))));
    const siblings=dt?.parentNode?.childNodes.filter((e):e is El=>'tagName' in e)??[];
    const dd=dt?siblings[siblings.indexOf(dt)+1]:undefined;
    if(dd?.tagName!=='dd')return null;
    const tag=unique(els.filter(e=>cls(e).includes('pc_spec_tag') && scalar(e)===scalar(dd)));
    const box=unique(els.filter(e=>cls(e).includes('poleasingowe_boxes') && cls(e).some(c=>c.startsWith('disk_'))));
    if(!box || !tag)return null;
    const children=all(box);
    const inner=(e?:El)=>{
        const loc=e?.sourceCodeLocation;
        if(!loc?.startTag || !loc.endTag)return null;
        return {start:loc.startTag.endOffset,end:loc.endTag.startOffset};
    };
    const classLoc=box.sourceCodeLocation?.attrs?.class;
    return [inner(tag),inner(dd),inner(unique(children.filter(e=>e.tagName==='h3'))),
        inner(unique(children.filter(e=>cls(e).includes('poleasingowe_p2')))),
        classLoc?{start:classLoc.startOffset,end:classLoc.endOffset}:null];
}

function mergePcDisk(stored:string,before:string,after:string) {
    const s=pcDiskParts(stored),a=pcDiskParts(before),b=pcDiskParts(after);
    if(!s||!a||!b)return null;
    const changes:{start:number;end:number;text:string}[]=[];
    const modelChanges:typeof changes=[];
    const normalized=(v:string)=>v.trim().replace(/\s+/g,' ');
    for(let i=0;i<a.length;i++){
        const from=a[i],to=b[i],target=s[i];
        if(!from||!to||!target)return null;
        const old=before.slice(from.start,from.end),text=after.slice(to.start,to.end);
        if(old===text)continue;
        modelChanges.push({...from,text});
        const actual=normalized(stored.slice(target.start,target.end));
        if(actual===normalized(text))continue;
        if(actual!==normalized(old))return null;
        changes.push({...target,text});
    }
    const replace=(html:string,parts:typeof changes)=>parts.sort((x,y)=>y.start-x.start)
        .reduce((out,p)=>out.slice(0,p.start)+p.text+out.slice(p.end),html);
    return replace(before,modelChanges)===after?replace(stored,changes):null;
}

function gradeParagraph(html:string,icon:string) {
    const elements=(root:DefaultTreeAdapterTypes.ParentNode):El[] => root.childNodes.flatMap(node=>
        'tagName' in node ? [node,...elements(node)] : []);
    const attribute=(e:El,k:string)=>e.attrs.find(a=>a.name===k)?.value ?? '';
    const has=(e:El,c:string)=>attribute(e,'class').split(/\s+/).includes(c);
    const boxes=elements(parseFragment(html,{sourceCodeLocationInfo:true})).filter(el=>has(el,'laptop_gradeBox') &&
        elements(el).some(img=>img.tagName==='img' && attribute(img,'src').endsWith(icon)));
    const paragraphs=boxes.length===1 ? elements(boxes[0]).filter(el=>el.tagName==='p' && has(el,'grade_p')) : [];
    return paragraphs.length===1 ? {paragraph:paragraphs[0],elements,has} : null;
}

function matrixText(html:string) {
    const node=gradeParagraph(html,'include-matrixGrade2.svg')?.paragraph;
    if(!node?.sourceCodeLocation?.startTag || !node.sourceCodeLocation.endTag) return null;
    const br=node.childNodes.findIndex(n=>'tagName' in n && n.tagName==='br');
    const prefix=br<0?node.childNodes:node.childNodes.slice(0,br);
    if(prefix.some(n=>n.nodeName!=='#text')) return null;
    const start=node.sourceCodeLocation.startTag.endOffset;
    const end=br<0?node.sourceCodeLocation.endTag.startOffset:node.childNodes[br].sourceCodeLocation?.startOffset;
    return end===undefined?null:{start,end,text:html.slice(start,end)};
}

function updateKeyboardNote(html:string,before:string,value:string) {
    const block=gradeParagraph(html,'include-keyboard2.svg');
    if(!block)return null;
    const {paragraph,has}=block;
    const nodes=paragraph.childNodes;
    const markers=nodes.filter((n):n is El=>'tagName' in n && has(n,'ss-keyboard-note'));
    const marker=markers[0];
    if(marker){
        const loc=marker.sourceCodeLocation;
        if(markers.length!==1 || !loc?.endTag || marker.childNodes.some(n=>n.nodeName!=='#text'))return null;
        return html.slice(0,loc.startOffset)+keyboardDescriptionNote(value)+html.slice(loc.endOffset);
    }
    const index=nodes.findIndex(n=>'tagName' in n && n.tagName==='br');
    const br=nodes[index]?.sourceCodeLocation, next=nodes[index+1];
    const end=paragraph.sourceCodeLocation?.endTag;
    if(!end)return null;
    if(!br){
        const offset=nodes.find(n=>'tagName' in n && has(n,'ss-keyboard-backlight'))?.sourceCodeLocation?.startOffset ?? end.startOffset;
        return html.slice(0,offset)+'<br>'+keyboardDescriptionNote(value)+html.slice(offset);
    }
    if(next && 'value' in next && next.sourceCodeLocation && next.value.trim()){
        if(next.value.trim()===value.trim())return html;
        if(next.value.trim()===before.trim())return html.slice(0,next.sourceCodeLocation.startOffset)+keyboardDescriptionNote(value)+html.slice(next.sourceCodeLocation.endOffset);
    }
    const separator=next && ('value' in next ? next.value.trim() : 'tagName' in next && !has(next,'ss-keyboard-backlight')) ? '<br>' : '';
    return html.slice(0,br.endOffset)+keyboardDescriptionNote(value)+separator+html.slice(br.endOffset);
}

function updateBacklight(html:string, lang:Language, enabled:boolean) {
    const block=gradeParagraph(html,'include-keyboard2.svg');
    if(!block) return null;
    const {paragraph,elements,has}=block, location=paragraph.sourceCodeLocation;
    const markers=elements(paragraph).filter(el=>has(el,'ss-keyboard-backlight'));
    if(!location?.endTag || !location.startTag || markers.length>1) return null;
    const marker=markers[0]?.sourceCodeLocation;
    const remaining = marker ? html.slice(location.startTag.endOffset,marker.startOffset)+html.slice(marker.endOffset,location.endTag.startOffset)
        : html.slice(location.startTag.endOffset,location.endTag.startOffset);
    if (/podświetl|podsvícen|podsvieten/i.test(remaining)) return null;
    if (!!marker === enabled) return html;
    if(marker) return html.slice(0,marker.startOffset)+html.slice(marker.endOffset);
    const offset=location.endTag.startOffset;
    return html.slice(0,offset)+backlightNote(lang,true)+html.slice(offset);
}

export function proposeDescription(html:string, locale:string, product:Product, attr:Attribute, value:string, settings?:TemplateSettingsFile | null,catalog:ShoperAttribute[] = [],localized?:{before:string;value:string},displayValues:Record<string,string>={}) {
    const lang = languages[locale], group = Number(attr.group);
    const key:TemplateKey = html.includes('damagedLaptops_section') ? 'damaged-laptop' :
        ({9:'laptop-new',47:'pc',65:'gaming',50:'monitor'} as const)[group] ??
        (group===16 && /androidLogo\.png/i.test(html)?'android':group===16 && /\/ios\.png/i.test(html)?'ios':'custom');
    if (!lang || !product.values) return {html,warning:manual};
    const old = {...product.values,[attr.id]:product.before ?? ''}, next = {...old,[attr.id]:value};
    const name = norm(attr.name);
    const config=settings?.templates[key];
    const customDependency=config && [...config.description.rules,...Object.values(config.description.blocks ?? {})]
        .some(r=>r.field==='attribute' && String(r.attributeId)===String(attr.id));
    let updated:string | null = html;
    let recognized = false;
    if(key==='laptop-new' && (lang==='pl'||localized) && name==='dodatkowy opis klawiatury' && !customDependency) {
        updated=updateKeyboardNote(html,localized?.before??product.before??'',localized?.value??value);
        recognized=true;
    } else if (key === 'laptop-new' && (backlightNames.some(n => norm(n) === name) || (name==='klawiatura' && ['podświetlana','zwykła'].includes(value.trim().toLowerCase()))) && !customDependency) {
        if (!['1','0','true','false','tak','nie','on','off','podświetlana','niepodświetlana','zwykła'].includes(value.trim().toLowerCase())) return {html,warning:manual};
        updated = updateBacklight(html,lang,backlightOn(value));
        recognized = true;
    } else if (key) {
        if (!localized && lang !== 'pl' && /^(dodatkowy opis|uwagi|dodatkowe cechy)/.test(name)) return {html,warning:'Przetłumacz dodatkowy opis przed zatwierdzeniem.'};
        const render=(values:Record<string,string>)=>{
            const display={...values,...displayValues,...(localized?{[attr.id]:values===old?localized.before:localized.value}:{})};
            const raw=key==='laptop-new'?laptop(display,catalog,lang):renderCatalogTemplate(key,lang,templateInputs(display,catalog),escapeCopy(product.titles?.[locale]??product.name??''),product.categoryId);
            return raw && config?applyDescriptionSettings(raw,lang,{attributes:values,code:product.code,name:product.name,category_id:product.categoryId},config,key):raw;
        };
        const a=render(old), b=render(next);
        if(a && b) {
            recognized=a!==b;
            updated=mergeTemplateSections(html,a,b);
            if(updated===null && key==='pc' && (attr.id===773 || attr.id===774))
                updated=mergePcDisk(html,a,b);
            if(key==='laptop-new' && attr.id===315 && !customDependency && (!recognized || updated===null)) {
                const current=matrixText(html), desired=matrixText(b);
                const dictionary=templateDictionaries(key)['matrixGradeDescriptios'+(lang==='pl'?'':lang.toUpperCase())];
                const tidy=(s:string)=>s.trim().replace(/\s+/g,' ');
                if(current && desired && desired.text.trim() && Object.prototype.hasOwnProperty.call(dictionary??{},value)) {
                    if(tidy(current.text)===tidy(desired.text)) { recognized=true; updated=html; }
                    else if([matrixText(a)?.text ?? '',...Object.values(dictionary)].some(v=>tidy(v)===tidy(current.text))) {
                        recognized=true;
                        updated=html.slice(0,current.start)+desired.text+html.slice(current.end);
                    }
                }
            }
            if(updated?.includes('__BRAK_ZDJECIA__')) updated=null;
        }
    }
    if (updated !== null && key === 'custom' && customDependency && config) {
        const render = (values:Record<string,string>) => applyDescriptionSettings('<hr>',lang,
            {attributes:values,code:product.code,name:product.name,category_id:product.categoryId},config,key);
        // Settings insert complete managed blocks before/after the base description.
        const a = render(old).split('<hr>'), b = render(next).split('<hr>');
        if (a.length !== 2 || b.length !== 2) updated = null;
        else for (const i of [0,1]) {
            if (updated === null || a[i] === b[i]) continue;
            recognized = true;
            if (!a[i]) updated = i === 0 ? b[i] + updated : updated + b[i];
            else if (updated.includes(a[i]) && updated.indexOf(a[i]) === updated.lastIndexOf(a[i])) updated = updated.replace(a[i],() => b[i]);
            else updated = null;
        }
    }
    const checkAssessment = updated !== html && html.includes('ss-assessment-chart') && /procesor|dysk|pamięci|grafi|ram|chipset/i.test(attr.name);
    return {html:updated ?? html,warning:updated === null ? 'Zmieni się tylko atrybut. Nie udało się jednoznacznie dopasować sekcji w zapisanym opisie; jej treść pozostanie bez zmian.' :
        checkAssessment ? 'Sprawdź ocenę zastosowań AI po zmianie podzespołu. Nie została przeliczona.' : recognized ? '' : manual};
}
