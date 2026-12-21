# Odds · 涨跌看盘

[打开 Odds](https://odds.laomo.app/) · Polymarket 涨跌市场的看盘与交易复盘工具。**看盘不需要钱包；连接钱包仅查询持仓和历史。点击顶部 75% 挂卖后，签名确认会提交真实卖单。**

## 正式站

![Odds 正式站看板：左侧实时赔率、三档买盘和右侧双周期 K 线](docs/screenshots/odds-dashboard.png)

- **赔率与深度**：支持 15M、1H、4H、D（当前 4H、D 自选提供 BTC）。选中卡片后，报价、倒计时和目标价按同一预测场次更新。赔率是投入 1 U（含买入费）且方向判对时的**预估总回款，含本金**，不是净利润。小条是买一向下 1¢ 内的累计份数，点击可看同一快照的买盘前三档。
- **双周期 K 线**：上下图可独立选 1M、5M、15M、1H、4H、D；EMA20 和目标价各有开关。K 线与波幅优先由浏览器直连 Gate 永续，网络不可用时使用 Worker 回退。看盘时间以美东时间（ET）显示。
- **BTC 目标价与差价**：15M、1H、4H、D 的差价使用 Polymarket 同场次目标价与官方口径参考现价，不使用 Gate K 线价格代替。行情短暂中断时保留本场最后有效报价，标明已过时；换场不复用旧场报价。
- **钱包与回本**：从独立钱包入口连接浏览器扩展，批准后自动核实 Polymarket 交易地址。持仓、复盘与全局连亏共用该地址。回本抽屉优先从已核实成交计算待回本金，数据不足时才手填。支持 50%、75% 或自定义卖出份数反算并复制参考限价，不挂单。买一估值不保证成交；链上份数不等于扣除挂单后可卖的份数。
- **风险与报价诊断**：波幅跟随当前选中的品种，连亏按已连接地址全局统计。波幅取设定窗口内已收盘的 1M K 线高低差，提醒只供观察。顶栏状态可查看缺报价的品种、周期、方向、原因和处理建议；可重新检查，有核实链接时可直达官方盘口。

## 交易复盘

![Odds 复盘概览：累计已实现盈亏、已实现回撤和核算覆盖；图为模拟样本](docs/screenshots/odds-review-demo.png)

*复盘截图使用明确标注的模拟成交，不包含个人钱包、仓位或历史。*

- **盈亏概览**：默认分析该地址的全部市场。分开显示已实现、未实现、待结算和核算覆盖；累计曲线不是账户余额，历史数据不完整时会明示。
- **进出场时机**：15M 按盘前及开场后的三段统计；其他可核实开收场的周期按相对时段单独比较。可切换场均盈亏、盈利率与场数，并查看明细。
- **退出结果、成交明细**：按记录区分到期前卖出、到期结算、仍持仓和待核实等类别，不推断主观止盈或止损。可按时间和市场筛选，逐场展开实际成交。无需导入 CSV。

## 实时持仓与 75% 一键挂卖

[实盘基线、历史故障、回归检查及恢复方法](docs/recovery-baseline.md) · 2026-12-21 已由用户确认 BTC 1H 挂单成功。

连接钱包后，先点击图表上方「实时持仓」签名认证，或首次挂卖时认证。浏览器直连 Polymarket [User Channel](https://docs.polymarket.com/api-reference/wss/user)。收到所选场次成交消息后先显示本笔匹配信息，立即刷新链上持仓及实际本金，余额未更新会短时补查。推送不会直接改可卖份数或发单。断线自动重连，保留前台每 18 秒定时查询，返回页面也会刷新。后台标签页可能被浏览器暂停。


所有已支持的市场均可从上图工具栏点击 75% 挂卖。15M、1H 支持 BTC、ETH、SOL、XRP、HYPE、BNB、DOGE，4H、D 支持 BTC。按自选卡片的预测周期确定场次，切换 K 线粒度不会改变下单标的。50% 按钮与回本抽屉仍保留复制功能。按当前持仓的 75% 向下取至 0.01 份，按待回收本金、费率和最小价格档向上取限价。无法自动核实本金时先在抽屉核对手填金额。低于本场最小份数、最高价仍无法回收、已有卖单时停止。剩余持仓由用户管理。

使用 Polygon 主网 Deposit Wallet。每页首次签 ClobAuth 读取现有 API 凭证，每笔单独签卖单。凭证只在当前页面内存中使用，关闭实时持仓、刷新、切换账号或链后清除，浏览器直接请求 Polymarket，无自动授权、创建密钥或后台代签。GTC 单可能立即成交、部分成交或不成交。官网查看订单和撤单。受理或结果未知后，本浏览器同钱包同场同方向锁定至换场，撤单后也不会自动重挂。跨设备无法互锁。

### 挂卖接口与验收

- 按 [Polymarket 接口更新](https://docs.polymarket.com/changelog/predictions) 和 [官方 SDK](https://github.com/Polymarket/ts-sdk/blob/main/packages/client/src/actions/account.ts) 同时传入本轮 condition ID（`market`）和方向对应的 V2 position ID（`asset_id`）。签名前和签名后均核实 `/data/orders` 及 `/data/wallet-open-orders`，覆盖同钱包其他签名者。不完整分页停止提交，两接口终页标记分别为 `LTE=`、空字符串。
- `/balance-allowance` 查询使用 `CONDITIONAL-V2`、`token_id` 和签名类型 3。按百万分之一份比较 Exchange V3 授权量和应卖数量，不自动授权。签名使用 Polygon、Deposit Wallet、SELL、GTC。仅在确认响应成功且返回有效订单 ID 与已知状态时显示受理，未知结果不重发。
- 隔离 Chrome 测试会校验查询参数、签名请求、请求头、订单体和响应处理，覆盖签名前后 HTTP 400、其他签名者挂单、授权不足、提交超时等情况。真实账户授权和真实撮合需要独立实盘确认。

执行 `npm ci && npm run build` 从 sdk-entry.mjs 重建浏览器 SDK。运行 `node checks/recovery-browser.mjs` 使用独立 Chrome、模拟钱包及全量请求拦截验证。模拟通过不等于实盘验收。

## 本地运行

前端是静态 HTML / CSS / JavaScript，服务端是 Cloudflare Worker。需要 Node.js 22+，行情查询需要访问公开数据接口，仓库测试使用模拟数据。

```bash
git clone https://github.com/laomoai/odds.git
cd odds
node --test tests/*.mjs
npx wrangler@4.73.0 dev --local --port 8787
```

打开 `http://127.0.0.1:8787`。`/recover.html` 可手动试算。本地开发版基于 12 月 18 日已核对的正式版（Cloudflare 版本 `d89aeb94`）对应的应用源码，部署配置已去除生产账户及路由。

自行部署时，使用自己的 Cloudflare 账户。复制 `wrangler.toml` 为 `wrangler.production.toml`，修改 Worker 名称，并在 `[assets]` 前配置自己的域名。不要把私人账户配置或部署凭据提交到仓库。

```bash
npx wrangler@4.73.0 login
npx wrangler@4.73.0 deploy --config wrangler.production.toml
```

## 开发入口

- `worker.mjs`：Cloudflare Worker 和同源 API。
- `public/index.html`：页面入口。前端脚本有多个历史版本，修改时从 HTML 的引用和模块导入确认当前版本（看盘入口 `workspace-board.v37.mjs`）。
- `public/chart-transport.v2.mjs`：浏览器直连行情与 Worker 回退。
- `tests/`：盘口、换场、持仓、价差、复盘及行情降级回归测试。

## 数据与隐私

使用 Polymarket 公开市场、订单簿与交易数据、Polygon 持仓及 Gate 行情。浏览器保存自选、偏好和已绑定的公开地址；持仓与历史查询会通过服务端读取相应公开数据。应用不保存钱包私钥，不代用户交易。盘口、手续费、回本挂价和历史统计均供核对，不保证成交或收益。

图表使用 TradingView Lightweight Charts™，第三方许可证和通知位于 `public/vendor/`。
