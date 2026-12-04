// 无需安装依赖：node --test tests/fund_pool_excel_import.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'pages/fund_pool_excel_import.html'), 'utf8');

// 以页面实际 Vue 方法执行行为，接口由测试替身返回。
function harness(userId = '1') {
    let options;
    function Vue(config) { options = config; }
    const context = vm.createContext({ Vue, FormData, Blob, Uint8Array, atob, URL, window: { RrsAuth: { getCurrentUser: () => ({ userId, userName: '测试用户' }) } }, moment: () => ({ format: () => '2026-10-06' }) });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/excel-import-check-pagination.js'), 'utf8'), context);
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) if (match[1].trim()) vm.runInContext(match[1], context);
    const messages = [];
    const mixin = options.mixins[0];
    const page = { ...mixin.data(), ...options.data(), $options: options, $set: (object, key, value) => { object[key] = value; }, $message: Object.fromEntries(['success', 'warning', 'error'].map(type => [type, text => messages.push({ type, text })])) };
    Object.entries({ ...mixin.methods, ...options.methods }).forEach(([key, method]) => { page[key] = method.bind(page); });
    Object.entries({ ...mixin.computed, ...options.computed }).forEach(([key, getter]) => { Object.defineProperty(page, key, { get: () => getter.call(page) }); });
    return { page, messages };
}

// 默认一般流程及独立来源行。
function item(overrides = {}) {
    return { fundCode: '000001.OF', fundShortName: '测试基金', sourceItemId: 10, rowNo: 2, targetPoolId: 1, poolName: '基金库/一级库', adjustDirection: 'in', itemTag: 'manual', adjustGroupKey: 'source-10', canAdjust: true, fundScore: 0, fundInvestmentType: 'stock', needRiskLeaderApproval: 0, flowOptions: [{ flowId: 7, flowKey: 'fund-general', flowType: 'normalInbound', flowName: '基金一般流程', selectable: true, recommended: true }], ...overrides };
}

// 应用已校验批次。
function checked(page, rows = [item()]) {
    page.applyTask({ impId: 'FUND_IMPORT_TEST', checkDone: true, saveRslt: '0', chkRslt: '1', checkItems: rows });
}

test('七列只读预览、两种主项流程和菜单文档入口完整', () => {
    const { page } = harness();
    assert.equal(page.templateColumns.length, 7);
    const guide = html.match(/<el-alert class="pool-template-guide"[^>]*>([\s\S]*?)<\/el-alert>\s*<el-upload/)[1];
    assert.match(guide, /请选择启用的末级池（下面没有启用的子池）/);
    assert.match(guide, /<br><strong>目标池有上级<\/strong>：父池名称填直接上一级，子池名称填目标池.*「兴易多策略1号 \/ 兴易多策略1号基础基金库」/);
    assert.match(guide, /<br><strong>目标池没有上级<\/strong>：<strong class="pool-template-rule">父池名称和子池名称都填写目标池名称<\/strong>/);
    assert.match(html, /prop="fundScoreRaw"/);
    assert.equal((html.match(/label="Excel行号" prop="rowNo"/g) || []).length, 2);
    assert.match(html, /investmentTypeLabel\(row.fundInvestmentTypeRaw\)/);
    assert.match(html, /riskLeaderLabel\(row.needRiskLeaderApprovalRaw\)/);
    assert.doesNotMatch(html, /v-model(?:\.trim)?="row\.(fundScore|fundInvestmentType|needRiskLeaderApproval)/);
    assert.doesNotMatch(html, /选择报告|上传附件/);
    const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.match(index, /page: 'pages\/fund_pool_excel_import.html'/);
    assert.match(index, /page: 'docs\/fund-pool-excel-import.html'/);
    assert.match(fs.readFileSync(path.join(root, 'docs/module-tables-index.html'), 'utf8'), /href="fund-pool-excel-import.html"/);
});

test('数字零、否值和非法投资类型原值均不丢失', () => {
    const { page } = harness();
    assert.equal(page.hasValue(0), true); assert.equal(page.riskLeaderLabel(0), '否');
    assert.equal(page.investmentTypeLabel('stock'), '股票型');
    assert.equal(page.investmentTypeLabel('illegal_type'), 'illegal_type');
    assert.equal(page.riskLeaderLabel('2'), '2'); assert.equal(page.hasValue(null), false);
    page.form.direction = 'out'; assert.equal(page.validateImportParameters(), '');
    page.form.direction = ''; assert.equal(page.validateImportParameters(), '请选择调整方向');
});

test('新上传只传导入参数并锁定参数，已提交批次不上传', async () => {
    const { page } = harness(); const requests = [];
    Object.assign(page.form, { direction: 'out', allowLinkMutex: false });
    page.apiPost = async (url, body) => { requests.push({ url, body }); return { impId: 'I1', saveRslt: '0', items: { records: [], total: 0 } }; };
    await page.processSelectedFile(new File(['xls'], '基金.xlsx'));
    assert.equal(requests.length, 1); assert.match(requests[0].url, /fundPoolExcelImport\/uploadExcel$/);
    const body = JSON.parse(await requests[0].body.get('request').text());
    assert.equal(body.direction, 'out'); assert.equal(body.allowLinkMutex, false);
    assert.equal(Object.hasOwn(body, 'clearTarget'), false);
    assert.equal(Object.hasOwn(body, 'clearFundScore'), false);
    assert.equal(Object.hasOwn(body, 'clearFundInvestmentType'), false);
    assert.equal(Object.hasOwn(body, 'clearNeedRiskLeaderApproval'), false);
    assert.doesNotMatch(html, /首先清空目标池/);
    assert.match(html, /@click="openClearPoolDialog">清空目标池/);
    assert.equal(requests[0].body.get('originalFileNameListJson'), '["基金.xlsx"]');
    assert.equal(page.parametersLocked, true); assert.equal(page.loading, false);
    page.task.saveRslt = '1'; await page.processSelectedFile(new File(['new'], 'new.xlsx'));
    assert.equal(requests.length, 1);
});

test('非法文件不取消旧批次；取消失败保留结果并释放 loading', async () => {
    const { page } = harness(); checked(page); const previous = page.checkItems;
    let requests = 0; page.apiPost = async () => { requests++; throw new Error('取消失败'); };
    await page.processSelectedFile(new File(['x'], 'wrong.txt'));
    await page.processSelectedFile({ name: 'large.xlsx', size: 6 * 1024 * 1024 });
    assert.equal(requests, 0); assert.equal(page.impId, 'FUND_IMPORT_TEST');
    await page.processSelectedFile(new File(['xls'], 'new.xlsx'));
    assert.equal(requests, 1); assert.equal(page.checkItems, previous); assert.equal(page.loading, false);
    await page.handleReset(); assert.equal(page.impId, 'FUND_IMPORT_TEST'); assert.equal(page.parametersLocked, true);
});

test('同基金来源行独立，失败主项阻止自身附属项提交', () => {
    const { page } = harness();
    checked(page, [item({ canAdjust: false }), item({ itemTag: 'linkage', targetPoolId: 2, flowOptions: [] }), item({ sourceItemId: 20, adjustGroupKey: 'source-20', targetPoolId: 3 })]);
    assert.equal(page.validCheckItems.length, 1); assert.equal(page.validCheckItems[0].sourceItemId, 20);
    assert.equal(page.canSubmit, true);
    const passed = page.validCheckItems[0]; const identity = [passed.fundCode, passed.targetPoolId, passed.adjustDirection, passed.sourceItemId].join('|');
    passed.selectedFlowOptionKey = 'forged'; page.handleRowFlowChange(passed);
    assert.equal(page.canSubmit, false); assert.equal(page.flowDialogVisible, false);
    assert.equal([passed.fundCode, passed.targetPoolId, passed.adjustDirection, passed.sourceItemId].join('|'), identity);
});

test('清空与手工项都要求可选流程，不允许孤立联动项提交', () => {
    const { page } = harness();
    checked(page, [item(), item({ sourceItemId: 30, itemTag: 'clear', targetPoolId: 5, adjustDirection: 'out', flowOptions: [{ flowId: 8, flowKey: 'out', flowType: 'normalOutbound', selectable: false }] })]);
    assert.equal(page.validManualCheckItems.length, 2); assert.equal(page.canSubmit, false);
    page.openSubmitDialog(); assert.equal(page.flowDialogVisible, false);
    checked(page, [item({ itemTag: 'linkage' })]); assert.equal(page.canSubmit, false);
    checked(page); page.openSubmitDialog(); assert.equal(page.flowDialogVisible, true);
});

test('独立清空仅提交表格所选池，取消后保留选中项', async () => {
    const { page } = harness();
    const calls = [];
    page.apiPost = async (url, body) => { calls.push({ url, body }); return [101] };
    page.clearPoolDialogVisible = true;
    page.clearPoolSearchIds = [34];
    page.clearPoolSelection = [{ id: 12, memberCount: 3 }];
    page.standaloneClearFund = { score: '7.5', investmentType: 'stock', leaderApproval: 0 };
    page.$confirm = async () => { throw new Error('cancel') };
    await page.submitClearPools();
    assert.equal(calls.length, 0);
    assert.equal(page.clearPoolSelection.length, 1);
    assert.equal(page.clearPoolDialogVisible, true);
    page.$confirm = async (message) => { assert.match(message, /在池成员 3 条/) };
    await page.submitClearPools();
    assert.deepEqual([...calls[0].body.poolIds], [12]);
    assert.equal(calls[0].url, '/api/v1/fundPoolExcelImport/clearPools');
    assert.equal(calls[0].body.clearNeedRiskLeaderApproval, 0);
    assert.equal(page.clearPoolDialogVisible, false);
});

test('整批可调整且有提示时显示警告，提示项仍默认勾选', async () => {
    const { page, messages } = harness();
    checked(page);
    const warning = '市场不在投资池允许范围内';
    page.apiPost = async () => ({
        impId: page.impId, checkDone: true, chkRslt: '1', saveRslt: '0',
        hasAdjustTips: true, chkDscr: '全部可调整，存在调整提示',
        checkItems: [item({ warnings: [warning] })]
    });

    await page.handleCheck();

    assert.deepEqual(messages, [{ type: 'warning', text: '全部可调整，存在调整提示' }]);
    assert.equal(page.canSubmit, true);
    assert.equal(page.checkItems[0].adjustmentHints[0], warning);
});

test('重新校验失败清除旧快照，不能继续提交', async () => {
    const { page } = harness(); checked(page);
    page.apiPost = async () => { throw new Error('校验失败'); };
    await page.handleCheck();
    assert.equal(page.checkItems.length, 0); assert.equal(page.task.checkDone, false); assert.equal(page.canSubmit, false); assert.equal(page.checking, false);
});

test('分页查询保留明细页，刷新摘要不覆盖流程选择', async () => {
    const { page } = harness();
    const rows = [item({ flowOptions: [...item().flowOptions, { flowId: 8, flowKey: 'other', flowType: 'normalInbound', selectable: true }] })];
    checked(page, rows); page.checkItems[0].selectedFlowOptionKey = '0_1'; page.handleRowFlowChange(page.checkItems[0]);
    page.pagination.pageIndex = 2; page.filterChkRslt = '2'; page.keyword = '000001';
    const calls = [];
    page.apiPost = async (url, body) => { calls.push({ url, body }); return url.endsWith('queryItemPage') ? { records: [{ rowNo: 22 }], total: 50 } : { impId: 'FUND_IMPORT_TEST', checkItems: rows, items: { records: [{ rowNo: 2 }], total: 50, pageIndex: 1 } }; };
    await page.loadItemPage();
    assert.equal(calls[0].body.pageIndex, 2); assert.equal(calls[0].body.chkRslt, '2'); assert.equal(calls[0].body.keyword, '000001');
    assert.equal(page.tableData[0].rowNo, 22); assert.equal(page.pagination.pageIndex, 2); assert.equal(page.checkItems[0].selectedFlowKey, 'other');
});

test('仅回传快照流程，提交状态防重且反馈申请数量和管理员批次', async () => {
    const { page, messages } = harness(); checked(page); const requests = [];
    page.apiPost = async (url, body) => { requests.push({ url, body }); return { impId: 'FUND_IMPORT_TEST', saveRslt: '1', logIds: [101, 102], adjustBatchNoList: ['FUND202610060001'] }; };
    await page.confirmFlowSelection();
    const submitted = requests[0].body.checkItems[0];
    assert.equal(submitted.selectedFlowId, 7); assert.equal(submitted.selectedFlowKey, 'fund-general'); assert.equal(submitted.selectedFlowType, 'normalInbound');
    assert.equal(submitted.fundScore, 0); assert.equal(submitted.fundCode, '000001.OF'); assert.equal(submitted.adjustDirection, 'in');
    assert.equal('selectedFlowOptionKey' in submitted, false); assert.equal('flowOptions' in submitted, false);
    assert.equal(page.isSubmitted, true); assert.equal(page.canSubmit, false); assert.equal(page.isUploadDisabled, true); assert.equal(page.submitting, false);
    assert.match(messages.at(-1).text, /申请已提交，共 2 条.*FUND202610060001/);
    assert.doesNotMatch(messages.at(-1).text, /入池成功/);
    await page.confirmFlowSelection(); await page.handleCheck(); assert.equal(requests.length, 1);
});

test('成功清空解锁参数；已提交批次仅清空页面不调用取消', async () => {
    const { page } = harness(); checked(page); const calls = [];
    page.apiPost = async url => { calls.push(url); };
    await page.handleReset(); assert.equal(calls.length, 1); assert.match(calls[0], /cancelImport$/); assert.equal(page.parametersLocked, false); assert.equal(page.checkItems.length, 0);
    checked(page); page.task.saveRslt = '1'; await page.handleReset(); assert.equal(calls.length, 1); assert.equal(page.impId, '');
});

test('分页勾选保留跨页范围，提交只发送实际范围', async () => {
    const { page } = harness()
    page.applyTask({ impId: 'I1', checkDone: true, saveRslt: '0', checkVersion: 'V1', checkPassCount: 3, checkPrimaryCount: 3 })
    const first = item({ checkResultId: '11' })
    const second = item({ checkResultId: '12', sourceItemId: 20 })
    const failed = item({ checkResultId: '13', canAdjust: false })
    page.checkItems = page.normalizeCheckItems([first, failed])
    assert.equal(page.allCheckItemsSelected, true)
    page.setPagedCheckSelected('11', false)
    assert.equal(page.selectedCheckCount, 2)
    assert.equal(page.allCheckItemsSelected, false)
    page.setAllCheckItemsSelected(false)
    assert.equal(page.canSubmit, false)
    page.setPagedPageSelected(true)
    page.checkItems = page.normalizeCheckItems([second])
    page.setPagedPageSelected(true)
    const requests = []
    page.apiPost = async (url, body) => {
        requests.push({ url, body })
        if (url.endsWith('/queryCheckPage')) return { records: [second], total: 2 }
        return { checkVersion: 'V1', saveRslt: '1', logIds: [1, 2] }
    }

    await page.openSubmitDialog()
    assert.equal(requests[0].body.flowConfirmation, true)
    assert.equal(requests[0].body.selectAllResults, false)
    assert.deepEqual(Array.from(requests[0].body.selectionResultIds), ['11', '12'])
    await page.confirmFlowSelection()
    assert.match(requests[1].url, /submitImport$/)
    assert.equal(requests[1].body.checkVersion, 'V1')
    assert.equal(requests[1].body.selectAllResults, false)
    assert.deepEqual(Array.from(requests[1].body.selectionResultIds), ['11', '12'])
})

test('有调整提示的配套项仍可勾选，确认弹窗显示默认流程', async () => {
    assert.match(html, /label="tips">有调整提示/)
    assert.match(html, /!row\.canAdjust && row\.failReasons/)
    assert.match(html, /沿用默认流程 {{ row\.sourceDefaultFlowName }}/)
    const { page } = harness()
    page.applyTask({ impId: 'I1', checkDone: true, saveRslt: '0', checkVersion: 'V1', checkPassCount: 2, checkPrimaryCount: 1 })
    const companion = item({ checkResultId: '12', itemTag: 'linkage', flowOptions: [],
        warnings: ['命中弹性限制池'], failReasons: ['另一个提示'], sourceDefaultFlowName: '来源默认流程' })
    const blocked = item({ checkResultId: '13', canAdjust: false, failReasons: ['已在目标池'] })
    page.checkItems = page.normalizeCheckItems([companion, blocked])
    assert.deepEqual(Array.from(page.checkItems[0].adjustmentHints), ['另一个提示', '命中弹性限制池'])
    assert.equal(page.checkItems[1].adjustmentHints.length, 0)
    page.setAllCheckItemsSelected(false)
    page.setPagedPageSelected(true)
    assert.equal(page.selectedCheckCount, 1)
    const requests = []
    page.apiPost = async (url, body) => {
        requests.push({ url, body })
        if (url.endsWith('/queryCheckPage')) return { records: [companion], total: 1 }
        throw '模拟复核失败'
    }

    await page.openSubmitDialog()
    assert.equal(page.dialogManualItems.length, 0)
    assert.equal(page.dialogCompanionItems[0].sourceDefaultFlowName, '来源默认流程')
    await page.confirmFlowSelection()
    assert.deepEqual(Array.from(requests[1].body.selectionResultIds), ['12'])
    assert.equal(page.flowDialogVisible, true)
    assert.equal(page.selectedCheckCount, 1)
})

test('批量候选显示对应方向并保留一般流程供改选', () => {
    const { page } = harness()
    const row = item()
    const normal = { ...row.flowOptions[0], recommended: false }
    const batch = { ...normal, flowType: 'batchInbound', flowName: '批量入库审批', recommended: true }
    const [checked] = page.normalizeCheckItems([{ ...row, flowOptions: [batch, normal] }])
    assert.equal(page.flowTypeLabel('normalInbound'), '标准调入')
    assert.equal(page.flowTypeLabel('normalOutbound'), '标准调出')
    assert.equal(page.flowTypeLabel('batchInbound'), '批量调入')
    assert.equal(page.flowTypeLabel('batchOutbound'), '批量调出')
    assert.equal(page.flowTypeClass('batchOutbound'), 'batch')
    assert.equal(page.selectedRowFlowOption(checked).flowType, 'batchInbound')
    checked.selectedFlowOptionKey = checked.flowOptions[1].optionKey
    page.handleRowFlowChange(checked)
    assert.equal(checked.selectedFlowType, 'normalInbound')
})
