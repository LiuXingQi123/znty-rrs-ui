const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'pages', 'report_query.html'), 'utf8');

// 加载页面脚本，使用固定日期和指定登录用户验证筛选、权限和下载行为
function createPage(userId = '1') {
    let options;
    vm.runInNewContext(html.match(/<script>\s*([\s\S]*?)<\/script>/)[1], {
        window: { RrsAuth: { getCurrentUser: () => ({ userId }) } },
        Vue: function (config) { options = config; },
        moment() {
            return {
                utcOffset(offset) {
                    assert.equal(offset, 8);
                    return this;
                },
                format(pattern) {
                    assert.equal(pattern, 'YYYYMMDD');
                    return '20261201';
                }
            };
        }
    });
    const page = { ...options.data(), ...options.methods };
    Object.defineProperty(page, 'reportTypeOptions', { get: options.computed.reportTypeOptions });
    Object.defineProperty(page, 'securityTypeOptions', { get: options.computed.securityTypeOptions });
    page.$refs = { reportTable: { clearSelection() { page.selectedRows = []; } } };
    page.$message = { error() {} };
    return page;
}

test('债券研究菜单打开独立研报查询页面，表格按附件区分并保留跨页勾选', () => {
    const menu = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const bondStart = menu.indexOf("index: 'bond-research'");
    const bondEnd = menu.indexOf("index: 'fund-research'", bondStart);
    assert.match(menu.slice(bondStart, bondEnd), /title: '研报查询'.*pages\/report_query\.html/);
    assert.match(html, /\.\.\/css\/report_query\.css/);
    assert.match(html, /:reserve-selection="true"/);

    const page = createPage();
    assert.notEqual(page.getRowKey({ reportId: 1, attachmentId: 2 }),
        page.getRowKey({ reportId: 1, attachmentId: 3 }));
    assert.notEqual(page.getRowKey({ reportId: 2 }), page.getRowKey({ reportId: 1, attachmentId: 2 }));
    assert.equal(page.hasAttachment({ reportId: 1, attachmentId: null }), false);
});

test('报告类型和证券类型按用户业务域动态联动，保留完整显示名称', async () => {
    const page = createPage('2');
    assert.match(html, /<el-option v-for="code in reportTypeOptions"/);
    assert.match(html, /<el-option v-for="code in securityTypeOptions"/);

    // 仅债券业务域：证券类型展示债券、主体、其他；报告类型展示债券入/出库、其他
    page.apiPost = async (url, data) => {
        assert.equal(url, '/api/v1/myMatters/queryBusinessDomainList');
        assert.equal(data.currentUserId, '2');
        return [{ businessDomain: 'bond' }];
    };
    await page.loadBusinessDomains();
    assert.deepEqual(Array.from(page.reportTypeOptions), ['bond_in_report', 'bond_out_report', 'other_report']);
    assert.deepEqual(Array.from(page.securityTypeOptions), ['bond', 'company', 'other']);

    // 仅基金业务域：证券类型展示基金、其他；报告类型展示基金入/出库、其他
    page.allowedBusinessDomains = ['fund'];
    assert.deepEqual(Array.from(page.reportTypeOptions), ['fund_in_report', 'fund_out_report', 'other_report']);
    assert.deepEqual(Array.from(page.securityTypeOptions), ['fund', 'other']);

    // 仅股票业务域：证券类型展示股票、其他；报告类型展示股票入/出库、其他
    page.allowedBusinessDomains = ['stock'];
    assert.deepEqual(Array.from(page.reportTypeOptions), ['stock_in_report', 'stock_out_report', 'other_report']);
    assert.deepEqual(Array.from(page.securityTypeOptions), ['stock', 'other']);

    // 多业务域取并集，无权限时筛选项为空
    page.allowedBusinessDomains = ['bond', 'stock'];
    assert.deepEqual(Array.from(page.securityTypeOptions), ['bond', 'stock', 'company', 'other']);
    page.allowedBusinessDomains = [];
    assert.deepEqual(Array.from(page.reportTypeOptions), []);
    assert.deepEqual(Array.from(page.securityTypeOptions), []);

    assert.equal(page.reportTypes.fund_in_report.label, '基金入库报告');
    assert.equal(page.reportTypes.stock_out_report.label, '股票出库报告');
    assert.equal(page.securityTypes.fund.label, '基金');
    assert.equal(page.securityTypes.stock.label, '股票');
});

test('按页面顺序应用筛选，翻页保留已应用的条件，重置清空并携带当前用户', () => {
    const page = createPage('8');
    const requests = [];
    page.apiPost = async (url, data) => {
        requests.push([url, { ...data }]);
        return { records: [], total: 0 };
    };
    assert.deepEqual(Array.from(html.matchAll(/v-model(?:\.trim)?="searchForm\.(\w+)"/g), match => match[1]),
        ['reportTitle', 'authorName', 'reportTypes', 'securityType', 'securityCode', 'companyCode', 'dateRange']);
    assert.match(html, /<el-select v-model="searchForm.reportTypes"[^>]*\bmultiple\b/);

    page.selectedRows = [{ attachmentId: 81 }];
    page.searchForm.reportTitle = '信评';
    page.searchForm.authorName = '明远';
    page.searchForm.reportTypes = ['bond_in_report', 'bond_out_report'];
    page.searchForm.securityType = 'bond';
    page.searchForm.companyCode = 'c100';
    page.searchForm.dateRange = ['2026-05-01', '2026-05-31'];
    page.handleSearch();
    assert.equal(page.selectedRows.length, 0);
    assert.equal(requests[0][0], '/api/v1/reportQuery/queryReportPage');
    assert.equal(requests[0][1].currentUserId, '8');
    assert.equal(requests[0][1].authorName, '明远');
    assert.equal(requests[0][1].securityType, 'bond');
    assert.equal(requests[0][1].companyCode, 'c100');
    assert.deepEqual(Array.from(requests[0][1].reportTypes), ['bond_in_report', 'bond_out_report']);
    assert.equal(requests[0][1].crteTimeEnd, '2026-05-31');

    page.selectedRows = [{ attachmentId: 82 }];
    page.searchForm.reportTitle = '尚未提交的条件';
    page.searchForm.authorName = '其他人';
    page.searchForm.reportTypes.pop();
    page.searchForm.securityType = 'company';
    page.handlePageChange(2);
    assert.equal(requests[1][1].currentUserId, '8');
    assert.equal(requests[1][1].reportTitle, '信评');
    assert.equal(requests[1][1].authorName, '明远');
    assert.equal(requests[1][1].securityType, 'bond');
    assert.deepEqual(Array.from(requests[1][1].reportTypes), ['bond_in_report', 'bond_out_report']);
    assert.equal(requests[1][1].pageIndex, 2);
    assert.equal(page.selectedRows[0].attachmentId, 82);

    page.handleReset();
    assert.equal(requests[2][1].currentUserId, '8');
    assert.equal(requests[2][1].authorName, '');
    assert.equal(requests[2][1].securityType, '');
    assert.equal(requests[2][1].companyCode, '');
    assert.equal(requests[2][1].reportTypes.length, 0);
    assert.equal(requests[2][1].pageIndex, 1);
    assert.equal(page.selectedRows.length, 0);
});

test('重置旁边可以下载勾选项，附件名只下载当前文件并保留勾选', async () => {
    const page = createPage('9');
    const requests = [];
    const downloads = [];
    page.apiPost = async (url, data) => {
        requests.push([url, data.currentUserId, Array.from(data.attachmentIds)]);
        return 'AQID';
    };
    page.downloadBase64File = (...args) => downloads.push(args);
    assert.match(html, /@click="handleReset">重置<\/el-button>\s*<el-button[^>]*@click="downloadSelected">下载附件/);
    assert.match(html, /@click\.stop="downloadFiles\(\[row\], row\.attachmentId\)"/);
    await page.downloadSelected();
    assert.equal(requests.length, 0);

    const first = { attachmentId: 101, originalFileName: '信评.pdf', contentType: 'application/pdf' };
    page.selectedRows = [first];
    await page.downloadSelected();
    assert.deepEqual(requests[0], ['/api/v1/reportQuery/downloadAttachments', '9', [101]]);
    assert.deepEqual(downloads[0], ['AQID', '信评.pdf', 'application/pdf']);

    page.selectedRows = [first, { attachmentId: 102, originalFileName: '附表.xlsx' }];
    await page.downloadSelected();
    assert.deepEqual(requests[1], ['/api/v1/reportQuery/downloadAttachments', '9', [101, 102]]);
    assert.deepEqual(downloads[1], ['AQID', '研报附件_20261201.zip', 'application/zip']);

    const manual = { attachmentId: 103, originalFileName: '手工上传.pdf', contentType: 'application/pdf' };
    await page.downloadFiles([manual], manual.attachmentId);
    assert.deepEqual(requests[2], ['/api/v1/reportQuery/downloadAttachments', '9', [103]]);
    assert.deepEqual(downloads[2], ['AQID', '手工上传.pdf', 'application/pdf']);
    assert.deepEqual(page.selectedRows.map(row => row.attachmentId), [101, 102]);
});
