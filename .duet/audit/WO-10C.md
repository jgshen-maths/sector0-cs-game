# AUDIT · WO-10C 中英双语一键切换 + Web Audio 程序化 BGM

- 审计对象：分支 `wo/10c-bilingual-bgm` 相对 `main`（2dace2d）的 diff，不含截图机器人提交。
  - 治理文档：`LORE_LEDGER.md`、`ROADMAP.md`、`STATE.md`；新增 `plans/WO-10C.md`。SPEC 第 3 节第 5、6 条在 WO-10A 时已写入本单要求，本单未改 SPEC。
  - 源码 16 个文件：新建 `engine/i18n-en.ts`、`engine/bgm.ts`、`ui/bgm.ts`、`ui/toolbar.ts`；改 `engine/gameState.ts`、`engine/hub.ts`、`engine/rulebook.ts`（练习台一行）、`main.ts`、`ui/hub.ts`、`ui/console.ts`、`ui/night2.ts`、`ui/circuit.ts`（两行）、`ui/puzzles.ts`（切语言保留圈中行）、`ui/console.css`。超出「尽量 ≤5」的原因写在 plan §5。
  - 测试：新增 `tests/i18n.test.ts`（17 条）、`tests/bgm.test.ts`（9 条）、`tests/e2e/i18n.spec.ts`（8 个用例 × 2 视口）；`tests/engine.test.ts` 把「英文回落到中文」的旧断言改为英文自有文本，并把英文科技馆加进 0 术语扫描的语境表。
- 门禁输出：
  - 本地 `npx tsc --noEmit` 通过；`npx vitest run` 14 个文件 266/266 通过；`npm run build` 通过。
  - GitHub Actions `gate` run 50443400218（`fabb41c`）tsc / vitest / build / Playwright 1440 + 390 全部成功；修正签到表空格后的复跑见 STATE「最近门禁」。
- 截图与报告：`.duet/screenshots/WO-10C/` 下 18 份报告逐份核对：`consoleErrors` 全为空；全部检查点 `scrollWidth ≤ clientWidth`、`offenders` 为空（新增 `report-i18n-*` 各 21 个检查点：英文大厅两皮肤、大厅切换、第一夜开机、守则 8 页、阀门第一段、`#BE-01` 盖章、科技馆英文、中途切换、收音机、第二夜英文两皮肤与切回中文、中文态工具条）。

## 视角 A · 工程与红线

| 项 | 结论 | 证据 |
|---|---|---|
| 落盘产物齐全 | 通过 | `plans/WO-10C.md`：三组方案对比（切换方式：刷新 / 现场切换 / 按浏览器语言；英文写法：直译 / 机房黑话重写；BGM：固定旋律 / 程序化 / 音频文件），每组写明设计师与挑刺玩家两边理由；4 个体验风险及解法（英文撑爆窄屏、漏键漏中文、BGM 吓人或打架、切换切坏演出与焦点）；英文固定叫法表；伏笔衔接；施工清单与测试清单。本单不是 WO-07 / 14 / 21，不需整夜规格。 |
| 按案施工 | 通过 | 三组都照 plan 落地：第一夜 / 第二夜现场切换、大厅重画，`?lang=` > 存档 > 中文；英文两套皮肤按固定叫法写；BGM 情绪 `hall / calm / tense / alarm / cleared / hush`。偏离已写回 plan §3：第二夜章节名改为两皮肤通用的「Ghost No. 1024」、第一夜章节名两皮肤同名（与中文一致）、`#BE-01` 英文名避开 code 一词。 |
| 0 CS 术语（含标准门名豁免） | 通过 | `i18n.test.ts` 对英文两皮肤全部游玩键扫英文禁词（binary / bit / logic gate / truth table / boolean / algorithm / node / code / input / output 等，去掉占位符后扫）与改名旧称；施工中这条测试拦下了「a bit more」与「Wrong Code」两处并已改。`engine.test.ts` 0 术语扫描现覆盖四种语境。门名 AND / OR / NOT / NAND 两种语言相同（`GATE_LABEL` 未改）。e2e `expectEnglish` 在英文态各检查点扫可见文字零命中；复盘档案英文照样讲术语（单测断言含 truth table）。 |
| 双语字典 | 通过 | 本单即启用双语：`EN_NIGHT_SHIFT` 类型为 `Record<TextKey, string>`，缺键 `tsc` 不过；`EN_MUSEUM` 与中文科技馆覆盖逐键相同（单测）；占位符中英逐键一致（单测，两皮肤全部键）；英文值不含汉字与全角标点（拨钮档名「中文」除外）。硬编码清理：大厅写死的 `zh-CN`、第二夜写死的开局语言、配电板与练习台两个全角冒号（改走 `circuit.door.state` / `rulebook.bench.lampState`），`<html lang>` 与标题随语言改。 |
| 穷举无死解 | 通过 | 语言只换文本：`setLocale` 同语言返回原对象，换语言后除 `locale` 外与原状态逐字段相等（单测）；值班中途切换，阀门、日志、配电板对象引用不变（单测）；e2e 中途切换后加压段数、已拨开关、第二夜钳数与挂着的读数原样保留。谜题引擎未改。 |
| 零外链依赖 | 通过 | BGM 全部是振荡器、运行时生成的噪声、滤波、延迟反馈混响；无 `<audio>`、无音频 / 图片 / 字体文件、无网络请求。`bgm.test.ts`：单事件增益 ≤ 0.22、频率 30–4000 Hz、起点落在拍点、尾巴不超过小节后 2.5 秒、`hush` 无事件、同参数结果可复现。 |
| 双端无溢出 | 通过 | 18 份报告全绿（见上）。`390-03-console-en.png`：英文工具条四行折开，「Mood」拨杆、「Language 中文 / EN」拨钮、「Radio: on」、「Speaker: on」「Back to the lobby」都在屏内。`390-04-rulebook-en-valve.png`：第七条与两道 019 例子完整可读，数字串 `0 0 1 1 0`、`1 0 0 1 1` 没有从中间断开。`390-10-night2-en.png`：第二夜灯阵、钳子、闸刀、记录台英文全部在屏内。中文态由其余 8 个 spec 覆盖（同样看到新加的两只按钮），另加 `12-console-zh-tools` 检查点。 |
| 无越权改动 | 通过 | 只动语言、BGM 与它们需要的接线；`puzzles.ts` 的改动是让切语言时不丢已圈中的日志行，`circuit.ts` 是重绘签名补上语言与冒号走字典。第二夜控制台内的氛围拨杆（WO-13）、第二夜音效（WO-12）、守则夹 #02（WO-11）都没碰。未直接提交 `main`。 |

工程小结：
- 一页一台收音机由 `main.ts` 创建，大厅重画时沿用同一台，不会叠出第二个 AudioContext；大厅旧的解锁监听在元素脱离文档后自己摘掉。
- 收音机与扬声器各自开关、各自存档字段；收音机自带 AudioContext，第一次手势才创建，`data-music` 在手势前为 `locked`。

## 视角 B · 真实玩家试玩挑刺

| 项 | 结论 | 证据 |
|---|---|---|
| 无说教味 | 通过 | 英文按机房口吻重写而非直译：「Dispatch order」「Do not listen to the voice. Read the log.」「Every way to die gets filed once.」；科技馆另写孩子口吻：「The valve goes "ah—CHOO!"」「Roundy the robo-guide」。收音机在剧情里是「值班台上的旧收音机，没人开过它，它自己在放」，按钮悬停说明照此写，不是网页设置项。 |
| 线索公平可推理 | 通过 | 英文守则第七、八条与两道例子把中文的全部信息逐句带过来（最右一格记 1、往左翻倍、三段从头、每段 20 次），读屏与浏览器断言都在；伪声日志英文下仍有唯一可举证行（单测 30 个种子）。切语言不改现场，玩家不会因为看不懂而被惩罚。 |
| 反馈节奏够爽 | 通过 | BGM 情绪跟着局势：通风恢复、门禁对讲开口后多一个小二度和偶尔的心跳脉动，供氧 / 冷却告急时脉动加快，盖章那 3 秒整层静音（e2e 断言 `data-bgm=hush`），交班后只剩稀疏长音；科技馆无心跳脉动（单测）。切语言有和换皮肤一样的换台闪烁与一张小纸条「everything on the desk stays as it was」。 |
| 伏笔衔接 | 通过 | `LORE_LEDGER` 已同步：§0 新增双语一条（英文逐键对应、不增删线索、章节名与固定叫法）；§2 新增「值班台上的旧收音机」一行（不揭示它为什么会响，留作可选伏笔）；变更记录加 WO-10C 一行。019 的批注英文保留原有语气（「I counted three times. The last one is not on the plans.」），第二、三、四夜伏笔句逐句对应。 |

玩家视角的小意见（不阻断，记给后续工单）：

1. 英文签到表里本班一栏原先拼成「020(this shift)」少一个空格，本单已改为不换行空格；WO-26 终校时再逐页看一遍英文排版。
2. 手机上英文工具条占四行，比中文高一截。WO-27 做全站精修时可以考虑把语言拨钮、收音机、扬声器收进一个「设备」小抽屉。

VERDICT: PASS
