# 0号地下机房：值班守则

> 一款给中小学生和青少年玩的规则怪谈解谜网页游戏。你坐在地下机房的值班台前，手里只有一本《值班守则》，要靠它熬过四个夜班。
> 玩的时候不出现任何计算机专业名词；每一夜交完班，打印机吐出的《异常复盘档案》才告诉你：刚才你其实做了一件计算机科学里的什么事。

[English below](#sector-0-night-shift-rules)

## 马上开玩

| 方式 | 怎么做 | 适合 |
|---|---|---|
| 在线版 | 打开 <https://jgshen-maths.github.io/sector0-cs-game/> | 有网的电脑、平板、手机 |
| 离线单文件版 | 下载 <https://jgshen-maths.github.io/sector0-cs-game/offline/sector0-offline.html>（右键「另存为」），以后双击这一个文件就能玩，不用联网、不用安装 | 教室断网、拷进 U 盘发给学生、课堂大屏 |

- 推荐用较新的 Chrome、Edge、Safari 或 Firefox。手机竖屏也能玩完四夜。
- 有声音（全部是浏览器现场合成的工业音效与背景音乐，没有任何音频文件）。第一次点一下台面就会出声；台上的「扬声器」管音效，「收音机」管背景音乐。
- 进度存在这台设备的浏览器里（本地存档）。在线版和离线文件各存各的；换浏览器、清浏览器数据会从头开始。

## 故事

0 号地下机房的上一班值班员 **019** 失联在地下深处，电梯一层一层锁死了。你是接班员 **020**。每一层都有一处故障：照着守则修好它、交完这一层的班，电梯才肯带你往下一层走。

守则里到处是 019 用红笔留下的批注。有的帮你，有的像是在提醒你：别什么都信。

| 楼层 | 夜 | 你在那里做什么（不剧透） |
|---|---|---|
| B2 | 第一夜《断电与隔离门》 | 拨开关恢复通风，在监控日志里找出门外那个「人」的破绽，重接防爆门和逃生舱口的电路 |
| B3 | 第二夜《1024 号幽灵节点》 | 1024 台机柜里藏着一台不在图纸上的，只给你 10 次下钳的机会 |
| B4 | 第三夜《被污染的电报》 | 收电报、理纸带、修被弄脏的孔，还要管好四台机器谁先用电 |
| B5 | 第四夜《对讲机里的同事》 | 对讲机里有两个人都说自己是 019；最后一页守则自相矛盾，收台有两种拉法 |

## 怎么玩

- **一切都在控制台上**：按钮、拨杆、开关、导线、纸带、拨号盘。没有选择题，你要亲手操作、亲手举证。
- **先读守则**：台面上的「守则夹」就是这一层的守则（手机上从底部的把手拉起）。条款就是答案的全部线索，019 的红笔批注是提示。左右方向键也能翻页。
- **进场简报**：每层开局有三页手动翻的简报，讲清这一层出了什么事、怎样才算交班；看熟了可以按「跳过简报」。
- **出事不要紧**：违反守则会出事——屏幕抖一下、盖一个红章，大约 3 秒后倒带回到出事前，已经做好的进度都还在。每层有 6 种出事方式，盖过的章收进这一层的「档案柜」（台面顶上的「异常死亡档案 x/6」）。
- **主控大厅（B1）**：选楼层、看每层最快交班用时。四层共 24 份档案都在大厅的「总档案柜」里，收齐有惊喜。
- **两种氛围，一键切换**：默认「深夜值班」（微恐、克制，没有血腥和突然吓人的画面）；台上的氛围拨杆可以换成「科技馆断电夜」（轻松的探险版，适合 6～12 岁和课堂大屏）。两种氛围是同一套谜题，换了也不丢进度。
- **中文 / English**：大厅和台上的语言拨钮一键切换，随时可换。
- **键盘**：Esc 合上档案、复盘与守则抽屉；简报里 Enter 或空格翻页。

## 给老师和家长

- 四夜连着一条主线，要按顺序玩（电梯也只肯一层一层下）。每一夜都可以中途离开，下次重进这一层从头开始，档案柜里收过的章不会丢。
- 谜题背后的计算机科学，只在通关后的《异常复盘档案》里揭晓：第一夜是编码与组合电路，第二夜是二分查找，第三夜是数据校验与多任务调度，第四夜是约定暗号与形式推理。可以先让学生玩、再一起读复盘档案。
- 课堂大屏推荐「科技馆断电夜」+ 离线单文件版。
- 地址栏可以加参数：`?skin=museum`（科技馆）、`?lang=en`（英文）、`?seed=任意文字`（让全班拿到同一道题，方便一起讨论）。
- 想重新开始：大厅里的「撕掉交接记录」（科技馆叫「擦掉探险记录」）要按两次才生效。

---

## 开发

技术栈：Vite + TypeScript + Vitest + Playwright + `vite-plugin-singlefile`；GitHub Actions 跑门禁并自动部署 GitHub Pages。不依赖任何外部图片、字体、音频或网络服务。

```bash
npm ci
npm run dev          # 本地开发服务器
npx tsc --noEmit     # 类型检查
npx vitest run       # 引擎与文案单测
npm run build        # 线上版 dist/ + 离线单文件版 dist/offline/sector0-offline.html
npm run build:offline  # 只构建离线单文件版
npx playwright install --with-deps chromium && npx playwright test  # 1440 / 390 双端端到端（含离线版四夜总回归）
```

目录：

- `src/engine/`：纯逻辑引擎（不碰 DOM，全部可单测）：四夜谜题、结局判定、守则、存档、中英双语字典（`gameState.ts`、`i18n-en.ts`）。
- `src/ui/`：控制台界面、Web Audio 音效与背景音乐。
- `tests/*.test.ts`：Vitest；`tests/e2e/*.spec.ts`：Playwright（截图与检查报告写到 `.duet/screenshots/<工单号>/`）。
- `.duet/`：产品规范 `SPEC.md`、剧情与伏笔台账 `LORE_LEDGER.md`、工单路线 `ROADMAP.md`、每张工单的方案 `plans/` 与审计 `audit/`。

许可证：MIT。

---

## Sector 0: Night Shift Rules

A rules-horror puzzle game for the browser, made for school-age players. You sit at the duty desk of an underground machine room with nothing but a rule binder, and you have to get through four night shifts.
No computer-science jargon appears while you play. Only after each shift does the printer hand you an *Incident Review File* that tells you which piece of computer science you just did.

### Play now

- **Online:** <https://jgshen-maths.github.io/sector0-cs-game/>
- **Offline, one file:** save <https://jgshen-maths.github.io/sector0-cs-game/offline/sector0-offline.html> and double-click it any time. No internet, no install. Handy for classrooms with no network, a USB stick or a projector.
- Works in a recent Chrome, Edge, Safari or Firefox, on a phone too. All sound is synthesised live in the browser; tap the desk once to wake it up. Progress is saved in this browser on this device (the website and the offline file keep separate saves).

### The story

The last duty officer, **019**, has gone missing somewhere below, and the lift has locked itself floor by floor. You are the relief officer, **020**. Each floor has one fault: follow the rules, fix it and hand over the shift, and the lift will take you one floor further down. The binder is full of 019's red-pen notes. Some of them help. Some of them warn you not to trust everything you hear.

| Floor | Night | What you do there (no spoilers) |
|---|---|---|
| B2 | Night 1: Blackout at the Isolation Door | Set the vent switches, catch the thing outside the door out in the camera log, rewire the blast door and the escape hatch |
| B3 | Night 2: Ghost No. 1024 | One of 1024 cabinets is not on the plans, and you only get 10 clamps |
| B4 | Night 3: The Tainted Telegrams | Receive telegrams, sort the paper strips, mend the smudged holes and keep four machines from waiting on each other |
| B5 | Night 4: The Coworker on the Radio | Two voices on the radio both say they are 019, and the last page of rules argues with itself |

### How to play

- Everything happens on the desk: switches, levers, wires, paper strips and a dial. There are no multiple-choice questions.
- Read the rule binder first (on a phone, pull up the binder handle at the bottom). The rules hold every clue; 019's red pen gives hints. Arrow keys turn pages.
- Break a rule and something goes wrong: a stamp, about three seconds of trouble, then the tape rewinds and your progress is kept. Each floor has six ways to go wrong; every stamp is filed in that floor's cabinet, and all 24 are collected in the master cabinet in the B1 lobby.
- Flip the atmosphere lever to switch between **Night Shift** (quietly creepy, nothing gory, no jump scares) and **Museum Blackout** (a light adventure for ages 6–12 and classroom screens). Same puzzles, progress kept.
- Switch between 中文 and English at any time. URL options: `?skin=museum`, `?lang=en`, `?seed=anything` (gives the whole class the same puzzle).

For developers, see the commands above. Licence: MIT.
