# Odds 75% 一键挂卖实盘基线 · 2026-12-21

## 已验证范围

- 用户确认 BTC 1H UP 已成功挂单。场次 12/21 01:00–02:00 ET，上图为 5M K 线。按用户前后两张持仓图，19.6078 份、待回本金 10.049 U，对应卖出 14.70 份、限价 69¢、保留 4.9078 份。挂单受理、成交、净回款是三个不同状态。未确认全部成交或实际回本。
- Cloudflare Worker `poly-odds-board`，域名 `odds.laomo.app`，生产版本 `97efe1b8-4653-428f-ae7b-ebd763e6e29c`。记录时占 100% 流量。首页和 9 个关键模块与本地逐字节一致。上一版 `a1c17b14-e8e8-4740-b11a-7d7a3039fff1` 只支持 BTC 15M。
- 本地 Git 标签 `odds-live-20261221-recovery`。发布前 45 项 Node 测试、43 组隔离 Chrome 模拟检查通过。16 个市场组合有模拟覆盖，实盘证据仅覆盖上述一例。

## 不可混淆的业务语义

- `public/market-scope.v1.mjs` 和 Worker 的可选范围保持一致。15M、1H 支持 BTC、ETH、SOL、XRP、HYPE、BNB、DOGE，4H、D 支持 BTC。预测场次决定订单，切换 K 线粒度、缩放、EMA 或目标线不改变订单对象。
- 顶部 75% 由用户点击，逐单签名后才提交 GTC 限价卖单。50% 和抽屉只试算或复制。行情推送、换场、连接钱包、恢复网络不发单。余仓不自动处理。
- `worker.mjs` 的 /api/recover 通过 `position-chain.mjs` 查询 Polygon 余额，通过 `recovery-principal.mjs` 核实实付减已收回。买一估值不能替代本金。未同步时等待或明确提示手填。按方向过滤小于 0.01 份的尾仓，仅影响界面，不能改变余额和复盘。0.01 份仍显示。
- `public/workspace-math.v2.mjs` 按真实份数乘 0.75 向下取两位，再按该场费率、最小份数和 tick 求净回款足够的最低档。示例 14.70 × 0.69 = 10.143 U 毛额，费率 0.01 时按吃单估算净额 10.1115567 U。不可用界面舍入后的 19.61 或实时估值倒推出成本。挂单可能直接成交、部分成交或不成交。

## 接线、故障和保护边界

1. `public/workspace-board.v37.mjs?orders=4` 负责组合。持仓在 `workspace-position.v16.mjs?live=2`，认证在 `position-session.v1.mjs?orders=3`。板面和挂卖模块导入同一版本。修改入口和依赖时检查浏览器缓存与 `public/_headers` 的连接白名单。
2. `wallet-connect.v4.mjs` 使用用户选定的扩展。验证 Polygon 137、Deposit Wallet 信标和 owner。ClobAuth 获取已有凭证，只在本页内存复用。切换账户、网络、断开、离页、关闭实时同步时清除。禁止把密钥、请求头、签名或原始账户响应写入日志、文档或存储。
3. `position-stream.v1.mjs` 直连官方 User Channel，按场次过滤、去重、重连，并触发链上与本金复核。保留前台 18 秒轮询和回到页面刷新。MATCHED 只表示匹配，不保证可卖。
4. `recovery-order.v1.mjs?orders=4` 在签名前后核对账户、场次、方向、份数、成本、价格档位、最低份数、余额、授权及挂单。曾遇 HTTP 400。/data/orders 按 asset_id 筛选必须同时带 market（condition ID）。/data/wallet-open-orders 还覆盖其他签名者。两者终页分别为 LTE= 和空字符串。分页不完整、存在卖单、归属不符时停止。
5. V2 持仓以 position ID 查询，/balance-allowance 使用 CONDITIONAL-V2、token_id、signature_type=3。按百万分之一份比较 Exchange V3 授权。签名由 `sdk-entry.mjs` 通过官方 OrderBuilder 生成，POLY_1271、SELL、GTC。L2 签名路径与正文必须和实际请求一致。禁止自动批准、自动重发或跳过校验。
6. Web Locks 防并发，localStorage 仅为防重记录保存本场截止时间，按钱包、方向、品种、周期隔离，兼容 BTC 15M 旧键。提交结果未知或已受理均锁定至换场。官网撤单后也不自动重挂。不同设备间没有本地互锁。
7. 依据见 [官方变更](https://docs.polymarket.com/changelog/predictions)、[账户查询](https://github.com/Polymarket/ts-sdk/blob/main/packages/client/src/actions/account.ts)、[用户推送](https://docs.polymarket.com/api-reference/wss/user)。升级前重新检查接口契约。SDK 版本以 package-lock.json 为准，勿手改生成的 order-sdk.v1.mjs。

## 变更验收与恢复

- 在仓库根执行 `npm ci`（新环境），`npm test`、`node checks/recovery-browser.mjs`（本机 Chrome）和 `git diff --check`。修改 SDK 时先 `npm run build`。模拟必须校验请求方法、查询参数、签名域、请求体和回执，不可仅按 URL 返回成功。
- 复测上述 1H 示例、双向仓、无仓、尾仓、待同步、不可回本、部分成交、账户和场次切换、拒签、签名前后 400、断网、同截止时间跨品种防重。50% 及抽屉复制、切换图表不应触发签名。UI 改动同步维护选择器与交互断言。
- 仅在授权发布时核对目标 Worker、当前版本与回滚点并 dry-run。发布后只读核对实际入口及模块、四周期行情、双图、钱包与无意外发单。实盘由用户验证。
- 本地用 `git diff odds-live-20261221-recovery -- public worker.mjs checks tests` 复核变化，或 `git worktree add --detach ../odds-reference odds-live-20261221-recovery` 在独立目录检查。生产回滚与本地恢复分开处理，回滚不会撤销交易所订单。

## 顶部四卡片接线（基线之后）

- 顶部依次为风险提示、场次倒计时、回本试算或保本挂单、距目标价。图表周期独立于预测周期。沿用现有市场范围，七品种 15M 和 1H，另含 BTC 4H 和日盘。
- 无仓时由 recovery-preview.v1.mjs 使用 /api/odds 的 preview 参数，从当前批次取所选品种两侧卖盘。买入价显示卖一，预计份数逐档计入买入费，75% 回本价复用 limitQuote。报价满 12.5 秒、场次或合约不符时不沿用。试算金额默认 10 U，仅存 odds-preview-budget-v1，禁止传给真实订单或用作本金兜底。
- 有仓时由原持仓回调切换 #recoveryCard。#positionQuickCopy 从图表移入卡片，保留原事件绑定，50% 复制，75% 手动挂卖。切换本身不触发签名或发单。低于 0.01 份按原规则清仓。抽屉仍可检查和修正本金。
- 回归覆盖 tests/recovery-preview.mjs、tests/card-depth.mjs 和 checks/recovery-browser.mjs。试算设为 25.5 U 后，1H 基线仍须卖 14.7 份 × 69¢。浏览器用隔离钱包和拦截请求验证，不代表新版本实盘成交。
- 四卡片生产版本 `7bf94c8c-5c0b-4064-96fd-07cc6dcbe12f`。发布后只读验证五个静态文件与本地一致、四周期 BTC 盘口、BTC 到 ETH 切换、双图和钱包入口。

## 真实复盘与 75% 旁路记录

- 发布前生产回滚点为四卡片版本 7bf94c8c-5c0b-4064-96fd-07cc6dcbe12f。当前入口 workspace-board.v37.mjs?cards=2，recovery-order.v1.mjs?orders=5，签名与看板都用 position-session.v1.mjs?orders=4。保留原提交锁、参数、双重核验、单次 POST 和回执判断。只在成功受理通知后异步调用 review-journal.v1.mjs，不等待记录完成，失败不会重试订单。
- 按浏览器、钱包、合约、订单 ID 在 IndexedDB 保存受理摘要与已观察到的累计匹配量。只接收账户流同一订单的卖单更新，按资产校验并防倒退。先推送后回执时短暂缓存在内存。无服务器备份，不保存凭证、请求头、签名或完整回执。浏览器清理数据、隐私模式、关闭页面、断网或推送延迟可能缺失。无受理证据的历史、撤单前尝试、拒单和提交结果未知均不当作新受理单。
- 真实数据走原 /api/wallet-review，wallet-history.mjs 只为成交明细追加 token。review-model.v1.mjs 核对挂单时同资产的历史净份数和待回本金，按挂单后截止前的同向实收判断是否回本（含手动卖出），不假设卖出比例或匹配即回本。手填本金、二次加仓、缺历史或过期数据等情况保留待核实。只在单方向完整记录且官方盈亏与回款对齐时计尾仓赎回。一个市场双向挂卖按订单单独统计，整场盈亏不累加两次。
- 最大已实现回撤按累计已实现事件计算，同一时间合并。胜率与单场最大亏损仅看区间内官方完整场。保留旧时机、退出与资金流分析。手续费按逐笔实际收付与份数乘价的方向差估算，缺项、组合市场、异常差额不推算，不再从官方盈亏扣除。文档参考 https://docs.polymarket.com/api-reference/wss/user 和 https://docs.polymarket.com/migrate/data-api-v1-to-v2 。
- 新增回归 node checks/review-browser.mjs，覆盖账户隔离、推送早到、页面切换、详情费用、手机与返回看板。node checks/recovery-browser.mjs 增加本机记录不可写、关联受理单和原 1H 样例成交更新。测试均使用拦截的交易接口，线上只读验收。
- 生产版本 262bcca7-062a-45ef-b350-96155c1ff6eb，部署时流量 100%。上线前通过 49 项 Node 测试、43 组挂卖浏览器模拟和复盘浏览器专项。上线后 Chrome 验证 13 份静态文件哈希、四周期盘口、公开活动样本交易记录与费用详情、双图与钱包入口。未在生产签名或下单。

## 趋势复盘 · 2026-12-21

生产版本 b46fc4ef-c9c1-4d0b-aa21-bd68d3dc3d70，趋势功能前版本 262bcca7-062a-45ef-b350-96155c1ff6eb。仅复盘读取行情，不影响交易判断、签名与挂单。
- 默认 1H/15M，可切换 15M/5M、4H/1H。trend-study.v1.mjs 按首笔买入截断 Gate 永续历史，聚合连续已收盘 K 线。36 根大周期中用左右各两根确认局部高低，最近两组高低点同步抬高或降低并检查结构，结合方向及小周期最近三根收盘判定。缺历史、双向、非涨跌市场不能强行归类。该价格非结算价。
- trend-panel.v1.mjs 以本期官方完整单向场统计，按同品种同预测周期相邻首买间隔 30 分钟分组，无前序场次不计入两种间隔。持有对照需本机回本记录及已核对的余仓兑付证据，固定买入数量比较，不能据此推断未核实样本。
- /api/trend-bars 只接收公开品种、周期和时间区间。线上部分历史请求返回 503，加入无凭证 Gate 直连备用，失败时显示待核实。实测线上公开样本 4/4，三组周期切换通过。趋势专项 5 项、复盘界面、原挂卖 43 组模拟验收通过，未执行实盘。

## K 线场次底色 · 2026-12-22
生产 0331c747-0554-4eaa-91b4-4f8c02435fea，前版 b46fc4ef-c9c1-4d0b-aa21-bd68d3dc3d70。入口 workspace-board.v37.mjs?cards=2&bands=1。round-bands.v1.mjs 将底色挂在蜡烛图底层，仅按 marketKey 的预测周期和 roundWindow 生成分界。按开盘时间从柱中心向左偏半根，4H 与日盘按纽约时间处理。深色主题用低透明度蓝色，单场窄于一个物理像素时混合底色以免出现摩尔纹。无订阅、存储和交易逻辑变更。
验收 npm test 56 项、node checks/bands-browser.mjs 双图像素与手机布局、挂卖 43 组模拟和复盘浏览器通过。线上四个文件逐字节一致、四周期盘口 7/7/1/1、双图底色、切换 ETH 及钱包入口通过，没有生产签名或下单。

## 关闭网格与场次底色开关 · 2026-12-22
生产 0a43249a-718f-4c98-8dbe-37b3464d7c3e，回滚点 0331c747-0554-4eaa-91b4-4f8c02435fea。图表横纵网格固定关闭，#chartBands 紧邻 #chartTarget，同步两图，偏好存入 poly-odds-dual-v1.bands，默认开启。56 项测试、43 组挂卖模拟、复盘与双图浏览器检查通过。生产 Chrome 核验切换、刷新、ETH、复盘与钱包入口，无实盘签名或订单。
