# Payment Result Modal 静态交付记录

模板页面和历史 Pricing 回跳复用同一套订单查询。订单摘要使用公开模板封面。用户照片只恢复到生成器，按原模板和原账户继续使用。

## 支付状态与操作

| 已验证的事实 | 弹框和操作 |
| --- | --- |
| 收到回跳，尚未获得本账户订单；订单 pending；已付款、履约证据不全 | Confirming your payment...，主按钮禁用。 |
| 单次订单已付款、履约完成、权益可用，冻结配置仍匹配 | Payment successful! 显示模板封面、名称和冻结的次数、时长。Generate Now 使用原订单权益和已有提交入口。缺少图片时显示 Upload Photo。 |
| 权益已占用或已消费 | 显示原状态，可查看关联任务或作品。 |
| 冻结配置已变更或当前生成环境关闭 | 显示已保存的生成权益，可关闭并回到模板。 |
| Credits 订单已付款、履约完成，原始 grant 和入账流水均符合订单快照 | Credits added! 展示实际入账数量和查询时的可花余额。Continue Creating 关闭弹框并刷新账户余额。 |
| 等待达到 60 秒，包括网络故障及 Webhook 延迟 | 显示确认延迟。Check Payment Status 复查同一订单。 |
| failed、expired、partially_refunded、refunded | 分别显示失败、过期、部分退款或退款。 |
| 账户无权访问、订单不存在或不属于当前模板 | 显示订单不可用。取消回跳沿用页面取消提示。 |

## 静态审查

- 已核对同一个 UModal 内的状态切换、键盘关闭、遮罩、滚动和移动端宽度。缩略图来自模板的 previewPosterUrl 和可选的 previewPosterSrcset。
- 查单立即发起，正常间隔约 2 秒，从上一次请求结束起计时。请求连续失败时退避至最多 10 秒。等待有独立截止计时器，关闭、换号、重查及卸载会中止旧订单请求。
- 订单恢复记录按账户、模板和订单隔离。在持久保存关联并收到服务端响应后清理回跳参数，保留其他查询参数及片段。关闭已确认成功结果后按订单去重。已有 Checkout Session 的历史返回地址继续可用。
- 已核对图片草稿跨标签页恢复、权益和模板匹配、显式点击、重复点击保护、已有提交键和未知提交恢复。单次生成走零 Credits 的权益占用路径。对已验签、已履约的 Managed Payments 订单，预约校验兼容额外税额。
- 账本读取使用原始 grant 及交易核对函数，余额沿用 /api/me 的可花余额查询。轮询仅查询发放结果。
- ESLint、Vue/TypeScript 项目类型检查、视频及视频测试代码类型检查、Git 空白检查通过。本次没有新增数据库迁移。

## 本次修改文件

| 范围 | 文件 |
| --- | --- |
| 弹框及回跳 | `app/components/billing/PaymentResultModal.vue`、`app/components/billing/PaymentStatus.client.vue`、`app/composables/usePaymentConfirmation.ts`、`app/composables/useTemplatePaymentReturn.ts` |
| 模板生成入口 | `app/components/creation/TemplateGenerator.vue`、`app/components/generator/single-image/SingleImageGenerator.vue`、`app/composables/useTemplateVideo.ts` |
| Checkout 和照片恢复 | `app/composables/useBillingCheckout.ts`、`app/composables/useVideoPhoto.ts`、`app/utils/video-draft.ts`、`server/utils/zBilling/application/create-checkout.ts` |
| 订单和权益 | `server/api/billing/orders/[id].get.ts`、`server/types/api.ts`、`server/services/billing/fulfillment.ts`、`server/services/billing/template-purchase.ts`、`packages/data/src/credits/fulfillment.ts`、`packages/data/src/video/durable.ts` |
| 回归用例 | `tests/site-browser.mjs`、`tests/auth-identity.mjs`、`tests/stripe-payments.test.mjs` |
| 文档 | `docs/API_REFERENCE.md`、`docs/REELBAM_ARCHITECTURE.md`、`docs/VIDEO_ENGINE_V01.md`、`docs/VIDEO_TEMPLATE_GUIDE.md`、`docs/STRIPE_LOCAL_TEST.md`、本记录 |

## 待验收

单元、数据库集成、Worker、浏览器和端到端运行时测试均为 **NOT RUN**。实际 Stripe Checkout、支付与 Webhook 联调、真实视频生成、构建及部署均为 **NOT RUN**。运行时行为和移动端实际观感待手动验收。已有订单快照缺少来源模板的独立充值仍在 Pricing 查看。手动步骤覆盖延迟、确认、资金来源、重复提交、账户切换、照片和历史订单恢复。[支付结果弹框手动验收](../STRIPE_LOCAL_TEST.md#支付结果弹框手动验收)
