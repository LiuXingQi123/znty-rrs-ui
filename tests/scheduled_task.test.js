// 运行方式：node --test tests/scheduled_task.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadPage() {
    const html = fs.readFileSync(path.join(__dirname, '../pages/scheduled_task.html'), 'utf8');
    let options;
    const context = vm.createContext({
        Vue: function(config) { options = config; },
        window: { RrsAuth: { getCurrentUser: () => ({ userId: '1', userName: '测试用户' }) } },
    });
    for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
        if (match[1].trim()) vm.runInContext(match[1], context);
    }
    const page = {
        ...options.data(),
        ...options.methods,
        $nextTick: callback => callback(),
        $refs: {},
    };
    Object.defineProperty(page, 'paramPoolIdLabels', {
        get: () => options.computed.paramPoolIdLabels.call(page),
    });
    return page;
}

const fullDefaults = { poolIds: [], exportEmptyPool: true, exportPoolWithoutHsName: false, outputDir: null };
const incrementDefaults = { ...fullDefaults, initialStartTime: null };

test('参数说明命中任一 Demo 风险池时展示完整的四池对照', () => {
    const page = loadPage();
    const labels = ['15（债券禁止库）', '16（观察池）', '17（黑名单质押库）', '23（重点观察名单）'];
    for (const poolId of [15, 16, 17, 23]) {
        const paramJson = JSON.stringify({ poolIds: [poolId] });
        page.openConfigDialog({ paramHelp: '参数示例：' + paramJson, paramJson });
        assert.deepEqual(Array.from(page.paramPoolIdLabels), labels);
        assert.equal(page.configForm.paramJson, `{\n  "poolIds": [${poolId}]\n}`);
    }
});

test('CRMW 库单独识别，和 Demo 风险池同现时一并展示', () => {
    const page = loadPage();
    page.openConfigDialog({ paramHelp: '扫描 18（CRMW库）' });
    assert.deepEqual(Array.from(page.paramPoolIdLabels), ['18（CRMW库）']);
    page.openConfigDialog({ paramHelp: '扫描 18 和 15' });
    assert.deepEqual(Array.from(page.paramPoolIdLabels), [
        '15（债券禁止库）', '16（观察池）', '17（黑名单质押库）', '18（CRMW库）', '23（重点观察名单）',
    ]);
    page.openConfigDialog({ paramHelp: '无需池参数' });
    assert.deepEqual(Array.from(page.paramPoolIdLabels), []);
});

test('配置弹窗在扩展参数为空时显示全部可编辑的默认值', () => {
    const page = loadPage();
    page.openConfigDialog({
        taskCode: 'hs_pool_full_excel_export',
        paramJson: null,
        paramDefaults: fullDefaults,
    });
    assert.equal(page.configVisible, true);
    assert.deepEqual(JSON.parse(page.configForm.paramJson), fullDefaults);
    page.openConfigDialog({ taskCode: 'hs_pool_increment_excel_export', paramDefaults: incrementDefaults });
    assert.deepEqual(JSON.parse(page.configForm.paramJson), incrementDefaults);
});

test('配置弹窗补齐缺失字段，保留已有参数并保存编辑后的值', async () => {
    const page = loadPage();
    const row = {
        taskCode: 'hs_pool_increment_excel_export',
        paramJson: '{"initialStartTime":"2026-01-01 00:00:00","poolIds":[15],"exportEmptyPool":false}',
        paramDefaults: incrementDefaults,
    };
    page.openConfigDialog(row);
    const params = JSON.parse(page.configForm.paramJson);
    assert.deepEqual(params, {
        ...incrementDefaults, initialStartTime: '2026-01-01 00:00:00', poolIds: [15], exportEmptyPool: false,
    });
    assert.equal(JSON.parse(row.paramJson).exportPoolWithoutHsName, undefined);

    params.exportPoolWithoutHsName = true;
    page.configForm.paramJson = JSON.stringify(params);
    let pendingSave;
    let savedConfig;
    page.$refs.configFormRef = { validate: callback => { pendingSave = callback(true); } };
    page.$message = { success() {} };
    page.apiPost = async (url, body) => {
        assert.equal(url, '/api/v1/scheduledTask/editTask');
        savedConfig = body;
    };
    page.loadTaskList = async () => {};
    page.submitConfig();
    await pendingSave;
    assert.deepEqual(JSON.parse(savedConfig.paramJson), params);
    assert.equal(savedConfig.paramJson, page.formatParamJson(params));
    assert.match(savedConfig.paramJson, /"poolIds": \[15\]/);
});

test('已保存的开关值和无法解析的原文保持可见', () => {
    const page = loadPage();
    const paramDefaults = { exportPoolWithoutHsName: false };
    for (const [paramJson, expected] of [
        ['{ "exportPoolWithoutHsName": true }', JSON.stringify({ exportPoolWithoutHsName: true }, null, 2)],
        ['{', '{'],
        ['null', 'null'],
        ['[1]', '[1]'],
    ]) {
        page.openConfigDialog({ paramJson, paramDefaults });
        assert.equal(page.configForm.paramJson, expected);
    }
    page.openConfigDialog({ paramJson: '' });
    assert.equal(page.configForm.paramJson, '');
});
