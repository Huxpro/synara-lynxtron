# IFR 与 MTS 审计，2026-12-20

对象：main `902b36394`，Lynxtron 0.0.34，`@lynx-js/react` 0.130.0。

## 结论

| 问题                      | 答案                                                                                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IFR 有没有画出真实内容    | **没有。** main thread 首帧只有根 `view` 和 logo。thread list 和 transcript 都由 background 渲染后 patch 过去                                                                                |
| 是不是 #110 关掉的        | **不是，但 #110 让它在结构上不可能。** 之前 `storageReady` 初值为 `false`，main thread 首帧同样停在 loading。#110 加的 `!__MAIN_THREAD__` 把页面的 render 代码从 main-thread bundle 里剪掉了 |
| IFR 能不能用来打开 thread | **不能。** IFR 只覆盖一个 page 的首次加载。hydration 之后，component 只在 background 上渲染（[lifecycle](https://lynxjs.org/react/lifecycle.md)）                                            |
| MTS 用了多少              | **几乎没用。** 产品代码只有两处，都不做视觉更新                                                                                                                                              |
| 有没有破坏 component 边界 | **没有发现。** `apps/web` 没改；三处性能改动都在 Lynx 一侧，公开 props 只增加了可选项                                                                                                        |
| 先做什么                  | **message trail 移到 MTS。** 打开长 thread 时最大的 patch 绑 1,301 个事件，1,100 个来自它                                                                                                    |

## IFR

冷启动时间线，从 spawn 起算。单次、带插桩，连已启动的 server，只用来看顺序：

|      时刻 (ms) | 事件                                                                |
| -------------: | ------------------------------------------------------------------- |
|            815 | main-thread 脚本开始执行                                            |
|            886 | harness 看到窗口                                                    |
|            989 | background 脚本开始执行                                             |
| 1,028 到 1,083 | 第一个含真实内容的 patch：159 次 append，286 次事件绑定，62 KB JSON |

main thread 准备好之后，约 210 ms 没有真实内容可画。要用 IFR 填上这一段，需要两样东西：

1. **同步可得的数据。** 宿主要在 `loadFile` 的 `initData` 里带上 thread list 和 transcript 尾部。独立启动时 server 还没起来，只能用上次退出时的缓存，用户会先看到可能过期的内容。这会改变可见行为，需要 @Huxpro 定。
2. **main thread 上的页面代码。** 长 thread 内存报告记录了剪掉它的效果：`main-thread.js` 3.9 → 0.84 MB，空闲时的 PrimJS heap 43.6 → 4.9 MiB。整个 `SliceRouter` 放回去会失去这些收益。

冷启动已经快于 Electron（919 对 1,070 ms），所以建议**不做**。

## 打开 100 轮 thread

同一次运行，从 click 起算：

|  时刻 (ms) | main thread 上的工作                                                  |
| ---------: | --------------------------------------------------------------------- |
|         37 | thread 骨架                                                           |
|         92 | header、composer 等，14 ms                                            |
| 191 到 266 | **最大的 patch，75 ms**：447 次 append，1,301 次事件绑定，145 KB JSON |
| 274 到 331 | deferred 行分批到达，patch 各约 1 ms，另有 25 ms flush                |

- trail 有 100 个 tick，每个经 `useLynxInteractiveState` 的 spread 绑 11 个事件。
- 之前的 ablation 支持这一归因：禁用 tick 的交互让最大 patch 少 52.75 ms（Holm p = .0195）。open 少 115.5 ms，但没过校正（p = .094）。
- 之前的候选只去掉 500 个绑定，open −16.4 ms，不显著。
- 首屏行不 defer 已在 #119 试过，慢 59 ms，不再重做。

## MTS 现状

| 位置                            | 用途                                  | 评价                           |
| ------------------------------- | ------------------------------------- | ------------------------------ |
| `components/ui/input.lynx.tsx`  | `main-thread:bindinput`               | 只转发给 background，不更新 UI |
| `app/SettingsPage.tsx`          | `runOnMainThread` 调 `scrollIntoView` | 合理                           |
| `app/transcriptProfile.lynx.ts` | 帧采样                                | 只在 profiling build 启用      |

hover、pressed、trail 高亮、jump-to-latest 和 end-follow 都走 background 往返。

滚动时，trail 高亮每变一次就重渲染 100 个 tick，发出约 7 KB 的 patch，重绑 111 个事件，main thread 花 3 到 7 ms。

## component 接口

用 TypeScript checker 比对 `lynx.config.ts` 里能配对的 51 个 alias 的导出名和 component props：

| 类别                                                  | 结果                                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 25 对                                                 | 完全一致，包括全部 `*Elements`                                                             |
| UI primitive（button、input、menu、dialog 等）        | 缺 DOM 和 Base UI 的 props。Lynx 加了少量可选项，如 `Input.multiline`、`MenuItem.trailing` |
| 平台模块（toast、composerDraftStore、wsTransport 等） | Lynx 只实现用到的导出                                                                      |

没有走 alias 的同名 component 仍是两份：

- `ChatMarkdown`：upstream 用 `isStreaming`，#118 加的是 `streaming`，命名不一致。
- `MessageTrail`：upstream 接收 `items`，Lynx 的 `TranscriptMessageTrail` 接收 `rows` 和 `viewportWidth`。
- `Transcript` 对应 upstream 的 `MessagesTimeline`，`Composer` 也是两份。架构原则里已记为 L3 的存量。

为性能改过结构的地方：

| PR   | 改动                                  | 判断                                                                                                |
| ---- | ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| #116 | `<list-item defer>`，行只在可见时挂载 | 符合。用的是 `<list>` 的公开能力，行 component 没变，行为与 upstream 的 LegendList 一致             |
| #127 | tooltip 只在 focused 的 tick 里挂载   | 接口没变，但结构和 upstream 不同：upstream 整条 trail 共用一个 tooltip                              |
| #118 | `useSmoothStreamedText`               | hook 签名与 upstream 相同，步进算法从 upstream 生成。`onReveal` 是 Lynx 为 end-follow 加的可选 prop |

## 接下来与结果

每项都用 `--compare-build` 跑 10 个 block，不显著的不开 PR。

1. **trail 移到 MTS：#132，已合。**
   - **open**：transcript 渲染完成快 37–62 ms（两轮，Holm p=0.016 / 0.012）。scroll 的 primary 没测出差别。
   - **open 的收益在 React 侧**：只留 React 侧的 item 改法、拿掉所有 MTS 的版本单独就快 43 ms（Holm p=0.039）。第一个 patch 少了 1,100 个事件绑定。
   - **memory**：full GC 后的 malloc 是两档，约 127 和约 213 MB，base 自己也会落到高档。几轮合起来，base 有 22/50 次落到高档，改动的几个版本合计 35/48，Fisher 双侧 p≈0.01（事后合并，没做校正）。5 次配对里只有 1 次把 memory 判成更差。只关掉 painter 或拿掉全部 MTS，都没有让这个比例下降，所以原因不在 MTS。A/A（base 对 base）是干净的。
2. **jump-to-latest 与 pin 状态：不做。** scroll 时除 trail 外的 patch 每个只有 0–1 ms，每次 swipe 合计 1–3 ms。#132 已经去掉了比它大的 trail patch（3–7 ms），scroll 的 primary 仍然没测出差别。
3. **composer 输入不做 MTS。** 字形由 native textarea 自己画。没有任何 handler 的裸 textarea 也是 32.1 对 19.7 ms，差距不在 JS。

## 工具

- `agent-lynx` 0.16.6 已在仓库里，本次用它的 `evaluate --thread main` 读 main thread。
- 参照了 [lynx-community/skills](https://github.com/lynx-community/skills) 的 `reactlynx-best-practices` 和 Lynx 文档的 IFR、MTS、lifecycle、list 章节。
- 之前的记录显示桌面 DevTool 没有 `Tracing` domain，所以时间线来自对 Element PAPI 的临时插桩，没有提交。
