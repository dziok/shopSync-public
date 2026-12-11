import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';

const dom = new JSDOM('');
globalThis.document = dom.window.document;
globalThis.NodeFilter = dom.window.NodeFilter;
const bundle = await build({stdin:{contents:`
    export {proposeDescription} from './src/bulkDescription';
    export {renderCatalogTemplate,templateInputs} from './src/bulkTemplateRender';
    export {LaptopTemplateNew as pl} from './src/addProduct/templates/laptopTemplateNew';
    export {LaptopTemplateCZ as cz} from './src/addProduct/templatesCZ/laptopTemplateCZ';
    export {LaptopTemplateSK as sk} from './src/addProduct/templatesSK/laptopTemplateSK';
    export {monitorTemplateCZ} from './src/addProduct/templatesCZ/monitorTemplateCZ';`,resolveDir:process.cwd()},
    bundle:true,platform:'node',format:'esm',write:false});
const mod=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const attr={id:12345,group:9,name:'Podświetlenie klawiatury'};
const product={before:'0',values:{12345:'0',824:'QWERTY',816:'Intel Core i5'}};
for(const [locale,translated] of [['cs_CZ','Česká poznámka'],['sk_SK','Slovenská poznámka']]){
    test('localized keyboard note uses the translation, not the Polish attribute: '+locale,()=>{
        const html='<div class="laptop_gradeBox"><img src="/assets/include-keyboard2.svg"><p class="grade_p">QWERTZ<br>Starsza notatka</p></div>';
        const result=mod.proposeDescription(html,locale,{values:{44:'Stara'},before:'Stara'},{id:44,group:9,name:'Dodatkowy opis klawiatury'},'Polska notatka',null,[],{before:'Starsza notatka',value:translated});
        assert.equal(result.warning,'');
        assert.ok(result.html.includes(translated));
        assert.doesNotMatch(result.html,/Polska notatka|Starsza notatka/);
    });
}
test('keyboard note repairs an already saved attribute, replaces it without duplicates and preserves seller content',()=>{
    const stored='<div class="laptop_gradeBox"><img src="/assets/include-keyboard2.svg"><p class="grade_p">QWERTZ<br>Notatka ręczna<span class="ss-keyboard-backlight">Podświetlenie</span></p></div>';
    const update=(html,before,value)=>mod.proposeDescription(html,'pl_PL',{before,values:{44:before}},{id:44,group:9,name:'Dodatkowy opis klawiatury'},value);
    const first=update(stored,'Test & <1>','Test & <1>');
    assert.equal(first.warning,'');
    assert.match(first.html,/Test &amp; &lt;1&gt;/);
    assert.equal(update(first.html,'Test & <1>','Test & <1>').html,first.html);
    assert.equal(update(first.html,'Test & <1>','Nowy').html,first.html.replace('Test &amp; &lt;1&gt;','Nowy'));
    assert.ok(first.html.includes('Notatka ręczna<span class="ss-keyboard-backlight">'));
});
for(const [key,group,id,field,before,after] of [
    ['pc',47,913,'typ obudowy','Tiny','Tower'],
    ['gaming',65,1111,'Moc zasilacza','450','750'],
    ['monitor',50,847,'Model','E221','E222'],
    ['ios',16,1111,'Aparat przód','8','12'],
    ['android',16,1111,'Aparat przód','8','12'],
    ['damaged-laptop',9,1111,'Model','ThinkPad T480','ThinkPad T490'],
]) {
    test(key+': section refresh preserves a manual note containing the previous value',()=>{
        const catalog=[{attribute_id:id,name:field,type:'0',options:[]}];
        const render=v=>mod.renderCatalogTemplate(key,'pl',mod.templateInputs({[id]:v},catalog),'Tytuł','314');
        const manual='<aside>Moja notatka: '+before+'</aside>';
        const reformat=s=>s.replace(/>\s+</g,'><').replaceAll('__BRAK_ZDJECIA__','moje-zdjecie.jpg');
        const html=reformat(render(before))+manual;
        const result=mod.proposeDescription(html,'pl_PL',{name:'Tytuł',categoryId:'314',values:{[id]:before},before},{group,id,name:field},after,null,catalog);
        assert.equal(result.warning,'');
        assert.equal(result.html,reformat(render(after))+manual);
    });
}
for (const [locale,key] of [['pl_PL','pl'],['cs_CZ','cz'],['sk_SK','sk']]) {
    test('backlight is synchronized in the existing keyboard block: '+locale,()=>{
        const args=['','','Intel Core i5','','','','','','',false,false,'','','','QWERTY',false,false,false,'Moja uwaga','','','',false];
        const render=(on)=>mod[key](...args,...(key==='pl'?[false,false]:[]),on);
        const existing=render(false)+'<p>Ręcznie dodany opis</p>';
        const added=mod.proposeDescription(existing,locale,product,attr,'1');
        assert.equal(added.warning,'');
        assert.match(added.html,/Moja uwaga/);
        assert.match(added.html,/ss-keyboard-backlight/);
        assert.ok(added.html.endsWith('<p>Ręcznie dodany opis</p>'));
        const removed=mod.proposeDescription(added.html,locale,{...product,before:'1'},attr,'0');
        assert.equal(removed.html,existing);
        assert.match(render(true),/ss-keyboard-backlight/);
    });
}
test('model change follows laptop template and preserves unrelated custom text',()=>{
    const stored=mod.pl('','','Intel Core i5','','','','','','',false,false,'','','','QWERTY',false,false,false,'','','','',false,false,false)+'<p>Uwagi operatora: Intel Core i5</p>';
    const plan=mod.proposeDescription(stored,'pl_PL',{...product,before:'Intel Core i5'},{group:9,id:816,name:'Model procesora'},'Intel Core i7');
    assert.equal(plan.warning,'');
    assert.match(plan.html,/Intel Core i7/);
    assert.ok(plan.html.endsWith('<p>Uwagi operatora: Intel Core i5</p>'));
});
test('unrecognized offer HTML is not replaced with the template',()=>{
    const html='<p>Autorska treść.</p>';
    const plan=mod.proposeDescription(html,'pl_PL',product,attr,'1');
    assert.equal(plan.html,html); assert.ok(plan.warning);
});
test('custom template preserves the free-form description while adding and removing a conditional section',()=>{
    const text={pl:'Zestaw zawiera przewód',cz:'',sk:''},blank={pl:'',cz:'',sk:''};
    const description={before:blank,after:blank,replacements:[],rules:[{id:'a',placement:'after',field:'attribute',attributeId:'22',match:'equals',value:'1',text}]};
    const update=(html,before,next)=>mod.proposeDescription(html,'pl_PL',{before,values:{22:before}},
        {group:501,id:22,name:'Przewód'},next,{templates:{custom:{description}}});
    const manual='<p class="seller">Przewód na zdjęciu.</p>';
    const added=update(manual,'0','1');
    assert.equal(added.warning,'');
    assert.ok(added.html.startsWith(manual));
    assert.match(added.html,/Zestaw zawiera przewód/);
    assert.equal(update(added.html,'1','0').html,manual);
});
test('a manual edit in the target row is not replaced, even if another row contains the original value',()=>{
    const render=mod.renderCatalogTemplate('pc','pl',mod.templateInputs({913:'Tiny'},[]),'HP');
    const existing=render.replace('<dt>Rodzaj obudowy</dt><dd>Tiny</dd>','<dt>Rodzaj obudowy</dt><dd>Tiny, wersja specjalna</dd><dt>Notatka</dt><dd>Tiny</dd>');
    const plan=mod.proposeDescription(existing,'pl_PL',{name:'HP',before:'Tiny',values:{913:'Tiny'}},{id:913,group:47,name:'Typ obudowy'},'Tower');
    assert.ok(plan.warning); assert.equal(plan.html,existing);
});
test('office PC: change disk type and capacity in reformatted Shoper HTML without rewriting the product title',()=>{
    const values={773:'M.2 NVME',774:'128'}, name='HP ProDesk | 128 GB SSD';
    const html=mod.renderCatalogTemplate('pc','pl',mod.templateInputs(values,[]),name)
        .replaceAll('__BRAK_ZDJECIA__','my-photo.jpg').replace(/>\s+</g,'><')+'<aside>Moja notatka: 128 GB</aside>';
    const type=mod.proposeDescription(html,'pl_PL',{name,values,before:values[773]},{group:47,id:773,name:'Typ dysku twardego'},'SSD+HDD');
    assert.equal(type.warning,'');
    const capacity=mod.proposeDescription(type.html,'pl_PL',{name,values:{...values,773:'SSD+HDD'},before:'128'},{group:47,id:774,name:'Pojemność dysku (GB)'},'300');
    assert.equal(capacity.warning,'');
    assert.equal(capacity.html.match(/SSD\+HDD 300 GB/g)?.length,3);
    assert.ok(capacity.html.includes(name));
    assert.ok(capacity.html.includes('my-photo.jpg'));
    assert.ok(capacity.html.endsWith('<aside>Moja notatka: 128 GB</aside>'));
});
test('matrix grade is repaired in an older description even when the attribute already matches',()=>{
    const grade='Klasa A-(duszki+przetarcia)';
    const existing='<div class="laptop_gradeBox"><img src="/assets/include-matrixGrade2.svg"><p class="grade_p">Klasa A<br>Uwaga operatora</p></div>';
    const plan=html=>mod.proposeDescription(html,'pl_PL',{before:grade,values:{315:grade}},{group:9,id:315,name:'Stan matrycy'},grade);
    const updated=plan(existing);
    assert.equal(updated.warning,'');
    assert.match(updated.html,/delikatne przebarwienia i przetarcia/);
    assert.ok(updated.html.endsWith('<br>Uwaga operatora</p></div>'));
    assert.deepEqual(plan(updated.html),updated);
    assert.ok(plan(existing.replace('Klasa A','Niestandardowy opis')).warning);
});
test('monitor checkbox adds the localized specification line, not a Polish note',()=>{
    const stored=mod.monitorTemplateCZ('Dell','Monitor','U2412','','1920x1200','','24','LED','60 Hz','','','','DP','Tak','none','','none','none','<li>DP</li>','','',false);
    const a={attribute_id:2000,type:'1',name:'Głośniki',options:[]};
    const plan=mod.proposeDescription(stored,'cs_CZ',{before:'0',values:{2000:'0',853:'DP',2001:'Tak'}},
        {id:2000,group:50,name:a.name},'1',null,[a,{attribute_id:2001,type:'2',name:'HDR',options:[]}]);
    assert.equal(plan.warning,'');
    assert.equal(plan.html,stored.replace('<li>HDR: Tak</li>\n                    ','<li>HDR: Tak</li>\n                    <li>Reproduktory: vestavěné</li>'));
});
