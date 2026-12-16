// 保留当前整页数据，只把视口附近的行交给 Element 表格渲染
Vue.component('excel-table-window', {
    props: {
        // 当前整页数据列表
        rows: {
            type: Array,
            required: true,
        },
        // 原页局部刷新时是否保留滚动位置和行高
        preservePosition: {
            type: Boolean,
            default: false,
        },
        // 未测量行的默认预估高度（像素）
        estimatedHeight: {
            type: Number,
            default: 48,
        },
    },
    data() {
        return {
            start: 0, // 当前渲染窗口的起始行下标
            end: 24,  // 当前渲染窗口的结束行下标（不含）
        }
    },
    computed: {
        // 截取当前视口及上下缓冲范围内的行交给表格渲染
        visibleRows() {
            return this.rows.slice(this.start, this.end)
        },
    },
    watch: {
        // 整页数据变化时重置或按需保留滚动窗口
        rows: 'resetWindow',
    },
    // 挂载后绑定表格滚动容器与尺寸监听，并初始化窗口
    mounted() {
        // 1. 获取 Element 表格的滚动视口与实际表体
        this.viewport = this.$el.querySelector('.el-table__body-wrapper')
        this.bodyTable = this.viewport.querySelector('.el-table__body')
        // 2. 监听滚动和容器尺寸变化，及时更新可见行窗口
        this.viewport.addEventListener('scroll', this.scheduleWindow, { passive: true })
        this.observer = new ResizeObserver(this.scheduleWindow)
        this.observer.observe(this.viewport)
        this.observer.observe(this.bodyTable)
        // 3. 初始化首屏行高预估与可见范围
        this.resetWindow()
    },
    // 销毁前清理滚动监听、尺寸监听与未执行的动画帧
    beforeDestroy() {
        if (!this.viewport) return
        this.viewport.removeEventListener('scroll', this.scheduleWindow)
        this.observer.disconnect()
        this.cancelScheduledWindow()
    },
    methods: {
        // 取消尚未执行的窗口重算帧，避免旧滚动回调覆盖新页状态
        cancelScheduledWindow() {
            if (this.frame && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(this.frame)
            }
            this.frame = null
        },
        // 换页后清空旧行高度和滚动位置，先按普通行的高度预估
        resetWindow(rows, previous) {
            if (!this.viewport) return
            // 1. 保存评级主体后仍在原页时，保留滚动位置和已测量的行高
            if (this.preservePosition && previous && previous.length === rows.length
                && rows[this.start] && rows[this.start].id === previous[this.start].id) {
                this.scheduleWindow()
                return
            }
            // 2. 取消旧的动画帧与延迟测量，先清零占位高度再回到表头
            this.cancelScheduledWindow()
            this.windowSeq = (this.windowSeq || 0) + 1
            this.viewport.style.setProperty('--rows-before', '0px')
            this.viewport.style.setProperty('--rows-after', '0px')
            this.viewport.scrollTop = 0
            this.heights = new Array(this.rows.length).fill(this.estimatedHeight)
            this.offsets = [0]
            this.updateOffsets(0)
            // 3. 50 行以内的小页直接全量渲染，不启用窗口裁剪和占位留白
            if (this.rows.length <= 50) {
                this.start = 0
                this.end = this.rows.length
                return
            }
            this.updateWindow()
        },
        // 从指定下标起递推更新每行之前的累计高度（offsets[i] 为第 i 行顶部位置）
        updateOffsets(from) {
            for (let i = from; i < this.heights.length; i++) {
                this.offsets[i + 1] = this.offsets[i] + this.heights[i]
            }
        },
        // 二分查找指定滚动位置对应的行下标
        rowAt(position) {
            let left = 0
            let right = this.heights.length
            // 找到第一个底部偏移大于滚动位置的行
            while (left < right) {
                const mid = (left + right) >>> 1
                if (this.offsets[mid + 1] <= position) left = mid + 1
                else right = mid
            }
            return left
        },
        // 合并同一帧内的滚动和尺寸变化，每帧只重算一次窗口
        scheduleWindow() {
            if (this.frame || this.rows.length <= 50) return
            this.frame = requestAnimationFrame(() => {
                this.frame = null
                this.updateWindow()
            })
        },
        // 根据当前滚动区域计算可见窗口，上下各预留缓冲行以减少滚动闪烁
        updateWindow() {
            if (!this.viewport) return
            // 1. 小页始终展示全部行并清空上下占位
            if (this.rows.length <= 50) {
                this.start = 0
                this.end = this.rows.length
                this.viewport.style.setProperty('--rows-before', '0px')
                this.viewport.style.setProperty('--rows-after', '0px')
                return
            }
            // 2. 读取当前视口上下边界，容器暂未完成布局时按 10 行高度兜底
            const top = this.viewport.scrollTop
            const viewHeight = this.viewport.clientHeight || this.estimatedHeight * 10
            const bottom = top + viewHeight
            const atBottom = top > 0 && bottom >= this.viewport.scrollHeight - 1
            // 3. 上下各预留几行作为缓冲，等待 DOM 更新后按序号校验再测量真实行高
            const seq = (this.windowSeq = (this.windowSeq || 0) + 1)
            this.start = Math.max(0, this.rowAt(top) - 5)
            this.end = Math.min(this.rows.length, this.rowAt(bottom) + 6)
            this.$nextTick(() => this.measureRows(atBottom, seq))
        },
        // 按实际渲染高度修正上下占位留白，避免多行说明撑高后阅读位置跳动
        measureRows(atBottom, seq) {
            if (!this.viewport || !this.viewport.isConnected || seq !== this.windowSeq) return
            // 1. 记录视口顶部锚点行及其修正前的偏移量
            const top = this.viewport.scrollTop
            const anchor = this.rowAt(top)
            const previous = this.offsets[anchor]
            let changed = false
            // 2. 读取当前已挂载 DOM 行的真实高度，有明显变化时更新高度表和累计偏移
            const rows = this.bodyTable.rows
            const count = Math.min(rows.length, this.heights.length - this.start)
            for (let i = 0; i < count; i++) {
                const height = rows[i].getBoundingClientRect().height
                const index = this.start + i
                if (height && Math.abs(this.heights[index] - height) > 0.5) {
                    this.heights[index] = height
                    changed = true
                }
            }
            if (changed) this.updateOffsets(this.start)
            // 3. 通过 CSS 变量撑开上下未挂载行的占位高度
            this.viewport.style.setProperty('--rows-before', this.offsets[this.start] + 'px')
            this.viewport.style.setProperty('--rows-after', (this.offsets[this.rows.length] - this.offsets[this.end]) + 'px')
            // 4. 拖到最底部时贴底对齐，否则按锚点偏移差修正滚动位置并继续校准窗口
            if (atBottom) {
                this.viewport.scrollTop = Math.max(0, this.viewport.scrollHeight - this.viewport.clientHeight)
            } else if (changed) {
                this.viewport.scrollTop = Math.max(0, top + this.offsets[anchor] - previous)
            }
            if (changed) this.scheduleWindow()
        },
    },
    // 渲染虚拟窗口外层容器，并通过作用域插槽把可见行传给内部表格
    render(createElement) {
        return createElement('div', { class: 'excel-table-window' },
            this.$scopedSlots.default({ visibleRows: this.visibleRows }))
    },
})
