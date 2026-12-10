'use strict';
const { Game, seededMaze, DIRECTIONS } = require('./maze.js');

// Независимый от BFS противника поиск маршрута: используется только оракулом
// тестирования, не даёт подсказок игроку и не меняет модель или геометрию.
function route(maze, from, to, blocked = -1) {
  const queue = [from], paths = new Map([[from, []]]);
  for (const index of queue) {
    if (index === to) return paths.get(index);
    for (const [direction, [dx, dy, wall]] of Object.entries(DIRECTIONS)) {
      if (maze.cells[index] & wall) continue;
      const next = index + dy * maze.size + dx;
      if (next === blocked || paths.has(next)) continue;
      paths.set(next, [...paths.get(index), direction]); queue.push(next);
    }
  }
  return null;
}
function rooms(maze, directions) {
  const cells = [0];
  for (const direction of directions) { const [dx, dy] = DIRECTIONS[direction]; cells.push(cells.at(-1) + dy * maze.size + dx); }
  return cells;
}
function trial(seed) {
  const maze = seededMaze(seed); let clock = 0;
  const game = new Game(maze, () => clock, { difficulty: 'minotaur', minotaurProfile: 'DFS' });
  const path = [...route(maze, 0, game.keyPosition, maze.exit), ...route(maze, game.keyPosition, maze.exit)];
  const blockedAtStart = [game.keyPosition, maze.exit].some(goal => rooms(maze, route(maze, 0, goal)).includes(game.minotaurPosition));
  const enemyMoves = [];
  game.start();
  for (const direction of path) {
    const previous = game.minotaurPosition;
    game.move(direction);
    if (previous !== game.minotaurPosition) enemyMoves.push([previous, game.minotaurPosition]);
    if (game.finished) break;
    clock += 145;
  }
  return { code: maze.code, status: game.status, reason: game.lossReason, elapsed: game.elapsed,
    player: game.position, enemy: game.minotaurPosition, key: game.keyPosition,
    steps: game.steps, enemySteps: game.minotaurSteps, blockedAtStart, enemyMoves };
}
function simulate(count = 2000) {
  const report = { maps: count, playerMs: 145, minotaurMs: 450, delayMs: 8000, durationMs: 180000,
    policy: 'кратчайший путь к ключу, затем к выходу; полное знание карты, без ожидания',
    won: 0, lost: 0, blockedAtStart: 0, examples: [], winningExamples: [] };
  for (let seed = 0; seed < count; seed++) {
    const result = trial(seed);
    report[result.status === 'won' ? 'won' : 'lost']++;
    if (result.status === 'won' && report.winningExamples.length < 5) report.winningExamples.push(result.code);
    if (result.blockedAtStart) { report.blockedAtStart++; if (report.examples.length < 5) report.examples.push(result.code); }
  }
  report.note = 'Доля побед этого оракула не равна человеческой сложности. Остальные неудачи не объявляются доказательством невозможности. Это исходный профиль DFS; игровой четвёртый режим использует отдельный M1/H1.';
  return report;
}
module.exports = { route, trial, simulate };
if (require.main === module) console.log(JSON.stringify(simulate(), null, 2));
