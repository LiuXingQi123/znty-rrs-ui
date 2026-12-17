// 无需安装依赖：node --test tests/bond_features.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const pages = [
    ['security_pool_adjust', 'searchForm', 'loadList', 'handleReset'],
    ['crmw_pool_adjust', 'searchForm', 'loadList', 'handleReset'],
    ['forbidden_pool_adjust', 'absSearchForm', 'absLoadList', 'absHandleReset'],
    ['security_pool_query', 'searchForm', 'loadList', 'handleReset'],
    ['security_pool_adjust_history', 'searchForm', 'loadList', 'handleReset'],
    ['batch_security_pool_adjust', 'securitySearchForm', 'loadSecurityList', 'handleSecurityReset'],
    ['stock_security_batch_adjust', 'securitySearchForm', 'loadSecurityList', 'handleSecurityReset'],
    ['batch_crmw_pool_adjust', 'securitySearchForm', 'loadSecurityList', 'handleSecurityReset']
];

// 直接执行各页面脚本与查询方法，替代浏览器布局和后端响应
function harness(name) {
    const html = fs.readFileSync(path.join(__dirname, '../pages', name + '.html'), 'utf8');
    let options;
    const context = vm.createContext({
        Vue: function(config) { options = config; },
        window: { RrsAuth: { getCurrentUser: () => ({ userId: '1', userName: '测试用户' }) }, location: { search: '' } },
        URLSearchParams, moment: () => ({ format: () => '' })
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/security_master_diff.js'), 'utf8'), context);
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
        if (match[1].trim()) vm.runInContext(match[1], context, { filename: name });
    }
    const page = { ...options.data(), $refs: {}, $nextTick: () => {}, $message: { warning() {} } };
    Object.entries(options.methods).forEach(([key, method]) => { page[key] = method.bind(page); });
    page.currentPool = { id: 2 };
    page.direction = 'out';
    const requests = [];
    page.apiPost = async (url, body) => {
        requests.push({ url, body });
        return { records: [], total: 0 };
    };
    return { html, context, page, requests, computed: options.computed };
}

test('禁投池查询到期日列显示 maturityDate，空值留白', () => {
    const { html, context } = harness('forbidden_pool_query');
    const column = html.match(/<el-table-column prop="maturityDate" label="到期日"[^>]*>([\s\S]*?)<\/el-table-column>/);
    assert.ok(column);
    const expression = column[1].match(/\{\{\s*(.*?)\s*\}\}/)[1];
    context.row = { maturityDate: '20310101', delistDate: '20290318' };
    assert.equal(vm.runInContext(expression, context), '20310101');
    context.row.maturityDate = null;
    assert.equal(vm.runInContext(expression, context), '');
});

for (const [name, form, load, reset] of pages) {
    test(name + ' 标准信用债、回售、赎回选项传递、与已有特征组合及重置', async () => {
        const { page, requests } = harness(name);
        const option = page.bondYesFlagOptions.find(item => item.value === 'stdCredit');
        assert.equal(option.label, '是否标准信用债');
        assert.equal(page.bondYesFlagOptions.find(item => item.value === 'repurchase').label, '是否回售');
        assert.equal(page.bondYesFlagOptions.find(item => item.value === 'redemption').label, '是否赎回');
        page[form].bondYesFlags = ['stdCredit', 'guarant', 'repurchase', 'redemption'];
        await page[load]();
        assert.ok(requests.length > 0);
        assert.deepEqual(Array.from(requests[0].body.bondYesFlags), ['stdCredit', 'guarant', 'repurchase', 'redemption']);
        requests.length = 0;
        page[reset]();
        assert.equal(page[form].bondYesFlags.length, 0);
        assert.ok(requests.length > 0);
        assert.ok(requests[0].body.bondYesFlags == null || requests[0].body.bondYesFlags.length === 0);
    });

    test(name + ' 标准信用债、回售、赎回列与含权标识使用相同布尔转换及展示规则', () => {
        const { html, context, page } = harness(name);
        const column = html.match(/<el-table-column label="是否标准信用债"[\s\S]*?<\/el-table-column>/);
        assert.ok(column);
        const repurchaseColumn = html.match(/<el-table-column label="是否回售"[\s\S]*?<\/el-table-column>/);
        assert.ok(repurchaseColumn);
        const redemptionColumn = html.match(/<el-table-column label="是否赎回"[\s\S]*?<\/el-table-column>/);
        assert.ok(redemptionColumn);
        const label = column[0].match(/\{\{\s*(.*?)\s*\}\}/)[1];
        const type = column[0].match(/:type="([^"]+)"/)[1];
        const repurchaseLabel = repurchaseColumn[0].match(/\{\{\s*(.*?)\s*\}\}/)[1];
        const repurchaseType = repurchaseColumn[0].match(/:type="([^"]+)"/)[1];
        const redemptionLabel = redemptionColumn[0].match(/\{\{\s*(.*?)\s*\}\}/)[1];
        const redemptionType = redemptionColumn[0].match(/:type="([^"]+)"/)[1];
        const inrightColumn = html.match(/<el-table-column label="是否含权"[\s\S]*?<\/el-table-column>/)[0];
        const inrightLabel = inrightColumn.match(/\{\{\s*(.*?)\s*\}\}/)[1];
        const inrightType = inrightColumn.match(/:type="([^"]+)"/)[1];
        context.yesNoLabel = page.yesNoLabel;
        context.yesNoTagType = page.yesNoTagType;
        context.isYesFlag = page.isYesFlag;
        for (const [value, expected, color] of [[1, '是', 'success'], ['1', '是', 'success'], [true, '是', 'success'],
            [0, '否', 'info'], ['0', '否', 'info'], [false, '否', 'info'], [null, '否', 'info'], [undefined, '否', 'info']]) {
            context.row = { stdCreditFlag: value, inrightFlag: value, repurchaseFlag: value, redemptionFlag: value, yxFlag: 1, guarantFlag: 1, stdClauseFlag: 0 };
            assert.equal(vm.runInContext(label, context), expected);
            assert.equal(vm.runInContext(type, context), color);
            assert.equal(vm.runInContext(repurchaseLabel, context), expected);
            assert.equal(vm.runInContext(repurchaseType, context), color);
            assert.equal(vm.runInContext(redemptionLabel, context), expected);
            assert.equal(vm.runInContext(redemptionType, context), color);
            assert.equal(vm.runInContext(label, context), vm.runInContext(inrightLabel, context));
            assert.equal(vm.runInContext(type, context), vm.runInContext(inrightType, context));
        }
    });
}

test('存量证券批量调整筛选树只保留债券产品库及其子节点', async () => {
    const { page } = harness('stock_security_batch_adjust');
    page.apiPost = async (url) => {
        if (url === '/api/v1/common/queryPoolTreeList') {
            return [
                { id: 1, poolCode: 'bond_product_root', poolName: '债券产品库' },
                { id: 2, parentId: 1, poolName: '产品 A' },
                { id: 3, poolCode: 'other_product_root', poolName: '债券产品库1' },
                { id: 4, parentId: 3, poolName: '产品 B' }
            ];
        }
        if (url.endsWith('/querySourcePoolList')) return [];
        return { records: [], total: 0 };
    };

    await page.initPage();

    assert.deepEqual(Array.from(page.poolTreeData, node => node.id), [1]);
    assert.deepEqual(Array.from(page.poolTreeData[0].children, node => node.id), [2]);
});

test('CRMW 批量调入和调出均向对应候选接口发送标准信用债筛选', async () => {
    const { page, requests } = harness('batch_crmw_pool_adjust');
    page.securitySearchForm.bondYesFlags = ['stdCredit'];
    for (const [direction, endpoint] of [['in', 'queryInboundCandidatePage'], ['out', 'queryOutboundCandidatePage']]) {
        page.direction = direction;
        await page.loadSecurityList();
        const request = requests.at(-1);
        assert.ok(request.url.endsWith('/' + endpoint));
        assert.deepEqual(Array.from(request.body.bondYesFlags), ['stdCredit']);
    }
});

const bondForms = ['security_pool_adjust', 'security_pool_adjust_approve', 'security_pool_adjust_detail',
    'crmw_pool_adjust', 'crmw_pool_adjust_approve', 'crmw_pool_adjust_detail', 'forbidden_pool_adjust'];

test('行权日只看含权标志，转换价值跟随转债类型，末行补齐三列', () => {
    for (const name of bondForms) {
        const { html, context, page, computed } = harness(name);
        const abs = name === 'forbidden_pool_adjust';
        const detail = abs ? 'absBondDetail' : 'bondDetail';
        const convertible = abs ? 'isAbsConvertibleBondType' : 'isConvertibleBondType';
        const span = abs ? 'absBondInfoTailSpan' : 'bondInfoTailSpan';
        const condition = html.match(/<el-descriptions-item v-if="([^"]+)" label="下一个行权日"/)[1];
        const tip = html.match(/<div v-if="([^"]+)">下一个行权日：/)[1];
        const value = html.match(/<el-descriptions-item v-if="([^"]+)" label="转换价值\(元\)"[\s\S]*?<\/el-descriptions-item>/);
        assert.equal(value[1], convertible, name);
        assert.ok(value[0].includes('v-model="' + detail + '.convertValue"'), name);
        for (const inrightFlag of [1, '1', 0, null]) {
            for (const securityType of ['mtn', 'convertible_bond', 'exchangeable_bond', 'detachable_convertible_bond']) {
                page[detail] = { inrightFlag, securityType, absFlag: abs ? 1 : 0, guarantFlag: 1 };
                context[detail] = page[detail];
                context[convertible] = computed[convertible].call(page);
                assert.equal(vm.runInContext(condition, context), inrightFlag == 1, name);
                assert.equal(vm.runInContext(tip, context), inrightFlag == 1, name);
                assert.equal(vm.runInContext(value[1], context), securityType !== 'mtn', name);
                const count = (abs ? 28 : 25) + 2 + (inrightFlag == 1 ? 1 : 0);
                assert.equal((count + computed[span].call(page)) % 3, 0, name);
            }
        }
    }
});

test('申请与驳回重提提交手填转换价值，保留零值并允许清空', async () => {
    for (const name of bondForms) {
        const { page, computed, requests } = harness(name);
        const abs = name === 'forbidden_pool_adjust';
        const detail = abs ? 'absBondDetail' : 'bondDetail';
        page.$message = { success() {}, error: assert.fail, warning: assert.fail };
        page.backToList = page.absBackToList = page.loadDetailData = () => {};
        page.crmwDetail = { windCode: 'CRMW.IB', shortName: '测试凭证' };
        page.submitAdjustMultipart = page.apiPost;
        for (const [input, expected] of [['112.8123', '112.8123'], ['0', '0'], [0, 0], ['', null]]) {
            page[detail] = { windCode: 'CB002.SZ', securityType: 'convertible_bond', convertValue: input,
                convertPremiumRate: '8.6', issuerAnalysis: '主体分析' };
            if (name.endsWith('_approve')) {
                page.isProcessMode = page.showLogUploadActions = true;
                page.isConvertibleBondType = computed.isConvertibleBondType.call(page);
                page.currentPendingStep = { id: 1, adjustLogId: 45 };
                page.shouldSubmitAuditAttachments = () => false;
                await page.submitAdjustAudit('approve');
            } else {
                await (abs ? page.absSubmitAdjustLog() : page.submitAdjustLog());
            }
            const { body } = requests.pop();
            const fields = name.endsWith('_approve') ? body : body.securityInfo;
            assert.equal(fields.convertValue, expected, name);
            assert.equal(fields.convertPremiumRate, '8.6', name);
        }
    }
});
