import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLikePattern, buildSearchText, escapeLikePattern, normalizeSearch } from '../src/utils/search.js';

test('normalizeSearch chuyển đ/Đ thành d và bỏ dấu tiếng Việt', () => {
  assert.equal(normalizeSearch('Đổi giấy phép lái xe'), 'doi giay phep lai xe');
  assert.equal(normalizeSearch('đăng ký kết hôn'), 'dang ky ket hon');
  assert.equal(normalizeSearch('ĐĂNG KÝ KHAI SINH'), 'dang ky khai sinh');
  assert.equal(normalizeSearch('Cấp Phiếu Lý lịch tư pháp số 1'), 'cap phieu ly lich tu phap so 1');
  assert.equal(normalizeSearch('Hưởng trợ cấp thất nghiệp'), 'huong tro cap that nghiep');
  assert.equal(normalizeSearch('Ưu đãi ơ ư'), 'uu dai o u');
});

test('normalizeSearch gom khoảng trắng và trim', () => {
  assert.equal(normalizeSearch('  đổi   giấy\tphép\nlái xe  '), 'doi giay phep lai xe');
});

test('"doi bang lai" khớp "Đổi giấy phép lái xe" qua buildSearchText với keyword', () => {
  const searchText = buildSearchText('Đổi giấy phép lái xe', ['đổi bằng lái xe', 'bằng lái xe']);
  const query = normalizeSearch('doi bang lai');
  assert.equal(query, 'doi bang lai');
  assert.ok(searchText.includes(query), `searchText "${searchText}" phải chứa "${query}"`);
  assert.equal(searchText, 'doi giay phep lai xe doi bang lai xe bang lai xe');
});

test('query không dấu khớp title khi normalize cùng hàm', () => {
  const title = 'Đăng ký kết hôn (trong nước)';
  assert.ok(normalizeSearch(title).includes(normalizeSearch('dang ky ket hon')));
  assert.ok(normalizeSearch(title).includes(normalizeSearch('Đăng ký kết hôn')));
});

test('escapeLikePattern thoát %, _ và \\', () => {
  assert.equal(escapeLikePattern('100%_\\'), '100\\%\\_\\\\');
  assert.equal(buildLikePattern('doi bang lai'), '%doi bang lai%');
  assert.equal(buildLikePattern('50%'), '%50\\%%');
});

test('buildSearchText không rỗng khi keywords rỗng', () => {
  assert.equal(buildSearchText('Cấp hộ chiếu phổ thông', []), 'cap ho chieu pho thong');
});
