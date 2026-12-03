// 无需安装依赖：node --test tests/crmw_related_adjust.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 执行页面真实校验映射与提交方法，替代后端和不相关的界面刷新。
function harness(name) {
    let options;
    const window = { RrsAuth: { getCurrentUser: () => ({ userId: '1', userName: '测试用户' }) } };
    const context = vm.createContext({ window, Vue: function(config) { options = config; },
        URLSearchParams, moment: () => ({ format: () => '' }) });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/security_master_diff.js'), 'utf8'), context);
    const html = fs.readFileSync(path.join(__dirname, '../pages', name + '.html'), 'utf8');
    for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
        if (script[1].trim()) vm.runInContext(script[1], context);
    }
    const page = { ...options.data(), $refs: {}, $nextTick: fn => fn(),
        $message: { error: message => assert.fail(message), warning: message => assert.fail(message), success() {} } };
    Object.entries(options.methods).forEach(([key, method]) => { page[key] = method.bind(page); });
    Object.entries(options.computed).forEach(([key, getter]) => {
        if (typeof getter === 'function') Object.defineProperty(page, key, { get: getter.bind(page), configurable: true });
    });
    page.bondDetail = { windCode: 'A.IB', shortName: '主标的', securityType: 'mtn', absFlag: 0 };
    page.crmwDetail = { windCode: 'C.IB', shortName: '凭证C', securityType: 'crmw' };
    page.selectedCrmw = page.crmwDetail;
    page.selectedInPools = [{ id: 18, poolName: 'CRMW库', poolType: 'crmw' }];
    page.selectedOutPools = [];
    for (const method of ['syncSelectedPoolsFromTables', 'saveIssuerFinancialChanges',
        'refreshAdjustReviewTableLayout', 'backToList']) page[method] = () => {};
    const results = ['A.IB', 'A.SH', 'A.SZ'].map((code, index) => ({
        securityCode: code, securityShortName: '标的' + code, securityType: 'mtn',
        crmwScode: 'C.IB', targetPoolId: 18, poolName: 'CRMW库', poolType: 'crmw',
        adjustMode: '调入', itemTag: index ? 'related' : 'manual',
        adjustGroupKey: 'GROUP', canAdjust: index !== 2, failReasons: index === 2 ? ['容量不足'] : [],
        flowOptions: index ? [] : [{ flowId: 1, flowKey: 'bond:in', flowName: '调入流程', selectable: true, recommended: true }]
    }));
    page.apiPost = async () => ({ items: results, flowOptions: [] });
    let submitted;
    page.submitAdjustMultipart = async (url, payload) => { submitted = payload; };
    return { page, html, getSubmitted: () => submitted };
}

test('CRMW 凭证列表按发行人查询，并在重置时清空条件', async () => {
    const { page, html } = harness('crmw_pool_adjust');
    const voucher = { windCode: 'C.IB', issuer: '示例发行人', innerIssuerRating: '2+' };
    const requests = [];
    const loadCrmwList = page.loadCrmwList;
    let pendingLoad;
    page.loadCrmwList = () => {
        pendingLoad = loadCrmwList();
    };
    page.apiPost = async (url, body) => {
        requests.push([url, { ...body }]);
        return { records: [voucher], total: 1 };
    };
    page.crmwSearchForm.issuer = '示例';
    page.crmwPagination.pageIndex = 3;

    page.handleCrmwSearch();
    await pendingLoad;

    assert.deepEqual(requests[0], ['/api/v1/crmwPoolAdjust/queryCrmwPage', {
        securityCode: '', securityShortName: '', issuer: '示例', pageIndex: 1, pageSize: 5
    }]);
    assert.equal(page.crmwTableData[0], voucher);
    assert.equal(page.crmwPagination.total, 1);
    assert.match(html, /v-model\.trim="crmwSearchForm\.issuer" placeholder="发行人"[^>]*@keyup\.enter\.native="handleCrmwSearch"/);
    const voucherTable = html.match(/<el-table ref="crmwTable"[\s\S]*?<\/el-table>/)[0];
    assert.match(voucherTable, /prop="issuer" label="发行人"/);
    assert.match(voucherTable, /prop="innerIssuerRating" label="主体内评分"/);

    page.handleCrmwReset();
    await pendingLoad;

    assert.equal(page.crmwSearchForm.issuer, '');
    assert.deepEqual(requests[1], [requests[0][0], { ...requests[0][1], issuer: '' }]);
});

test('CRMW 调库、详情和审核页只读展示凭证自身的发行人和主体内评分', () => {
    for (const name of ['crmw_pool_adjust', 'crmw_pool_adjust_detail', 'crmw_pool_adjust_approve']) {
        const { html } = harness(name);
        const voucherDetails = html.match(/<!-- CRMW基本信息 -->[\s\S]*?<\/el-descriptions>/)[0];
        assert.match(voucherDetails, /v-model\.trim="crmwDetail\.issuer" size="small" disabled/);
        assert.match(voucherDetails, /label="主体内评分">\s*<el-input v-model\.trim="crmwDetail\.innerIssuerRating" size="small" disabled/);
    }
});

test('公司请求拒绝凭证详情时提示该异常，并用列表行回显', async () => {
    const { page } = harness('crmw_pool_adjust');
    const row = { windCode: 'dm001', shortName: '凭证一' };
    const failure = new Error('证券缺少市场映射：dm001');
    const notices = [];
    page.$message.error = notice => notices.push(notice);
    page.apiPost = async (url, body) => {
        assert.equal(url, '/api/v1/crmwPoolAdjust/queryCrmwDetail');
        assert.equal(body.securityCode, row.windCode);
        throw failure;
    };

    await page.handleCrmwSelect(row);

    assert.equal(page.crmwDetail, row);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].message, failure);
    assert.equal(notices[0].duration, 10000);
    assert.equal(notices[0].showClose, true);
});

test('本地 HTTP 200 业务失败经请求封装拒绝后，页面仍进入凭证回显分支', async () => {
    const { page } = harness('crmw_pool_adjust');
    const row = { windCode: 'dm001' };
    const message = '证券缺少市场映射：dm001';
    const Vue = { prototype: {} };
    const axios = { defaults: {}, post: async () => ({ status: 200, data: { success: false, message, data: null } }) };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/api.js'), 'utf8'), { Vue, axios, window: {} });
    const notices = [];
    page.apiPost = Vue.prototype.apiPost;
    page.$message.error = notice => notices.push(notice);

    await page.handleCrmwSelect(row);

    assert.equal(page.crmwDetail, row);
    assert.equal(notices.length, 2);
    assert.equal(notices[0].message, message);
    assert.equal(notices[1].message.message, message);
});

test('批量页初始化内的投资池查询拒绝时，提示一次并结束加载', async () => {
    const { page } = harness('batch_crmw_pool_adjust');
    const failure = new Error('投资池查询失败');
    const notices = [];
    page.$message.error = notice => notices.push(notice);
    page.refreshTableLayout = () => assert.fail('查询失败后不应刷新表格布局');
    page.apiPost = async url => {
        if (url === '/api/v1/common/queryPoolTreeList') return [];
        assert.equal(url, '/api/v1/batchCrmwPoolAdjust/queryPoolPage');
        throw failure;
    };

    await page.initPage();

    assert.equal(notices.length, 1);
    assert.equal(notices[0].message, failure);
    assert.equal(notices[0].duration, 10000);
    assert.equal(notices[0].showClose, true);
    assert.equal(page.loading, false);
});

for (const name of ['crmw_pool_adjust', 'crmw_pool_adjust_detail', 'crmw_pool_adjust_approve']) {
    test(name + ' 校验展示实际标的，提交保留可调关联码及原凭证', async () => {
        const { page, html, getSubmitted } = harness(name);
        await page.goToStep2();
        assert.deepEqual(Array.from(page.adjustReviewList, row => row.securityCode), ['A.IB', 'A.SH', 'A.SZ']);
        assert.equal(page.adjustReviewList[1].securityShortName, '标的A.SH');
        assert.equal(page.adjustReviewList[0].groupColorIndex, page.adjustReviewList[1].groupColorIndex);
        await page.submitAdjustLog();
        const payload = getSubmitted();
        assert.equal(payload.crmwScode, 'C.IB');
        assert.deepEqual(Array.from(payload.items, row => row.securityCode), ['A.IB', 'A.SH']);
        assert.equal(payload.items[1].securityType, 'mtn');
        assert.equal(payload.items[1].itemTag, 'related');
        assert.equal(payload.items[1].adjustGroupKey, payload.items[0].adjustGroupKey);
        assert.match(html, /row\.itemTag === 'related'/);
        if (page.getAdjustTypeLabel) assert.equal(page.getAdjustTypeLabel('related'), '关联调整');
    });
}

test('CRMW 批量调入和调出把不可调整项稳定放到末尾', async () => {
    const { page } = harness('batch_crmw_pool_adjust');
    page.currentPool = { id: 18, poolType: 'crmw' };
    page.selectedSecurityMap = { 'C.IB|A.IB': { crmwScode: 'C.IB', securityCode: 'A.IB' } };
    page.refreshTableLayout = () => {};
    const group = { adjustGroupKey: 'GROUP', crmwScode: 'C.IB', targetPoolId: 18 };
    for (const direction of ['in', 'out']) {
        page.direction = direction;
        const adjustMode = direction === 'in' ? '调入' : '调出';
        const flowType = direction === 'in' ? 'batchInbound' : 'batchOutbound';
        page.apiPost = async () => ({ items: [
            { ...group, securityCode: 'A.SZ', itemTag: 'related', adjustMode, canAdjust: false, failReasons: ['标的已摘牌'] },
            { ...group, securityCode: 'A.IB', itemTag: 'manual', adjustMode, canAdjust: true,
                flowOptions: [{ flowId: 1, flowType, selectable: true, recommended: true }] },
            { ...group, securityCode: 'B.IB', itemTag: 'manual', adjustGroupKey: 'OTHER', adjustMode,
                canAdjust: false, failReasons: ['存在在途流程'] },
            { ...group, securityCode: 'A.SH', itemTag: 'related', adjustMode, canAdjust: true }
        ] });

        await page.goToStep2();

        const [main, related, inactive, blocked] = page.adjustReviewList;
        assert.deepEqual(Array.from(page.adjustReviewList, row => row.securityCode), ['A.IB', 'A.SH', 'A.SZ', 'B.IB']);
        assert.equal(main.flowType, flowType);
        assert.equal(main.groupColorIndex, related.groupColorIndex);
        assert.equal(main.groupColorIndex, inactive.groupColorIndex);
        assert.equal(inactive.failReasons[0], '标的已摘牌');
        assert.equal(blocked.failReasons[0], '存在在途流程');
        assert.deepEqual(Array.from(page.selectedAdjustReviewList, row => row.securityCode), ['A.IB', 'A.SH']);
        page.setReviewRowSelected(related, false);
        page.setReviewRowSelected(inactive, true);
        assert.equal(page.allReviewRowsSelected, false);
        assert.equal(inactive.selected, false);
        page.setReviewRowSelected(related, true);
        assert.equal(page.allReviewRowsSelected, true);
    }
});
