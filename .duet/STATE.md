# STATE · 当前进度与交接账本

## 运行模式
- **全自动无人值守 27 天模式**：2026-12-13 至 2027-01-08，每天 09:00 NZDT 唤醒一次，每次只做 1 张工单，按 `ROLES.md` 的自动合并硬闸门执行。
- **强制质量工作流**：每张工单必须走 `ROLES.md` 的 5 步 SOP（温故 → `plans/WO-xx.md` → 按案施工 → 门禁 → 双视角审计），落盘产物缺一即 FAIL。`WO-07` / `WO-14` / `WO-21` 开工前先写 `specs/night-02.md` / `night-03.md` / `night-04.md`。涉及剧情的工单同步更新 `LORE_LEDGER.md`。
- 2026-12-12 不运行任何工单；第一次自动运行在 2026-12-13 09:00 NZDT，认领 `WO-02`。

## 进度
- **当前工单**：无（等待下一次定时唤醒）
- **已完成工单**：WO-01 · DONE（已合并进 `main`，PR #1；审计见 `.duet/audit/WO-01.md`）
- **下一张待领工单**：**WO-02**（TODO）
- **BLOCKED 工单**：无
- **连续同因失败计数**：0
- **最近门禁（WO-01）**：`npx tsc --noEmit` ✅ · `npx vitest run` 39/39 ✅ · `npm run build` ✅

## 引擎接口速查（给 WO-02 起的 UI 工单）
- `gameState.ts`：`createGame` / `triggerEnding` / `rewind` / `advanceTime` / `shouldAutoRewind` / `archiveBadge` / `resolveText`（`locale → skin → key` 字典，`debrief.*` 键才允许术语）
- `binaryValve.ts`：`createValve(seed)` / `flipSwitch` / `pullValve` / `retryValve`；结局 `BE-01`、`BE-05`
- `contradiction.ts`：`generateScenario(seed)` / `presentEvidence` / `trustAssistant` / `renderLine`；结局 `BE-02`
- `circuit.ts`：`runSafetyCheck(board, LEVEL_BLAST_DOOR | LEVEL_ESCAPE_UNIVERSAL)` 返回逐行验收 `rows` 与 `pass / bad-ending / sealed / incomplete / rejected`；`checkUniversalEquivalent(board, 'NOT' | 'AND')`；导线是无方向的 `{a, b}` 端口对

## 已知注意点
- `CircuitIssue` 只带原因代码，UI 需自行映射到字典文本，切勿直接显示元件英文名。
- 氧气默认 15 分钟、拨动上限默认 20 次，待试玩调参。
- Playwright 在 WO-02 引入；GitHub Pages 自动部署在 WO-06 引入；`vite-plugin-singlefile` 离线单文件构建移到 WO-28。

## PR 与 Tag 记录
- WO-01：https://github.com/jgshen-maths/sector0-cs-game/pull/1（已合并）
- Tag：暂无（首个为 `v1.0-night1`，在 WO-06 合并后打）
