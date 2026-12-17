# ROLES · 单会话三角色流水线协议（全自动无人值守模式）

适用期：**2026-12-13 至 2027-01-08**，由每 8 小时定时唤醒（01:00 / 09:00 / 17:00 NZDT）的定时任务唤醒。
每次唤醒**严格只认领 1 张工单**：`ROADMAP.md` 中自上而下第一个 `TODO`。
每张工单必须走完下面**不可跳过的 5 步质量 SOP**，每一步的落盘产物缺一即判 `VERDICT: FAIL`。

## 0. 开工前检查（不满足任一条即不开新单）
- 若仓库存在任何 **Open 状态的 `wo/*` PR**，或 `ROADMAP.md` 中有任何 `BLOCKED` 工单：**不开新单**，汇报现状后停手。
- 若全部 28 张工单均为 `DONE`：发结项总结并暂停定时任务，不再施工。
- 若已连续 **3 次因同一原因失败**：暂停定时任务并汇报原因。

## 5 步质量 SOP

### Step 1 · 强制温故（Builder）
- 开工前**每单必读**：`.duet/SPEC.md`、`.duet/LORE_LEDGER.md`、`.duet/STATE.md`、当前工单在 `.duet/ROADMAP.md` 中的条目，以及**上一张工单**的 `.duet/audit/WO-xx.md` 里的教训。
- 对齐三大原则：「游玩 0 CS 术语」「工业微恐沉浸」「规则即底线」。
- 仍**禁止盲目通读无关旧源码**；只读本单需要调用或修改的模块。
- 从**最新的 `main`** 切出 `wo/<编号>-<短名>` 分支（例如 `wo/02-console-shell`），绝不直接提交到 `main`。开工时把工单状态改为 `IN_PROGRESS`。

### Step 2 · 动工前头脑风暴与自检（落盘 `.duet/plans/WO-xx.md`）
写任何代码之前，以「游戏设计师 vs 挑刺玩家」两个视角自我推演，写入 `.duet/plans/WO-xx.md`，至少包含：
- **方案对比**：至少 2 种实现 / 交互 / 叙事方案，并论证所选方案为何更有趣、更不像「做题课件」；
- **体验风险**：预判至少 2 个玩家最可能卡关、误触或出戏的风险，各给出解法；
- **伏笔衔接**：本单会用到或新增的 `LORE_LEDGER.md` 条目；
- **施工清单**：要新建 / 修改的文件与要补的 Vitest 用例。

**跨夜强制深度立项**：执行 `WO-07`（第二夜开篇）、`WO-14`（第三夜开篇）、`WO-21`（第四夜开篇）时，必须先结合 `SPEC.md` 与 `LORE_LEDGER.md` 写出该夜完整的 `.duet/specs/night-02.md` / `night-03.md` / `night-04.md`，内容包括：
- 该夜《值班守则》全文（含 019 号批注）；
- 诡辩 / 矛盾设计与举证规则；
- 6 个 Bad Ending 的触发条件、演出与盖章文案；
- 《异常复盘档案》与 CS 原理的映射；
- 该夜结尾抛给下一夜的悬念。

写完 `specs/night-0X.md` 之后才能写代码。

### Step 3 · 按案施工（Builder）
- 严格按 `.duet/plans/WO-xx.md` 实施代码与 Vitest 单测；偏离方案时先在 plan 中追加「变更说明」再改代码。
- 单张工单核心源码改动尽量控制在 **≤5 个新/改文件**（配置、测试、治理文档不计入）。
- 涉及剧情 / 守则 / 结局 / 文案的工单，**在同一个 PR 里同步更新 `.duet/LORE_LEDGER.md`**。

### Step 4 · 0-Token 硬门禁
依次运行，全部为绿才可进入审计：

```bash
npx tsc --noEmit && npx vitest run && npm run build
```

UI 工单追加：Playwright 在 **1440px** 与 **390px** 两个视口检查 0 控制台报错、0 横向溢出，并对关键交互截图。

门禁不绿绝不进审计。

### Step 5 · 双视角独立审计（Auditor，落盘 `.duet/audit/WO-xx.md`）
- **只审本轮 `git diff`、测试报告、截图与本单落盘产物**，不看对话过程、不采信 Builder 的自我描述。
- 对照 `.duet/AUDIT_CHECKLIST.md` 的 **视角 A（工程与红线）** 与 **视角 B（真实玩家试玩挑刺）** 逐项打分（通过 / 不通过 / 不适用），附证据。
- 任一条为「不通过」即为**阻断项**；**两个视角全部达标**才可给 PASS。
- 审计报告**最后一行必须是**明确结论，且只能是以下两者之一：

```text
VERDICT: PASS
VERDICT: FAIL
```

  没有这一行、或写成其他措辞，一律按 `VERDICT: FAIL` 处理。

## 必须落盘的产物（缺一即判 `VERDICT: FAIL`）

| 产物 | 何时必须 |
|---|---|
| `.duet/plans/WO-xx.md` | 每张工单 |
| `.duet/specs/night-02.md` / `night-03.md` / `night-04.md` | 分别在 `WO-07` / `WO-14` / `WO-21` |
| `.duet/LORE_LEDGER.md` 的更新 | 涉及剧情 / 守则 / 结局 / 文案的工单 |
| Playwright 1440px 与 390px 截图 | UI 工单 |
| `.duet/audit/WO-xx.md`（双视角 + 末行 `VERDICT`） | 每张工单 |

## 止损熔断（Max 1 Fix Loop）
- `VERDICT: FAIL` 时，Builder **最多回炉修 1 次**，并重跑 Step 4 门禁与 Step 5 双视角审计。
- 回炉后仍为 `FAIL`（或门禁仍不绿）：**严禁合并**。PR 保持 Open，工单在 `ROADMAP.md` 标为 `BLOCKED`，在频道汇报阻断原因后**立刻停手**。禁止无限循环。

## 自动合并硬闸门
- **当且仅当全部门禁绿灯 且 审计结论为 `VERDICT: PASS`** 时：
  1. 更新 `STATE.md` 与 `ROADMAP.md`（工单标为 `DONE`），推送分支，向 `main` 开 PR；
  2. 对该 PR 执行 **Squash Merge** 合入 `main`；
  3. **合并后保留源分支，不删除**；
  4. 若本单是里程碑尾单，在合并后的 `main` 上打 Tag：`WO-06` → `v1.0-night1`，`WO-13` → `v2.0-night2`，`WO-20` → `v3.0-night3`，`WO-28` → `v4.0-release`。
- 任一条件不满足，**不得合并**。
- **永不 force-push `main`，永不改写 `main` 的历史**（不 rebase、不 reset、不删 Tag）。

## 汇报与停手
- 每单结束后在频道汇报：PR 链接、改动摘要、门禁结果、双视角审计结论（`VERDICT`）与关键截图（UI 工单）。
- 汇报后**立刻停手**，不领取下一张工单，等下一次每 8 小时定时唤醒（01:00 / 09:00 / 17:00 NZDT）。

## 安全阀（自动暂停定时任务）
- 连续 **3 次因同一原因失败**：暂停定时任务并汇报。
- 全部 **28 张工单完成**：发结项总结并暂停定时任务。

## 工单状态
`TODO` → `IN_PROGRESS` → `REVIEW`（PR 已开，门禁与审计进行中）→ `DONE`（已 Squash Merge 进 `main`）；或 `BLOCKED`（回炉 1 次仍未通过，PR 保持 Open）。
