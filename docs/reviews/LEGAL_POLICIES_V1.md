# Legal Policies v1.0 · 验收记录

2026-12-07（Asia/Shanghai）。本次交付完成本地草稿和页面，不代表上线批准。未部署、未迁移、未执行真实推理或真实支付。原有 `.dev.vars.example` 修改属于开始工作前的工作区状态。全树 `git diff --check` 只报告该文件末尾原有空行，本次改动的差异检查通过。

## A. 项目审查

Clerk 验证身份，D1 保存账户镜像、订单、权益及任务。原图暂存私有 R2，24 小时是通常到期点，未终结的任务和故障可延迟物理删除。自主清理本机 IndexedDB 依赖后续访问。作品库保存成片、模板和业务记录，使用模板海报，不能自主删除成片。GA4 直接加载，可接收任务标识。新单走 Stripe Managed Payments。购买积分有效期 365 天，一次权益按特定模板预订、成功消费、明确失败释放。Stripe 的积分包退款通知目前跳过回收。见[逐项状态和代码证据](../legal/LEGAL_IMPLEMENTATION_AUDIT.md)。

## B. 竞品及供应商研究

核查 Effect Farm、EffectDrop、Pollo AI、PixVerse、Pika 及 Clerk、Cloudflare、fal.ai、Stripe、Google 的官方资料。43 个外部来源中 42 个可读，Link 支持入口仅返回标题，交易支持与退款权限按 Stripe 的 Managed Payments 文档核验。草稿分别说明原图和成片、肖像和身份识别、供应商完成和本站交付、返积分和退钱。模型目录核对到当前端点 `commercial` 与 `ready`，合同仍有特定端点例外。[来源、核查日期、逐家对照及适用范围](../legal/LEGAL_RESEARCH.md)。

## C. 法律正文

| 版本与状态 | 文件 | 路由 | 章节 |
| --- | --- | --- | ---: |
| 1.0 Draft | [Privacy Policy](../../content/legal/privacy-policy.json) | `/privacy` | 18 |
| 1.0 Draft | [Terms of Service](../../content/legal/terms-of-service.json) | `/terms` | 18 |
| 1.0 Draft | [Payment & Refund Policy](../../content/legal/payment-refund-policy.json) | `/refund-policy` | 14 |

三份修订日期均为 2026-12-07，生效日期未设置。选用结构化 JSON 单一正文，可渲染段落、章节、服务商和相关链接，未引入 Markdown 渲染器或新运行依赖。

## D. 页面与入口

`pnpm dev` 可在上述路由阅读全稿。布局复用站点深色主题、品牌色和字体；桌面 sticky 目录，窄屏使用原生折叠目录。H1、章节 H2、自链接、修订日、版本和交叉链接来自同一套页面。三个正式域名 canonical、各自的标题/描述和 OG 标签均经 HTTP 检查。保留 noindex 并排除 sitemap。全站页脚、Clerk 登录注册、模板上传、单次购买/模板充值及 Pricing 均有相应入口。导航更新未写入同意记录。

## E. 待批准决策

[逐项决策及建议](../legal/LEGAL_PENDING_DECISIONS.md)包含运营主体与注册地、联系方式、首发市场/法律/法院、MoR 与自愿退款、消费者撤回、年龄及儿童照片、模型商用/训练/保留、原图清理、注销和删除、GA4、跨境处理、一次权益有效期、成片与记录保留、赠额、终止及政策变更。建议的 7 天期限、部分使用/已到期不予自愿退款、免费重做和技术缺陷人工补救均待审批。

## F. 实现差距

- **P0** · 确认可识别的运营者及可用申请通道；落实年龄/协议接受、GA4 市场要求、消费者即时履行与依法撤回、Stripe 积分包退款核销。明确复核原图最长保留和删除责任，验证实际环境、供应商合同、肖像权益和账号关闭流程。
- **P1** · 作品及日志/备份保留、模板退出时的已购权益、无法交付作品的工单补救，以及运营巡检。
- **P2** · 自助删作品、独立缩略图和历史版本通知的完善。当前没有对外许诺前两项功能。

## G. 验证结果

| 检查 | 本次结果 |
| --- | --- |
| Lint 和类型 | `pnpm lint`、`typecheck`、`typecheck:video`、`typecheck:video-bindings` 通过。绑定类型生成初次受本机监听权限限制，允许回环后复跑通过。 |
| 7 组现有非浏览器测试 | `test:unit` 180、`test:template` 99、`test:video` 37、`test:data` 169、`test:video-fixture` 2、`test:video-engine` 73、`test:auth` 1。合计 **561 次通过**，各组有重叠。身份套件使用带 Clerk 的本地构建和离线供应商 fixture。另定向执行已有的公开构建产物静态测试 1 项，通过。 |
| 数据库 | `db:check` 通过。`db:preflight local` 只读检查失败，现有 `.wrangler/state/video-local` 缺 `0009_generation_entitlement_booking.sql` 和 `0010_generation_purchase_recovery.sql`。这是持久开发库与仓库的差异。没有修改 Schema 或应用迁移。使用完整迁移的隔离测试库的结果见上一行。 |
| 构建 | `build:local:auth`、`build:preview`、`build` 通过。Web、Video Worker 均以 Preview 配置 `wrangler deploy --dry-run` 通过。最后的默认产物为生产构建。 |
| 草稿隔离 | 同时扫描客户端和服务端 JS、源映射及其他文本。Preview 320 个、生产 304 个文件均未检出各节首段识别串或草稿 TODO。生产 Worker HTTP 返回未发布提示。 |
| 路由/链接/文本 | 对本地 Nuxt 开发服务及生产 Worker 发出 HTTP GET。三路由 200，单一 H1、50 个开发版 H2、唯一 ID 与目录锚点、正文、日期及交叉链接验证通过。另核对 `/`、`/login`、`/pricing`、圣诞模板内的实际链接、sitemap、canonical、OG 及 noindex。检查正文与决策清单的术语、保留范围、权益返还和现金退款措辞。 |
| 验证边界 | 按要求未启动 Chrome/Playwright、未验证断点实际像素及交互体验。HTTP 验收时，既有非法律页面的部分图标远程加载被阻止，法律正文与链接均可读取。本次公开网页抓取未取得线上 ReelBam 政策，未核生产控制台或私有合同。 |

## H. 改动文件及用途

路径相对于仓库根目录。未修改视频引擎、账本、Stripe、认证逻辑或存储清理。

| 文件 | 用途 |
| --- | --- |
| `content/legal/privacy-policy.json`, `content/legal/terms-of-service.json`, `content/legal/payment-refund-policy.json` | 三份完整英文草稿和修订信息。 |
| `content/legal/drafts.ts` | 供开发模式载入并静态校验三份正文。 |
| `app/utils/legal-policies.ts` | 统一文档类型、路径及页面元信息。 |
| `app/components/legal/PageLayout.vue`, `app/components/legal/FooterLinks.vue` | 正文/占位、目录、无障碍锚点、SEO、交叉导航和共用页脚链接。 |
| `app/pages/privacy.vue`, `app/pages/terms.vue`, `app/pages/refund-policy.vue` | 原路由使用共用版式。 |
| `app/layouts/default.vue`, `app/layouts/landing.vue`, `app/pages/preview/single-image-generator.vue` | 深色法律页和各自的页脚入口。 |
| `app/components/auth/LoginPanel.vue`, `app/components/billing/Plans.vue`, `app/components/creation/TemplateGenerator.vue` | 在登录/注册、定价、上传及购买位置提供条款入口。 |
| `docs/legal/LEGAL_POLICY_SPEC.md`, `docs/legal/LEGAL_RESEARCH.md`, `docs/legal/LEGAL_IMPLEMENTATION_AUDIT.md`, `docs/legal/LEGAL_PENDING_DECISIONS.md`, `docs/legal/LEGAL_CHANGELOG.md` | 政策基线、外部来源、仓库审查、建议决策和版本记录。 |
| `README.md`, `docs/REELBAM_ARCHITECTURE.md` | 文档入口和法律路由的当前行为。 |
| `docs/reviews/LEGAL_POLICIES_V1.md` | 交付及验收记录。 |
