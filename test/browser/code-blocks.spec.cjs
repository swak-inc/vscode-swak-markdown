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
