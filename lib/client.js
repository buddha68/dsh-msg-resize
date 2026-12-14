// dsh-msg-resize — 消息区自由缩放 + 任意摆位（Client 半）v3.0.1（2026-12-14）
//
// 需求演进：
//   1.0（上午）：按住右下角手柄改宽/改高，输入框宽度跟随、高度不变。
//   1.1（10:0x）：修「手柄看不见」（注入样式表被清空后缓存不重写）。
//   2.0：需求「把整体移动到任意位置，只要不出屏幕」
//       → 整块对话变成**浮窗**：位置 x/y + 尺寸 宽/高 都能拖，钳制在视口内。
//       同时解决与 dsh-chat-drag 手柄重叠：本插件接管对话页的移动，chat-drag 在
//       对话页让位（样式层面把 --dd-x/--dd-y 归零并隐藏它的 ⠿），新建会话页不受影响。
//   3.0（2026-12-14）：现代化无柄交互——
//       → 彻底移除右上 ⠿ / 右下 ⤡ 两个 26×26 可见柄；
//       → 移动＝按住浮窗顶部拖动条（平时全透明，hover 显 grab 光标 + 细胶囊指示条）；
//       → 缩放＝悬停四条边/四个角自动出现双向光标，8 向自由调整；
//       → e 边热区内侵仅 2px，避让右侧纵向滚动条；拖动中全局锁光标/禁选中；
//       → 双击拖动条复位位置、双击边/角复位尺寸；wheel 全部穿透给消息滚动。
//   3.0.1（2026-12-14，反馈「拖右边时右侧抖动」）：面板宽度落在约 1102~1418 区间（随宿主变量而定）时每帧振荡。
//       根因是宿主按面板 clientWidth 回写 --dsh-conversation-viewport-width，并用它驱动面板的
//       padding-inline-end；content-box 下这段 padding 会把固定宽度的面板撑宽，形成回路。
//       修法：关掉该 padding 并把面板改为 border-box，断开回路（面板宽度从此精确等于 bw）。
//
// 真机实勘（2026-11-04，网页版实测）：
//   - 对话整块 [class$="_scrollBody"]：高 1240/691（内部才是滚动容器）→ 浮窗容器
//   - 消息列 [class$="_column"]、输入卡 [class*="_composerStack"] [class$="_card"]
//     不在同一容器，宽度必须「两边一起改」（差 32px＝输入卡内边距）
//   - 输入框座 [class$="_composerSeat"] 是 sticky，跟容器下沿走 ⇒ 容器变浮窗后自动跟随
//   - 实测试验：scrollBody 改 position:fixed + left/top/width/height → 整块（消息＋输入框）
//     一起搬走，内部滚动照常；祖先无 transform/filter ⇒ fixed 不被劫持
//
// 设计纪律（沿用 dsh-chat-drag 止损套路）：
//  1. 不碰 React：样式全走注入样式表 + 自有热区节点，不写宿主节点内联 style。
//  2. 不碰 DOM 结构：只读几何 + 追加自己的热区。
//  3. 失败惯性：靶点找不到就什么都不做；异常只 console.warn。
//  4. 靶点用 CSS-modules 哈希后缀匹配（[class$="_column"]），跨构建稳定。
//  5. 持久化 localStorage 单键（v2，{bw,bh,x,y} 与 v2.6.1 完全兼容）；双击复位。
//  6. 窄屏（< 720px）自动撤下全部 9 个热区（存档保留）。
//  7. 全程 ES5 语法（var/function），无外部依赖。
window.__ModuleLoader__.load({
	id: "dsh-msg-resize",
	factory: function (require) {
		var module = { exports: {} };
		var exports = module.exports;

		var TAG = "[msg-resize]";
		var STYLE_ID = "dsh-msg-resize-style";
		var DRAGBAR_ID = "dsh-msg-resize-dragbar"; // 顶部拖动条
		var EDGE_PREFIX = "dsh-msg-resize-edge-"; // 缩放热区：edge-{dir}，dir ∈ n/s/w/e/nw/ne/sw/se
		var OLD_GRIP_RESIZE = "dsh-msg-resize-grip"; // v2.x 旧柄：启动时主动清理
		var OLD_GRIP_MOVE = "dsh-msg-resize-move";
		var STORE_V2 = "dshMsgResize.v2";
		var STORE_V1 = "dshMsgResize.v1";
		var PAD = 96; // 面板左右留白合计（每侧 48）
		var CARD_GAP = 32; // 输入卡比消息列宽 32px（真机实测 744 vs 712）
		var MIN_BW = 460;
		var MIN_BH = 320;
		var DEFAULT_BW = 808; // 默认面板宽＝原生消息列 712 + 96
		var EDGE = 8; // 离视口边缘留 8px，保证「不出屏幕」
		var NARROW = 720;
		var EDGE_HIT = 8; // 边热区厚度
		var CORNER_HIT = 14; // 角热区边长
		var DRAGBAR_H = 18; // 顶部拖动条高度
		var DIRS = ["n", "s", "w", "e", "nw", "ne", "sw", "se"];
		var GEN_KEY = "__dshMsgResizeGen"; // 全局代际号：热更后旧实例发现代际变了就自停
		var DRAG_ATTR = "data-dsh-msg-resize-drag"; // 拖动中挂在 html 上的属性（值为方向光标）

		var state = {
			started: false,
			gen: 0,
			bw: null, // 面板宽
			bh: null, // 面板高
			x: null, // 面板左上角（视口坐标）
			y: null,
			drag: null, // { kind, dir, pointerId, startX, startY, x, y, bw, bh, right, bottom, pane }
			dragbar: null, // 顶部拖动条节点
			edges: {}, // { dir: 节点 }
			style: null,
			pane: null, // 窗格快照 {left,top,width,height}：top 只在启动/resize 时量，其余实时算
			paneTop: null, // 窗格顶（标签栏下沿），只在样式未写入时量一次
			timer: 0,
			ro: null
		};

		function currentGen() {
			return (typeof window !== "undefined" && window[GEN_KEY]) || 0;
		}

		function stale() {
			return state.gen !== currentGen();
		}

		function log() {
			try {
				console.warn.apply(console, [TAG].concat([].slice.call(arguments)));
			} catch (err) {}
		}

		function clamp(v, lo, hi) {
			if (!Number.isFinite(v)) return lo;
			var top = Math.max(lo, hi);
			return Math.max(lo, Math.min(Math.round(v), top));
		}

		// ── 靶点 ──────────────────────────────────────────────
		// 桌面版（Electron，0.2.2-rc.1）实测坑：皮肤/背景类插件会给命中元素**追加类名**，
		// 例如 centerCol 变成 "mP3x-q_centerCol dab-center-flat" —— 属性后缀 [class$="_centerCol"]
		// 直接匹配不到（属性值以 dab-center-flat 结尾），refreshPane() 拿不到窗格就整条插件静默不干活。
		// 故先按后缀匹配（精确、web 行为不变），失败再按「类名包含」匹配兜底。
		function findOne(suffix) {
			try {
				var el = document.querySelector('[class$="_' + suffix + '"]');
				if (el) return el;
				return document.querySelector('[class*="_' + suffix + '"]');
			} catch (err) {
				return null;
			}
		}
		function findColumn() {
			return findOne("column");
		}
		function findScrollBody() {
			return findOne("scrollBody");
		}
		function findSeat() {
			return findOne("composerSeat");
		}
		function findViewArea() {
			return findOne("viewArea");
		}

		function active() {
			return (
				typeof window !== "undefined" &&
				window.innerWidth >= NARROW &&
				Boolean(findColumn()) &&
				Boolean(findScrollBody())
			);
		}

		function fallbackPane() {
			return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
		}

		// 只量「窗格顶」：临时清空自己的样式读一次对话块的自然 top（标签栏下沿），
		// 量完立刻还原。运行期只在启动/window resize 时走这里，绝不在拖拽中清样式
		// （v2.6 抖动根因：拖动中反复清/恢复样式，宿主重排让面板在原生位与浮窗位之间跳）。
		function measurePaneTop() {
			var body = findScrollBody();
			if (!body) return null;
			var saved = state.style ? state.style.textContent : "";
			var top = null;
			try {
				if (state.style) state.style.textContent = "";
				top = body.getBoundingClientRect().top;
			} catch (err) {
				log("量窗格顶失败（忽略）", err && err.message);
			} finally {
				if (state.style) state.style.textContent = saved;
			}
			if (!(top > 0) || top > window.innerHeight - 100) return null;
			return Math.round(top);
		}

		// 窗格实时算：左右/下沿取 centerCol 当前矩形（左栏收展会变），顶沿用启动时量的值。
		// 全程不碰自己的样式表 ⇒ 不会触发宿主重排，也就没有来回跳。
		function refreshPane() {
			var col = findOne("centerCol");
			if (!col) return;
			var r = col.getBoundingClientRect();
			if (r.width < 200) return;
			if (state.paneTop === null) {
				var top = measurePaneTop();
				if (top === null) return;
				state.paneTop = top;
			}
			state.pane = { left: r.left, top: state.paneTop, width: r.width, height: r.bottom - state.paneTop };
		}

		function paneRect() {
			refreshPane();
			return state.pane || fallbackPane();
		}

		// 活动范围＝对话内容窗格（不压左侧栏、不压顶部标签栏），留 8px 边
		function bounds() {
			var pane = paneRect();
			var minX = Math.round(pane.left + EDGE);
			var minY = Math.round(pane.top + EDGE);
			var maxX = Math.round(pane.left + pane.width - state.bw - EDGE);
			var maxY = Math.round(pane.top + pane.height - state.bh - EDGE);
			if (maxX < minX) maxX = minX;
			if (maxY < minY) maxY = minY;
			return { minX: minX, maxX: maxX, minY: minY, maxY: maxY };
		}

		function sizeBounds() {
			var pane = paneRect();
			var maxBw = Math.max(MIN_BW, Math.round(pane.left + pane.width - state.x - EDGE));
			var maxBh = Math.max(MIN_BH, Math.round(pane.top + pane.height - state.y - EDGE));
			return { maxBw: maxBw, maxBh: maxBh };
		}

		// ── 默认几何（没有存档时）：面板默认＝原生列宽 808 × 窗格高，水平居中 ──
		function defaults() {
			var pane = paneRect();
			var bw = clamp(Math.min(pane.width, DEFAULT_BW), MIN_BW, Math.max(MIN_BW, pane.width - EDGE * 2));
			// 默认高度留出上下余量，保证一开始就能上下搬（否则满高时纵向无处可去）
			var bh = clamp(Math.round(pane.height * 0.86), MIN_BH, Math.max(MIN_BH, pane.height - 40));
			var x = clamp(pane.left + (pane.width - bw) / 2, pane.left + EDGE, pane.left + pane.width - bw - EDGE);
			var y = clamp(pane.top + (pane.height - bh) / 2, pane.top + EDGE, pane.top + pane.height - bh - EDGE);
			return { bw: bw, bh: bh, x: x, y: y };
		}

		function ensureGeometry() {
			var d = defaults();
			if (state.bw === null) state.bw = d.bw;
			if (state.bh === null) state.bh = d.bh;
			if (state.x === null) state.x = d.x;
			if (state.y === null) state.y = d.y;
			var sb = sizeBounds();
			state.bw = clamp(state.bw, MIN_BW, sb.maxBw);
			state.bh = clamp(state.bh, MIN_BH, sb.maxBh);
			var b = bounds();
			state.x = clamp(state.x, b.minX, b.maxX);
			state.y = clamp(state.y, b.minY, b.maxY);
		}

		// ── 注入样式 ───────────────────────────────────────────
		function cssText() {
			var colW = Math.max(MIN_BW - PAD, state.bw - PAD);
			var parts = [
				// 面板：整块对话变成浮窗（fixed），圆角+描边+投影，和壁纸分层
				// v3.0.1 防抖：宿主 JS（seatResizeRef）按面板 clientWidth 回写
				// --dsh-conversation-viewport-width，宿主 CSS 又用该变量驱动本元素的
				// padding-inline-end —— content-box 下 padding 会把固定宽度的面板撑宽，
				// clientWidth 变 → VW 变 → inset 变 → padding 变，形成无不动点的振荡
				// （bw≈1102~1418 区间每帧翻转）。故关掉该内边距并改用边框盒断开回路。
				'[class$="_scrollBody"]{position:fixed!important;left:' + state.x + "px!important;top:" + state.y + "px!important;" +
					"width:" + state.bw + "px!important;height:" + state.bh + "px!important;max-width:none!important;max-height:none!important;" +
					"overflow-y:auto!important;overflow-x:hidden!important;z-index:6!important;" +
					"padding-inline-end:0px!important;padding-right:0px!important;box-sizing:border-box!important;" +
					"border-radius:14px!important;border:1px solid rgba(255,255,255,.14)!important;" +
					"background:rgba(12,17,20,.55)!important;box-shadow:0 18px 60px rgba(0,0,0,.42)!important}",
				// 消息列 / 输入卡：跟着面板宽度走（差 32px 是输入卡内边距）
				'[class$="_column"]{max-width:' + colW + "px!important}",
				'[class*="_composerStack"] [class$="_card"]{max-width:' + (colW + CARD_GAP) + "px!important}",
				// 让位：对话页由本插件负责移动，chat-drag 的位移归零、把手隐藏（新建会话页不受影响）
				"html{--dd-x:0px!important;--dd-y:0px!important}",
				"[data-dsh-chatdrag-grip]{display:none!important}",
				// v3：拖动中全局锁光标 + 禁文本选中（html[data-dsh-msg-resize-drag] 存在即生效）
				"html[" + DRAG_ATTR + "]{user-select:none!important;-webkit-user-select:none!important}",
				'html[' + DRAG_ATTR + '="grabbing"] *{cursor:grabbing!important}',
				'html[' + DRAG_ATTR + '="ns-resize"] *{cursor:ns-resize!important}',
				'html[' + DRAG_ATTR + '="ew-resize"] *{cursor:ew-resize!important}',
				'html[' + DRAG_ATTR + '="nwse-resize"] *{cursor:nwse-resize!important}',
				'html[' + DRAG_ATTR + '="nesw-resize"] *{cursor:nesw-resize!important}',
				// 顶部拖动条：平时全透明，hover/拖动显光标 + 居中细胶囊
				"#" + DRAGBAR_ID + "{position:fixed;display:block;box-sizing:border-box;padding:0;margin:0;" +
					"z-index:2147483000;background:transparent;border:none;outline:none;touch-action:none;cursor:grab}" +
					"#" + DRAGBAR_ID + "::after{content:'';position:absolute;left:50%;top:50%;width:40px;height:3px;" +
					"margin-left:-20px;margin-top:-1.5px;border-radius:2px;background:rgba(255,255,255,.35);" +
					"opacity:0;transition:opacity .12s,background .12s;pointer-events:none}" +
					"#" + DRAGBAR_ID + ":hover,#" + DRAGBAR_ID + ":focus-visible{cursor:grab}" +
					"#" + DRAGBAR_ID + ":hover::after,#" + DRAGBAR_ID + ":focus-visible::after{opacity:1}" +
					"#" + DRAGBAR_ID + "[data-dragging='1']{cursor:grabbing}" +
					"#" + DRAGBAR_ID + "[data-dragging='1']::after{opacity:1;background:rgba(77,158,224,.85)}",
				// 8 个缩放热区：平时全透明；hover/拖动在对应边线画 2px 高亮线（角＝L 形角标）
				// 注：热区定位全走内联 style（updateEdges），这里只管外观与光标
				"[id^=" + EDGE_PREFIX + "]{position:fixed;box-sizing:border-box;padding:0;margin:0;" +
					"z-index:2147483001;background:transparent;border:none;outline:none;touch-action:none}" +
					"[id^=" + EDGE_PREFIX + "]::after{content:'';position:absolute;background:rgba(77,158,224,.72);" +
					"opacity:0;transition:opacity .12s;pointer-events:none;border-radius:1px}" +
					"[id^=" + EDGE_PREFIX + "]:hover::after{opacity:1}",
				"#" + EDGE_PREFIX + "n{cursor:ns-resize}" +
					"#" + EDGE_PREFIX + "n::after{left:0;right:0;top:-1px;height:2px}",
				"#" + EDGE_PREFIX + "s{cursor:ns-resize}" +
					"#" + EDGE_PREFIX + "s::after{left:0;right:0;bottom:-1px;height:2px}",
				"#" + EDGE_PREFIX + "w{cursor:ew-resize}" +
					"#" + EDGE_PREFIX + "w::after{top:0;bottom:0;left:-1px;width:2px}",
				"#" + EDGE_PREFIX + "e{cursor:ew-resize}" +
					"#" + EDGE_PREFIX + "e::after{top:0;bottom:0;right:-1px;width:2px}",
				// 四角：L 形角标（两条 2px 臂，借 border 画）
				"#" + EDGE_PREFIX + "nw,#" + EDGE_PREFIX + "ne,#" + EDGE_PREFIX + "sw,#" + EDGE_PREFIX + "se{cursor:nwse-resize;z-index:2147483002}" +
					// ne/sw 是另一条对角线：光标覆盖为 nesw-resize（z-index 保持不变）
					"#" + EDGE_PREFIX + "ne,#" + EDGE_PREFIX + "sw{cursor:nesw-resize}" +
					"#" + EDGE_PREFIX + "nw::after{left:-1px;top:-1px;width:12px;height:12px;border-left:2px solid rgba(77,158,224,.72);border-top:2px solid rgba(77,158,224,.72);border-radius:0}" +
					"#" + EDGE_PREFIX + "ne::after{right:-1px;top:-1px;width:12px;height:12px;border-right:2px solid rgba(77,158,224,.72);border-top:2px solid rgba(77,158,224,.72);border-radius:0}" +
					"#" + EDGE_PREFIX + "sw::after{left:-1px;bottom:-1px;width:12px;height:12px;border-left:2px solid rgba(77,158,224,.72);border-bottom:2px solid rgba(77,158,224,.72);border-radius:0}" +
					"#" + EDGE_PREFIX + "se::after{right:-1px;bottom:-1px;width:12px;height:12px;border-right:2px solid rgba(77,158,224,.72);border-bottom:2px solid rgba(77,158,224,.72);border-radius:0}",
				// 拖动中：高亮线加亮
				"[id^=" + EDGE_PREFIX + "][data-dragging='1']::after{opacity:1;background:rgba(77,158,224,.95)!important;border-color:rgba(77,158,224,.95)!important}"
			];
			return parts.join("\n");
		}

		function clearStyle() {
			if (state.style) state.style.textContent = "";
		}

		// v2.x 旧柄清理：热更前旧实例可能留下，见到就拆（监听随节点一起丢）
		function removeOldGrips() {
			var ids = [OLD_GRIP_RESIZE, OLD_GRIP_MOVE];
			for (var i = 0; i < ids.length; i++) {
				try {
					var old = document.getElementById(ids[i]);
					if (old && old.parentNode) old.parentNode.removeChild(old);
				} catch (err) {}
			}
		}

		// wheel 穿透：鼠标停在拖动条/热区上时消息照常滚动
		function bindWheelPass(el) {
			el.addEventListener(
				"wheel",
				function (event) {
					var body = findScrollBody();
					if (!body) return;
					event.preventDefault();
					event.stopPropagation();
					try {
						body.scrollTop += event.deltaY;
					} catch (err) {}
				},
				{ passive: false }
			);
		}

		function apply() {
			if (stale()) return; // 已被新实例接管：不再动样式表
			if (!state.style || !state.style.isConnected) ensureStyle();
			if (!state.dragbar || !state.dragbar.isConnected) ensureDragbar();
			if (!edgesComplete()) ensureEdges();
			if (!active()) {
				clearStyle();
				hideHandles(true);
				return;
			}
			refreshPane();
			if (!state.pane) return;
			ensureGeometry();
			var text = cssText();
			if (state.style.textContent !== text) state.style.textContent = text;
			hideHandles(false);
			updateHandles();
		}

		function edgesComplete() {
			for (var i = 0; i < DIRS.length; i++) {
				var el = state.edges[DIRS[i]];
				if (!el || !el.isConnected) return false;
			}
			return true;
		}

		function hideHandles(hidden) {
			var v = hidden ? "none" : "";
			if (state.dragbar) state.dragbar.style.display = v;
			for (var i = 0; i < DIRS.length; i++) {
				var el = state.edges[DIRS[i]];
				if (el) el.style.display = v;
			}
		}

		// 热区实时定位（内联 style，随 state.x/y/bw/bh 走）
		// 坐标全部按任务书：e 边内侵仅 2px 避让内部滚动条，其余三边各外扩/内贴 4px 好点
		function updateHandles() {
			var x = Math.round(state.x);
			var y = Math.round(state.y);
			var bw = Math.round(state.bw);
			var bh = Math.round(state.bh);
			var right = x + bw;
			var bottom = y + bh;
			var set = function (el, left, top, width, height) {
				if (!el) return;
				el.style.left = left + "px";
				el.style.top = top + "px";
				el.style.width = width + "px";
				el.style.height = height + "px";
			};
			if (state.dragbar) {
				set(state.dragbar, x + CORNER_HIT, y, Math.max(40, bw - CORNER_HIT * 2), DRAGBAR_H);
			}
			var ew = state.edges;
			// n：left = x + CORNER_HIT, top = y - 4, w = bw - 2*CORNER_HIT, h = EDGE_HIT
			set(ew.n, x + CORNER_HIT, y - 4, bw - CORNER_HIT * 2, EDGE_HIT);
			// s：left = x + CORNER_HIT, top = y + bh - 4
			set(ew.s, x + CORNER_HIT, bottom - 4, bw - CORNER_HIT * 2, EDGE_HIT);
			// w：left = x - 4, top = y + CORNER_HIT, w = EDGE_HIT, h = bh - 2*CORNER_HIT
			set(ew.w, x - 4, y + CORNER_HIT, EDGE_HIT, bh - CORNER_HIT * 2);
			// e：left = x + bw - 2（内侵 2px 外延 6px，避让右侧纵向滚动条）
			set(ew.e, right - 2, y + CORNER_HIT, EDGE_HIT, bh - CORNER_HIT * 2);
			// nw：left = x - 4, top = y - 4
			set(ew.nw, x - 4, y - 4, CORNER_HIT, CORNER_HIT);
			// ne：left = x + bw - CORNER_HIT + 4
			set(ew.ne, right - CORNER_HIT + 4, y - 4, CORNER_HIT, CORNER_HIT);
			// sw：left = x - 4, top = y + bh - CORNER_HIT + 4
			set(ew.sw, x - 4, bottom - CORNER_HIT + 4, CORNER_HIT, CORNER_HIT);
			// se：left = x + bw - CORNER_HIT + 4, top = y + bh - CORNER_HIT + 4
			set(ew.se, right - CORNER_HIT + 4, bottom - CORNER_HIT + 4, CORNER_HIT, CORNER_HIT);
		}

		// ── 拖动（移动 / 八向缩放共用一套）────────────────────────
		function startDrag(kind, dir, event) {
			if (event.button !== 0 || stale()) return;
			event.preventDefault();
			event.stopPropagation();
			ensureGeometry();
			var pane = paneRect();
			state.drag = {
				kind: kind,
				dir: dir || null,
				pointerId: event.pointerId,
				startX: event.clientX,
				startY: event.clientY,
				// 起始矩形冻结：缩放数学全部以此为准（对边固定 ⇒ 不漂移）
				x: state.x,
				y: state.y,
				bw: state.bw,
				bh: state.bh,
				right: state.x + state.bw,
				bottom: state.y + state.bh,
				// 窗格边界按下时冻结：拖拽过程中不重算，避免边到边时范围抖动
				pane: {
					left: Math.round(pane.left),
					top: Math.round(pane.top),
					right: Math.round(pane.left + pane.width),
					bottom: Math.round(pane.top + pane.height)
				}
			};
			var cursor = kind === "move" ? "grabbing" : cursorOf(dir);
			try {
				document.documentElement.setAttribute(DRAG_ATTR, cursor);
			} catch (err) {}
			var el = kind === "move" ? state.dragbar : state.edges[dir];
			if (el) {
				el.setAttribute("data-dragging", "1");
				try {
					el.setPointerCapture(event.pointerId);
				} catch (err) {}
			}
		}

		function cursorOf(dir) {
			if (dir === "n" || dir === "s") return "ns-resize";
			if (dir === "w" || dir === "e") return "ew-resize";
			if (dir === "nw" || dir === "se") return "nwse-resize";
			if (dir === "ne" || dir === "sw") return "nesw-resize";
			return "nwse-resize";
		}

		// 八向缩放数学：含 e 改宽（右沿随鼠标），含 w 改 x+宽（左沿随鼠标，右沿不动），
		// 含 s 改高（下沿随鼠标），含 n 改 y+高（顶沿随鼠标，底沿不动）。
		// 钳制次序保证缩到 MIN 尺寸时对边固定、窗口不漂移：
		//   e：bw 钳 [MIN_BW, paneRight - EDGE - x]；w：x 钳 [paneLeft + EDGE, right - MIN_BW]，bw = right - x；
		//   s：bh 钳 [MIN_BH, paneBottom - EDGE - y]；n：y 钳 [paneTop + EDGE, bottom - MIN_BH]，bh = bottom - y。
		function onDragMove(event) {
			var drag = state.drag;
			if (!drag || drag.pointerId !== event.pointerId) return;
			event.preventDefault();
			var dx = event.clientX - drag.startX;
			var dy = event.clientY - drag.startY;
			var pane = drag.pane;
			var prevX = state.x;
			var prevY = state.y;
			var prevW = state.bw;
			var prevH = state.bh;
			var dir = drag.dir || "";
			if (drag.kind === "move") {
				// 平移：按冻结窗格算边界（bounds() 不重算，避免拖动中触发度量）
				state.x = clamp(drag.x + dx, pane.left + EDGE, pane.right - EDGE - drag.bw);
				state.y = clamp(drag.y + dy, pane.top + EDGE, pane.bottom - EDGE - drag.bh);
			} else {
				if (dir.indexOf("e") >= 0) {
					state.bw = clamp(drag.bw + dx, MIN_BW, pane.right - EDGE - drag.x);
				}
				if (dir.indexOf("w") >= 0) {
					state.x = clamp(drag.x + dx, pane.left + EDGE, drag.right - MIN_BW);
					state.bw = drag.right - state.x;
				}
				if (dir.indexOf("s") >= 0) {
					state.bh = clamp(drag.bh + dy, MIN_BH, pane.bottom - EDGE - drag.y);
				}
				if (dir.indexOf("n") >= 0) {
					state.y = clamp(drag.y + dy, pane.top + EDGE, drag.bottom - MIN_BH);
					state.bh = drag.bottom - state.y;
				}
			}
			// 已经钳在边界、这一帧没变化 → 不重写样式（到头时的抖动/闪烁就出在这里）
			if (state.x === prevX && state.y === prevY && state.bw === prevW && state.bh === prevH) return;
			apply();
		}

		function endDrag(event) {
			var drag = state.drag;
			if (!drag || drag.pointerId !== event.pointerId) return;
			state.drag = null;
			try {
				document.documentElement.removeAttribute(DRAG_ATTR);
			} catch (err) {}
			var el = drag.kind === "move" ? state.dragbar : state.edges[drag.dir];
			if (el) {
				el.removeAttribute("data-dragging");
				try {
					el.releasePointerCapture(event.pointerId);
				} catch (err) {}
			}
			persist();
		}

		function onKey(kind, event) {
			ensureGeometry();
			var step = event.shiftKey ? 64 : 16;
			var handled = true;
			var b = bounds();
			var sb = sizeBounds();
			if (kind === "move") {
				if (event.key === "ArrowLeft") state.x = clamp(state.x - step, b.minX, b.maxX);
				else if (event.key === "ArrowRight") state.x = clamp(state.x + step, b.minX, b.maxX);
				else if (event.key === "ArrowUp") state.y = clamp(state.y - step, b.minY, b.maxY);
				else if (event.key === "ArrowDown") state.y = clamp(state.y + step, b.minY, b.maxY);
				else if (event.key === "Enter" || event.key === " ") {
					var d = defaults();
					state.x = d.x;
					state.y = d.y;
				} else handled = false;
			} else {
				if (event.key === "ArrowLeft") state.bw = clamp(state.bw - step, MIN_BW, sb.maxBw);
				else if (event.key === "ArrowRight") state.bw = clamp(state.bw + step, MIN_BW, sb.maxBw);
				else if (event.key === "ArrowUp") state.bh = clamp(state.bh - step, MIN_BH, sb.maxBh);
				else if (event.key === "ArrowDown") state.bh = clamp(state.bh + step, MIN_BH, sb.maxBh);
				else if (event.key === "Enter" || event.key === " ") {
					var dd = defaults();
					state.bw = dd.bw;
					state.bh = dd.bh;
				} else handled = false;
			}
			if (!handled) return;
			event.preventDefault();
			event.stopPropagation();
			apply();
			persist();
		}

		// ── 持久化 ─────────────────────────────────────────────
		function persist() {
			try {
				localStorage.setItem(
					STORE_V2,
					JSON.stringify({ bw: state.bw, bh: state.bh, x: state.x, y: state.y })
				);
			} catch (err) {
				log("保存失败", err && err.message);
			}
		}

		function load() {
			try {
				var raw = localStorage.getItem(STORE_V2);
				if (raw) {
					var v2 = JSON.parse(raw);
					if (v2 && typeof v2 === "object") {
						if (Number.isFinite(v2.bw)) state.bw = clamp(v2.bw, MIN_BW, 8000);
						if (Number.isFinite(v2.bh)) state.bh = clamp(v2.bh, MIN_BH, 8000);
						if (Number.isFinite(v2.x)) state.x = v2.x;
						if (Number.isFinite(v2.y)) state.y = v2.y;
					}
					return;
				}
				// v1 迁移：w＝消息列宽、h＝整块高（无位置 → 用默认居中/贴顶）
				var old = localStorage.getItem(STORE_V1);
				if (!old) return;
				var v1 = JSON.parse(old);
				if (v1 && typeof v1 === "object") {
					if (Number.isFinite(v1.w)) state.bw = clamp(v1.w + PAD, MIN_BW, 8000);
					if (Number.isFinite(v1.h)) state.bh = clamp(v1.h, MIN_BH, 8000);
				}
			} catch (err) {
				log("读取存档失败（忽略）", err && err.message);
			}
		}

		// ── 热区装配 ───────────────────────────────────────────
		function ensureStyle() {
			var existing = document.getElementById(STYLE_ID);
			if (existing) {
				state.style = existing;
				return existing;
			}
			var style = document.createElement("style");
			style.id = STYLE_ID;
			style.textContent = "";
			document.head.appendChild(style);
			state.style = style;
			return style;
		}

		function bindDragbar(el) {
			el.addEventListener("pointerdown", function (event) {
				startDrag("move", null, event);
			});
			el.addEventListener("pointermove", onDragMove);
			el.addEventListener("pointerup", endDrag);
			el.addEventListener("pointercancel", endDrag);
			el.addEventListener("keydown", function (event) {
				onKey("move", event);
			});
			el.addEventListener("dblclick", function (event) {
				event.preventDefault();
				event.stopPropagation();
				var d = defaults();
				state.x = d.x;
				state.y = d.y;
				apply();
				persist();
			});
			bindWheelPass(el);
		}

		function ensureDragbar() {
			// 每次启动重建：旧实例的监听随节点一起丢掉，避免复用节点把拖动打进旧闭包
			var existing = document.getElementById(DRAGBAR_ID);
			if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
			var el = document.createElement("div");
			el.id = DRAGBAR_ID;
			el.setAttribute("role", "button");
			el.setAttribute("tabindex", "0");
			el.setAttribute("aria-label", "拖动移动消息区浮窗（双击回默认位）");
			el.setAttribute("title", "按住拖动移动浮窗；双击回默认位置；滚轮可滚动消息");
			bindDragbar(el);
			document.body.appendChild(el);
			state.dragbar = el;
			return el;
		}

		function bindEdge(el, dir) {
			el.addEventListener("pointerdown", function (event) {
				startDrag("resize", dir, event);
			});
			el.addEventListener("pointermove", onDragMove);
			el.addEventListener("pointerup", endDrag);
			el.addEventListener("pointercancel", endDrag);
			el.addEventListener("dblclick", function (event) {
				event.preventDefault();
				event.stopPropagation();
				var d = defaults();
				state.bw = d.bw;
				state.bh = d.bh;
				var b = bounds();
				state.x = clamp(state.x, b.minX, b.maxX);
				state.y = clamp(state.y, b.minY, b.maxY);
				apply();
				persist();
			});
			bindWheelPass(el);
		}

		function ensureEdges() {
			for (var i = 0; i < DIRS.length; i++) {
				(function (dir) {
					var id = EDGE_PREFIX + dir;
					var existing = document.getElementById(id);
					if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
					var el = document.createElement("div");
					el.id = id;
					el.setAttribute("data-dir", dir);
					el.setAttribute("aria-hidden", "true");
					bindEdge(el, dir);
					document.body.appendChild(el);
					state.edges[dir] = el;
				})(DIRS[i]);
			}
		}

		// ── 启动 ───────────────────────────────────────────────
		function start() {
			if (state.started) return;
			state.started = true;
			state.gen = currentGen() + 1;
			try {
				window[GEN_KEY] = state.gen;
			} catch (err) {}
			// 诊断钩子：页面里执行 __dshMsgResizeDebug() 可看内部状态（排障用，不影响功能）
			try {
				window.__dshMsgResizeDebug = function () {
					var handles = 0;
					if (state.dragbar && state.dragbar.isConnected) handles++;
					for (var i = 0; i < DIRS.length; i++) {
						var el = state.edges[DIRS[i]];
						if (el && el.isConnected) handles++;
					}
					return {
						gen: state.gen,
						currentGen: currentGen(),
						stale: stale(),
						active: active(),
						column: !!findColumn(),
						scrollBody: !!findScrollBody(),
						centerCol: !!findOne("centerCol"),
						paneTop: state.paneTop,
						pane: state.pane,
						bw: state.bw,
						bh: state.bh,
						x: state.x,
						y: state.y,
						handles: handles, // 9 = 1 拖动条 + 8 缩放热区
						handlesDetail: {
							dragbar: !!(state.dragbar && state.dragbar.isConnected),
							edges: edgesComplete()
						},
						dragging: !!state.drag,
						styleLen: state.style ? state.style.textContent.length : -1
					};
				};
			} catch (err) {}
			try {
				removeOldGrips(); // v2.x 旧柄热更残留清理
				load();
				ensureStyle();
				ensureDragbar();
				ensureEdges();
				apply();
				window.addEventListener("resize", function () {
					state.pane = null;
					state.paneTop = null;
					apply();
				});
				document.addEventListener("scroll", updateHandles, true);
				// 视图懒挂载/尺寸变化：定时重试 apply，顺带刷新热区位置
				state.timer = window.setInterval(function () {
					if (stale()) {
						window.clearInterval(state.timer);
						return;
					}
					apply();
				}, 800);
				if (typeof ResizeObserver === "function") {
					state.ro = new ResizeObserver(function () {
						state.pane = null;
						apply();
					});
					var cx = findOne("centerCol");
					if (cx) state.ro.observe(cx);
				}
			} catch (err) {
				log("初始化失败（保持原样）", err && err.message);
			}
		}

		function applyPlugin(_ctx) {
			if (typeof document === "undefined") return;
			if (document.body) start();
			else document.addEventListener("DOMContentLoaded", start, { once: true });
		}

		var inject = ["slots"];
		module.exports.apply = applyPlugin;
		module.exports.inject = inject;
		return module.exports;
	}
});
