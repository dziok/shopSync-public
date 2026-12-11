import axios from 'axios';
import * as fs from 'fs/promises';
import { TranslateController } from './translate.controller';
import { filterShoperLanguages } from '../template-settings/translation-languages';

describe('wspólne ustawienia języków',()=>{
  afterEach(()=>jest.restoreAllMocks());
  it.each([
    [false,true,['pl_PL','sk_SK']],
    [true,false,['pl_PL','cs_CZ']],
    [false,false,['pl_PL']],
    [true,true,['pl_PL','cs_CZ','sk_SK']],
  ] as const)('CS=%s SK=%s: sends only enabled Shoper versions',async(CS,SK,expected)=>{
    jest.spyOn(fs,'readFile').mockResolvedValue(JSON.stringify({translationLanguages:{CS,SK}}));
    const payload={translations:{pl_PL:{},cs_CZ:{},sk_SK:{}}};
    await filterShoperLanguages(payload);
    expect(Object.keys(payload.translations)).toEqual(expected);
    const post=jest.spyOn(axios,'post').mockRejectedValue(new Error('Unexpected translation'));
    for(const [lang,enabled] of Object.entries({CS,SK})) {
      if(!enabled) await expect(new TranslateController().translate({text:'Test',targetLang:lang})).resolves.toMatchObject({skipped:true});
    }
    expect(post).not.toHaveBeenCalled();
  });
});
