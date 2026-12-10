'use strict';
const assert = require('node:assert/strict');
const { Game, DIRECTIONS, shortestPath, seededMaze, fromCode, AttemptHistory, sharePayload } = require('./maze.js');
const I18n = require('./i18n.js');
const { trial, simulate } = require('./minotaur.balance.cjs');

// Контрольный коридор 0—1—2—5—8—7—6—3—4 в сетке 3×3.
const maze = { size: 3, cells: Array(9).fill(15), exit: 7 };
for (const [a, b] of [[0,1],[1,2],[2,5],[5,8],[8,7],[7,6],[6,3],[3,4]]) {
  const [dx,dy,wall,opposite] = Object.values(DIRECTIONS).find(([dx,dy]) => a % 3 + dx === b % 3 && Math.floor(a/3) + dy === Math.floor(b/3));
  maze.cells[a] &= ~wall; maze.cells[b] &= ~opposite;
}
assert.deepEqual(shortestPath(maze, 0, 8), [1,2,5,8]);
assert.deepEqual(shortestPath(maze, 2, 2), []);
assert.equal(shortestPath(maze, -1, 2), null);
assert.equal(shortestPath({ size: 2, cells: [15,15,15,15] }, 0, 3), null);
// BFS выбирает кратчайший путь также в графе с циклом, не зацикливается.
const loop = { size: 2, cells: [9,3,12,6] };
assert.equal(shortestPath(loop,0,3).length,2);

let clock = 0;
const game = new Game(maze, () => clock, { difficulty:'minotaur',minotaurProfile:'DFS' });
assert(game.requiresKey); assert(game.doorLocked); assert.equal(game.minotaurPosition,8);
game.tick(); assert.equal(game.minotaurSteps,0); assert.equal(game.move('right'),false);
game.start(); clock=7999; game.tick(); assert.equal(game.minotaurPosition,8);
clock=8000; game.tick(); assert.equal(game.minotaurPosition,5);
clock=8449; game.tick(); assert.equal(game.minotaurPosition,5);
clock=8450; game.tick(); assert.equal(game.minotaurPosition,2);
clock=9350; game.tick(); assert.equal(game.status,'lost'); assert.equal(game.lossReason,'minotaur');
assert.equal(game.elapsed,9350); assert.equal(game.minotaurPosition,game.position);
assert.equal(game.move('right'),false); assert(game.minotaurVisible);

clock=0; const pause = new Game(maze,()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS'});
pause.start(); clock=7999; pause.pause(); clock=30000; pause.tick();
assert.equal(pause.minotaurPosition,8); assert.equal(pause.remaining(),180000-7999);
pause.start(); clock=30001; pause.tick(); assert.equal(pause.minotaurPosition,5);
pause.pause(); const position=pause.minotaurPosition; clock+=10000; pause.tick(); assert.equal(pause.minotaurPosition,position);
const retry = pause.retry(); assert.equal(retry.minotaurPosition,8); assert.equal(retry.nextMinotaurAt,8000);
assert.equal(retry.nextPlayerAt,0); assert.equal(retry.steps,0); assert(!retry.hasKey); assert.equal(retry.lossReason,null);

clock=0; const speed = new Game(maze,()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS'}); speed.start();
assert(speed.move('right')); clock=144; assert(!speed.move('right')); assert.equal(speed.lastEvent,'cooldown');
clock=145; assert(speed.move('right')); clock=290; assert(speed.move('down'));
clock=435; assert(speed.move('down')); assert.equal(speed.status,'lost');
assert.equal(speed.lossReason,'minotaur','Противник опасен до начала преследования');

// Встречный ход на одном времени: Минотавр приходит в клетку игрока до
// обработки его попытки обменяться клетками; получить проход без коллизии нельзя.
clock=0; const swap=new Game(maze,()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS'}); swap.start();
swap.move('right'); clock=145; swap.move('right');
clock=8000; swap.tick(); assert.equal(swap.minotaurPosition,5); assert.equal(swap.position,2);
clock=8450; assert.equal(swap.move('down'),false); assert.equal(swap.status,'lost');
assert.equal(swap.position,2); assert.equal(swap.minotaurPosition,2);

clock=0; const timeout=new Game(maze,()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS',minotaurDelayMs:180000});
timeout.start(); clock=180000; timeout.tick(); assert.equal(timeout.lossReason,'timeout');
assert.equal(timeout.minotaurSteps,0); assert.equal(timeout.elapsed,180000);

clock=0; const playerPause=new Game(maze,()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS'}); playerPause.start();
playerPause.move('right'); clock=50; playerPause.pause(); clock=10000; playerPause.start();
assert.equal(playerPause.move('right'),false); clock=10094; assert.equal(playerPause.move('right'),false);
clock=10095; assert(playerPause.move('right'),'145 мс шага не расходуются на паузе');
// Постоянный маркер не расширяет свет, память или геометрию.
clock=0; const visible=new Game(seededMaze(0),()=>clock,{difficulty:'minotaur',minotaurProfile:'DFS'});
const fog=JSON.stringify([[...visible.lit],[...visible.seen],visible.maze.cells]);
assert(visible.minotaurVisible); assert(!visible.lit.has(visible.minotaurPosition));
assert(!visible.canSee(visible.minotaurPosition),'Маркер не раскрывает комнату');
assert.equal(JSON.stringify([[...visible.lit],[...visible.seen],visible.maze.cells]),fog);
visible.start(); clock=8000; visible.tick();
assert(visible.minotaurVisible); assert(!visible.canSee(visible.minotaurPosition));
assert.equal(JSON.stringify([[...visible.lit],[...visible.seen],visible.maze.cells]),fog);
visible.pause(); assert(visible.minotaurVisible);
for(const difficulty of ['normal','hard','ariadne']){
 const legacy=new Game(seededMaze(0),()=>0,{difficulty});
 assert(!legacy.minotaurVisible); assert.equal(legacy.minotaurPosition,null);
}
assert(timeout.minotaurVisible,'Маркер остаётся после истечения времени');
const a=trial(0), b=trial(0); assert.deepEqual(a,b,'Повтор расписания даёт тот же исход');
let wallChecks=0;
for (let seed=0; seed<2000; seed++) {
  const original=seededMaze(seed), copy=JSON.stringify(original), result=trial(seed);
  assert.deepEqual(fromCode(original.code),original); assert.equal(JSON.stringify(original),copy);
  assert(['won','lost'].includes(result.status));
  for(const [from,to] of result.enemyMoves){
    const direction=Object.values(DIRECTIONS).find(([dx,dy])=>from%15+dx===to%15&&Math.floor(from/15)+dy===Math.floor(to/15));
    assert(direction); assert.equal(original.cells[from]&direction[2],0,'Минотавр не проходит сквозь стену'); wallChecks++;
  }
  if(result.status==='won') assert(result.elapsed<=180000);
}
const report=simulate(2000); assert(report.won>0); assert(report.blockedAtStart>0);
assert.equal(report.won+report.lost,2000);
// Этот тест фиксирует выявленное ограничение, а не утверждает баланс готовым.
assert.equal(report.blockedAtStart,437);
assert.equal(I18n.normalizePreferences({difficulty:'minotaur',minotaurProfile:'DFS'}).difficulty,'minotaur');
assert.match(I18n.shareText('ru',game),/Минотавр/); assert.match(I18n.shareText('en',game),/Minotaur/);
assert.match(sharePayload(game,'file:///game/index.html').text,/пойман Минотавром/);
const history=new AttemptHistory();
for(const difficulty of ['ariadne','minotaur']){
 const g=new Game(maze,()=>0,{difficulty,minotaurProfile:'DFS'});g.start();g.now=()=>180000;g.tick();
 assert.equal(history.recordPair(g).previous,null);
}
console.log(`Успешно: Минотавр — BFS, 8 секунд/450 мс/145 мс, столкновения и обмен клетками, пауза, повтор, тайм-аут, ${wallChecks} переходов без стен.`);
console.log(`Баланс DFS: ${report.won}/2000 побед оракула; ${report.blockedAtStart} начальных блокировок обязательного пути. Исторический профиль DFS; сравнение M1/H1 — в minotaur.study.cjs.`);
