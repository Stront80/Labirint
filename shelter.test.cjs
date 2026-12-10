'use strict';
const assert=require('node:assert/strict');
const {Game,seededMaze,m1Maze,shortestPath,DIRECTIONS}=require('./maze.js');
function direction(a,b,size=15){return Object.entries(DIRECTIONS).find(([d,[dx,dy]])=>a%size+dx===b%size&&Math.floor(a/size)+dy===Math.floor(b/size))[0]}
const base=seededMaze(0),saved=JSON.stringify(base),overlay=m1Maze(base);
assert.equal(JSON.stringify(base),saved);assert.deepEqual(m1Maze(overlay),overlay);
const edges=m=>m.cells.reduce((n,c)=>n+Object.values(DIRECTIONS).filter(d=>!(c&d[2])).length,0)/2;
assert.equal(edges(base),224);assert.equal(edges(overlay),256);
for(const difficulty of ['normal','hard','ariadne']){
 const g=new Game(base,()=>0,{difficulty});assert.deepEqual(g.maze,base);assert.deepEqual(g.shelters,[]);
}
let clock=0;
const make=()=>new Game(base,()=>clock,{difficulty:'minotaur',minotaurDelayMs:180000});
const g=make();assert.equal(g.shelters.length,5);assert.equal(new Set(g.shelters).size,5);
g.start();
const room=g.shelters.reduce((best,i)=>shortestPath(g.maze,0,i,new Set([g.maze.exit])).length<shortestPath(g.maze,0,best,new Set([g.maze.exit])).length?i:best);
for(const next of shortestPath(g.maze,0,room,new Set([g.maze.exit]))){assert(g.move(direction(g.position,next)));clock+=145;}
assert(g.isHidden);assert.equal(g.minotaurState,'lost');assert(g.usedShelters.has(room));
const entered=g.hideUntil-10000;
clock=entered+449;g.tick();assert.equal(g.minotaurState,'lost');
clock=entered+450;g.tick();assert.equal(g.minotaurState,'search');
clock=entered+9999;g.tick();assert(g.isHidden);
clock=entered+10000;g.tick();assert(!g.isHidden);assert.equal(g.minotaurState,'chase');
assert.equal(g.remaining(),180000-clock);
const entrance=shortestPath(g.maze,room,0)[0];
assert(g.move(direction(room,entrance)));clock+=145;assert(g.move(direction(entrance,room)));
assert(!g.isHidden);assert.equal(g.usedShelters.size,1,'Повторный вход не восстанавливает защиту');
const retry=g.retry();assert.deepEqual(retry.maze,g.maze);assert.deepEqual(retry.shelters,g.shelters);
assert(!retry.isHidden);assert.equal(retry.usedShelters.size,0);assert.equal(retry.minotaurState,'chase');

// Изолированные начальные состояния проверяют границы автомата. Геометрия
// и последующие ходы настоящие; это не обходные команды в интерфейсе.
clock=0;const pause=make();pause.start();pause.position=pause.shelters[0];pause.reveal();pause.enterShelter(0);
clock=1000;pause.pause();const rest=pause.shelterRemaining();clock=60000;pause.tick();assert.equal(pause.shelterRemaining(),rest);
pause.start();clock=69000;pause.tick();assert(!pause.isHidden);assert.equal(pause.minotaurState,'chase');

clock=0;const early=make();early.start();early.position=early.shelters[0];early.enterShelter(0);
const exit=shortestPath(early.maze,early.position,0)[0];clock=145;early.move(direction(early.position,exit));
assert(!early.isHidden);assert.equal(early.minotaurState,'chase');assert.equal(early.usedShelters.size,1);

clock=0;const camp=new Game(base,()=>clock,{difficulty:'minotaur'});camp.start();camp.position=camp.shelters[0];camp.reveal();
const mouth=shortestPath(camp.maze,camp.position,0)[0];camp.minotaurPosition=mouth;camp.enterShelter(0);
clock=8000;camp.tick();assert.notEqual(camp.minotaurPosition,mouth,'Противник ушёл от входа первым поисковым ходом');
clock=8900;camp.tick();assert(shortestPath(camp.maze,camp.minotaurPosition,mouth).length>=2);assert(camp.isHidden);
assert.notEqual(camp.minotaurPosition,camp.position);

clock=0;const collision=make();collision.start();const shelter=collision.shelters[0];
collision.position=shortestPath(collision.maze,shelter,0)[0];collision.minotaurPosition=shelter;
collision.move(direction(collision.position,shelter));assert.equal(collision.lossReason,'minotaur');assert.equal(collision.usedShelters.size,0);

clock=0;const finite=make();finite.start();
for(const shelter of finite.shelters){finite.position=shelter;finite.enterShelter(clock);assert(finite.isHidden);clock+=10000;finite.tick();assert(!finite.isHidden);}
assert.equal(finite.usedShelters.size,5);assert.equal(finite.remaining(),130000);
for(const shelter of finite.shelters){finite.position=shelter;finite.enterShelter(clock);assert(!finite.isHidden);}

// Один большой скачок часов и частые tick должны дать одинаковый
// исход, включая точную границу истечения укрытия внутри скачка.
let ta=0,tb=0;
const ca=new Game(base,()=>ta,{difficulty:'minotaur'}),cb=new Game(base,()=>tb,{difficulty:'minotaur'});
for(const c of [ca,cb]){c.start();c.position=c.shelters[0];c.reveal();c.enterShelter(0);}
ta=20000;ca.tick();for(tb=0;tb<20000;tb+=145)cb.tick();tb=20000;cb.tick();
assert.deepEqual([ca.status,ca.lossReason,ca.elapsed,ca.minotaurPosition,ca.minotaurState,ca.activeShelter],
 [cb.status,cb.lossReason,cb.elapsed,cb.minotaurPosition,cb.minotaurState,cb.activeShelter]);
const {createHash}=require('node:crypto');
assert.equal(createHash('sha256').update(JSON.stringify({cells:overlay.cells,exit:overlay.exit,key:retry.keyPosition,shelters:retry.shelters})).digest('hex'),
 '16366c5965a32a0bc05335d781212e87994b565ca52b3ec9408f37ce2de0560b');

for(let seed=0;seed<2000;seed++){
 const b=seededMaze(seed),original=JSON.stringify(b),game=new Game(b,()=>0,{difficulty:'minotaur'});
 assert.equal(edges(game.maze)-edges(b),32);assert.equal(JSON.stringify(b),original);
 // Число рёбер само по себе не обнаруживает односторонний проход или
 // дыру во внешней стене. Проверяем каждую сторону итоговой карты.
 for(let index=0;index<game.maze.cells.length;index++){
  for(const [dx,dy,wall,opposite] of Object.values(DIRECTIONS)){
   const x=index%15+dx,y=Math.floor(index/15)+dy;
   if(x<0||y<0||x>=15||y>=15){assert(game.maze.cells[index]&wall,'Внешняя стена закрыта');continue;}
   assert.equal(Boolean(game.maze.cells[index]&wall),Boolean(game.maze.cells[y*15+x]&opposite),'Стены соседних комнат взаимны');
  }
 }
 const withoutShelters=new Game(b,()=>0,{difficulty:'minotaur',minotaurProfile:'M1'});
 assert.deepEqual(game.maze,withoutShelters.maze,'Укрытия не меняют геометрию M1');
 assert.equal(game.keyPosition,withoutShelters.keyPosition,'Сравнение M1/H1 использует один ключ');
 assert(shortestPath(game.maze,0,game.keyPosition,new Set([game.maze.exit])),'Ключ доступен до отпирания двери');
 assert(shortestPath(game.maze,game.keyPosition,game.maze.exit),'От ключа можно дойти до выхода');
 assert.equal(game.shelters.length,5);assert.equal(new Set(game.shelters).size,5);
 assert.deepEqual(game.maze,game.retry().maze);assert.deepEqual(game.shelters,game.retry().shelters);
 for(const s of game.shelters){
  assert.equal(Object.values(DIRECTIONS).filter(d=>!(game.maze.cells[s]&d[2])).length,1);
  assert(shortestPath(game.maze,0,s,new Set([game.maze.exit])));
  assert(![0,224,game.keyPosition,game.maze.exit].includes(s));
 }
}
console.log('Успешно: M1 — 32 прохода, H1 — 5 доступных тупиков; 2000 повторов, 10 секунд, одноразовость, поиск без караула, пауза, столкновения и первые три режима.');
