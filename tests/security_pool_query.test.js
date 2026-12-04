const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('证券池查询列表隐藏证券期限列', () => {
    const html = fs.readFileSync(path.join(__dirname, '../pages/security_pool_query.html'), 'utf8');
    const termColumn = html.match(/<el-table-column\b[^>]*\bprop="dateExistsStr"[^>]*>/)?.[0];
    assert.ok(termColumn);
    assert.match(termColumn, /\sv-if="false"/);
});
