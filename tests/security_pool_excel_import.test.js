// 无需安装依赖：node --test tests/security_pool_excel_import.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../pages/security_pool_excel_import.html'), 'utf8');

test('导入三处默认每页五条，校验查询和流转弹窗使用各自的分页参数', async () => {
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
        assert.match(contents, /<el-radio-button label="tips">有调整提示<\/el-radio-button>/);
        assert.match(contents, /:empty-text="task\.checkDone \? '暂无符合条件的校验结果'/);
        const forms = Array.from(contents.matchAll(/<el-form\b[^>]*class="check-search(?: flow-check-search)?"[^>]*>[\s\S]*?<\/el-form>/g));
        assert.equal(forms.length, 2);
        for (const [form] of forms) {
            const controls = form.match(/<el-(?:button|input)\b[^>]*>/g);
            assert.equal(controls.length, 5);
            assert.ok(controls.every(control => control.includes('size="small"')));
            assert.ok(controls.filter(control => control.startsWith('<el-input'))
                .every(control => control.includes('v-model.trim=')));
        }
        assert.match(contents, /class="flow-target-pool">\{\{ row\.(?:targetPoolName|poolName) \}\}/);
        assert.doesNotMatch(contents, /含手工 \/ 联动 \/ 互斥/);
    }
    assert.equal(page.pagination.pageSize, 5);
    assert.equal(page.checkPage.pageSize, 5);
    assert.equal(page.flowPage.pageSize, 5);
    assert.equal(Math.max(...page.importPageSizes), 4000);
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
    await page.handleFlowSizeChange(10);
    assert.equal(requests[2].flowConfirmation, true);
    assert.equal(requests[2].pageIndex, 1);
    assert.equal(requests[2].pageSize, 10);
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

    page.handleSizeChange(4000);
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
    await page.loadItemPage();
    assert.equal(calls.filter(call => call.url.endsWith('/queryTask')).length, 0);
    await page.openSubmitDialog();
    assert.equal(page.dialogManualItems[0].flowKey, 'bond:normal');
    await page.confirmFlowSelection();
    const submitted = calls.find(call => call.url.endsWith('/submitImport')).body;
    assert.equal(submitted.checkVersion, 'V1');
    assert.equal(submitted.selectAllResults, true);
    assert.deepEqual(Array.from(submitted.selectionResultIds), ['102']);
    assert.equal(submitted.flowChoices[0].resultId, '101');
    assert.equal(submitted.flowChoices[0].flowId, 108);
    assert.equal(submitted.checkItems, undefined);
});

// 执行页面真实归一化、筛选和提交方法，接口仅在内存中截获
function harness() {
    let options;
    const window = {
        location: { search: '', hash: '' },
        RrsAuth: { getCurrentUser: () => ({ userId: '1', userName: '测试用户' }) }
    };
    const context = vm.createContext({ Vue: function(config) { options = config; }, window, URLSearchParams });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/excel-import-check-pagination.js'), 'utf8'), context);
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
        if (match[1].trim()) vm.runInContext(match[1], context);
    }
    const mixin = options.mixins[0];
    const page = { ...mixin.data(), ...options.data(), $options: options, $nextTick() {}, $set(object, key, value) { object[key] = value; } };
    let tableData = page.tableData;
    Object.defineProperty(page, 'tableData', {
        get() { return tableData; },
        set(value) {
            tableData = value;
            options.watch.tableData.call(page);
        }
    });
    Object.entries({ ...mixin.methods, ...options.methods }).forEach(([key, method]) => { page[key] = method.bind(page); });
    Object.entries({ ...mixin.computed, ...options.computed }).forEach(([key, method]) => {
        Object.defineProperty(page, key, { get: method.bind(page) });
    });
    page.$message = { success() {}, warning(message) { assert.fail(message); } };
    return page;
}

test('下载区随导入类型提示单独顶级池的填法', () => {
    const page = harness();
    assert.equal(page.isCompanyImport, true);
    page.form.importType = 'security';
    assert.equal(page.isCompanyImport, false);
    const guide = html.match(/<el-alert class="pool-template-guide"[^>]*>([\s\S]*?)<\/el-alert>\s*<el-upload/)[1];
    assert.match(guide, /父池名称填直接上一级，子池名称填目标池/);
    assert.match(guide, /<template v-if="isCompanyImport">\s*<br><strong>目标池没有上级<\/strong>：<strong class="pool-template-rule">父池名称留空，子池名称填目标池<\/strong>/);
    assert.match(guide, /<template v-else>\s*<br><strong>目标池没有上级<\/strong>：<strong class="pool-template-rule">父池名称和子池名称都填写目标池名称<\/strong>/);
});

test('上传回填明细后，在下一次渲染同步固定列', () => {
    const page = harness();
    const pendingLayouts = [];
    let layoutCount = 0;
    page.$nextTick = callback => pendingLayouts.push(callback);
    page.$refs = { importTable: { doLayout() { layoutCount++; } } };

    page.applyTask({ impId: 'EXCEL_LAYOUT', importType: 'security', items: {
        records: [{ guarantFlag: 1 }, { absFlag: 1 }], total: 2
    } });

    assert.equal(page.tableData.length, 2);
    assert.equal(pendingLayouts.length, 1);
    assert.equal(layoutCount, 0);
    pendingLayouts[0]();
    assert.equal(layoutCount, 1);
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

test('校验结果支持全选和取消全选，明细分页保留勾选，重新校验恢复全选', async () => {
    const page = harness();
    const checkTable = html.slice(html.indexOf('class="table-wrap table-wrap-check"'));
    assert.match(checkTable, /@change="setAllCheckItemsSelected"[\s\S]*@change="setCheckItemSelected\(row, \$event\)"[\s\S]*<el-table-column label="序号"/);
    const row = { ...manual(), failReasons: [] };
    const task = { impId: 'EXCEL_SELECT_ALL', saveRslt: '0', checkDone: true, chkRslt: '1', checkItems: [row] };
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
