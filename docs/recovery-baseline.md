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
