# 寻单 · Bounty Lens

用 MoonBit 筛选技术悬赏，核对收款渠道、AI 使用范围、申请成本和竞争情况。每条记录保留原文、金额原币种、核验入口与下一步。扫描只读公开页面和 GitHub 公开任务。

## 运行

Windows 便携包解压后双击 `refresh.cmd`。脚本使用 Node.js 22+ 和包内的 MoonBit 构建产物。GitHub 采集使用已登录的 GitHub CLI，缺少时看板会显示该来源失败，仍可查看其他来源。可直接在浏览器打开 `dist/board.html`。

从源码运行需要 MoonBit 工具链和 Node.js。已在 moonc 1.0.0-rc3、Node.js 24 上验证。项目无第三方 npm 运行依赖。安装工具链后，在仓库根目录运行以下命令。

```sh
moon check --target js
npm test
node main.mjs --offline
```

`npm test` 执行 MoonBit 测试、发布构建和 Node 夹具测试。最后一条命令从 `sources/manual.json` 生成 `dist/offline.html` 与 `dist/offline.json`，可离线检查人工记录的有效期。

```sh
npm start
```

在线扫描新建或更新 `dist/board.html` 和 `dist/board.json`。再次运行时，打开「有变化」查看本次新增、价格和招募状态变化。可用 `node main.mjs path/to/reports` 指定独立输出目录。每次成功扫描后保留各来源最近的完整数据，保存在该目录的 history 下。部分失败退出码为 2，受影响的来源沿用此前完整基线。窗口外的任务不自动判作关闭。

## 数据范围

- 智城读取公开项目页前 12 条。支付宝指平台提现通道，发包方活跃情况、单笔资金托管、账户认证费和 AI 许可需要另查。
- Expensify 对按创建日期排序的前 12 条 Help Wanted 问题提取标题美元报价。每条最近最多 100 条评论，按本轮符合提案模板的 GitHub 用户去重。模板外提案、历史评论和口头约定可能漏记。银行卡渠道依据 Upwork 官方 CNY 提现说明。
- 人工来源记录在 `sources/manual.json`，以 checked 表示核验日。核实整个列表后再更新该日期。7 天后程序把开放状态降为待核实。金额、报名资格和收款账户以原任务为准。

## 复用

数据结构见 `entry.mbt`。日期使用北京时间 YYYY-MM-DD，空字符串代表未知日期，竞争数未知填 -1。添加数据源时在 `sources` 下实现一个返回 Listing 数组的函数，并在 `main.mjs` 中登记。来源不完整时设置数组属性 `partial = true`。

```js
import { evaluate } from './_build/js/release/build/bounty_lens.js'
import { readFileSync } from 'node:fs'

const {items} = JSON.parse(readFileSync('sources/manual.json','utf8'))
const rows = JSON.parse(evaluate(JSON.stringify(items), '2027-01-01'))
console.log(rows.map(row => [row.item.id, row.bucket, row.reasons]))
```

MoonBit 包同时提供 decode、rank、review、checked_items、changes、render_detail。日期比较、排序、理由、变更检测和详情 HTML 都由 MoonBit 实现。Node.js 负责网络采集、调用 GitHub CLI 和读写文件，浏览器负责列表交互。

默认策略将需要前置付费、禁止 AI、仅代币支付、关闭或已指派的任务排除。超过 30 天且无截止日，或参与人数至少 5 的任务进入暂缓。先看「优先查看」中的原始条款，再确认本人收款与参与资格。规则见 `policy.mbt`。

## 许可

原创代码采用 MIT 许可。便携版构建产物包含 MoonBit 核心库，相关声明见便携包的 third-party 目录。外部任务内容由原发布方提供。
