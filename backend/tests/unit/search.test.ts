import {searchPattern, searchNormalized, searchRegexPattern} from '../../shared/src/search';
test('Vietnamese search canonicalizes accents, case and Đ without changing display text',()=>{expect(searchPattern(' ĐiỆn thoại ĐỎ ')).toBe('%dien thoai do%');expect(searchPattern('Điện thoại Đỏ'.normalize('NFD'))).toBe('%dien thoai do%');expect(searchPattern(' ')).toBeUndefined();});
test('LIKE control characters are escaped as literal search input',()=>{expect(searchPattern('%_')).toBe('%\\%\\_%');expect(searchPattern('a\\b')).toBe('%a\\\\b%');});
test('searchRegexPattern canonicalizes and escapes regex metacharacters',()=>{
  expect(searchNormalized(' ĐiỆn thoại ĐỎ ')).toBe('dien thoai do');
  expect(searchRegexPattern('áo')).toBe('ao');
  expect(searchRegexPattern(' ĐiỆn thoại (ĐỎ) ')).toBe('dien thoai \\(do\\)');
  expect(searchRegexPattern(' ')).toBeUndefined();
  expect(searchRegexPattern()).toBeUndefined();
});
test('searchTerms splits a query into distinct accent-free words and drops one-letter ones',()=>{
  const {searchTerms}=require('../../shared/src/search');
  expect(searchTerms(' Áo khoác mùa ĐÔNG, áo ')).toEqual(['ao','khoac','mua','dong']);
  expect(searchTerms('mẫu 3')).toEqual(['mau','3']);
  expect(searchTerms('a b')).toEqual([]);
  expect(searchTerms()).toEqual([]);
  expect(searchTerms('c++ (x2)')).toEqual(['x2']);
  expect(searchTerms('1 2 3 4 5 6 7 8 9 10 11 12 13 14 15')).toHaveLength(6);
});
