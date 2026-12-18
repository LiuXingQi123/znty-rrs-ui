const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../pages/temp_security_code.html'), 'utf8');
const issuerListUrl = '/api/v1/tempSecurityCode/queryIssuerOptionList';
const issuer = { companyCode: 'C10001', companyFullName: '示例发行主体', registerNumber: '913100000000000001' };
const guarantor = { companyCode: 'C10002', companyFullName: '示例担保人', registerNumber: '913100000000000002' };

// 执行页面脚本，记录真实方法发送的请求
function harness() {
    let options;
    vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
        Vue: function Vue(config) {
            options = config;
        },
        moment: () => ({ format: () => '2026-11-18' })
    });
    const requests = [];
    const page = {
        ...options.data(),
        ...options.methods,
        $refs: { addFormRef: { clearValidate() {}, async validate() {} } },
        $nextTick: callback => callback(),
        $message: { success() {} },
        loadList() {},
        async apiPost(url, body) {
            requests.push({ url, body: JSON.parse(JSON.stringify(body)) });
            if (url === issuerListUrl) {
                return [issuer];
            }
            return { securityTypes: [{ securityType: 'government_bond' }] };
        }
    };
    Object.entries(options.computed || {}).forEach(([key, getter]) => {
        Object.defineProperty(page, key, { get: () => getter.call(page), enumerable: true });
    });
    return { page, requests };
}

test('新增时八个债券标记默认否，提交选择后再次打开恢复默认值', async () => {
    const { page, requests } = harness();
    const fields = ['guarantFlag', 'yxFlag', 'cjFlag', 'privateFlag', 'inrightFlag', 'repurchaseFlag', 'redemptionFlag', 'stdCreditFlag'];
    page.openAddDialog();
    assert.deepEqual(fields.map(field => page.addForm[field]), [0, 0, 0, 0, 0, 0, 0, 0]);
    page.addForm.yxFlag = 1;
    page.addForm.privateFlag = 1;
    page.addForm.repurchaseFlag = 1;
    page.addForm.redemptionFlag = 1;
    page.addForm.stdCreditFlag = 1;
    await page.submitAdd();
    assert.deepEqual(fields.map(field => requests.at(-1).body[field]), [0, 1, 0, 1, 0, 1, 1, 1]);
    page.openAddDialog();
    assert.deepEqual(fields.map(field => page.addForm[field]), [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('弹窗在单选后显示序号，结果以表格滚动展示', () => {
    const dialog = html.split('<el-dialog :title="\'选择\' + issuerPickerLabel"')[1].split('</el-dialog>')[0];
    const columns = [...dialog.matchAll(/<el-table-column[^>]*\blabel="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(columns, ['选择', '序号', '主体代码', '主体全称', '社会统一信用代码']);
    assert.match(dialog, /<el-table-column type="index" label="序号"/);
    assert.match(dialog, /<el-table\b[^>]+\bheight="min\(400px, 42vh\)"/);
    assert.doesNotMatch(dialog, /<el-pagination\b/);
});

test('新增临时代码时非 ABS 显示发行人，选择 ABS 时动态显示权益人', () => {
    const { page } = harness();
    page.addForm.tempSecurityType = 'mtn';
    page.issuerPickerField = 'tempCompanyCode';
    assert.equal(page.addCompanyFieldLabel, '发行人');
    assert.equal(page.issuerPickerLabel, '发行人');

    page.addForm.tempSecurityType = 'abs';
    assert.equal(page.addCompanyFieldLabel, '权益人');
    assert.equal(page.issuerPickerLabel, '权益人');

    page.issuerPickerField = 'guarantorId';
    assert.equal(page.issuerPickerLabel, '担保人');
});

test('担保人只在选是时显示，与发行主体独立确认和提交', async () => {
    assert.match(html, /v-if="item.prop === 'guarantFlag' && addForm.guarantFlag === 1"/);
    const { page, requests } = harness();
    page.openAddDialog();
    await page.openIssuerDialog();
    page.selectPendingIssuer(issuer);
    page.confirmIssuer();

    page.addForm.guarantFlag = 1;
    await page.openIssuerDialog('guarantorId');
    page.selectPendingIssuer(guarantor);
    assert.equal(page.addForm.guarantorId, '');
    page.confirmIssuer();
    assert.equal(page.selectedIssuer, issuer);
    assert.equal(page.selectedGuarantor, guarantor);
    assert.equal(page.addForm.tempCompanyCode, issuer.companyCode);
    await page.openIssuerDialog('guarantorId');
    assert.equal(page.pendingIssuer, guarantor);
    page.selectPendingIssuer(issuer);
    page.issuerDialogVisible = false;
    await page.submitAdd();
    assert.equal(requests.at(-1).body.guarantorId, guarantor.companyCode);
    assert.equal(requests.at(-1).body.tempCompanyCode, issuer.companyCode);
    page.clearGuarantor();
    assert.equal(page.addForm.guarantorId, '');
    assert.equal(page.selectedGuarantor, null);
});

test('打开、筛选和重置只向主体列表接口发送查询条件', async () => {
    const { page, requests } = harness();
    await page.loadOptions();
    page.openAddDialog();
    assert.equal(requests.length, 1);
    await page.openIssuerDialog();
    assert.equal(page.issuerDialogVisible, true);
    assert.deepEqual(page.issuerRows, [issuer]);
    assert.deepEqual(requests.at(-1), {
        url: issuerListUrl,
        body: { companyCode: '', companyFullName: '', registerNumber: '' }
    });

    const filters = { companyCode: 'C10', companyFullName: '示例', registerNumber: '9131' };
    page.issuerFilters = { ...filters };
    await page.searchIssuers();
    assert.deepEqual(requests.at(-1).body, filters);

    await page.resetIssuerSearch();
    assert.deepEqual(requests.at(-1).body, {
        companyCode: '', companyFullName: '', registerNumber: ''
    });
});

test('暂选和取消保留表单原值，确认回填后提交主体代码', async () => {
    const { page, requests } = harness();
    page.openAddDialog();
    await page.openIssuerDialog();

    page.selectPendingIssuer(issuer);
    assert.equal(page.addForm.tempCompanyCode, '');
    assert.equal(page.issuerRowClassName({ row: issuer }), 'issuer-selected');
    page.confirmIssuer();
    assert.equal(page.issuerDialogVisible, false);
    assert.equal(page.addDialogVisible, true);
    assert.equal(page.companyLabel(page.selectedIssuer), '示例发行主体（C10001）');

    await page.openIssuerDialog();
    assert.equal(page.pendingIssuer, issuer);
    page.selectPendingIssuer({ ...issuer, companyCode: 'C10002' });
    assert.equal(page.issuerRowClassName({ row: issuer }), '');
    page.issuerDialogVisible = false;
    assert.equal(page.addForm.tempCompanyCode, 'C10001');

    await page.submitAdd();
    const submitted = requests.at(-1);
    assert.equal(submitted.url, '/api/v1/tempSecurityCode/addTempSecurityCode');
    assert.equal(submitted.body.tempCompanyCode, 'C10001');
    assert.equal('registerNumber' in submitted.body, false);

    page.openAddDialog();
    await page.openIssuerDialog();
    assert.equal(page.pendingIssuer, null);
    page.selectPendingIssuer(issuer);
    page.confirmIssuer();
    page.clearIssuer();
    assert.equal(page.selectedIssuer, null);
    assert.equal(page.addForm.tempCompanyCode, '');
});

test('连续查询时较早的响应不会覆盖当前结果', async () => {
    const { page } = harness();
    let resolveEarlier;
    page.apiPost = (url, body) => body.companyCode === ''
        ? new Promise(resolve => { resolveEarlier = resolve; })
        : Promise.resolve([issuer]);

    const earlier = page.openIssuerDialog();
    page.issuerFilters.companyCode = issuer.companyCode;
    await page.searchIssuers();
    resolveEarlier([]);
    await earlier;

    assert.deepEqual(page.issuerRows, [issuer]);
    assert.equal(page.issuerLoading, false);
});

test('临时代码删除采用永久删除确认，清空当前页后返回上一页', async () => {
    const { page, requests } = harness();
    assert.deepEqual(Array.from(page.statusFilterOptions, item => item.value), ['temporary', 'updated', 'cancelled']);
    const row = { id: 123, status: 'temporary' };
    page.tableData = [row];
    page.pagination.pageIndex = 2;
    let confirmations = 0;
    let reloads = 0;
    page.$confirm = async message => {
        assert.match(message, /永久删除.*临时主档/);
        confirmations++;
    };
    page.loadList = () => reloads++;

    await page.handleDelete(row);

    assert.deepEqual(requests, [{ url: '/api/v1/tempSecurityCode/deleteTempSecurityCode', body: { id: 123 } }]);
    assert.equal(confirmations, 1);
    assert.equal(page.pagination.pageIndex, 1);
    assert.equal(reloads, 1);
});

test('CRMW 转正搜索传入临时证券类型并显示返回的凭证', async () => {
    const { page, requests } = harness();
    page.$refs.updateFormRef = { clearValidate() {} };
    const formalCrmw = { securityCode: 'FORMAL-CRMW.IB', securityType: 'crmw' };
    page.apiPost = async (url, body) => {
        requests.push({ url, body: JSON.parse(JSON.stringify(body)) });
        return [formalCrmw];
    };

    page.openUpdateDialog({ id: 2, tempSecurityType: 'crmw' });
    await page.searchFormalSecurityOptions('正式');

    assert.deepEqual(requests.at(-1), {
        url: '/api/v1/tempSecurityCode/queryFormalSecurityOptionList',
        body: { securityKeyword: '正式', tempSecurityType: 'crmw' }
    });
    assert.deepEqual(page.formalSecurityOptions, [formalCrmw]);
    assert.equal(page.formalSecurityLoading, false);
});

test('列表表格与更新弹窗完整展示权益人、担保人及八个债券标志', () => {
    const tableBlock = html.split('ref="tempSecurityTableRef"')[1].split('</el-table>')[0];
    const tableLabels = [...tableBlock.matchAll(/<el-table-column[^>]*\blabel="([^"]+)"/g)].map(match => match[1]);
    for (const label of ['权益人', '是否担保', '担保人', '是否永续', '是否次级', '是否私募', '是否含权', '是否回售', '是否赎回', '是否标准信用债']) {
        assert.ok(tableLabels.includes(label), `列表缺少列：${label}`);
    }
    const updateTimeIdx = tableLabels.indexOf('更新时间');
    const actionIdx = tableLabels.indexOf('操作');
    const flagCols = ['是否担保', '是否永续', '是否次级', '是否私募', '是否含权', '是否回售', '是否赎回', '是否标准信用债'];
    assert.deepEqual(tableLabels.slice(updateTimeIdx + 1, actionIdx), flagCols);

    const updateDialog = html.split('<el-dialog title="更新正式证券"')[1].split('</el-dialog>')[0];
    assert.match(updateDialog, /<el-radio-group :value="updateForm\[item\.prop\]" disabled>/);
    assert.match(updateDialog, /v-if="item\.prop === 'guarantFlag' && updateForm\.guarantFlag === 1"/);

    const { page } = harness();
    page.$refs.updateFormRef = { clearValidate() {} };
    page.openUpdateDialog({
        id: 10,
        tempSecurityType: 'abs',
        tempAbsIssuer: '示例发行人',
        tempAbsIssuerCode: 'C10001',
        tempRightsHolder: '示例权益人',
        tempRightsHolderCode: 'C10009',
        guarantFlag: 1,
        guarantor: '示例担保人',
        guarantorId: 'C10002',
        yxFlag: 0,
        cjFlag: 1,
        privateFlag: 1,
        inrightFlag: 0,
        repurchaseFlag: 1,
        redemptionFlag: 0,
        stdCreditFlag: 1
    });
    assert.equal(page.updateForm.tempIssuerDisplay, '示例发行人（C10001）');
    assert.equal(page.updateForm.tempRightsHolderDisplay, '示例权益人（C10009）');
    assert.equal(page.updateForm.guarantFlag, 1);
    assert.equal(page.updateForm.guarantorDisplay, '示例担保人（C10002）');
    assert.equal(page.updateForm.yxFlag, 0);
    assert.equal(page.updateForm.cjFlag, 1);
    assert.equal(page.updateForm.privateFlag, 1);
    assert.equal(page.updateForm.inrightFlag, 0);
    assert.equal(page.updateForm.repurchaseFlag, 1);
    assert.equal(page.updateForm.redemptionFlag, 0);
    assert.equal(page.updateForm.stdCreditFlag, 1);
    assert.equal(page.flagText(1), '是');
    assert.equal(page.flagText(0), '否');
    assert.equal(page.flagText(null), '');
});
