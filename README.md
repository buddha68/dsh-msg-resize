# DSH 消息区自由缩放 · 把对话区变成你自己的浮窗

[![license](assets/badges/license.svg)](LICENSE)
[![release](assets/badges/version.svg)](https://github.com/buddha68/dsh-msg-resize/releases)
[![platform](assets/badges/platform.svg)](#兼容性--已知限制)

> 按住顶部拖动、悬停边缘缩放，位置和尺寸自动记住 —— DSH（DeepSeek Harness）的界面 / 皮肤主题类小插件。**没有把手。**

![v3 交互示意：左＝按住顶部拖动条移动，右＝悬停四边四角缩放](assets/how-it-works.png)

*（交互示意图，不是界面截图。）*

---

## 这是什么

DSH 的对话区默认是一条居中、固定宽度的消息列，输入框跟在下面。这个插件把**整块对话（消息区 + 输入框）变成一个浮窗**，用现在桌面软件通用的无柄方式操作：

- **移动**：鼠标移到浮窗**顶部**，光标变成抓手，中间浮现一条细胶囊提示；按住左键把整块拖到任意位置
- **缩放**：鼠标移到浮窗**任意一条边或一个角**，自动出现对应方向的双向箭头，贴边浮现一条细高亮线；按住即可向 8 个方向调整（最小 460×320）
- **双击**顶部回默认位置，双击边 / 角回默认大小
- **键盘**：点一下顶部拖动条聚焦，←→↑↓ 微调位置（Shift 大步），Enter / 空格回默认位置
- 位置和尺寸存 `localStorage`，刷新、重开都还在
- 活动范围限在**对话内容窗格内**（内缩 8px）：不会挡住左侧栏、不会跑出屏幕；收起左侧栏后可以继续往左贴
- 输入框宽度跟着面板走、高度不变、始终贴面板下沿
- 拖动中锁定光标、禁止选中文字；滚轮停在拖动条 / 热区上照常滚动消息
- 窄屏（< 720px）自动撤下，不动手机布局
- **平时界面干干净净**：没有常驻图标或把手，只有鼠标到位那一刻才出现光标和细线

## 安装

> 插件 id 固定为 `msg-resize`，包名 `dsh-msg-resize`。只装你想用的那个 profile（网页版一般是 `web`，桌面版是 `desktop`）。

### 方式 A：一行装（推荐，需要本机有 git）

```bash
dsh plugin --profile web add github:buddha68/dsh-msg-resize
```

装完重启一次 DSH（或等宿主重组合）。本包自带 `dsh.bundle` 清单与 `cordis.patch.yml`，安装后对话区会变成浮窗：把鼠标移到浮窗顶部即可拖动，移到边 / 角即可缩放。

### 方式 B：Release 压缩包（免 git）

1. 到 [Releases](https://github.com/buddha68/dsh-msg-resize/releases) 下载 `dsh-msg-resize-3.0.1.zip`（或源码归档），解压到任意目录，例如 `D:\plugins\dsh-msg-resize`；
2. 链接进 profile 的 `node_modules`（Windows 用 junction，macOS/Linux 用 symlink）：

```bat
mklink /J "%DSH_HOME%\profiles\web\node_modules\dsh-msg-resize" "D:\plugins\dsh-msg-resize"
```

```bash
ln -s /path/to/dsh-msg-resize "$DSH_HOME/profiles/web/node_modules/dsh-msg-resize"
```

3. 在该 profile 的 `cordis.patch.yml` **末尾**追加（内容同仓库根的 `cordis.patch.yml`）：

```yaml
- insert:
    - id: msg-resize
      name: 'dsh-msg-resize'
```

4. 等宿主重组合（约 7–10 秒），或重启 DSH 一次。打开任意会话，对话区应变成一个浮窗；鼠标移到它顶部出现抓手，移到边 / 角出现双向箭头。

### 方式 C：克隆源码手动装

```bash
git clone https://github.com/buddha68/dsh-msg-resize /path/to/dsh-msg-resize
```

然后照着方式 B 的第 2–4 步做。

> `DSH_HOME` 是 dsh 的数据目录（常见为 `%USERPROFILE%\.dsh`）。
> 只装 web profile 就只动 web 的 `cordis.patch.yml`，桌面版 profile 不受影响。

## 使用

| 想做 | 操作 |
|---|---|
| 搬位置 | 按住浮窗**顶部**拖动 |
| 改大小 | 鼠标移到**边 / 角**，出现双向箭头后按住拖动（8 个方向） |
| 回到默认 | 双击**顶部**回默认位置；双击**边 / 角**回默认大小 |
| 微调 | 点一下顶部拖动条聚焦，然后 ←→↑↓（Shift 大步） |

## 兼容性 & 已知限制

- 验证环境：v3.x 在 **DSH 桌面版 0.3.0-rc.2**（Electron / Chromium 152）用真实鼠标事件逐项实测；网页版与桌面版共用同一份代码，v2.6.x 曾在网页版 0.2.x 验证，v3 未在网页版单独复测。
- 从 v2.6.x 升级：直接替换插件目录里的文件并重启 DSH。存档格式 `dshMsgResize.v2` 不变，原来的位置和尺寸会保留；旧版残留的把手节点会在启动时自动清掉。
- 靶点全部用 CSS Modules 的**类名**匹配（`[class$="_scrollBody"]`、`[class$="_column"]`、`[class$="_centerCol"]` 等；类名被别的插件追加后缀时自动退回「包含」匹配），跨构建稳定；但宿主若大改对话区结构，插件会**自动失效不报错**（fail-inert），届时改这几处选择器即可。
- 面板是 `position: fixed`，宿主祖先节点不能有 `transform / filter`（当前版本没有；若将来加了，fixed 会被劫持，需要换成 portal）。
- 与 **dsh-chat-drag** 的关系：那个插件负责「把消息区横向挪一挪」。本插件在**对话页**接管移动（把它的位移归零并隐藏它的把手），**新建会话页**不受影响。若你没装 dsh-chat-drag，这段逻辑等于空转。
- 拖动到边界附近不会抖动；v3.0.1 另修了一个「面板宽度落在某个区间时每帧抖动」的问题（见下方实现要点）。

## 卸载

1. 删掉 `cordis.patch.yml` 里那段 `- insert: … msg-resize`（用 `dsh plugin add` 装的，直接 `dsh plugin --profile web remove dsh-msg-resize`）；
2. 删掉 `node_modules\dsh-msg-resize` 链接（若把仓库 clone 在别处，仓库本身也可以删）；
3. 刷新页面。插件在 `localStorage` 只留一个键 `dshMsgResize.v2`，可顺手清掉。

## 实现要点（给想改代码的人）

- **容器**：`[class$="_scrollBody"]` 是真正的对话滚动容器，改成 `position: fixed` 后消息区和输入框一起搬，内部滚动照常、输入框仍是 sticky。
- **宽度要改两处**：消息列 `[class$="_column"]` 与输入卡 `[class*="_composerStack"] [class$="_card"]` 不在同一容器，差的 32px 是输入卡内边距。
- **无柄交互怎么做的**：顶部拖动条和 8 个缩放热区都是挂在 `body` 下的透明 `fixed` 节点，位置随面板几何实时计算；平时完全透明，靠 `::after` 伪元素在 `:hover` 或拖动中显示细线。右边热区只向面板内占 2px，不挡纵向滚动条。拖动中给 `<html>` 打一个属性，用一条通配规则锁住全局光标并禁止选中文字。
- **八向缩放**：按下时冻结起始矩形与窗格边界。含 `e` 改宽，含 `w` 改 x + 宽（右沿不动），含 `s` 改高，含 `n` 改 y + 高（底沿不动）；钳制次序保证缩到最小尺寸时对边固定、面板不漂移。
- **别让面板被内容撑宽**：面板设为 `box-sizing: border-box` 且 `padding-inline-end: 0`。宿主会按面板 `clientWidth` 回写 `--dsh-conversation-viewport-width`，再用它驱动面板的右端预留内边距；content-box 下这段内边距会把固定宽度的面板撑宽，形成「量到 → 撑宽 → 再量 → 撤回」的每帧振荡（v3.0.1 修的就是这个）。
- **测量纪律**：运行期绝不清空自己的样式表去「量自然布局」——那会让宿主重排，拖拽时表现为来回跳。只在启动时量一次窗格顶，其余实时算。
- **拖动**：按下时冻结边界，move 里只做钳制；这一帧几何没变就不重写样式表。
- **多实例自愈**：热更新后旧实例靠全局代际号 `__dshMsgResizeGen` 自停。

详细版本史与踩坑记录见仓库 [CHANGELOG.md](CHANGELOG.md)。

## English (short)

A DSH UI plugin that turns the chat area into a draggable, resizable floating window with **no visible handles**: drag the top edge to move; hover any edge or corner and drag to resize in 8 directions; double-click to reset. Position and size persist in `localStorage`; movement is clamped to the conversation pane. Verified on DSH desktop 0.3.0-rc.2 with real mouse events.

Install with `dsh plugin --profile web add github:buddha68/dsh-msg-resize`, or manually link the folder into
`$DSH_HOME/profiles/<profile>/node_modules/dsh-msg-resize` and append the `msg-resize` insert block to that profile's
`cordis.patch.yml`.

## License

MIT
