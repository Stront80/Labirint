/* Playwright: запустить эту функцию с page, открытой на тестируемой игре.
   Контексты изолированы; модель читается для поиска пути, ввод идёт через DOM.
   Подмена часов используется только для воспроизводимой проверки тайм-аута. */
async (page) => {
  const browser = page.context().browser(), results = [], errors = [];
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  for (const [width, height] of [[320, 568], [390, 844], [568, 320], [844, 390], [1280, 900], [1440, 1000]]) {
    const language = width % 3 ? 'en' : 'ru', hand = width % 3 ? 'left' : 'right';
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    try {
      await context.addInitScript(({ language, hand }) => {
        localStorage.setItem('labyrinth.preferences.v1', JSON.stringify({ language, hand, difficulty: 'ariadne', music: false, effects: false }));
        // Перехватываем только публикацию модуля; игровые правила не подменяем.
        let core;
        Object.defineProperty(window, 'MazeCore', { configurable: true, get: () => core, set(value) {
          core = value; const start = value.Game.prototype.start;
          value.Game.prototype.start = function () { window.testGame = this; return start.call(this); };
        } });
        const proto = CanvasRenderingContext2D.prototype, fill = proto.fillRect, stroke = proto.stroke;
        proto.fillRect = function (x, y, w, h) {
          if (this.canvas.id === 'board' && w === this.canvas.width && h === this.canvas.height) window.keyDrawn = 0;
          return fill.call(this, x, y, w, h);
        };
        proto.stroke = function (...args) {
          if (this.canvas.id === 'board' && this.strokeStyle === '#ffd36e') window.keyDrawn++;
          return stroke.apply(this, args);
        };
      }, { language, hand });
      const tab = await context.newPage();
      tab.on('pageerror', e => errors.push(e.message));
      const url = new URL(page.url()); url.hash = 'maze=L1-00000000';
      await tab.goto(url.href);
      // Находим карту, где можно посетить закрытую дверь до ключа.
      const scenario = await tab.evaluate(() => {
        window.findRoute = (maze, from, to, blocked = -1) => {
          const queue = [{ index: from, directions: [], rooms: [from] }], seen = new Set([from]);
          for (const item of queue) {
            if (item.index === to) return item;
            for (const [name, [dx, dy, wall]] of Object.entries(MazeCore.DIRECTIONS)) {
              if (maze.cells[item.index] & wall) continue;
              const next = item.index + dy * maze.size + dx;
              if (next === blocked || seen.has(next)) continue;
              seen.add(next); queue.push({ index: next, directions: [...item.directions, name], rooms: [...item.rooms, next] });
            }
          }
        };
        for (let seed = 0; seed < 100; seed++) {
          const maze = MazeCore.seededMaze(seed), key = MazeCore.keyRoom(maze);
          if (!findRoute(maze, 0, maze.exit).rooms.includes(key)) return { code: maze.code, key };
        }
      });
      check(scenario, 'Нет контрольной карты');
      await tab.evaluate(code => { location.hash = `maze=${code}`; }, scenario.code);
      await tab.waitForTimeout(80);
      const geometry = async () => {
        const result = await tab.evaluate(() => {
          const visible = node => Boolean(node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
          const ids = ['board', 'open-menu', 'pause', 'key-status', 'primary', 'new-maze', 'share'];
          const nodes = [...ids.map(id => document.getElementById(id)), ...document.querySelectorAll('[data-dir]')].filter(visible);
          return { overflow: document.documentElement.scrollWidth > innerWidth,
            outside: nodes.filter(n => { const r = n.getBoundingClientRect(); const mobile = matchMedia('(max-width: 760px), (max-height: 500px) and (max-width: 1000px)').matches; return r.left < -1 || r.right > innerWidth + 1 || (mobile ? r.top < -1 || r.bottom > innerHeight + 1 : r.top + scrollY < -1 || r.bottom + scrollY > document.documentElement.scrollHeight + 1); }).map(n => n.id || n.dataset.dir) };
        });
        check(!result.overflow && !result.outside.length, `Геометрия ${width}×${height}: ${JSON.stringify(result)}`);
      };
      await geometry();
      await tab.locator('#primary').click();
      const walk = directions => tab.evaluate(directions => {
        const keys = { up: 'ArrowUp', right: 'ArrowRight', down: 'ArrowDown', left: 'ArrowLeft' };
        for (const d of directions) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: keys[d], bubbles: true }));
          document.dispatchEvent(new KeyboardEvent('keyup', { key: keys[d], bubbles: true }));
        }
      }, directions);
      const toDoor = await tab.evaluate(() => findRoute(testGame.maze, 0, testGame.maze.exit).directions);
      await walk(toDoor);
      check(await tab.evaluate(() => testGame.lastEvent === 'locked' && testGame.status === 'playing' && !testGame.hasKey), 'Дверь пропустила без ключа');
      await geometry();
      const toKey = await tab.evaluate(() => findRoute(testGame.maze, testGame.position, testGame.keyPosition, testGame.maze.exit).directions);
      await walk(toKey.slice(0, -1));
      check(await tab.evaluate(() => testGame.keyVisible && window.keyDrawn > 0), 'Освещённый ключ не нарисован');
      const reverse = { up: 'down', down: 'up', left: 'right', right: 'left' };
      const retreat = toKey.slice(-5, -1).reverse().map(d => reverse[d]);
      await walk(retreat);
      check(await tab.evaluate(() => !testGame.keyVisible && window.keyDrawn === 0 && testGame.seen.has(testGame.keyPosition)), 'Ключ остался виден вне света');
      await walk(await tab.evaluate(() => findRoute(testGame.maze, testGame.position, testGame.keyPosition, testGame.maze.exit).directions));
      check(await tab.evaluate(() => testGame.hasKey && !testGame.doorLocked && !testGame.keyVisible && window.keyDrawn === 0), 'Ключ не подобран');
      await tab.locator('#pause').click(); await geometry();
      const before = await tab.evaluate(() => [testGame.position, testGame.steps, testGame.remaining()]);
      await tab.waitForTimeout(100);
      check(JSON.stringify(before) === JSON.stringify(await tab.evaluate(() => [testGame.position, testGame.steps, testGame.remaining()])), 'Пауза изменила прогресс');
      await tab.locator('#open-menu').click();
      // Смена языка и руки сохраняет ключ; проверяем перевод и доступные ссылки.
      await tab.locator(`input[name="language"][value="${language === 'ru' ? 'en' : 'ru'}"]`).check();
      await tab.locator(`input[name="hand"][value="${hand === 'right' ? 'left' : 'right'}"]`).check();
      check(await tab.evaluate(() => testGame.hasKey), 'Смена настроек потеряла ключ');
      check(await tab.locator('a[href="https://yaco.site"][target="_blank"][rel="noopener noreferrer"]').count() === 3, 'Нет ссылок YaCo');
      await tab.locator('#close-menu').click(); await tab.locator('#primary').click();
      await walk(await tab.evaluate(() => findRoute(testGame.maze, testGame.position, testGame.maze.exit).directions));
      check(await tab.evaluate(() => testGame.status === 'won'), 'Победы после ключа нет'); await geometry();
      await tab.locator('#primary').click();
      check(await tab.evaluate(() => !testGame.hasKey && testGame.steps === 0 && testGame.doorLocked), 'Повтор не сбросил ключ');
      // Истечение ровно на границе лимита не позволяет подобрать ключ.
      await tab.evaluate(() => { testGame.now = () => testGame.startedAt + testGame.rules.durationMs; });
      await tab.waitForTimeout(80);
      check(await tab.evaluate(() => testGame.status === 'lost' && !testGame.hasKey && !testGame.keyVisible), 'Тайм-аут не обработан'); await geometry();
      // Сохранение третьего режима после перезагрузки и отмена черновика.
      await tab.reload(); await tab.locator('#open-menu').click();
      check(await tab.locator('input[value="ariadne"]').isChecked(), 'Режим не сохранён');
      await tab.locator('input[name="difficulty"][value="normal"]').check();
      await tab.keyboard.press('Escape'); await tab.locator('#open-menu').click();
      check(await tab.locator('input[value="ariadne"]').isChecked(), 'Escape не отменил смену режима');
      await tab.locator('#close-menu').click();
      // Проверяем стартовый экран и меню визуально, оставляя файлы в /tmp.
      if (width === 320 || width === 1280) {
        await tab.screenshot({ path: `/tmp/labirint-1.6-${width}.png` });
      }
      results.push({ width, height, language, hand, states: ['ready', 'playing', 'paused', 'won', 'lost'], key: 'visible only in light', locked: 'blocked', retry: 'reset', preferences: 'preserved' });
    } finally { await context.close(); }
  }
  check(!errors.length, errors.join('\n'));
  return { results, errors };
}
