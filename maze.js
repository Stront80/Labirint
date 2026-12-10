/* Чистая игровая логика: одинакова в браузере и в безопасных тестах Node.js. */
(function (root) {
  'use strict';
  const DIRECTIONS = { up: [0, -1, 1, 4], right: [1, 0, 2, 8], down: [0, 1, 4, 1], left: [-1, 0, 8, 2] };
  const DIRECTION_VALUES = Object.values(DIRECTIONS);
  // Параметры баланса собраны вместе для настройки после живых пробных игр.
  // Лимит и скорость сохранены; vision теперь ограничивает число проходов,
  // а не геометрический радиус, чтобы обзор не проникал сквозь стены.
  const RULES = Object.freeze({ difficulty: 'normal', size: 15, pathMin: 100, pathMax: 130, vision: 2.5, durationMs: 180000, stepMs: 145, minotaurDelayMs: 8000, minotaurStepMs: 450, minotaurProfile: 'M1H1', shelterMs: 10000 });
  function generate(random = Math.random, size = RULES.size, range = RULES) {
    const cells = Array(size * size).fill(15);
    const visited = new Set([0]);
    const stack = [0];
    // Итеративный поиск в глубину строит связное дерево: любой выход достижим,
    // а стены общих сторон снимаются одновременно с обеих сторон.
    while (stack.length) {
      const current = stack[stack.length - 1];
      const x = current % size, y = Math.floor(current / size);
      const options = Object.values(DIRECTIONS).filter(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        return nx >= 0 && nx < size && ny >= 0 && ny < size && !visited.has(ny * size + nx);
      });
      if (!options.length) { stack.pop(); continue; }
      const [dx, dy, wall, opposite] = options[Math.floor(random() * options.length)];
      const next = (y + dy) * size + x + dx;
      cells[current] &= ~wall;
      cells[next] &= ~opposite;
      visited.add(next);
      stack.push(next);
    }
    const distance = Array(cells.length).fill(-1);
    distance[0] = 0;
    const queue = [0];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      for (const [dx, dy, wall] of DIRECTION_VALUES) {
        if (cells[current] & wall) continue;
        const next = current + dy * size + dx;
        if (distance[next] !== -1) continue;
        distance[next] = distance[current] + 1;
        queue.push(next);
      }
    }
    // Выбираем удалённую комнату: путь 100–130 шагов, если такая есть.
    // Длительность исследования зависит от игрока; лимит партии — 180 секунд.
    const candidates = distance.map((d, i) => ({ d, i })).filter(({ d }) => d >= range.pathMin && d <= range.pathMax);
    const exit = candidates.length ? candidates[Math.floor(random() * candidates.length)].i : distance.indexOf(Math.max(...distance));
    return { size, cells, exit, shortest: distance[exit] };
  }
  function seededMaze(seed) {
    const value = seed >>> 0;
    let state = value;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    // Формат L1 закрепляет алгоритм, размер и выбор выхода. Будущая настройка
    // RULES не должна менять уже разосланные карты: для неё нужен новый формат.
    const maze = generate(random, 15, { pathMin: 100, pathMax: 130 });
    maze.code = `L1-${value.toString(16).padStart(8, '0').toUpperCase()}`;
    return maze;
  }
  function fromCode(code) {
    if (typeof code !== 'string' || code.length > 40) return null;
    const match = /^L1-([0-9A-F]{8})$/.exec(code.trim().toUpperCase());
    return match ? seededMaze(parseInt(match[1], 16)) : null;
  }
  function visibleRooms(maze, position, range) {
    const visible = new Set([position]);
    const queue = [[position, 0]], reach = Math.max(0, Math.floor(range));
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const [current, depth] = queue[cursor];
      if (depth >= reach) continue;
      for (const [dx, dy, wall] of DIRECTION_VALUES) {
        if (maze.cells[current] & wall) continue;
        const next = current + dy * maze.size + dx;
        if (next < 0 || next >= maze.cells.length || visible.has(next)) continue;
        visible.add(next); queue.push([next, depth + 1]);
      }
    }
    return visible;
  }
  // Контракт ключа A1: геометрия L1 не меняется. Обход запрещает вход
  // в выход, поэтому ключ нельзя случайно разместить за запертой дверью.
  // FNV-1a и порядок обхода закреплены тестами для воспроизводимости.
  function keyRoom(maze) {
    const distance = new Map([[0, 0]]), queue = [0];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      for (const [dx, dy, wall] of DIRECTION_VALUES) {
        if (maze.cells[current] & wall) continue;
        const next = current + dy * maze.size + dx;
        if (next === maze.exit || next < 0 || next >= maze.cells.length || distance.has(next)) continue;
        distance.set(next, distance.get(current) + 1); queue.push(next);
      }
    }
    const available = queue.filter(index => index !== 0 && index !== maze.exit);
    if (!available.length) throw new RangeError('На карте нет доступной комнаты для ключа');
    const preferred = available.filter(index => distance.get(index) >= 6 && distance.get(index) <= 80);
    const candidates = preferred.length ? preferred : available;
    let hash = 2166136261;
    for (const value of [maze.size, maze.exit, ...maze.cells]) hash = Math.imul(hash ^ value, 16777619) >>> 0;
    return candidates[hash % candidates.length];
  }
  // Комнаты — вершины графа, открытые проходы — рёбра. BFS обходит граф
  // слоями и хранит предка каждой комнаты. Первый найденный путь кратчайший
  // по числу переходов; порядок DIRECTIONS делает выбор при равенстве стабильным.
  function shortestPath(maze, from, to, blocked = null) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= maze.cells.length || to >= maze.cells.length) return null;
    const parents = new Int32Array(maze.cells.length).fill(-1), queue = [from];
    parents[from] = from;
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      if (current === to) {
        const path = [];
        for (let node = to; node !== from; node = parents[node]) path.push(node);
        return path.reverse();
      }
      for (const [dx, dy, wall] of DIRECTION_VALUES) {
        const x = current % maze.size + dx, y = Math.floor(current / maze.size) + dy;
        if (maze.cells[current] & wall || x < 0 || y < 0 || x >= maze.size || y >= maze.size) continue;
        const next = y * maze.size + x;
        if (parents[next] !== -1 || blocked?.has(next)) continue;
        parents[next] = current; queue.push(next);
      }
    }
    return null;
  }
  function profileSeed(maze, salt) {
    const code = /^L1-([0-9A-F]{8})$/i.exec(maze.code || '');
    let seed = code ? parseInt(code[1], 16) : 2166136261;
    if (!code) for (const cell of maze.cells) seed = Math.imul(seed ^ cell, 16777619) >>> 0;
    return (seed ^ salt) >>> 0;
  }
  function shuffled(items, seed) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(seed / 4294967296 * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  // M1 применяется к копии базовой L1. Повторный вызов не добавляет новые
  // проходы; каждая из 32 стен снимается симметрично в соседних комнатах.
  function m1Maze(base) {
    const maze = { ...base, cells: [...base.cells] };
    if (maze.profile === 'M1') return maze;
    const walls = [];
    for (let index = 0; index < maze.cells.length; index++) {
      for (const direction of ['right', 'down']) {
        const [dx, dy, wall, opposite] = DIRECTIONS[direction];
        const x = index % maze.size + dx, y = Math.floor(index / maze.size) + dy;
        if (x < maze.size && y < maze.size && maze.cells[index] & wall) walls.push([index, y * maze.size + x, wall, opposite]);
      }
    }
    if (walls.length < 32) throw new RangeError('M1 требует карту с 32 закрытыми внутренними стенами');
    for (const [a, b, wall, opposite] of shuffled(walls, profileSeed(maze, 0x9e3779b9)).slice(0, 32)) {
      maze.cells[a] &= ~wall; maze.cells[b] &= ~opposite;
    }
    maze.profile = 'M1'; maze.shortest = shortestPath(maze, 0, maze.exit).length;
    return maze;
  }
  function shelterRooms(maze, key) {
    const forbidden = new Set([0, maze.exit, key, maze.cells.length - 1]);
    const rooms = maze.cells.map((cell, index) => ({ index, degree: Object.values(DIRECTIONS).filter(d => !(cell & d[2])).length }))
      .filter(({index, degree}) => degree === 1 && !forbidden.has(index)
        && shortestPath(maze, 0, index, new Set([maze.exit])) !== null).map(item => item.index);
    if (rooms.length < 5) throw new RangeError('В M1 недостаточно доступных тупиков для пяти укрытий');
    return shuffled(rooms, profileSeed(maze, 0x51e17e12)).slice(0, 5).sort((a,b) => a-b);
  }
  class Game {
    constructor(maze = generate(), now = () => performance.now(), rules = RULES) {
      this.now = now;
      this.rules = Object.freeze({ ...RULES, ...rules,
        minotaurProfile: ['DFS', 'M1', 'M1H1'].includes(rules.minotaurProfile) ? rules.minotaurProfile : RULES.minotaurProfile,
        difficulty: ['hard', 'ariadne', 'minotaur'].includes(rules.difficulty) ? rules.difficulty : 'normal' });
      this.baseMaze = { ...maze, cells: [...maze.cells] };
      this.maze = this.hasMinotaur && this.rules.minotaurProfile !== 'DFS' ? m1Maze(this.baseMaze) : { ...maze, cells: [...maze.cells] };
      this.position = 0; this.steps = 0;
      this.status = 'ready'; this.elapsed = 0; this.startedAt = 0;
      this.keyPosition = this.requiresKey ? keyRoom(this.maze) : null;
      this.hasKey = false; this.lastEvent = null; this.lossReason = null;
      this.minotaurPosition = this.hasMinotaur ? this.maze.cells.length - 1 : null;
      this.minotaurSteps = 0; this.nextMinotaurAt = this.rules.minotaurDelayMs;
      this.nextPlayerAt = 0;
      this.shelters = this.hasMinotaur && this.rules.minotaurProfile === 'M1H1' ? shelterRooms(this.maze, this.keyPosition) : [];
      this.usedShelters = new Set(); this.activeShelter = null; this.hideUntil = 0;
      this.minotaurState = 'chase'; this.lostUntil = 0; this.searchTarget = null;
      this.shelterRevision = 0;
      this.seen = new Set(); this.trail = new Set([0]); this.route = [0]; this.reveal();
    }
    get isHidden() { return this.activeShelter !== null && this.playTime() < this.hideUntil && !this.finished; }
    shelterRemaining() { return this.isHidden ? Math.max(0, this.hideUntil - this.playTime()) : 0; }
    endHiding() {
      if (this.activeShelter === null) return;
      this.activeShelter = null; this.minotaurState = 'chase'; this.searchTarget = null; this.shelterRevision++;
    }
    updateHiding(at) {
      if (this.activeShelter !== null && at >= this.hideUntil) this.endHiding();
      else if (this.activeShelter !== null && this.minotaurState === 'lost' && at >= this.lostUntil) this.minotaurState = 'search';
    }
    enterShelter(at) {
      if (!this.shelters.includes(this.position) || this.usedShelters.has(this.position)) return;
      this.usedShelters.add(this.position); this.activeShelter = this.position;
      this.hideUntil = at + this.rules.shelterMs; this.lostUntil = at + this.rules.minotaurStepMs;
      this.minotaurState = 'lost'; this.searchTarget = null; this.shelterRevision++;
      this.lastEvent = 'shelter';
    }
    searchPath() {
      const hidden = this.activeShelter, blocked = new Set([hidden]);
      if (this.searchTarget === null || this.searchTarget === this.minotaurPosition) {
        // Поиск не использует координаты игрока как цель. Уходим от входа,
        // а после достижения дальней комнаты продолжаем обход. Стоянки у
        // входа нет; безопасная клетка укрытия исключена из пути.
        const entrance = Object.values(DIRECTIONS).map(([dx,dy,w]) => !(this.maze.cells[hidden] & w) ? hidden + dy*this.maze.size + dx : -1).find(i => i >= 0);
        const distance = new Int32Array(this.maze.cells.length).fill(-1), queue = [entrance];
        distance[entrance] = 0;
        for (let cursor = 0; cursor < queue.length; cursor++) {
          const current = queue[cursor];
          for (const [dx,dy,wall] of DIRECTION_VALUES) {
            if (this.maze.cells[current] & wall) continue;
            const next = current + dy * this.maze.size + dx;
            if (blocked.has(next) || distance[next] !== -1) continue;
            distance[next] = distance[current] + 1; queue.push(next);
          }
        }
        let best = -1, target = null;
        for (let room = 0; room < distance.length; room++) {
          if (room !== this.minotaurPosition && distance[room] > best) { best = distance[room]; target = room; }
        }
        this.searchTarget = target;
      }
      return this.searchTarget === null ? null : shortestPath(this.maze, this.minotaurPosition, this.searchTarget, blocked);
    }
    get hasMinotaur() { return this.rules.difficulty === 'minotaur'; }
    get requiresKey() { return this.rules.difficulty === 'ariadne' || this.hasMinotaur; }
    // Это маркер существа, а не освещение комнаты. Видимость не меняет
    // lit/seen и сохраняется на старте, паузе и итоговом экране.
    get minotaurVisible() { return this.hasMinotaur; }
    get minotaurDistance() { return this.hasMinotaur ? shortestPath(this.maze, this.minotaurPosition, this.position)?.length ?? Infinity : Infinity; }
    // Все игровые сроки измеряются одной шкалой активной партии. На паузе
    // она не растёт, поэтому отдельные интервалы setInterval не требуются.
    playTime() { return this.elapsed + (this.status === 'playing' ? Math.max(0, this.now() - this.startedAt) : 0); }
    lose(reason, at) { this.elapsed = at; this.lossReason = reason; this.status = 'lost'; }
    get doorLocked() { return this.requiresKey && !this.hasKey; }
    // Даже финальное раскрытие карты не раскрывает неполученный ключ.
    get keyVisible() { return this.requiresKey && !this.hasKey && !this.finished && this.lit.has(this.keyPosition); }
    get finished() { return this.status === 'won' || this.status === 'lost'; }
    // Память исследования хранится в seen для статистики даже в темноте.
    // Один предикат управляет видимостью комнат и следов в обоих режимах.
    canSee(index) { return this.finished || (this.rules.difficulty !== 'normal' ? this.lit : this.seen).has(index); }
    retry() { return new Game(this.baseMaze, this.now, this.rules); }
    reveal() {
      this.lit = visibleRooms(this.maze, this.position, this.rules.vision);
      this.lit.forEach(index => this.seen.add(index));
    }
    remaining() { return Math.max(0, this.rules.durationMs - this.elapsed - (this.status === 'playing' ? this.now() - this.startedAt : 0)); }
    tick() {
      if (this.status !== 'playing') return this.status;
      const target = this.playTime();
      if (this.hasMinotaur) {
        // На совпадающей отметке времени первым ходит противник. Движение
        // игрока вызывает tick до своего хода: обмен клетками не позволяет
        // проскочить через противника. На границе лимита приоритет у тайм-аута.
        while (this.nextMinotaurAt <= target && this.nextMinotaurAt < this.rules.durationMs) {
          const at = this.nextMinotaurAt;
          this.nextMinotaurAt += this.rules.minotaurStepMs;
          this.updateHiding(at);
          const path = this.minotaurState === 'lost' ? null : this.minotaurState === 'search'
            ? this.searchPath() : shortestPath(this.maze, this.minotaurPosition, this.position);
          if (path?.length) { this.minotaurPosition = path[0]; this.minotaurSteps++; }
          if (this.minotaurPosition === this.position) { this.lose('minotaur', at); return this.status; }
        }
      }
      this.updateHiding(Math.min(target, this.rules.durationMs));
      if (target >= this.rules.durationMs) this.lose('timeout', this.rules.durationMs);
      return this.status;
    }
    start() {
      if (this.status !== 'ready' && this.status !== 'paused') return;
      this.startedAt = this.now(); this.status = 'playing';
    }
    pause() {
      this.tick();
      if (this.status !== 'playing') return;
      this.elapsed += this.now() - this.startedAt; this.status = 'paused';
    }
    move(direction) {
      this.lastEvent = null;
      this.tick();
      if (this.status !== 'playing' || !DIRECTIONS[direction]) return false;
      if (this.hasMinotaur && this.playTime() < this.nextPlayerAt) { this.lastEvent = 'cooldown'; return false; }
      const [dx, dy, wall] = DIRECTIONS[direction];
      if (this.maze.cells[this.position] & wall) return false;
      const next = this.position + dy * this.maze.size + dx;
      if (next === this.maze.exit && this.doorLocked) { this.lastEvent = 'locked'; return false; }
      if (this.activeShelter !== null) this.endHiding();
      this.position = next; this.steps++;
      if (this.hasMinotaur) this.nextPlayerAt = this.playTime() + this.rules.stepMs;
      // Проверяем столкновение прежде ключа и победы: клетка противника
      // опасна также во время первых восьми секунд, пока он неподвижен.
      if (this.hasMinotaur && this.position === this.minotaurPosition) {
        this.trail.add(next); this.route.push(next); this.reveal();
        this.lose('minotaur', this.playTime()); return true;
      }
      if (this.requiresKey && !this.hasKey && this.position === this.keyPosition) {
        this.hasKey = true; this.lastEvent = 'key';
      }
      this.enterShelter(this.playTime());
      this.trail.add(this.position); this.route.push(this.position); this.reveal();
      if (this.position === this.maze.exit) {
        this.elapsed += this.now() - this.startedAt; this.status = 'won';
      }
      return true;
    }
  }
  const word = (n, forms) => forms[n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2];
  function compareAttempts(previous, current) {
    if (!previous) return 'Первая попытка на этой карте.';
    if (current.status === 'won' && previous.status !== 'won') return 'Теперь выход найден!';
    if (current.status !== 'won' && previous.status === 'won') return 'В прошлой попытке выход был найден.';
    if (current.status !== 'won') {
      const delta = current.seen - previous.seen, n = Math.abs(delta);
      return delta ? `Открыто на ${n} ${word(n, ['комнату', 'комнаты', 'комнат'])} ${delta > 0 ? 'больше' : 'меньше'}.` : 'Открыто столько же комнат, сколько в прошлый раз.';
    }
    const steps = current.steps - previous.steps, seconds = Math.round((current.elapsed - previous.elapsed) / 1000);
    const n = Math.abs(steps);
    return [steps ? `На ${n} ${word(n, ['шаг', 'шага', 'шагов'])} ${steps < 0 ? 'меньше' : 'больше'}` : 'Столько же шагов',
      seconds ? `на ${Math.abs(seconds)} с ${seconds < 0 ? 'быстрее' : 'дольше'}` : 'время примерно то же'].join(', ') + '.';
  }
  class AttemptHistory {
    constructor() { this.maps = new Map(); this.recorded = new WeakMap(); }
    recordPair(game) {
      if (!game.finished) return null;
      if (this.recorded.has(game)) return this.recorded.get(game);
      // Сравнимы только одинаковая геометрия и одинаковые условия игры.
      const key = [game.maze.size, game.maze.exit, game.maze.cells.join(','), game.rules.difficulty, game.keyPosition, game.rules.minotaurDelayMs, game.rules.minotaurStepMs, game.rules.minotaurProfile, game.rules.shelterMs, game.rules.vision, game.rules.durationMs, game.rules.stepMs].join('|');
      const result = Object.freeze({ status: game.status, elapsed: game.elapsed, steps: game.steps, seen: game.seen.size });
      const pair = Object.freeze({ previous: this.maps.get(key) || null, current: result });
      this.maps.delete(key); this.maps.set(key, result);
      if (this.maps.size > 24) this.maps.delete(this.maps.keys().next().value);
      this.recorded.set(game, pair);
      return pair;
    }
    // Совместимый русский формат для прежних потребителей модели. Интерфейс
    // использует данные recordPair, чтобы язык можно было сменить после финиша.
    record(game) { const pair = this.recordPair(game); return pair ? compareAttempts(pair.previous, pair.current) : ''; }
  }
  function sharePayload(game, href) {
    if (!game.finished) throw new Error('Результат доступен после завершения партии');
    const seconds = Math.floor(game.elapsed / 1000);
    const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const payload = { title: 'Лабиринт', text: `Лабиринт: ${game.status === 'won' ? 'выход найден' : game.lossReason === 'minotaur' ? 'пойман Минотавром' : 'время вышло'}. Сложность: ${game.hasMinotaur ? 'Минотавр' : game.requiresKey ? 'Ключ Ариадны' : game.rules.difficulty === 'hard' ? 'сложный' : 'обычный'}. Время ${time}, шагов ${game.steps}, исследовано ${Math.round(game.seen.size / game.maze.cells.length * 100)}%. Карта ${game.maze.code || 'без кода'}.` };
    // В сообщение не попадают локальный путь, произвольные параметры запроса
    // или чужие фрагменты URL. Публичный адрес не придумывается для file://.
    try {
      const url = new URL(href);
      if (/^https?:$/.test(url.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && game.maze.code) {
        payload.url = `${url.origin}${url.pathname}#maze=${game.maze.code}`;
      }
    } catch { /* При работе из файла достаточно результата и кода карты. */ }
    return payload;
  }
  const api = { generate, Game, DIRECTIONS, RULES, seededMaze, fromCode, visibleRooms, AttemptHistory, compareAttempts, sharePayload, keyRoom, shortestPath, m1Maze, shelterRooms };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MazeCore = api;
})(globalThis);
