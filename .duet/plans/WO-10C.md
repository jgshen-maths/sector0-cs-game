# PLAN · WO-10C 中英双语一键切换 + Web Audio 程序化 BGM

日期：2026-12-19（NZDT 17:00 唤醒）· 分支：`wo/10c-bilingual-bgm` · 需求来源：用户 2026-12-19 00:50 的纠偏插单（ROADMAP 条目：激活 `en` 字典、清除大厅与第一 / 二夜硬编码中文、中英两种语言态的 1440 / 390 防溢出验收；Web Audio 程序化合成的工业微恐 BGM，独立开关 / 静音键，零外部音频文件）

## 0. 温故摘要（Step 1）

- SPEC §1 第 4 条：游玩正文 0 CS 术语，**英文正文同样适用**（SPEC §4 末段写明 WO-26 终校时英文也严守，本单起英文就按这个标准写）；标准门名豁免：AND / OR / NOT / NAND 在两种语言里都是同一个固定名字（`GATE_LABEL`，不进字典）。
- SPEC §3 第 3 条：零外链素材；第 5 条：`locale → skin → key` 字典，本单启用双语；第 6 条：BGM 也必须现场合成，第 3 条不改。
- 现状（读 `gameState.ts` 字典、`ui/hub.ts`、`ui/night2.ts`、`ui/console.ts`、`main.ts`、`engine/hub.ts` 存档、`ui/audio.ts`）：
  - `DICTIONARY.en = {}`；`resolveText` 已有回落链，`GameState.locale` 早就在，第一夜各工位的重绘签名里已经带了 `locale`。
  - 硬编码处：大厅 `ctx = { locale: 'zh-CN' }`；第二夜 `ctx` 写死开局语言、`logSig` 只带皮肤；`index.html` 的 `lang` 与 `<title>` 写死中文；配电板试电门灯「`{门}：{开/关}`」和练习台「`灯：亮`」各有一个写死的全角冒号。其余玩家可见文本都已走字典（`grep` 非注释中文只剩开发者报错信息）。
  - 音频：只有第一夜有 `createSoundDeck`（音效 + 50Hz 底噪），大厅与第二夜无声（第二夜音效属于 WO-12）。
- STATE 注意点：能按但只给提示的按钮不写 `aria-disabled`；e2e 扫描范围是 `.s0` 子节点并排除 `debrief`；动画不加在整宽元素上；`?skin=` 地址优先于存档且不改写存档；`paintBook` 按签名重绘。
- WO-10B 审计教训：①手机上守则阀门页偏长，英文更长，要看 390 截图（例子用不换行空格，英文里同样用 U+00A0 防止数字串折断）；②新 UI 状态要在根节点写 `data-*` 方便 e2e 断言。

## 1. 方案对比（游戏设计师 vs 挑刺玩家）

### 1.1 语言切换怎么生效

| 方案 | 设计师 | 挑刺玩家 |
|---|---|---|
| A. 切换 = 改地址 `?lang=en` 并整页刷新 | 实现最省，每个界面不用管重绘 | 值班到一半切语言，现场全丢（开关、导线、钳数），等于惩罚好奇心；SPEC「不惩罚已完成的进度」精神被违背 |
| B. **和氛围拨杆一样的现场切换**：顶部工具条多一只「中文 / EN」拨钮，按下后整块控制台原地换字，现场原样保留，同步地址栏 `?lang=`（`replaceState`，不跳转），偏好写进存档；大厅没有现场，换语言时直接重画大厅 | 两种夜晚皮肤已经证明「换台不换现场」的手感；拨钮和氛围拨杆长得一样，玩家一眼知道是同一类开关；老师可以把 `?lang=en` 链接发给国际班 | 盖章演出中、档案层打开时拨钮不响应（同氛围拨杆规则），免得半截演出换语言；拨钮两档写的是「中文」「EN」，不随当前语言变，找得到回去的路 |
| C. 开机时按浏览器语言自动选 | 外国玩家零操作 | 中文为主的项目，课堂机房的系统语言常常是英文，会误判；而且现有 e2e 都按中文写，Playwright 默认 `en-US` 会整片挂掉。默认仍是中文，只认地址与存档 |

**选 B**（第一夜、第二夜原地切换；大厅重画）。优先级：地址栏 `?lang=` > 存档 > 默认中文；带 `?lang=` 的课堂链接不改写存档，玩家亲手拨了才写（与 `?skin=` 规则一致）。

### 1.2 英文怎么写才不像翻译腔、也不破 0 术语

| 方案 | 设计师 | 挑刺玩家 |
|---|---|---|
| A. 逐字直译 | 快 | 「异常死亡档案」直译成 abnormal death archive 很生硬；「气压档位」若写成 pressure value 太像课件 |
| B. **按机房黑话重写**：先定一张中英对照的固定叫法（见 §3），所有键照它写；英文正文同样禁「binary / bit / logic gate / truth table / boolean / algorithm」，只有 `debrief.*` 可以讲术语；科技馆皮肤的英文也单独写一套孩子口吻（「Oops!」「Roundy the robo-guide」），不是把深夜值班的英文换几个词 | 两套皮肤 × 两种语言四份文本各有口吻，伏笔与结局一一对应 | 占位符（`{count}` 等）必须中英逐键一致，单测强制；数字串照旧用不换行空格 |

**选 B。**

### 1.3 BGM 放在哪、长什么样

| 方案 | 设计师 | 挑刺玩家 |
|---|---|---|
| A. 一段固定旋律循环播放 | 好写 | 第三遍就腻；固定旋律在 6 秒循环里很明显，像网页游戏 |
| B. **程序化「机房深处的声音」**：纯逻辑 `engine/bgm.ts` 按种子与小节号生成每一小节的事件（低频长音 + 慢扫滤波、管道里偶尔一声金属回响、远处一声金属磕碰、通风口的气流）；情绪由现场决定：大厅 `hall`、第一夜 / 第二夜平时 `calm`、监控亮屏或巡检中 `tense`、供氧 / 冷却告急 `alarm`（多一层心跳似的低频脉动）、交班后 `cleared`（只剩稀疏长音）、盖章那 3 秒 `hush`（整层静下来，和底噪掐断同一节奏） | 每一小节都不一样但同一局可复现；情绪跟着局势走，告急时脉动出现，玩家听得出「快没时间了」；交班后音乐落下来，是通关的释放 | 设备上叫「收音机」（深夜值班：值班台上一台旧收音机自己在放；科技馆：「背景音乐」），独立按钮，和「扬声器」（音效）互不影响；默认开，偏好进存档；浏览器要手势才出声，第一次点击才开始；不用任何音频文件 |
| C. 用 `<audio>` 播一段 mp3 | 音质好 | 违反零外链 / 零音频文件 |

**选 B。**

## 2. 体验风险与解法

1. **英文更长，手机 390 宽会撑爆工具条与守则页**：顶部工具条已经 `flex-wrap`，新拨钮与收音机按钮都用 `white-space: nowrap` 的短标签（「中文 | EN」「Radio: on」）；守则长例子里数字串用不换行空格；新增 e2e `i18n.spec.ts` 在 1440 / 390 两个视口、英文两种皮肤下扫大厅、第一夜开机、守则 8 页全部、阀门三段、盖章、第二夜，全部要求 `scrollWidth = clientWidth` 且越界元素为空。中文态由原有 8 个 spec 覆盖（它们同样会看到新加的两只按钮）。
2. **切到英文后某处还漏着中文 / 某个键忘了写**：`EN_NIGHT_SHIFT` 类型写成 `Record<TextKey, string>`，少一个键 `tsc` 就不过；`EN_MUSEUM` 与中文科技馆覆盖键逐个对齐（单测）；单测扫全部英文值不得含汉字（「中文」这个拨钮档名除外）；e2e 在英文态扫可见文字，除拨钮上的「中文」外不得出现汉字。
3. **BGM 太吵或和音效打架、在课堂大屏上吓人**：每个事件增益 ≤ 0.22（`BGM_MAX_GAIN`，单测），总线再乘 0.5；盖章那 3 秒整层静音；收音机一键关掉，偏好记住；科技馆皮肤用更亮的音阶、去掉心跳脉动（单测断言科技馆 `alarm` 也没有 `pulse`）。
4. **切语言时把演出切坏 / 焦点丢掉**：拨钮在盖章与档案层打开时不响应；大厅重画后焦点回到新拨钮；第一夜守则签名已含语言，切换后当前页原地重绘。

## 3. 英文固定叫法（中英对照，本单写定，WO-26 终校以此为准）

| 中文 | 深夜值班 EN | 科技馆 EN |
|---|---|---|
| 0号地下机房 | Sector 0 Underground Machine Room | Science Museum |
| 《值班守则》/ 守则夹 | the Night Shift Rules / rule binder | the Night Keeper Handbook / handbook |
| 值班员 020 / 019 | Duty officer 020 / 019 | Night keeper 020 / 019 |
| 异常死亡档案 | Incident Death Files | Oops Records |
| `#BE-01 错码释气` | #BE-01 Wrong Setting, Gas Out（避开 code 一词） | #BE-01 The Valve Sneezed |
| 氧气余量 / 应急供氧 | Oxygen left / emergency oxygen | Emergency light battery |
| 调度指令 | Dispatch order | Task card |
| 气压档位 | pressure setting | setting |
| 门禁对讲 / 伪声助手 | door intercom / the false voice | entrance speaker / the tour guide |
| 隔离门 / 防爆门 / 逃生舱口 | isolation door / blast door / escape hatch | front gate / main gate / escape door |
| 红色自检拉杆 / 工况 | red self-test lever / condition | red check lever / case |
| 第一夜《断电与隔离门》 | Night 1: Blackout at the Isolation Door | 同左（章节名两种皮肤相同，同中文） |
| 第二夜《1024 号幽灵节点》 | Night 2: Ghost No. 1024 | 同左（不带 cabinet / case，两种皮肤通用） |
| 第三夜《被污染的电报》 | Night 3: The Tainted Telegram | 同左 |
| 第四夜《对讲机里的同事》 | Night 4: The Coworker on the Radio | Night 4: The Friend on the Radio |
| 分段钳 / 下钳 / 串线回声 | split clamp / Clamp down / crosstalk echo | temp clip / Clip it / echo reading |
| 巡检车 7 号 / 导览机器人小圆 | Patrol Cart 7 | Roundy the robo-guide |
| 复盘档案 | Incident Review File | Adventure Review |
| 收音机（BGM） | Radio | Music |

## 4. 伏笔衔接（LORE_LEDGER）

- 新增：§0 一行「双语」（英文正文同样 0 术语、门名不译、上表为固定叫法）；§2 一行「值班台上的旧收音机」（BGM 的在场解释：没人开它，它自己在放；盖章时它也一起没声；科技馆就是馆内背景音乐）；变更记录一行。
- 不改：任何守则条款原文、结局名与盖章短句的中文、019 线索、第二夜规格。英文是同一份剧情的另一种语言，逐键对应，不新增也不删减线索。

## 5. 施工清单

核心源码（新建 3 个 + 改 7 个，超出「尽量 ≤5」。原因：①英文字典 600 余条单独放一个文件，避免 `gameState.ts` 翻倍；②语言拨钮与收音机按钮三个界面共用，抽成一个小工具文件；③三个界面各自要接拨钮与情绪；④存档、入口各改一处）：

1. 新建 `src/engine/i18n-en.ts`：`EN_NIGHT_SHIFT: Record<TextKey, string>`、`EN_MUSEUM`。
2. `src/engine/gameState.ts`：接上英文字典；`LOCALES` / `parseLocale` / `nextLocale` / `setLocale`；新键 `ui.lang.*`、`ui.title`、`music.*`、`circuit.door.state`、`rulebook.bench.lampState`（中文两皮肤 + 英文两皮肤）。
3. 新建 `src/engine/bgm.ts`（纯逻辑）：`BGM_MOODS`、`BGM_BAR_MS`、`BGM_MAX_GAIN`、`bgmBar(seed, bar, mood, skin)`、`night1Mood(game, booted)`、`night2Mood(...)`。
4. 新建 `src/ui/bgm.ts`：`createBgm(seed)` → `unlock / setEnabled / setMood / setSkin / enabled / status`；自带 AudioContext、0.25 秒一拍的预排程、总线增益、一条短混响（延迟 + 反馈）；零音频文件。
5. 新建 `src/ui/toolbar.ts`：`createLangSwitch`、`createMusicButton`、`applyDocumentLocale`（`<html lang>` 与标题）。
6. `src/engine/hub.ts`：存档加 `locale`、`music`（老档缺字段按默认）；`setLocalePref`、`setMusicPref`、`startLocale`。
7. `src/ui/hub.ts`：用传入的语言；工具条放拨钮与收音机；拨语言回调入口重画。
8. `src/ui/console.ts`：拨钮 + 收音机 + 情绪；`onSave` 的偏好里带 `music`；切语言同步地址栏、`<html lang>` 与纸条提示；练习台冒号走字典。
9. `src/ui/circuit.ts`：试电门灯冒号走字典。
10. `src/ui/night2.ts`：`ctx` 可变；拨钮 + 收音机 + 情绪；`logSig` 带语言；新回调 `onPrefs`。
11. `src/main.ts`：读 `?lang=`、存档语言与收音机偏好；一页一台收音机，大厅重画时沿用；`index.html` 不动（入口开机即改 `lang` 与标题）。
12. `src/ui/console.css`：拨钮与收音机按钮样式（复用氛围拨杆的变量，两种皮肤自动换色）。

测试：
- 新建 `tests/i18n.test.ts`：英文两皮肤键齐全且占位符与中文逐键一致；英文值不含汉字；英文游玩正文过英文禁词表、科技馆英文不串深夜值班专用词；`parseLocale` / `nextLocale` / `setLocale`；守则 8 页、复盘档案、监控日志在英文下渲染无汉字；存档 `locale` / `music` 的容错与 `startLocale` 优先级。
- 新建 `tests/bgm.test.ts`：同种子同小节同情绪结果相同；增益、频率、时长上限；`hush` 无事件；`alarm` 比 `calm` 多脉动（深夜值班），科技馆无脉动；情绪映射。
- 新建 `tests/e2e/i18n.spec.ts`（报告 `report-i18n-<宽度>.json`）：英文大厅、大厅内切换并写存档、第一夜英文开机与守则 8 页、三段阀门、`#BE-01` 盖章、科技馆英文、第一夜内中途切换保留现场、收音机开关写存档、第二夜英文与中途切换；全部 0 控制台报错、0 横向溢出。
- 原有 `hub.test.ts` 的存档快照断言按新字段更新。
