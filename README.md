# Odds · 涨跌看盘

实时赔率、双周期 K 线与持仓回本计算。正式入口：[odds.laomo.app](https://odds.laomo.app/)。

Odds 是一个只读的 Polymarket 加密资产涨跌市场工作台。它不连接钱包、不签名、不下单，也不保存交易密钥。

## 功能

- **左栏：赔率。** 关注 BTC、ETH、SOL、XRP、HYPE、BNB、DOGE 的 15 分钟和 1 小时市场，自选可排序。赔率表示投入 1U（含买入费）后，判对时预计拿回的金额（含本金），不是净利润。买盘份数是买一向下 1¢ 范围内的累计挂单。
- **卡片买盘：** 用小条显示买一往下 1¢ 的累计份数；点 UP / DOWN 各自的小条，在原卡片内展开该方向买一至买三。强调色标出纳入累计的档位。小条与明细使用同一轮同一份盘口快照。
- **图表：双周期 K 线。** 点击赔率卡片切换品种。上下图各自可切换 1M、5M、15M、1H、4H，并可开启 EMA20。「目标价」开关默认关闭，选择会保存在当前浏览器。打开后，金色虚线标出所选 15M / 1H 场次的 Polymarket 目标价，换轮自动清除，未取得时不估算。K 线与实时参考来自 Gate 永续；价差仅供对照，不是 Polymarket 结算价差。
- **持仓：按需展开。** 填入实际持有 Polymarket 代币的公开地址，图表右上角会显示本场 UP / DOWN 链上份数及各自的买一估值。点击展开回本抽屉，不压缩 K 线。抽屉按当轮买一价估算持仓金额（不扣手续费，不保证成交）；已保存地址只显示后 6 位。手填待回本金，也可以在「本金」里保存常用金额。选择 50%、75% 或自定义份数，即可反算最低参考挂价。
- **换轮与异常。** 按场次结束时间清除旧结果，只读取新场次匹配的代币与盘口。链上查询失败不等于空仓；盘口或费率缺失时不估算挂价。

### 回本口径

待回本金由你确认。如果此前已卖出一部分，可按原净投入减去实际已回收净额填写。参考挂价按当前最小价格档位向上取整，并预留适用的卖出吃单费。结果假设指定份数全部成交，不保证能以该价格成交。链上份数不扣未成交委托所占份数，不等于可卖数量。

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

Worker 使用 [Polymarket Gamma 和 CLOB](https://docs.polymarket.com/api-reference/predictions/overview) 核对场次、代币、盘口和价格档位；持仓从 [Polygon 上的 Polymarket 合约](https://docs.polymarket.com/resources/onchain-position-data) 读取，备用节点用于主节点失败时。公开地址与本金快捷值保存在浏览器；查持仓时，公开地址经 Worker 发给所用 Polygon 节点，不放入页面 URL，不由应用长期保存。待回本金在浏览器内计算，不提交给行情或区块链服务。

- `worker.mjs`：Worker 路由、市场发现、赔率与盘口。
- `position-chain.mjs`：按场次和合约读取链上份数。
- `gate.mjs`：参考价格与 K 线数据。
- `public/`：工作台、独立试算页与静态资源。
- `tests/`：行情校验、节点切换、换轮隔离与回本计算测试。

图表使用 TradingView Lightweight Charts™，第三方许可证和通知位于 `public/vendor/`。Odds 不是交易终端，显示结果仅供参考。

### BTC 15M 风险提醒

选中 BTC 15M 时，页头居中展示一条提醒。正常时显示波幅与连亏数；风险达到阈值时显示最需要做的事和触发原因。点击徽章可切换阈值单位、修改窗口与等级、查看钱包场次、选择提示音或临时手动校准。此功能只读，不接触签名、订单或资金。

- 波幅使用 Gate BTC 永续最近 45 根已收盘 1M K 线（窗口可调），以区间中点作分母。必须连续且新鲜；缺线显示不可用。
- 连亏复用浏览器已保存的公开地址，使用 Polymarket Data API v2 的开放、已退出、可结算仓位。过去 14 天按场次顺序汇总同场两边，平局跳过，遇正收益清零；没有已结束场次、过去场次的结果还可能影响连亏或上游欠新时，不报零。还没出现过盈利场次时，连亏显示为下限。正常现金回收和已结算残余分开归并；金额按来源盈亏口径，不含独立返佣或奖励。
- 来源可暂时延迟。已保存的公开地址仅在查询时发送，调用不把地址放进浏览器请求 URL；手动校准只存在浏览器，不改历史。
- 阈值是观察用参数，不是已验证的交易规则或开单限制。可用 `node tests/risk.mjs` 验证分级、缺线、分次退出与重复快照处理。

钱包历史优先核对近期场次，找到最近一次盈利后即能确定连亏，不为计算同一个结果强制读满两周。若只核到一段连续亏损则显示下限。来源短暂失败时可显示 15 分钟内的上次记录和同步时间，但该旧值不触发连亏提醒。
