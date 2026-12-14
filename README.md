# Odds · 涨跌看盘

Polymarket 实时赔率、双周期 K 线、持仓回本计算与 BTC 15M 风险提醒。正式入口：[odds.laomo.app](https://odds.laomo.app/)。

Odds 是一个只读的 Polymarket 加密资产涨跌市场工作台。它不连接钱包、不签名、不下单，也不保存交易密钥。

## 功能

- **左栏：赔率。** 关注 BTC、ETH、SOL、XRP、HYPE、BNB、DOGE 的 15 分钟和 1 小时市场，自选可排序。赔率表示投入 1U（含买入费）后，判对时预计拿回的金额（含本金），不是净利润。买盘份数是买一向下 1¢ 范围内的累计挂单。
- **卡片买盘：** 用小条显示买一往下 1¢ 的累计份数；点 UP / DOWN 各自的小条，在原卡片内展开该方向买一至买三。强调色标出纳入累计的档位。小条与明细使用同一轮同一份盘口快照。
- **图表：双周期 K 线。** 点击赔率卡片切换品种。上下图各自可切换 1M、5M、15M、1H、4H，并可开启 EMA20。「目标价」开关默认关闭，选择会保存在当前浏览器。打开后，金色虚线标出所选 15M / 1H 场次的 Polymarket 目标价，换轮自动清除，未取得时不估算。K 线与实时参考来自 Gate 永续；价差仅供对照，不是 Polymarket 结算价差。
- **持仓：按需展开。** 填入实际持有 Polymarket 代币的公开地址，图表右上角会显示本场 UP / DOWN 链上份数及各自的买一估值。点击展开回本抽屉，不压缩 K 线。抽屉按当轮买一价估算持仓金额（不扣手续费，不保证成交）；已保存地址只显示后 6 位。手填待回本金，也可以在「本金」里保存常用金额。选择 50%、75% 或自定义份数，即可反算最低参考挂价。
- **页头：风险提醒。** 选中 BTC 15M 后，页头显示滚动波幅与钱包连亏。触发时用图标和一条明确的行动提醒提示；点击可调参数、查看历史或手动校准。
- **换轮与异常。** 按场次结束时间清除旧结果，只读取新场次匹配的代币与盘口。链上查询失败不等于空仓；盘口或费率缺失时不估算挂价。

### 回本口径

待回本金由你确认。如果此前已卖出一部分，可按原净投入减去实际已回收净额填写。参考挂价按当前最小价格档位向上取整，并预留适用的卖出吃单费。结果假设指定份数全部成交，不保证能以该价格成交。链上份数不扣未成交委托所占份数，不等于可卖数量。

## BTC 15M 风险提醒

选中左侧 **BTC · 15M**，再点击页头中间的提醒面板。未触发时只显示数据，**不代表适合交易**。触发时显示图标、建议和原因；同时触发时只显示较谨慎的一条。不下单、不拦单。提示音默认关闭。

| 指标 | 默认值 | 计算口径 |
| --- | --- | --- |
| 45 分钟波幅 | 低于 **0.55%** 提醒别追价，低于 **0.32%** 提醒观望，低于 **0.17%** 提醒暂停 | 最近 45 根已收盘的 Gate BTC 永续 1M K 线，高价减低价；百分比以最高与最低价的中点为分母。不是 45 分钟前后两点的涨跌。缺线或过期时不显示数值。 |
| 连续亏损 | **2 场**提醒下一笔减半，**3 场**起提醒暂停 | 按 BTC 15M 场次先后统计。同场的 UP、DOWN 和分批卖出合并，盈利清零，打平不增加也不重置。尚未平仓或结算的部分不当成已实现结果。 |

波幅窗口、百分比或美元阈值、连亏档位均可修改。默认阈值是观察用参数，不是回测验证过的入场规则。

**钱包历史不需要 CSV 或签名。** 复用「持仓」中已填的公开钱包地址，读 Polymarket Data API v2。优先查最近场次；找到足以确定当前连亏的盈利场次就不继续翻页，最多回查 14 天。如果只核实了连续亏损的一段、没有核实它从哪一场开始，显示 `≥ N 场`。已确认的金额按平台仓位盈亏与结算口径计算，不含独立返佣或奖励。尚有未结算的旧场次可能改变结果时，不报零。

同步短暂失败时，最多保留 15 分钟内的上次记录，标注「上次连亏」，但不拿旧值触发新提醒。点开面板可查看同步时间与近期场次，也可以临时手填场数；点「恢复自动」切回钱包数据。手动校准不会修改历史交易。

## 本地运行

需要 Node.js 22 或更新版本。前端是静态 HTML、CSS 和 JavaScript，后端是 Cloudflare Worker，不用另外构建前端或创建数据库。行情查询需要访问外部公开接口；单元测试使用模拟数据。

```bash
git clone https://github.com/laomoai/odds.git
cd odds
node --test tests/*.mjs
npx wrangler@4.73.0 dev --local --port 8787
```

打开 `http://127.0.0.1:8787`。也可以打开 `/recover.html`，用手动数据试算，无需填写地址。

自行部署时，先登录自己的 Cloudflare 账户，复制 `wrangler.toml` 为已被 Git 忽略的 `wrangler.production.toml`，在其中设置自己的 Worker 名称及自定义域名，例如在 `[assets]` 之前添加：

```toml
routes = [{ pattern = "odds.example.com", custom_domain = true }]
```

然后运行：

```bash
npx wrangler@4.73.0 login
npx wrangler@4.73.0 deploy --config wrangler.production.toml
```

配置默认关闭 `workers.dev` 和公开版本预览。仓库未包含生产账户标识、部署凭证或用户数据。

## 数据与接口

| 接口 | 用途 |
| --- | --- |
| `GET /api/odds?period=15m` | Polymarket 当轮赔率；也可传 `1h` |
| `GET /api/chart?symbol=BTC&period=5m` | Gate 永续 K 线 |
| `GET /api/orderbook?symbol=BTC&period=15m` | 当前场次的两侧盘口与已验证费率；页面内使用同快照的 odds?book=BTC 参数 |
| `GET /api/target?symbol=BTC&period=15m` | 当前 15M / 1H 的 Polymarket 目标价，缺失为 null |
| `GET /api/reference?period=15m` | Gate 参考价格与当轮方向 |
| `POST /api/recover` | 当前场次的链上份数与参考盘口，JSON 字段为 `wallet`、`symbol`、`period` |
| `POST /api/risk-history` | BTC 15M 的已确认场次与连亏摘要，JSON 字段为 `wallet`；无法确认的连亏返回 `streak: null` |

Worker 使用 [Polymarket Gamma 和 CLOB](https://docs.polymarket.com/api-reference/predictions/overview) 核对场次、代币和盘口。当前持仓从 [Polygon 上的 Polymarket 合约](https://docs.polymarket.com/resources/onchain-position-data) 读取；历史按 [Polymarket Data API v2](https://docs.polymarket.com/migrate/data-api-v1-to-v2) 返回的仓位数据归并。这两个来源分开，当前场次持仓可读不代表历史一定可用。

公开地址、本金快捷值、风控设置和最近一份历史记录存在当前浏览器。查询时，Worker 会将公开地址提供给对应的链上节点或 Polymarket 数据接口；地址不放在 Odds 页面 URL，也不写入项目数据库。待回本金在浏览器内计算，不提交给行情服务。

- `worker.mjs`：Worker 路由、市场发现、赔率与盘口。
- `position-chain.mjs`：按场次和合约读取链上份数。
- `risk-history.mjs`：钱包历史的分页、场次归并和连亏统计。
- `gate.mjs`：参考价格与 K 线数据。
- `public/`：工作台、独立试算页与静态资源。
- `tests/`：行情校验、节点切换、换轮隔离、回本计算与风险提醒测试。

图表使用 TradingView Lightweight Charts™，第三方许可证和通知位于 `public/vendor/`。Odds 不是交易终端，显示结果仅供参考。
