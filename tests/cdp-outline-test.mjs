import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const endpoint = process.argv[2];
const page = (await (await fetch(`${endpoint}/json`)).json()).find(page => page.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})});
let id=0;
const command=(method,params={})=>new Promise((resolve,reject)=>{
  const request=++id,timer=setTimeout(()=>{socket.removeEventListener('message',listener);reject(new Error(`${method} timeout`))},15000);
  const listener=event=>{const message=JSON.parse(event.data);if(message.id!==request)return;
    clearTimeout(timer);socket.removeEventListener('message',listener);
    if(message.error||message.result?.exceptionDetails)reject(new Error(JSON.stringify(message.error||message.result.exceptionDetails)));
    else resolve(message.result)};
  socket.addEventListener('message',listener);socket.send(JSON.stringify({id:request,method,params}));
});
const evaluate=async expression=>(await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})).result.value;
async function waitFor(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await new Promise(r=>setTimeout(r,25))}throw new Error(`Outline readiness: ${expression}`)}
const label = text => `[...document.querySelectorAll('#outline .outline-label')].find(n=>n.textContent.includes(${JSON.stringify(text)}))`;
const toggle = text => `${label(text)}.parentElement.querySelector('.outline-toggle')`;
const expanded = text => `${toggle(text)}?.getAttribute('aria-expanded')`;
const visible = text => `Boolean(${label(text)}?.getClientRects().length)`;
async function click(expression){
  const point=await evaluate(`(()=>{const n=${expression};if(!n)throw new Error('Missing outline control');n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  for(const type of ['mousePressed','mouseReleased'])await command('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
}
const markdown='# Document\n\n## **Section A**\n\n'+'Body paragraph.\n\n'.repeat(70)+'### Child A\n\n#### Grandchild\n\n## Section B\n\n#### Skipped child\n\n## Repeat\n\n### First repeated child\n\n## Repeat\n\n### Second repeated child\n';
async function seed(source){
  const docId=await evaluate(`(()=>{document.querySelector('#newBtn').click();const s=document.querySelector('#sourceEditor'),b=document.querySelector('#sourceModeBtn');if(s.classList.contains('hidden'))b.click();s.value=${JSON.stringify(source)};s.dispatchEvent(new Event('input',{bubbles:true}));b.click();document.querySelector('[data-sidebar-mode="outline"]').click();return document.querySelector('.tab.active').dataset.id})()`);
  await waitFor("Boolean(document.querySelector('#wysiwyg h1')?.textContent==='Document'&&document.querySelectorAll('#outline .outline-label').length===10)");
  return docId;
}
try{
  const first=await seed(markdown);
  assert.equal(await evaluate(expanded('Section A')),'true');
  assert.equal(await evaluate(`${label('Grandchild')}.parentElement.querySelector('.outline-toggle')===null`),true,'Leaves must not advertise collapse');
  const scroll=await evaluate("document.querySelector('#editorPane').scrollTop");
  await click(toggle('Child A'));await click(toggle('Section A'));
  assert.equal(await evaluate(visible('Child A')),false);
  assert.equal(await evaluate(visible('Skipped child')),true,'Sibling branches must remain visible');
  assert.equal(await evaluate("document.querySelector('#editorPane').scrollTop"),scroll,'Folding the outline must not scroll the document');
  await click(toggle('Section A'));
  assert.equal(await evaluate(visible('Child A')),true);
  assert.equal(await evaluate(visible('Grandchild')),false,'Parent expansion must retain nested fold choices');
  await click(label('Child A'));
  await waitFor("document.querySelector('#editorPane').scrollTop>100");
  await click(toggle('Section A'));
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  await waitFor(`${expanded('Section A')}==='false'`);
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"),markdown,'Collapse must not modify source');
  await click(label('Section B'));
  assert.equal(await evaluate("(()=>{const s=document.querySelector('#sourceEditor');return s.value.slice(s.selectionStart,s.selectionEnd)})()"),'## Section B','Title click must retain source navigation');
  const edited='# Preface\n\n'+markdown+'\nBody edit.\n';
  await evaluate(`(()=>{const s=document.querySelector('#sourceEditor');s.value=${JSON.stringify(edited)};s.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await waitFor(`${visible('Preface')}&&${expanded('Section A')}==='false'`);
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  await waitFor(`${expanded('Section A')}==='false'&&document.querySelector('#wysiwyg h1')?.textContent==='Preface'`);
  const second=await seed(markdown);
  assert.notEqual(first,second);
  assert.equal(await evaluate(expanded('Section A')),'true','New documents must not inherit another document fold state');
  await click(toggle('Section B'));
  await evaluate(`document.querySelector('.tab[data-id="${first}"]').click()`);
  await waitFor(`${visible('Preface')}&&document.querySelector('#wysiwyg h1')?.textContent==='Preface'`);
  assert.equal(await evaluate(expanded('Section A')),'false','Switching tabs must retain per-document state');
  assert.equal(await evaluate(expanded('Section B')),'true','Other tab state must stay isolated');
  await click(toggle('Section A'));
  const control=await evaluate(`(()=>{const n=${toggle('Section A')};n.focus();return n.getAttribute('aria-controls')})()`);
  for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37});
  assert.equal(await evaluate(`document.getElementById(${JSON.stringify(control)}).hidden`),true,'Keyboard left must collapse');
  for(const type of ['keyDown','keyUp'])await command('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  assert.equal(await evaluate(`document.getElementById(${JSON.stringify(control)}).hidden`),false,'Keyboard right must expand');
  await click(toggle('Repeat'));
  assert.equal(await evaluate(visible('First repeated child')),false);
  assert.equal(await evaluate(visible('Second repeated child')),true,'Duplicate sibling titles need separate state');
  await mkdir(new URL('../.test-artifacts/',import.meta.url),{recursive:true});
  const mode=await evaluate("location.href.includes('app.asar')?'packaged':'source'");
  const capture=await command('Page.captureScreenshot',{format:'png'});
  await writeFile(new URL(`../.test-artifacts/outline-${mode}.png`,import.meta.url),Buffer.from(capture.data,'base64'));
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"),edited,'Outline interactions must retain exact source');
  console.log(JSON.stringify({hierarchicalCollapse:true,nestedState:true,perDocument:true,modeAndEditRetention:true,duplicateTitles:true,keyboard:true,sourceNavigation:true,visualNavigation:true,sourceUnchanged:true}));
}finally{socket.close()}
