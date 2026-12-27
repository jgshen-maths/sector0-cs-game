# AUDIT · WO-24A（插队单）全层手动翻页剧情简报 + B4 4 拍过场 Demo 与常驻步骤条

审计范围：分支 `wo/24a-story-briefing-and-b4-demo` 相对 `main`（`4ec7f05`）的 diff、GitHub Actions `gate` 的 tsc / vitest / build / Playwright 输出与报告、`.duet/screenshots/WO-24A/` 里本单新增的 `*-brief-*` 截图（两视口），以及本单落盘产物。不采信施工者的自我描述。

- 源码：新建 `src/ui/briefing.ts`；改 `src/ui/console.ts`、`night2.ts`、`night3.ts`、`night4.ts`、`hub.ts`、`console.css`、`src/engine/gameState.ts`、`src/engine/i18n-en.ts`。
- 测试：新建 `tests/briefing.test.ts`、`tests/e2e/briefing.spec.ts`、`tests/e2e/brief.ts`；既有 17 份 e2e 开局改为 `passBriefing`（`feedback.spec.ts` 去掉「开机后声音仍锁着」一句断言，见视角 A「按案施工」）。
- 治理：新建 `plans/WO-24A.md`、本审计；改 `LORE_LEDGER.md`（§1 新增「四夜进场」一行、§5 变更记录）、`ROADMAP.md`（插一行 `WO-24A`，既有编号不动）、`STATE.md`。
- 引擎禁区：`git diff main --stat -- src/engine/telegraph.ts src/engine/night3.ts src/engine/radio.ts src/engine/wrapUp.ts` 为空。

## 门禁

- 本地：`npx tsc --noEmit` ✅ · `npx vitest run` 33 个文件 604/604 ✅（新增 `tests/briefing.test.ts` 22 条）· `npm run build` ✅。
- GitHub Actions `gate`：第四次全部成功（run 52051903345，提交 ea1fe38；tsc / vitest 604 / build 通过；Playwright 104 条 21.9 分钟全过；36 份报告 0 控制台报错、435 个检查点 0 横向溢出；新增 `report-briefing-1440 / 390` 各 22 个检查点、21 张截图，Demo 六个检查点 `demoOverlap` 全为 0）。
- 前三次 CI 的问题与修法（都在本单范围内，未动引擎）：
  1. run 52044128037：98 过 6 不过。Demo 第 2 拍次要高亮框（托盘、补发铃）压到气泡按钮 → 被气泡盖住的次要目标不画框；`feedback.spec.ts` 断言开机后声音仍锁着，而点简报那一下已经解锁 → 断言改为验证点一下后是 on；新用例扫科技馆串台没排除两皮肤同名的章节名《断电与隔离门》→ 照 `i18n.test.ts` 的做法排除。
  2. run 52046701101：102 过 2 不过。桌面第 2 拍气泡为了少盖次要目标压到了主目标 → 主目标的相交代价按 1000 倍算；手机上 Demo 开演前一帧就被 Esc 关掉时，排队的那一帧把中文写回了隐藏层 → 开演那一帧先看还开着没。
  3. run 52049264521：103 过 1 不过。手机英文科技馆第 4 拍气泡更高，电键红框被当成次要目标不画了 → 红框总画、只框电键本身，手机 Demo 开着时台面下留半屏，最底下的目标也能滚到气泡上方（截图 `390-brief-15-en-museum-demo-beat4`）。

## 视角 A · 工程与红线

| 项 | 结论 | 证据 |
|---|---|---|
| 落盘产物齐全 | 通过 | `plans/WO-24A.md`：三组方案对比（简报推进：拉长快闪 / 三页手动交接卡 / 写进守则；Demo：另造迷你电报室跑引擎 / 真面板打高亮框 / 纯文字；步骤条：按引擎判定 / 只看桌面），每组设计师与挑刺玩家两边与取舍；5 个体验风险各有解法；伏笔衔接、施工清单具体到函数与用例；§5 变更说明 2 条（「缺段等补发」归第 2 步、翻阅停表停整块台面）。插队单不是开篇单，不需要新的 `specs/night-0X.md`。 |
| 按案施工 | 通过 | diff 与 plan §4 一一对应：`briefing.ts` 的纯函数（`createBrief / briefNext / briefSkip / briefKeyAction / briefKeys`、`createDemo / demoNext / demoAgain / demoFinish / demoSkip`、`pickBubbleSide / rectsOverlap / overlapArea / unionBox`）与两个挂载（`mountBriefing`、`mountDemo`）；四层删 `BOOT_MS` 与开机字幕、未开工时按键交给简报；`night3.ts` 的 `night3Step`、`night3Pause`、`DEMO_HOLES / DEMO_CROSS / demoCounts`、四拍目标与示意图、守则首页 `n3-demo-replay`；`hub.ts` 背景卡。CI 两次回炉都写在下面门禁一节。`feedback.spec.ts` 原有「开机后 `data-audio` 仍是 locked」：现在进本层要点一下简报，那一下就是浏览器认可的第一次手势，声音随之解锁，是新流程的正确行为，断言改为直接验证「点一下后是 on」。 |
| 0 CS 术语 | 通过 | `tests/briefing.test.ts`「0 术语」对全部新键（`brief.*`、`hall.story.*`、`n3.demo.*`、`n3.step.*`、`n3.gridlock.book`）四套扫中文（含 奇偶 / 校验 / 死锁 / 哈希 / 协议 / 二进制 / 密码）与英文（含 parity / checksum / deadlock / hash / protocol / binary / bit / code / cipher / password）；`isPlayTextKey` 对全部新键为真（游玩正文）；`tests/i18n.test.ts` 全量英文 0 术语照常通过；e2e `briefing.spec.ts` 在大厅、四层简报、Demo 四拍、步骤条各检查点对整页可见文字再扫（中英、两皮肤）。示意孔格只说「单数 / 双数」，不出现「奇偶校验」。 |
| 双语字典 | 通过 | 四套键齐：`i18n.test.ts`「英文深夜值班覆盖全部键；英文科技馆与中文科技馆逐键对应」通过；`briefing.test.ts`「占位符中英、两皮肤逐键一致；英文不漏汉字」「换了叫法的键中英科技馆都覆盖了」（新键里科技馆覆盖中英两套键集合相同，30 个以上）。旧开机字幕键 `*.boot.*` 已从四套里删净（单测断言）。e2e：中文深夜值班、英文科技馆两条路径各走四层简报；B4 用例中途切英文 + 科技馆再看 Demo。 |
| 穷举无死解 | 通过 | 本单不改谜题与结局判定（引擎禁区四个文件无 diff）；`briefing.test.ts`「500 个种子：照步骤条走完三份交班，每份 1 → 2 → 3 → 4，交班后步骤条收起」——只凭纸带的「面」和拉杆理电报，每一拍断言步骤条，500 局全部交班、步骤序列一致；「缺段要补发」那一态归第 2 步（单测）。Demo 期间现场纹丝不动（e2e：`data-booted=false`、`data-stage=0`、没有拉起的杆子）；守则首页重看期间 `data-paused=idle`、台面停表。 |
| 零外链依赖 | 通过 | 遮罩挖洞是现画的 SVG mask，示意图是 DOM 小块与 CSS；无图片、字体、音频文件与网络请求。 |
| 双端无溢出 | 通过 | 见门禁：新增 `report-briefing-1440 / 390.json`，大厅背景卡、四层简报第 1 / 3 页、Demo 四拍、步骤条 1 / 2、停表、英文科技馆 Demo 第 3 / 4 拍各检查点 0 横向溢出、0 控制台报错；简报卡片水平居中（中线差 < 2 像素）、整张在屏内；Demo 每拍断言「高亮框不压住气泡按钮与跳过」且至少一个框在屏内（`demoOverlap` 全为 0）。既有 98 条双端回归在新开机流程下全过。 |
| 无越权改动 | 通过 | 引擎禁区无 diff；`night3.ts` 源码纪律（`night3-console.test.ts` 原有扫描 + `briefing.test.ts` 新增扫描）不出现 `parityOk / oddRows / oddCols / pollutedCell / waitsOn / gridlocked / missingSeq / forgedFirst`；步骤条只读托盘、拼接台、`incoming`、玩家自己的 `patch` 与译码机拉杆；`briefing.ts` 只从引擎引入 `TextKey` 类型，唯一的定时器是淡出后摘节点（单测扫描）。ROADMAP 既有编号未动，只插一行 `WO-24A`；未提交 `main`、未合并 PR。 |

## 视角 B · 真实玩家试玩挑刺

| 项 | 结论 | 证据 |
|---|---|---|
| 无说教味 | 通过 | 简报是交接卡口吻（「主电断了，应急门从外面反锁。」「电键一碰，就等于回了它一个字。」），每页一两句、至多 72 字（单测）；三段小标题「发生了什么 / 不修会怎样 / 今晚怎么算过关」像值班交接而不是知识讲解。Demo 气泡挂「演示 · 不算数」，一句话说按哪里、一句话说规矩与禁区，示意图只画杆子、纸带与孔，没有讲原理（截图 `*-brief-10-demo-beat1`～`4`）。科技馆换守馆员、展馆、小筐、拼图桌、翻译机、发报按钮（截图 `*-brief-14/15-en-museum-demo-*`、`*-brief-20/25-*-hall`）。 |
| 线索公平可推理 | 通过 | 步骤条与 Demo 都不说今晚哪一格错、谁在等谁：第 3 → 4 步由玩家自己修孔或去拉译码机推进；示意孔格是一张固定示意，与守则第七条 019 手绘孔格同一种画法，不对应任何一局。Demo 第 2 拍只说「同一段来了两张一模一样的，留一张」，不一样的两张怎么认留给守则第六条（加一加），没有替它下结论。B1 背景卡与四层简报把主线直白交代，玩家不读守则也知道今晚要干什么、怎样算过关。 |
| 反馈节奏够爽 | 通过 | 不再有 1.6 秒就消失的字幕：读多久都行，Enter / 空格连按三下也能很快进（老玩家右上角「跳过简报」「老值班员跳过 Demo」）；B4 最后一页按钮写「开始演练」，接 Demo，四拍高亮框呼吸闪、电键红框；演完「再看一遍 / 我懂了，开始值班」两个选择后才开表。步骤条随台面换色（绿 → 琥珀 → 蓝 → 红）。翻守则停表时预警条上写「翻阅守则中 · 台面停表」（截图 `*-brief-13-book-paused`）。 |
| 伏笔衔接 | 通过 | 与 LORE_LEDGER 一致：B4「你从 B3 带下的纸带触发了电报机」接旧字幕「被电报机吞进去当了引带」；「电键一碰，就等于回了它一个字」与守则 #03 第二条批注同口径；B5 不写「隔音门后面」、不提封线 / 上楼（单测断言），终章留给守则 #04 与 WO-25；B3「拿到柜子里留下的纸带」对上第二夜交班柜门。台账 §1 新增「四夜进场」一行、§5 记变更。 |

玩家视角的小意见（不阻断，记给后续工单）：

1. WO-26 双语终校：英文简报里「secret word」与第四夜英文其它处的叫法统一一遍；中文「Demo」一词是否换成「演示」由用户定（工单原文用 Demo，本单照原文）。
2. WO-27 手机精修：390 上 Demo 次要目标若被气泡盖住就不画框（例如第 3 拍只框灯箱、修孔台那排杆子在下面），可考虑每拍让玩家上下滑时框跟着补画。
3. 手机上切皮肤后立刻重看 Demo，切换纸条（2.4 秒）会叠在 Demo 顶端几秒（`390-brief-15`），WO-27 可在 Demo 打开时收起纸条。
4. 简报背景透出一点台面（95% 不透明），够看清卡片；若要更像「接班前」可在 WO-27 调成全黑。

VERDICT: PASS
