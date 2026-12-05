import MarkdownIt from 'markdown-it';
import katexPlugin from '@vscode/markdown-it-katex';
import DOMPurify from 'dompurify';
import { highlightCode } from './code-highlighting.js';
import { configureMarkdown } from './markdown.cjs';

const markdown = configureMarkdown(new MarkdownIt({
  html: true,
  highlight: highlightCode
})).use(katexPlugin.default || katexPlugin, { throwOnError: false, trust: false });

export const renderPreview = text => DOMPurify.sanitize(markdown.render(text));
