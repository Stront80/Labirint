'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Game, DIRECTIONS, seededMaze, fromCode, keyRoom, AttemptHistory, sharePayload } = require('./maze.js');
const I18n = require('./i18n.js');

// Независимый поиск маршрута проверяет достижимость при запертой двери.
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
let blockedChecks = 0;
for (let seed = 0; seed < 2000; seed++) {
  const maze = seededMaze(seed), original = JSON.stringify(maze);
  let time = 0;
  const game = new Game(maze, () => time, { difficulty: 'ariadne' });
  assert.notEqual(game.keyPosition, 0); assert.notEqual(game.keyPosition, maze.exit);
  assert.equal(keyRoom(fromCode(maze.code)), game.keyPosition);
  assert.equal(JSON.stringify(maze), original, 'Размещение ключа не меняет L1');
  const toKey = route(maze, 0, game.keyPosition, maze.exit);
  assert(toKey && toKey.length, 'Ключ доступен без пересечения запертого выхода');
  assert.equal(game.move(toKey[0]), false);
  assert.equal(game.keyVisible, game.lit.has(game.keyPosition));
  game.start();
  for (const direction of toKey) { time += 145; assert(game.move(direction)); }
  assert(game.hasKey); assert(!game.doorLocked); assert(!game.keyVisible);
  assert.equal(game.lastEvent, 'key');
  game.pause(); const remaining = game.remaining(); time += 10000;
  assert.equal(game.remaining(), remaining); assert(game.hasKey);
  assert.equal(game.move('up'), false); game.start();
  const toExit = route(maze, game.position, maze.exit);
  assert(toExit); for (const direction of toExit) { time += 145; assert(game.move(direction)); }
  assert.equal(game.status, 'won'); assert.equal(game.steps, toKey.length + toExit.length);
  assert(!game.keyVisible); assert.equal(game.route.length, game.steps + 1);
  assert.equal(game.move('up'), false);
  const retry = game.retry();
  assert.equal(retry.keyPosition, game.keyPosition); assert(!retry.hasKey); assert(retry.doorLocked);
  assert.equal(retry.steps, 0); assert.equal(retry.remaining(), 180000);

  const toDoor = route(maze, 0, maze.exit);
  const locked = new Game(maze, () => 0, { difficulty: 'ariadne' }); locked.start();
  for (const direction of toDoor.slice(0, -1)) locked.move(direction);
  if (!locked.hasKey) {
    const snapshot = JSON.stringify([locked.position, locked.steps, locked.route, [...locked.seen]]);
    assert.equal(locked.move(toDoor.at(-1)), false); assert.equal(locked.lastEvent, 'locked');
    assert.equal(locked.status, 'playing');
    assert.equal(JSON.stringify([locked.position, locked.steps, locked.route, [...locked.seen]]), snapshot);
    blockedChecks++;
  }
  for (const difficulty of ['normal', 'hard']) {
    const legacy = new Game(maze, () => 0, { difficulty });
    assert.equal(legacy.keyPosition, null); assert(!legacy.doorLocked); assert(!legacy.keyVisible);
    legacy.start(); for (const direction of toDoor) assert(legacy.move(direction));
    assert.equal(legacy.status, 'won', 'Прежние режимы не требуют ключа');
  }
}
assert(blockedChecks > 100, 'Проверен отказ у двери до получения ключа на разных картах');
// Контракт A1 фиксирует расположение ключа независимо от будущей настройки RULES.
assert.deepEqual([0, 1, 42, 0xffffffff].map(seed => keyRoom(seededMaze(seed))), [38, 41, 61, 64]);
assert.throws(() => keyRoom({ size: 2, cells: [15, 15, 15, 15], exit: 3 }), RangeError);
const g = new Game(seededMaze(42), () => 0, { difficulty: 'ariadne' }); g.start();
for (const direction of route(g.maze, 0, g.keyPosition, g.maze.exit).slice(0, -1)) g.move(direction);
assert(g.keyVisible); // Рядом с ключом, но ещё не в его комнате.
const seen = g.seen.size, key = g.keyPosition;
const back = { up: 'down', down: 'up', left: 'right', right: 'left' };
const approach = route(g.maze, 0, key, g.maze.exit);
for (const direction of approach.slice(0, -1).reverse().map(d => back[d])) g.move(direction);
assert(g.seen.has(key)); assert(!g.keyVisible, 'Исследованный ключ вне текущего света скрыт');
assert(g.seen.size >= seen);
g.now = () => 180000; g.tick(); assert.equal(g.status, 'lost'); assert(!g.keyVisible);
assert(!g.hasKey); assert.equal(g.move('up'), false);
const history = new AttemptHistory();
for (const difficulty of ['normal', 'hard', 'ariadne']) {
  const a = new Game(seededMaze(42), () => 0, { difficulty }); a.start(); a.now = () => 180000; a.tick();
  assert.equal(history.recordPair(a).previous, null, 'Разные режимы не сравниваются');
}
assert.equal(I18n.normalizePreferences({ difficulty: 'ariadne' }).difficulty, 'ariadne');
assert.match(I18n.shareText('ru', g), /Ключ Ариадны/);
assert.match(I18n.shareText('en', g), /Ariadne/);
assert.match(sharePayload(g, 'https://example.test/Labirint/').url, /\/Labirint\/#maze=L1-/);
assert.match(sharePayload(g, 'https://example.test/').text, /Ключ Ариадны/);

// Статический комплект подходит и для корня домена, и для /Labirint/.
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (/^(?:https?:|data:|#)/.test(ref)) continue;
  assert(!ref.startsWith('/'), `Абсолютный путь ресурса: ${ref}`);
  assert(fs.existsSync(path.join(__dirname, ref)), ref);
}
assert(fs.existsSync(path.join(__dirname, 'assets/story.webp')));
assert.equal(fs.readFileSync(path.join(__dirname, 'CNAME'), 'utf8'), 'labirint.yaco.site\n');
assert(fs.existsSync(path.join(__dirname, '.nojekyll')));
assert.equal((html.match(/href="https:\/\/yaco.site" target="_blank" rel="noopener noreferrer"/g) || []).length, 3);
console.log(`Успешно: Ключ Ариадны — 2000 L1-карт, ключ и выход достижимы, ${blockedChecks} проверок запертой двери, совместимость режимов и статические ресурсы.`);
