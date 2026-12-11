import { diffArrays } from 'diff';
import { parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5';

type Token = { key:string; start:number; end:number };

// Keep source offsets: serializing the parsed tree would rewrite untouched seller HTML.
function tokens(html:string) {
    const result:Token[]=[];
    function walk(node:Tree.ChildNode) {
        const loc=node.sourceCodeLocation;
        if ('tagName' in node) {
            const elementLoc=node.sourceCodeLocation;
            if(elementLoc?.startTag) result.push({key:JSON.stringify([node.tagName,...node.attrs.map(a=>[a.name,a.value]).sort()]),
                start:elementLoc.startTag.startOffset,end:elementLoc.startTag.endOffset});
            node.childNodes.forEach(walk);
            if(elementLoc?.endTag) result.push({key:'/'+node.tagName,start:elementLoc.endTag.startOffset,end:elementLoc.endTag.endOffset});
        } else if(loc) {
            const text=node.nodeName==='#text' && 'value' in node?node.value.replace(/\s+/g,' ').trim():html.slice(loc.startOffset,loc.endOffset);
            let role='';
            const parent=node.parentNode;
            if(parent && 'tagName' in parent && parent.tagName==='dd' && parent.parentNode) {
                const elements=parent.parentNode.childNodes.filter((n):n is Tree.Element=>'tagName' in n);
                const label=elements[elements.indexOf(parent)-1];
                if(label?.tagName==='dt') role=label.childNodes.map(n=>'value' in n?n.value.trim():'').join('');
            }
            if(text)result.push({key:JSON.stringify(['text',role,text]),start:loc.startOffset,end:loc.endOffset});
        }
    }
    parseFragment(html,{sourceCodeLocationInfo:true}).childNodes.forEach(walk);
    return result.sort((a,b)=>a.start-b.start);
}

function matches(source:Token[],pattern:Token[]) {
    const hits:number[]=[];
    for(let i=0;i+pattern.length<=source.length;i++) {
        if(pattern.every((p,j)=>source[i+j].key===p.key))hits.push(i);
        if(hits.length===2)break;
    }
    return hits;
}

export function mergeTemplateSections(stored:string,before:string,after:string):string|null {
    if(before===after)return stored;
    const old=tokens(before), next=tokens(after), current=tokens(stored);
    const diff=diffArrays(old.map(t=>t.key),next.map(t=>t.key));
    const edits:{start:number;end:number;text:string}[]=[];
    let a=0,b=0;
    for(let i=0;i<diff.length;) {
        const chunk=diff[i];
        if(!chunk.added&&!chunk.removed){a+=chunk.count;b+=chunk.count;i++;continue;}
        const from=a,to=b;
        while(i<diff.length && (diff[i].added||diff[i].removed)) {
            if(diff[i].removed)a+=diff[i].count;else b+=diff[i].count;
            i++;
        }
        // A value alone (e.g. "Tiny") is not an anchor. Require surrounding
        // markup and a unique match in BOTH the generator and the stored offer.
        let at:number|undefined;
        for(let radius=2;radius<=24;radius++) {
            const left=Math.max(0,from-radius),right=Math.min(old.length,a+radius);
            const pattern=old.slice(left,right);
            if(!pattern.length || matches(old,pattern).length!==1)continue;
            const hits=matches(current,pattern);
            if(hits.length===1){at=hits[0]+from-left;break;}
        }
        if(at===undefined)return null;
        const insertAfterPrevious=a===from && at>0 && to>0;
        const start=insertAfterPrevious?current[at-1].end:current[at]?.start??current[current.length-1]?.end??0;
        const sameGap=insertAfterPrevious && old[from] && next[b] && current[at] &&
            before.slice(old[from-1].end,old[from].start)===stored.slice(start,current[at].start);
        const end=sameGap?current[at].start:a===from?start:current[at+a-from-1].end;
        // Preserve the template's separator when inserting adjacent inline text.
        const text=b===to?'':after.slice(insertAfterPrevious?next[to-1].end:next[to].start,sameGap?next[b].start:next[b-1].end);
        if(/__BRAK_ZDJECIA__|\bundefined\b/.test(text))return null;
        edits.push({start,end,text});
    }
    edits.sort((x,y)=>y.start-x.start);
    for(let i=0;i<edits.length;i++){
        const e=edits[i];
        if(i && e.end>edits[i-1].start)return null;
        stored=stored.slice(0,e.start)+e.text+stored.slice(e.end);
    }
    return stored;
}
