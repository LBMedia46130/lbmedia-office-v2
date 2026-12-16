import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {testLoader} from './load-ts.mjs';

const requireTools = createRequire(path.resolve(process.env.LBMEDIA_TEST_TOOLS, 'package.json'));
const {chromium} = requireTools('playwright-core');
const output = process.env.SIGNATURE_OUTPUT;
fs.mkdirSync(output,{recursive:true});
const load = testLoader({
  react:React, 'react/jsx-runtime':createRequire(import.meta.url)('react/jsx-runtime'),
  'next/navigation':{useRouter:()=>({})},
});
const Preview = load('components/companies/CommercialEmailPreview.tsx').default;
const Editor = load('components/companies/AuditProspectionEditor.tsx').default;
const body = "Bonjour,\n\nVotre site présente votre activité, mais le formulaire de contact est difficile à trouver sur mobile. Je vous propose de le rendre accessible dès la page d’accueil.\n\nAuriez-vous quelques minutes cette semaine pour en parler ?\n\nBien cordialement,";
const css = fs.readdirSync('.next/static',{recursive:true})
  .filter(f=>f.endsWith('.css')).map(f=>fs.readFileSync(path.join('.next/static',f),'utf8')).join('\n');
assert.ok(css);
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({deviceScaleFactor:1.5});
  await page.route('**/*',r=>new URL(r.request().url()).pathname==='/brand/lbmedia-signature.png'
    ? r.fulfill({path:'public/brand/lbmedia-signature.png',contentType:'image/png'}) : r.abort());
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:950});
    for(const variant of ['A','B','audit','renvoi']){
      const editor = variant==='audit' || variant==='renvoi';
      const markup=renderToStaticMarkup(editor
        ? React.createElement(Editor,{isResend:variant==='renvoi',prospectionId:'demo',initialRecipientEmail:'contact@example.invalid',
          initialSubject:'Faciliter les demandes de contact sur mobile',initialEmailContent:body})
        : React.createElement(Preview,{body,variant}));
      await page.setContent('<!doctype html><html lang="fr"><head><base href="http://127.0.0.1/"><style>'+css+'</style></head><body style="font-family:Arial,sans-serif"><main style="width:100%;max-width:740px;margin:auto;padding:12px">'+markup+'</main></body></html>');
      const card = page.locator('table').filter({hasText:'Laurent BARRES'}).first();
      const bounds = await card.boundingBox();
      const img = page.getByAltText('LBMedia');
      assert.equal(await img.evaluate(i=>i.naturalWidth),500);
      assert.equal(await page.locator('a').count(),3);
      assert.equal(await page.getByText(/^Si vous ne souhaitez/).count(),1);
      const notice = page.getByText(/^Si vous ne souhaitez/);
      const bottom = await notice.boundingBox();
      const firstLine = await notice.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().top + window.scrollY;
      });
      assert.ok(firstLine >= bounds.y + bounds.height + 20);
      for (const colorScheme of ['dark','light']) {
        await page.emulateMedia({colorScheme});
        assert.deepEqual(await notice.evaluate(el=>{
          const style=getComputedStyle(el);
          return [style.fontSize,style.color,style.backgroundColor];
        }),['12px','rgb(55, 65, 81)','rgb(255, 255, 255)']);
      }
      const overflow = await page.evaluate(()=>[...document.querySelectorAll('table,td,a,div')].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>[el.tagName,el.clientWidth,el.scrollWidth,el.innerText.slice(0,20)]));
      console.log(width,variant,bounds.width,bounds.height,overflow);
      assert.equal(overflow.length,0);
      if(width===1440){
        assert.equal(bounds.width,520);
        assert.equal((await img.boundingBox()).width,132);
      }
      const target = editor ? page.getByText(variant==='renvoi' ? 'Aperçu du renvoi' : 'Aperçu avant envoi',{exact:true}).locator('../../..') : card.locator('..');
      if(variant==='renvoi'){
        assert.ok((await target.innerText()).includes('L’archive initiale reste inchangée.'));
      } else if(variant==='audit'){
        if(width!==320) await target.screenshot({path:path.join(output,width===1440?'prospection.png':'mobile.png')});
      }else if(width===1440){
        await page.screenshot({clip:{x:bounds.x-14,y:bounds.y-14,width:Math.max(520,bottom.width)+28,height:bottom.y+bottom.height-bounds.y+28},
          path:path.join(output,'signature-'+variant+'.png')});
      }
    }
  }
} finally { await browser.close(); }
