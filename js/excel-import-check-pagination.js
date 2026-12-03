// 初始化校验结果和提交确认使用的搜索条件
function createExcelImportCheckSearch() {
    return { checkObjectName: '', checkObjectCode: '', checkPoolName: '' }
}

// 把调整对象名称和代码合成一条展示文字
function formatExcelImportObject(name, code) {
    return name && code && name !== code ? `${name}（${code}）` : name || code || ''
}

window.ExcelImportCheckPagination = {
    // 初始化分页、搜索和跨页勾选状态
    data() {
        return {
            importPageSizes: [5, 10, 20, 50, 100, 500, 1000, 2000, 4000], // 导入相关列表可选页大小
            checkPage: { pageIndex: 1, pageSize: 5, total: 0 }, // 校验结果分页
            flowPage: { pageIndex: 1, pageSize: 5, total: 0 }, // 提交流程分页
            flowPageRows: [], // 仅保留弹窗当前页的校验项
            expandedFlowId: '', // 弹窗中展开的流程
            checkFilter: '', // 校验状态筛选
            checkSearch: createExcelImportCheckSearch(), // 校验结果搜索框输入
            appliedCheckSearch: {}, // 当前校验结果正在使用的查询条件
            flowSearch: createExcelImportCheckSearch(), // 提交确认搜索框输入
            appliedFlowSearch: {}, // 当前提交确认正在使用的查询条件
            checkPageLoading: false, // 加载校验结果页
            flowPageLoading: false, // 加载流程确认页
            checkSelectAll: true, // 默认选择整批通过项
            checkSelectionIds: new Set(), // 全选的例外或逐项模式的选择
            flowEdits: {}, // 按校验项 ID 保存跨页流程改选
        }
    },
    computed: {
        // 有校验版本时使用服务端分页
        usesPagedChecks() {
            return !!this.task.checkVersion
        },
        // 取得整批校验结果数
        checkTotal() {
            return this.usesPagedChecks ? this.checkPassedTotal + Number(this.task.checkFailCount || 0) : this.checkItems.length
        },
        // 取得整批可调整项数
        checkPassedTotal() {
            return Number(this.task.checkPassCount || 0)
        },
        // 按全选或逐项勾选模式统计已选数量
        pagedSelectedCount() {
            return this.checkSelectAll ? this.checkPassedTotal - this.checkSelectionIds.size : this.checkSelectionIds.size
        },
        // 找出已勾选但仍需选择流程的校验项
        pagedPendingFlowIds() {
            return (this.task.missingFlowIds || []).filter(id => !this.flowEdits[id] && this.isPagedCheckSelected(id))
        },
        // 取得提交弹窗中的流程主项
        dialogManualItems() {
            if (this.usesPagedChecks) return this.flowPageRows.filter(row => this.isManualItem(row))
            return this.$options.assetImport ? this.validManualCheckItems : this.selectedManualCheckItems
        },
        // 取得提交弹窗当前页的配套调整项
        dialogCompanionItems() {
            return this.flowPageRows.filter(row => !this.isManualItem(row))
        },
    },
    methods: {
        // 清空校验结果和提交弹窗的分页、搜索及勾选状态
        resetCheckPaging() {
            this.checkPage = { pageIndex: 1, pageSize: this.checkPage.pageSize, total: 0 }
            this.flowPage = { pageIndex: 1, pageSize: this.flowPage.pageSize, total: 0 }
            this.flowPageRows = []
            this.expandedFlowId = ''
            this.checkPageLoading = false
            this.flowPageLoading = false
            this.checkFilter = ''
            this.checkSearch = createExcelImportCheckSearch()
            this.appliedCheckSearch = {}
            this.flowSearch = createExcelImportCheckSearch()
            this.appliedFlowSearch = {}
            this.checkSelectAll = true
            this.checkSelectionIds = new Set()
            this.flowEdits = {}
        },
        // 按当前勾选模式判断一条校验项是否选中
        isPagedCheckSelected(id) {
            return this.checkSelectAll !== this.checkSelectionIds.has(id)
        },
        // 更新单条校验项的跨页勾选状态
        setPagedCheckSelected(id, selected) {
            const ids = new Set(this.checkSelectionIds)
            if (this.checkSelectAll === selected) ids.delete(id)
            else ids.add(id)
            this.checkSelectionIds = ids
        },
        // 更新本页可调整项的勾选状态
        setPagedPageSelected(selected) {
            const ids = new Set(this.checkSelectionIds)
            this.checkItems.filter(row => row.canAdjust).forEach(row => {
                if (this.checkSelectAll === selected) ids.delete(row.checkResultId)
                else ids.add(row.checkResultId)
            })
            this.checkSelectionIds = ids
        },
        // 记录改选的流程，供翻页后恢复及提交时使用
        recordPagedFlow(row, option) {
            if (!row.checkResultId || !option) return
            this.$set(this.flowEdits, row.checkResultId, {
                resultId: row.checkResultId,
                flowId: option.flowId == null ? null : option.flowId,
                flowKey: option.flowKey == null ? null : option.flowKey,
                flowType: option.flowType == null ? null : option.flowType,
            })
            // 同一项同时显示在当前校验页和确认页时，同步已选流程
            const other = (this.flowPageRows.includes(row) ? this.checkItems : this.flowPageRows)
                .find(item => item.checkResultId === row.checkResultId)
            if (other) this.restorePagedFlow(other)
        },
        // 用已记录的候选流程恢复当前行的选择
        restorePagedFlow(row) {
            const edit = this.flowEdits[row.checkResultId]
            if (!edit) return
            const option = row.flowOptions.find(candidate => candidate.selectable
                && (candidate.flowId == null ? null : candidate.flowId) === edit.flowId
                && (candidate.flowKey == null ? null : candidate.flowKey) === edit.flowKey
                && (candidate.flowType == null ? null : candidate.flowType) === edit.flowType)
            if (!option) return
            if (this.$options.assetImport) row.selectedFlowOptionKey = option.optionKey
            else row.selectedFlowKey = option.optionKey
            this.handleRowFlowChange(row, false)
        },
        // 整理提交时所需的校验版本、勾选范围及流程改选
        pagedSelectionRequest() {
            return {
                checkVersion: this.task.checkVersion,
                selectAllResults: this.checkSelectAll,
                selectionResultIds: Array.from(this.checkSelectionIds),
                flowChoices: Object.values(this.flowEdits),
            }
        },
        // 按来源行汇总配套项，显示来源主项身份或默认流程
        pagedCompanionGroups() {
            const groups = new Map()
            for (const row of this.dialogCompanionItems) {
                if (!groups.has(row.sourceItemId)) {
                    const primary = row.sourceCheckPrimary
                    const followsSelection = primary ? primary.selected : this.checkSelectAll && !this.checkSelectionIds.size
                    const options = primary && primary.flowOptions || []
                    const target = primary ? formatExcelImportObject(primary.securityName || primary.securityShortName, primary.securityCode) : ''
                    const certificate = primary ? formatExcelImportObject(primary.crmwName, primary.crmwScode) : ''
                    groups.set(row.sourceItemId, {
                        sourceItemId: row.sourceItemId,
                        rows: [],
                        followsSelection,
                        primaryLabel: [certificate, target].filter(Boolean).join(' / '),
                        flow: options.find(option => option.recommended && option.selectable !== false)
                            || options.find(option => option.selectable !== false),
                    })
                }
                groups.get(row.sourceItemId).rows.push(row)
            }
            return Array.from(groups.values())
        },
        // 按当前分页和筛选条件加载校验结果或提交确认项
        async loadCheckResults(confirmation = false) {
            if (!this.usesPagedChecks || !this.impId) return
            const page = confirmation ? this.flowPage : this.checkPage
            const batchId = this.impId
            const version = this.task.checkVersion
            const loadingKey = confirmation ? 'flowPageLoading' : 'checkPageLoading'
            const index = page.pageIndex
            const size = page.pageSize
            const filter = confirmation ? '' : this.checkFilter
            const search = confirmation ? this.appliedFlowSearch : this.appliedCheckSearch
            this[loadingKey] = true
            try {
                // 1. 提交确认页按跨页勾选范围查询
                const selection = confirmation ? {
                    selectAllResults: this.checkSelectAll,
                    selectionResultIds: Array.from(this.checkSelectionIds),
                } : {}
                const result = await this.apiPost(this.$options.importApi + '/queryCheckPage', Object.assign(selection, search, {
                    impId: batchId,
                    checkVersion: version,
                    pageIndex: index,
                    pageSize: size,
                    checkFilter: filter,
                    flowConfirmation: confirmation,
                }))
                // 2. 返回时核对批次、版本和查询条件，避免较早的请求覆盖当前页
                if (this.impId !== batchId || this.task.checkVersion !== version
                    || page !== (confirmation ? this.flowPage : this.checkPage) || index !== page.pageIndex
                    || size !== page.pageSize || search !== (confirmation ? this.appliedFlowSearch : this.appliedCheckSearch)
                    || (!confirmation && filter !== this.checkFilter)) return
                // 3. 恢复改选的流程，再更新当前列表和总数
                const rows = this.normalizeCheckItems((result && result.records) || [])
                rows.forEach(row => this.restorePagedFlow(row))
                if (confirmation) this.flowPageRows = rows
                else this.checkItems = rows
                page.total = (result && result.total) || 0
            } catch (e) {
                this.$message.error({ message: e, duration: 10000, showClose: true })
            } finally {
                if (page === (confirmation ? this.flowPage : this.checkPage)
                    && index === page.pageIndex && size === page.pageSize) this[loadingKey] = false
            }
        },
        // 切换校验结果页
        handleCheckPageChange(index) {
            if (index === this.checkPage.pageIndex && this.checkPageLoading) return
            this.checkPage.pageIndex = index
            return this.loadCheckResults()
        },
        // 修改校验结果页大小并回到第一页
        handleCheckSizeChange(size) {
            this.checkPage.pageSize = size
            return this.handleCheckPageChange(1)
        },
        // 切换提交确认页并收起展开的流程
        handleFlowPageChange(index) {
            if (index === this.flowPage.pageIndex && this.flowPageLoading) return
            this.flowPage.pageIndex = index
            this.expandedFlowId = ''
            return this.loadCheckResults(true)
        },
        // 修改提交确认页大小并回到第一页
        handleFlowSizeChange(size) {
            this.flowPage.pageSize = size
            this.flowPage.pageIndex = 1
            this.expandedFlowId = ''
            return this.loadCheckResults(true)
        },
        // 应用查询条件并从第一页读取结果
        searchCheckResults(confirmation = false) {
            if (confirmation ? this.flowPageLoading : this.checkPageLoading) return
            const input = confirmation ? 'flowSearch' : 'checkSearch'
            const query = confirmation ? 'appliedFlowSearch' : 'appliedCheckSearch'
            this[query] = Object.assign({}, this[input])
            return confirmation ? this.handleFlowPageChange(1) : this.handleCheckPageChange(1)
        },
        // 清空查询条件并重新加载第一页
        resetCheckSearch(confirmation = false) {
            const input = confirmation ? 'flowSearch' : 'checkSearch'
            this[input] = createExcelImportCheckSearch()
            return this.searchCheckResults(confirmation)
        },
    },
}
