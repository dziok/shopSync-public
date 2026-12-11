import { localeEnabled, readTranslationLanguages } from '../template-settings/translation-languages';
import { BadGatewayException, BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import axios from 'axios';
import { createHash } from 'crypto';
import { JwtPayload } from '../auth/auth.dto';
import { getShoperRestBaseUrl, getShoperStorefrontBaseUrl } from '../config/service-endpoints';

function positiveId(raw: unknown) {
  if (!/^\d+$/.test(String(raw)) || !Number.isSafeInteger(Number(raw)) || Number(raw) < 1)
    throw new BadRequestException('Nieprawidłowe ID.');
  return Number(raw);
}

// Accept only representations we can write back without losing another attribute.
function snapshot(raw: any, productId: number, groupsOnly = false) {
  const values: Record<string, string> = {};
  const groups = new Set<number>();
  const invalid = (why: string) => { throw new BadRequestException(`Produkt #${productId}: niepełny odczyt atrybutów. ${why}`); };
  const add = (key: unknown, value: unknown) => {
    const id = positiveId(key);
    if (Array.isArray(value) && !value.length) return; // No assigned value; not an explicit checkbox false.
    if (groupsOnly) { values[id] = ''; return; }
    if (id in values) invalid(`Atrybut #${id} występuje kilkukrotnie.`);
    // Some responses wrap a single display value, e.g. [{ value: "QWERTY" }].
    while (value && typeof value === 'object') {
      if (Array.isArray(value) && value.length === 1) value = value[0];
      else if (!Array.isArray(value) && 'value' in value) value = value.value;
      else if (!Array.isArray(value) && 'values' in value) value = value.values;
      else break;
    }
    if (!['string', 'number', 'boolean'].includes(typeof value)) {
      const shape = value == null ? 'brak wartości' : Array.isArray(value) ? `lista (${value.length} elementów)` : 'obiekt';
      invalid(`Atrybut #${id}: ${shape}. Nie można bezpiecznie zachować wartości podczas zapisu.`);
    }
    values[id] = typeof value === 'boolean' ? (value ? '1' : '0') : String(value);
  };
  if (raw?.list && (Number(raw.pages) > 1 || Number(raw.count) > raw.list.length)) invalid('Shoper zwrócił tylko część listy.');
  const data = raw?.list ?? raw;
  if (Array.isArray(data)) {
    for (const item of data) {
      if (item?.attribute_group_id) groups.add(positiveId(item.attribute_group_id));
      add(item?.attribute_id ?? item?.id, item?.value ?? item?.values);
    }
  } else if (data && typeof data === 'object') {
    for (const [key, val] of Object.entries(data)) {
      if (val && typeof val === 'object' && !Array.isArray(val) && !('value' in val) && !('values' in val)) {
        groups.add(positiveId(key));
        for (const [attrId, attrValue] of Object.entries(val)) add(attrId, attrValue);
      } else add(key, val);
    }
  } else invalid('Brak listy atrybutów w odpowiedzi Shopera.');
  return { values, groups };
}

export type AttributeChange = { changes?: {attributeId:number;value:string}[]; attributeId?: number; value?: string; revision?: string; acceptMissing?: boolean;
  descriptions?: Record<string, string>; acceptUnchanged?:boolean };
type Choice = { option_id?: string | number; value: string };
type ProductHit = { id:number; name:string; code:string; stockCode:string };

function canonical(value: string, type: string, options: Choice[]) {
  if (type === '1') {
    if (['true', '1', 'tak', 'yes'].includes(value.toLowerCase())) return '1';
    if (['false', '0', 'nie', 'no'].includes(value.toLowerCase())) return '0';
  }
  if (type === '2' && !options.some(o => o.value === value))
    return options.find(o => String(o.option_id) === value)?.value ?? value;
  return value;
}

@Injectable()
export class BulkAttributeService {
  private readonly writing = new Set<number>();
  private readonly skuCatalogs = new Map<string,{expires:number; entries:Promise<ProductHit[]>}>();
  constructor(private readonly http: HttpService) {}

  private config(tokens: JwtPayload) {
    return { headers: { Authorization: `Bearer ${tokens.shoperToken}` }, timeout: 20000 };
  }

  private async get(path: string, tokens: JwtPayload, params?: Record<string, unknown>) {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await this.http.axiosRef.get(getShoperRestBaseUrl() + path, { ...this.config(tokens), params })).data;
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 429 && attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 1200 * (attempt + 1)));
          continue;
        }
        throw new BadGatewayException(axios.isAxiosError(error) && error.response?.status === 404
          ? 'Nie znaleziono zasobu w Shoperze.' : 'Nie udało się odczytać danych z Shopera.');
      }
    }
  }

  private async groupsFor(product: any, tokens: JwtPayload) {
    const raw = product.attributes ?? product.attribute;
    const { groups, values } = snapshot(raw ?? {}, product.product_id ?? product.id, true);
    if (groups.size) return groups;
    const categoryId = Number(product.category_id);
    if (categoryId > 0) {
      const cat = await this.get('/categories/' + positiveId(categoryId), tokens);
      const ids = cat?.translations?.pl_PL?.attribute_groups ?? cat?.translation?.attribute_groups ?? cat?.attribute_groups;
      if (Array.isArray(ids) && ids.length) return new Set<number>(ids.map(g => positiveId(g?.attribute_group_id ?? g?.id ?? g)));
    }
    // Older products can return a flat map instead of the group-keyed map.
    const ids = Object.keys(values);
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      const meta = await this.get('/attributes', tokens, { limit: 50, filters: JSON.stringify({ attribute_id: { in: batch } }) });
      for (const attr of meta?.list ?? []) if (batch.includes(String(attr.attribute_id))) groups.add(positiveId(attr.attribute_group_id));
    }
    return groups;
  }

  async commonGroups(raw: unknown, tokens: JwtPayload) {
    if (!Array.isArray(raw) || !raw.length || raw.length > 50) throw new BadRequestException('Oczekiwano od 1 do 50 ID.');
    const ids = [...new Set(raw.map(positiveId))];
    const result = await this.get('/products', tokens, { limit: 50, include: 'attributes', filters: JSON.stringify({ product_id: { in: ids } }) });
    const byId = new Map<number, any>((result?.list ?? []).map(p => [Number(p.product_id), p]));
    let common: Set<number> | undefined;
    for (const id of ids) {
      let product = byId.get(id);
      if (!product) throw new BadRequestException('Nie znaleziono produktu #' + id);
      if (!product.attributes && !product.attribute) product = await this.get('/products/' + id, tokens, {include:'attributes'});
      let groups = await this.groupsFor(product, tokens);
      const main = [9, 47, 50, 65].filter(group => groups.has(group));
      if (main.length) groups = new Set(main);
      common = common ? new Set([...common].filter(group => groups.has(group))) : groups;
    }
    return { groups: [...common] };
  }

  private async loadSkuCatalog(tokens:JwtPayload) {
    const hits = new Map<number,ProductHit>();
    for(let page=1;;page++) {
      const data=await this.get('/products',tokens,{page,limit:50,order:'product_id'});
      if(!Array.isArray(data?.list)) throw new BadGatewayException('Nie udało się odczytać katalogu SKU.');
      const previousSize=hits.size;
      for(const p of data.list) {
        const id=positiveId(p.product_id);
        hits.set(id,{id,name:p.translations?.pl_PL?.name ?? p.name ?? '',code:String(p.code ?? ''),stockCode:String(p.stock?.code ?? '')});
      }
      if(Number.isFinite(Number(data.pages)) ? page>=Number(data.pages) : data.list.length<50) break;
      if(previousSize===hits.size) throw new BadGatewayException('Shoper nie zwrócił kolejnej strony katalogu SKU.');
    }
    return [...hits.values()];
  }

  private async searchSku(q:string,page:number,tokens:JwtPayload) {
    const key=createHash('sha256').update(tokens.shoperToken).digest('hex');
    const now=Date.now();
    for(const [id,entry] of this.skuCatalogs) if(entry.expires<=now) this.skuCatalogs.delete(id);
    let entry=this.skuCatalogs.get(key);
    if(!entry) {
      entry={expires:now+60_000,entries:this.loadSkuCatalog(tokens)};
      this.skuCatalogs.set(key,entry);
    }
    let catalog:ProductHit[];
    try { catalog=await entry.entries; } catch(err) {
      if(this.skuCatalogs.get(key)===entry) this.skuCatalogs.delete(key);
      throw err;
    }
    const term=q.toLowerCase();
    const hits=catalog.filter(p=>[p.code,p.stockCode].some(c=>c.toLowerCase().includes(term)));
    return {pages:Math.max(1,Math.ceil(hits.length/30)),list:hits.slice((page-1)*30,page*30)
      .map(p=>({id:p.id,name:p.name,code:p.code.toLowerCase().includes(term)?p.code:p.stockCode}))};
  }

  async search(kind: string, phrase: string, page: string, tokens: JwtPayload, scope?: string, by?: string) {
    const q = String(phrase ?? '').trim();
    if (!['products', 'attributes'].includes(kind) || q.length < 2 || q.length > 150)
      throw new BadRequestException('Wpisz co najmniej dwa znaki nazwy.');
    if(kind==='products' && by==='sku') return this.searchSku(q,positiveId(page ?? 1),tokens);
    const field = kind === 'products' ? 'translations.pl_PL.name' : 'name';
    const groups = kind === 'attributes' ? String(scope ?? '').split(',').map(positiveId) : [];
    const result = await this.get('/' + kind, tokens, { page: positiveId(page ?? 1), limit: 30,
      order: kind === 'products' ? 'product_id' : 'attribute_id',
      filters: JSON.stringify({ [field]: { like: '%' + q + '%' }, ...(groups.length ? {attribute_group_id: {in:groups}} : {}) }) });
    if (!Array.isArray(result?.list)) throw new BadGatewayException('Nieprawidłowa lista z Shopera.');
    return { pages: Number(result.pages) || 1, list: result.list.filter(r => !groups.length || groups.includes(Number(r.attribute_group_id))).map((r: any) => kind === 'products'
      ? { id: positiveId(r.product_id), name: r.translations?.pl_PL?.name ?? r.name, code: r.code }
      : { id: positiveId(r.attribute_id), name: r.name, type: String(r.type), group: r.attribute_group_id,
          options: (r.options ?? []).map((o: Choice) => o.value) }) };
  }

  private async inspect(id: number, input: AttributeChange, tokens: JwtPayload) {
    const requested = input?.changes ?? [input];
    if (!Array.isArray(requested) || !requested.length || requested.length>50 || new Set(requested.map(c=>positiveId(c?.attributeId))).size!==requested.length)
      throw new BadRequestException('Wybierz od 1 do 50 różnych atrybutów.');
    const fields = [];
    for (const change of requested) {
    const attrId = positiveId(change.attributeId);
    const attr = await this.get('/attributes/' + attrId, tokens);
    const type = String(attr?.type);
    const value = change.value;
    const options: Choice[] = Array.isArray(attr?.options) ? attr.options : [];
    if (Number(attr?.attribute_id) !== attrId || typeof value !== 'string' || !value.trim() ||
      !['0', '1', '2'].includes(type) || (type === '1' && !['1', '0'].includes(value)) ||
      (type === '2' && !options.some(o => o.value === value)))
      throw new BadRequestException('Wartość nie jest dostępna dla wybranego atrybutu Shopera.');
    fields.push({attrId,type,value,options,group:Number(attr.attribute_group_id),name:String(attr.name??attrId)});
    }
    const read = async () => {
      const product = await this.get('/products/' + id, tokens, { include: 'translations,attributes' });
      if (Number(product?.product_id ?? product?.id) !== id) throw new BadGatewayException('Nie potwierdzono ID produktu.');
      const raw = product.attributes ?? product.attribute ?? await this.get('/products/' + id + '/attributes', tokens);
      return { product, ...snapshot(raw, id) };
    };
    const { product, values, groups } = await read();
    const applicable = !groups.size && fields.some(f=>!(f.attrId in values)) ? await this.groupsFor(product,tokens) : groups;
    const edits = fields.map(({attrId,type,value,options,group,name})=>{
    const found = attrId in values;
    const compatible = found || applicable.has(group);
    const before = found ? canonical(values[attrId], type, options) : null;
    const recognized = type === '0' || (type === '1' ? ['0', '1'].includes(before) : options.some(o => o.value === before));
    const status = !compatible ? 'blocked' : before === value ? 'unchanged' : !found || before === '' || !recognized ? 'missing' : 'ready';
    return {attrId,type,name,before,value,status,group};
    });
    const status=['blocked','missing','ready','unchanged'].find(s=>edits.some(e=>e.status===s));
    const descriptions: Record<string,string> = {}, titles:Record<string,string> = {};
    const missingLanguages:string[] = [];
    const languages=await readTranslationLanguages();
    for (const [lang, translation] of Object.entries(product.translations ?? {})) {
      if(!localeEnabled(lang,languages))continue;
      const html = (translation as {description?:unknown})?.description;
      if (typeof html === 'string' && html.trim()) descriptions[lang] = html;
      if (typeof html !== 'string' && html !== null) missingLanguages.push(lang);
      const title=(translation as {name?:unknown})?.name;
      if(typeof title==='string') titles[lang]=title;
    }
    const descriptionProblem=!product.translations?.pl_PL ? 'Brak odczytu polskiej wersji opisu.' : missingLanguages.length
      ? 'Nie odczytano opisu dla: '+missingLanguages.join(', ')+'.' : '';
    const revision = createHash('sha256').update(JSON.stringify([id, edits, values, [...groups].sort(), descriptions,product.category_id,product.code,titles,descriptionProblem])).digest('hex');
    return { row: { id, name: product.translations?.pl_PL?.name ?? product.name ?? '', code: product.code ?? '',
      storefront:new URL(getShoperStorefrontBaseUrl()).origin, edits,before:edits[0].before, status: descriptionProblem ? 'blocked' : status, message:descriptionProblem || undefined, revision, descriptions, titles, values, categoryId: product.category_id }, read, values, fields };
  }

  async preview(rawId: string, input: AttributeChange, tokens: JwtPayload) {
    return (await this.inspect(positiveId(rawId), input, tokens)).row;
  }

  async apply(rawId: string, input: AttributeChange, tokens: JwtPayload) {
    const id = positiveId(rawId);
    if (this.writing.has(id)) throw new ConflictException('Trwa inna aktualizacja tego produktu. Odśwież podgląd.');
    this.writing.add(id);
    try { return await this.applyReviewed(id, input, tokens); }
    finally { this.writing.delete(id); }
  }

  private async applyReviewed(id: number, input: AttributeChange, tokens: JwtPayload) {
    const { row, values, read, fields } = await this.inspect(id, input, tokens);
    const changed = Object.fromEntries(fields.map(f=>[f.attrId,f.value]));
    if (row.revision !== input.revision) throw new ConflictException('Dane zmieniły się od podglądu. Pobierz nowy podgląd.');
    if (Object.keys(row.descriptions).length && (!input.descriptions || typeof input.descriptions !== 'object' || Array.isArray(input.descriptions)))
      throw new BadRequestException('Brak weryfikacji opisów produktu.');
    const translations: Record<string,{description:string;name?:string}> = {};
    for (const [lang, html] of Object.entries(input.descriptions ?? {})) {
      if (!Object.prototype.hasOwnProperty.call(row.descriptions,lang) || typeof html !== 'string' || !html.trim())
        throw new BadRequestException('Nieprawidłowa wersja językowa lub pusty opis.');
      if (row.descriptions[lang] !== html) translations[lang] = { description: html, ...(row.titles[lang] ? {name:row.titles[lang]} : {}) };
    }
    if (row.status === 'unchanged' && !Object.keys(translations).length && input.acceptUnchanged === true)
      return { verified:true, reviewed:true };
    if (row.status !== 'ready' && !(row.status === 'missing' && input.acceptMissing === true) &&
        !(row.status === 'unchanged' && Object.keys(translations).length))
      throw new BadRequestException('Brak zatwierdzonej zmiany dla tego produktu.');
    try {
      await this.http.axiosRef.put(getShoperRestBaseUrl() + '/products/' + id,
        { attributes: { ...values, ...changed }, ...(Object.keys(translations).length ? {translations} : {}) }, this.config(tokens));
    } catch (error) {
      const detail = axios.isAxiosError(error) && error.response?.data?.error_description;
      throw new BadGatewayException(typeof detail === 'string' ? detail : 'Zapis niepotwierdzony. Sprawdź produkt przed ponowieniem.');
    }
    const verify = async () => {
      const { values: saved, product } = await read();
      const differences:string[]=[];
      for (const {attrId,type,options,value,name} of fields) {
        const actual=attrId in saved ? canonical(saved[attrId],type,options) : null;
        if(actual!==value) differences.push(`${name}: oczekiwano „${value}”, odczytano ${actual===null?'brak wartości':'„'+actual+'”'}.`);
      }
      for(const [key,old] of Object.entries(values)) if(!(key in changed) && saved[key]!==old) differences.push('Zmienił się również atrybut #'+key+'.');
      for(const [lang,previous] of Object.entries(row.descriptions)) if(product.translations?.[lang]?.description!==(translations[lang]?.description??previous)) differences.push('HTML opisu '+lang+' różni się od oczekiwanego.');
      for(const [lang,title] of Object.entries(row.titles)) if(product.translations?.[lang]?.name!==title) differences.push('Tytuł '+lang+' różni się od oczekiwanego.');
      return differences.length?{verified:false,message:differences.join(' ')}:{verified:true};
    };
    const check = () => verify().catch(()=>({verified:false,message:'Nie udało się ponownie odczytać produktu po wysłaniu zmian.'}));
    const first=await check();
    if(first.verified)return first;
    // Retry only the read: Shoper may not yet expose the just-written product.
    await new Promise(resolve=>setTimeout(resolve,750));
    return check();
  }
}
