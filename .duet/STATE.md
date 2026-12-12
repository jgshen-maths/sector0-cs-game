# STATE · 当前进度与交接账本

## 运行模式
- **全自动无人值守 27 天模式**：2026-12-13 至 2027-01-08，每天 09:00 NZDT 唤醒一次，每次只做 1 张工单，按 `ROLES.md` 的自动合并硬闸门执行。
- **强制质量工作流**：每张工单必须走 `ROLES.md` 的 5 步 SOP（温故 → `plans/WO-xx.md` → 按案施工 → 门禁 → 双视角审计），落盘产物缺一即 FAIL。`WO-07` / `WO-14` / `WO-21` 开工前先写 `specs/night-02.md` / `night-03.md` / `night-04.md`。涉及剧情的工单同步更新 `LORE_LEDGER.md`。
- 2026-12-13 运行认领 `WO-02` 并完成。

## 进度
- **当前工单**：无（等待下一次定时唤醒）
- **已完成工单**：WO-01 · DONE（PR #1）；WO-02 · DONE（审计见 `.duet/audit/WO-02.md`，截图见 `.duet/screenshots/WO-02/`）
- **下一张待领工单**：**WO-03**（TODO）
- **BLOCKED 工单**：无
- **连续同因失败计数**：0
- **最近门禁（WO-02）**：`npx tsc --noEmit` ✅ · `npx vitest run` 53/53 ✅ · `npm run build` ✅ · GitHub Actions Playwright 1440 / 390 4/4 ✅（0 报错、0 横向溢出）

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

## Playwright 与 CI
- 本会话容器里没有 Chromium，且不能自行安装浏览器，所以 Playwright 只在 GitHub Actions 上跑：`.github/workflows/ci.yml`（`gate`）在 `wo/**` 推送和指向 `main` 的 PR 上跑 tsc / vitest / build / Playwright。
- 推送事件里工作流会把截图与 `report-<宽度>.json` 提交回同一分支的 `.duet/screenshots/<工单号>/`（工单号取分支名 `wo/NN-*`）。推送后先 `git pull` 再继续提交。
- 本地有浏览器时可跑 `npm run e2e`；新的 UI 工单把用例加在 `tests/e2e/` 下。

## 已知注意点
- `CircuitIssue` 只带原因代码，UI 需自行映射到字典文本，切勿直接显示元件英文名。
- 氧气默认 15 分钟、拨动上限默认 20 次，待试玩调参。
- GitHub Pages 自动部署在 WO-06 引入（可复用 `gate` 工作流）；`vite-plugin-singlefile` 离线单文件构建移到 WO-28。

## PR 与 Tag 记录
- WO-01：https://github.com/jgshen-maths/sector0-cs-game/pull/1（已合并）
- WO-02：https://github.com/jgshen-maths/sector0-cs-game/pull/2
- Tag：暂无（首个为 `v1.0-night1`，在 WO-06 合并后打）
