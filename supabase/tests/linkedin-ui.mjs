import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {testLoader} from './load-ts.mjs';
if(!process.env.LBMEDIA_UI_TEST_MODULE_DIR)throw Error('Isolated UI module directory required');
const require=createRequire(path.join(process.env.LBMEDIA_UI_TEST_MODULE_DIR,'package.json'));
const {JSDOM}=require('jsdom');const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://office.invalid'});
globalThis.window=dom.window;globalThis.document=dom.window.document;
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.HTMLElement=dom.window.HTMLElement;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
window.confirm=()=>true;
const React=require('react');const {render,screen,fireEvent,waitFor,cleanup}=require('@testing-library/react');
let state,posts=0,resets=0,mode='transactional',unavailable=false,requests=0;
const initial=()=>({id:randomUUID(),channel:'linkedin',news_id:null,group_id:randomUUID(),title:'Fictional subject',
  status:'published',linkedin_revision:0,content:'Original content',brief:'Original brief',
  image_url:'https://example.invalid/shared.png',image_alt:'Original ALT',hashtags:'#test',link_url:'https://example.invalid/link',
  scheduled_at:null,published_at:'2026-11-01T10:00:00Z',published_url:'https://www.linkedin.com/feed/update/urn:li:share:100/',
  brevo_campaign_id:null,brevo_send_approved_at:null,created_at:'2026-11-01T10:00:00Z',updated_at:'2026-11-01T10:00:00Z'});
let attempts=[],events=[];
let tabRows = null;
const reply=value=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});
const fetch=async(url,options={})=>{
  requests++;
  assert.ok(String(url).startsWith('/api/publications/'),'No external service allowed');
  if (tabRows) {
    const [, id, action] = String(url).match(/^\/api\/publications\/([^/]+)(?:\/([^/]+))?$/);
    const row = tabRows.find(publication => publication.id === id);
    assert.ok(row);
    if (action === 'linkedin-history') return reply({ success: true, mode: 'transactional', revision: row.linkedin_revision,
      blocked: false, visualLocked: false, attempts: [], events: [] });
    if (action === 'generate') {
      assert.equal(options.method, 'POST');
      row.content = `Texte généré ${row.channel}`;
    } else {
      assert.equal(options.method, 'PATCH');
      const body = JSON.parse(options.body);
      if (row.channel === 'linkedin') assert.equal(body.linkedin_revision, row.linkedin_revision);
      row.content = body.content;
    }
    if (row.channel === 'linkedin') row.linkedin_revision++;
    row.updated_at = new Date(Date.parse(row.updated_at) + 60_000).toISOString();
    return reply({ success: true, publication: row });
  }
  if(String(url).endsWith('/linkedin-history')) {
    if(unavailable)return new Response(JSON.stringify({success:false,message:'Suivi fictif indisponible'}),{status:503});
    return reply({success:true,mode,revision:state.linkedin_revision,blocked:mode==='paused'||attempts.some(a=>['reserved','sending','uncertain'].includes(a.state)),
      visualLocked:true,effectiveImageUrl:state.image_url,effectiveImageAlt:state.image_alt,attempts,events});
  }
  const body=JSON.parse(options.body);assert.equal(options.method==='PATCH'?body.linkedin_revision:body.revision,state.linkedin_revision);
  if(options.method==='PATCH') {
    assert.ok(!('image_url' in body),'Grouped historic image must not be rewritten');
    Object.assign(state,body,{linkedin_revision:state.linkedin_revision+1});return reply({success:true,publication:state});
  }
  if(String(url).endsWith('/reset-linkedin')) {
    resets++;assert.equal(body.confirmed,true);assert.ok(body.request_id);
    Object.assign(state,{status:'draft',published_at:null,published_url:null,scheduled_at:null,linkedin_revision:state.linkedin_revision+1});
    return reply({success:true,publication:state,message:'Suppression déclarée, non vérifiée par API.'});
  }
  if(String(url).endsWith('/publish-linkedin')) {
    posts++;assert.ok(body.request_id);Object.assign(state,{status:'published',linkedin_revision:state.linkedin_revision+1});
    return reply({success:true,publication:state,message:'Publication fictive enregistrée.'});
  }
  if(String(url).endsWith('/resolve-linkedin')) {
    assert.equal(body.confirmed,true);assert.equal(body.workers_stopped,true);assert.equal(body.resolution,'not_published');
    attempts=[{...attempts[0],state:'cancelled'}];state.linkedin_revision++;
    return reply({success:true,publication:state,message:'Résolution manuelle fictive enregistrée.'});
  }
  throw Error('Unexpected mocked route '+url);
};
const load=testLoader({react:React,'react/jsx-runtime':require('react/jsx-runtime'),'next/navigation':{
  useRouter:()=>({refresh(){}}), useSearchParams:()=>new URLSearchParams(),
}},
  {window,document,navigator,crypto:globalThis.crypto,fetch});
const Editor=load('components/news/PublicationEditor.tsx').default;
const show=()=>render(React.createElement(Editor,{publication:structuredClone(state),label:'LinkedIn',locks:{linkedin:null},facebookManualBlock:null}));
let checks=0;
async function check(label,fn){await fn();checks++;console.log('PASS',label);cleanup();}
try {
  await check('published -> declared reset -> correction -> validation -> double-click publish',async()=>{
    state=initial();attempts=[];events=[];posts=0;resets=0;show();
    const reset=await screen.findByRole('button',{name:'Remettre en brouillon',exact:true});assert.equal(reset.disabled,true);
    fireEvent.click(screen.getByLabelText(/Je déclare avoir supprimé/));fireEvent.click(reset);
    await waitFor(()=>assert.equal(state.status,'draft'));assert.equal(resets,1);
    assert.equal(state.content,'Original content');assert.equal(state.brief,'Original brief');
    assert.equal(state.image_url,'https://example.invalid/shared.png');assert.equal(state.image_alt,'Original ALT');
    assert.equal(screen.queryByRole('button',{name:'Régénérer le visuel'}),null);
    await waitFor(()=>assert.equal(screen.getByDisplayValue('Original content').disabled,false));
    fireEvent.change(screen.getByDisplayValue('Original content'),{target:{value:'Corrected fictional content'}});
    const validate=screen.getByRole('button',{name:'Valider',exact:true});fireEvent.click(validate);
    await waitFor(()=>assert.equal(state.status,'ready'));
    const publish=screen.getByRole('button',{name:'Publier maintenant',exact:true});
    await waitFor(()=>assert.equal(publish.disabled,false));fireEvent.click(publish);fireEvent.click(publish);
    await waitFor(()=>assert.equal(state.status,'published'));assert.equal(posts,1);assert.equal(state.content,'Corrected fictional content');
  });
  await check('uncertain result blocks editing until explicitly resolved without a POST',async()=>{
    state={...initial(),status:'failed',linkedin_revision:2};posts=0;
    attempts=[{id:randomUUID(),revision:1,state:'uncertain',source:'manual',created_at:'2026-11-01T10:00:00Z',
      error_message:'Résultat incertain fictif',snapshot:{content:'Original content'},published_url:null}];show();
    await screen.findAllByText('Résultat incertain fictif');assert.equal(screen.getByDisplayValue('Original content').disabled,true);
    fireEvent.change(screen.getByLabelText('Résultat de ma vérification'),{target:{value:'not_published'}});
    fireEvent.click(screen.getByLabelText(/J’ai vérifié manuellement/));
    const button=screen.getByRole('button',{name:'Enregistrer la résolution manuelle'});assert.equal(button.disabled,true);
    fireEvent.click(screen.getByLabelText(/L’ancien traitement est terminé/));fireEvent.click(button);
    await screen.findByText('Résolution manuelle fictive enregistrée.');
    await waitFor(()=>assert.equal(screen.getByDisplayValue('Original content').disabled,false));assert.equal(posts,0);
  });
  await check('history outage fails closed and displays a recoverable error',async()=>{
    state={...initial(),status:'ready'};attempts=[];unavailable=true;show();await screen.findByText('Suivi fictif indisponible');
    assert.equal(screen.getByRole('button',{name:'Publier maintenant',exact:true}).disabled,true);unavailable=false;
    fireEvent.click(screen.getByRole('button',{name:'Actualiser le suivi'}));
    await waitFor(()=>assert.equal(screen.getByRole('button',{name:'Publier maintenant',exact:true}).disabled,false));
  });
  await check('paused mode blocks actions without changing publication status',async()=>{
    mode='paused';state={...initial(),status:'ready'};show();await screen.findByText(/Le parcours LinkedIn est suspendu/);
    assert.equal(screen.getByRole('button',{name:'Publier maintenant',exact:true}).disabled,true);assert.equal(state.status,'ready');
  });
  await check('legacy mode keeps existing controls and does not expose reset',async()=>{
    mode='legacy';state={...initial(),status:'ready'};delete state.linkedin_revision;show();
    await waitFor(()=>assert.equal(screen.getByRole('button',{name:'Publier maintenant',exact:true}).disabled,false));
    assert.ok(screen.getByRole('button',{name:'Marquer comme publié'}));assert.equal(screen.queryByRole('button',{name:'Remettre en brouillon',exact:true}),null);
  });
  await check('corrected publication can be explicitly reprogrammed without a POST',async()=>{
    mode='transactional';state={...initial(),status:'ready'};attempts=[];posts=0;show();
    await waitFor(()=>assert.equal(screen.getByRole('button',{name:'Publier maintenant',exact:true}).disabled,false));
    fireEvent.change(document.querySelector('input[type="datetime-local"]'),{target:{value:'2099-12-01T10:00'}});
    fireEvent.click(screen.getByRole('button',{name:'Planifier',exact:true}));
    await waitFor(()=>assert.equal(state.status,'scheduled'));assert.ok(state.scheduled_at);assert.equal(posts,0);
    await screen.findByText('Publication planifiée');
  });
  await check('other support renders without any LinkedIn request',async()=>{
    state={...initial(),channel:'facebook',status:'ready'};requests=0;show();
    await waitFor(()=>assert.equal(screen.getByRole('button',{name:'Publier maintenant',exact:true}).disabled,false));
    assert.equal(screen.queryByRole('region',{name:'Suivi LinkedIn'}),null);assert.equal(requests,0);
  });
  await check('declinations retain independent generated and saved texts when switching, even with stale page props', async () => {
    const Tabs = load('components/news/DeclinationTabs.tsx').default;
    tabRows = [
      { ...initial(), news_id: 'article', group_id: null, channel: 'linkedin', status: 'draft', content: '' },
      { ...initial(), news_id: 'article', group_id: null, channel: 'facebook', status: 'draft', content: '' },
    ];
    const stale = structuredClone(tabRows);
    const tabs = rows => React.createElement(Tabs, { publications: rows, locks: { linkedin: null }, facebookManualBlock: null });
    const select = channel => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${channel}.*Réseau`) }));
    const generate = async channel => {
      select(channel);
      const generation = screen.getByRole('button', { name: 'Générer avec l’IA', exact: true });
      await waitFor(() => assert.equal(generation.disabled, false));
      fireEvent.click(generation);
      await screen.findByDisplayValue(`Texte généré ${channel.toLowerCase()}`);
    };
    const view = render(tabs(stale));
    await generate('LinkedIn');
    await generate('Facebook');
    select('LinkedIn');
    const field = await screen.findByDisplayValue('Texte généré linkedin');
    await waitFor(() => assert.equal(field.disabled, false));
    fireEvent.change(field, { target: { value: 'Texte LinkedIn enregistré' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer', exact: true }));
    await screen.findByText('Modifications enregistrées.');
    view.rerender(tabs(structuredClone(stale)));
    select('Facebook');
    assert.ok(screen.getByDisplayValue('Texte généré facebook'));
    select('LinkedIn');
    assert.ok(screen.getByDisplayValue('Texte LinkedIn enregistré'));

    view.unmount();
    render(tabs(structuredClone(tabRows)));
    select('LinkedIn');
    assert.ok(screen.getByDisplayValue('Texte LinkedIn enregistré'));
    select('Facebook');
    assert.ok(screen.getByDisplayValue('Texte généré facebook'));
    assert.ok(tabRows.every(row => row.image_url === 'https://example.invalid/shared.png' && row.status === 'draft'));
    tabRows = null;
  });
  console.log('RESULT',checks,'UI groups passed; all requests simulated');
} catch(error) { console.error('FAIL',error.message.split('\n\n')[0]);process.exitCode=1; } finally {cleanup();dom.window.close();}
