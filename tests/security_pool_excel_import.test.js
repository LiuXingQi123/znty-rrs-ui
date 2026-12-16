// 无需安装依赖：node --test tests/security_pool_excel_import.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../pages/security_pool_excel_import.html'), 'utf8');

test('导入三处默认每页十条，校验查询和流转弹窗使用各自的分页参数', async () => {
    const page = harness();
    const common = fs.readFileSync(path.join(__dirname, '../css/common.css'), 'utf8');
    assert.doesNotMatch(common, /excel-import-(?:pagination|flow-toggle)/);
    for (const type of ['security', 'crmw', 'fund', 'stock']) {
        const contents = fs.readFileSync(path.join(__dirname, '../pages/' + type + '_pool_excel_import.html'), 'utf8');
        const styles = fs.readFileSync(path.join(__dirname, '../css/' + type + '_pool_excel_import.css'), 'utf8');
        assert.ok(styles.includes('#' + type + '_pool_excel_import .excel-import-pagination .el-pager li.active'));
        assert.ok(styles.includes('#' + type + '_pool_excel_import .excel-import-flow-toggle'));
        for (const pageName of ['pagination', 'checkPage', 'flowPage']) {
            const opening = contents.match(new RegExp('<el-pagination\\b[^>]*:total="' + pageName + '\\.total"[^>]*>'))[0];
            assert.match(opening, /class="excel-import-pagination"/);
            assert.match(opening, /\ssmall\b/);
            assert.match(opening, /layout="total, sizes, prev, pager, next, jumper"/);
            assert.match(opening, /:page-sizes="importPageSizes"/);
        }
        assert.doesNotMatch(contents, /pageCount\(/);
        assert.match(contents, /@size-change="handleFlowSizeChange"/);
        const flowHeader = contents.match(/<div class="flow-card-header">([\s\S]*?<\/el-button>)\s*<\/div>/)[1];
        assert.match(flowHeader, /class="flow-option-head"/);
        assert.match(flowHeader, /class="excel-import-flow-toggle" type="text" size="small"/);
        assert.match(flowHeader, /:aria-expanded="expandedFlowId === row\.checkResultId"/);
        assert.doesNotMatch(flowHeader, /class="flow-target-pool"/);
        assert.match(contents, /<el-radio-button label="tips">有调整提示/);
        assert.match(contents, /:empty-text="task\.checkDone \? '暂无符合条件的校验结果'/);
        const forms = Array.from(contents.matchAll(/<el-form\b[^>]*class="check-search(?: flow-check-search)?"[^>]*>[\s\S]*?<\/el-form>/g));
        assert.equal(forms.length, 3);
        for (const [form] of forms) {
            const controls = form.match(/<el-(?:button|input)\b[^>]*>/g);
            const isItemSearch = form.includes('searchItems()');
            assert.equal(controls.length, isItemSearch ? 3 : 5);
            if (isItemSearch) assert.match(form, /@click="resetItemSearch(?:\(\))?"/);
            assert.ok(controls.every(control => control.includes('size="small"')));
            assert.ok(controls.filter(control => control.startsWith('<el-input'))
                .every(control => control.includes('v-model.trim=')));
        }
        assert.match(contents, /class="flow-target-pool">\{\{ row\.(?:targetPoolName|poolName) \}\}/);
        assert.doesNotMatch(contents, /含手工 \/ 联动 \/ 互斥/);
    }
    assert.equal(page.pagination.pageSize, 10);
    assert.equal(page.checkPage.pageSize, 10);
    assert.equal(page.flowPage.pageSize, 10);
    assert.equal(Math.max(...page.importPageSizes), 100000);
    page.applyTask({ impId: 'IMP_FILTER', checkDone: true, saveRslt: '0', checkVersion: 'V1', checkPassCount: 12 });
    const requests = [];
    page.apiPost = async (url, body) => {
        requests.push(body);
        return { records: [], total: 12 };
    };
    page.checkPage.pageIndex = 3;
    page.checkFilter = 'tips';
    Object.assign(page.checkSearch, { checkObjectName: '测试 债', checkObjectCode: 'D01', checkPoolName: '一级库' });
    await page.searchCheckResults();
    assert.equal(requests[0].pageIndex, 1);
    assert.equal(requests[0].checkObjectName, '测试 债');
    assert.equal(requests[0].checkObjectCode, 'D01');
    assert.equal(requests[0].checkPoolName, '一级库');
    assert.equal(requests[0].checkFilter, 'tips');
    assert.equal(page.checkSearch.checkObjectName, '测试 债');
    assert.equal(page.checkPage.total, 12);
    await page.handleCheckPageChange(2);
    assert.equal(requests[1].pageIndex, 2);
    assert.equal(requests[1].checkPoolName, '一级库');
    assert.equal(requests[1].checkFilter, 'tips');
    await page.handleFlowSizeChange(20);
    assert.equal(requests[2].flowConfirmation, true);
    assert.equal(requests[2].pageIndex, 1);
    assert.equal(requests[2].pageSize, 20);
    assert.equal(requests[2].checkPoolName, undefined);
    page.flowSearch.checkPoolName = '另 一个池';
    page.setPagedCheckSelected('101', false);
    page.flowPage.pageIndex = 2;
    await page.searchCheckResults(true);
    assert.equal(requests[3].flowConfirmation, true);
    assert.equal(requests[3].pageIndex, 1);
    assert.equal(requests[3].checkPoolName, '另 一个池');
    assert.deepEqual(Array.from(requests[3].selectionResultIds), ['101']);
    assert.equal(page.appliedCheckSearch.checkPoolName, '一级库');
    assert.equal(page.pagedSelectionRequest().checkPoolName, undefined);
    page.flowPageRows = [
        { ...manual(), checkResultId: '102', targetPoolName: '调入池' },
        { ...manual(), checkResultId: '103', itemTag: 'mutex', adjustMode: '调出', targetPoolName: '互斥调出池',
            sourceCheckPrimary: { selected: true, securityShortName: '24能源信用', securityCode: '198103.SH' } },
        { ...manual(), sourceItemId: 91, checkResultId: '104', itemTag: 'related',
            sourceCheckPrimary: { selected: true, crmwName: '信用保护凭证', crmwScode: 'CRMW01.IB',
                securityName: '标的证券全称', securityCode: 'BOND02.IB' } },
    ];
    assert.equal(page.dialogManualItems[0].targetPoolName, '调入池');
    assert.equal(page.pagedCompanionGroups()[0].rows[0].targetPoolName, '互斥调出池');
    assert.equal(page.pagedCompanionGroups()[0].primaryLabel, '24能源信用（198103.SH）');
    assert.equal(page.pagedCompanionGroups()[1].primaryLabel, '信用保护凭证（CRMW01.IB） / 标的证券全称（BOND02.IB）');
    assert.match(html, /流程随已选来源主项 <strong v-if="group.primaryLabel">\{\{ group.primaryLabel \}\}<\/strong>/);
    await page.resetCheckSearch();
    assert.ok(requests.slice(-1)[0].checkPoolName === '');

    await page.handleSizeChange(4000);
    assert.equal(requests.slice(-1)[0].pageSize, 4000);
    await page.handleCheckSizeChange(4000);
    assert.equal(requests.slice(-1)[0].pageSize, 4000);
    assert.equal(requests.slice(-1)[0].flowConfirmation, false);
    await page.handleFlowSizeChange(4000);
    assert.equal(requests.slice(-1)[0].pageSize, 4000);
    assert.equal(requests.slice(-1)[0].flowConfirmation, true);
});

test('分页校验只接收当前页，跨页勾选和流程改选以版本和 ID 提交', async () => {
    const page = harness();
    const first = { ...manual(), checkResultId: '101' };
    first.flowOptions.push({ flowId: 108, flowKey: 'bond:normal', flowType: 'normalInbound', selectable: true });
    const second = { ...manual(), checkResultId: '102', sourceItemId: 11 };
    const calls = [];
    page.applyTask({ impId: 'IMP_PAGED', checkDone: true, saveRslt: '0', checkVersion: 'V1', checkPassCount: 2 });
    page.apiPost = async (url, body) => {
        calls.push({ url, body });
        if (url.endsWith('/queryCheckPage')) {
            return { records: body.flowConfirmation || body.pageIndex === 1 ? [first] : [second], total: 2 };
        }
        if (url.endsWith('/queryItemPage')) return { records: [], total: 0 };
        return { impId: 'IMP_PAGED', checkDone: true, saveRslt: '1', checkVersion: 'V1', checkPassCount: 2 };
    };
    await page.loadCheckResults();
    assert.equal(page.checkItems.length, 1);
    const row = page.checkItems[0];
    row.selectedFlowKey = row.flowOptions[1].optionKey;
    page.handleRowFlowChange(row);
    await page.handleCheckPageChange(2);
    page.setCheckItemSelected(page.checkItems[0], false);
    assert.equal(page.selectedCheckCount, 1);
    await page.handleCheckPageChange(1);
    assert.equal(page.checkItems[0].flowId, 108);
    await page.handleCheckPageChange(2);
    assert.equal(page.isCheckRowSelected(page.checkItems[0]), false);
    assert.equal(calls.length, 2);
    await page.loadItemPage();
    assert.equal(calls.filter(call => call.url.endsWith('/queryTask')).length, 0);
    page.setCheckItemSelected(page.checkItems[0], true);
    await page.openSubmitDialog();
    assert.equal(page.dialogManualItems[0].flowKey, 'bond:normal');
    page.flowDialogVisible = false;
    page.setCheckItemSelected(page.checkItems[0], false);
    await page.openSubmitDialog();
    const confirmations = calls.filter(call => call.body.flowConfirmation);
    assert.equal(confirmations.length, 2);
    assert.deepEqual(Array.from(confirmations[0].body.selectionResultIds), []);
    assert.deepEqual(Array.from(confirmations[1].body.selectionResultIds), ['102']);
    page.flowEdits['102'] = { resultId: '102', flowId: 202 };
    const visible = page.checkItems;
    await page.confirmFlowSelection();
    assert.ok(calls.at(-1).url.endsWith('/submitImport'));
    assert.equal(page.checkItems, visible);
    const submitted = calls.find(call => call.url.endsWith('/submitImport')).body;
    assert.equal(submitted.checkVersion, 'V1');
    assert.equal(submitted.selectAllResults, true);
    assert.deepEqual(Array.from(submitted.selectionResultIds), ['102']);
    assert.equal(submitted.flowChoices[0].resultId, '101');
    assert.equal(submitted.flowChoices[0].flowId, 108);
    assert.equal(submitted.flowChoices.length, 1);
    assert.equal(submitted.checkItems, undefined);
});

test('主体校验仅缓存最近五页，回看使用原页序号，切换条件和重新校验后读取对应结果', async () => {
    const page = harness();
    const task = { impId: 'IMP_CACHE', importType: 'company', checkVersion: 'V1',
        checkDone: true, chkRslt: '1', totalCount: 120000, passCount: 120000, checkPassCount: 120000 };
    page.applyTask(task);
    const requests = [];
    page.apiPost = async (url, body) => {
        if (url.endsWith('/checkImport')) return { ...task, checkVersion: 'V2' };
        assert.ok(url.endsWith('/queryCheckPage'));
        requests.push(body);
        const start = (body.pageIndex - 1) * body.pageSize;
        const records = Array.from({ length: body.pageSize }, (_, i) => ({
            ...manual(), checkResultId: String(start + i + 1), securityCode: 'C' + (start + i + 1)
        }));
        return { records, total: 120000 };
    };
    await page.handleCheckSizeChange(100);
    for (const index of [2, 3, 4, 5, 1, 6, 1]) await page.handleCheckPageChange(index);
    assert.deepEqual(requests.map(body => body.pageIndex), [1, 2, 3, 4, 5, 6]);
    assert.equal(page.checkItems[0].displayNo, 1);
    await page.handleCheckPageChange(2);
    assert.equal(requests.length, 7);
    assert.equal(page.checkItems.length, 100);
    assert.equal(page.checkItems[0].displayNo, 101);
    assert.equal(page.checkItems[99].displayNo, 200);
    page.setPagedPageSelected(false);
    assert.equal(page.selectedCheckCount, 119900);
    page.checkFilter = 'passed';
    await page.handleCheckPageChange(1);
    assert.equal(requests.length, 8);
    page.checkSearch.checkObjectCode = 'C1';
    await page.searchCheckResults();
    assert.equal(requests.length, 9);
    page.checkSearch.includeGroupItems = true;
    await page.searchCheckResults();
    assert.equal(requests.length, 10);
    await page.handleCheckSizeChange(20);
    assert.equal(page.checkItems.length, 20);
    page.checkFilter = '';
    await page.resetCheckSearch();
    await page.handleCheck();
    assert.equal(requests.at(-1).checkVersion, 'V2');
    assert.equal(page.selectedCheckCount, 120000);
});

test('重置清空关键词并重新查询当前状态和页码，保留跨页选择，弹窗重置只刷新自己的当前页', async () => {
    const page = harness();
    page.applyTask({ impId: 'IMP_RESET', checkVersion: 'V1', checkDone: true, checkPassCount: 13, checkFailCount: 87626 });
    const requests = [];
    page.apiPost = async (url, body) => {
        assert.ok(url.endsWith('/queryCheckPage'));
        requests.push(body);
        return { records: [{ ...manual(), checkResultId: String(requests.length) }], total: 87639 };
    };
    page.checkPage.pageSize = 100;
    await page.resetCheckSearch();
    await page.resetCheckSearch();
    assert.equal(requests.length, 2);
    assert.equal(page.checkItems[0].checkResultId, '2');
    page.setPagedCheckSelected('2', false);
    page.checkFilter = 'failed';
    Object.assign(page.checkSearch, { checkObjectCode: 'C01', includeGroupItems: true });
    await page.searchCheckResults();
    await page.handleCheckPageChange(2);
    page.flowPage.pageIndex = 3;
    page.flowSearch.checkObjectName = '主体';
    await page.resetCheckSearch(true);
    assert.equal(requests.at(-1).flowConfirmation, true);
    assert.equal(requests.at(-1).pageIndex, 3);
    assert.equal(requests.at(-1).checkObjectName, '');
    assert.equal(page.checkFilter, 'failed');
    assert.equal(page.checkPage.pageIndex, 2);
    assert.equal(page.checkSearch.checkObjectCode, 'C01');
    const before = requests.length;
    await page.resetCheckSearch();
    assert.equal(requests.length, before + 1);
    const query = requests.at(-1);
    assert.equal(query.checkFilter, 'failed');
    assert.equal(query.pageIndex, 2);
    assert.equal(query.pageSize, 100);
    assert.equal(query.checkObjectCode, '');
    assert.equal(query.includeGroupItems, false);
    assert.equal(page.selectedCheckCount, 12);
    assert.equal(page.checkTotal, 87639);
});

for (const importType of ['company', 'security']) {
    test(`${importType} 校验五个状态数字随查询和缓存页恢复，切换状态不影响整批勾选或提交弹窗`,
        () => verifyCheckCounts(importType));

    test(`${importType} 明细按已查询的代码和状态翻页，重置保留状态、页码和页大小并重新查询`, async () => {
        const page = harness();
        const batch = { all: 120000, pending: 0, passed: 118000, failed: 2000 };
        const found = { all: 450, pending: 0, passed: 300, failed: 150 };
        for (const field of Object.keys(batch)) assert.ok(html.includes("formatItemCount('" + field + "')"));
        const counts = () => Object.keys(batch).map(field => page.formatItemCount(field));
        const requests = [];
        page.applyTask({ impId: 'ITEM_COUNTS', importType, checkVersion: 'V1', checkDone: true,
            items: { records: [], total: batch.all, pageIndex: 1, pageSize: 100, filterCounts: batch, batchCounts: batch } });
        assert.deepEqual(counts(), ['120000', '0', '118000', '2000']);
        page.apiPost = async (url, body) => {
            assert.ok(url.endsWith('/queryItemPage'));
            requests.push(body);
            const filterCounts = body.keyword ? found : batch;
            const total = body.chkRslt === '2' ? filterCounts.failed : filterCounts.all;
            return { records: [{ securityCode: 'C' + body.pageIndex }], total, filterCounts, batchCounts: batch };
        };
        page.keyword = 'C';
        await page.searchItems();
        assert.deepEqual(counts(), ['450/120000', '0', '300/118000', '150/2000']);
        page.keyword = 'D';
        await page.handlePageChange(2);
        assert.equal(requests.at(-1).keyword, 'C');
        assert.equal(page.tableData[0].displayNo, 101);
        assert.equal(page.pagination.total, 450);
        page.filterChkRslt = '2';
        await page.onFilterChange();
        assert.equal(requests.at(-1).pageIndex, 1);
        assert.equal(requests.at(-1).chkRslt, '2');
        assert.equal(page.pagination.total, 150);
        await page.handlePageChange(2);
        const before = requests.length;
        await page.resetItemSearch();
        await page.resetItemSearch();
        assert.equal(requests.length, before + 2);
        assert.equal(page.keyword, '');
        assert.equal(page.appliedKeyword, '');
        assert.ok(!requests.at(-1).keyword);
        assert.equal(requests.at(-1).chkRslt, '2');
        assert.equal(requests.at(-1).pageIndex, 2);
        assert.equal(requests.at(-1).pageSize, 100);
        assert.equal(page.pagination.total, 2000);
        assert.deepEqual(counts(), ['120000', '0', '118000', '2000']);
    });
}

async function verifyCheckCounts(importType) {
    const page = harness();
    page.applyTask({ impId: 'COUNTS', importType, checkVersion: 'V1', checkDone: true, checkPassCount: 13, checkFailCount: 87626 });
    const batch = { all: 87639, passed: 13, failed: 87626, partial: 20, tips: 8 };
    const found = { all: 14, passed: 13, failed: 1, partial: 2, tips: 0 };
    const empty = { all: 0, passed: 0, failed: 0, partial: 0, tips: 0 };
    for (const field of Object.keys(batch)) assert.ok(html.includes("formatCheckCount('" + field + "')"));
    const buttonCounts = () => Object.keys(batch).map(field => page.formatCheckCount(field));
    const calls = [];
    page.apiPost = async (url, body) => {
        calls.push(body);
        if (body.flowConfirmation) return { records: [], total: 13 };
        const counts = body.checkObjectName === '空' ? empty : body.checkObjectName ? found : batch;
        return { records: [], total: counts[body.checkFilter || 'all'], filterCounts: counts, batchCounts: batch };
    };
    await page.loadCheckResults();
    assert.deepEqual(page.checkFilterCounts, batch);
    assert.deepEqual(buttonCounts(), ['87639', '13', '87626', '20', '8']);
    page.checkSearch.checkObjectName = '能源';
    assert.deepEqual(page.checkFilterCounts, batch);
    await page.searchCheckResults();
    assert.deepEqual(page.checkFilterCounts, found);
    assert.deepEqual(buttonCounts(), ['14/87639', '13', '1/87626', '2/20', '0/8']);
    page.checkFilter = 'tips';
    await page.handleCheckPageChange(1);
    assert.equal(page.checkPage.total, 0);
    assert.deepEqual(page.checkFilterCounts, found);
    page.checkSearch.checkObjectName = '空';
    await page.searchCheckResults();
    assert.deepEqual(page.checkFilterCounts, empty);
    assert.deepEqual(buttonCounts(), ['0/87639', '0/13', '0/87626', '0/20', '0/8']);
    page.checkSearch.checkObjectName = '能源';
    await page.searchCheckResults();
    assert.equal(calls.length, 4);
    assert.deepEqual(page.checkFilterCounts, found);
    await page.loadCheckResults(true);
    assert.deepEqual(page.checkFilterCounts, found);
    assert.deepEqual(buttonCounts(), ['14/87639', '13', '1/87626', '2/20', '0/8']);
    assert.equal(page.selectedCheckCount, 13);
    assert.equal(page.checkTotal, 87639);
    await page.resetCheckSearch();
    assert.deepEqual(page.checkFilterCounts, batch);
    assert.equal(page.checkPage.total, 8);
    assert.deepEqual(buttonCounts(), ['87639', '13', '87626', '20', '8']);
    page.applyTask({ impId: 'COUNTS', checkVersion: 'V2', checkDone: true });
    assert.equal(page.checkBatchCounts, null);
    assert.equal(page.checkFilterCounts, null);
}

test('快速切回缓存页后，较慢的上一笔查询不会覆盖当前结果或留下加载遮罩', async () => {
    const page = harness();
    page.applyTask({ impId: 'IMP_SWITCH', checkVersion: 'V1', checkDone: true, checkPassCount: 20 });
    let resolveSecondPage;
    page.apiPost = async (url, body) => {
        if (body.pageIndex === 1) return { records: [{ ...manual(), checkResultId: '1' }], total: 20 };
        return new Promise(resolve => { resolveSecondPage = resolve; });
    };
    await page.loadCheckResults();
    const pending = page.handleCheckPageChange(2);
    await page.handleCheckPageChange(1);
    assert.equal(page.checkPageLoading, false);
    resolveSecondPage({ records: [{ ...manual(), checkResultId: '11' }], total: 20 });
    await pending;
    assert.equal(page.checkItems[0].checkResultId, '1');
    assert.equal(page.checkPageLoading, false);
});

test('大页只渲染视口附近的行，多行提示撑高时保持阅读位置，换页后回到表头', () => {
    const windows = html.match(/<excel-table-window\b[^>]*>/g);
    assert.equal(windows.length, 2);
    assert.ok(windows.every(opening => !opening.includes(':enabled=')));
    const script = fs.readFileSync(path.join(__dirname, '../js/excel_table_window.js'), 'utf8');
    let component;
    vm.runInNewContext(script, { Vue: { component(name, options) { component = options; } } });
    const rows = Array.from({ length: 4000 }, (_, i) => ({ id: i + 1, displayNo: i + 1 }));
    const viewport = {
        isConnected: true, clientHeight: 240, scrollTop: 0, style: { setProperty() {} },
        get scrollHeight() { return table.offsets.at(-1); }
    };
    const table = {
        ...component.data(), rows, viewport, estimatedHeight: 48,
        $nextTick(callback) { callback(); }
    };
    for (const [name, method] of Object.entries(component.methods)) table[name] = method.bind(table);
    Object.defineProperty(table, 'visibleRows', { get: component.computed.visibleRows.bind(table) });
    table.scheduleWindow = () => {};
    table.bodyTable = {
        get rows() {
            return table.visibleRows.map(row => ({
                getBoundingClientRect() { return { height: [50, 4000].includes(row.displayNo) ? 96 : 48 }; }
            }));
        }
    };

    table.resetWindow();
    assert.equal(table.visibleRows[0], rows[0]);
    assert.ok(table.visibleRows.length < 30);
    viewport.scrollTop = 50 * 48;
    table.updateWindow();
    assert.ok(table.visibleRows.includes(rows[50]));
    assert.equal(viewport.scrollTop, 51 * 48);
    viewport.scrollTop = 4001 * 48 - viewport.clientHeight;
    table.updateWindow();
    assert.equal(table.visibleRows.at(-1), rows.at(-1));
    assert.equal(viewport.scrollTop, 4002 * 48 - viewport.clientHeight);
    assert.ok(table.visibleRows.length < 30);
    table.preservePosition = true;
    table.rows = rows.map(row => ({ ...row, chkRslt: '0' }));
    table.resetWindow(table.rows, rows);
    assert.equal(viewport.scrollTop, 4002 * 48 - viewport.clientHeight);
    assert.equal(table.visibleRows.at(-1).chkRslt, '0');
    table.rows = rows.slice(0, 2);
    table.resetWindow(table.rows, rows);
    assert.equal(viewport.scrollTop, 0);
    assert.deepEqual(table.visibleRows, table.rows);
    // 重置到 10 行小页且视口暂未布局时仍完整展示全部行
    viewport.clientHeight = 0;
    viewport.scrollTop = 300;
    table.rows = rows.slice(0, 10);
    table.resetWindow(table.rows, rows.slice(0, 2));
    assert.equal(viewport.scrollTop, 0);
    assert.equal(table.visibleRows.length, 10);
});

// 执行页面真实归一化、筛选和提交方法，接口仅在内存中截获
function harness() {
    let options;
    const window = {
        location: { search: '', hash: '' },
        RrsAuth: { getCurrentUser: () => ({ userId: '1', userName: '测试用户' }) }
    };
    const context = vm.createContext({ Vue: function(config) { options = config; }, window, URLSearchParams });
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
        if (match[1].trim()) vm.runInContext(match[1], context);
    }
    const page = { $options: options, $nextTick() {}, $set(object, key, value) { object[key] = value; } };
    Object.entries(options.methods).forEach(([key, method]) => { page[key] = method.bind(page); });
    Object.assign(page, options.data.call(page));
    Object.entries(options.computed).forEach(([key, method]) => {
        Object.defineProperty(page, key, { get: method.bind(page) });
    });
    page.$message = {
        success() {},
        warning(message) { assert.fail(message); },
        error({ message }) { assert.fail(message); }
    };
    return page;
}

test('下载区统一提示单独顶级池父子同名填法', () => {
    const page = harness();
    assert.equal(page.isCompanyImport, true);
    page.form.importType = 'security';
    assert.equal(page.isCompanyImport, false);
    const guide = html.match(/<el-alert class="pool-template-guide"[^>]*>([\s\S]*?)<\/el-alert>\s*<el-upload/)[1];
    assert.match(guide, /父池名称填直接上一级，子池名称填目标池/);
    assert.match(guide, /<br><strong>目标池没有上级<\/strong>：<strong class="pool-template-rule">父池名称和子池名称都填写目标池名称<\/strong>/);
    assert.doesNotMatch(guide, /父池名称留空/);
});

test('明细首屏参与最近五页缓存，重新校验后使用新版本的行和状态数量', async () => {
    const page = harness();
    const calls = [];
    const task = { impId: 'IMP_DETAIL', importType: 'company' };
    let counts = { all: 120000, pending: 120000, passed: 0, failed: 0 };
    const items = pageIndex => ({
        pageIndex, pageSize: 100, total: counts.all, filterCounts: counts, batchCounts: counts,
        records: [{ securityCode: 'C' + pageIndex, chkRslt: counts.pending ? '0' : '1' }]
    });
    page.apiPost = async (url, body) => {
        assert.ok(url.endsWith('/queryItemPage'));
        calls.push(body.pageIndex);
        return items(body.pageIndex);
    };
    page.applyTask({ ...task, items: items(1) });
    for (const index of [2, 3, 4, 5, 1, 6, 1, 2]) await page.handlePageChange(index);
    assert.deepEqual(calls, [2, 3, 4, 5, 6, 2]);
    assert.equal(page.tableData[0].chkRslt, '0');
    counts = { all: 120000, pending: 0, passed: 120000, failed: 0 };
    page.applyTask({ ...task, checkDone: true, checkVersion: 'V2', items: items(1) });
    await page.handlePageChange(2);
    assert.equal(calls.length, 7);
    assert.equal(page.tableData[0].chkRslt, '1');
    assert.equal(page.formatItemCount('pending'), '0');
    assert.equal(page.formatItemCount('passed'), '120000');
});

test('明细切回缓存页后，过期响应不会覆盖当前行和状态计数', async () => {
    const page = harness();
    const batch = { all: 120000, pending: 120000, passed: 0, failed: 0 };
    const first = { records: [{ id: 1 }], pageIndex: 1, pageSize: 100, total: batch.all,
        filterCounts: batch, batchCounts: batch };
    page.applyTask({ impId: 'IMP_RACE', importType: 'security', items: first });
    let finish;
    page.apiPost = async (url, body) => {
        assert.equal(body.pageIndex, 2);
        return new Promise(resolve => { finish = resolve; });
    };
    const second = page.handlePageChange(2);
    assert.equal(page.itemPageLoading, true);
    await page.handlePageChange(1);
    assert.equal(page.itemPageLoading, false);
    finish({ ...first, records: [{ id: 101 }], pageIndex: 2, filterCounts: { ...batch, all: 1 } });
    await second;
    assert.equal(page.tableData[0].id, 1);
    assert.equal(page.formatItemCount('all'), '120000');
    assert.equal(page.chkLabel('3'), '预检失败');
    assert.equal(page.chkTagType('3'), 'warning');
    page.itemSelectionMode = 'eligible';
    page.itemSelectionIds = new Set();
    assert.equal(page.isItemSelected({ id: 9, chkRslt: '3' }), false);
    assert.equal(page.isItemSelected({ id: 10, chkRslt: '0' }), true);
    page.itemFilterCounts = page.itemBatchCounts = { all: 14, pending: 0, passed: 13, failed: 1, preFailed: 0, unverified: 0 };
    assert.equal(page.hasUnverifiedItems, false);
    page.itemFilterCounts = page.itemBatchCounts = { all: 87639, pending: 0, passed: 13, failed: 1, preFailed: 87625, unverified: 87625 };
    assert.equal(page.hasUnverifiedItems, true);
    assert.equal(page.formatItemCount('unverified'), '87625');
});

test('证券明细一次只激活一个担保人或权益人编辑器，自选权益人保留独立入口', async () => {
    const page = harness();
    const relatedRatingCompanies = [{ companyCode: 'C001', companyName: '主体一' }];
    page.applyTask({ impId: 'EXCEL_EDITOR', importType: 'security', items: {
        records: [{ id: 1, guarantFlag: 1, relatedRatingCompanies }, { id: 2, absFlag: 1, relatedRatingCompanies }], total: 2
    } });
    const [bond, absBond] = page.tableData;
    assert.equal(page.editingRatingRow, null);
    page.openRatingEditor(bond, 'guarantor');
    assert.equal(page.editingRatingRow, bond);
    assert.equal(page.ratingEditorType, 'guarantor');
    page.openRatingEditor(absBond, 'rightsHolder');
    assert.equal(page.editingRatingRow, absBond);
    assert.equal(page.ratingEditorType, 'rightsHolder');
    page.apiPost = async () => relatedRatingCompanies;
    await page.openSelfRightsHolderDialog(absBond);
    assert.equal(page.selfRightsHolderDialogVisible, true);
    assert.equal(page.selfRightsHolderTargetItemId, absBond.id);
    assert.equal(page.selfRightsHolderData[0].companyCode, 'C001');
});

test('评级单行回显保持页码、筛选计数和勾选，其他已校验行改为待校验', async () => {
    const page = harness();
    const task = { impId: 'B-EDIT', importType: 'security', totalCount: 87639, passCount: 14, failCount: 5 };
    const records = [{ id: 11, absFlag: 1, chkRslt: '1' }, { id: 12, chkRslt: '2', chkDscr: '旧错误' },
        { id: 13, chkRslt: '0' }];
    const filtered = { all: 123, pending: 120, passed: 2, failed: 1 };
    page.applyTask({ ...task, checkDone: true, checkVersion: 'BEFORE', items: {
        records, pageIndex: 2, pageSize: 10, total: 123, filterCounts: filtered, batchCounts: task
    } });
    page.bondType = 'abs';
    const last = page.tableData[2];
    page.apiPost = async (url, body) => {
        assert.ok(url.endsWith('/editRatingCompany'));
        assert.equal(body.returnEditedItemOnly, true);
        assert.equal(body.bondType, 'abs');
        return { ...task, passCount: 0, failCount: 0, checkDone: false,
            editedItem: { ...records[0], relatedCompanyCode: body.relatedCompanyCode, selectionStatus: '1', chkRslt: '0' } };
    };
    for (const code of ['G1', 'G2']) {
        page.tableData[0].selectedRelatedCompanyCode = code;
        await page.handleRelatedCompanyChange(page.tableData[0]);
        assert.equal(page.tableData[0].selectedRelatedCompanyCode, code);
        assert.equal(page.tableData[0].displayNo, 11);
        assert.equal(page.tableData[1].selectionStatus, '2');
        assert.equal(page.tableData[1].chkRslt, '0');
        assert.equal(page.tableData[1].chkDscr, null);
        assert.equal(page.tableData[2], last);
        assert.equal(page.isItemSelected(page.tableData[0]), true);
        assert.equal(page.isItemSelected(page.tableData[1]), false);
        assert.equal(page.selectedItemCount, 14);
        assert.equal(page.formatItemCount('pending'), '123/87639');
        assert.equal(page.formatItemCount('failed'), '0');
        assert.equal(page.canSubmit, false);
    }
});

test('状态筛选重置使可见行范围扩大时，保存后取回完整当前页', async () => {
    const page = harness();
    const task = { impId: 'RELOAD', importType: 'security', totalCount: 20, failCount: 1 };
    const row = { id: 1, chkRslt: '2', guarantFlag: 1 };
    page.applyTask({ ...task, items: { records: [row], total: 1, filterCounts: { all: 20 } } });
    page.filterChkRslt = '2';
    page.apiPost = async (url, body) => {
        assert.equal(body.returnEditedItemOnly, false);
        return { ...task, failCount: 0, items: { records: [{ ...row, chkRslt: '0' }, { id: 2 }], total: 20 } };
    };
    page.tableData[0].selectedGuarantorCode = 'G1';
    await page.handleRelatedCompanyChange(page.tableData[0]);
    assert.equal(page.filterChkRslt, '');
    assert.equal(page.pagination.total, 20);
    assert.equal(page.tableData.length, 2);
});

test('修改 ABS 担保人只使用已查询的代码，保存后清除旧页并保留两类权益人', async () => {
    const page = harness();
    const task = { impId: 'IMP_EDIT', importType: 'security' };
    const row = { id: 1, absFlag: 1, guarantFlag: 1, guarantorCode: 'G1', relatedCompanyCode: 'A',
        selfSelectedRightsHolderCode: 'S', selfSelectedRightsHolder: { companyCode: 'S' } };
    const items = { total: 20, pageIndex: 1, pageSize: 10, records: [row] };
    page.applyTask({ ...task, checkVersion: 'V1', checkDone: true, items });
    let pageTwoRequests = 0;
    let edit;
    page.apiPost = async (url, request) => {
        if (url.endsWith('/editRatingCompany')) {
            edit = request;
            return { ...task, checkDone: false, items: { ...items, records: [{ ...row, ...request }] } };
        }
        if (request.pageIndex === 2) pageTwoRequests++;
        return { ...items, pageIndex: request.pageIndex };
    };
    page.keyword = 'ABC';
    await page.searchItems();
    await page.handlePageChange(2);
    await page.handlePageChange(1);
    page.keyword = 'DEF';
    page.tableData[0].selectedGuarantorCode = 'G2';
    await page.handleRelatedCompanyChange(page.tableData[0]);
    assert.equal(edit.keyword, 'ABC');
    assert.equal(edit.itemId, 1);
    assert.equal(edit.guarantorCode, 'G2');
    assert.equal(edit.relatedCompanyCode, 'A');
    assert.equal(edit.selfSelectedRightsHolderCode, 'S');
    assert.equal(page.task.checkDone, false);
    assert.equal(page.itemPageCache.size, 1);
    await page.handlePageChange(2);
    assert.equal(pageTwoRequests, 2);
    await page.handlePageChange(1);
    assert.equal(page.tableData[0].selectedGuarantorCode, 'G2');
});

function manual() {
    return {
        sourceItemId: 10, sourceSecurityCode: '108008901.IB', securityCode: '108008901.IB',
        targetPoolId: 5, itemTag: 'manual', adjustGroupKey: 'G1', adjustMode: '调入', canAdjust: true,
        failReasons: ['证券当前在调入限制池中：债券禁止库', '证券当前在禁止池中'],
        flowId: 107, flowKey: 'bond:batch', flowType: 'batchInbound',
        flowOptions: [{ flowId: 107, flowKey: 'bond:batch', flowType: 'batchInbound', selectable: true, recommended: true }]
    };
}

test('只勾选两个关联市场时，确认弹窗展示默认流程并只提交这两个代码', async () => {
    const page = harness();
    const main = manual();
    main.flowOptions[0].flowName = '债券批量入库流程';
    main.flowOptions.push({ flowId: 101, flowKey: 'bond:normal', flowType: 'normalInbound', selectable: true });
    const related = ['A.SH', 'A.SZ'].map(securityCode => ({
        ...main, securityCode, itemTag: 'related', flowOptions: []
    }));
    const task = { impId: 'EXCEL_RELATED', importType: 'security', saveRslt: '0', checkDone: true, checkItems: [main, ...related] };
    page.applyTask(task);

    const source = page.checkItems[0];
    source.selectedFlowKey = source.flowOptions[1].optionKey;
    page.handleRowFlowChange(source);
    page.setCheckItemSelected(source, false);
    page.openSubmitDialog();

    assert.equal(page.flowDialogVisible, true);
    assert.equal(page.selectedManualCheckItems.length, 0);
    assert.equal(page.selectedCompanionFlowGroups.length, 1);
    const [group] = page.selectedCompanionFlowGroups;
    assert.deepEqual(Array.from(group.rows, row => row.securityCode), ['A.SH', 'A.SZ']);
    assert.equal(group.flow.flowName, '债券批量入库流程');
    assert.match(html, /resolveFlowDisplayName\(group\.flow\)/);

    let submitted;
    page.apiPost = async (url, request) => { submitted = request.checkItems; return { ...task, saveRslt: '1' }; };
    await page.confirmFlowSelection();
    assert.deepEqual(Array.from(submitted, row => row.securityCode), ['A.SH', 'A.SZ']);
});

test('有业务调整提示的行仍进入提交集合，同组关联项一并提交', async () => {
    const page = harness();
    const row = manual();
    const related = { ...row, securityCode: 'RELATED.SH', itemTag: 'related', flowOptions: [] };
    page.applyTask({ impId: 'EXCEL_TIPS', saveRslt: '0', chkRslt: '1', checkDone: true,
        checkItems: [row, related], checkPassCount: 2, checkFailCount: 0 });
    assert.equal(page.selectedCheckCount, 2);
    assert.equal(page.canSubmit, true);
    assert.equal(page.allSelectedRowsHaveFlow, true);
    let captured;
    page.apiPost = async (url, body) => { captured = { url, body }; return {}; };
    await page.confirmFlowSelection();
    assert.equal(captured.url, '/api/v1/securityPoolExcelImport/submitImport');
    assert.equal(captured.body.checkItems.length, 2);
    assert.deepEqual(Array.from(captured.body.checkItems[0].failReasons), row.failReasons);
    assert.equal(captured.body.checkItems[0].flowType, 'batchInbound');
    assert.equal(captured.body.checkItems[0].flowId, 107);
    assert.equal(captured.body.checkItems[1].itemTag, 'related');
});

test('无法识别的数据仍不混入可提交项，有效且带提示的行保留', () => {
    const page = harness();
    page.applyTask({ impId: 'EXCEL_MIXED', saveRslt: '0', chkRslt: '2', checkDone: true,
        checkItems: [manual(), { securityCode: 'UNKNOWN', canAdjust: false, failReasons: ['证券不存在'] }] });
    assert.equal(page.selectedCheckCount, 1);
    assert.equal(page.selectedCheckItems[0].securityCode, '108008901.IB');
    assert.equal(page.selectedCheckItems[0].failReasons.length, 2);
});

for (const importType of ['security', 'company']) {
    test(`${importType} 校验结果逐条勾选，同组配套项可以单独提交`, async () => {
        const page = harness();
        const main = { ...manual(), securityCode: importType === 'company' ? 'C10003' : '108008901.IB' };
        const linked = { ...main, itemTag: 'linkage', targetPoolId: 17, adjustGroupKey: 'linked', flowOptions: [] };
        const otherPool = { ...main, sourceItemId: 11, targetPoolId: 18, flowId: null, flowKey: '', flowType: '', flowOptions: [] };
        const failedRelated = { ...linked, itemTag: 'related', canAdjust: false };
        const task = { impId: 'EXCEL_SELECTION', importType, saveRslt: '0', checkDone: true,
            checkItems: [main, linked, otherPool, failedRelated] };
        page.applyTask(task);
        assert.equal(page.selectedCheckCount, 3);
        assert.equal(page.allCheckItemsSelected, true);
        assert.equal(page.allSelectedRowsHaveFlow, false);
        assert.equal(page.isCheckRowSelected(page.checkItems[3]), false);

        page.setCheckItemSelected(linked, false);
        assert.deepEqual(Array.from(page.selectedCheckItems, row => row.targetPoolId), [5, 18]);
        assert.equal(page.allCheckItemsSelected, false);
        page.setCheckItemSelected(linked, true);
        page.setCheckItemSelected(otherPool, false);
        page.setCheckItemSelected(main, false);
        assert.equal(page.allSelectedRowsHaveFlow, true);
        page.openSubmitDialog();
        assert.equal(page.flowDialogVisible, true);
        assert.equal(page.selectedManualCheckItems.length, 0);

        let request;
        page.apiPost = async (url, body) => {
            request = { url, body };
            return { ...task, saveRslt: '1' };
        };
        await page.confirmFlowSelection();
        assert.equal(request.url, '/api/v1/securityPoolExcelImport/submitImport');
        assert.deepEqual(Array.from(request.body.checkItems, row => row.itemTag), ['linkage']);
        assert.equal(page.selectedCheckCount, 1);
        assert.equal(page.canSubmit, false);
    });
}

for (const importType of ['security', 'company']) {
    test(importType + ' 明细按整批基准勾选，失败可重试，本页操作覆盖窗口外并跨页保留', async () => {
        const page = harness();
        const records = Array.from({ length: 4000 }, (_, i) => ({ id: i + 1, chkRslt: i ? '0' : '2' }));
        const task = { impId: 'SELECT', importType, totalCount: 200000, failCount: 1 };
        const items = { pageIndex: 1, pageSize: 4000, total: 200000, records };
        page.applyTask({ ...task, items });
        assert.equal(page.selectedItemCount, 199999);
        assert.equal(page.isItemSelected(records[0]), false);
        page.setItemPageSelected(false);
        assert.equal(page.selectedItemCount, 196000);
        assert.equal(page.isItemSelected(records[3999]), false);
        let request;
        page.apiPost = async (url, body) => {
            if (url.endsWith('/queryItemPage')) return { ...items, pageIndex: 2, records: [{ id: 4001, chkRslt: '0' }] };
            request = body;
            return { ...task, passCount: 1, checkDone: true, chkRslt: '1', checkItems: [{ ...manual(), failReasons: [] }],
                items: { ...items, records: [{ id: 1, chkRslt: '1' }, { id: 2, chkRslt: '0' }] } };
        };
        await page.handlePageChange(2);
        assert.equal(page.isItemSelected(page.tableData[0]), true);
        await page.handlePageChange(1);
        assert.equal(page.isItemSelected(page.tableData[3999]), false);
        page.setItemPageSelected(true);
        assert.equal(page.selectedItemCount, 200000);
        assert.deepEqual(Array.from(page.itemSelectionIds), [1]);
        page.setAllItemsSelected(false);
        await page.handleCheck();
        assert.equal(request, undefined);
        page.setItemSelected(records[0], true);
        await page.handleCheck();
        assert.equal(request.itemSelectionMode, 'none');
        assert.deepEqual(Array.from(request.itemSelectionIds), [1]);
        assert.equal(page.selectedItemCount, 1);
        assert.equal(page.isItemSelected(page.tableData[1]), false);
        assert.equal(page.canSubmit, true);
        page.setItemSelected(page.tableData[1], true);
        assert.equal(page.canSubmit, false);
        page.setItemSelected(page.tableData[1], false);
        assert.equal(page.canSubmit, true);
    });
}

test('部分勾选校验先展示结果，切回明细才按原始顺序加载首屏', async () => {
    const page = harness();
    const task = { impId: 'SPARSE', importType: 'security', totalCount: 87639, passCount: 0, failCount: 0 };
    page.applyTask({ ...task, items: { records: [{ id: 4001 }], pageIndex: 2, pageSize: 4000, total: 87639 } });
    page.setAllItemsSelected(false);
    for (let id = 4001; id <= 4011; id++) page.setItemSelected({ id }, true);
    const calls = [];
    page.apiPost = async (url, body) => {
        calls.push(url.split('/').at(-1));
        if (url.endsWith('/checkImport')) {
            assert.equal(body.deferItemPage, true);
            assert.equal(body.itemSelectionMode, 'none');
            assert.equal(body.itemSelectionIds.length, 11);
            return { ...task, checkVersion: 'V1', checkDone: true, chkRslt: '1',
                passCount: 11, checkPassCount: 11, pendingCount: 87628 };
        }
        if (url.endsWith('/queryCheckPage')) return { total: 11, records: [] };
        assert.equal(body.pageIndex, 1);
        assert.equal(body.pageSize, 4000);
        return { total: 87639, records: [{ id: 1, chkRslt: '0' }] };
    };
    await page.handleCheck();
    assert.deepEqual(calls, ['checkImport', 'queryCheckPage']);
    assert.equal(page.tableData.length, 0);
    assert.equal(page.formatItemCount('pending'), '87628');
    assert.equal(page.selectedItemCount, 11);
    page.activeResultTab = 'import';
    await page.$options.watch.activeResultTab.call(page, 'import');
    assert.equal(page.tableData[0].id, 1);
    assert.equal(page.isItemSelected(page.tableData[0]), false);
    await page.$options.watch.activeResultTab.call(page, 'import');
    assert.deepEqual(calls, ['checkImport', 'queryCheckPage', 'queryItemPage']);
});

test('担保债与 ABS 债独立缓存，重叠行共用勾选，修改评级主体仍保留范围', async () => {
    const page = harness();
    const task = { impId: 'BONDS', importType: 'security', totalCount: 10, passCount: 6, checkDone: true, checkVersion: 'V1' };
    const row = { id: 7, guarantFlag: 1, absFlag: 1, chkRslt: '1' };
    const items = { records: [row], total: 1 };
    page.applyTask(task);
    const calls = [];
    page.apiPost = async (url, body) => {
        calls.push(body.bondType);
        if (url.endsWith('/editRatingCompany')) return { ...task, checkDone: false, passCount: 0,
            items: { ...items, records: [{ ...row, chkRslt: '0', selectionStatus: '1' }] } };
        return items;
    };
    page.bondType = 'guaranteed';
    await page.onFilterChange();
    page.setItemSelected(page.tableData[0], false);
    page.bondType = 'abs';
    await page.onFilterChange();
    assert.equal(page.isItemSelected(page.tableData[0]), false);
    page.bondType = 'guaranteed';
    await page.onFilterChange();
    assert.deepEqual(calls, ['guaranteed', 'abs']);
    page.tableData[0].selectedGuarantorCode = 'G';
    await page.handleRelatedCompanyChange(page.tableData[0]);
    assert.equal(calls.at(-1), 'guaranteed');
    assert.equal(page.selectedItemCount, 5);
    assert.equal(page.isItemSelected(page.tableData[0]), false);
});

test('校验结果支持全选和取消全选，明细分页保留勾选，重新校验恢复全选', async () => {
    const page = harness();
    const checkTable = html.slice(html.indexOf('class="table-wrap table-wrap-check"'));
    assert.match(checkTable, /@change="setAllCheckItemsSelected"[\s\S]*@change="setCheckItemSelected\(row, \$event\)"[\s\S]*<el-table-column label="序号"/);
    const row = { ...manual(), failReasons: [] };
    const task = { impId: 'EXCEL_SELECT_ALL', saveRslt: '0', totalCount: 1, passCount: 1, checkDone: true, chkRslt: '1', checkItems: [row] };
    page.applyTask(task);
    page.setAllCheckItemsSelected(false);
    assert.equal(page.canSubmit, false);
    assert.equal(page.submitDisabledTip, '请先勾选要提交的调库项');
    page.apiPost = async url => {
        assert.doesNotMatch(url, /submitImport$/);
        return url.endsWith('queryItemPage') ? { records: [], total: 1 } : task;
    };
    await page.confirmFlowSelection();
    await page.loadItemPage();
    assert.equal(page.selectedCheckCount, 0);
    page.setAllCheckItemsSelected(true);
    assert.equal(page.canSubmit, true);
    page.setAllCheckItemsSelected(false);
    await page.handleCheck();
    assert.equal(page.allCheckItemsSelected, true);
});

test('导入默认选主体，池树只筛选，清空按表格勾选提交', async () => {
    const page = harness();
    assert.equal(page.form.importType, 'company');
    assert.match(html, /<el-radio label="company">主体<\/el-radio>/);
    assert.match(html, /<el-radio label="out">调出<\/el-radio>/);
    assert.doesNotMatch(html, /form\.clearTarget/);
    page.clearPoolRows = [{ id: 16 }, { id: 17 }, { id: 23 }];
    page.clearPoolTreeNodes = { 16: { parentId: 3 }, 17: { parentId: 4 }, 23: { parentId: 3 } };
    page.clearPoolFilterIds = [3];
    assert.deepEqual(Array.from(page.filteredClearPools, row => row.id), [16, 23]);
    page.clearPoolSelection = [{ id: 23 }];
    let request;
    page.apiPost = async (url, body) => {
        request = { url, body };
        return [100];
    };
    let confirm;
    page.$confirm = (message, title, options) => {
        assert.match(message, /已勾选的 1 个投资池/);
        assert.equal(title, '确认清空目标池');
        assert.equal(options.type, 'warning');
        return new Promise(resolve => { confirm = resolve; });
    };
    const pending = page.submitClearPools();
    assert.equal(request, undefined);
    confirm();
    await pending;
    assert.equal(request.url, '/api/v1/securityPoolExcelImport/clearPools');
    assert.deepEqual(Array.from(request.body.poolIds), [23]);
    assert.equal(page.impId, '');
});

test('取消或关闭清空确认时不提交并保留勾选', async () => {
    const page = harness();
    page.clearPoolDialogVisible = true;
    const selected = [{ id: 23 }, { id: 24 }];
    page.clearPoolSelection = selected;
    let calls = 0;
    page.apiPost = async () => { calls++; };
    for (const action of ['cancel', 'close']) {
        page.$confirm = () => Promise.reject(action);
        await page.submitClearPools();
    }
    assert.equal(calls, 0);
    assert.equal(page.clearPoolDialogVisible, true);
    assert.equal(page.clearPoolSelection, selected);
    assert.equal(page.clearPoolSubmitting, false);
});

test('清空弹窗用池树全称，查询和重置刷新分页，翻页保留勾选', async () => {
    const page = harness();
    const fullName = '转债产品库/兴业国企改革可转债库';
    const sequence = html.match(/type="selection" reserve-selection[^>]*><\/el-table-column>\s*<el-table-column label="序号"[^>]*>\s*<template[^>]*>\{\{([^}]+)\}\}/);
    assert.ok(sequence);
    const rowNumber = $index => vm.runInNewContext(sequence[1], { clearPoolPagination: page.clearPoolPagination, $index });
    page.$refs = {
        clearPoolTree: { setCheckedKeys() {}, filter() {} },
        clearPoolTable: { clearSelection() {} }
    };
    const rows = Array.from({ length: 12 }, (_, index) => ({ id: index + 2, poolName: '子池' + (index + 1) }));
    page.apiPost = async url => {
        if (url.endsWith('/queryClearPoolList')) return rows;
        if (url.endsWith('/queryPoolTreeList')) return [
            { id: 1, poolName: '转债产品库', poolFullName: '转债产品库' },
            { id: 2, parentId: 1, poolName: '兴业国企改革可转债库', poolFullName: fullName }
        ];
        assert.fail(url);
    };

    await page.openClearPoolDialog();
    assert.equal(page.pagedClearPools.length, 10);
    assert.equal(page.pagedClearPools[0].poolFullName, fullName);
    assert.equal(rowNumber(0), 1);
    page.clearPoolSelection = [page.pagedClearPools[0]];
    page.clearPoolPagination.pageIndex = 2;
    assert.deepEqual(Array.from(page.pagedClearPools, row => row.id), [12, 13]);
    assert.equal(rowNumber(0), 11);
    page.clearPoolSelection.push(page.pagedClearPools[0]);

    page.updateClearPoolFilter(null, { checkedKeys: [1] });
    assert.equal(page.filteredClearPools.length, 12);
    page.searchClearPools();
    assert.equal(page.clearPoolPagination.pageIndex, 1);
    assert.deepEqual(Array.from(page.pagedClearPools, row => row.id), [2]);

    page.resetClearPoolSearch();
    assert.equal(page.filteredClearPools.length, 12);
    page.handleClearPoolSizeChange(20);
    assert.equal(page.pagedClearPools.length, 12);
    assert.deepEqual(Array.from(page.clearPoolSelection, row => row.id), [2, 12]);
});

test('可调整行展示调整提示，主体冲突等不可调整行展示未通过', () => {
    assert.match(html, /v-if="row\.failReasons && row\.failReasons\.length"/);
    assert.doesNotMatch(html, /v-if="!row\.canAdjust && row\.failReasons/);
    assert.match(html, /row\.canAdjust \? '调整提示' : '未通过'/);
    assert.match(html, /row\.canAdjust \? '可调整' : '不可调整'/);
});

test('主体冲突留在调整说明中，并从可提交集合排除', () => {
    const page = harness();
    const conflict = { ...manual(), canAdjust: false, flowOptions: [], failReasons: [
        'ABS[108008901.IB]已被在库或在途主体[C10008]占用，不能以主体[C10010]进入其他库'
    ] };
    page.applyTask({ impId: 'EXCEL_ABS_CONFLICT', saveRslt: '0', chkRslt: '2', checkDone: true,
        checkItems: [conflict], checkPassCount: 0, checkFailCount: 1 });
    assert.equal(page.selectedCheckCount, 0);
    assert.equal(page.canSubmit, false);
    assert.match(page.checkItems[0].failReasons[0], /C10008.*C10010/);
});
