# STATE · 当前进度与交接账本

- **当前工单**：WO-01 · REVIEW（分支 `wo/01-engine-bootstrap`，PR 待负责人确认）
- **已完成工单**：WO-01 开发与审计已完成（审计通过，见 `.duet/audit/WO-01.md`），合并后改为 DONE
- **最新 PR**：https://github.com/jgshen-maths/sector0-cs-game/pull/1
- **门禁**：`npx tsc --noEmit` ✅ · `npx vitest run` 39/39 ✅ · `npm run build` ✅

## 引擎接口速查（给 WO-02 起的 UI 工单）
- `gameState.ts`：`createGame` / `triggerEnding` / `rewind` / `advanceTime` / `shouldAutoRewind` / `archiveBadge` / `resolveText`（`locale → skin → key` 字典，`debrief.*` 键才允许术语）
- `binaryValve.ts`：`createValve(seed)` / `flipSwitch` / `pullValve` / `retryValve`；结局 `BE-01`、`BE-05`
- `contradiction.ts`：`generateScenario(seed)` / `presentEvidence` / `trustAssistant` / `renderLine`；结局 `BE-02`
- `circuit.ts`：`runSafetyCheck(board, LEVEL_BLAST_DOOR | LEVEL_ESCAPE_UNIVERSAL)` 返回逐行验收 `rows` 与 `pass / bad-ending / sealed / incomplete / rejected`；`checkUniversalEquivalent(board, 'NOT' | 'AND')`；导线是无方向的 `{a, b}` 端口对

## 已知注意点
- `CircuitIssue` 只带原因代码，UI 需自行映射到字典文本，切勿直接显示元件英文名。
- 氧气默认 15 分钟、拨动上限默认 20 次，待试玩调参。
- Playwright 在 WO-02 引入，`vite-plugin-singlefile` 在 WO-06 引入。

## 下一张待领工单
- **WO-02**（TODO）：须等负责人确认 WO-01 的 PR 后再领取。

## PR 记录
- WO-01：https://github.com/jgshen-maths/sector0-cs-game/pull/1
