'use strict';
const assert = require('node:assert/strict');
const { generate, Game, DIRECTIONS, RULES, visibleRooms, seededMaze, fromCode, AttemptHistory, compareAttempts, sharePayload } = require('./maze.js');

// Воспроизводимый набор карт; тест не пишет файлы и не использует сеть.
function seeded(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function solve(maze) {
  const queue = [0], paths = new Map([[0, []]]);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor];
    for (const [name, [dx, dy, wall, opposite]] of Object.entries(DIRECTIONS)) {
      if (maze.cells[index] & wall) continue;
      const x = index % maze.size + dx, y = Math.floor(index / maze.size) + dy;
      assert(x >= 0 && y >= 0 && x < maze.size && y < maze.size, 'Проход не выходит за карту');
      const next = y * maze.size + x;
      assert.equal(maze.cells[next] & opposite, 0, 'Общие стены согласованы');
      if (!paths.has(next)) { paths.set(next, [...paths.get(index), name]); queue.push(next); }
    }
  }
  assert.equal(paths.size, maze.cells.length, 'Все комнаты достижимы');
  return paths.get(maze.exit);
}
let min = Infinity, max = 0;
for (let seed = 1; seed <= 1000; seed++) {
  const maze = generate(seeded(seed));
  const path = solve(maze);
  min = Math.min(min, path.length); max = Math.max(max, path.length);
  let clock = 0;
  const game = new Game(maze, () => clock);
  assert.equal(game.move(path[0]), false, 'До старта движение запрещено');
  game.start();
  assert.equal(game.move('up'), false, 'Внешняя стена не пропускает');
  assert.equal(game.steps, 0);
  for (const direction of path) { clock += 145; assert(game.move(direction)); }
  assert.equal(game.status, 'won');
  assert.equal(game.position, maze.exit);
  assert.equal(game.steps, path.length);
  assert.equal(game.route.length, game.steps + 1, 'Маршрут содержит старт и каждый успешный шаг');
  assert.equal(game.route.at(-1), maze.exit);
  assert(game.seen.has(game.position));
  assert.equal(game.move('left'), false, 'После победы движение запрещено');
}
let clock = 100;
const game = new Game(generate(seeded(42)), () => clock);
game.start(); clock += 120000; game.pause();
assert.equal(game.remaining(), 60000);
clock += 900000;
assert.equal(game.remaining(), 60000, 'Пауза не расходует время');
assert.equal(game.move('right'), false);
game.start(); clock += 59999; game.tick(); assert.equal(game.status, 'playing');
clock++; game.move('right'); assert.equal(game.status, 'lost');
assert.equal(game.remaining(), 0); assert.equal(game.steps, 0);
game.start(); assert.equal(game.status, 'lost', 'Истёкшую игру нельзя продолжить');
// Повтор обязан сбросить результат, но оставить ту же геометрию и выход.
const retry = game.retry();
assert.deepEqual(retry.maze, game.maze);
assert.notEqual(retry.maze.cells, game.maze.cells, 'Повтор не делит изменяемый массив стен');
assert.equal(retry.status, 'ready'); assert.equal(retry.steps, 0);
assert.equal(retry.position, 0); assert.deepEqual(retry.route, [0]);
assert.equal(retry.remaining(), RULES.durationMs);
assert.notEqual(retry.seen, game.seen); assert.notEqual(retry.trail, game.trail);
retry.start();
const route = solve(retry.maze);
assert.equal(retry.move(route[0]), true);
assert.equal(retry.route.length, 2); assert.equal(game.route.length, 1);
// Возврат по коридору сохраняется в полном маршруте, а не теряется в Set.
const reverse = { up: 'down', down: 'up', left: 'right', right: 'left' };
retry.move(reverse[route[0]]);
assert.deepEqual(retry.route, [0, retry.maze.size * DIRECTIONS[route[0]][1] + DIRECTIONS[route[0]][0], 0]);
const beforeWall = retry.route.length;
retry.move('up'); assert.equal(retry.route.length, beforeWall);
assert.equal(retry.finished, false); assert.equal(game.finished, true);
// Проверяем возможность следующей калибровки на изолированных часах,
// не меняя текущие пользовательские значения сложности.
let tunedClock = 0;
const tuned = new Game(generate(seeded(7)), () => tunedClock, { durationMs: 120000, vision: 1.5 });
assert(tuned.seen.size < new Game(tuned.maze).seen.size);
tuned.start(); tunedClock = 120000; tuned.tick(); assert.equal(tuned.status, 'lost');
assert.equal(tuned.retry().remaining(), 120000);
// Контрольная карта: близкая по координатам комната за стеной не видна,
// зато свет проходит по двум открытым сторонам за угол коридора.
const corridor = { size: 3, cells: Array(9).fill(15), exit: 8 };
function connect(a, direction) {
  const [dx, dy, wall, opposite] = DIRECTIONS[direction], b = a + dy * 3 + dx;
  corridor.cells[a] &= ~wall; corridor.cells[b] &= ~opposite;
}
connect(0, 'right'); connect(1, 'down'); connect(4, 'right');
assert.deepEqual([...visibleRooms(corridor, 0, 2)].sort(), [0, 1, 4]);
assert.deepEqual([...visibleRooms(corridor, 0, 1)].sort(), [0, 1]);
assert(!visibleRooms(corridor, 0, 2).has(3), 'Прямая соседняя комната за стеной скрыта');
const explorer = new Game(corridor, () => 0);
explorer.start(); explorer.move('right'); explorer.move('down'); explorer.move('right');
assert(!explorer.lit.has(0)); assert(explorer.seen.has(0), 'Память об исследованных комнатах сохраняется');
const wallSteps = explorer.steps, wallRoute = explorer.route.length, wallSeen = [...explorer.seen];
assert.equal(explorer.move('up'), false);
assert.equal(explorer.steps, wallSteps); assert.equal(explorer.route.length, wallRoute);
assert.deepEqual([...explorer.seen], wallSeen, 'Толчок в стену не исследует новую область');

// В сложном режиме видимость отделена от накопленной памяти исследования.
const hard = new Game(corridor, () => 0, { difficulty: 'hard' });
assert.equal(new Game(corridor).rules.difficulty, 'normal');
assert.equal(new Game(corridor, undefined, { difficulty: 'unknown' }).rules.difficulty, 'normal');
hard.start(); hard.move('right'); hard.move('down'); hard.move('right');
assert(hard.seen.has(0)); assert(!hard.canSee(0), 'Комнаты и следы вне света скрыты');
assert(explorer.canSee(0), 'Обычный режим сохраняет открытые комнаты');
const exploredCount = hard.seen.size;
hard.move('left');
assert(hard.canSee(0), 'Возвращение света снова открывает комнату со следами');
assert.equal(hard.seen.size, exploredCount, 'Возвращение не уменьшает и не удваивает исследование');
hard.pause(); assert(hard.canSee(0), 'Пауза сохраняет текущий обзор');
const hardRetry = hard.retry();
assert.equal(hardRetry.rules.difficulty, 'hard');
assert.deepEqual(hardRetry.maze, hard.maze);
assert.equal(hardRetry.steps, 0); assert.deepEqual(hardRetry.route, [0]);
assert.equal(hardRetry.remaining(), RULES.durationMs);
assert(hardRetry.seen.size < hard.seen.size);
hard.start(); hard.now = () => RULES.durationMs; hard.tick();
assert.equal(hard.status, 'lost');
assert(hard.canSee(7), 'После окончания времени открываются даже непосещённые комнаты');
assert.equal(hard.seen.size, exploredCount, 'Раскрытие карты не увеличивает исследование');
const hardWinner = new Game(seededMaze(42), () => 0, { difficulty: 'hard' });
hardWinner.start(); for (const direction of solve(hardWinner.maze)) hardWinner.move(direction);
assert.equal(hardWinner.status, 'won');
assert(hardWinner.maze.cells.every((_, i) => hardWinner.canSee(i)), 'После победы открывается вся карта');
assert.equal(hardWinner.route.length, hardWinner.steps + 1);
const difficultyHistory = new AttemptHistory();
function finishDifficulty(difficulty) {
  const attempt = new Game(seededMaze(42), () => 0, { difficulty });
  attempt.start(); attempt.now = () => RULES.durationMs; attempt.tick();
  return difficultyHistory.recordPair(attempt);
}
assert.equal(finishDifficulty('normal').previous, null);
assert.equal(finishDifficulty('hard').previous, null, 'Разные сложности не сравниваются');
assert(finishDifficulty('hard').previous, 'Повторные попытки одной сложности сравниваются');
assert(finishDifficulty('normal').previous);

// Коды воспроизводимы, ограничены по формату и закреплены контрольной суммой.
for (let seed = 0; seed < 200; seed++) {
  const map = seededMaze(seed);
  assert.deepEqual(fromCode(map.code.toLowerCase()), map);
  solve(map);
}
for (const invalid of ['', null, 'L2-00000001', 'L1-123', 'L1-XXXXXXXX', 'L1-00000000<script>', 'x'.repeat(10000)]) assert.equal(fromCode(invalid), null);
const { createHash } = require('node:crypto');
const stable = seededMaze(42);
assert.equal(createHash('sha256').update(JSON.stringify({ cells: stable.cells, exit: stable.exit })).digest('hex'), 'cd434320b4469b9ed8cfed041f5d5c9036e3e4d1ef0d029d5ee3686bfca36666');
assert.equal(seededMaze(0xffffffff).code, 'L1-FFFFFFFF');

const previous = { status: 'won', elapsed: 90000, steps: 200, seen: 100 };
assert.equal(compareAttempts(previous, { status: 'won', elapsed: 70000, steps: 188 }), 'На 12 шагов меньше, на 20 с быстрее.');
assert.match(compareAttempts(previous, { status: 'lost', elapsed: 180000, steps: 1 }), /В прошлой попытке выход был найден/);
assert.match(compareAttempts({ status: 'lost', seen: 10 }, { status: 'lost', seen: 20 }), /10 комнат больше/);
assert.equal(compareAttempts(null, previous), 'Первая попытка на этой карте.');
const history = new AttemptHistory(), first = new Game(stable, () => 0);
assert.equal(history.record(first), '', 'Незавершённая попытка не становится результатом');
first.start(); first.now = () => 180000; first.tick();
const firstText = history.record(first);
assert.equal(history.record(first), firstText, 'Повторная отрисовка не сравнивает результат с самим собой');
const second = first.retry(); second.start(); second.now = () => 360000; second.tick();
assert.match(history.record(second), /столько же комнат/);
const other = new Game(seededMaze(43), () => 0); other.start(); other.now = () => 180000; other.tick();
assert.equal(history.record(other), 'Первая попытка на этой карте.');
const differentRules = new Game(stable, () => 0, { vision: 1 });
differentRules.start(); differentRules.now = () => 180000; differentRules.tick();
assert.equal(history.record(differentRules), 'Первая попытка на этой карте.', 'Попытки с разными условиями не сравниваются');

const publicShare = sharePayload(first, 'https://example.test/play?private=omitted#unrelated');
assert.equal(publicShare.url, 'https://example.test/play#maze=L1-0000002A');
assert(!JSON.stringify(publicShare).includes('omitted'));
assert.equal(sharePayload(first, 'file:///tmp/local-game/index.html').url, undefined);
assert.equal(sharePayload(first, 'http://127.0.0.1:8080/').url, undefined);
assert.match(publicShare.text, /L1-0000002A/);
assert.throws(() => sharePayload(new Game(stable), 'https://example.test/'));
// Контракт локализации: переведены все ключи, используемые разметкой,
// динамическими состояниями, сравнениями и отправкой результата.
const I18n = require('./i18n.js');
const fs = require('node:fs');
const path = require('node:path');
assert.deepEqual(Object.keys(I18n.messages.ru).sort(), Object.keys(I18n.messages.en).sort());
for (const [language, dictionary] of Object.entries(I18n.messages)) {
  for (const [key, value] of Object.entries(dictionary)) {
    assert.equal(typeof value, 'string'); assert(value.trim(), `${language}.${key} не пуст`);
    assert(!I18n.t(language, key, { n: 2, unit: 'steps', time: '1:30', steps: 42, explored: 30, code: 'L1-00000001', outcome: 'done', difficulty: 'Normal' }).includes('{'));
    if (language === 'en') assert(!/[А-Яа-яЁё]/.test(value), `Русский текст в английском ключе ${key}`);
  }
}
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
for (const [, key] of html.matchAll(/data-i18n(?:-aria-label|-alt)?="([^"]+)"/g)) {
  for (const language of ['ru', 'en']) assert(I18n.t(language, key).length > 0);
}
assert.equal(I18n.stories.ru.length, 4); assert.equal(I18n.stories.en.length, 4);
assert.equal(createHash('sha256').update(I18n.stories.ru.join('\n\n')).digest('hex'), '2861399d33b6284db02dfa62649bad57c246059e65b22bfaf4bdb421bf65029d', 'Русская легенда сохранена дословно');
assert(I18n.stories.en.every(text => !/[А-Яа-яЁё]/.test(text)));
const soundDefaults = { music: true, effects: true, musicVolume: 35, effectsVolume: 60 };
assert.deepEqual(I18n.normalizePreferences(null), { language: 'ru', hand: 'right', difficulty: 'normal', ...soundDefaults });
assert.deepEqual(I18n.normalizePreferences({ language: 'en', hand: 'left', extra: 'ignored' }), { language: 'en', hand: 'left', difficulty: 'normal', ...soundDefaults });
assert.deepEqual(I18n.normalizePreferences({ language: 'unknown', hand: 'wrong' }), { language: 'ru', hand: 'right', difficulty: 'normal', ...soundDefaults });
const pair = Object.freeze({ previous, current: Object.freeze({ status: 'won', elapsed: 70000, steps: 188, seen: 120 }) });
const unchanged = JSON.stringify(pair);
assert.equal(I18n.comparison('ru', pair), 'На 12 шагов меньше, на 20 с быстрее.');
assert.equal(I18n.comparison('en', pair), '12 fewer steps, 20s faster.');
assert.equal(JSON.stringify(pair), unchanged, 'Перевод результата не изменяет исходные данные');
assert.equal(history.recordPair(first), history.recordPair(first), 'Перерисовка использует тот же снимок результата');
assert.equal(I18n.comparison('ru', history.recordPair(first)), history.record(first));
const englishShare = I18n.shareText('en', first);
assert.match(englishShare, /^Labyrinth:/); assert.match(englishShare, /L1-0000002A/); assert(!/[А-Яа-яЁё]/.test(englishShare));
assert((html.match(/YaCo 2026/g) || []).length >= 3, 'Авторство в меню, истории и подвале');
console.log(`Успешно: 1000 карт + 200 кодов, правила и обмен картами, RU/EN, точная легенда, сравнения и настройки. Пути: ${min}–${max} шагов.`);

assert.deepEqual(I18n.normalizePreferences({ music: false, effects: false, musicVolume: -20, effectsVolume: 500 }),
  { language: 'ru', hand: 'right', difficulty: 'normal', music: false, effects: false, musicVolume: 0, effectsVolume: 100 });
assert.equal(I18n.normalizePreferences({ difficulty: 'hard' }).difficulty, 'hard');
assert.equal(I18n.normalizePreferences({ difficulty: 'unknown' }).difficulty, 'normal');
assert.match(I18n.shareText('ru', hardWinner), /Сложность: Сложный/);
assert.match(I18n.shareText('en', hardWinner), /Difficulty: Hard/);
assert.match(sharePayload(hardWinner, 'file:///tmp/game/index.html').text, /Сложность: сложный/);
assert.equal(I18n.normalizePreferences({ musicVolume: NaN }).musicVolume, 35);
assert.equal(I18n.normalizePreferences({ effectsVolume: 'secret' }).effectsVolume, 60);
require('./audio.test.cjs');

require('./ariadne.test.cjs');

require('./minotaur.test.cjs');

require('./shelter.test.cjs');
