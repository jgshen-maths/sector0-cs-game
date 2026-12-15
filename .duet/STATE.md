# STATE · 当前进度与交接账本

## 运行模式
- **全自动无人值守 27 天模式**：2026-12-13 至 2027-01-08，每天 09:00 NZDT 唤醒一次，每次只做 1 张工单，按 `ROLES.md` 的自动合并硬闸门执行。
- **强制质量工作流**：每张工单必须走 `ROLES.md` 的 5 步 SOP（温故 → `plans/WO-xx.md` → 按案施工 → 门禁 → 双视角审计），落盘产物缺一即 FAIL。`WO-07` / `WO-14` / `WO-21` 开工前先写 `specs/night-02.md` / `night-03.md` / `night-04.md`。涉及剧情的工单同步更新 `LORE_LEDGER.md`。
- 2026-12-13 运行认领 `WO-02` 并完成。
- 2026-12-14（NZDT）运行认领 `WO-03` 并完成。
- 2026-12-15（NZDT）运行认领 `WO-04` 并完成。
- 2026-12-16（NZDT）运行认领 `WO-05` 并完成。

## 进度
- **当前工单**：无（等待下一次定时唤醒）
- **已完成工单**：WO-01 · DONE（PR #1）；WO-02 · DONE（PR #2）；WO-03 · DONE（PR #3）；WO-04 · DONE（PR #4）；WO-05 · DONE（审计见 `.duet/audit/WO-05.md`，截图见 `.duet/screenshots/WO-05/`）
- **下一张待领工单**：**WO-06**（TODO，合并后打 Tag `v1.0-night1`）
- **BLOCKED 工单**：无
- **连续同因失败计数**：0
- **最近门禁（WO-05）**：`npx tsc --noEmit` ✅ · `npx vitest run` 112/112 ✅ · `npm run build` ✅ · GitHub Actions Playwright 1440 / 390 共 16 条全部通过 ✅（0 报错、0 横向溢出）

## 引擎接口速查（给 WO-02 起的 UI 工单）
- `gameState.ts`：`createGame` / `triggerEnding` / `rewind` / `advanceTime` / `shouldAutoRewind` / `archiveBadge` / `resolveText`（`locale → skin → key` 字典，`debrief.*` 键才允许术语）
- `binaryValve.ts`：`createValve(seed)` / `flipSwitch` / `pullValve` / `retryValve`；结局 `BE-01`、`BE-05`
- `contradiction.ts`：`generateScenario(seed)` / `presentEvidence` / `trustAssistant` / `renderLine`；结局 `BE-02`
- `circuit.ts`：`runSafetyCheck(board, LEVEL_BLAST_DOOR | LEVEL_ESCAPE_UNIVERSAL)` 返回逐行验收 `rows` 与 `pass / bad-ending / sealed / incomplete / rejected`；`checkUniversalEquivalent(board, 'NOT' | 'AND')`；导线是无方向的 `{a, b}` 端口对

## 控制台外壳速查（给 WO-03 / WO-04）
- `src/ui/console.ts`：`mountConsole(host, state)` 返回 `{ update(state) }`；三个工位 `article.bay[data-bay="valve" | "log" | "circuit"]` 里的 `.bay-screen` 是谜题挂载点。
- `src/engine/rulebook.ts`：守则页面数据 `NIGHT1_RULEBOOK`、`renderPage`、翻页状态机；条款数值取引擎常量。
- 方向键翻页目前挂在整页 `keydown` 上，WO-03 加键盘操作时要限定到守则夹获得焦点时。
- 供氧表目前静止，WO-03 用 `advanceTime` 驱动。

## 值班流程速查（给 WO-04 / WO-05）
- `src/engine/shift.ts`：`ShiftState { game, valve, assistant, culprit }`；`createShift` / `shiftFlip` / `shiftPull` / `shiftPresent` / `shiftTrust` / `shiftTick` / `shiftRewind` / `shiftAutoRewind`；`canFlip` / `canPull` / `canEngageAssistant` / `isMonitorPowered`。`culprit` 记录出事工位，回退时只重置它。WO-04 把防爆门 / 逃生电路接进来时，新增 `culprit: 'circuit'` 与对应的 `shiftXxx`，并决定电路板何时上电（建议：伪声助手驳回成立后）。
- `src/ui/puzzles.ts`：`mountValveBay` / `mountLogBay` 返回 `{ paint(shift) }`，动作经 `ShiftAction` 交回 `console.ts` 的 `dispatch`。电路板工位照此加 `mountCircuitBay`。
- `console.ts` 计时循环 250ms，`performance.now()` 作为结局时间戳；页面隐藏时暂停供氧，单步最多 1 秒。坏结局层 `[data-testid="ending"]`：`.ending-stamp` 结局名、`.ending-caption` 短句（键 `ending.BE-0x.caption`，缺键时为空）、`data-phase = stamp | rewind`。WO-05 在这里接音效与盖章墙，并补 `BE-03 / BE-04` 短句。
- 地址栏 `?seed=…` 可复现一局；不带时每局随机种子。
- 方向键翻页只在焦点在守则夹内或无焦点时生效（WO-02 备注 1 已处理）；供氧表已走字（备注 2 已处理）。

## 配电板速查（给 WO-05）
- `src/engine/shift.ts`：`ShiftState.circuit = { stage: 'blastDoor' | 'escape', wires, probe, lastCheck }`；`CIRCUIT_STAGES` 定义两块板的零件；`shiftWire(s, a, b)`（同一对接头再接一次即拆线，上限 `MAX_WIRES = 24`）、`shiftProbe`、`shiftSelfCheck(s, now)`、`previewSelfCheck`、`circuitFaults`、`boardPorts`；`isBoardPowered`（= 伪声助手驳回成立）、`canWire`。坏结局时 `culprit = 'circuit'`，倒带保留接线、阶段与红行。防爆门通过后自动切到逃生舱口；逃生通过即 `solved.escape`，`isNightCleared` 为真，供氧表停走并显示 `console.oxygen.safe`。
- `src/engine/circuit.ts`：新增 `probeCircuit(board, inputs)`（容错求值，短路 / 悬空 / 成环给 `null`）与 `wireKey(a, b)`。
- `src/ui/circuit.ts`：`mountCircuitBay(screen, ctx)` 返回 `{ paint(shift) }`，动作 `CircuitAction = wire | probe | selfcheck`；根元素 `data-testid="circuit"`，`data-stage / done / live / sweeping / spark`。
- `ending.BE-03.caption` / `ending.BE-04.caption` 两种皮肤均已补齐。WO-05 的《异常复盘档案 #01》以 `isNightCleared` 为入口；审计非阻断备注见 `.duet/audit/WO-04.md`（切阶段时旧自检表的处理、拆线命中区、继电器音效）。

## 音效、盖章墙与复盘档案速查（给 WO-06 及以后）
- `src/engine/feedback.ts`（纯逻辑）：`CUE_IDS` / `CUE_RECIPES`（每个音效 ≤ 3 秒、单层增益 ≤ 0.6）；`deriveCues(prev, next)` 从两帧 `ShiftState` 推出要播的音效（新谜题只要改状态，音效自动跟上，必要时在这里加分支）；`sweepSchedule` 给扫表逐行滴答；`humLevel(g, booted)` 给机房嗡鸣音量；`stampWall(g)` 给盖章墙 6 格；`endingFiling(before, after)` 判断「新档案入柜 / 此档案已在柜中」；`renderDebrief(shift)` 生成《异常复盘档案 #01》（`DebriefDoc`，各段 `id = valve | assistant | door | escape | loop`）。第二夜起照此加 `debrief.02.*` 与对应渲染。
- `src/ui/audio.ts`：`createSoundDeck()` → `unlock / play(cue, delayMs) / setHum / setMuted / muted / status`；AudioContext 只在第一次点击或按键时创建；零音频文件。
- `console.ts` 在根元素上写 `data-audio`（`locked | on | off | none`）、`data-cue`（最近一次音效，供 e2e 断言）、`data-layer`（当前打开的 `wall` / `debrief`）。testid：`speaker`、`archive-badge`（打开盖章墙）、`wall`、`printer-slip`、`debrief`。层打开时 Esc 先关层、方向键不翻守则，关层后焦点回到打开它的按钮。
- 通关后 1.2 秒打印机吐纸，纸条在 `.bays` 末尾；复盘档案是覆盖层，供氧已停所以不计时。
- 静音偏好只在本局有效，WO-07 存档系统一并保存。
- e2e 扫描「0 术语」时必须排除 `data-testid="debrief"`（复盘档案允许术语），扫描范围是 `.s0` 的子节点而不是 `body`（游戏挂在 `#app` 里）。

## Playwright 与 CI
- 本会话容器里没有 Chromium，且不能自行安装浏览器，所以 Playwright 只在 GitHub Actions 上跑：`.github/workflows/ci.yml`（`gate`）在 `wo/**` 推送和指向 `main` 的 PR 上跑 tsc / vitest / build / Playwright。
- 推送事件里工作流会把截图与 `report-<宽度>.json` 提交回同一分支的 `.duet/screenshots/<工单号>/`（工单号取分支名 `wo/NN-*`）。推送后先 `git pull` 再继续提交。
- 本地有浏览器时可跑 `npm run e2e`；新的 UI 工单把用例加在 `tests/e2e/` 下。每个 spec 文件的报告要用自己的文件名（如 `report-puzzles-<宽度>.json`），否则会互相覆盖。
- 震动、平移类动画不要加在整宽元素上（会被越界检查判溢出），只加在有内边距的内层区域。

## 已知注意点
- `CircuitIssue` 只带原因代码，UI 需自行映射到字典文本，切勿直接显示元件英文名。
- 氧气默认 15 分钟、拨动上限默认 20 次，待试玩调参。
- GitHub Pages 自动部署已由 2026-12-15 插队小工单提前补上：`.github/workflows/deploy-pages.yml` 在 push 到 `main` 与手动触发时构建并发布 `dist`（`vite.config.ts` 保持 `base: './'`）。WO-06 只需做皮肤切换与回归，部署部分核对即可。`vite-plugin-singlefile` 离线单文件构建移到 WO-28。

## PR 与 Tag 记录
- WO-01：https://github.com/jgshen-maths/sector0-cs-game/pull/1（已合并）
- WO-02：https://github.com/jgshen-maths/sector0-cs-game/pull/2（已合并）
- WO-03：https://github.com/jgshen-maths/sector0-cs-game/pull/3（已合并）
- WO-04：https://github.com/jgshen-maths/sector0-cs-game/pull/4（已合并）
- WO-05：见本单 PR（分支 `wo/05-audio-stamps-debrief`）
- Tag：暂无（首个为 `v1.0-night1`，在 WO-06 合并后打）
