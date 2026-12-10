/* Playwright: реальный локальный интерфейс, отдельные контексты и управляемые
   часы. Координаты игрока/врага и состояние автомата не подменяются. */
async page=>{
 const results=[],errors=[];const check=(v,m)=>{if(!v)throw new Error(m)};
 for(const[width,height]of[[320,568],[390,844],[568,320],[844,390],[1280,900],[1440,1000]]){
  const language=width===390||width===1440?'ru':'en';
  const c=await page.context().browser().newContext({viewport:{width,height},hasTouch:true,reducedMotion:'reduce'});
  try{
   await c.addInitScript(language=>{
    localStorage.setItem('labyrinth.preferences.v1',JSON.stringify({language,hand:'left',difficulty:'minotaur',music:false,effects:false}));
    window.clock=0;let core;
    Object.defineProperty(window,'MazeCore',{get:()=>core,set(v){core=v;const s=v.Game.prototype.start;v.Game.prototype.start=function(){window.g=this;this.now=()=>window.clock;return s.call(this)}}});
    const p=CanvasRenderingContext2D.prototype,rect=p.fillRect;
    p.fillRect=function(x,y,w,h){if(this.canvas.id==='board'){if(w===this.canvas.width&&h===this.canvas.height)window.greenShelters=0;else if(this.fillStyle==='#15563c')window.greenShelters++;}return rect.call(this,x,y,w,h)};
   },language);
   const tab=await c.newPage();tab.on('pageerror',e=>errors.push(e.message));const url=new URL(page.url());url.hash='maze=L1-00000000';await tab.goto(url.href);
   await tab.locator('#primary').tap();
   const initial=await tab.evaluate(()=>({walls:g.maze.cells.join(','),shelters:[...g.shelters]}));
   check(initial.shelters.length===5,'Не пять укрытий');
   const approach=()=>tab.evaluate(()=>{
    const blocked=new Set([g.maze.exit]);const nearest=[...g.shelters].sort((a,b)=>MazeCore.shortestPath(g.maze,g.position,a,blocked).length-MazeCore.shortestPath(g.maze,g.position,b,blocked).length)[0];
    const route=MazeCore.shortestPath(g.maze,g.position,nearest,blocked);
    for(const n of route){if(g.steps)window.clock+=145;const d=Object.entries(MazeCore.DIRECTIONS).find(([d,[dx,dy]])=>g.position%15+dx===n%15&&Math.floor(g.position/15)+dy===Math.floor(n/15))[0];const key={up:'ArrowUp',right:'ArrowRight',down:'ArrowDown',left:'ArrowLeft'}[d];document.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));document.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true}));}
    return {room:g.position,entered:g.hideUntil-10000};
   });
   const entered=await approach();
   check(await tab.evaluate(()=>g.isHidden&&g.minotaurState==='lost'&&g.usedShelters.size===1&&window.greenShelters>0),'Вход/зелёный символ/потеря цели');
   await tab.locator('#pause').tap();const frozen=await tab.evaluate(()=>[g.remaining(),g.shelterRemaining(),g.minotaurPosition]);
   await tab.evaluate(()=>{window.clock=40000});await tab.waitForTimeout(50);
   check(JSON.stringify(frozen)===JSON.stringify(await tab.evaluate(()=>[g.remaining(),g.shelterRemaining(),g.minotaurPosition])),'Пауза расходует укрытие');
   await tab.locator('#primary').tap();
   const advance=async t=>{await tab.evaluate(t=>{window.clock=g.startedAt+t-g.elapsed},t);await tab.waitForTimeout(50)};
   await advance(entered.entered+449);check(await tab.evaluate(()=>g.minotaurState==='lost'),'Потеря цели слишком коротка');
   await advance(entered.entered+450);check(await tab.evaluate(()=>g.minotaurState==='search'&&g.isHidden),'Нет состояния поиска');
   await advance(entered.entered+9999);check(await tab.evaluate(()=>g.isHidden),'Укрытие завершилось раньше 10 секунд');
   if(width===320||width===1280)await tab.screenshot({path:`/tmp/labirint-shelter-${width}.png`,fullPage:true});
   await advance(entered.entered+10000);check(await tab.evaluate(()=>!g.isHidden&&g.minotaurState==='chase'&&g.status==='playing'),'Нет возобновления погони на 10 секундах');
   check(await tab.evaluate(t=>Math.abs(g.remaining()-(180000-t))<1,entered.entered+10000),'Укрытие остановило общий таймер');
   const out=await tab.evaluate(()=>{const n=MazeCore.shortestPath(g.maze,g.position,0)[0];return Object.entries(MazeCore.DIRECTIONS).find(([d,[dx,dy]])=>g.position%15+dx===n%15&&Math.floor(g.position/15)+dy===Math.floor(n/15))[0]});
   await tab.locator(`[data-dir="${out}"]`).tap();await tab.evaluate(()=>{window.clock+=145});const reverse={up:'down',down:'up',left:'right',right:'left'}[out];await tab.locator(`[data-dir="${reverse}"]`).tap();
   check(await tab.evaluate(room=>g.position===room&&!g.isHidden&&g.usedShelters.size===1,entered.room),'Повторный вход восстановил защиту');
   // Заканчиваем попытку часами, затем используем настоящую кнопку повтора.
   await advance(180000);await tab.evaluate(()=>{window.clock=0});await tab.locator('#primary').tap();
   check(await tab.evaluate(i=>g.maze.cells.join(',')===i.walls&&JSON.stringify(g.shelters)===JSON.stringify(i.shelters)&&g.usedShelters.size===0&&g.minotaurPosition===224,initial),'Повтор изменил M1/укрытия');
   const again=await approach();check(await tab.evaluate(()=>g.isHidden),'Повтор не восстановил укрытие');
   await tab.evaluate(()=>{window.clock+=145});await tab.locator(`[data-dir="${out}"]`).tap();
   check(await tab.evaluate(()=>!g.isHidden&&g.minotaurState==='chase'),'Выход не вернул преследование');
   await tab.evaluate(()=>{window.clock+=145});await tab.locator(`[data-dir="${reverse}"]`).tap();
   check(await tab.evaluate(()=>!g.isHidden&&g.usedShelters.size===1),'Ранний выход позволил бесконечное укрытие');
   const layout=await tab.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,text:document.querySelector('#hunt-status').textContent}));
   check(!layout.overflow,'Горизонтальное переполнение');
   check(layout.text.includes(language==='ru'?'Преследование':'Chasing'),'Нет перевода состояния');
   results.push({width,height,language,hide:'10s exact',states:['chase','lost','search'],pause:'passed',singleUse:'passed',retry:'same M1 and five shelters',touch:'passed'});
  }finally{await c.close()}
 }
 check(!errors.length,errors.join('\n'));return {results,errors};
}
