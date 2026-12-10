/* Playwright: функция принимает page, открытую на локальной игре.
   Контексты изолированы. Подменяются только часы для граничных сценариев;
   стены, BFS, столкновения и обработчики ввода используются настоящие. */
async page => {
  const results=[], errors=[], browser=page.context().browser();
  const check=(condition,message)=>{if(!condition)throw new Error(message)};
  for(const [width,height] of [[320,568],[390,844],[568,320],[844,390],[1280,900],[1440,1000]]){
    const language=width===390||width===1440?'ru':'en';
    const context=await browser.newContext({viewport:{width,height},hasTouch:true,reducedMotion:'reduce'});
    try{
      await context.addInitScript(({language,sound})=>{
        localStorage.setItem('labyrinth.preferences.v1',JSON.stringify({language,hand:'left',difficulty:'minotaur',music:false,effects:sound}));
        window.testClock=0;let core,audio;
        Object.defineProperty(window,'MazeCore',{get:()=>core,set(v){core=v;const start=v.Game.prototype.start;v.Game.prototype.start=function(){window.g=this;this.now=()=>window.testClock;return start.call(this)}}});
        Object.defineProperty(window,'MazeAudio',{get:()=>audio,set(v){audio=v;const Base=v.Soundscape;v.Soundscape=class extends Base{constructor(...a){super(...a);window.sound=this}}}});
        const p=CanvasRenderingContext2D.prototype,fill=p.fill,rect=p.fillRect;
        p.fillRect=function(x,y,w,h){
          if(this.canvas.id==='board'){
            if(w===this.canvas.width&&h===this.canvas.height){window.redDrawn=0;window.floorRooms=[];}
            else if(['#233c32','#1c2c27'].includes(this.fillStyle)){
              const u=this.canvas.width*.93/15,p=this.canvas.width*.035;
              window.floorRooms.push(Math.round((y-p)/u)*15+Math.round((x-p)/u));
            }
          }
          return rect.call(this,x,y,w,h);
        };
        p.fill=function(...args){if(this.canvas.id==='board'&&this.fillStyle==='#ff8585')window.redDrawn++;return fill.apply(this,args)};
      },{language,sound:width===390});
      const tab=await context.newPage();tab.on('pageerror',e=>errors.push(e.message));
      const url=new URL(page.url());url.hash='maze=L1-00000000';await tab.goto(url.href);
      check(await tab.locator('input[name="difficulty"]').count()===4,'Нет четырёх режимов');
      // Маркер должен присутствовать уже на стартовом экране.
      check(await tab.evaluate(()=>window.redDrawn>0),'Противник скрыт до старта');
      await tab.locator('#primary').tap();
      const initial=await tab.evaluate(()=>({enemy:g.minotaurPosition,steps:g.minotaurSteps,visible:g.minotaurVisible,drawn:window.redDrawn}));
      check(initial.enemy===224&&initial.steps===0&&initial.visible&&initial.drawn>0,'Противник не виден вне света');
      const terrain=await tab.evaluate(()=>({lit:[...g.lit],seen:[...g.seen]}));
      const marker=await tab.evaluate(()=>{
        const c=document.querySelector('#board'),ctx=c.getContext('2d'),u=c.width*.93/15,p=c.width*.035;
        const image=index=>{const x=p+(index%15)*u,y=p+Math.floor(index/15)*u;return ctx.getImageData(Math.round(x),Math.round(y),Math.floor(u),Math.floor(u)).data};
        // Сравниваем высоту цветных пикселей двух маркеров, не их свечение.
        const bounds=(data,predicate)=>{let lo=Infinity,hi=-1;for(let i=0;i<data.length;i+=4)if(predicate(data[i],data[i+1],data[i+2])){const y=Math.floor(i/4/Math.floor(u));lo=Math.min(lo,y);hi=Math.max(hi,y)}return hi>=lo?hi-lo+1:0};
        const red=bounds(image(g.minotaurPosition),(r,g,b)=>r>180&&r>g+18&&Math.abs(g-b)<20);
        const mint=bounds(image(g.position),(r,g,b)=>r>150&&g>220&&b>180&&g>r+20);
        // Не принимаем контур самого символа за подсветку пола. Проверяем
        // реальные команды пола и пиксели соседних тёмных комнат отдельно.
        const neighbors=[g.minotaurPosition-15,g.minotaurPosition-1].filter(i=>i>=0&&!g.lit.has(i)&&i!==g.maze.exit&&i!==g.keyPosition);
        const samples=neighbors.map(i=>Array.from(ctx.getImageData(Math.round(p+(i%15+.25)*u),Math.round(p+(Math.floor(i/15)+.25)*u),1,1).data));
        return {red,mint,samples,roomRevealed:g.canSee(g.minotaurPosition),floorDrawn:window.floorRooms.includes(g.minotaurPosition)};
      });
      check(marker.red>0&&marker.mint>0&&marker.red/marker.mint>=.8&&marker.red/marker.mint<=1.3,'Размеры маркеров несопоставимы: '+JSON.stringify(marker));
      check(!marker.roomRevealed&&!marker.floorDrawn&&marker.samples.length>0&&marker.samples.every(p=>p.join(',')==='20,32,32,255'),'Маркер осветил комнату: '+JSON.stringify(marker));
      if(width===320||width===1280)await tab.screenshot({path:`/tmp/labirint-1.7-visible-${width}.png`,fullPage:true});
      await tab.evaluate(()=>{window.testClock=7999});await tab.waitForTimeout(50);
      check(await tab.evaluate(()=>g.minotaurSteps===0),'Раннее преследование');
      await tab.evaluate(()=>{window.testClock=8000});await tab.waitForTimeout(50);
      check(await tab.evaluate(()=>g.minotaurSteps===1&&g.position===0&&g.minotaurVisible&&window.redDrawn>0),'Нет движения/видимости вдали');
      check(await tab.evaluate(t=>JSON.stringify([g.lit.size,g.seen.size])===JSON.stringify([t.lit.length,t.seen.length])&&!g.canSee(g.minotaurPosition),terrain),'Преследователь раскрывает карту');
      await tab.locator('#pause').tap();
      const paused=await tab.evaluate(()=>({enemy:g.minotaurPosition,time:g.remaining(),voices:sound.voices.size}));
      await tab.evaluate(()=>{window.testClock=50000});await tab.waitForTimeout(50);
      check(await tab.evaluate(p=>g.minotaurPosition===p.enemy&&g.remaining()===p.time&&sound.voices.size===0&&g.minotaurVisible&&window.redDrawn>0,paused),'Пауза не остановила игру/звук');
      await tab.locator('#primary').tap();
      const near=await tab.evaluate(()=>{
        const distance=MazeCore.shortestPath(g.maze,224,0).length;
        const elapsed=8000+(distance-3)*450;
        return elapsed;
      });
      let framesChecked=0;
      if(width===320||width===1280){
        // На телефоне и компьютере проверяем каждый отдельный ход врага
        // от далёкого угла до текущего света, а не только начальный кадр.
        const first=await tab.evaluate(()=>g.nextMinotaurAt);
        for(let target=first;target<=near;target+=450){
          const sample=await tab.evaluate(target=>{
            window.testClock=g.startedAt+target-g.elapsed;
            return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve({
              visible:g.minotaurVisible,drawn:window.redDrawn,lit:g.lit.size,seen:g.seen.size,
              floorLeak:!g.lit.has(g.minotaurPosition)&&window.floorRooms.includes(g.minotaurPosition)
            }))));
          },target);
          check(sample.visible&&sample.drawn>0&&!sample.floorLeak&&sample.lit===terrain.lit.length&&sample.seen===terrain.seen.length,'Потеря маркера или раскрытие карты во время погони');
          framesChecked++;
        }
      }else await tab.evaluate(target=>{window.testClock=g.startedAt+target-g.elapsed},near);
      await tab.waitForTimeout(80);
      check(await tab.evaluate(()=>g.minotaurDistance===2&&g.minotaurVisible&&window.redDrawn>0),'Противник не нарисован в свете');
      if(width===390)check(await tab.evaluate(()=>sound.context.state==='running'&&sound.voices.size>0),'Нет звуков приближения');
      if(width===320||width===1280)await tab.screenshot({path:`/tmp/labirint-1.7-${width}.png`});
      await tab.evaluate(near=>{window.testClock=g.startedAt+near+900-g.elapsed},near);await tab.waitForTimeout(80);
      check(await tab.evaluate(()=>g.status==='lost'&&g.lossReason==='minotaur'&&g.elapsed<180000),'Нет поражения от столкновения');
      check((await tab.locator('#dialog-title').textContent()).includes(language==='ru'?'Минотавр':'Minotaur'),'Неверный перевод причины поражения');
      check(await tab.evaluate(()=>g.minotaurVisible&&window.redDrawn>0),'Противник исчез при поражении');
      await tab.evaluate(()=>{window.testClock=0});await tab.locator('#primary').tap();
      check(await tab.evaluate(()=>g.minotaurPosition===224&&g.minotaurSteps===0&&!g.hasKey&&g.nextMinotaurAt===8000),'Повтор не сбросил преследование');
      // Контрольная выигрышная карта проверена независимым оракулом модели.
      await tab.evaluate(()=>{
        const walk=targets=>{for(const target of targets){if(g.steps)window.testClock+=145;const delta=target-g.position;const d=delta===1?'right':delta===-1?'left':delta===15?'down':'up';const key={up:'ArrowUp',right:'ArrowRight',down:'ArrowDown',left:'ArrowLeft'}[d];document.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));document.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true}));}};
        walk(MazeCore.shortestPath(g.maze,g.position,g.keyPosition,new Set([g.maze.exit])));walk(MazeCore.shortestPath(g.maze,g.position,g.maze.exit));
      });
      check(await tab.evaluate(()=>g.status==='won'&&g.hasKey&&g.minotaurVisible&&window.redDrawn>0),'Победа/видимость на итоговом экране');
      const geometry=await tab.evaluate(()=>{
        const mobile=matchMedia('(max-width:760px),(max-height:500px) and (max-width:1000px)').matches;
        const nodes=['board','primary','new-maze','share','open-menu'].map(id=>document.getElementById(id));
        return {overflow:document.documentElement.scrollWidth>innerWidth,outside:nodes.filter(n=>{const r=n.getBoundingClientRect();return r.left<0||r.right>innerWidth+1||(mobile&&(r.top<0||r.bottom>innerHeight+1))}).map(n=>n.id)};
      });
      check(!geometry.overflow&&!geometry.outside.length,JSON.stringify(geometry));
      await tab.reload();await tab.locator('#open-menu').tap();
      check(await tab.locator('input[value="minotaur"]').isChecked(),'Режим не сохранён');
      if(width===320)await tab.screenshot({path:'/tmp/labirint-1.7-menu.png'});
      results.push({width,height,language,delayed:'8000ms',idleMovement:'passed',visibility:'always visible; fog unchanged; size comparable',framesChecked,pause:'passed',collision:'passed',retry:'passed',victory:'passed'});
    }finally{await context.close()}
  }
  check(!errors.length,errors.join('\n'));return {results,errors};
}
