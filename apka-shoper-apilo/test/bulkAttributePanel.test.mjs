import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import axios from 'axios';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';

test('model search and pasted IDs share one review; only accepted rows can be written', async () => {
    const dom = new JSDOM('<div id="app"></div>');
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(document.querySelector('#app'));
    const original = axios.defaults.adapter;
    const calls = [];
    let write;
    const description='<div class="laptop_gradeBox"><img src="/assets/include-keyboard2.svg"><p class="grade_p">QWERTY</p></div><p>Ręczna uwaga</p>';
    axios.defaults.adapter = async config => {
        calls.push(config.url);
        const url = config.url;
        if(url.endsWith('/apply')) write=JSON.parse(config.data);
        if(url.endsWith('/search/attributes')) assert.equal(config.params.groups,'9');
        const data = url.endsWith('/related-products') ? {packs:[{id:'p',name:'Akcesoria',productIds:[99]}],assignments:[{productId:13,packId:'old'}]} :
            url.endsWith('/assign') ? (assert.deepEqual(JSON.parse(config.data),{productId:calls.filter(s=>s.endsWith('/assign')).length===1?12:13,packId:'p'}),{success:true}) :
            url.endsWith('/products') ? {pages:1,list:[{id:12,name:'ThinkPad T480'}]} :
            url.endsWith('/groups') ? {groups:[9]} :
            url.endsWith('/attributes') ? {pages:1,list:[{id:21,attribute_id:21,group:9,type:'1',name:'Podświetlenie klawiatury'},{id:22,attribute_id:22,group:9,type:'1',name:'Druga cecha'}]} :
            url.endsWith('/apply') ? {verified:true} : {id:url.includes('/12/') ? 12 : 13,
                before:url.includes('/12/') ? '0' : null, status:url.includes('/12/') ? 'ready' : 'missing',revision:'v'+calls.filter(s=>s===url).length,
                edits:[{attrId:21,name:'Podświetlenie klawiatury',type:'1',before:'0',value:'1'},{attrId:22,name:'Druga cecha',type:'1',before:'0',value:'1'}],
                descriptions:{pl_PL:description},values:{21:'0',22:'0'}};
        return { config, data, status:200, statusText:'OK', headers:{} };
    };
    const change = async (el, value) => act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
        el.dispatchEvent(new dom.window.Event(el.tagName === 'SELECT' ? 'change' : 'input', {bubbles:true}));
    });
    const button = name => [...document.querySelectorAll('button')].find(el => el.textContent.includes(name));
    const click = el => act(() => { el.click(); });
    try {
        const bundle = await build({entryPoints:[new URL('../src/BulkAttributePanel.tsx',import.meta.url).pathname],
            bundle:true, platform:'node', jsx:'automatic', format:'esm', write:false, loader:{'.css':'empty'}, define:{'import.meta.env.VITE_API_URL':'undefined'},
            plugins:[{name:'shared-dependencies',setup(b) {
                b.onResolve({filter:/^(react(?:\/jsx-runtime)?|lucide-react|axios)$/}, args => ({path:import.meta.resolve(args.path),external:true}));
            }}]});
        const {default:Panel} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
        await act(() => root.render(React.createElement(Panel,{authToken:'test'})));
        const inputs = document.querySelectorAll('.ba-search input');
        await change(inputs[0],'T480');
        await act(() => new Promise(resolve => setTimeout(resolve,450)));
        await click(button('ThinkPad'));
        assert.equal(document.querySelector('textarea').value,'12');
        await change(document.querySelector('textarea'),'12, 13; 12');
        await click(button('Pobierz atrybuty'));
        await change(document.querySelectorAll('.ba-search input')[1],'klawiatury');
        await act(() => new Promise(resolve => setTimeout(resolve,450)));
        await click(button('Podświetlenie'));
        await change(document.querySelector('select'),'1');
        await change(document.querySelectorAll('.ba-search input')[1],'druga');
        await act(() => new Promise(resolve => setTimeout(resolve,450)));
        await click(button('Druga cecha'));
        await change(document.querySelectorAll('select')[1],'1');
        await click(button('Pobierz podgląd'));
        assert.equal(calls.filter(s => s.endsWith('/preview')).length,2);
        assert.equal(document.querySelector('[aria-label="Zatwierdź produkt 13"]').checked,false);
        assert.equal(document.querySelector('[aria-label="Zatwierdź produkt 12"]').checked,false);
        await click(document.querySelector('.ba-product summary'));
        assert.equal(document.querySelectorAll('.ba-product table')[0].tBodies[0].rows.length,2);
        assert.match(document.querySelector('.ba-product iframe').srcdoc,/ss-keyboard-backlight/);
        await click(document.querySelector('[aria-label="Zatwierdź produkt 12"]'));
        await click(button('Zapisz w Shoperze (1)'));
        assert.deepEqual(calls.filter(s => s.endsWith('/apply')),['/api/shoper-bulk-attributes/12/apply']);
        assert.match(write.descriptions.pl_PL,/ss-keyboard-backlight/);
        assert.deepEqual(write.changes,[{attributeId:21,value:'1'},{attributeId:22,value:'1'}]);
        assert.ok(write.descriptions.pl_PL.endsWith('<p>Ręczna uwaga</p>'));
        await change(document.querySelector('select'),'0');
        assert.equal(document.querySelector('table'),null);
        await click(document.querySelector('fieldset input[type=checkbox]'));
        await click(button('Pobierz podgląd'));
        assert.equal(document.querySelector('[aria-label="Zatwierdź produkt 13"]').checked,true);
        await click(document.querySelector('[aria-label="Zatwierdź produkt 12"]'));
        await click(button('Zapisz w Shoperze (1)'));
        assert.equal(write.revision,'v3');
        assert.equal(write.acceptMissing,true);
        assert.deepEqual(calls.slice(-2),['/api/shoper-bulk-attributes/13/preview','/api/shoper-bulk-attributes/13/apply']);
        await click(button('Paczki powiązane'));
        await change(document.querySelector('textarea'),'12,13,99');
        await change(document.querySelector('select'),'p');
        await click(button('Przypisz paczkę (2)'));
        assert.equal(calls.filter(s=>s.endsWith('/assign')).length,2);
        assert.equal(button('Przypisz paczkę (0)').disabled,true);
    } finally {
        await act(() => root.unmount());
        axios.defaults.adapter = original;
        dom.window.close();
        delete globalThis.window; delete globalThis.document; delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    }
});
