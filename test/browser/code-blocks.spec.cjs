const { test, expect } = require('@playwright/test');
const { setup } = require('../helpers/browser.cjs');

const script = [
  'function doPost(event) {',
  '  // 設定を取得',
  '  const key = "<em>設定</em>&";',
  '  return 42;',
  '}'
].join('\n');
const markdown = [
  '本文の `inline`',
  '',
  '> [!note]+ 接続用プログラム',
  '> ~~~js title="example"',
  ...script.split('\n').map(line => '> ' + line),
  '> ~~~',
  '',
  '~~~unknown-language',
  'const plain = "<設定>";',
  '~~~',
  '',
  '~~~',
  '42',
  '~~~',
  ''
].join('\n');

for (const [theme, background] of [
  ['dark', 'rgb(30, 41, 59)'],
  ['light', 'rgb(241, 245, 249)']
]) {
  test(theme + 'のコールアウトでは内側の背景が透明で、編集と閲覧の構文色が一致する', async ({ page }) => {
    const source = theme === 'light' ? markdown.replace('~~~js ', '~~~gas ') : markdown;
    const { host, errors } = await setup(page, source);
    await page.evaluate(theme => document.body.classList.add('vscode-' + theme), theme);
    // IDEのWebviewはインラインコード用の背景をすべてのcode要素に与える。
    await page.addStyleTag({ content: 'code { background-color: rgba(255, 255, 255, 0.12); }' });
    let liveColors;
    for (const selector of ['.ProseMirror', '#preview']) {
      if (selector === '#preview') await page.locator('[data-mode="preview"]').click();
      const pane = page.locator(selector);
      const block = pane.locator('.callout pre');
      const code = block.locator('code');
      await expect(block).toHaveCSS('background-color', background);
      await expect(code).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(pane.locator('p > code')).toHaveCSS('background-color', background);
      const colors = [];
      for (const name of ['keyword', 'title.function_', 'string', 'number', 'comment']) {
        colors.push(await code.locator('.hljs-' + name).first().evaluate(el => getComputedStyle(el).color));
      }
      expect(new Set(colors).size).toBe(colors.length);
      if (liveColors) expect(colors).toEqual(liveColors);
      else liveColors = colors;
      await expect(code.locator('em')).toHaveCount(0);
      expect((await code.textContent()).trimEnd()).toBe(script);
      await expect(pane.locator('pre').nth(1).locator('code span')).toHaveCount(0);
      await expect(pane.locator('pre').nth(2).locator('code span')).toHaveCount(0);
    }
    expect(host.document.text).toBe(source);
    expect(host.document.isDirty).toBe(false);
    expect(errors).toEqual([]);
  });
}

test('色付きコードの編集・コピー・Undo・保存で原文を保持する', async ({ page }) => {
  const { host, errors } = await setup(page, markdown);
  const copied = [];
  host.vscode.env = { clipboard: { writeText: async text => { copied.push(text); } } };
  host.vscode.window.setStatusBarMessage = () => {};
  const block = page.locator('.ProseMirror .callout pre');
  await block.locator('.hljs-number').dblclick();
  await page.keyboard.insertText('"変更"');
  await expect(block.locator('.hljs-string').last()).toHaveText('"変更"');
  await block.hover();
  await block.getByRole('button', { name: 'コードをコピー' }).click();
  await expect.poll(() => copied).toEqual([script.replace('42', '"変更"')]);
  await page.locator('[data-command="undo"]').click();
  await expect(block.locator('.hljs-number')).toHaveText('42');
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('#status')).toHaveText('保存済み');
  expect(host.document.text).toBe(markdown);
  expect(errors).toEqual([]);
});

test('押した瞬間に反応し、そのボタンの最新のコピーが成功したときだけ完了を表示する', async ({ page }) => {
  const { host, errors } = await setup(page, markdown);
  const writes = [];
  const warnings = [];
  host.vscode.env = { clipboard: { writeText: text => new Promise((resolve, reject) => writes.push({ text, resolve, reject })) } };
  host.vscode.window.setStatusBarMessage = () => {};
  host.vscode.window.showWarningMessage = message => warnings.push(message);
  await page.clock.install();
  await page.evaluate(() => document.body.classList.add('vscode-dark'));
  const buttons = page.locator('.ProseMirror .swak-copy-code');
  const copy = buttons.first();
  await copy.hover();
  await page.mouse.down();
  await expect(copy).not.toHaveCSS('transform', 'none');
  await expect(copy).not.toHaveCSS('box-shadow', 'none');
  expect(writes).toHaveLength(0);
  await page.mouse.up();
  await expect.poll(() => writes.length).toBe(1);
  await expect(copy).toHaveText('コピー');

  await copy.click();
  writes[0].resolve();
  await expect.poll(() => writes.length).toBe(2);
  await expect(copy).toHaveText('コピー');
  writes[1].reject(new Error('クリップボードを利用できません'));
  await expect.poll(() => warnings.length).toBe(1);
  await expect(copy).toHaveText('コピー');
  await expect(page.locator('#notice')).toBeHidden();

  await copy.press('Enter');
  await expect.poll(() => writes.length).toBe(3);
  writes[2].resolve();
  await expect(copy).toHaveText('コピーしました');
  await expect(copy).toHaveCSS('color', 'rgb(137, 223, 172)');
  await expect(buttons.nth(1)).toHaveText('コピー');
  await page.clock.fastForward(900);
  await copy.press('Space');
  await expect.poll(() => writes.length).toBe(4);
  writes[3].resolve();
  await expect(copy).toHaveText('コピーしました');
  await page.clock.fastForward(800);
  await expect(copy).toHaveText('コピーしました');
  await page.clock.fastForward(800);
  await expect(copy).toHaveText('コピー');
  expect(writes.map(write => write.text)).toEqual(Array(4).fill(script));
  expect(host.document.isDirty).toBe(false);
  expect(errors).toEqual([]);
});

test.describe('タッチでの閲覧', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  test('閲覧でも選んだブロックを正確にコピーし、完了表示は本文に重ならない', async ({ page }) => {
    const code = '  const unit = "<件>";  \n\n  return unit;\n';
    const source = ['~~~js', 'first()', '~~~', '', '~~~js', code, '~~~', ''].join('\n');
    const { host, errors } = await setup(page, source);
    const copied = [];
    host.vscode.env = { clipboard: { writeText: async text => copied.push(text) } };
    host.vscode.window.setStatusBarMessage = () => {};
    await page.evaluate(() => document.body.classList.add('vscode-light'));
    await page.locator('[data-mode="preview"]').tap();
    const block = page.locator('#preview pre').nth(1);
    const button = block.getByRole('button', { name: 'コードをコピー' });
    await expect(button).toHaveCSS('opacity', '1');
    await button.tap();
    await expect(button).toHaveText('コピーしました');
    await expect(button).toHaveCSS('color', 'rgb(23, 98, 62)');
    const label = await button.boundingBox();
    const body = await block.locator('code').boundingBox();
    expect(label.y + label.height).toBeLessThanOrEqual(body.y);
    expect(copied).toEqual([code]);
    await button.hover();
    await page.mouse.down();
    await expect(button).toHaveCSS('transform', 'none');
    await expect(button).not.toHaveCSS('box-shadow', 'none');
    await page.mouse.move(0, 0);
    await page.mouse.up();
    expect(host.document.text).toBe(source);
    expect(host.document.isDirty).toBe(false);
    expect(errors).toEqual([]);
  });
});
