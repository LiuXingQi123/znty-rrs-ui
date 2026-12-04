const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cases = [
    ['security_pool_adjust', 'ref="listTable"', ['序号', '证券代码', '证券简称']],
    ['batch_security_pool_adjust', 'key="security-candidate-table"', ['selection', '序号', '证券简称', '证券代码', '市场']],
    ['security_pool_query', 'ref="securityTableRef"', ['序号', '证券简称', '证券代码']],
    ['security_pool_adjust_history', ':data="tableData"', ['序号', '调整人', '提交日期']],
    ['stock_security_batch_adjust', 'key="security-candidate-table"', ['selection', '序号', '证券简称', '证券代码', '市场']],
    ['crmw_pool_adjust', 'ref="listTable"', ['序号', '证券代码', '证券简称']],
    ['batch_crmw_pool_adjust', 'key="security-candidate-table"', ['selection', '序号', '证券名称', '证券代码', '市场']]
];

for (const [name, tableMarker, expected] of cases) {
    test(name + ' 左侧固定列按原顺序连续排列', () => {
        const html = fs.readFileSync(path.join(__dirname, '../pages', name + '.html'), 'utf8');
        const tables = Array.from(html.matchAll(/<el-table\s([^>]*?)>([\s\S]*?)<\/el-table>/g));
        const table = tables.find(([, attributes]) => attributes.includes(tableMarker));
        assert.ok(table);

        const columns = Array.from(table[2].matchAll(/<el-table-column\b[^>]*>/g), ([column]) => column);
        const fixedColumns = columns.filter(column => column.includes(' fixed="left"'));
        const fixedLabels = fixedColumns.map(column => column.match(/\slabel="([^"]+)"/)?.[1] ?? column.match(/\stype="([^"]+)"/)?.[1]);
        assert.deepEqual(fixedLabels, expected);
        assert.deepEqual(fixedColumns, columns.slice(0, expected.length));
    });
}
