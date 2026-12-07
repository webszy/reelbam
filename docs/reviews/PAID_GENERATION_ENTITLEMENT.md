# Step 02 已购生成权益静态审查

## 根因

模板访问接口曾允许回跳订单替代整页的权益选择。普通查询按付款状态、有无任务和创建时间取一行，可以选中仍在履约的旧单，遗漏另一笔可用权益或在途任务。页面又把未付款和待确认映射为同一条提示，同时在上传区显示查单和恢复付款。原幂等键证明创建过购买意图，单凭它无法确定 Session 仍可付款。以上依据是代码路径，本轮没有读取具体用户订单。

## Step 02 映射

| 服务端事实或页面阶段 | 主按钮 | 副标题或行为 |
| --- | --- | --- |
| 会话或权益首次读取中 | Checking access... | 禁用，等待查询 |
| 查询失败或权益摘要不完整 | Check availability | 重新查询当前账户及模板 |
| 没有权益和未决订单，或已消费且无剩余 | Generate once | 目录当前售价，使用原选图及购买条件 |
| 原 Session 经核实开放、未付款且有效 | Resume checkout | Complete your payment |
| 等待确认、Session 无法核实 | Payment confirming... | Awaiting confirmation，可查原订单 |
| 已付款，待发放 | Payment confirming... | Preparing your generation，可查原订单 |
| 已付款且有 N 次可用 | Generate now | Already paid · N generation(s)，按实际数量显示单复数 |
| 正在提交单次生成 | Starting generation... | Using your paid generation，锁定重复点击 |
| 已排队或正在生成 | Generating... | Your video is on its way，可查看原任务 |
| 本地请求结果不明、转存、供应商受理不明、待复核 | Check generation | 查原请求或任务，沿用 Output Recovery |
| 已付订单的冻结配置与当前模板不兼容 | Generation unavailable | 保留购买记录，可用次数排除此单 |

可用次数大于零时，在 Step 02 标题下显示绿色勾选图标及数量。没有照片时，橙色按钮禁用，提示上传照片。按当前深色主题的 sRGB 色值计算，禁用按钮文字与背景对比度约为 5.04∶1。有效选图可在确认时上传。若订单绑定仍有效的原素材，须使用该素材。授权或生成环境关闭时保留已购文案并禁用提交。已完成的作品仍可播放、下载或使用 Create again。

## 恢复、扣费及弹框

- 服务端按会话和模板汇总权益，查询包含订单、发放记录、当前模型授权、占用任务和消费标记。相同优先级先考虑回跳订单，再考虑当前照片和授权的图片范围，最后按创建时间及订单 ID 稳定排序。历史订单可通过冻结的模板 ID 定位。精确订单查询仅用于弹框。
- 普通进入、刷新或重新登录都重新读取服务端。切换账户清空页面状态并丢弃旧请求结果。前台恢复、任务获准和终态触发刷新。在模板停留时可复查未决订单和预留任务。
- Stripe 回跳或用户主动查单才打开弹框。单次订单的支付、履约与可用权益证据齐全时显示 Payment successful!。摘要使用模板封面，生成器恢复本人的照片。Maybe later 或关闭保留权益。上传区域里的查单和续付入口已移至 Step 02。
- 页面和弹框共用同一生成方法。单次提交显式携带订单权益，报价扣费为零。Credits 提交带独立资金来源。未确认的请求保留原资金来源、素材及幂等键。服务端在任务写入时校验冻结范围、图片所有权、预算与并发，并沿用权益占用唯一索引。成功登记输出后确认消费，失败释放后重新查询。
- 恢复付款使用同一未付订单。服务端检查 Stripe 的 Session ID、所属订单、环境、付款状态、到期时间和 URL。核验失败可继续查单。旧回跳、历史付款及本地图片草稿均不能授予权益。

## 本轮修改文件

| 范围 | 文件 |
| --- | --- |
| 展示 | `app/components/creation/TemplateGenerator.vue`、`app/components/generator/single-image/GenerationActions.vue`、`SingleImageGenerator.vue`、`types.ts`（后两项同目录） |
| 客户端恢复 | `app/composables/useTemplateVideo.ts`、`useTemplatePaymentReturn.ts`、`usePaymentConfirmation.ts`、`useBillingCheckout.ts`（同目录） |
| 接口与合同 | `server/api/video/access.get.ts`、`server/api/billing/orders/[id].get.ts`、`shared/creation.ts` |
| 订单与授权 | `server/services/billing/template-purchase.ts`、`server/utils/zBilling/application/create-checkout.ts`、`server/utils/zBilling/providers/stripe.ts`、`packages/data/src/video/admission.ts`、`packages/data/src/video/durable.ts`、`packages/data/src/video/creations.ts` |
| 离线回归用例 | `tests/template-video.test.mjs`、`tests/stripe-payments.test.mjs`、`tests/site-browser.mjs` |
| 文档 | `docs/API_REFERENCE.md`、`docs/REELBAM_ARCHITECTURE.md`、`docs/VIDEO_TEMPLATE_GUIDE.md`、`docs/VIDEO_ENGINE_V01.md`、`docs/STRIPE_LOCAL_TEST.md`、本记录 |

## 手动验收清单

以下场景均为 **NOT RUN**。可用离线 HTTP 和数据库 fixture 验收，关闭外部推理。

1. 分别准备 1 份、2 份权益。无图时核对数量、单复数、橙色禁用按钮和上传提示；选有效照片后核对提示、可点状态和提交体。验证一次点击只预留一份权益，Credits 余额相同。
2. 在支付回跳中延迟 Webhook，再延迟履约。核对两种确认副标题。已发放时核对同一弹框的成功态、模板封面、用户照片及页面权益。分别关闭、刷新、关闭浏览器、重新登录、次日及从其他页面进入，核对次数并检查普通访问时弹框保持关闭。
3. 在 A 有权益、B 无权益时，延迟 A 的响应再切到 B。断网及返回缺失 purchase 的响应后复查。观察加载或错误期间没有可点击的购买价。
4. 为同一账户准备可用、过期、待付款、已付待履约和在途订单。用旧订单 URL 回跳，核对弹框订单及页面优先级。模拟开放未付、已完成、过期、URL 不匹配和 Stripe 读取失败，只有验证成功的原 Session 可以续付。
5. 双击、跨标签页竞争和模拟提交响应丢失。核对同一权益只有一个非失败任务、对应 Outbox 及零 Credits 扣款。切换资金来源无法重放另一种请求。主动使用 Credits 后核对独立账本扣款及原单次权益仍可用。
6. 模拟 queued、processing、submission_unknown、storing、needs_review、明确失败、成功、部分或全额退款、冻结配置变更。检查原任务恢复、失败后可用次数、最后一次成功后的购买入口及作品播放下载。转存故障只处理已有输出。
7. 窄屏和桌面核对两个按钮的尺寸、顺序、换行及禁用可读性。仅支付开放的环境核对已购提示、成功弹框和禁用的生成入口。

## 验证边界

全库 ESLint、Vue/TypeScript、视频代码及视频测试代码类型检查，以及 Git 空白检查均通过。运行时套件、浏览器、数据库集成、真实 Stripe、Webhook 和视频生成联调均为 **NOT RUN**。数据库检查、构建、Worker dry-run 与部署均为 **NOT RUN**。线上某一订单是否实际履约、外部通知时序和实际视觉效果仍待相应验收。
