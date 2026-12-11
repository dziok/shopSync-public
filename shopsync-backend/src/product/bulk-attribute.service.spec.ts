import { BulkAttributeService } from './bulk-attribute.service';
import { JwtPayload } from '../auth/auth.dto';

const tokens = { shoperToken: 'test' } as JwtPayload;
const change = { attributeId: 21, value: '1' };
function setup(attributes: unknown, meta = {}) {
  const product = { product_id: 45, code: 'SKU', translations: { pl_PL: { name: 'ThinkPad', description:'' } }, attributes };
  const attr = { attribute_id: 21, attribute_group_id: 7, type: '1', ...meta };
  const get = jest.fn(async (url: string) => ({ data: url.endsWith('/attributes/21') ? attr : product }));
  const put = jest.fn(async (_url: string, body: { attributes: unknown }) => { product.attributes = { 7: body.attributes }; });
  const service = new BulkAttributeService({ axiosRef: { get, put } } as any);
  return { service, product, get, put, preview: () => service.preview('45', change, tokens),
    apply: (revision: string, acceptMissing = false) => service.apply('45', { ...change, revision, acceptMissing }, tokens) };
}

describe('masowa edycja atrybutu Shoper', () => {
  it('finds partial SKU across catalog pages, including stock codes, without matching names',async()=>{
    const api=setup({});
    api.get.mockResolvedValueOnce({data:{pages:2,list:[{product_id:7,name:'SKU-123',code:'other'}]}} as any)
      .mockResolvedValueOnce({data:{pages:2,list:[{product_id:8,code:'pc-SKU-123'},{product_id:9,stock:{code:'SKU-124'}}]}} as any);
    const search=(q:string)=>api.service.search('products',q,'1',tokens,undefined,'sku');
    expect((await search('sku-12')).list.map(p=>p.id)).toEqual([8,9]);
    expect((await search('124')).list).toEqual([{id:9,name:'',code:'SKU-124'}]);
    expect(api.get).toHaveBeenCalledTimes(2);
  });
  it('accepts a reviewed unchanged description without writing, but only for the current revision', async () => {
    const api=setup({21:'1'});
    api.product.translations.pl_PL.description='Obecny opis';
    const row=await api.preview();
    const decision={...change,revision:row.revision,acceptUnchanged:true,descriptions:{}};
    await expect(api.service.apply('45',decision,tokens)).resolves.toEqual({verified:true,reviewed:true});
    api.product.translations.pl_PL.description='Inny opis';
    await expect(api.service.apply('45',decision,tokens)).rejects.toThrow('podglądu');
    expect(api.put).not.toHaveBeenCalled();
  });
  it('updates two reviewed attributes with one write despite an empty group in the Shoper response',async()=>{
    const api=setup({25:[],7:{21:'0',22:'A',23:'keep'}});
    const original=api.get.getMockImplementation()!;
    api.get.mockImplementation(async url=>url.endsWith('/attributes/22')?{data:{attribute_id:22,attribute_group_id:7,type:'0'} as any}:original(url));
    const changes=[{attributeId:21,value:'1'},{attributeId:22,value:'B'}];
    const row=await api.service.preview('45',{changes},tokens);
    expect(row.edits.map(e=>e.before)).toEqual(['0','A']);
    await expect(api.service.apply('45',{changes,revision:row.revision},tokens)).resolves.toEqual({verified:true});
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.put.mock.calls[0][1].attributes).toEqual({21:'1',22:'B',23:'keep'});
  });
  it('reads wrapped scalar values and preserves false on write', async () => {
    const api=setup({7:{21:[{value:false}],22:{values:['QWERTY']}}});
    const row=await api.preview();
    expect(row.before).toBe('0');
    await expect(api.apply(row.revision)).resolves.toEqual({verified:true});
    expect(api.put).toHaveBeenCalledWith(expect.anything(),{attributes:{21:'1',22:'QWERTY'}},expect.anything());
  });

  it('can identify groups without interpreting unrelated multivalued attributes', async () => {
    const api=setup({9:{21:'0',22:['A','B']}});
    api.get.mockResolvedValueOnce({data:{list:[api.product]}} as any);
    await expect(api.service.commonGroups([45],tokens)).resolves.toEqual({groups:[9]});
    await expect(api.preview()).rejects.toThrow(/#45.*#22.*lista/);
    expect(api.put).not.toHaveBeenCalled();
  });
  it('scopes laptop search to the primary group instead of the legacy translation groups', async () => {
    const get=jest.fn().mockResolvedValueOnce({data:{list:[
      {product_id:10,attributes:{9:{21:'0'},22:{900:'A'}}},{product_id:11,attributes:{9:{21:'1'}}}
    ]}}).mockResolvedValueOnce({data:{list:[{attribute_id:21,attribute_group_id:9},{attribute_id:5,attribute_group_id:50}]}});
    const api=new BulkAttributeService({axiosRef:{get}} as any);
    await expect(api.commonGroups([10,11],tokens)).resolves.toEqual({groups:[9]});
    const result=await api.search('attributes','kla','1',tokens,'9');
    expect(result.list).toHaveLength(1);
    expect(JSON.parse(get.mock.calls[1][1].params.filters)).toMatchObject({attribute_group_id:{in:[9]}});
    await expect(api.search('attributes','kla','1',tokens)).rejects.toThrow();
  });

  it('protects edited descriptions from stale previews and verifies the translated write', async () => {
    const api=setup({21:'0'});
    const pl=Object.assign(api.product.translations.pl_PL,{description:'stary opis'});
    const stale=await api.preview();
    pl.description='ręczna korekta';
    const descriptions={pl_PL:'nowy opis'};
    await expect(api.service.apply('45',{...change,revision:stale.revision,descriptions},tokens)).rejects.toThrow('podglądu');
    const row=await api.preview();
    await expect(api.service.apply('45',{...change,revision:row.revision,descriptions},tokens)).resolves.toEqual({verified:false,message:expect.stringContaining('pl_PL')});
    expect(api.put).toHaveBeenCalledWith(expect.anything(),{attributes:{21:'1'},translations:{pl_PL:{description:'nowy opis',name:'ThinkPad'}}},expect.anything());
  });

  it('can repair only the stale description and verifies both saved language versions', async () => {
    const api=setup({21:'1'});
    const locales=Object.assign(api.product.translations,{cs_CZ:{name:'ThinkPad CZ',description:'starý'}});
    locales.pl_PL.description='stary';
    const row=await api.preview();
    expect(row.status).toBe('unchanged');
    api.put.mockImplementationOnce(async (_url,body)=>{
      Object.assign(locales,(body as any).translations);
      api.product.attributes=body.attributes;
    });
    await expect(api.service.apply('45',{...change,revision:row.revision,descriptions:{pl_PL:'nowy',cs_CZ:'nový'}},tokens)).resolves.toEqual({verified:true});
  });

  it('does not silently approve products with missing description readback', async () => {
    const api=setup({21:'0'});
    delete api.product.translations.pl_PL.description;
    const row=await api.preview();
    expect(row.status).toBe('blocked');
    await expect(api.apply(row.revision,true)).rejects.toThrow();
    expect(api.put).not.toHaveBeenCalled();
  });
  it('distinguishes an explicit false from missing and preserves sibling attributes without sending the form', async () => {
    const api = setup({7: {21: false, 22: 'opis\nlaptopa'}});
    const row = await api.preview();
    expect(row).toMatchObject({ before: '0', status: 'ready' });
    expect(api.put).not.toHaveBeenCalled();
    await expect(api.apply(row.revision)).resolves.toEqual({ verified: true });
    expect(api.put).toHaveBeenCalledWith(expect.stringMatching(/\/products\/45$/),
      { attributes: {21: '1', 22: 'opis\nlaptopa'} }, expect.anything());
  });

  it('requires explicit acceptance if the group is known but the attribute is absent', async () => {
    const api = setup({7: {22: 'test'}});
    const row = await api.preview();
    expect(row).toMatchObject({ before: null, status: 'missing' });
    await expect(api.apply(row.revision)).rejects.toThrow();
    await expect(api.apply(row.revision, true)).resolves.toEqual({ verified: true });
  });

  it.each([[{ 8: {22: 'inny zestaw'} }, 'blocked'], [{ 21: 1 }, 'unchanged']] as const)(
    'does not write incompatible or identical values', async (attributes, status) => {
      const api = setup(attributes);
      const row = await api.preview();
      expect(row.status).toBe(status);
      await expect(api.apply(row.revision, true)).rejects.toThrow();
      expect(api.put).not.toHaveBeenCalled();
    });

  it('rejects a stale preview even if a different attribute was edited', async () => {
    const api = setup({21: '0', 22: 'A'});
    const row = await api.preview();
    api.product.attributes = {21: '0', 22: 'B'};
    await expect(api.apply(row.revision)).rejects.toThrow('podglądu');
    expect(api.put).not.toHaveBeenCalled();
  });

  it('does not reserialize unknown or truncated attribute data', async () => {
    for (const raw of [{7: {22: ['x', 'y']}}, {list: [{attribute_id:21, value:'0'}], pages:2}]) {
      const api = setup(raw);
      await expect(api.preview()).rejects.toThrow('odczyt');
      expect(api.put).not.toHaveBeenCalled();
    }
  });

  it('rejects an option not present in the current dictionary', async () => {
    const api = setup({21:'A'}, {type:'2', options:[{value:'A'}]});
    await expect(api.preview()).rejects.toThrow('Wartość');
  });

  it('does not report success or repeat a write when readback differs', async () => {
    const api = setup({21: '0'});
    api.put.mockImplementationOnce(async () => {});
    await expect(api.apply((await api.preview()).revision)).resolves.toEqual({verified:false,message:expect.stringContaining('odczytano „0”')});
    expect(api.put).toHaveBeenCalledTimes(1);
  });
});
