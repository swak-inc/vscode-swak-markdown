import highlight from 'highlight.js/lib/common';
import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

highlight.registerAliases(['gs', 'gas', 'apps-script', 'google-apps-script'], { languageName: 'javascript' });

export function highlightCode(text, info) {
  const language = info.trim().split(/\s+/, 1)[0];
  if (!language || !highlight.getLanguage(language)) return '';
  return highlight.highlight(text, { language, ignoreIllegals: true }).value;
}

// ProseMirrorのノードは不変なので、別の段落を編集しても同じコードは再解析しない。
const tokensByBlock = new WeakMap();
function codeTokens(block) {
  if (tokensByBlock.has(block)) return tokensByBlock.get(block);
  const tokens = [];
  const html = highlightCode(block.textContent, block.attrs.params);
  if (html.includes('<span')) {
    // エスケープ済みの強調結果を画面外で読み、編集DOMには文字位置とクラスだけを渡す。
    const template = document.createElement('template');
    template.innerHTML = html;
    const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
    let from = 0;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const to = from + text.length;
      const className = text.parentElement?.className;
      if (className) tokens.push({ from, to, className });
      from = to;
    }
  }
  tokensByBlock.set(block, tokens);
  return tokens;
}

function decorateCode(doc) {
  const decorations = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'code_block') {
      const start = pos + 1;
      for (const { from, to, className } of codeTokens(node)) {
        decorations.push(Decoration.inline(start + from, start + to, { class: className }));
      }
    }
    return !node.isTextblock;
  });
  return DecorationSet.create(doc, decorations);
}

export const codeHighlighting = new Plugin({
  state: {
    init: (_, state) => decorateCode(state.doc),
    apply: (transaction, previous) => transaction.docChanged ? decorateCode(transaction.doc) : previous
  },
  props: {
    decorations(state) { return this.getState(state); }
  }
});
