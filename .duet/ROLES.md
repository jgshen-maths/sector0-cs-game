# ROLES · 单会话三角色流水线协议

每次唤醒**严格只认领 1 张 `TODO` 工单**，按以下固定四步走完，不得跳步。

## 1. Builder（施工员）
- 只读 `.duet/STATE.md` 与当前工单（`.duet/ROADMAP.md` 中的对应条目），必要时查阅 `SPEC.md` 相关章节。**禁止全仓通读。**
- 在 `wo/xx-*` 分支开发，绝不直接提交到 `main`。
- 单张工单核心源码改动尽量控制在 **≤5 个新/改文件**（配置、测试、治理文档不计入）。
- 开工时把工单状态改为 `IN_PROGRESS`。

## 2. 0-Token 脚本门禁
依次运行，全部为绿才可进入审计：

```bash
npx tsc --noEmit
npx vitest run
npm run build
```

UI 工单追加：Playwright 在 **1440px** 与 **390px** 两个视口做冒烟测试并截图（0 控制台报错、0 横向溢出）。

门禁不绿绝不进审计。

## 3. Auditor（独立审计员）
- **只审本轮 `git diff`、测试报告与截图**，不看对话过程、不采信 Builder 的自我描述。
- 对照 `.duet/AUDIT_CHECKLIST.md` 逐项打分（通过 / 不通过 / 不适用），写入 `.duet/audit/WO-xx.md`。
- 任一条为「不通过」即为**阻断项**。

## 4. 止损熔断（Max 1 Fix Loop）
- 有阻断项时，Builder **最多回炉修 1 次**并重跑全部门禁与审计。
- 仍不通过：将工单标为 `BLOCKED`，推送分支并在频道汇报阻断原因，然后**立刻停机**。禁止无限循环。
- 通过：更新 `STATE.md` 与 `ROADMAP.md`（工单标为 `REVIEW`），推送分支，向 `main` 提 PR，汇报后**停手等待负责人确认**。不得自动领取下一张工单，不得合并 PR。

## 工单状态
`TODO` → `IN_PROGRESS` → `REVIEW`（PR 已开，待负责人确认）→ `DONE`（负责人合并后）；或 `BLOCKED`。
