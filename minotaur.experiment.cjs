'use strict';
// Изолированный исследовательский инструмент. Игра этот файл не импортирует.
// Все дополнительные проходы создаются только в копиях карт в памяти.
const { Game, seededMaze, DIRECTIONS } = require('./maze.js');
const { route } = require('./minotaur.balance.cjs');
function variant(seed, count) {
  const maze = seededMaze(seed); maze.cells = [...maze.cells];
  const walls = [];
  for (let i=0; i<225; i++) for (const direction of ['right','down']) {
    const [dx,dy,wall,opposite] = DIRECTIONS[direction];
    const x=i%15+dx, y=Math.floor(i/15)+dy;
    if(x<15&&y<15&&(maze.cells[i]&wall)) walls.push([i,y*15+x,wall,opposite]);
  }
  let state=(seed^0x9e3779b9)>>>0;
  for(let i=walls.length-1;i>0;i--){
    state=(Math.imul(state,1664525)+1013904223)>>>0;
    const j=Math.floor(state/4294967296*(i+1));[walls[i],walls[j]]=[walls[j],walls[i]];
  }
  for(const [a,b,wall,opposite] of walls.slice(0,count)){maze.cells[a]&=~wall;maze.cells[b]&=~opposite;}
  return maze;
}
for(const corridors of [32,64]){
  let won=0;
  for(let seed=0;seed<2000;seed++){
    const maze=variant(seed,corridors);let clock=0;
    const game=new Game(maze,()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS'});
    const path=[...route(maze,0,game.keyPosition,maze.exit),...route(maze,game.keyPosition,maze.exit)];
    game.start();for(const direction of path){game.move(direction);if(game.finished)break;clock+=145;}
    if(game.status==='won')won++;
  }
  console.log(JSON.stringify({experimentOnly:true,maps:2000,extraCorridors:corridors,edges:224+corridors,fastestRouteWins:won,losses:2000-won}));
}
