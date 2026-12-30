import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, renderMarkdownSafe } from '../src/utils/markdown.js';

test('escapeHtml thoát đủ ký tự nguy hiểm', () => {
  assert.equal(escapeHtml(`<script>alert("x")</script> & 'y'`), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;');
});

test('Markdown thô không chứa HTML thực thi', () => {
  const html = renderMarkdownSafe('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('link javascript bị hạ xuống chữ thường (không tạo thẻ a)', () => {
  const html = renderMarkdownSafe('[bấm](javascript:alert(1))');
  assert.ok(!html.includes('<a'));
  assert.ok(!html.includes('href='));
  assert.equal(html, '<p>[bấm](javascript:alert(1))</p>');
});

test('link http(s) và nội bộ được render an toàn', () => {
  const external = renderMarkdownSafe('[DVC](https://dichvucong.gov.vn/tra-cuu-thu-tuc)');
  assert.ok(external.includes('href="https://dichvucong.gov.vn/tra-cuu-thu-tuc"'));
  assert.ok(external.includes('rel="noopener noreferrer"'));
  const internal = renderMarkdownSafe('[Xem](/thu-tuc/doi-giay-phep-lai-xe)');
  assert.ok(internal.includes('href="/thu-tuc/doi-giay-phep-lai-xe"'));
  assert.ok(!internal.includes('target="_blank"'));
});

test('render tiêu đề, đậm, danh sách, trích dẫn', () => {
  const html = renderMarkdownSafe('# Tiêu đề\n\nĐoạn **đậm** và `mã`.\n\n- Một\n- Hai\n\n> Ghi chú');
  assert.ok(html.includes('<h1>Tiêu đề</h1>'));
  assert.ok(html.includes('<strong>đậm</strong>'));
  assert.ok(html.includes('<code>mã</code>'));
  assert.ok(html.includes('<ul>'));
  assert.match(html, /<li>Một<\/li>\s*<li>Hai<\/li>/);
  assert.ok(html.includes('<blockquote>'));
});

test('danh sách có số', () => {
  const html = renderMarkdownSafe('1. Bước một\n2. Bước hai');
  assert.match(html, /<ol>\s*<li>Bước một<\/li>\s*<li>Bước hai<\/li>\s*<\/ol>/);
});

test('escape dấu ngoặc kép trong link attribute', () => {
  const html = renderMarkdownSafe('[x](/a"onmouseover="alert(1))');
  assert.ok(!html.includes('onmouseover="alert'));
});
