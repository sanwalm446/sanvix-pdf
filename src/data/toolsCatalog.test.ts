import test from 'node:test';
import assert from 'node:assert/strict';
import { filterTools, getToolsByIds, HEADER_CATEGORY_GROUPS, PDF_TOOLS } from './toolsCatalog';

test('PDF_TOOLS maintains the complete 40 unique tools (23 existing + 17 new) without duplicates', () => {
  assert.equal(PDF_TOOLS.length, 40);
  const ids = new Set(PDF_TOOLS.map((t) => t.id));
  assert.equal(ids.size, 40);
});

test('HEADER_CATEGORY_GROUPS derives exclusively from PDF_TOOLS with zero duplicates or phantom tools', () => {
  const allGroupToolIds = HEADER_CATEGORY_GROUPS.flatMap((g) => g.toolIds);
  const uniqueIds = new Set(allGroupToolIds);
  assert.equal(uniqueIds.size, PDF_TOOLS.length);
  assert.equal(allGroupToolIds.length, PDF_TOOLS.length);

  for (const group of HEADER_CATEGORY_GROUPS) {
    const resolved = getToolsByIds(group.toolIds);
    assert.equal(resolved.length, group.toolIds.length);
  }
});

test('filterTools matches primary requested tool queries accurately', () => {
  const excel = filterTools(PDF_TOOLS, 'all', 'PDF to Excel');
  assert.ok(excel.some((t) => t.id === 'pdf-to-excel'));

  const word = filterTools(PDF_TOOLS, 'all', 'Word to PDF');
  assert.ok(word.some((t) => t.id === 'word-to-pdf'));

  const compress = filterTools(PDF_TOOLS, 'all', 'Compress PDF');
  assert.ok(compress.some((t) => t.id === 'compress-pdf'));

  const resize = filterTools(PDF_TOOLS, 'all', 'Image Resize');
  assert.ok(resize.some((t) => t.id === 'image-resize'));

  const merge = filterTools(PDF_TOOLS, 'all', 'Merge PDF');
  assert.ok(merge.some((t) => t.id === 'merge-pdf'));

  assert.ok(filterTools(PDF_TOOLS, 'pdf-security', 'redact').some((t) => t.id === 'redact-pdf'));
  assert.ok(filterTools(PDF_TOOLS, 'pdf-intelligence', 'markdown').some((t) => t.id === 'pdf-to-markdown'));
  assert.ok(filterTools(PDF_TOOLS, 'all', 'pdf/a').some((t) => t.id === 'pdf-to-pdfa'));
  assert.ok(filterTools(PDF_TOOLS, 'all', 'acroform').some((t) => t.id === 'pdf-forms'));
});

test('filterTools supports keyword synonyms, category constraints, and empty states', () => {
  const spreadsheetResults = filterTools(PDF_TOOLS, 'document-conversion', 'xlsx');
  assert.deepEqual(
    spreadsheetResults.map((t) => t.id).sort(),
    ['excel-to-pdf', 'pdf-to-excel']
  );

  const empty = filterTools(PDF_TOOLS, 'all', 'zzznonexistenttool999');
  assert.equal(empty.length, 0);

  const reset = filterTools(PDF_TOOLS, 'all', '   ');
  assert.equal(reset.length, 40);
});

