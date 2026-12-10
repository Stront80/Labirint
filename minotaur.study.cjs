'use strict';
// Один и тот же игрок с полным знанием карты для трёх профилей. Он
// обходит текущую клетку противника и пользуется доступным укрытием при
// угрозе. Это воспроизводимая стратегия, не доказательство общей проходимости.
const fs=require('node:fs');
const {Game,seededMaze,DIRECTIONS,shortestPath}=require('./maze.js');
function plan(maze,from,blocked,neighbors){
 const parent=new Int32Array(225).fill(-1),q=[from];parent[from]=from;
 for(let c=0;c<q.length;c++){const i=q[c];for(const n of neighbors[i]){
  if(parent[n]!==-1||blocked.has(n))continue;parent[n]=i;q.push(n);
 }}
 return to=>{if(parent[to]===-1)return null;const p=[];for(let i=to;i!==from;i=parent[i])p.push(i);return p.reverse()};
}
function direction(a,b){return b-a===1?'right':b-a===-1?'left':b-a===15?'down':'up'}
// Стратегии нужен только порог <=6. Ограниченный BFS возвращает 7 для
// дальних целей, сохраняя решения стратегии и сокращая стоимость измерений.
function nearDistance(neighbors,from,to){
 const seen=new Int8Array(225).fill(-1),q=[from];seen[from]=0;
 for(let c=0;c<q.length;c++){const i=q[c];if(i===to)return seen[i];if(seen[i]===6)continue;for(const n of neighbors[i])if(seen[n]===-1){seen[n]=seen[i]+1;q.push(n)}}
 return 7;
}
// Контрфактическая проверка только для исследовательского игрока. Копии
// наборов и маршрута исключают изменение настоящего состояния попытки.
function snapshot(game,now){
 const g=Object.assign(Object.create(Object.getPrototypeOf(game)),game);
 g.now=now;g.usedShelters=new Set(game.usedShelters);g.route=[...game.route];
 g.seen=new Set(game.seen);g.lit=new Set(game.lit);g.shelters=[];return g;
}
function dangerSoon(game,neighbors,clock){
 let time=clock;const g=snapshot(game,()=>time);
 for(let i=0;i<24;i++){
  g.tick();if(g.finished)return g.status==='lost';
  const blocked=new Set([g.minotaurPosition]);if(!g.hasKey)blocked.add(g.maze.exit);
  const path=plan(g.maze,g.position,blocked,neighbors)(g.hasKey?g.maze.exit:g.keyPosition);
  if(path?.length)g.move(direction(g.position,path[0]));
  if(g.finished)return g.status==='lost';time+=145;
 }
 return false;
}
function reachesShelter(game,path,clock){
 let time=clock;const g=snapshot(game,()=>time);
 for(const cell of path){if(!g.move(direction(g.position,cell))||g.finished)return false;time+=145;}
 return true;
}
function trial(seed,profile,policy='safe'){
 let clock=0;const base=seededMaze(seed),g=new Game(base,()=>clock,{difficulty:'minotaur',minotaurProfile:profile});
 const values=Object.values(DIRECTIONS);
 const neighbors=g.maze.cells.map((cell,index)=>values.filter(d=>!(cell&d[2])).map(([dx,dy])=>index+dy*15+dx));
 let detour=null,waits=0;
 g.start();
 if(policy==='direct'){
  const toKey=shortestPath(g.maze,0,g.keyPosition,new Set([g.maze.exit]));
  const path=[...toKey,...shortestPath(g.maze,g.keyPosition,g.maze.exit)];
  for(const n of path){g.move(direction(g.position,n));if(g.finished)break;clock+=145;}
 }else for(let tick=0;tick<1244&&!g.finished;tick++){
  g.tick();if(g.finished)break;
  if(g.isHidden){
   const mouth=shortestPath(g.maze,g.position,0)[0];
   const distance=nearDistance(neighbors,g.minotaurPosition,mouth);
   if(g.minotaurState==='lost'||distance<6&&g.shelterRemaining()>1000){clock+=145;waits++;continue;}
  }
  const blocked=new Set([g.minotaurPosition]);if(!g.hasKey)blocked.add(g.maze.exit);
  const paths=plan(g.maze,g.position,blocked,neighbors),goal=g.hasKey?g.maze.exit:g.keyPosition;
  let path=paths(goal);
  if(detour!==null&&(g.usedShelters.has(detour)||!paths(detour)))detour=null;
  const distance=nearDistance(neighbors,g.minotaurPosition,g.position);
  if(detour===null&&g.shelters.length&&(!path||distance<=6)&&dangerSoon(g,neighbors,clock)){
   let best=Infinity;
   for(const shelter of g.shelters){if(g.usedShelters.has(shelter))continue;const p=paths(shelter);if(p&&p.length&&p.length<best&&reachesShelter(g,p,clock)){best=p.length;detour=shelter;}}
  }
  if(detour!==null)path=paths(detour);
  if(path?.length)g.move(direction(g.position,path[0]));else waits++;
  clock+=145;
 }
 return {status:g.status,reason:g.lossReason,elapsed:g.elapsed,steps:g.steps,used:g.usedShelters.size,waits};
}
function run(profile,start,count){
 const periods=[{name:'control',start,count:2000},{name:'new',start:start+2000,count:count-2000}];
 const reports=[];
 for(const period of periods){
  const stats={profile,period:period.name,start:period.start,count:period.count,direct:{won:0,lost:0},safe:{won:0,lost:0,caught:0,timeout:0,sheltersUsed:0,usedOnMaps:0}};
  for(let seed=period.start;seed<period.start+period.count;seed++){
   for(const policy of ['direct','safe']){
    const r=trial(seed,profile,policy);stats[policy][r.status==='won'?'won':'lost']++;
    if(policy==='safe'){if(r.reason==='minotaur')stats.safe.caught++;if(r.reason==='timeout')stats.safe.timeout++;stats.safe.sheltersUsed+=r.used;if(r.used)stats.safe.usedOnMaps++;}
   }
   if((seed-period.start+1)%1000===0)process.stderr.write(profile+' '+period.name+' '+(seed-period.start+1)+'/'+period.count+'\n');
  }
  reports.push(stats);
 }
 return reports;
}
module.exports={trial,run,snapshot,dangerSoon};
if(require.main===module){const profile=process.argv[2]||'M1H1',out=process.argv[3];const reports=run(profile,0,12000);const text=JSON.stringify({policy:'full knowledge, same direct and safe policies',speed:{player:145,minotaur:450,delay:8000,duration:180000},reports},null,2);if(out)fs.writeFileSync(out,text+'\n');console.log(text);}
