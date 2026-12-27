# STATE · 当前进度与交接账本

## 运行模式
- **全自动无人值守 27 天模式**：2026-12-13 至 2027-01-08，2026-12-20 起每 4 小时定时唤醒（01:00 / 05:00 / 09:00 / 13:00 / 17:00 / 21:00 NZDT），每次唤醒只做 1 张工单，按 `ROLES.md` 的自动合并硬闸门执行。
- **强制质量工作流**：每张工单必须走 `ROLES.md` 的 5 步 SOP（温故 → `plans/WO-xx.md` → 按案施工 → 门禁 → 双视角审计），落盘产物缺一即 FAIL。`WO-07` / `WO-14` / `WO-21` 开工前先写 `specs/night-02.md` / `night-03.md` / `night-04.md`。涉及剧情的工单同步更新 `LORE_LEDGER.md`。
- 2026-12-13 运行认领 `WO-02` 并完成。
- 2026-12-14（NZDT）运行认领 `WO-03` 并完成。
- 2026-12-15（NZDT）运行认领 `WO-04` 并完成。
- 2026-12-16（NZDT）运行认领 `WO-05` 并完成。
- 2026-12-17（NZDT）运行认领 `WO-06` 并完成（第一夜封版）。
- 2026-12-17 17:00（NZDT）运行认领 `WO-07` 并完成（第二夜立项 + B1 主控大厅与本地存档）。
- 2026-12-18 01:00（NZDT）运行认领 `WO-08` 并完成（第二夜纯逻辑引擎）。
- 2026-12-18 09:00（NZDT）运行认领 `WO-09` 并完成（第二夜进阶机制与 6 个结局判定）。
- 2026-12-18 17:00（NZDT）运行认领 `WO-10` 并完成（第二夜 B3 机柜间控制台 UI，预览直链 `?night=2`）。
- 2026-12-19（NZDT）用户亲自下发纠偏插单 `WO-10A` 并完成（标准门名豁免、逻辑门标准化、逃生关分级提示与守则练习台）。
- 2026-12-19 09:00（NZDT）运行认领纠偏插单 `WO-10B` 并完成（二进制阀门改纯 0 / 1、守则第七条讲位置算法、三段连续加压）。
- 2026-12-19 17:00（NZDT）运行认领纠偏插单 `WO-10C` 并完成（中英一键切换 + 程序化 BGM「收音机」）。
- 2026-12-20 00:00（NZDT）用户试玩反馈插队修复（不占 WO 编号）：逃生舱口「并脚」接法被误判接头悬空。引擎改为按网判定，见 `plans/FIX-escape-tied-pins.md`、`audit/FIX-escape-tied-pins.md`（PR #15）。
- 2026-12-20 01:00（NZDT）运行认领 `WO-11` 并完成（第二夜《夜班巡检守则 #02》守则夹 + 红笔圈出封存记录的监控对质）。
- 2026-12-20 05:00（NZDT）运行认领 `WO-12` 并完成（第二夜声床与音效、档案柜 · B3、柜门弹开与《异常复盘档案 #02》）。
- 2026-12-20 09:00（NZDT）运行认领 `WO-13` 并完成（第二夜封版：控制台内氛围拨杆、大厅开放 B3、整夜双端回归）。
- 2026-12-21 05:00（NZDT）运行认领 `WO-14` 并完成（第三夜立项 `specs/night-03.md` + 纸带引擎：乱序段号、重复、补发、横竖数孔修污染、段尾孔数相加认假段）。
- 2026-12-21 09:00（NZDT）运行认领 `WO-15` 并完成（第三夜通道与总闸引擎：四台机器拉杆、互等预警 `#BE-16`、跳闸 `#BE-17`、电键 `#BE-18`，合成第三夜 6 结局状态机）。
- 2026-12-21 13:00（NZDT）用户亲自下发第二夜改造插队单（不占 WO 编号，PR #21）：8 台试手校准、11 钳容错、冷却暂停与防误导重构。
- 2026-12-22 05:00（NZDT）运行认领 `WO-16` 并完成（第三夜电报拼接台 UI：托盘 / 拼接台 / 修孔灯箱 / 补发铃 / 基础拉杆排 / 电键护盖，`?night=3` 施工预览）。
- 2026-12-22 09:00（NZDT）运行认领 `WO-17` 并完成（第三夜墙上三路通道面板：铆钉墙板、总闸翻牌满格「咔」、互等预警灯与预警条三档滴答、补发后收报机微亮、待命刻字、手机「墙上灯」镜子、第三夜扬声器）。
- 2026-12-23 05:00（NZDT）运行认领 `WO-18` 并完成（第三夜《机房通讯守则 #03》守则夹、铅笔对账、交接本末组与交班后假段现形，PR #24）。
- 2026-12-23 09:00（NZDT）运行认领 `WO-19` 并完成（第三夜电报机 / 继电器音效、6 结局专属声音与台面演出、档案柜 · B4、对讲机实物、交班四拍与《异常复盘档案 #03》，PR #25）。
- 2026-12-24 05:00（NZDT）运行认领 `WO-20` 并完成（第三夜封版：大厅开放 B4、存档结算、纸条随语言、铅笔勾外移、整夜中英双皮肤回归，PR #26，合并后打 `v3.0-night3`）。
- 2026-12-24 09:00（NZDT）运行认领 `WO-21` 并完成（第四夜立项 `specs/night-04.md` + 对讲机引擎：老办法拨号盘、问一个数回一个数、回声复读必错、拆穿与互认，PR #27）。
- 2026-12-25 05:00（NZDT）运行认领 `WO-22` 并完成（第四夜收台把手引擎 `wrapUp.ts`：第 5 页条款表 15 句、18 种穷举排版、按把手位置判 `#BE-22`～`#BE-24` 与「封线」/「上楼」；整夜状态机 `night4.ts`）。
- 2026-12-25 09:00（NZDT）运行认领 `WO-23` 并完成（第四夜 B5 外间对讲台：两路频道灯与波形窗、拨号盘与交接本、外圈 → 内圈对照条、「问」「回」键、录音条点住一格再「拆穿」、接通后按「听」听完 019 四句、收台面板上电外观；大厅 B5 施工预览，直链 `?night=4`）。
- 2026-12-26 05:00（NZDT）运行认领 `WO-24` 并完成（第四夜《对讲室守则 #04》守则夹六页四套、第 4 页 018 的纸条、第 5 页今晚的八行与红笔、收台面板四只把手与带护盖的「执行」、`#BE-22`～`#BE-24` 盖章倒带、交班金章「已交班 · 封线 / 上楼」与登记表签退，PR #30）。

- 2026-12-27 15:05（NZDT）用户亲自下发插队单 `WO-24A`（不占 ROADMAP 编号，分支 `wo/24a-story-briefing-and-b4-demo`）：全层手动翻页剧情简报、B1 背景卡、B4 4 拍过场 Demo、B4 常驻步骤条与翻阅停表。PR 开着，合并等用户说。
- 2026-12-27 21:08（NZDT）运行认领 `WO-25` 并完成（第四夜声音、`#BE-22` 都拉 / 都不拉两种盖章演出与六块小场景、档案柜 · B5、双结局终章「封线」/「上楼」与给 021 的纸条、《异常复盘档案 #04》；大厅开放 B5，第四夜施工完成）。WO-24A 已由用户要求合并（PR #31），本单认领时改为 DONE。
- 2026-12-28 01:01（NZDT）运行认领 `WO-26` 并完成（全流程中英双语终校：四套字典 1003 个键全量体检，改 18 处串台、用词不一与英文折行；新增 `tests/proofread.test.ts` 全量终校网与 `tests/e2e/proofread.spec.ts` 浏览器终校）。
- 2026-12-28 05:05（NZDT）运行认领 `WO-27` 并完成（全站体验精修：大厅「异常死亡档案总柜」24 格、签退合影、第 1024 台隐藏彩蛋；终章纸条「擦掉重写」；`#BE-24` 小场景手机放大；对比度与手机触控热区；英文窄屏整词）。科技馆第一夜章节名按用户 2026-12-28 拍板保持不变。
- 2026-12-28 09:07（NZDT）运行认领 `WO-28` 并完成（`npm run build` 一次产出线上版与离线单文件版 `dist/offline/sector0-offline.html`，随 Pages 发布；四夜总回归在 `file://` 离线版上从空存档走完四夜、断网、中途换语言与拨氛围；守则夹、复盘档案层与后出现的台面按钮触屏加到 44px；根目录 `README.md` 中英游玩指南）。ROADMAP 28 张工单全部 DONE。

## 进度
- **当前工单**：`WO-28`（DONE）
- **已完成工单**：WO-01 · DONE（PR #1）；WO-02 · DONE（PR #2）；WO-03 · DONE（PR #3）；WO-04 · DONE（PR #4）；WO-05 · DONE（PR #6）；WO-06 · DONE（PR #7）；WO-07 · DONE（PR #8）；WO-08 · DONE（PR #9）；WO-09 · DONE（PR #10）；WO-10 · DONE（PR #11）；WO-10A · DONE（PR #12）；WO-10B · DONE（PR #13）；WO-10C · DONE（PR #14）；WO-11 · DONE（PR #16）；WO-12 · DONE（PR #17）；WO-13 · DONE（PR #18）；WO-14 · DONE（PR #19）；WO-15 · DONE（PR #20）；WO-16 · DONE（PR #22）；WO-17 · DONE（PR #23）；WO-18 · DONE（PR #24）；WO-19 · DONE（PR #25）；WO-20 · DONE（PR #26）；WO-21 · DONE（PR #27）；WO-22 · DONE（PR #28）；WO-23 · DONE（PR #29）；WO-24 · DONE（PR #30）；WO-24A · DONE（PR #31，插队）；WO-25 · DONE（PR #32）；WO-26 · DONE（PR #33）；WO-27 · DONE（PR #34）；WO-28 · DONE
- **下一张待领工单**：无。ROADMAP 28 张工单（另加插单）全部 DONE；`v4.0-release` 打在 WO-28 合并后的 `main` 上（任务会话推 tag 若被拒，由用户手动打）。之后的唤醒按「全部 DONE」只发结项说明，不再施工。
- **BLOCKED 工单**：无
- **连续同因失败计数**：0
- **最近门禁（WO-28）**：`npx tsc --noEmit` ✅ · `npx vitest run` 38 个文件 705/705 ✅（新增 `tests/offline-build.test.ts` 4 条：真跑离线构建，只出一个 `sector0-offline.html`、无外部引用、无网络调用、四夜夜名中英 × 两皮肤都在）· `npm run build` ✅（线上版 + 离线单文件约 638 kB）· GitHub Actions `gate` 全部成功（run 52170136525，提交 e2cdf17；Playwright 182 条 28.7 分钟，44 份报告 0 控制台报错、637 个检查点 0 横向溢出；新增 `tests/e2e/release.spec.ts` 四夜总回归两视口各一条，`report-release-1440 / 390`：0 网络请求，390 量 36 个画面 0 处不足 44 × 44，截图 `*-rel-*` 39 张）。第一次 gate（run 52165877881）只有 390 总回归按设计在末尾判热区不过：量出 8 类按钮只差高度，回炉加高
- **离线版与总回归（WO-28 起）**：`npm run build` 会同时构建 `dist/offline/sector0-offline.html`；`tests/e2e/release.spec.ts` 直接打开这个文件（`file://`）、拦下一切网络请求，从空存档走完四夜。解题助手在 `tests/e2e/solve.ts`（只读屏幕；第四夜第 5 页按条款键写死意思，用字典对回当前语言与皮肤的印法）。以后改了任何一夜的操作方式，记得同步 `solve.ts`。
- **上一次门禁（WO-27）**：`npx tsc --noEmit` ✅ · `npx vitest run` 37 个文件 701/701 ✅（新增 `tests/gallery.test.ts` 8 条：四屉 24 格按编号、每格只照存档亮、合影三态、第 1024 台差一格都不出现、只读、四套文本占位符、科技馆不串台、彩蛋与台账同一个 1024；`tests/contrast.test.ts` 8 条：两皮肤主题色、牛皮纸上墨字红笔字、档案卡、锁着楼层、台面小字 ≥ 4.5 : 1）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 52142868137，提交 3fb93cf；Playwright 180 条 25.7 分钟，42 份报告 0 控制台报错、575 个检查点 0 横向溢出；新增 `report-polish-1440 / 390`：390 上 22 个画面 0 处不足 44 × 44、英文 0 个拆词，图鉴墙三种存档 × 四种组合，截图 `*-po-*` 28 张）。第一次 gate（run 52135655789）只跑测量：244 处不足 44 × 44、0 个拆词；第二次（run 52139311290）全绿，看截图把图鉴墙截图改为等抽屉动画落定再拍
- **触控热区（WO-27 起）**：以后加按钮，`tests/e2e/polish.spec.ts` 在 390 上量大厅、四夜简报与台面、总图鉴墙，不足 44 × 44 判不通过；成排的按钮在 `console.css`「WO-27 触控热区」里加进 `min-height: 44px` 那一组，排得紧的给透明 `::before` 外延。对比度：新写死的字色要过 `tests/contrast.test.ts`（或改用主题变量）；`--red-ink` 现在是 #821812，只给纸面用，深色台面上的红用 #d8473a。
- **上一次门禁（WO-26）**：`npx tsc --noEmit` ✅ · `npx vitest run` 35 个文件 685/685 ✅（新增 `tests/proofread.test.ts` 59 条：四夜禁词并集扫四套字典全部游玩键（豁免表只放过 SPEC 定名的「逻辑倒反」「幽灵节点」与第一夜深夜值班「调度」）、两皮肤互不串台连沿用深夜值班字的键一起扫、科技馆覆盖中英成对、英文直引号 / 英式拼写 / 无 ^ 幂号、中文全角标点、四份复盘档案节号中文「一 · 」英文罗马数字、第四夜拨号盘单位 step 与「暗号格数」叫法、021 不定性别、夜名 / 档案名 / 守则夹把手各处同名、本单改字逐条锁住）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 52110526728，提交 84594e3；Playwright 148 条 24.0 分钟，40 份报告 0 控制台报错、535 个检查点 0 横向溢出；新增 `report-proofread-1440 / 390` 各 36 个检查点：大厅 + 四夜 × 中英 × 两皮肤的简报第一页与台面，截图 `*-pf-*` 72 张）。第一次 gate（run 52106944234）也全绿，看截图又修了 5 处（第三夜夜名单复数与科技馆名、#04 打印纸按钮、守则夹 #04 把手、英文「执行」键与频道抬头在词中间折行）
- **上一次门禁（WO-25）**：`npx tsc --noEmit` ✅ · `npx vitest run` 34 个文件 626/626 ✅（新增 `tests/night4-feedback.test.ts` 22 条：500 个种子整夜声音只跟看得见的变化走、红笔划哪一行 / 扳哪只把手 / 拨到哪一格都同一声、`#BE-22` 两种小场景与抖纸声、终章节拍与纸条（1～9 格、老办法写出的字读得回 0 2 0 2 1）、复盘档案 #04 十节四语境完整渲染且数据来自本局、存档 `epilogue` 容错、源码纪律；`night4-desk` 声音纪律改为只有一个出口；三处单测改为 B5 开放）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 52088560639，提交 c8330b9；Playwright 108 条 23.8 分钟，38 份报告 0 控制台报错、463 个检查点 0 横向溢出；新增 `report-night4-finale-1440 / 390`）。第一次 CI（run 52082378830）104 过 4 不过：新用例把复盘档案数成 9 节（实为九节 + 本班归档 10 节），改用例；看截图回炉三处界面（终章层底下透出台面 → 改不透明；`#BE-22` 都不拉时另两只把手还在抖 → 四只都不动、封线闸与应急梯门描边；盖章压住小场景 → 小场景下移）
- **上一次门禁（WO-24A，插队）**：`npx tsc --noEmit` ✅ · `npx vitest run` 33 个文件 604/604 ✅（新增 `tests/briefing.test.ts` 22 条：三页手动翻页不自动消失、跳过、Enter / 空格、四层键、Demo 四拍 / 重看 / 跳过、气泡避让、500 个种子照步骤条 1 → 2 → 3 → 4 走完三份交班、翻阅停表、示意孔格唯一单数行列、四套 0 术语与科技馆不串台、旧开机字幕键删净、源码纪律）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 52051903345，提交 ea1fe38；Playwright 104 条 21.9 分钟，36 份报告 0 控制台报错、435 个检查点 0 横向溢出；新增 `report-briefing-*` 两视口各 22 个检查点、21 张截图）。前三次 CI（52044128037 / 52046701101 / 52049264521）的问题见 `audit/WO-24A.md` 门禁一节
- **更早门禁（WO-24）**：`npx tsc --noEmit` ✅ · `npx vitest run` 32 个文件 582/582 ✅（新增 `tests/rulebook-04.test.ts` 15 条：六页顺序、十二条与第五条取 `ASK_LIMIT`、019 红笔逐字、第 4 页示意就是 `RULEBOOK_EXAMPLE` 且 500 个种子今晚格数都不是 3、500 个种子第 5 页八行照 `wrap.lines` 先后印成同一种块且不带真假、上电前不能划、登记表三行与本班随现场、`dutyClock` 回卷、四套键齐 / 占位符 / 0 术语 / 科技馆不串台；`tests/night4-desk.test.ts` +8 条：500 个种子只读第 5 页的字推出唯一划法并按两种拉法交班、红笔只是工具、`#BE-22`～`#BE-24` 可达且倒带保留把手与红笔、没上电只给提示、把手铭牌与两种拉法的名字、提示翻页、离岗现场、源码纪律扩到 `rulebook.ts` / `console.ts` / `glyphs.ts`）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51820730426，提交 22eef41；Playwright 98 条 22.6 分钟，34 份报告 0 控制台报错、391 个检查点 0 横向溢出；`report-night4-*` 两视口各 16 个检查点、16 张截图，本单新增 6 个检查点、`*-n4-11`～`16` 12 张截图，覆盖中英与两种皮肤）。第一次 CI（run 51813993484）390 一条在守则纸页翻页动画中途量了越界（抽屉重新拉开时动画重播），用例改为等落定再量；第二次（run 51817273696）全绿，但截图里有触屏上粘住的悬停框与交班前露出的空金框，修后第三次全绿
- **上一次门禁（WO-23）**：`npx tsc --noEmit` ✅ · `npx vitest run` 31 个文件 559/559 ✅（新增 `tests/night4-desk.test.ts` 18 条：十个方框字字形互异、盘面与守则第九条 10 × 10 穷举一致、500 个种子交接本只有一个拨法对上 0 1 9、录音条不带 speaker 且同一行频道一在左、能点的只有某一问的回答、拆穿前两路灯一样、500 个种子只凭看得见的东西接通并给面板上电、三种出事可达与倒带保留拨号盘、源码纪律扫描、`n4.*` 四套键齐 / 占位符 / 0 术语 / 科技馆不串台；`hub` / `night2-skins` / `night3-skins` 的施工预览断言改为第四夜）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51665009986，提交 6fcddca；Playwright 98 条 22.0 分钟，34 份报告 0 控制台报错、379 个检查点 0 横向溢出；新增 `report-night4-*` 两视口各 10 个检查点、10 张截图，覆盖中英与两种皮肤）。第一次 CI（run 51661212358）3 条在盖章「啪」地放大的 0.32 秒里量了越界，用例改为等盖章落定再量（同第三夜），并把波形线宽改为不随格子拉伸
- **上一次门禁（WO-22）**：`npx tsc --noEmit` ✅ · `npx vitest run` 540/540 ✅（新增 `tests/wrapUp.test.ts` 24 条：15 句条款与原文意思逐拉法一致、18 种排版 × 2 种门写法独立暴力复核四条唯一性、底稿「对讲机开着时隔音门要关着」反例、500 个种子开局与玩家唯一推出被改两行、16 种拉法归类与三个结局 / 两种交班可达、划线不影响执行、红笔两笔可擦、倒带保留把手与红笔；`tests/night4.test.ts` 11 条：结局编号与大厅逐项相同、面板上电时机、500 个种子只凭看得见的东西整夜两种交班、六个结局可达与倒带落点、捣乱脚本后仍能交班）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51623966575；纯引擎工单无新截图，既有双端回归 94 条 21.7 分钟，32 份报告 0 控制台报错、359 个检查点 0 横向溢出）
- **上一次门禁（WO-21）**：`npx tsc --noEmit` ✅ · `npx vitest run` 505/505 ✅（新增 `tests/radio.test.ts` 23 条：格数 1–9 × 内圈 0–9 穷举只有拨对才读出 0 1 9 2 0、守则示意 018 的 3 格、500 个种子 019 每问都对且回声每问都错并复读上一个数、开场同波形与第一问吃掉一路、四种故障各自可达、倒带后对话重来两路重新分配、拆穿后回错保留拆穿、老办法一路与波形一路两个 oracle 各 500 个种子、捣乱脚本后仍能接通）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51431677374 / 51431686292；纯引擎工单无新截图，既有双端回归 94 条 21.2 分钟，32 份报告 0 控制台报错、359 个检查点 0 横向溢出）
- **上一次门禁（WO-20）**：`npx tsc --noEmit` ✅ · `npx vitest run` 482/482 ✅（新增 `tests/night3-skins.test.ts` 11 条：20 个种子整夜两遍逐帧相同且无皮肤字段、面板声音两皮肤只差滴答、复盘档案 #03 两皮肤结构相同、第三夜键占位符两皮肤逐键一致与四套 0 术语、切换纸条四套、`night3Result / night3Collected`、B4 开放与 B5 线路检修中）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51387114654；94 条 Playwright 21.5 分钟，32 份报告 0 控制台报错、359 个检查点 0 横向溢出；新增 `report-night3-regression-*` 两视口各 13 个检查点、15 张截图，覆盖中英与两种皮肤）。第一次 CI（run 51379714815）发现交班后回大厅要按两次、铅笔勾压段头框，已回炉修复；工作流 `timeout-minutes` 改为 45
- **上一次门禁（WO-19）**：`npx tsc --noEmit` ✅ · `npx vitest run` 470/470 ✅（新增 `tests/night3-feedback.test.ts` 18 条：新配方时长与增益、200 个种子每次收报只有 `n3.strip`（真段 / 假段 / 重复 / 补发 / 附言同声）、推导函数源码不读纸带本身、夹上拿起撕修孔补发送译交班出事倒带的声音、档案柜 6 格、四拍时刻、100 个种子复盘档案真实数据（译文段数、补发段、假段的账、孔格小图交叉点）、四语境完整渲染、字典 0 术语与科技馆不串台）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51166164808；90 条 Playwright，30 份报告 0 控制台报错、333 个检查点 0 横向溢出；新增 `report-night3-debrief-*` 两视口各 11 个检查点、16 张截图，覆盖中英与两种皮肤）。第一次 CI（run 51161436975）在英文态读到隐藏档案柜里的中文、等对讲机亮灯超时，已回炉修复
- **上一次门禁（WO-18）**：`npx tsc --noEmit` ✅ · `npx vitest run` 452/452 ✅（新增 `tests/rulebook-03.test.ts` 16 条：守则 6 页与条款、登记表本班一行、手绘孔格单数行列、四套字典 0 术语、提示翻页、铅笔 500 个种子整夜交班、`forgedReveal` 交班前恒为 null）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 51113884590；86 条 Playwright，28 份报告 0 控制台报错、311 个检查点 0 横向溢出；新增 `report-night3-rulebook-*` 两视口各 10 个检查点、13 张截图，覆盖中英与两种皮肤）。第一次 CI（run 51108528519）在 390 发现三块台面叠层并超时，已回炉修复；门禁工作流 `timeout-minutes` 改为 30
- **上一次门禁（WO-17）**：`npx tsc --noEmit` ✅ · `npx vitest run` 436/436 ✅（新增 `tests/night3-panel.test.ts` 10 条：预警条三档与滴答点、面板声音推导、互等时机器灯照旧、补发微亮判定、新键四套）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50889974909；82 条 Playwright，26 份报告 0 控制台报错、291 个检查点 0 横向溢出；新增 `report-night3-panel-*` 两视口各 8 个检查点、12 / 14 张截图，覆盖中英与两种皮肤）
- **上一次门禁（WO-16）**：`npx tsc --noEmit` ✅ · `npx vitest run` 426/426 ✅（新增 `tests/night3-console.test.ts` 18 条：500 个种子只凭纸带上印着的东西整夜交班、重复 / 真假两张的面、源码纪律、四套字典）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50848271585；78 条 Playwright，24 份报告 0 控制台报错、275 个检查点 0 横向溢出；新增 `report-night3-*` 两视口各 8 个检查点、12 张截图，覆盖中英与两种皮肤）
- **上一次门禁（WO-15）**：`npx tsc --noEmit` ✅ · `npx vitest run` 381/381 ✅（新增 `tests/night3.test.ts` 23 条：500 个种子整夜 oracle、500 个种子守规矩随机脚本不互等、150 个种子捣乱脚本、合法拉杆组合穷举）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50674641556；纯引擎工单无新截图，既有双端回归 20 份报告 0 控制台报错、241 个检查点 0 横向溢出）
- **更早门禁（WO-14）**：`npx tsc --noEmit` ✅ · `npx vitest run` 358/358 ✅（新增 `tests/telegraph.test.ts` 31 条，9 条对 500 个种子穷举）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50649504763；纯引擎工单无新截图，既有双端回归 20 份报告 0 控制台报错、241 个检查点 0 横向溢出）
- **上一次门禁（WO-13）**：`npx tsc --noEmit` ✅ · `npx vitest run` 327/327 ✅（新增 `tests/night2-skins.test.ts` 9 条）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50534798967 起；20 份报告 0 控制台报错、0 横向溢出；新增 `report-night2-regression-*` 两条整夜用例 11 个检查点：大厅下 B3、中途拨氛围、两种皮肤交班、中英复盘档案）
- **更早门禁（WO-12）**：`npx tsc --noEmit` ✅ · `npx vitest run` 317/317 ✅（新增 `tests/night2-feedback.test.ts` 21 条）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50511760681 起；18 份报告 0 控制台报错、0 横向溢出；`report-night2-*` 新增交班柜门、翻工牌、复盘档案 #02 与档案柜检查点，`report-i18n-*` 新增英文两皮肤的柜门、复盘档案与档案柜）
- **上上次门禁（WO-11）**：`npx tsc --noEmit` ✅ · `npx vitest run` 296/296 ✅（新增 `tests/rulebook-02.test.ts` 15 条）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50487833566 起；18 份报告 0 控制台报错、0 横向溢出；`report-night2-*` 新增守则 6 页、提示翻页、红笔圈与中途切英文检查点，`report-i18n-*` 新增英文第二夜守则两皮肤）
- **更早门禁（WO-10C）**：`npx tsc --noEmit` ✅ · `npx vitest run` 266/266 ✅（新增 `tests/i18n.test.ts` 17 条、`tests/bgm.test.ts` 9 条）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（run 50443400218 起；18 份报告 0 控制台报错、0 横向溢出；新增 `report-i18n-*` 覆盖英文两皮肤的大厅、第一夜、守则 8 页、盖章、第二夜与中途切换）
- **上一次门禁（WO-10B）**：`npx tsc --noEmit` ✅ · `npx vitest run` 240/240 ✅（新增 `tests/valve-streak.test.ts` 8 条）· `npm run build` ✅ · GitHub Actions `gate` 全部成功（16 份报告 0 控制台报错、0 横向溢出；puzzles 新增 `valve-stage-1` 检查点，console 新增守则阀门页截图 `04b-rulebook-valve`）
- **字典终校网（WO-26 起）**：以后任何一单加字，`tests/proofread.test.ts` 会用四夜禁词并集与两皮肤串台表扫全部键；新加的科技馆覆盖要中英成对；英文用英式拼写（centre、pressurise）；复盘档案节号英文用罗马数字；拨号盘一格英文叫 step。
- **浏览器用例注意（WO-24A 起）**：四层进场都有手动翻页简报（B4 后面还有 4 拍 Demo），本层在 `data-booted="true"` 之前不开表；端到端用例开局一律先 `await passBriefing(page)`（`tests/e2e/brief.ts`：点「跳过简报」，B4 再点「跳过 Demo」）再等 `data-booted`。B4 顶部常驻步骤条 `[data-testid="n3-step"]`（`data-step` 1～4），翻阅守则时根元素 `data-paused="book"`、台面停表。
- **浏览器用例注意**：能按、但按了只给提示的按钮不要写 `aria-disabled="true"`，Playwright 会当成禁用按钮而点不下去；真正不响应的按钮（如盖章演出中的拨杆、离岗）才用它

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
- （插队修复）导线相连的接头归为同一张网：`analyzeCircuit` 返回 `nets`，网里恰好一个信号源就给网内所有脚供电，脚接脚的并脚线合法；没有信号源记 `floating-wire`，两个以上记 `short`。`probeCircuit` 多返回 `pins`（每只接了线的脚收到的电平）。`circuitFaults` 只标两路电之间、成环那一路上的线。
- `src/ui/circuit.ts`：`mountCircuitBay(screen, ctx)` 返回 `{ paint(shift) }`，动作 `CircuitAction = wire | probe | selfcheck`；根元素 `data-testid="circuit"`，`data-stage / done / live / sweeping / spark`。
- `ending.BE-03.caption` / `ending.BE-04.caption` 两种皮肤均已补齐。WO-05 的《异常复盘档案 #01》以 `isNightCleared` 为入口；审计非阻断备注见 `.duet/audit/WO-04.md`（切阶段时旧自检表的处理、拆线命中区、继电器音效）。

## 音效、盖章墙与复盘档案速查（给 WO-06 及以后）
- `src/engine/feedback.ts`（纯逻辑）：`CUE_IDS` / `CUE_RECIPES`（每个音效 ≤ 3 秒、单层增益 ≤ 0.6）；`deriveCues(prev, next)` 从两帧 `ShiftState` 推出要播的音效（新谜题只要改状态，音效自动跟上，必要时在这里加分支）；`sweepSchedule` 给扫表逐行滴答；`humLevel(g, booted)` 给机房嗡鸣音量；`stampWall(g)` 给盖章墙 6 格；`endingFiling(before, after)` 判断「新档案入柜 / 此档案已在柜中」；`renderDebrief(shift)` 生成《异常复盘档案 #01》（`DebriefDoc`，各段 `id = valve | assistant | door | escape | loop`）。第二夜起照此加 `debrief.02.*` 与对应渲染。
- `src/ui/audio.ts`：`createSoundDeck()` → `unlock / play(cue, delayMs) / setHum / setMuted / muted / status`；AudioContext 只在第一次点击或按键时创建；零音频文件。
- `console.ts` 在根元素上写 `data-audio`（`locked | on | off | none`）、`data-cue`（最近一次音效，供 e2e 断言）、`data-layer`（当前打开的 `wall` / `debrief`）。testid：`speaker`、`archive-badge`（打开盖章墙）、`wall`、`printer-slip`、`debrief`。层打开时 Esc 先关层、方向键不翻守则，关层后焦点回到打开它的按钮。
- 通关后 1.2 秒打印机吐纸，纸条在 `.bays` 末尾；复盘档案是覆盖层，供氧已停所以不计时。
- 静音偏好只在本局有效，WO-07 存档系统一并保存。
- e2e 扫描「0 术语」时必须排除 `data-testid="debrief"`（复盘档案允许术语），扫描范围是 `.s0` 的子节点而不是 `body`（游戏挂在 `#app` 里）。

## 氛围皮肤速查（WO-06，给 WO-07 及以后）
- 引擎：`SKINS`（拨杆两档顺序）、`parseSkin(raw)`（地址栏解析，不认识的值返回 `null`）、`nextSkin(skin)`、`setSkin(state, skin)`（同皮肤返回原对象）。
- 控制台：顶部 `.bar-tools` 里的氛围拨杆 `[data-testid="skin-switch"]`（`role="switch"`，`aria-checked` = 科技馆），切换纸条 `[data-testid="skin-note"]`（2.4 秒后收起，`pointer-events: none`）。盖章演出中、档案层打开时拨杆不响应（`aria-disabled="true"`）。拨动时改写地址栏 `?skin=`（`replaceState`），`main.ts` 开机读取。
- 科技馆材质全部写在 `console.css` 末尾的 `.s0[data-skin='museum']` 覆盖里，布局与深夜值班完全相同；第二夜起的新 UI 只要用 CSS 变量（`--panel`、`--phosphor`、`--amber`、`--danger` 等），科技馆就自动换色，额外材质再往末尾加覆盖。
- WO-07 存档系统保存皮肤偏好时，地址栏 `?skin=` 优先于存档（老师的课堂链接要始终生效）。
- 回归：`tests/skins.test.ts` 用同一脚本在两种皮肤下逐步比较引擎状态，并扫描科技馆字典里的深夜值班专用叫法；新的夜晚照此把整夜脚本加进去。`tests/e2e/regression.spec.ts` 是两种皮肤的整夜浏览器回归。

## 主控大厅与存档速查（WO-07，给 WO-08 及以后）
- 引擎 `src/engine/hub.ts`（纯函数，无 DOM）：`NIGHTS`（四夜的 id / 序号 / `built`）、`NIGHT_ENDINGS`（每夜 6 个，`#BE-01`～`#BE-24`）、`SAVE_KEY = 'sector0.save.v1'`、`parseSave`（坏档、旧版本、陌生字段一律容错为新档）、`recordNight`（档案只并不减，通关不会被撤销，最快用时取小，无变化返回原对象）、`floorStatus`（cleared / open / locked / building）、`parseRoute` / `nightSearch` / `hallSearch`、`startSkin`（地址栏 `?skin=` > 存档 > 默认；带 `?skin=` 的链接不改写存档）、`createSaveStore`（localStorage 不可用或写满时退回内存，大厅显示「这台机器留不住交接记录」提示）。
- **新的一夜上线时**：把 `NIGHTS` 里该夜的 `built` 改成 `true`，在 `main.ts` 的路由里接上该夜的挂载函数，并在 `hub.ts` 里补一个像 `night1Result` 的结算函数；该夜的结局编号用 `NIGHT_ENDINGS` 里预留的那 6 个。
- 地址：裸地址 `/` 进大厅；`?night=1` 或旧链接 `?seed=` 直接进第一夜；未建成的夜晚回大厅。切层是整页跳转（`location.assign`），每夜各自挂载，不需要卸载逻辑。
- 控制台 `mountConsole(host, game, { muted, onSave, onExit })`：出事、通关、拨氛围、开关扬声器时回调 `onSave`；顶部「回主控大厅」`[data-testid="exit"]`，有现场（出过事、解过题、拨过开关或接过线）时要按两次；盖章演出中与档案层打开时不响应。
- 大厅 `src/ui/hub.ts`：`[data-testid="hall"]`、楼层按钮 `floor-1`～`floor-4`（`data-status`）、状态条 `lift-status`、档案灯 `hall-tally`、撕档 `hall-reset`（两次确认）。

## 第二夜引擎速查（WO-08，给 WO-09 及以后）
- `src/engine/night2.ts`（纯函数，无 DOM、无玩家文本）。接口全文见 `.duet/specs/night-02.md` §7。
- 现场：亮着的总是一段 `[lo, hi]`；`probe(s, k)` 只回报 `[lo, k]` 偏热 / 正常（`pending`），必须 `seal(s, 'left' | 'right')` 封掉**正常**那段才能再下钳。读数总指向台数多的一边，平手由 `tieSide(seed, lo, hi, k)` 决定（同一现场同一读数）。
- 拒绝只给 `notice`（`sealFirst` / `nothingToSeal` / `onlyOne` / `outOfRange`），不扣钳不出事；UI 用它提示守则条款。
- 故障 `fault`：`probeBurnt`（第 11 钳）/ `sealedHot`（封了偏热段）/ `pluggedEarly`（没收到 1 台就拔），经 `NIGHT2_FAULT_ENDING` 映射到 `BE-07` / `BE-08` / `BE-11`。WO-09 扩充 `EndingId` 时接上 `BE-09`（`NIGHT2_COOLING_MS`）、`BE-10`（回声）、`BE-12`（敲柜门）与巡检车。
- `rewindNight2`：`probeBurnt` 倒回第一次夹偏之前（`wastedProbe` = 夹偏的是第几钳，WO-10 在封存记录上标出）；其余故障只清故障码。
- WO-09 接回声时注意：`readings` 与 `probes` 一一对应（烧穿那一钳没有读数），回声那一钳「不算次数」，需要让 `probes` 回退且不进 `history`，否则 `rewindNight2` 的落点会错；`isWinnable` 的单调性依赖「读数总指向多的一边」，回声不能改这条。
- 读数仪表：`celsius` / `load` 只由（种子, 第几钳, 结论）决定，两档区间不重叠；不要在 UI 上把数值做成「越近越热」。

## 第二夜进阶机制速查（WO-09，给 WO-10 及以后）
- 接口全文见 `.duet/specs/night-02.md` §7「WO-09 进阶机制定稿」。全部在 `src/engine/night2.ts`，仍无 DOM、无玩家文本。
- 结局：`night2Ending(s)` 给 `BE-07`～`BE-12`（`Night2EndingId`，**不是**第一夜的 `EndingId`）。第一夜 `gameState.ENDING_IDS` 未改；WO-10 接控制台时决定第二夜的盖章层与档案墙怎么取（`hub.NIGHT_ENDINGS['night-2']` 与 `NIGHT2_ENDING_IDS` 逐项相同）。字典要补 `ending.BE-07`～`BE-12` 名称与短句（两种皮肤，原文见规格 §4）。
- 回声：`isEcho(s.pending, s.sealedLog)` 为真时就是回声，但 **UI 不得据此给任何提示**（回声挂着时再下钳的提示与真读数相同 `sealFirst`），只用于演出（如驳回后的红笔）。举证 `presentSeal(s, row)`，`row` 是封存记录下标（从 0 起）；驳回成立后 `struck` 多一条、钳数退回，盖第七条原文。
- 冷却：控制台计时循环调 `tickNight2(s, dt)`（和第一夜一样单步最多 1 秒、页面隐藏时暂停）；`coolingMs / coolingTotalMs` 驱动顶部冷却表；`knocked` 从假变真时播敲门声、显示「过去看看」按钮（建议离主操作区远一点，防误触），按下调 `answerKnock`。
- 巡检车：「交给巡检车」按钮可以逐步调 `cartStep` 做动画（每步一钳，计数表跳一格），也可以直接 `delegateToCart`。话头 `cartRemark(prev, next)`。
- 倒带：一律 `rewindNight2`。`#BE-09` 补满冷却；`#BE-07` 回到第一次夹偏之前（`wastedProbe`），划掉的回声跟着撤回；其余只清故障，挂着的读数原样挂着。
- WO-08 审计的非阻断建议（夹偏后的轻微征兆）仍可用 `isWinnable(s)` 实现，WO-10 / WO-12 自行决定，不要直说「你夹偏了」。

## 第二夜控制台速查（WO-10，给 WO-11 及以后）
- 入口：`src/ui/night2.ts` 的 `mountNight2(host, createNight2(seed), { skin, locale?, collected?, onSave?, onExit? })`；`onSave` 收到 `{ collected, cleared, usedMs }`，`main.ts` 经 `hub.night2Result` 写进存档。纯函数（`cellState` / `clampAfter` / `stepClamp` / `fileNight2Ending` / `hasLiveNight2` 等）在 node 里单测。
- 路由：`hub.NIGHTS` 的第二夜是 `built: false, preview: true`，大厅仍是线路检修中，只有直链 `?night=2` 进得去；**WO-13 封版时改成 `built: true`**（并更新 `tests/hub.test.ts` 与 `tests/e2e/hub.spec.ts` 里检修中的断言）。（WO-13 已完成）
- 根节点 `.s0.n2` 带 `data-lo / data-hi / data-probes / data-status / data-cart / data-knocked / data-booted / data-ending`；testid：`n2-matrix`（1024 个 `.n2-cell`，类名 `left|right|sealed|lit` + `f` 描框 / `c` 钳口 / `k` 敲门）、`n2-clamp`（滑轨）、`.n2-nudge[data-delta]`、`n2-probe`、`n2-budget`、`n2-reading`（`data-from / data-to / data-verdict`）、`n2-seal-left / right`、`n2-plug`、`n2-row`（`data-row / data-from / data-to`，`aria-pressed`）、`n2-present`、`n2-overrule`、`n2-wasted`、`n2-remark`（`data-remark`）、`n2-cart`、`n2-knock` / `n2-knock-go`、`n2-cleared`、`ending`、`exit`。
- 字典键：`n2.*`（两种皮肤）与 `ending.BE-07`～`ending.BE-12`（+ `.caption`）。守则夹 #02（`WO-11`）建议沿用第一夜 `.folder` 抽屉，放在 `.n2-desk` 里；第七条原文已在 `n2.overrule`，改守则原文时两处一起改。
- 留给 `WO-12`：档案墙（顶部 `n2-archive` 现在只是计数 + 6 盏灯，不可点）、音效（敲门声、盖章底噪）、交班后的复盘档案 #02 与纸带演出。`WO-13`：控制台内的氛围拨杆（现在只认开局皮肤）。

## 标准门与守则附页速查（WO-10A，给 WO-10B 及以后）
- **门名规则**：电路元件一律画标准门符号、用固定名 AND / OR / NOT / NAND（`circuit.GATE_LABEL`，不进字典，不随皮肤或语言变）。旧叫法「万能件 / 反相件 / 串联件 / 并联件」已列为禁词，所有测试的 `BANNED_CASE_SENSITIVE` 都会拦。「逻辑门 / 与门 / 真值表」等讲解词仍只许出现在 `debrief.*`。
- 门符号：`ui/circuit.ts` 导出 `gateSymbol(type, cx, cy, reach, rotate: 0 | 90)` 与 `SYMBOL_LEG`；第二夜以后有门就复用它。零件 `data-kind` = 小写门名，`data-gate` = 门名，铭牌键 `circuit.plate.<门名>`。
- 练习台（引擎纯函数，`engine/circuit.ts`）：`BenchState { gate, left, right, tied, chained }`、`BENCH_START`、`readBench` → `{ legs, first, out, rightLive }`、`cycleBenchGate`、`toggleBench`。NOT 只有一只脚；并脚时右脚跟左脚；`chained` = 后面再接一只并脚 NAND。
- 守则附页（`engine/rulebook.ts`）：第一夜 8 页，顺序 …防爆门 → `bench` 练习台 → `slips` 019 的草稿 → 签名。`SlipsState { unlocked, opened }`、`unlockSlips`（只解不锁，`state.solved.blastDoor` 为真时解锁）、`peelSlip`（只能按 1 → 2 → 3 撕）。
- `ui/console.ts` 的 `paintBook` 改为按签名重绘（页码、皮肤、语言、练习台、纸条），签名不变不动 DOM；按钮带 `data-act` / `data-focus`，重绘后焦点回到原按钮。新加可按的东西照此写。testid：`bench`（`data-gate`、`data-lamp`）、`bench-reading`、`slips`（`data-locked`）、`li.slip[data-open]`。
- CI：`ci.yml` 的工单号正则支持带字母的插单分支（`wo/10b-*` → `WO-10B`）。

## 三段通风阀速查（WO-10B，给 WO-10C 及以后）
- 引擎 `engine/binaryValve.ts`：`VALVE_STREAK = 3`（连续到位几段才算通风恢复）；`ValveState` 多了 `cleared`（已到位各段的档位，按顺序）与 `streakGoal`；`createValve(seed, { streakGoal? })`。`pullValve`：拨错 → `BE-01`；对了但没满 → 仍是 `adjusting`，`round + 1`、换新目标（`nextTarget(seed, round, avoid)` 保证不与已到位的重复）、开关全回 0、本段拨动计数归零；满了 → `restored`，开关保留末段。`retryValve` 从第 1 段重来并换题。拨动上限 `DEFAULT_FLIP_BUDGET = 20` 按**每段**计。
- `engine/shift.ts`：`shiftPull` 段间不出事、不上电监控；`valveProgress(s)` → `{ done, goal, last }`。
- UI `ui/puzzles.ts` 的 `mountValveBay`：开关灯面只写 0 / 1（不再有 16 / 8 / 4 等刻度）；`.valve-stages` 三颗 `.valve-pip`（`lit` = 已到位）；`.valve-hint` 指向守则第七条；根元素 `data-streak`（已到位段数）、`data-round`；回读行 `data-kind = idle | stage | restored`。
- 音效：`feedback.ts` 新增 `valveStage`（每段到位一声泄气），最后一段仍是 `valveOpen` + `knock`。
- 守则第一夜阀门页：第七条（位置算法 + 三段从头）→ 019 批注 `note.read`（0 0 1 1 0 读成 6）→ `note.dial`（19 拨成 1 0 0 1 1）→ 第八条（每段 20 次）→ `note.flip`。例子里的数字串用不换行空格（U+00A0），改文案时别换成普通空格，否则手机上会从中间断开；测试已按两种空格都认。
- e2e：`puzzles / feedback / regression` 三个 spec 都有 `solveValve(page)` 助手（读 `data-streak` 循环三段，返回末段档位），新的整夜回归照此调用，别再假设拉一次闸就通风。
- 复盘档案阀门段用 `{targets}` 列出三段档位（`19 → 6 → 27` 这样）。

## 双语与收音机速查（WO-10C，给 WO-11 及以后）
- 字典：中文在 `engine/gameState.ts`（`ZH_NIGHT_SHIFT` 定义全部键 + `ZH_MUSEUM`），英文在 `engine/i18n-en.ts`（`EN_NIGHT_SHIFT: Record<TextKey, string>` 全量、`EN_MUSEUM`）。**新加一个中文键而不写英文，`tsc` 就不过**；新加一个中文科技馆覆盖而不写英文科技馆覆盖，`tests/i18n.test.ts` 不过；占位符中英必须逐键一致。英文禁词表在 `tests/i18n.test.ts`（含 `code` / `node` / `input` / `output` / `bit`——注意「a bit」也会被拦）。
- 语言：`LOCALES` / `parseLocale` / `nextLocale` / `setLocale`（gameState）；`startLocale`（hub，地址栏 `?lang=` > 存档 > 中文，带 `?lang=` 的链接不改写存档）；存档新增 `locale`（null = 没拨过）与 `music`（默认 true），老档缺字段照默认读。
- 拨钮与收音机：`ui/toolbar.ts` 的 `createLangSwitch()`（`[data-testid="lang-switch"]`，外形复用 `.skin-switch`，`aria-checked` = 英文，两档写「中文」「EN」）与 `createMusicButton()`（`[data-testid="music"]`，复用 `.speaker`）；`applyDocumentLocale` 改 `<html lang>` 与标题，`syncSearchParam` 改地址栏。第一夜、第二夜原地切换（现场保留），大厅由入口重画（`HallOptions.onLocale`）。盖章演出中、档案层打开时拨钮不响应。根节点写 `data-locale`、`data-music`（`locked | on | off | none`）、`data-bgm`（当前情绪）。
- 新界面接语言：把 `ctx.locale` 做成可变，重绘签名里带上语言（第一夜各工位与守则已带；第二夜 `logSig` 已带），切换后整块 `paint()`。
- BGM：`engine/bgm.ts`（纯逻辑）`bgmBar(seed, bar, mood, skin)` 每小节 16 拍 × 375 ms；情绪 `hall | calm | tense | alarm | cleared | hush`，`night1Mood` / `night2Mood` 从现场推出；单事件增益 ≤ `BGM_MAX_GAIN`（0.22），科技馆无心跳脉动。`ui/bgm.ts` 的 `createBgm(seed, { enabled, skin })` 自带 AudioContext、0.2 秒预排程、`hush` 立刻压到无声。**一页一台**：`main.ts` 创建后传给大厅 / 第一夜 / 第二夜（`options.bgm`），各界面只 `setMood` / `setSkin`。WO-12 做第二夜音效时，敲门声与 BGM 情绪可在 `night2Mood` 里联动。
- e2e：`tests/e2e/i18n.spec.ts`（报告 `report-i18n-<宽度>.json`）有 `expectEnglish(page, skin)`：英文态除拨钮上的「中文」外不许有汉字；新的夜晚上线时照此加英文态的检查点。

## 守则夹 #02 与监控对质速查（WO-11，给 WO-12 及以后）
- 守则：`engine/rulebook.ts` 的 `NIGHT2_RULEBOOK`（6 页，id = `cover / general / seal / verify / cart / patrol`），文本键 `rb2.*`（中英两皮肤）；新块 `patrol`（巡检登记表，本班一行取渲染上下文 `patrol = { probes, seals, cleared }`）与 `sketch`（019 第四条旁的手绘小图）；渲染上下文类型导出为 `RulebookContext`。第七条 `rb2.c07` 与驳回章 `n2.overrule` 必须逐字相同（`tests/rulebook-02.test.ts` 守着），改一处要改两处。
- 守则夹组件：`ui/folder.ts` 的 `mountFolder({ pages, testid, handleKey, context, t, onTurn? })` → `{ node, scrim, paint, turn, openAt(pageId), setOpen, isOpen, pageId }`。用的是第一夜 `.folder / .paper / .folder-nav` 同一套样式；块的画法共用 `console.ts` 导出的 `renderRulebookBlock`。第三、四夜照此挂；`onTurn` 留给 WO-12 接翻页声。
- 第二夜台面：`.n2-desk.has-folder` 两列（台面 + `--folder-w`），≤1300px 台面单列，≤900px 守则收成底部抽屉、台面底部留 76px。方向键只在焦点在守则夹内或无焦点时翻页，Esc 关抽屉。testid 沿用 `rulebook`；登记表 `patrol`、本班一行 `patrol-you`（`.patrol-probes / .patrol-seals / .patrol-out`）、手绘 `sketch`。
- 监控对质：`ui/night2.ts` 纯函数 `heldRow(s, selected)`、`presentReady(s, selected)`、`noticePage(notice)`；`cellState(s, n, clampK, knockAt, held)` 的 `held` → 格子类名 `e`（红笔圈，可与读数框 `f` 叠加）。举证钮 `[data-testid="n2-present"][data-ready]`（暗下去时仍可按，不写 `aria-disabled`），提示 `n2-present-hint[data-held]`；提示旁按钮 `n2-notice-book`（`data-page` = 页 id，文本键 `n2.notice.book`）。红圈只照玩家选的行画，**不调用 `isEcho`**。
- 留给 WO-12：守则翻页声（`onTurn`）、档案墙（1440 下记录台右侧有留白可放）、复盘档案 #02 与通关纸带演出；留给 WO-27：第一夜内联守则夹改用 `ui/folder.ts`。

## 第二夜音效、档案柜与复盘档案 #02 速查（WO-12，给 WO-13 及以后）
- 引擎 `engine/night2Feedback.ts`（纯逻辑）：`deriveNight2Cues(prev, next, skin)` 从两帧 `Night2State` 推音效（下钳 `n2.clamp` + `n2.hot` / `n2.normal`，拉闸 `n2.seal`，巡检车一步 `n2.cart`，驳回 `objection` + `n2.strike`，出事 `stamp` + `ending.BE-07`～`12`，倒带 `rewind`，交班 `n2.unplug` + `clear`，敲门 `knockCue(skin)` 开始一轮、之后冷却每走 `N2_KNOCK_EVERY_MS` = 20 秒一轮，冷却跌破两成 `alarm`）。**只看读数 verdict，不判断回声**（单测读源码确认不 import `isEcho`）。`fanLevel(s, booted, stamping)` 风扇声床强弱；`night2Wall(collected)` 6 格；`litTrail` / `dodges` 从封存记录推台数串牌与夹偏钳数；`renderDebrief02(s, { locale, skin, deaths, collected })` → `DebriefDoc`（第一节带 `trail`）。
- 配方在 `engine/feedback.ts` 的 `CUE_IDS` / `CUE_RECIPES`（全局单测管 ≤ 3 秒、增益 ≤ 0.6）；`DebriefSectionId` 加了第二夜五节，`DebriefSection.trail` 可选。
- `ui/audio.ts`：`SoundDeck.setFan(level)` 风扇声床（第二夜用，第一夜不调用）。
- `ui/console.ts` 导出 `renderDebriefSheet(host, doc, onClose, titleId)`：两夜共用的复盘档案纸页画法（支持 `bits` 与 `trail`；标签后的空隙随语言走：中文全角、英文普通空格）。第三、四夜照此调用。
- `ui/night2.ts`：扬声器 `[data-testid="speaker"]`（偏好经 `onPrefs.muted` 写存档，两夜共用 `save.muted`）；档案柜把手就是顶部 `n2-archive`（现在是按钮），覆盖层 `wall`（`.wall-card[data-ending][data-filed]`），根节点 `data-layer = wall | debrief`；层开着时台面、语言拨钮、离岗都不响应，Esc 先关层、方向键不翻守则。交班三拍：拔掉最后一台 → `CABINET_DELAY_MS` 1 秒后 `n2-cabinet`（根节点 `data-cabinet = open`，纸带 `.n2-tape i` 36 孔只是装饰）与 `n2-badge`（`data-flipped`）→ 再 `PRINTER_DELAY_MS` 1.2 秒 `printer-slip` → 覆盖层 `debrief`（合上即清空内容）。根节点 `data-cue` / `data-audio` 供 e2e 断言。
- 字典：`n2.wall.*`、`n2.cabinet.*`、`n2.printer.take`、`debrief.02.*`（中英两皮肤；`debrief.01.scene / note / close` 复用）。
- 留给 WO-13：控制台内的氛围拨杆（第二夜现在只认开局皮肤）、大厅 B3 开放、第二夜整夜双皮肤回归（可直接调 e2e 里的 `solveToOne(page)`）。

## 第二夜封版速查（WO-13，给 WO-14 及以后）
- 大厅：`hub.NIGHTS` 前两夜 `built: true`，没有预览夜；交完 B2 → B3「可接班」，交完 B3 → 盖章、B4 起「线路检修中」。`?night=2` 直链照常可用。第三夜上线（WO-20）时同样只翻 `built`，并改 `tests/hub.test.ts`、`tests/night2-skins.test.ts` 末段与 `tests/e2e/hub.spec.ts` 里 B4 检修中的断言。
- 第二夜氛围拨杆：`ui/night2.ts` 工具条最左 `[data-testid="skin-switch"]`（与第一夜同一外形，`aria-checked` = 科技馆），纸条 `[data-testid="skin-note"]`（键 `n2.skin.switched`，四套）；锁定规则导出为纯函数 `night2SkinLocked({ ending, layer })`，语言拨钮共用。拨动只改 `ctx.skin` 并整块 `paint()`，现场、钳位、手里那行记录不动；地址栏 `?skin=` 同步；`onPrefs` 带 `skin`，`main.ts` 用 `lastSkin` 比较，只在玩家亲手拨过时写 `save.skin`。
- 换台闪动：`console.css` 的 `.s0.retune` 规则要点名台面类名（第一夜 `.desk`、第二夜 `.n2-desk`）；第三夜的台面类名同样要加。科技馆展柜门 / 胸牌材质在 `console.css` 末尾 WO-13 一段。
- 回归：`tests/night2-skins.test.ts`（整夜脚本与皮肤无关、音效只有敲门换声、第二夜键占位符两皮肤逐键相同、复盘档案结构一致）；e2e `tests/e2e/night2-regression.spec.ts`（报告 `report-night2-regression-<宽度>.json`）有 `scene(page)` 现场快照与 `settleReading` / `solveToOne` 助手，第三夜整夜回归照此写。`aria-disabled` 的按钮要验证「不响应」时用 `locator.dispatchEvent('click')`（Playwright 不肯点）。
- Tag：`v2.0-night2` 在 WO-13 合并后打在 `main` 上（推送 tag 若被代理拒，见频道汇报，需用户手动打）。

## 第三夜纸带引擎速查（WO-14，给 WO-15 及以后）
- 规格：`.duet/specs/night-03.md`（§1.2–1.6 纸带、§1.7 三路通道立项约束、§2 守则 #03 全文、§4 结局、§6 三份译文、§8 接口）。
- `src/engine/telegraph.ts`（纯函数，无 DOM、无玩家文本）：孔格 `TAPE_ROWS × TAPE_COLS` = 5 × 6（末行末列配平，每行每列孔数双数）；`TELEGRAM_PLAN` 三份 4 / 6 / 7 段（第二份一段重复 + 一处污染；第三份一处污染 + 缺段，第一次补发来真假两张）。
- `Strip { id, telegram, seq（附言 0）, total, word, note, holes, sent, tail, fullCount, origin: line|duplicate|resent|forged|note, patch }`。**玩家看得见的只有** 段号、共几段、段尾孔数、全文孔数、孔格、附言字样；`origin` / `sent` / `word` 是引擎内部真相，UI 不得显示或据此提示。
- 现场 `TelegraphState { stage, strips, incoming, tray, board, discarded, missingSeq, forgedFirst, forgerUsed, resends, patchCount, printouts, status: sorting|fault|cleared, fault, notice, lastPrint }`。
- 动作：`receive` / `receiveAll`（路上 → 托盘；WO-15 用收报机驱动）、`placeStrip(s, id, slot)`（槽不写编号；从托盘放到有纸带的槽，原纸带退回托盘；拼接台上互换）、`liftStrip`、`discardStrip`（拼接台上的先取下 `liftFirst`）、`requestResend(s, seq)`（不限次数；已在托盘 / 拼接台 / 路上给 `alreadyHave`；第三份缺段第一次补发真假两张、先后由 `forgedFirst` 定，附言 `note.takeFirst / takeLast` 永远指向假段）、`patchHole(s, id, r, c)`（每段一个孔，同孔再点揭掉，别的孔 `onePatch`，附言 `noHoles`）、`sendToDecoder`（空拼接台只给 `boardEmpty`；判定 `gapSent → forgedSent → orderScrambled → taintedSent`；成功进下一份，第三份后 `cleared`）、`rewindTelegraph`（只清故障与 `lastPrint`）。
- 结局：`TELEGRAPH_FAULT_ENDING` = `taintedSent → BE-13`、`gapSent / orderScrambled → BE-14`、`forgedSent → BE-15`；`telegraphEnding(s)`。`lastPrint` 每槽一行 `PrintLine { flaw: ok|blank|note|forged|misplaced|tainted, word }`，`tainted` 的词取自 `GHOST_WORDS`（鬼词池，文本见规格 §4），假段词 `FORGED_WORD`。
- 纯函数 `parityOk` / `oddRows` / `oddCols` / `pollutedCell` / `stripHoles` / `tailSum` / `sameHoles` **只给单测与复盘档案用**，UI 不得据此标出单数行列或真假段（与第二夜 `isEcho` 同一纪律）；WO-16 审计时检查。
- WO-15 接法建议：另建 `engine/night3.ts` 组合 `TelegraphState` 与通道现场；收报机拿齐通道时调 `receive`，补发铃占用通讯通道期间才把 `requestResend` 的纸带放进路上；第一份附言 `note.reply` 对应电键 `#BE-18`；第三夜结局类型另设 `Night3EndingId`（同第二夜先例，不扩充第一夜 `EndingId`）。

## 第三夜通道与整夜状态机速查（WO-15，给 WO-16 及以后）
- 规格：`.duet/specs/night-03.md` §1.7（定稿）、§8.1（接口）。`src/engine/night3.ts` 包住 `telegraph.ts`，**UI 只调 night3 的动作**，不要直接调 `telegraph.ts` 的 `receive` / `requestResend` / `patchHole` / `sendToDecoder`（它们不查通道）。
- 现场 `Night3State { tape, levers, receiveMs, gridlockMs, trips, gridlocks, status: working|fault|cleared, fault, notice }`；`createNight3(seed)`。
- 面板：`MACHINES = receiver | bell | patcher | decoder`，`MACHINE_NEEDS` 每台一排杆子（收报机 [通讯, 电]、补发铃 [通讯, 电]、修孔台 [电]、译码机 [电, 电, 冷却]）；`pullLever(s, m, i)` 拉上 / 放下一根：通讯、冷却被别的机器占着 → `laneTaken`；电力已满 3 格再拉 → `breakerTrip`（`#BE-17`）。`breakerFull(levers)` 为真时播「咔」一声预警。
- 机器：收报机拿齐且 `ringing(s)` 时由 `tickNight3(s, dt)` 每 `RECEIVE_MS` = 1.2 秒收一张，收完最后一张自己放下；`ringBell(s, seq)` 要补发铃拿齐（`bellOff`），响一次放下，补发被拒不放下；`night3Patch` 要修孔台拿齐（`patcherOff`），不自己放下；`night3Send` 要译码机拿齐（`decoderOff`），送一次放下（拼接台空着被拒不放下）。`night3Place / night3Lift / night3Discard` 不要通道。`pressKey` → `#BE-18`。
- 互等：`gridlocked(levers)`（没拿齐的机器之间等成圈）时 `gridlockMs` 随 tick 走到 `GRIDLOCK_MS` = 8 秒 → `#BE-16`；圈一断立刻归零（`pullLever` 里就归零）。**UI 只画预警条（`gridlockMs / GRIDLOCK_MS`），不得据 `waitsOn` / `gridlocked` 标出哪台机器在等谁**；WO-17 审计检查。
- 结局：`night3Ending(s)` → `NIGHT3_ENDING_IDS`（BE-13…BE-18，与 `hub.NIGHT_ENDINGS['night-3']` 逐项相同）。倒带 `rewindNight3`：纸带的错只清故障；`#BE-16` 所有杆子放下；`#BE-17` 电力杆放下（通讯 / 冷却原样）；`#BE-18` 只清故障。`trips` / `gridlocks` 给复盘档案统计，倒带不清。
- 计时：控制台循环照前两夜单步最多 1 秒、页面隐藏时暂停。本夜没有倒计时表。
- 第十一条（电报机响时通讯线先给收报机）违反只让纸带掉得慢，引擎不给提示。规格 §1.6 末两句附言（「先各给一半」「总闸加过容量」）未插入，WO-18 试玩后决定。
- 第三夜上线（WO-20）时：`hub.NIGHTS` 的第三夜改 `built: true`、补 `night3Result`，`main.ts` 路由接上。

## 第三夜拼接台速查（WO-16，给 WO-17 及以后）
- 入口：`src/ui/night3.ts` 的 `mountNight3(host, createNight3(seed), { skin, locale?, bgm?, collected?, onPrefs?, onExit? })`；`main.ts` 路由 `?night=3`（`hub.NIGHTS` 第三夜 `built: false, preview: true`，大厅 B4 仍「线路检修中」；**WO-20 封版时改 `built: true`、删 `preview`**，并改 `tests/hub.test.ts` 与 `tests/night2-skins.test.ts` 里「预览夜只有 night-3」的断言）。存档：本单只写语言 / 氛围 / 收音机偏好，`night3Result` 与 `onSave` 留给 WO-20；第三夜还没有扬声器与音效（WO-19）。
- 纯函数（node 单测，`tests/night3-console.test.ts`）：`stripFace`（只取段头 / 孔格 / 段尾 / 附言字样）、`faceSig`、`holeLook`（hole / blank / punched / patched）、`holesCode`、`pickedAfter`、`bellSeqs`、`machineLamp`（off / partial / full / standby）、`keyCoverStep`、`hasLiveNight3`、`fileNight3Ending`、`night3Mood`、`noticeKey`、`endingKeys3`、`printKey`、`wordKey`。**源码纪律测试**扫 `src/ui/night3.ts`：不许出现 `parityOk / oddRows / oddCols / pollutedCell / tailSum / stripHoles / sameHoles / waitsOn / gridlocked / lacking / laneHolder / isEcho`、`.origin` / `.sent` / `strip.word`、`missingSeq / forgedFirst / forgerUsed`，也不许直接调 `telegraph.ts` 的动作。WO-17 改面板时同样受这条测试约束。
- 根节点 `.s0.n3` 带 `data-booted / status / stage / ringing / picked / locale / skin / ending`；testid：`n3-stage`、`n3-archive`（计数 + 6 盏灯，不可点，档案柜覆盖层是 WO-19）、`n3-ring`、`n3-tray`、`n3-strip`（`data-id / kind / telegram / seq / tail / full / holes`，`holes` 是 30 位 0 / 1 串，`data-picked`）、`n3-hand`（`data-from`）、`n3-back` / `n3-lift` / `n3-discard`、`n3-board`、`n3-clip`（`data-slot`，有纸带时同上 data，空时 `data-empty`）、`n3-send`、`n3-notice`（`data-notice`）、`n3-cleared`、`n3-lightbox`（`data-holding = none | segment | note`）、`n3-hole`（`data-row / col / look`）、`n3-bell` / `n3-bell-key`（`data-seq`）、`n3-log`、`n3-panel`（`.n3-machine[data-machine][data-lamp]`）、`n3-lever`（`data-machine / lever / lane / up`）、`n3-breaker`（`data-used`）、`n3-gridlock`（`data-level`，条宽 = `gridlockMs / GRIDLOCK_MS`）、`n3-keybox`（`data-cover`）、`n3-key-cover` / `n3-key`、`ending`（`n3-print` 每槽一行 `.n3-print-line[data-flaw]`）、`skin-switch`、`lang-switch`、`music`、`exit`、`boot`。
- 交互：点托盘纸带＝拿起（再点＝放回）；拿着时点夹子＝夹上（有纸带的退回托盘 / 拼接台上互换）；空手点夹着的纸带＝拿起；拿着的纸带摊在灯箱上，点孔＝修孔（修孔台没拿齐只给 `patcherOff`）；电键第一下掀护盖（3 秒自己合上），第二下才是 `pressKey`。重建按签名做，重建后焦点按 `data-focus` 还给原按钮；新加可按的东西照此写。
- 字典：`n3.*`（含 `n3.word.<WordId>`、`n3.note.*`、`n3.notice.*`、`n3.machine.*`、`n3.lane.*`、`n3.lamp.*`、`n3.hole.*`）与 `ending.BE-13`～`BE-18`（+ `.caption`），中英两皮肤四套。守则夹 #03 的 `rb3.*` 是 WO-18。
- 样式：`console.css` 末尾「第三夜」一段；台面类名 `.n3-desk`（`.s0.retune .n3-desk` 已加）。≤1200px 两列（面板跨行）、≤900px 单列；托盘 / 拼接台在窄屏下折行（**不要做横向滑动槽**：e2e 越界检查会把滚出去的纸带算成越界）。
- e2e：`tests/e2e/night3.spec.ts`（报告 `report-night3-<宽度>.json`）有 `trayFaces / countOdd / workTelegram / receiveAll / pullUp / dropAll` 助手，只读 DOM 上印着的东西理完一份；WO-20 的整夜回归可直接复用。

## 第三夜墙上面板速查（WO-17，给 WO-18 及以后）
- 纯函数（`src/ui/night3.ts`，node 单测 `tests/night3-panel.test.ts`）：`gridlockStage(ms)` → 0 / 1 / 2 / 3（< 4 秒 / 4–6 秒 / 最后 2 秒）、`GRIDLOCK_TICKS`（滴答点）、`gridlockTicks(prevMs, nextMs)`、`bellRang(prev, next)`（`tape.resends` 加一）、`night3PanelCues(prev, next, skin)` → `n3.leverUp / leverDown / full / tick`（科技馆 `n3.tickSoft`）；`BECKON_MS` = 1.6 秒。**只读杆子、`powerHeld / breakerFull`、`gridlockMs`、`tape.resends`**，源码纪律测试照旧管着。
- testid / data：`n3-beacon`（`data-stage`）、`n3-gridlock`（`data-level = on|off`、`data-stage`）、`n3-breaker`（`data-used / full / kick`）、`n3-breaker-flag`（`data-full`，满格时文字「满」）、`.n3-machine[data-beckon]`（补发铃响完 1.6 秒内为 true）、`.n3-machine-note`（只在待命时出现）、`n3-mirror`（≤ 900px 显示，`data-stage`，灯是 `.n3-mirror-lamp[data-mirror][data-lamp]`——**不带 `data-machine`**，e2e 用 `[data-machine=…]` 选机器不会选到镜子）、`n3-to-panel` / `n3-to-board`（≤ 900px 显示）。
- 扬声器：第三夜工具条 `[data-testid="speaker"]`（`createSoundDeck`，不开声床），选项 `muted`、`onPrefs.muted`，`main.ts` 读写 `save.muted`（三夜共用）。根节点 `data-cue` / `data-audio`。（WO-19 已照此落地，见文末「第三夜音效、档案柜 · B4……速查」）原备注：**WO-19 加电报机 / 纸带 / 补发铃 / 盖章声音时**：配方加进 `feedback.ts` 的 `CUE_IDS / CUE_RECIPES`，在 `commit` 里与 `night3PanelCues` 并列推导；`#BE-16` 盖章声接在最后一下滴答之后（走满那一刻本单不滴）。
- 样式：`console.css` 第三夜段「墙上三路通道面板（WO-17）」；杆头颜色变量 `--lane-power / --lane-cooling / --lane-comms` 在 `.n3-wall` 上；科技馆木面板覆盖在段末。

## Playwright 与 CI
- 本会话容器里没有 Chromium，且不能自行安装浏览器，所以 Playwright 只在 GitHub Actions 上跑：`.github/workflows/ci.yml`（`gate`）在 `wo/**` 推送和指向 `main` 的 PR 上跑 tsc / vitest / build / Playwright。
- 推送事件里工作流会把截图与 `report-<宽度>.json` 提交回同一分支的 `.duet/screenshots/<工单号>/`（工单号取分支名 `wo/NN-*`）。推送后先 `git pull` 再继续提交。
- **截图机器人的提交说明不要再写 `[skip ci]`**（WO-06 已去掉）：squash 合并会把分支上所有提交标题拼进 `main` 的提交说明，带了 `[skip ci]` 就会让 `main` 上的 Pages 部署整次跳过——WO-05 合并（`105ff82`）就是这样没有上线的。机器人用的是工作流自带令牌，推送本来就不会再触发工作流。Squash 合并时也请手写提交说明。
- 本地有浏览器时可跑 `npm run e2e`；新的 UI 工单把用例加在 `tests/e2e/` 下。每个 spec 文件的报告要用自己的文件名（如 `report-puzzles-<宽度>.json`），否则会互相覆盖。
- 震动、平移类动画不要加在整宽元素上（会被越界检查判溢出），只加在有内边距的内层区域。

## 已知注意点
- `CircuitIssue` 只带原因代码，UI 需自行映射到字典文本；元件名只用 `GATE_LABEL` 的固定门名（WO-10A 起），不要另起叫法。
- 氧气默认 15 分钟、拨动上限默认 20 次，待试玩调参。
- GitHub Pages 自动部署：`.github/workflows/deploy-pages.yml` 在 push 到 `main` 与手动触发时构建并发布 `dist`（`vite.config.ts` 保持 `base: './'`）。WO-06 核对时发现 WO-05 合并没有触发部署（原因见上「Playwright 与 CI」），已修。`vite-plugin-singlefile` 离线单文件构建移到 WO-28。

## PR 与 Tag 记录
- WO-01：https://github.com/jgshen-maths/sector0-cs-game/pull/1（已合并）
- WO-02：https://github.com/jgshen-maths/sector0-cs-game/pull/2（已合并）
- WO-03：https://github.com/jgshen-maths/sector0-cs-game/pull/3（已合并）
- WO-04：https://github.com/jgshen-maths/sector0-cs-game/pull/4（已合并）
- WO-05：https://github.com/jgshen-maths/sector0-cs-game/pull/6（已合并）
- WO-06：https://github.com/jgshen-maths/sector0-cs-game/pull/7（已合并）
- WO-07：https://github.com/jgshen-maths/sector0-cs-game/pull/8（已合并）
- WO-08：https://github.com/jgshen-maths/sector0-cs-game/pull/9（已合并）
- WO-09：https://github.com/jgshen-maths/sector0-cs-game/pull/10（已合并）
- WO-10：https://github.com/jgshen-maths/sector0-cs-game/pull/11（已合并）
- WO-10A：https://github.com/jgshen-maths/sector0-cs-game/pull/12（已合并）
- WO-10B：https://github.com/jgshen-maths/sector0-cs-game/pull/13（已合并）
- WO-10C：https://github.com/jgshen-maths/sector0-cs-game/pull/14（已合并）
- 插队修复（逃生舱口并脚）：https://github.com/jgshen-maths/sector0-cs-game/pull/15（已合并）
- WO-11：https://github.com/jgshen-maths/sector0-cs-game/pull/16（已合并）
- WO-12：https://github.com/jgshen-maths/sector0-cs-game/pull/17（已合并）
- WO-13：https://github.com/jgshen-maths/sector0-cs-game/pull/18（已合并）
- WO-14：https://github.com/jgshen-maths/sector0-cs-game/pull/19（已合并）
- WO-15：https://github.com/jgshen-maths/sector0-cs-game/pull/20（已合并）
- 第二夜改造插队单：https://github.com/jgshen-maths/sector0-cs-game/pull/21（已合并）
- WO-16：https://github.com/jgshen-maths/sector0-cs-game/pull/22（已合并）
- WO-17：https://github.com/jgshen-maths/sector0-cs-game/pull/23（已合并）
- WO-18：https://github.com/jgshen-maths/sector0-cs-game/pull/24（已合并）
- WO-19：https://github.com/jgshen-maths/sector0-cs-game/pull/25（已合并）
- WO-20：https://github.com/jgshen-maths/sector0-cs-game/pull/26（已合并）
- WO-21：https://github.com/jgshen-maths/sector0-cs-game/pull/27（已合并）
- WO-22：https://github.com/jgshen-maths/sector0-cs-game/pull/28（已合并）
- WO-23：https://github.com/jgshen-maths/sector0-cs-game/pull/29（已合并）
- WO-24：https://github.com/jgshen-maths/sector0-cs-game/pull/30（已合并）
- WO-24A（插队）：https://github.com/jgshen-maths/sector0-cs-game/pull/31（已合并）
- WO-25：https://github.com/jgshen-maths/sector0-cs-game/pull/32（Squash 合并）
- Tag：`v1.0-night1` 在 WO-06 合并后打在 `main` 上（若推送被拒，见频道汇报）；`v2.0-night2` 在 WO-13 合并后打（同上）

## 第三夜守则夹 #03 与铅笔对账速查（WO-18，给 WO-19 及以后）
- 守则：`engine/rulebook.ts` 的 `NIGHT3_RULEBOOK`（6 页，id `cover / general / sorting / holes / lanes / register`）；新块 `register`（上下文 `register = { received, resends, cleared }`）与 `holegrid`（固定示意 `HOLEGRID_SAMPLE`，交叉点 `HOLEGRID_CROSS`）。字典键 `rb3.*`（四套）。testid：`rulebook`（与前两夜同名）、`holegrid`、`register`、`register-you`。
- 版面：`.n3-desk.has-folder` 用网格区域，宽屏 `tray / book` 叠成左列、`board`、`panel` 纵跨两行；≤1200 两列 `tray board / book board / panel panel`；≤900 守则夹按全局 `.folder` 收成底部抽屉、台面底部留 76px。**≤900 的 `grid-area: auto` 必须用与宽屏同样带 `[data-bay]` 的选择器**，否则三块台面会叠在一起（WO-18 第一次 CI 踩过）。`.n3 [hidden]` 一律 `display: none !important`。
- 提示翻页：`noticePage3(notice)`（`alreadyHave / noHoles` → `sorting`，`onePatch` → `holes`，四种通道提示 → `lanes`）、`bookPageNumber(id)`；按钮 testid `n3-notice-book`（`data-page`）。
- 铅笔：根节点 `data-pencil`；`n3-pencil`（`data-on`）、`n3-pencil-line`（`data-sum / data-count`）、`n3-pencil-toggle`（`aria-pressed`）、`n3-pencil-erase`；纸带 `data-tallied`。纯函数 `pencilToggle / pencilAfter / pencilLine` 只读 `stripFace().tail`。拿着铅笔点纸带不拿起；Esc 放下铅笔；交班后铅笔收起。
- 交接本：`n3-log` 每份 `li[data-telegram]`、词 `.n3-log-word[data-word]`；第三份末组 `n3-log-codebook`（`CODEBOOK_GROUP` = `t3.w7`）与按钮 `n3-log-book`（翻到 `register`）；交班后 `n3-reveal`（`data-where = discarded | left`）。`telegraph.forgedReveal(tape)` 交班前恒为 `null`，界面只在交接本里调用一次（单测守着）。WO-19 的通关演出接在交接本与 `n3-cleared` 上。
- e2e：`tests/e2e/night3-rulebook.spec.ts` 的 `turnTo / openFolder / closeFolder` 助手；翻页后等 0.5 秒动画走完再量越界。整套 Playwright 约 16 分钟。

## 第三夜音效、档案柜 · B4、交班四拍与复盘档案 #03 速查（WO-19，给 WO-20 及以后）
- 引擎 `src/engine/night3Feedback.ts`（纯逻辑）：`deriveNight3Cues(prev, next)`（机器与纸带的声音；**只看张数、槽位、补发次数、修孔与份数，不看纸带本身**——真假重复附言同声，单测读函数源码守着）、`night3EndingCue`、`night3Wall(collected)`、`gridlockPercent(ms)`、`N3_SHOW`（交班四拍：附言 1.0 秒 / 对讲机亮 2.4 秒 / 灭 3.3 秒 / 打印机 3.6 秒）与 `showBeat(ms)`、`debrief03Facts(s)`（本局真实数据，可以读来历与原孔格——只在交班后用）、`renderDebrief03(s, { locale, skin, fell, collected })`、`DEBRIEF03_KEYS`、`NOTE_ENDINGS`（照附言做 = `#BE-18`、`#BE-15`）。
- 配方（`feedback.ts`）：`n3.strip / clip / lift / tear / punch / bell / decode / lastNote / radio` 与 `ending.BE-13`～`ending.BE-18`；B4 不开声床（`setHum` / `setFan` 都不调）。墙上面板的三个声音仍是 `ui/night3.ts` 的 `night3PanelCues`，两套在 `commit` 里先后播。
- `DebriefSection` 新增可选 `lines`（逐行文字，`[data-testid="debrief-lines"]`）与 `grid`（`DebriefGrid { holes, row, col, label }`，`[data-testid="debrief-grid"]` 30 个 `.debrief-cell`，`data-on / data-odd-row / data-odd-col / data-cross`）；`renderDebriefSheet` 统一画，前两夜不变。第四夜要画别的小图照此加字段。
- 控制台：档案灯 `n3-archive` 改成按钮，拉开 `[data-testid="wall"]`（`#n3-wall`，层头 `wall-gridlock` 复述预警条，`wall-close`）；打印机纸条 `printer-slip` → `[data-testid="debrief"]`（`#n3-debrief-title`）；根节点 `data-layer = wall | debrief`、`data-show`（交班拍子 0–4）。层开着时台面、拨钮、离岗、方向键都不响应，Esc 先关层；出事先合层再盖章。墙上面板顶上的对讲机 `n3-radio`（`data-lit`，只在第 2 拍为 true），托盘那一列交接本上方的交班卡 `n3-show`（`n3-last-note`、`n3-show-radio[data-lit]`、打印机）。拿着铅笔时提示行隐藏（WO-18 意见 2）。
- 台面结局演出：`.n3[data-ending='BE-16'] .n3-desk` 所有动画停帧，`.n3[data-ending='BE-17'] .n3-desk` 亮度压到 0.08（全黑）。
- 字典：`n3.wall.* / n3.radio.name / n3.show.* / n3.printer.take`（游玩正文，`n3.*` 全量 0 术语扫描自动覆盖）与 `debrief.03.*`（术语只在这里）；科技馆中英逐键对应，科技馆的 `debrief.03.lanes.note.*` 另写了一份（不出现「调度」这类深夜值班专用叫法）。
- **留给 WO-20**：`main.ts` 第三夜仍不写存档结算（`night3Result`、`collected` 进存档）与大厅开放 B4；复盘档案 #03 的 `collected` 现在只含本局（存档接上后传进来即可）。e2e `tests/e2e/night3-debrief.spec.ts` 的 `openWall / openDebrief` 助手可直接复用。

## 第三夜封版速查（WO-20，给 WO-21 及以后）
- 大厅：`hub.NIGHTS` 前三夜 `built: true`，没有预览夜；交完 B3 → B4「可接班」，交完 B4 → 盖章、B5「线路检修中」。第四夜开工时照 WO-16 先例加 `built: false, preview: true`，并改 `tests/hub.test.ts`、`tests/night2-skins.test.ts`、`tests/night3-skins.test.ts` 里「没有预览夜」的断言；封版（WO-28）时同样只翻 `built`，再改 `tests/e2e/hub.spec.ts` 与两份 `*-regression.spec.ts` 里 B5 的断言。
- 存档：`hub.night3Result(collected, cleared, usedMs)` / `night3Collected(save)`；`mountNight3` 的 `onSave` 收到 `{ collected, cleared, usedMs }`，出事入柜与交班各写一次。第三夜用时 = 在岗时间 `onDutyMs`（开机后台面在走、没在盖章、页面没隐藏时累加）；第四夜若也没有余量表，可照此口径。
- 离岗：`hasLiveNight3` 交过班返回 `false`（离岗按一次）；第四夜的「有没有现场」同样要让交过班的现场不算。
- 纸条：第三夜 `noteKey / noteParams` 记住纸条是哪一句，切语言时 `paintNote()` 重画；第一、二夜还没改（留给 WO-26）。
- 铅笔勾 `.n3-tick` 在纸带上沿外（`top: -12px`），`.n3-tray` 有 `padding-top: 6px` 与 12px 行距；改托盘布局时别把这块留位删掉。
- 回归：`tests/night3-skins.test.ts`（整夜脚本 `run(seed)` 返回每一帧）；e2e `tests/e2e/night3-regression.spec.ts`（报告 `report-night3-regression-<宽度>.json`）有 `hallWithB3Cleared / bootB4 / scene` 助手，第四夜整夜回归照此写。整套 Playwright 约 21.5 分钟，工作流上限 45 分钟。

## 第四夜对讲机引擎速查（WO-21，给 WO-22 及以后）
- 规格：`.duet/specs/night-04.md`（第四夜与终章唯一真相源；§1.8 收台把手已由 `WO-22` 定稿）。
- 引擎 `src/engine/radio.ts`（纯函数，无 DOM、无玩家文本）：拨号盘 `DIAL_SIZE = 10`、方框字 `GLYPHS = g0…g9`（字形由 `WO-23` 画，四套同形）；`encodeDigit(d, turn)` / `readGlyph(g, ring)` / `readGroup` / `boxGroup(turn)`（第三份末组 = 0 1 9 2 0 用 019 的格数写）/ `expectedAnswer(n, turn)`；守则第 4 页示意 `RULEBOOK_EXAMPLE`（018 的 3 格，glyphs 3 4 1 4 2）；019 的格数 `turn` 取 `TURN_CHOICES`（1–9 不含 3），整夜不变、倒带不变。
- 状态 `RadioState { turn, ring, real, rounds, log, exposed, pending, challenge, status: listening | fault | linked, fault, notice, rewinds, stats, garbled, ... }`；动作 `createRadio` / `turnRing`（工具，不判对错）/ `ask(n)` / `accuse(channel, round)` / `reply(digit)` / `rewindRadio`；查询 `radioEnding` / `isRadioLinked` / `askedNumbers` / `asksLeft` / `otherChannel`。
- 故障 → 结局：`answeredEarly`（拆穿前有人问着你时按「回」）、`wrongCountersign`（拆穿后回错 019 的数）→ `BE-19`；`askedTwice` → `BE-20`；`falseAccusation`（指 019 那一路或听不清的一句）→ `BE-21`。提示：`notListening / outOfRange / noAsksLeft / noSuchRound / alreadyExposed / nothingToAnswer`。问满 5 个后再问一律 `noAsksLeft`（不判 `askedTwice`）。
- 台词只给 kind：`opening`（两路同一 clip）、`answer` / `static`（第一问必有一路，`garbled`）、`askAgain`（第一问后回声催再问）、`answerMe`（每一问后回声问你 p，`pending = p`）、`challenge`（拆穿后 019 问 m，m 不在问过的数里）、`linked`。`Utterance.speaker` 只给单测与复盘档案。
- 倒带：`answeredEarly / askedTwice / falseAccusation` → 对话重来（`startConversation`，两路按（种子, rewinds）重新分配，问过的数、录音条清空；格数、拨号盘、`stats` 保留）；`wrongCountersign` → 拆穿保留，019 换一个没问过的新数。
- **UI 纪律（WO-23 审计要查）**：`expectedAnswer` / `echoChannel` / `isCopy` / `readGroup` / `Utterance.speaker` 只给单测与复盘档案；拨号盘拨对时不亮灯、不出声；录音条只照实画 `waveShape(seed, clip)`，不标哪两条一样；「拆穿」先选中一句再确认（照第二夜举证）；回声的催促句不能被选作凭据。
- 复盘档案 #04 要的数：`stats.asks / exposures / replies / faults`、`rounds`（每一问两路的回答）、`boxGroup(turn)` 与 `turn`。

## 第四夜收台把手与整夜状态机速查（WO-22，给 WO-23 及以后）
- 规格：`.duet/specs/night-04.md` §1.8（条款表 15 句的深夜值班 / 科技馆 / 英文原文、18 种排版表、盖章归类）、§8.1（接口）。
- 引擎 `src/engine/wrapUp.ts`（纯函数，无 DOM、无玩家文本）：把手 `HANDLES = seal / booth / stairs / radio`（封线闸拉上 / 隔音门开 / 应急梯门开 / 对讲机电源开），开场 `HANDLES_START`（只有对讲机开着）；两种拉法 `FINALES.seal`（1 1 0 0）/ `FINALES.stairs`（0 1 1 1）。条款表 `RULE_LINES`：`ANCHOR_LINE`（`boothOpen`）、`CORE_LINES` ×6、`DOOR_LINES` ×2（`boothShut` / `boothLocked`）、`CLASH_LINES` ×6；建议字典键 `n4.line.<id>`。`WRAPUP_LAYOUTS` 18 种（加载时穷举）；`createWrapUp(seed)` 抽排版、门的写法、打乱八行（`lines`）。
- 动作：`setHandle` / `toggleHandle` / `strikeLine(i)`（红笔，最多 `STRIKE_LIMIT = 2` 笔，再点同一行擦掉，第三笔给 `strikeLimit`）/ `executeWrapUp`（只看把手）/ `rewindWrapUp`（只清故障，把手、红笔、排版原样）。结局 `boothShut → BE-23`、`rulesFight → BE-22`（`detail` = `both` / `neither`）、`ruleMissed → BE-24`（`detail` = `sealRadioOn` / `stairsRadioOff`）；交班 `finale = 'seal' | 'stairs'`。
- 整夜 `src/engine/night4.ts`：`createNight4(seed)` → `{ radio, wrap, heard, status: working | fault | cleared, fault, notice }`；对讲机动作 `night4TurnRing / night4Ask / night4Accuse / night4Reply`，接通后 `night4Listen` 四次（`LINKED_LINES = 4`，对应规格 §6 的四句，`heard` 从 0 数到 4），听完 `isPanelPowered` 为真，`night4Toggle / night4Strike / night4Execute` 才动面板（否则 `panelOff`）。`night4Phase` = `radio | briefing | wrapUp | cleared`；`night4Ending`（`NIGHT4_ENDING_IDS` 与 `hub.NIGHT_ENDINGS['night-4']` 逐项相同）/ `isNight4Cleared` / `night4Finale`。`rewindNight4`：对讲机的事交给 `rewindRadio`，收台的事交给 `rewindWrapUp`，另一半原样。本夜没有 `tick`。
- **UI 纪律（WO-24 审计要查）**：`forgedLines` / `consistentStrikes` / `models` / `classifyHandles` / `trueLines` / `wrapUpLayout` / `RuleLine.kind` 只给单测与复盘档案（第八、九节列出本局被改的两行与两种拉法）；红笔划对时不亮灯、不出声，把手拉对时不亮灯；第 5 页八行同一字体、同一颜色，按 `lines` 的先后印。
- 复盘档案 #04 要的数：`wrap.stats.executions / faults / strokes`、`forgedLines(wrap)`、`wrap.finale`；收台的结局演出用 `wrap.detail`（`#BE-22` 都不拉时的演出见规格 §4）。

## 第四夜对讲台速查（WO-23，给 WO-24 及以后）
- 入口：`src/ui/night4.ts` 的 `mountNight4(host, createNight4(seed), { skin, locale?, bgm?, collected?, onPrefs?, onSave?, onExit? })`；`main.ts` 的 `mountB5` 经 `hub.night4Result` / `night4Collected` 把出事入柜写进存档（交班由 WO-24 / WO-25 接上）。
- 路由：`hub.NIGHTS` 第四夜 `built: false, preview: true`，大厅 B5 仍线路检修中，只有直链 `?night=4` 下得去；**WO-25 / 封版工单改成 `built: true`**（同步 `tests/hub.test.ts`、`tests/night2-skins.test.ts`、`tests/night3-skins.test.ts` 的施工预览断言与 `tests/e2e/hub.spec.ts`）。
- 纯函数：`GLYPH_STROKES`（十个方框字笔画，四套同形，不进字典）/ `glyphId` / `dialFace(ring)`（外圈 d 对着第 (d + ring) 个字）/ `stripRows(radio)`（录音条行：`opening` / `round` / `after`，格子不带 `speaker`，同一行频道一在左，`pickable` 只给某一问里的回答）/ `channelFace(radio, ch)`（灯 `idle / talk / hiss / steady` 与最近一句）/ `sayText` / `wavePoints`（接通那一句 40 个点，听不清一律 `STATIC_WAVE`）/ `heldAfter` / `noticeKey4` / `endingKeys4` / `fileNight4Ending` / `hasLiveNight4` / `night4Mood`。
- 根节点 `.s0.n4` 带 `data-booted / status / phase（radio|briefing|wrapUp|cleared）/ radio / ring / pick / held / exposed / heard / powered / ending / locale / skin`；testid：`n4-archive`、`n4-ch-ch1` / `n4-ch-ch2`（`data-lamp`，字幕 `.n4-ch-say` 带 `data-kind / data-digit`）、`n4-book`（五个 `[data-glyph]`）、`n4-dial`、`n4-outer`（`data-digit`，`aria-pressed` = 外圈点住）、`n4-inner`（`data-digit / data-glyph`）、`n4-turn-back` / `n4-turn-forward`、`n4-turned`、`n4-legend`、`n4-pick`、`n4-ask`、`n4-reply`、`n4-asks`、`n4-accuse`、`n4-held`、`n4-notice`（`data-notice`，含界面自己的 `pickFirst` / `pickLine`）、`n4-strip`（`data-rows`）、`n4-cell`（只有能点的那几格是按钮：`data-round / data-channel / data-kind / data-digit`，`aria-pressed`）、`n4-brief`、`n4-listen`、`n4-panel`（`data-powered`，四块 `.n4-handle[data-handle][data-on]`）、`ending`、`boot`、`exit`。
- 字典：`n4.*`（四套）与 `ending.BE-19`～`BE-24`（+ `.caption`，科技馆 `#BE-21` 短句带 `{channel}`，UI 传被点住那一路的台名）。收台把手铭牌 `n4.handle.<id>`、提示 `n4.notice.strikeLimit` 已备好给 WO-24。
- 留给 `WO-24`：守则夹 #04（6 页，含第 4 页 018 的示意与第 5 页八行）、收台把手 / 红笔 / 「执行」的交互（现在 `.n4-handle` 只是外观，照 `HANDLES_START` 画）、交班；`WO-25`：声音（本层还没有扬声器，`createSoundDeck` 未接）、档案柜 · B5 覆盖层（顶部 `n4-archive` 现在只是计数 + 6 盏灯，不可点）、6 结局专属演出、终章与复盘档案 #04。
- **UI 纪律（WO-24 审计照查）**：`tests/night4-desk.test.ts` 扫 `src/ui/night4.ts` 源码，不许出现 `expectedAnswer` / `echoChannel` / `isCopy` / `readGroup` / `readGlyph` / `.speaker` / `.real` / `realSaid` / `forgedLines` / `consistentStrikes` / `classifyHandles` / `trueLines`，格数只许在 `boxGroup(s.radio.turn)` 读一次；不直接调 `radio.ts` 的动作。

## 第四夜守则夹 #04 与收台把手速查（WO-24，给 WO-25 及以后）
- 守则：`engine/rulebook.ts` 的 `NIGHT4_RULEBOOK`（6 页：`cover / general / asks / oldway / wrap / register`）。新块 `example`（第 4 页 018 的纸条，五个字取 `RULEBOOK_EXAMPLE.glyphs`，字形由 `ui/glyphs.ts` 画）、`rules`（第 5 页八行，取 `RulebookContext.wrap = { lines, struck, live }`，不带真假；`live` 为假时八行只是 `<span>`）、`radioRegister`（对讲登记表，取 `RulebookContext.radioRegister = { asks, linked, signOut }`）。`dutyClock(onDutyMs)` = 23:00 + 在岗整分钟，交班签退用。`RULE_LINE_KEYS` / `ruleLineKey(id)` = `n4.rule.<id>`（15 句全部有字）。
- 字形：`src/ui/glyphs.ts`（`GLYPH_STROKES` / `glyphId` / `glyphNode`），对讲台与守则夹共用；`ui/night4.ts` 原样再导出 `GLYPH_STROKES` / `glyphId`。
- 界面（`ui/night4.ts`）：守则夹 `[data-testid="rulebook"]`（宽屏第三列面板下、≤1200 右列面板下、≤900 底部抽屉）；第 5 页 `[data-testid="rb-rules"]`（`data-live`），每行 `.rb-rule[data-line][data-struck]`，上电后里面是 `button.rb-rule-text[data-act="strike"]`，点击经 `night4Strike`；`n4-folder-notice` 写在守则夹翻页条上方。面板：四只 `button[data-testid="n4-handle"][data-handle][data-on]`（`role=switch`，`.n4-handle-state` 刻位置，键 `n4.handle.<id>.on/off`）、`n4-execute`（`data-armed`：第一下掀护盖，第二下 `night4Execute`，护盖 `EXECUTE_COVER_MS` = 4 秒自己合上；没上电时直接给 `panelOff`）、`n4-panel-notice`、`n4-panel-book`（翻到第 5 页）、`n4-handoff`（交班后出现，金章 `n4.handoff.stamp` + `n4.finale.<seal|stairs>` + `n4.handoff.line`）。根节点新加 `data-finale / struck / handles`（四位 0/1，按 seal booth stairs radio）。提示点名条款时对讲台下方给 `n4-notice-book`（`noticePage4` / `bookPageNumber4`）。
- 提示分区：最近一次动作在对讲台（`area = 'desk'`）就写在 `n4-notice`，在面板 / 守则第 5 页（`'panel'`）就写在 `n4-panel-notice` 与 `n4-folder-notice`；界面自己的 `pickFirst` / `pickLine` 永远写在对讲台。
- 交班：`commit` 里 `status` 变成 `cleared` 时 `persist()`（`cleared: true` 进存档）；金章常驻面板，不是覆盖层。终章演出、019 剪影、收音机报时、写给 021 的纸条都留给 WO-25（接在金章之后）。
- 纯函数（单测用）：`rulesLive(s)` / `registerLive(s, onDutyMs)` / `handleFace(handles, h)` / `finaleKey(f)` / `noticePage4(n)` / `bookPageNumber4(id)`；`hasLiveNight4` 把扳过把手、动过红笔也算现场。
- **UI 纪律（WO-25 审计照查）**：`tests/night4-desk.test.ts` 扫 `src/ui/night4.ts`，在 WO-23 的清单上加了 `models` / `satisfies` / `wrapUpLayout` / `.layout` / `.door` / `.holds` / `FINALES` / `redPenFact`；另扫 `rulebook.ts` / `console.ts` / `glyphs.ts` 不读真假。WO-25 写复盘档案 #04 第八、九节时，`forgedLines` 只许在复盘档案的渲染里用（交班后），别让它流进台面。
- e2e：`tests/e2e/night4.spec.ts` 有 `READ_LINE`（第 5 页中文八行 → 意思）、`reason(lines)`、`setHandles`、`execute`、`closeDrawer`、`shotAt` 助手；手机上抽屉重新拉开时纸页翻页动画（`translateX(12px)`）会重播，量越界前等 500 毫秒。

## 第四夜声音、档案柜 · B5、终章与复盘档案 #04 速查（WO-25，给 WO-26 及以后）
- 引擎 `src/engine/night4Feedback.ts`（纯函数）：`deriveNight4Cues(prev, next)`（只看内圈格数、问过几轮、哪一路只剩沙沙声、接通、听到第几句、把手位置、红笔划了哪几行）；`endingScene(s)`（`#BE-22` 的 `variant` = `both` / `neither`，其余为 null，带出事那一刻的把手位置）；`hissCue(n)` / `HISS_EVERY_MS`；`FINALE_BEATS` / `finaleBeat` / `finaleCaption` / `linesDark` / `floorsDark` / `FINALE_OPEN_MS`（1.6 秒）/ `FINALE_END`（10）/ `NOTE_BEAT`（9，「上楼」停在这拍等纸条）；`NOTE_021` / `noteGlyphs(count)` / `stepCount`（1～9 循环）；`night4Wall`；`debrief04Facts` / `renderDebrief04` / `DEBRIEF04_KEYS`（复盘档案可以读谁是回声、哪两行被改，界面不行）。
- 声音配方在 `feedback.ts`：`n4.*` 17 个 + `ending.BE-19`～`BE-24`；`DebriefSection.glyphs` 由 `console.ts` 的 `renderDebriefSheet` 画成方框字。
- 界面 `ui/night4.ts`：扬声器 `[data-testid="speaker"]`（静音偏好四夜共用 `save.muted`）；盖章层小场景 `[data-testid="n4-scene"]`（`data-scene` / `data-variant`，收起后清空）；档案柜 `n4-archive` 是按钮，打开 `[data-testid="wall"]`；终章层 `[data-testid="n4-finale"]`（`data-finale` / `data-beat`；`n4-fin-rows` 的 `data-dark`、`n4-fin-figure`、`n4-fin-memo`、`n4-fin-caption`、`n4-fin-signout`；纸条 `n4-note`（`data-count`）、`n4-note-back / forward / write / pin`、`n4-note-legend`、`n4-note-glyphs`（`data-written`）；最后一拍 `printer-slip` 打开 `[data-testid="debrief"]`，`n4-finale-close` 回到对讲台，面板上 `n4-finale-again` 再看一遍）。终章打开时 `locked()` 为真，工具条与台面都不响应。
- 存档 `SaveData.epilogue = { finales, note }`（`hub.ts` 的 `recordFinale` / `recordNote`，老档按空读出）；`main.ts` 的 `mountB5` 在 `onSave` 里一并写进去。大厅 `hall-finale` 写走过的拉法，`hall-note`（`data-by` = 019 / 020）贴了纸条就换成 `hall-note-marks` 五个方框字。
- 大厅 B5 已开放（`NIGHTS` 里 `night-4` 为 `built: true`，没有施工预览了）；`floorStatus` 交完 B4 即 `open`。
- e2e：`tests/e2e/night4-finale.spec.ts` 有 `linkAndListen`、`readPage5`、`expectStamp`（等盖章落定 450 毫秒）；打印纸 0.9 秒吐出，截图前等 1.1 秒；`tests/e2e/night4.spec.ts` 的 `finishFinale` 走完终章再看登记表。
