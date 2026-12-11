# 背景与入场动画

全站动画分两类：**背景画布**（布局里常驻的一个 canvas）和**页面入场动画**（页面刚出现时播一次的 CSS 动画）。具体速度、密度等参数都写在对应源码顶部，这里只记用途、文件位置和改动时要注意的规则。

## 1. 动画清单

| 名称 | 类型 | 效果 | 代码位置 |
| --- | --- | --- | --- |
| **走线 Traces** | 背景（宽屏） | 电路线条从屏幕边缘按 8 个方向生长、45°/90° 拐弯分叉，末端落琥珀色小方块 | `apps/web/src/components/background/trace-background.tsx` |
| **点阵波面 Dot Wave** | 背景（窄屏） | 随波浪起伏和左上光照产生明暗、大小变化的点阵 | `apps/web/src/components/background/dot-wave.ts` |
| **打字命令 Typed Prompt** | 入场 | 提示符里的纯文本命令逐字打出，方块光标闪两下后消失 | `apps/web/src/components/layout/prompt.tsx` + `apps/web/src/styles.css` |
| **字符画打印 FIGLET Print** | 入场（仅首页） | 首页大字符画从上到下逐行出现 | `term-print`（`apps/web/src/styles.css`） |
| **上浮 Enter / 逐行 Enter Row** | 入场 | 卡片和正文淡入上浮，列表行淡入右移并错开时间 | `ENTER` / `ENTER_ROW` / `enterDelay`（`apps/web/src/components/layout/term.ts`） |

## 2. 背景画布：走线与点阵波面

`TraceBackground` 挂在 `apps/web/src/components/layout/layout.tsx`，全站只有一个实例，切换页面不会重新创建。

- **按宽度切换**：测量 `Page` 容器（`apps/web/src/components/layout/page.tsx` 的 `data-page`）两侧留白——留白够宽画走线，手机等窄屏画点阵波面，没有 `Page` 容器的页面（`/admin`、`/logout`）不画。
- **避让正文区域**：走线主要长在正文两侧留白里，只有小概率进到正文区，进去后不再分叉、更快结束，并靠渐变遮罩淡化；点阵波面铺满全屏但把中间区域压暗，不抢正文视线。
- **避免切换页面或地址栏抖动时重画**：只在画布尺寸或正文列位置真的变了才重画。画布高度固定为 `100lvh`（手机浏览器地址栏收起/展开不会触发重画），`main` 设了 `scrollbar-gutter: stable`（长短页面切换时列不会左右晃）。新页面只要用 `Page` 容器，就会自然沿用当前背景。
- **主题切换与性能**：颜色取自 `--muted-foreground` 和 `--primary`，切换明暗主题时直接重涂当前图形不重新生长；走线画完就停掉动画循环，点阵波面限速在约 30fps 并在切出标签页时暂停；系统开启“减少动态效果”时，走线直接画成品，点阵只画静态一帧。

## 3. 页面入场动画

- **用法**：`<Prompt typed>` 只在里面是纯文本时触发打字动画（包含链接等元素就直接显示）；内容块和列表行用 `term.ts` 的 `ENTER` / `ENTER_ROW` 配合 `enterDelay()` 错开出现。
- **并行出现不要排队等**：正文在命令打字还没结束时就开始淡入，整页在约 0.7 秒内就位，不让用户等装饰动画播完才能看内容。
- **只用 `fill-mode: backwards`**：等待延迟期间先隐藏，动画播完立刻释放样式；不要用 `both` 或 `forwards`，否则结束后的 `transform` / `opacity` / `clip-path` 会一直留在元素上，导致多余的图层占用和 `z-index` 层级问题。
- **时长只设 animation，不要用 `duration-*`**：统一用 `animation-duration-*`；Tailwind 的 `duration-*` 会同时改 `transition-duration`，让元素其他样式变化也带上多余过渡。
- **无障碍**：所有入场动画都要加 `motion-safe:` 前缀，系统开启“减少动态效果”时直接显示最终画面。
