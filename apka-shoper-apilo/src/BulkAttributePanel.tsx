import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Eye, Plus, Search, X } from 'lucide-react';
import { API_URL } from './config';
import { getApiErrorMessage } from './backendQueries/apiErrorMessage';
import { proposeDescription } from './bulkDescription';
import { bulkTranslator, translationField } from './bulkTranslations';
import type { TemplateSettingsFile } from './templateSettings';
import type { Attribute } from './types';
import './bulkAttributes.css';
import type { RelatedProductPack } from './relatedProductsSelect';

const endpoint = API_URL + '/shoper-bulk-attributes';
type Hit = { id: number; name: string; code?: string; type?: string; group?: number; options?: string[] };
type Status = 'ready' | 'missing' | 'unchanged' | 'blocked' | 'error' | 'saved' | 'unverified' | 'reviewed';
type Row = { id: number; name?: string; code?: string; before?: string | null; status: Status; revision?: string; selected: boolean; message?: string;
    storefront?:string; edited?:boolean;
    edits?:{attrId:number;name:string;type?:string;before:string|null;value:string;status:Status}[];
    descriptions?:Record<string,string>; proposed?:Record<string,string>; warnings?:Record<string,string> };
const labels: Record<Status, string> = { reviewed:'Zatwierdzono bez zmian', ready: 'Do zmiany', missing: 'Wymaga Twojej weryfikacji', unchanged: 'Bez zmian',
    blocked: 'Nie potwierdzono przypisania atrybutu', error: 'Błąd', saved: 'Zapis potwierdzony', unverified: 'Zapis niepotwierdzony' };
const selectable = (row: Row) => row.status === 'ready' || row.status === 'missing' ||
    (row.status === 'unchanged' && Object.keys(row.warnings ?? {}).length > 0);
const reviewOnly = (row:Row) => row.status==='unchanged' && Object.entries(row.proposed ?? {}).every(([lang,html])=>html===row.descriptions?.[lang]);
const tokens = (text: string) => text.trim().split(/[\s,;]+/).filter(Boolean);
const validId = (s: string) => /^\d+$/.test(s) && Number.isSafeInteger(Number(s)) && Number(s) > 0;
const display = (value: string | null | undefined, type?: string) => value == null ? 'Nie odczytano' : value === '' ? 'Pusta wartość' :
    type === '1' ? ({ '0': 'Nie', '1': 'Tak' }[value] ?? value) : value;

function Lookup({ kind, authToken, onPick, picked, groups }: { kind: 'products' | 'attributes'; authToken: string; groups?:string;
    onPick: (items: Hit[]) => void; picked: number[] }) {
    const [q, setQ] = useState('');
    const [page, setPage] = useState(1);
    const [result, setResult] = useState<{ list: Hit[]; pages: number } | null>(null);
    const [error, setError] = useState('');
    useEffect(() => {
        const abort = new AbortController();
        if (q.trim().length < 2) return;
        const timer = setTimeout(async () => {
            try {
                const { data } = await axios.get(endpoint + '/search/' + kind, { signal: abort.signal,
                    headers: { Authorization: 'Bearer ' + authToken }, params: { q, page, groups } });
                if (!abort.signal.aborted) setResult(data);
            } catch (e) { if (!abort.signal.aborted) setError(getApiErrorMessage(e, 'Wyszukiwanie nie powiodło się.')); }
        }, 350);
        return () => { abort.abort(); clearTimeout(timer); };
    }, [q, page, kind, authToken, groups]);
    const clear = () => { setResult(null); setError(''); };
    const products = kind === 'products';
    const inputLabel = products ? 'Szukaj po nazwie produktu' : 'Szukaj atrybutu';
    return <div className="ba-lookup">
        <label>{inputLabel}<span className="ba-search"><Search size={16}/><input value={q}
            placeholder={products ? 'np. ThinkPad T480' : 'np. Podświetlenie klawiatury'}
            onChange={e => { clear(); setPage(1); setQ(e.target.value); }}/></span></label>
        {error && <p role="alert">{error}</p>}
        {q.trim().length >= 2 && !result && !error && <small role="status">Wyszukiwanie…</small>}
        {result && <div className="ba-results">
            {!result.list.length && <small>Brak wyników</small>}
            {!!result.list.length && products && <button type="button" onClick={() => onPick(result.list)}>Dodaj wyniki z tej strony ({result.list.length})</button>}
            {result.list.map(hit => <button type="button" key={hit.id} disabled={picked.includes(hit.id) || (!products && !['0','1','2'].includes(hit.type ?? ''))}
                onClick={() => { onPick([hit]); if (!products) { clear(); setQ(''); } }}>
                {picked.includes(hit.id) ? <Check size={15}/> : <Plus size={15}/>}<span>{hit.name} <small>#{hit.id}
                    {hit.code && ' · ' + hit.code}{hit.group && ' · grupa ' + hit.group}</small></span></button>)}
            {result.pages > 1 && <div className="ba-pages">
                <button aria-label="Poprzednia strona" disabled={page === 1} onClick={() => {clear(); setPage(page - 1);}}><ChevronLeft size={16}/></button>
                {page} / {result.pages}<button aria-label="Następna strona" disabled={page >= result.pages} onClick={() => {clear(); setPage(page + 1);}}><ChevronRight size={16}/></button>
            </div>}
        </div>}
    </div>;
}

export default function BulkAttributePanel({ authToken, settings }: { authToken: string; settings?:TemplateSettingsFile | null }) {
    const [ids, setIds] = useState('');
    const [packsMode,setPacksMode]=useState(false);
    const [fields,setFields]=useState<{attr:Hit;value:string}[]>([]);
    const complete=fields.length>0 && fields.every(f=>f.value.trim());
    const [rows, setRows] = useState<Row[]>([]);
    const [manual,setManual] = useState(true);
    const [progress, setProgress] = useState('');
    const [notice, setNotice] = useState('');
    const [groups, setGroups] = useState<number[]>([]);
    const [catalog,setCatalog] = useState<Attribute[]>([]);
    const active = useRef(false);
    const [translate]=useState(bulkTranslator);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const parts = tokens(ids);
    const invalid = parts.filter(s => !validId(s));
    const idsToRead = [...new Set(parts.filter(validId).map(Number))];
    const selected = rows.filter(r => r.selected && selectable(r));
    const reset = () => { setRows([]); setNotice(''); };
    const headers = { Authorization: 'Bearer ' + authToken };
    const change = { changes: fields.map(({attr,value})=>({attributeId:attr.id,value})) };
    const changeProducts = (next:string) => {
        setIds(next); setGroups([]); setCatalog([]); setFields([]); reset();
    };
    const loadGroups = async () => {
        if (active.current || invalid.length || !idsToRead.length) return;
        active.current = true;
        setProgress('Dopasowywanie grup atrybutów…');
        setNotice('');
        try {
            let common:number[] | undefined;
            for(let i=0;i<idsToRead.length;i+=50) {
                if (!mounted.current) return;
                const { data } = await axios.post<{groups:number[]}>(endpoint+'/groups',{ids:idsToRead.slice(i,i+50)},{headers});
                common = common ? common.filter(id => data.groups.includes(id)) : data.groups;
            }
            const metadata = new Map<number,Attribute>();
            for(const group of common ?? []) {
                for(let page=1; mounted.current; page++) {
                    const {data} = await axios.get(API_URL+'/attributes',{headers, params:{limit:50,page,filters:JSON.stringify({attribute_group_id:group})}});
                    const list:Attribute[] = data.list;
                    const size=metadata.size;
                    list.forEach(a=>metadata.set(Number(a.attribute_id),a));
                    if(list.length<50 || size===metadata.size || page>=Number(data.pages)) break;
                }
            }
            if (mounted.current) {
                setCatalog([...metadata.values()]);
                setGroups(common ?? []);
                if (!common?.length) setNotice('Produkty nie mają potwierdzonej wspólnej grupy atrybutów. Wybierz produkty z jednej grupy.');
            }
        } catch(e) { if (mounted.current) setNotice(getApiErrorMessage(e,'Nie można ustalić grup produktów.')); }
        finally { active.current=false; if (mounted.current) setProgress(''); }
    };
    const readProposal = async (id:number):Promise<Row> => {
                    const { data } = await axios.post(endpoint + '/' + id + '/preview', change, { headers });
                    const proposed: Record<string,string> = {}, warnings: Record<string,string> = {};
                    for (const [lang,html] of Object.entries<string>(data.descriptions ?? {})) {
                        let current=html;
                        const values={...data.values};
                        const displayValues:Record<string,string>={};
                        for(const {attr,value} of fields) {
                            const edit=data.edits?.find((e:{attrId:number})=>e.attrId===attr.id);
                            const before=edit ? edit.before : data.before;
                            const field=translationField(attr.name);
                            const localized=field && (lang==='cs_CZ'||lang==='sk_SK') ? {
                                value:await translate(lang,field,value),before:await translate(lang,field,before??'')
                            } : undefined;
                            const plan=proposeDescription(current,lang,{...data,values,before},attr,value,settings,catalog,localized,displayValues);
                            current=plan.html;
                            values[attr.id]=value;
                            if(localized)displayValues[attr.id]=localized.value;
                            if(plan.warning) warnings[lang]=[warnings[lang],attr.name+': '+plan.warning].filter(Boolean).join('\n');
                        }
                        proposed[lang]=current;
                    }
                    const status = data.status === 'unchanged' && Object.keys(proposed).some(lang=>proposed[lang] !== data.descriptions[lang]) ? 'ready' : data.status;
                    const row:Row = { ...data, status, proposed, warnings, selected:false };
                    row.selected = manual ? status === 'ready' && !Object.keys(warnings).length : selectable(row);
                    return row;
    };
    const preview = async (onlyId?:number) => {
        if (active.current || !idsToRead.length || invalid.length || !complete) return;
        active.current = true;
        if(onlyId===undefined) reset(); else setNotice('');
        const targets=onlyId===undefined?idsToRead:[onlyId];
        try {
            for (const [i, id] of targets.entries()) {
                if (!mounted.current) break;
                setProgress(`Odczyt ${i + 1} z ${targets.length}`);
                let row: Row;
                try {
                    row = await readProposal(id);
                } catch (e) { row = { id, status: 'error', selected: false, message: getApiErrorMessage(e, 'Nie udało się odczytać produktu.') }; }
                if(mounted.current && row.status==='error') toast.error('#'+id+': '+row.message);
                if (mounted.current) setRows(list => onlyId===undefined?[...list,row]:list.map(r=>r.id===id?{...row,selected:false}:r));
            }
        } finally { active.current = false; if (mounted.current) setProgress(''); }
    };
    const apply = async () => {
        if (active.current || !selected.length) return;
        active.current = true;
        setNotice('');
        try {
            for (const [i, row] of selected.entries()) {
                if (!mounted.current) break;
                setProgress(`Zapis ${i + 1} z ${selected.length}`);
                let status: Status;
                let message: string | undefined;
                let current=row;
                try {
                    if(!manual && !row.edited) current=await readProposal(row.id);
                    if(!mounted.current) break;
                    if(!selectable(current) && current.status!=='unchanged') throw new Error(current.message || labels[current.status]);
                    const descriptions = Object.fromEntries(Object.entries(current.proposed ?? {}).filter(([lang, html]) => html !== current.descriptions?.[lang]));
                    const { data } = await axios.post(endpoint + '/' + row.id + '/apply', { ...change, descriptions, revision: current.revision, acceptMissing: current.status === 'missing', acceptUnchanged:reviewOnly(current) }, { headers });
                    status = data.reviewed === true ? 'reviewed' : data.verified === true ? 'saved' : 'unverified';
                    if(status==='unverified') message=data.message || 'Nie potwierdzono wszystkich zmian w Shoperze.';
                } catch (e) { status = 'error'; message = getApiErrorMessage(e, 'Nie udało się potwierdzić zapisu.'); }
                if (!mounted.current) break;
                setRows(list => list.map(r => r.id === row.id ? { ...current, status, message, selected: false } : r));
                if (status !== 'saved' && status !== 'reviewed') {
                    const detail=`Produkt #${row.id}: ${message} Pozostało niewysłanych: ${selected.length-i-1}.`;
                    if(status==='unverified')toast.warn(detail);else toast.error(detail);
                    setNotice(detail);
                    return;
                }
            }
            if (mounted.current) { const result='Zatwierdzone produkty: ' + selected.length + '.';setNotice(result);toast.success(result); }
        } finally { active.current = false; if (mounted.current) setProgress(''); }
    };
    return <main className="bulk-attributes">
        <h1>Masowa aktualizacja produktów Shoper</h1>
        <fieldset disabled={!!progress}><div className="ba-search-mode" role="group" aria-label="Rodzaj aktualizacji">
            <button type="button" aria-pressed={!packsMode} onClick={()=>{setPacksMode(false);setNotice('');}}>Atrybuty</button>
            <button type="button" aria-pressed={packsMode} onClick={()=>{setPacksMode(true);reset();}}>Paczki powiązane</button>
        </div><div className="ba-columns"><section>
            <h2><span className="ba-step">1</span> Wybierz produkty</h2>
            <Lookup authToken={authToken} kind="products" picked={idsToRead} onPick={items => {
                const extra = items.filter(h => !idsToRead.includes(h.id)); if (!extra.length) return;
                changeProducts([ids.trim(), ...extra.map(h => h.id)].filter(Boolean).join('\n'));
            }}/>
            <label>ID produktów ({idsToRead.length})<textarea rows={3} value={ids} placeholder="np. 28345, 28346, 28347"
                onChange={e => changeProducts(e.target.value)}/></label>
            {!!invalid.length && <small role="alert">Nieprawidłowe ID: {invalid.join(', ')}</small>}
        </section>{packsMode ? <BulkPackAssignment authToken={authToken} ids={idsToRead} invalid={!!invalid.length} setProgress={setProgress}/> : <section><h2><span className="ba-step">2</span> Ustaw nowe wartości</h2>
            {!groups.length ? <button type="button" disabled={!idsToRead.length || !!invalid.length} onClick={loadGroups}>Pobierz atrybuty wybranych produktów</button> :
            <Lookup key={groups.join(',')} groups={groups.join(',')} authToken={authToken} kind="attributes" picked={fields.map(f=>f.attr.id)} onPick={([attr]) => {setFields(list=>[...list,{attr,value:''}]); reset();}}/>}
            {fields.map(({attr,value})=>{
                const setValue=(v:string)=>setFields(list=>list.map(f=>f.attr.id===attr.id?{...f,value:v}:f));
                return <div key={attr.id} className="ba-field"><label>{attr.name} <small>#{attr.id} · Nowa wartość</small>
                {attr.type === '0' ? <textarea rows={2} value={value} onChange={e => {setValue(e.target.value); reset();}}/> :
                    <select value={value} onChange={e => {setValue(e.target.value); reset();}}>
                        <option value="">Wybierz wartość</option>
                        {attr.type === '1' ? <><option value="1">Tak</option><option value="0">Nie</option></> :
                            attr.options?.map(opt => <option key={opt}>{opt}</option>)}</select>}</label>
                    <button aria-label={'Usuń zmianę: '+attr.name} title="Usuń zmianę" onClick={()=>{setFields(list=>list.filter(f=>f.attr.id!==attr.id));reset();}}><X size={16}/></button></div>;})}
        </section>}</div>{!packsMode && <>
        <label style={{display:'flex', alignItems:'center', gap:8}}><input type="checkbox" checked={manual} onChange={e=>{setManual(e.target.checked);reset();}}/>Weryfikuj ręcznie przed zapisem</label>
        {!manual && <p className="ba-hint">Produkty z uwagami zostaną zaznaczone automatycznie. Przy zapisie opis zostanie przeliczony na aktualnych danych Shopera. Ręczne poprawki HTML wymagają zgodnego podglądu.</p>}
        <div className="ba-actions"><span>Produkty: <b>{idsToRead.length}</b> · Atrybuty: <b>{fields.length}</b></span><button className="ba-primary" disabled={!idsToRead.length || !!invalid.length || !complete} onClick={()=>preview()}><Eye size={16}/> Pobierz podgląd zmian</button></div>
        </>}</fieldset>
        {!!rows.length && <section><h2><span className="ba-step">3</span> Sprawdź i zapisz</h2>
            <p className="ba-hint">Rozwiń produkt, aby porównać wartości i zobaczyć opis po zmianie. Do Shopera trafią tylko zaznaczone pozycje.</p>
            {rows.some(r => r.status === 'missing') && <p className="ba-warning">Brak lub nierozpoznana wartość nie oznacza „Nie”. Zaznacz taki produkt dopiero po weryfikacji.</p>}
            <div>{rows.map(row => <div key={row.id} className="ba-product"><input aria-label={'Zatwierdź produkt ' + row.id} type="checkbox" checked={row.selected}
                disabled={!!progress || !selectable(row) || Object.values(row.proposed ?? {}).some(html=>!html.trim())} onChange={e => setRows(list => list.map(r => r.id === row.id ? {...r, selected: e.target.checked} : r))}/>
                <details><summary className="ba-summary"><span><strong>{row.name || 'Produkt'}</strong><small>#{row.id}{row.code && ' · SKU: '+row.code}</small></span><span className="ba-badge" data-status={Object.keys(row.warnings??{}).length && selectable(row)?'missing':row.status}>{Object.keys(row.warnings??{}).length && selectable(row) ? 'Sprawdź opis' : labels[row.status]}</span><ChevronDown size={16}/></summary>
                {row.message && <p role="alert">{row.message}</p>}
                {selectable(row) && reviewOnly(row) && <p className="ba-hint">Atrybuty mają już wybrane wartości. Sprawdź opis i zaznacz produkt, aby zaakceptować go bez zmian, albo edytuj HTML poniżej.</p>}
                {(row.status==='unverified'||row.status==='error') && <div className="ba-actions"><span>Przed kolejną próbą sprawdź aktualne dane produktu w Shoperze.</span><button disabled={!!progress} onClick={()=>preview(row.id)}>Odczytaj ponownie</button></div>}
                {!!row.edits?.length && <div className="ba-table"><table><thead><tr><th>Atrybut</th><th>Obecnie w Shoperze</th><th>Po zapisie</th></tr></thead>
                <tbody>{row.edits.map(e=><tr key={e.attrId}><th>{e.name}</th><td>{display(e.before,e.type)}</td><td>{display(e.value,e.type)}{e.status==='blocked'?' (nie dotyczy produktu)':''}</td></tr>)}</tbody></table></div>}
                {Object.entries(row.proposed ?? {}).map(([lang, html]) => <DescriptionReview key={lang} lang={lang} storefront={row.storefront}
                    original={row.descriptions![lang]} html={html} warning={row.warnings?.[lang]} disabled={!!progress || !selectable(row)}
                    onEdit={text => setRows(list => list.map(r => r.id === row.id ? {...r, edited:true, selected:false, proposed:{...r.proposed,[lang]:text}} : r))}/> )}</details></div>)}</div>
            <div className="ba-actions"><span>Wybrano <b>{selected.length}</b> z {rows.length}</span><button className="ba-primary" disabled={!!progress || !selected.length} onClick={apply}>{selected.some(reviewOnly)?'Zatwierdź wybrane':'Zapisz w Shoperze'} ({selected.length})</button></div>
        </section>}
        <p role="status">{progress || notice}</p>
    </main>;
}

function BulkPackAssignment({authToken,ids,invalid,setProgress}:{authToken:string;ids:number[];invalid:boolean;setProgress:(s:string)=>void}) {
    const [state,setState]=useState<{packs:RelatedProductPack[];assignments:{productId:number;packId:string}[]}|null>(null);
    const [packId,setPackId]=useState('');
    const [error,setError]=useState('');
    const [results,setResults]=useState<Record<number,string>>({});
    const [attempt,setAttempt]=useState(0);
    const busy=useRef(false), alive=useRef(true);
    useEffect(()=>{
        alive.current=true;
        const abort=new AbortController();
        axios.get(API_URL+'/related-products',{headers:{Authorization:'Bearer '+authToken},signal:abort.signal})
            .then(({data})=>{if(!abort.signal.aborted)setState(data);})
            .catch(e=>{if(!abort.signal.aborted)setError(getApiErrorMessage(e,'Nie udało się pobrać paczek.'));});
        return ()=>{alive.current=false;abort.abort();};
    },[authToken,attempt]);
    const pack=state?.packs.find(p=>p.id===packId);
    const targets=ids.filter(id=>!pack?.productIds.includes(id) && results[id]!=='Zapisano');
    const apply=async()=>{
        if(!pack || invalid || !targets.length || busy.current)return;
        busy.current=true;
        try {
            for(const [index,productId] of targets.entries()) {
                if(!alive.current)break;
                setProgress('Przypisywanie paczki: '+(index+1)+' z '+targets.length);
                let result:string;
                try {
                    await axios.post(API_URL+'/related-products/assign',{productId,packId},{headers:{Authorization:'Bearer '+authToken}});
                    result='Zapisano';
                    if(alive.current)setState(s=>s && ({...s,assignments:[...s.assignments.filter(a=>a.productId!==productId),{productId,packId}]}));
                } catch(e) { result=getApiErrorMessage(e,'Nie potwierdzono przypisania paczki.'); }
                if(alive.current)setResults(r=>({...r,[productId]:result}));
            }
        } finally {busy.current=false;if(alive.current)setProgress('');}
    };
    return <section><h2><span className="ba-step">2</span> Przypisz paczkę</h2>
        {error && <p role="alert">{error} <button onClick={()=>{setError('');setAttempt(a=>a+1);}}>Ponów odczyt</button></p>}
        <label>Paczka produktów powiązanych<select value={packId} onChange={e=>{setPackId(e.target.value);setResults({});}}>
            <option value="">{!state?'Ładowanie paczek…':'Wybierz paczkę'}</option>
            {state?.packs.map(p=><option key={p.id} value={p.id}>{p.name} ({p.productIds.length})</option>)}</select></label>
        {state && !state.packs.length && <p>Dodaj paczkę w zakładce „Produkty powiązane”.</p>}
        {pack && <><p className="ba-hint">Powiązania w Shoperze zostaną zastąpione zawartością paczki: {pack.productIds.join(', ')}.</p>
        <div className="ba-table"><table><thead><tr><th>Produkt</th><th>Obecna paczka</th><th>Po zmianie</th></tr></thead><tbody>
            {ids.map(id=>{const assigned=state?.assignments.find(a=>a.productId===id);
                return <tr key={id}><th>#{id}</th><td>{state?.packs.find(p=>p.id===assigned?.packId)?.name ?? 'Brak przypisania'}</td>
                <td>{pack.productIds.includes(id)?'Pominięty: należy do paczki':pack.name}
                {results[id] && <small role="status">{results[id]}</small>}</td></tr>;})}
        </tbody></table></div><button className="ba-primary" disabled={invalid || !targets.length} onClick={apply}>Przypisz paczkę ({targets.length})</button></>}
    </section>;
}

function DescriptionReview({lang,storefront,original,html,warning,disabled,onEdit}:{lang:string;storefront?:string;original:string;html:string;warning?:string;disabled:boolean;onEdit:(s:string)=>void}) {
    const origin=storefront && /^https:\/\/[a-z\d.-]+(?::\d+)?$/i.test(storefront)?storefront:'';
    const [open,setOpen]=useState(false);
    const [expanded,setExpanded]=useState(lang==='pl_PL');
    return <details className="ba-description" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
        <summary>Opis {lang} · {warning ? 'do weryfikacji' : html !== original ? 'zmieniony' : 'bez zmian'}</summary>
        {expanded && <><small className="ba-warning">{warning}</small>
        <iframe title={'Podgląd opisu po zapisie: '+lang} loading="lazy" sandbox="" referrerPolicy="no-referrer"
            srcDoc={`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri ${origin || "'none'"}; form-action 'none'">${origin ? '<base href="'+origin+'/">' : ''}<style>body{background:white;color:#222;font:16px sans-serif}img{max-width:100%}</style>`+html}/>
        <button type="button" onClick={()=>setOpen(!open)}>{open?'Zwiń HTML':'Pokaż HTML opisu'}</button>
        {open && <textarea aria-label="HTML opisu po zmianie" rows={10} disabled={disabled} value={html} onChange={e=>onEdit(e.target.value)}/>}
    </>}</details>;
}
