import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
const endpoint = process.argv[2];
const page = (await (await fetch(`${endpoint}/json`)).json()).find(item => item.type === 'page');
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
let id = 0;
const command = (method, params = {}) => new Promise((resolve, reject) => {
  const request = ++id;
  const listener = event => {
    const message = JSON.parse(event.data);
    if (message.id !== request) return;
    socket.removeEventListener('message', listener);
    if (message.error || message.result?.exceptionDetails) reject(new Error(JSON.stringify(message.error || message.result.exceptionDetails)));
    else resolve(message.result);
  };
  socket.addEventListener('message', listener);
  socket.send(JSON.stringify({ id: request, method, params }));
});
const evaluate = async expression => (await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
const markdown = '- **Parent heading**\n\n  1. First child with `inline_identifier`\n\n  2. Second child with **emphasis**. ' +
  'Continuation text stays in the same item. '.repeat(6) + '\n\n  3. Third child remains at the same nesting level.\n\nOutside paragraph.\n';
try {
  await evaluate(`(async()=>{
    document.querySelector('#newBtn').click();
    const source=document.querySelector('#sourceEditor'),button=document.querySelector('#sourceModeBtn');
    if(source.classList.contains('hidden'))button.click();
    source.value=${JSON.stringify(markdown)};source.dispatchEvent(new Event('input',{bubbles:true}));button.click();
    for(let i=0;i<100&&!document.querySelector('#wysiwyg ol li > [data-list-content]');i++)await new Promise(r=>setTimeout(r,20));
    const style=document.createElement('style');style.textContent='#wysiwyg ol > li { margin-block:1.5em; }';document.head.append(style);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  })()`);
  const points = await evaluate(`(()=>{
    const editor=document.querySelector('#wysiwyg'),children=[...editor.querySelectorAll('ol > li > [data-list-content]')];
    const rect=node=>{const r=document.createRange();r.selectNodeContents(node);return r.getBoundingClientRect()};
    return children.slice(0,-1).flatMap((content,index)=>{
      const a=rect(content),b=rect(children[index+1]),gap=b.top-a.bottom;
      if(gap<20)throw new Error('Loose-list fixture needs a real vertical gap: '+gap);
      return [.3,.7].flatMap(fraction=>[a.left-12,editor.getBoundingClientRect().right-50].map(x=>({x,y:a.bottom+gap*fraction})))
    });
  })()`);
  for (let pass = 0; pass < 5; pass++) for (const point of points) {
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    const selected = await evaluate(`(()=>{
      const s=getSelection(),slot=document.querySelector('[data-caret-gap]'),r=slot?.getBoundingClientRect();
      return {inGap:Boolean(slot?.contains(s.anchorNode)),top:r?.top,bottom:r?.bottom};
    })()`);
    assert.equal(selected.inGap, true, `Gap click must have an editable landing point: ${JSON.stringify({point,selected})}`);
    assert.ok(selected.top <= point.y && selected.bottom >= point.y, `Caret line must contain the clicked Y: ${JSON.stringify({point,selected})}`);
  }
  const wrapped = await evaluate(`(()=>{const c=document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')[1],r=document.createRange();r.selectNodeContents(c);const lines=[...r.getClientRects()].filter(r=>r.width>0),last=lines.at(-1);return {x:lines[0].left-12,y:(last.top+last.bottom)/2}})()`);
  for (const type of ['mousePressed','mouseReleased']) await command('Input.dispatchMouseEvent',{type,...wrapped,button:'left',clickCount:1});
  assert.ok(await evaluate(`(()=>{const c=document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')[1],s=getSelection(),r=document.createRange();r.selectNodeContents(c);r.setEnd(s.anchorNode,s.anchorOffset);return c.contains(s.anchorNode)&&r.toString().length>50})()`), 'Marker-side clicks on a wrapped row must retain that row');
  const dragEnd = await evaluate(`(()=>{const c=document.querySelectorAll('#wysiwyg ol > li > [data-list-content]')[2],r=c.getBoundingClientRect();return {x:r.left+35,y:(r.top+r.bottom)/2}})()`);
  await command('Input.dispatchMouseEvent',{type:'mousePressed',x:points[0].x,y:points[0].y,button:'left',clickCount:1});
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',...dragEnd,buttons:1});
  await command('Input.dispatchMouseEvent',{type:'mouseReleased',...dragEnd,button:'left',clickCount:1});
  assert.equal(await evaluate('!getSelection().isCollapsed'),true,'Dragging from an empty landing point must select text');
  const outside = await evaluate(`(()=>{const p=document.querySelector('#wysiwyg > p:last-child'),r=p.getBoundingClientRect();return {x:r.left+20,y:(r.top+r.bottom)/2}})()`);
  for (const type of ['mousePressed', 'mouseReleased']) await command('Input.dispatchMouseEvent', { type, ...outside, button: 'left', clickCount: 1 });
  assert.equal(await evaluate("Boolean(getSelection().anchorNode?.parentElement?.closest('#wysiwyg > p'))"), true, 'Ordinary paragraph clicks must remain native');
  await evaluate("document.querySelector('#sourceModeBtn').click()");
  assert.equal(await evaluate("document.querySelector('#sourceEditor').value"), markdown, 'Pointer placement must not change source');
  const fixtures = [
    { source: '# Heading\n\nFirst paragraph.\n\nSecond paragraph.\n', selector: '#wysiwyg > p:last-child' },
    { source: '- Parent heading\n\n  1. First child\n\n  2. Second child\n', selector: '#wysiwyg ol > li:first-child > [data-list-content]' },
    { source: '- Parent heading\n\n  1. First child\n\n  2. Second child\n', selector: '#wysiwyg ol > li:nth-child(2) > [data-list-content]', before: 'Second child' },
    { source: '> First quote paragraph.\n>\n> Second quote paragraph.\n', selector: '#wysiwyg blockquote > p:last-child' }
  ];
