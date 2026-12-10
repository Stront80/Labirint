/* Playwright: все переходы сложности через настоящий интерфейс.
   Перехват конструктора только открывает состояние для утверждений;
   геометрия, правила и игровые часы остаются настоящими. */
async page => {
  const results = [], errors = [];
  const modes = ['normal', 'hard', 'ariadne', 'minotaur'];
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  for (const [width, height] of [[320, 568], [1280, 900]]) {
    const context = await page.context().browser().newContext({ viewport: { width, height }, hasTouch: true });
    try {
      await context.addInitScript(() => {
        localStorage.setItem('labyrinth.preferences.v1', JSON.stringify({ difficulty: 'normal', music: false, effects: false }));
        let core;
        Object.defineProperty(window, 'MazeCore', { get: () => core, set(value) {
          core = value;
          const Base = value.Game;
          value.Game = class extends Base {
            constructor(...args) { super(...args); window.gameUnderTest = this; }
          };
        } });
      });
      const tab = await context.newPage();
      tab.on('pageerror', error => errors.push(error.message));
      const url = new URL(page.url()); url.hash = 'maze=L1-00000000';
      await tab.goto(url.href);
      const select = async difficulty => {
        await tab.locator('#open-menu').tap();
        await tab.locator(`input[value="${difficulty}"]`).check();
        if (await tab.locator('#apply-difficulty').isVisible()) await tab.locator('#apply-difficulty').tap();
        else await tab.locator('#close-menu').tap();
      };
      for (const from of modes) for (const to of modes) {
        await select(from);
        await select(to);
        const state = await tab.evaluate(() => {
          const g = window.gameUnderTest, base = MazeCore.seededMaze(0);
          const expected = g.hasMinotaur ? MazeCore.m1Maze(base) : base;
          return {
            difficulty: g.rules.difficulty,
            sameBase: JSON.stringify(g.baseMaze) === JSON.stringify(base),
            sameMaze: JSON.stringify(g.maze) === JSON.stringify(expected),
            shelters: g.shelters.length, enemy: g.minotaurPosition,
            requiresKey: g.requiresKey, hasKey: g.hasKey,
            key: g.keyPosition, expectedKey: g.requiresKey ? MazeCore.keyRoom(expected) : null,
            steps: g.steps, route: g.route, remaining: g.remaining()
          };
        });
        const transition = `${from} → ${to} (${width})`;
        check(state.difficulty === to && state.sameBase && state.sameMaze, `Изменена базовая карта: ${transition}`);
        check(state.shelters === (to === 'minotaur' ? 5 : 0), `Чужие укрытия: ${transition}`);
        check(state.enemy === (to === 'minotaur' ? 224 : null), `Чужой противник: ${transition}`);
        check(state.requiresKey === ['ariadne', 'minotaur'].includes(to) && !state.hasKey && state.key === state.expectedKey, `Ошибка ключа: ${transition}`);
        check(state.steps === 0 && JSON.stringify(state.route) === '[0]' && state.remaining > 179000, `Прогресс не сброшен: ${transition}`);
      }
      results.push({ width, height, transitions: 16, baseL1: 'preserved', M1: 'minotaur only' });
    } finally { await context.close(); }
  }
  check(!errors.length, errors.join('\n'));
  return { results, errors };
}
