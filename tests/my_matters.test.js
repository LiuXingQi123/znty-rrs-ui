// 无需安装依赖：node --test tests/my_matters.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');

function harness() {
    let options;
    function Vue(config) { options = config; }
    const window = { location: { pathname: '/pages/my_matters.html', search: '?loginUserId=2&loginUserName=测试' }, localStorage: { getItem() { return null; }, setItem() {} }, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout };
    const requests = [];
    const context = vm.createContext({ Vue, window, URLSearchParams, FormData, moment: () => ({ format: () => '2026-10-05' }), axios: { defaults: {}, post: async (url, body) => { requests.push({ url, body }); return { data: { success: true, data: [] } }; } } });
    vm.runInContext(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'), context);
    const html = fs.readFileSync(path.join(root, 'pages/my_matters.html'), 'utf8');
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
        if (match[1].trim()) vm.runInContext(match[1], context);
    }
    const page = { ...options.data(), $message: { error() {}, success() {} }, $refs: {}, $nextTick: f => f(), $set(row, key, value) { row[key] = value; } };
    Object.entries(options.methods).forEach(([key, method]) => { page[key] = method.bind(page); });
    // 事项测试只控制事项与提醒请求，流程描述预载由公共流程功能负责
    page.loadFlowDescriptions = async () => {};
    Object.entries(options.computed).forEach(([key, getter]) => { Object.defineProperty(page, key, { get: () => getter.call(page) }); });
    page.businessDomain = 'bond';
    const pending = [];
    page.apiPost = (url, body) => new Promise((resolve, reject) => pending.push({ url, body, resolve, reject }));
    const mount = () => {
        const loadBusinessDomains = page.loadBusinessDomains;
        let initialization;
        page.loadBusinessDomains = () => { initialization = loadBusinessDomains(); return initialization; };
        options.mounted.call(page);
        page.loadBusinessDomains = loadBusinessDomains;
        return initialization;
    };
    return { page, pending, window, requests, prototype: Vue.prototype, mount };
}

test('所有修改页面和公共 API 脚本语法有效', () => {
    for (const name of ['my_matters', ...['security', 'forbidden', 'crmw', 'fund', 'stock'].flatMap(domain => [`${domain}_pool_adjust`, `${domain}_pool_adjust_approve`, `${domain}_pool_adjust_detail`])]) {
        const html = fs.readFileSync(path.join(root, `pages/${name}.html`), 'utf8');
        for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) new vm.Script(match[1], { filename: name });
    }
    new vm.Script(fs.readFileSync(path.join(root, 'js/api.js'), 'utf8'));
});

test('顶部业务页签仅在多个入口时渲染，事项页签和零入口空状态保留', () => {
    const html = fs.readFileSync(path.join(root, 'pages/my_matters.html'), 'utf8');
    const tabs = Array.from(html.matchAll(/<el-tabs\b(?:[^"'>]|"[^"]*"|'[^']*')*>/g), match => match[0]);
    const businessTabs = tabs.find(tag => /\bv-model="businessDomain"/.test(tag));
    assert.ok(businessTabs, '顶部业务页签存在');
    const condition = businessTabs.match(/\bv-if="([^"]+)"/);
    assert.ok(condition, '整个业务页签组件按入口数量渲染');
    assert.equal(condition[1], 'businessDomains.length > 1');
    const { page } = harness();
    for (const [domains, expected] of [[[], false], [['bond'], false], [['fund'], false], [['bond', 'fund'], true], [['bond', 'fund', 'stock'], true]]) {
        page.businessDomains = domains.map(businessDomain => ({ businessDomain }));
        assert.equal(vm.runInNewContext(condition[1], page), expected, domains.join(',') || '零入口');
    }
    assert.ok(tabs.some(tag => /\bv-model="activeTab"/.test(tag)), '事项页签保留');
    assert.match(html, /<el-empty\b[^>]*v-if="businessReady && !businessDomain"/);
    const alertCondition = html.match(/<el-tab-pane\b[^>]*v-if="([^"]+)"[^>]*name="gradeRuleAlert"/);
    assert.ok(alertCondition, '提醒页签保留业务条件');
    for (const businessDomain of ['', 'bond', 'fund']) {
        assert.equal(vm.runInNewContext(alertCondition[1], { businessDomain }), businessDomain === 'bond');
    }
});

for (const domain of ['bond', 'fund', 'stock']) {
    test('单一 ' + domain + ' 入口默认选中并正常查询，返回和筛选不重复初始化入口', async () => {
        const { page, window, mount } = harness();
        page.businessDomain = '';
        const requests = [];
        page.apiPost = async (url, body) => {
            requests.push({ url, body });
            if (url.endsWith('/queryBusinessDomainList')) return [{ businessDomain: domain }];
            if (url.endsWith('/queryFlowOptionList')) return [{ flowId: domain, flowName: domain + '流程' }];
            const total = url.includes('/gradeRuleAlert/') ? 5 : url.endsWith('/queryMyInitiatedMattersPage') ? 3 : body.stepStatus === 'completed' ? 2 : 4;
            return { records: [{ businessDomain: domain, objectCode: domain + '-1', objectName: domain + '名称' }], total };
        };
        await mount();
        assert.equal(page.businessDomain, domain); assert.equal(page.businessDomains.length, 1);
        assert.equal(page.businessReady, true); assert.equal(page.businessLoading, false);
        assert.equal(page.activeTab, 'pending'); assert.equal(page.flowOptions[0].flowName, domain + '流程');
        assert.equal(page.tableData[0].businessDomain, domain); assert.equal(page.tableData[0].objectCode, domain + '-1');
        assert.equal(page.pagination.total, 4); assert.equal(page.pendingCount, 4); assert.equal(page.completedCount, 2); assert.equal(page.initiatedCount, 3);
        assert.equal(page.objectCodeLabel, domain === 'fund' ? '基金代码' : domain === 'stock' ? '股票代码' : '证券编码');
        assert.equal(page.objectNameLabel, domain === 'fund' ? '基金名称' : domain === 'stock' ? '股票名称' : '证券名称');
        assert.equal(page.alertOpenCount, domain === 'bond' ? 5 : 0);
        assert.equal(requests.some(item => item.url.includes('/gradeRuleAlert/')), domain === 'bond');
        page.searchForm.securityCode = domain + '-1'; page.searchForm.securityShortName = domain + '名称'; page.pagination.pageIndex = 3;
        const returnedAt = requests.length;
        await window.RrsPageOnShow();
        const returnedList = requests.slice(returnedAt).find(item => item.url.endsWith('/queryMyMattersPage') && item.body.pageSize === 10);
        assert.ok(returnedList); assert.equal(returnedList.body.businessDomain, domain); assert.equal(returnedList.body.pageIndex, 3);
        assert.equal(returnedList.body.securityCode, domain + '-1'); assert.equal(returnedList.body.securityShortName, domain + '名称');
        page.handleSearch(); await Promise.resolve();
        assert.equal(page.pagination.pageIndex, 1); assert.equal(requests.at(-1).body.businessDomain, domain);
        assert.equal(requests.at(-1).body.securityCode, domain + '-1'); assert.equal(requests.at(-1).body.securityShortName, domain + '名称');
        await page.loadBusinessDomains();
        assert.equal(requests.filter(item => item.url.endsWith('/queryBusinessDomainList')).length, 1);
        assert.ok(requests.filter(item => item.url.includes('/myMatters/') && !item.url.endsWith('/queryBusinessDomainList')).every(item => item.body.businessDomain === domain));
        assert.ok(requests.every(item => item.body.currentUserId === '2'));
    });
}

test('切换业务清空筛选、分页、列表和角标', async () => {
    const { page, pending } = harness();
    page.searchForm.securityCode = 'B1'; page.pagination.pageIndex = 9; page.tableData = [{ id: 1 }]; page.pendingCount = 99;
    page.pagination.pageSize = 50; page.alertPagination.pageSize = 50; page.crmwAlertPagination.pageSize = 50;
    page.businessDomain = 'fund';
    const loading = page.handleBusinessChange();
    assert.equal(page.activeTab, 'pending'); assert.equal(page.searchForm.securityCode, ''); assert.equal(page.pagination.pageIndex, 1);
    assert.equal(page.pagination.pageSize, 10);
    assert.equal(page.alertPagination.pageSize, 10);
    assert.equal(page.crmwAlertPagination.pageSize, 10);
    assert.equal(page.tableData.length, 0); assert.equal(page.pendingCount, 0); assert.equal(page.objectCodeLabel, '基金代码');
    assert.ok(pending.every(request => request.body.businessDomain === 'fund'));
    assert.ok(pending.every(request => !request.url.includes('gradeRuleAlert')));
    pending.forEach(request => request.resolve(request.url.includes('Option') ? [] : { records: [], total: 0 }));
    await loading;
});

test('旧债券响应不能覆盖基金列表或结束基金加载', async () => {
    const { page, pending } = harness();
    const bond = page.loadList();
    page.businessDomain = 'fund'; page.resetBusinessView();
    const fund = page.loadList();
    pending[0].resolve({ records: [{ objectCode: 'B1' }], total: 12 }); await bond;
    assert.equal(page.tableData.length, 0); assert.equal(page.loading, true);
    pending[1].resolve({ records: [{ objectCode: 'F1' }], total: 1 }); await fund;
    assert.equal(page.tableData[0].objectCode, 'F1'); assert.equal(page.pendingCount, 1); assert.equal(page.loading, false);
});

test('债券→基金→债券以及旧错误均不能更新新视图', async () => {
    const { page, pending } = harness();
    const old = page.loadList();
    page.businessDomain = 'fund'; page.resetBusinessView(); page.businessDomain = 'bond'; page.resetBusinessView();
    const latest = page.loadList();
    pending[1].resolve({ records: [{ objectCode: 'LATEST' }], total: 2 }); await latest;
    pending[0].reject(new Error('旧请求失败')); await old;
    assert.equal(page.tableData[0].objectCode, 'LATEST'); assert.equal(page.pagination.total, 2);
});

test('同一视图只有最后一次列表请求可更新', async () => {
    const { page, pending } = harness();
    const first = page.loadList(); const second = page.loadList();
    pending[1].resolve({ records: [{ id: 2 }], total: 2 }); await second;
    pending[0].resolve({ records: [{ id: 1 }], total: 1 }); await first;
    assert.equal(page.tableData[0].id, 2);
});

test('当前列表请求失败清空列表、分页总量和当前角标', async () => {
    const { page, pending } = harness();
    page.pendingCount = 9; page.tableData = [{ id: 1 }]; page.pagination.total = 9;
    const request = page.loadList(); pending[0].reject(new Error('查询失败')); await request;
    assert.equal(page.tableData.length, 0); assert.equal(page.pagination.total, 0); assert.equal(page.pendingCount, 0); assert.equal(page.loading, false);
});

test('旧流程下拉和角标响应被丢弃', async () => {
    const { page, pending } = harness();
    const calls = [page.loadFlowOptions(), page.queryMatterTabTotal('completed'), page.queryInitiatedTabTotal(), page.queryAlertTabTotal()];
    page.businessDomain = 'fund'; page.resetBusinessView();
    pending.forEach(request => request.resolve(request.url.includes('Option') ? [{ flowId: 1 }] : { total: 99 }));
    await Promise.all(calls);
    assert.equal(page.flowOptions.length, 0); assert.equal(page.completedCount, 0); assert.equal(page.initiatedCount, 0); assert.equal(page.alertOpenCount, 0);
});

test('入口初始化未完成或无业务时，返回工作台不查询入口或事项', async () => {
    const { page, pending, window, mount } = harness();
    page.tableData = [{ id: 1 }];
    const initialization = mount();
    assert.equal(page.businessLoading, true); assert.equal(page.businessReady, false);
    await window.RrsPageOnShow();
    await page.loadBusinessDomains();
    assert.equal(pending.length, 1);
    pending[0].resolve([]); await initialization;
    assert.equal(page.businessDomain, ''); assert.equal(page.businessDomains.length, 0); assert.equal(page.tableData.length, 0);
    assert.equal(page.businessReady, true); assert.equal(page.businessLoading, false);
    await window.RrsPageOnShow();
    await page.loadBusinessDomains();
    assert.equal(pending.length, 1);
});

test('入口初始化失败显示空状态，不发事项查询或重复查入口', async () => {
    const { page, pending, window, mount } = harness();
    const initialization = mount();
    pending[0].reject(new Error('入口查询失败')); await initialization;
    assert.equal(page.businessDomain, ''); assert.equal(page.businessDomains.length, 0);
    assert.equal(page.businessReady, true); assert.equal(page.businessLoading, false);
    await window.RrsPageOnShow();
    await page.loadBusinessDomains();
    assert.equal(pending.length, 1);
});

test('初始化一次入口，返回、切换、查询和翻页只刷新业务数据', async () => {
    const { page, window, mount } = harness();
    page.businessDomain = '';
    const requests = [];
    page.apiPost = async (url, body) => {
        requests.push({ url, body });
        if (url.endsWith('/queryBusinessDomainList')) return [{ businessDomain: 'bond' }, { businessDomain: 'fund' }];
        if (url.endsWith('/queryFlowOptionList')) return [];
        return { records: [], total: 0 };
    };
    await mount();
    assert.equal(page.businessDomain, 'bond'); assert.equal(page.businessReady, true); assert.equal(page.businessLoading, false);
    await page.loadBusinessDomains();
    page.searchForm.securityCode = 'B1'; page.pagination.pageIndex = 3;
    const revision = page.viewRevision;
    const returnedAt = requests.length;
    await window.RrsPageOnShow();
    assert.equal(page.viewRevision, revision + 1); assert.equal(page.searchForm.securityCode, 'B1'); assert.equal(page.pagination.pageIndex, 3);
    const returned = requests.slice(returnedAt);
    assert.ok(returned.some(item => item.url.endsWith('/queryFlowOptionList')));
    assert.ok(returned.some(item => item.body.pageSize === 1));
    assert.ok(returned.every(item => item.url.includes('/gradeRuleAlert/') || item.url.includes('/crmwRuleAlert/') || item.body.businessDomain === 'bond'));
    page.businessDomain = 'fund'; await page.handleBusinessChange();
    page.handleSearch(); page.activeTab = 'completed'; page.handleTabClick(); page.handleReset(); page.handlePageChange(2); page.handleSizeChange(10);
    await Promise.resolve();
    assert.equal(requests.filter(item => item.url.endsWith('/queryBusinessDomainList')).length, 1);
});

test('刷新 iframe 创建新实例，重新查询一次最新入口', async () => {
    for (const domain of ['fund', 'bond']) {
        const { page, mount } = harness();
        page.businessDomain = '';
        const requests = [];
        page.apiPost = async (url, body) => {
            requests.push({ url, body });
            if (url.endsWith('/queryBusinessDomainList')) return [{ businessDomain: domain }];
            if (url.endsWith('/queryFlowOptionList')) return [];
            return { records: [], total: 0 };
        };
        await mount();
        assert.equal(page.businessDomain, domain);
        assert.equal(requests.filter(item => item.url.endsWith('/queryBusinessDomainList')).length, 1);
    }
});

test('返回工作台增加视图版本，旧列表响应不能覆盖刷新后的数据', async () => {
    const { page, pending, window, mount } = harness();
    page.businessReady = true; page.businessDomains = [{ businessDomain: 'bond' }];
    await mount();
    const old = page.loadList();
    const revision = page.viewRevision;
    const refreshed = window.RrsPageOnShow();
    assert.equal(page.viewRevision, revision + 1);
    assert.ok(pending.every(item => !item.url.endsWith('/queryBusinessDomainList')));
    pending.slice(1).forEach(item => item.resolve(item.url.endsWith('/queryFlowOptionList') ? [] : { records: [{ objectCode: 'LATEST' }], total: 2 }));
    await refreshed;
    pending[0].resolve({ records: [{ objectCode: 'OLD' }], total: 99 }); await old;
    assert.equal(page.tableData[0].objectCode, 'LATEST'); assert.equal(page.pagination.total, 2); assert.equal(page.pendingCount, 2);
});

test('场景路由使用独立页面，页签键包含业务代码，相同 ID 不混用', () => {
    const { page, window } = harness();
    const tabs = [];
    window.RrsWorkbench = { buildTabIndex: (prefix, parts) => prefix + ':' + parts.join(':'), formatDetailTitle: () => '详情', openDetailTab: tab => { tabs.push(tab); return true; } };
    for (const [domain, scene, target] of [['bond', 'securityAdjust', 'security'], ['bond', 'forbiddenCompanyAdjust', 'forbidden'], ['bond', 'crmwAdjust', 'crmw'], ['fund', 'fundAdjust', 'fund'], ['stock', 'stockAdjust', 'stock']]) {
        page.businessDomain = domain;
        page.openMatterPage({ businessDomain: domain, businessScene: scene, objectCode: 'CODE', objectName: '名称', adjustLogId: 1, canProcess: true });
        assert.equal(tabs.at(-1).page, `${target}_pool_adjust_approve.html`); assert.ok(tabs.at(-1).index.includes(domain));
        page.activeTab = 'completed';
        page.openMatterPage({ businessDomain: domain, businessScene: scene, objectCode: 'CODE', adjustLogId: 1 });
        assert.equal(tabs.at(-1).page, `${target}_pool_adjust_detail.html`); page.activeTab = 'pending';
    }
    const count = tabs.length;
    page.openMatterPage({ businessDomain: 'bond', businessScene: 'fundAdjust', adjustLogId: 1 });
    assert.equal(tabs.length, count);
});

test('操作按钮与流程描述链接按实际处理资格路由，不按事项页签或审核状态推断', () => {
    const { page, window } = harness();
    const tabs = [];
    window.RrsWorkbench = { buildTabIndex: (prefix, parts) => prefix + ':' + parts.join(':'), formatDetailTitle: () => '详情', openDetailTab: tab => { tabs.push(tab); return true; } };
    const html = fs.readFileSync(path.join(root, 'pages/my_matters.html'), 'utf8');
    assert.match(html, /v-if="canProcessMatter\(row\)"[^>]*@click="openMatterPage\(row\)">处理/);
    assert.match(html, /class="desc-link" @click="openMatterPage\(row\)"/);
    assert.match(html, /v-else class="matter-view-action"[^>]*@click="openMatterPage\(row\)">查看/);
    for (const [domain, scene, target] of [['bond', 'securityAdjust', 'security'], ['bond', 'forbiddenCompanyAdjust', 'forbidden'], ['bond', 'crmwAdjust', 'crmw'], ['fund', 'fundAdjust', 'fund'], ['stock', 'stockAdjust', 'stock']]) {
        page.businessDomain = domain;
        for (const activeTab of ['pending', 'completed', 'initiated']) {
            page.activeTab = activeTab;
            for (const canProcess of [true, false, undefined]) {
                const row = { businessDomain: domain, businessScene: scene, objectCode: 'CODE', adjustLogId: 1, auditStatus: '00', canProcess };
                assert.equal(page.canProcessMatter(row), canProcess === true);
                page.openMatterPage(row);
                const tab = tabs.at(-1);
                assert.equal(tab.page, `${target}_pool_adjust_${canProcess === true ? 'approve' : 'detail'}.html`);
                assert.equal(new URLSearchParams(tab.query).get('entryMode'), canProcess === true ? 'process' : 'view');
            }
        }
    }
    window.RrsWorkbench.openDetailTab = () => false;
    page.activeTab = 'initiated';
    page.openMatterPage({ businessDomain: 'stock', businessScene: 'stockAdjust', adjustLogId: 1, canProcess: true });
    assert.match(window.location.href, /^stock_pool_adjust_approve\.html\?/);
    assert.equal(new URLSearchParams(window.location.href.split('?')[1]).get('entryMode'), 'process');
});

test('公共 API 原样发送参数，不补用户身份、业务或 URL 定位信息', async () => {
    const { page, prototype, window, requests } = harness();
    window.location.pathname = '/pages/fund_pool_adjust_detail.html'; window.location.search += '&adjustLogId=7&adjustBatchNo=FUND7';
    const attachments = { businessDomain: 'bond', adjustLogIds: [7] };
    await prototype.apiPost.call(page, '/api/v1/attachments/queryAttachmentList', attachments);
    assert.equal(requests[0].body, attachments);
    assert.equal(requests[0].body.currentUserId, undefined); assert.equal(requests[0].body.businessDomain, 'bond');
    await prototype.apiPost.call(page, '/api/v1/fundPoolAdjust/queryFundDetail', { fundCode: 'F1' });
    assert.equal(requests[1].body.adjustLogId, undefined); assert.equal(requests[1].body.adjustBatchNo, undefined);
    const user = { currentUserId: '9' };
    await prototype.apiPost.call(page, '/api/v1/myMatters/queryBusinessDomainList', user);
    assert.equal(requests[2].body, user);
    await prototype.apiPost.call(page, '/api/v1/gradeRuleAlert/queryAlertPage', {});
    assert.equal(requests[3].body.currentUserId, undefined);
    await prototype.apiPost.call(page, '/api/v1/attachments/downloadAttachment', { id: 7 });
    assert.equal(requests[4].body.businessDomain, undefined);
    const upload = new FormData();
    upload.append('adjusterId', '9');
    await prototype.apiPost.call(page, '/api/v1/securityPoolAdjust/addAdjustLog', upload);
    assert.equal(requests[5].body, upload);
});

test('事项和提醒页面显式提供当前用户，无需公共 API 补参', async () => {
    const { page } = harness();
    const requests = [];
    page.apiPost = async (url, body) => {
        requests.push({ url, body });
        if (url.endsWith('/queryBusinessDomainList')) return [{ businessDomain: 'bond' }];
        if (url.endsWith('/queryFlowOptionList')) return [];
        return { records: [], total: 0 };
    };
    await page.loadBusinessDomains();
    await page.loadAlertList();
    assert.ok(requests.some(item => item.url.endsWith('/queryBusinessDomainList')));
    assert.ok(requests.some(item => item.url.endsWith('/queryFlowOptionList')));
    assert.ok(requests.some(item => item.url.endsWith('/queryMyMattersPage')));
    assert.ok(requests.some(item => item.url.endsWith('/queryMyInitiatedMattersPage')));
    assert.ok(requests.some(item => item.url.endsWith('/queryAlertPage')));
    assert.ok(requests.every(item => item.body.currentUserId === '2'));
});

test('CRMW提醒独立页签仅在债券业务显示，筛选分页不混用', async () => {
    const { page, pending } = harness();
    const html = fs.readFileSync(path.join(root, 'pages/my_matters.html'), 'utf8');
    assert.match(html, /v-if="businessDomain === 'bond'" name="crmwRuleAlert"/);
    page.activeTab = 'crmwRuleAlert';
    page.crmwAlertSearchForm = { crmwScode: 'C1', securityCode: 'B1', alertStatus: '00' };
    page.crmwAlertPagination.pageIndex = 2;
    page.alertSearchForm.securityCode = 'ABS1';
    assert.equal(page.isCrmwAlertTab, true); assert.equal(page.isAlertTab, false); assert.equal(page.isAnyAlertTab, true);
    const load = page.loadCrmwAlertList();
    assert.equal(pending[0].url, '/api/v1/crmwRuleAlert/queryAlertPage');
    assert.equal(pending[0].body.crmwScode, 'C1'); assert.equal(pending[0].body.securityCode, 'B1');
    assert.equal(pending[0].body.pageIndex, 2);
    pending[0].resolve({ records: [{ id: 7, crmwScode: 'C1', securityCode: 'B1' }], total: 9 });
    await load;
    assert.equal(page.crmwAlertTableData[0].id, 7); assert.equal(page.crmwAlertOpenCount, 9);
    assert.equal(page.alertSearchForm.securityCode, 'ABS1'); assert.equal(page.alertPagination.total, 0);
    assert.equal(page.crmwAlertLoading, false);
});

test('CRMW提醒查询、重置和分页只访问CRMW接口', async () => {
    const { page } = harness();
    page.activeTab = 'crmwRuleAlert';
    const requests = [];
    page.apiPost = async (url, body) => { requests.push({ url, body }); return { records: [], total: 0 }; };
    page.crmwAlertPagination.pageIndex = 5;
    page.handleSearch(); await Promise.resolve();
    assert.equal(page.crmwAlertPagination.pageIndex, 1);
    page.handleCrmwAlertPageChange(3); await Promise.resolve();
    assert.equal(requests.at(-1).body.pageIndex, 3);
    page.handleCrmwAlertSizeChange(50); await Promise.resolve();
    assert.equal(requests.at(-1).body.pageSize, 50); assert.equal(requests.at(-1).body.pageIndex, 1);
    page.crmwAlertSearchForm.crmwScode = 'C1'; page.handleReset(); await Promise.resolve();
    assert.equal(page.crmwAlertSearchForm.crmwScode, ''); assert.equal(page.crmwAlertSearchForm.alertStatus, '00');
    assert.ok(requests.every(item => item.url === '/api/v1/crmwRuleAlert/queryAlertPage'));
});

test('CRMW角标预载不改列表，基金股票入口不加载CRMW提醒', async () => {
    const { page, pending } = harness();
    page.crmwAlertTableData = [{ id: 'existing' }];
    const count = page.loadCrmwAlertList(true);
    assert.equal(pending[0].body.pageSize, 1);
    pending[0].resolve({ records: [{ id: 'countOnly' }], total: 4 }); await count;
    assert.equal(page.crmwAlertTableData[0].id, 'existing'); assert.equal(page.crmwAlertOpenCount, 4);
    for (const domain of ['fund', 'stock']) { page.businessDomain = domain; await page.loadCrmwAlertList(); }
    assert.equal(pending.length, 1);
});

test('切换页签或业务后CRMW旧响应不覆盖新视图', async () => {
    const { page, pending } = harness();
    page.activeTab = 'crmwRuleAlert';
    const first = page.loadCrmwAlertList(); const second = page.loadCrmwAlertList();
    pending[1].resolve({ records: [{ id: 'latest' }], total: 2 }); await second;
    pending[0].resolve({ records: [{ id: 'old' }], total: 9 }); await first;
    assert.equal(page.crmwAlertTableData[0].id, 'latest'); assert.equal(page.crmwAlertOpenCount, 2);
    const old = page.loadCrmwAlertList();
    page.businessDomain = 'fund'; page.resetBusinessView();
    pending[2].resolve({ records: [{ id: 'wrongDomain' }], total: 9 }); await old;
    assert.equal(page.crmwAlertTableData.length, 0); assert.equal(page.crmwAlertOpenCount, 0);
});

test('CRMW调库携带凭证和标的，主体禁投调整携带创设方编码且不标记提醒', () => {
    const { page, window, pending } = harness();
    const tabs = [];
    window.RrsWorkbench = { buildTabIndex: (prefix, parts) => prefix + ':' + parts.join(':'), formatDetailTitle: () => '调库', openDetailTab: tab => { tabs.push(tab); return true; } };
    const row = { crmwScode: 'C1', securityCode: 'B1', issuerCode: 'CREATOR', issuerName: '创设方' };
    page.openCrmwAlertAdjust(row);
    assert.equal(tabs[0].page, 'crmw_pool_adjust.html');
    assert.equal(new URLSearchParams(tabs[0].query).get('crmwScode'), 'C1');
    assert.equal(new URLSearchParams(tabs[0].query).get('securityCode'), 'B1');
    page.openCrmwAlertCompany(row);
    assert.equal(tabs[1].page, 'forbidden_pool_adjust.html');
    assert.equal(new URLSearchParams(tabs[1].query).get('companyCode'), 'CREATOR');
    assert.equal(pending.length, 0);
});

test('CRMW提醒两个入口的页签和直接跳转共用页面路径配置', () => {
    const { page, window } = harness();
    const tabs = [];
    window.RrsWorkbench.openDetailTab = tab => { tabs.push(tab); return false; };
    page.pagePaths.crmwPoolAdjust = 'adjust/crmw.html';
    page.pagePaths.forbiddenPoolAdjust = 'adjust/forbidden.html';
    const row = { crmwScode: 'C1', securityCode: 'B1', issuerCode: 'CREATOR' };
    const login = { loginUserId: '2', loginUserName: '测试' };

    page.openCrmwAlertAdjust(row);
    assert.equal(tabs[0].page, page.pagePaths.crmwPoolAdjust);
    assert.equal(window.location.href, page.pagePaths.crmwPoolAdjust + '?' + new URLSearchParams({ crmwScode: 'C1', securityCode: 'B1', ...login }));

    page.openCrmwAlertCompany(row);
    assert.equal(tabs[1].page, page.pagePaths.forbiddenPoolAdjust);
    assert.equal(window.location.href, page.pagePaths.forbiddenPoolAdjust + '?' + new URLSearchParams({ companyCode: 'CREATOR', ...login }));
});

test('CRMW人工处理可取消，确认后调用独立接口并刷新列表', async () => {
    const { page } = harness();
    page.activeTab = 'crmwRuleAlert';
    const requests = [];
    page.apiPost = async (url, body) => { requests.push({ url, body }); return { records: [], total: 0 }; };
    page.$confirm = async () => { throw new Error('cancel'); };
    await page.handleCrmwAlertProcessed({ id: 8 });
    assert.equal(requests.length, 0);
    page.$confirm = async () => {};
    await page.handleCrmwAlertProcessed({ id: 8 });
    assert.equal(requests[0].url, '/api/v1/crmwRuleAlert/editAlertProcessed');
    assert.equal(requests[0].body.id, 8); assert.equal(requests[0].body.currentUserId, '2');
    assert.equal(requests[1].url, '/api/v1/crmwRuleAlert/queryAlertPage');
    assert.equal(page.crmwAlertLoading, false);
});

test('规则提醒支持规则类型筛选，查询和角标使用同一条件', async () => {
    const { page } = harness();
    page.alertSearchForm.ruleType = 'absCompanySync';
    page.alertSearchForm.securityCode = '108008905.IB';
    page.alertSearchForm.alertStatus = '00';
    const requests = [];
    page.apiPost = async (url, body) => {
        requests.push({ url, body });
        return { records: [], total: 3 };
    };
    await page.queryAlertTabTotal();
    await page.loadAlertList();
    const alertRequests = requests.filter(item => item.url.endsWith('/queryAlertPage'));
    assert.equal(alertRequests.length, 2);
    assert.ok(alertRequests.every(item => item.body.ruleType === 'absCompanySync'));
    assert.ok(alertRequests.every(item => item.body.securityCode === '108008905.IB'));
    assert.equal(page.alertOpenCount, 3);
    page.activeTab = 'gradeRuleAlert';
    page.handleReset();
    assert.equal(page.alertSearchForm.ruleType, '');
});

test('规则提醒自选权益人弹窗复用证券池调整页的查询、单选和确认布局（不分页，固定限条列表）', async () => {
    const { page } = harness();
    const html = fs.readFileSync(path.join(root, 'pages/my_matters.html'), 'utf8');
    assert.match(html, /custom-class="self-rights-holder-dialog"/);
    assert.match(html, /self-rights-holder-search/);
    assert.match(html, /el-radio v-model="absSelfPendingCode"/);
    assert.doesNotMatch(html, /absSelfPagination/);
    assert.match(html, /确认选择/);
    const row = { id: 1, ruleType: 'absCompanySync', alertStatus: '00', securityCode: 'ABS1', selectedIssuerCode: '', selectedIssuer: null, absCandidates: [] };
    page.alertTableData = [row];
    page.apiPost = async (url, body) => {
        assert.equal(url, '/api/v1/securityPoolAdjust/querySelfSelectedRightsHolderList');
        assert.equal(body.pageIndex, undefined);
        assert.equal(body.pageSize, undefined);
        return [{ companyCode: 'C10002', companyName: '某城市投资开发建设有限公司', innerRating: '2+' }];
    };
    await page.openAbsSelfPicker(row);
    page.handleAbsSelfCurrentChange(page.absSelfCandidates[0]);
    page.confirmAbsSelfCandidate();
    assert.equal(row.selectedIssuerCode, 'C10002');
    assert.equal(row.selectedIssuer.companyCode, 'C10002');
    assert.equal(page.absSelfDialogVisible, false);
});

test('ABS 规则提醒的下拉选择和处理方法已挂载到页面实例', () => {
    const { page } = harness();
    for (const method of ['isAbsAlert', 'loadAbsCandidates', 'handleAbsIssuerChange', 'openAbsSelfPicker', 'loadAbsSelfCandidates', 'searchAbsSelfCandidates', 'resetAbsSelfSearch', 'absSelfRowClassName', 'handleAbsSelfCurrentChange', 'confirmAbsSelfCandidate', 'confirmAbsAlert', 'ignoreAbsAlert']) {
        assert.equal(typeof page[method], 'function', method + ' 未定义');
    }
    assert.equal(page.isAbsAlert({ ruleType: 'absCompanySync' }), true);
    assert.equal(page.isAbsAlert({ ruleType: 'grade' }), false);
});

test('所有附件列表页面显式传业务，债券和基金相同日志 ID 不串业务', async () => {
    for (const prefix of ['security', 'forbidden', 'crmw', 'fund', 'stock']) {
        for (const mode of ['fund', 'stock'].includes(prefix) ? ['_approve', '_detail'] : ['', '_approve', '_detail']) {
            let options;
            function Vue(config) { options = config; }
            const context = vm.createContext({ Vue, window: {}, URLSearchParams, document: { addEventListener() {} } });
            const name = `${prefix}_pool_adjust${mode}`;
            const html = fs.readFileSync(path.join(root, `pages/${name}.html`), 'utf8');
            vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/security_master_diff.js'), 'utf8'), context);
            for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
                if (match[1].trim()) vm.runInContext(match[1], context);
            }
            const requests = [];
            const page = {
                adjustLogId: 7, adjustBatchNo: 'batch7', detailRequestId: 0,
                $set(row, key, value) { row[key] = value; },
                async apiPost(url, body) {
                    requests.push({ url, body });
                    if (url.endsWith('/queryAdjustLogList')) return [{ id: 7, adjustBatchNo: 'batch7' }];
                    return [];
                }
            };
            if (['fund', 'stock'].includes(prefix)) {
                await options.methods.loadDetail.call(page, 'F1');
                assert.ok(!page.pageError, name);
            } else {
                await options.methods.loadLogAttachments.call(page, [{ id: 7 }, { id: 7 }, { id: 8 }, null]);
            }
            const request = requests.find(item => item.url.endsWith('/queryAttachmentList'));
            assert.ok(request, name);
            assert.equal(request.body.businessDomain, ['fund', 'stock'].includes(prefix) ? prefix : 'bond', name);
            assert.deepEqual(Array.from(request.body.adjustLogIds), ['fund', 'stock'].includes(prefix) ? [7] : [7, 8], name);
        }
    }
});

test('审核页优先展示本人待办，仅原演示管理员可展示其他人待办', () => {
    for (const prefix of ['security', 'forbidden', 'crmw', 'fund', 'stock']) {
        let options;
        function Vue(config) { options = config; }
        const context = vm.createContext({ Vue, window: {}, URLSearchParams, document: { addEventListener() {} } });
        const html = fs.readFileSync(path.join(root, `pages/${prefix}_pool_adjust_approve.html`), 'utf8');
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/security_master_diff.js'), 'utf8'), context);
        for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
            if (match[1].trim()) vm.runInContext(match[1], context);
        }
        const first = { stepStatus: 'pending', handlerId: '9' };
        const own = { stepStatus: 'pending', handlerId: '2' };
        const page = { flowStepList: [first, own], loginUser: { userId: '2' }, currentLoginUserId: '2' };
        page.isCurrentHandler = options.methods.isCurrentHandler.bind(page);
        page.isAdminUser = options.methods.isAdminUser.bind(page);
        assert.equal(options.computed.currentPendingStep.call(page), own);
        page.flowStepList = [first];
        assert.equal(options.computed.currentPendingStep.call(page), null);
        for (const userId of ['1', '10000', '10001', '10100']) {
            page.currentLoginUserId = userId;
            page.loginUser.userId = userId;
            assert.equal(page.isAdminUser(), true);
            assert.equal(options.computed.currentPendingStep.call(page), first);
            const adminOwn = { stepStatus: 'pending', handlerId: userId };
            page.flowStepList = [first, adminOwn];
            assert.equal(options.computed.currentPendingStep.call(page), adminOwn);
            page.flowStepList = [first];
        }
        for (const userId of ['2', '9999', '10101', '10000.5', 'abc', '', null]) {
            page.currentLoginUserId = userId;
            page.loginUser.userId = userId;
            assert.equal(page.isAdminUser(), false);
            assert.equal(options.computed.currentPendingStep.call(page), null);
        }
        page.currentLoginUserId = '1';
        page.flowStepList = [{ stepStatus: 'approved', handlerId: '2' }];
        assert.equal(options.computed.currentPendingStep.call(page), null);
        page.flowStepList = null;
        assert.equal(options.computed.currentPendingStep.call(page), null);
    }
});

test('详情和审核页不再读取或维护重复业务授权', () => {
    for (const prefix of ['security', 'forbidden', 'crmw', 'fund', 'stock']) {
        for (const mode of ['approve', 'detail']) {
            const html = fs.readFileSync(path.join(root, `pages/${prefix}_pool_adjust_${mode}.html`), 'utf8');
            assert.doesNotMatch(html, /canManageBusiness|RrsBusiness|queryBusinessDomainList/);
        }
    }
});
