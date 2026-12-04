# ReelBam 开发规范

- One Template, One Page, One Primary Search Intent.
- One Template, One Provider Model.
- Multi-Provider, Multi-Model, Single-Step Generation.

## 代码边界

| 目录 | 开发约定 |
| --- | --- |
| `app/` | Nuxt 页面负责路由、SEO 和组合。展示组件接收公开 props，向上发出用户意图。浏览器只调用同源 ReelBam HTTP 接口。 |
| `shared/` | 放公开页面类型、模板目录、零售价、SEO 和纯函数。进入这里的内容应允许直接交给访客。 |
| `server/` | 校验会话、同源请求、输入和所有权，调用应用服务，按对应 HTTP 协议映射响应。私有模板和 Stripe 验签均在服务端。 |
| `packages/video-contracts` | 根导出供两端使用，`/internal` 提供执行快照和内部合同。 |
| `packages/video-core` | 向下依赖合同与公开零售价，负责 Provider、Model、ProviderModel、Mapper、成本及状态转换。保持框架无关。 |
| `packages/template-core` | 使用合同和 Video Core 校验、解析并编译单步模板。 |
| `packages/data` | 使用 Drizzle、合同、Video Core 和公开作品 DTO，负责 D1 Schema、账本、预算、Outbox、租约和持久恢复。 |
| `workers/video-worker` | 通过包导出调用引擎。处理 Queue、DLQ、Cron、签名输入、供应商请求和私有 R2 转存。 |

生产代码跨 workspace 包使用声明的 `exports`。测试可以直接使用隔离的数据库和 HTTP fixture。将真实交互放在 `creation/TemplateGenerator` 和现有 composables 中。共享生成器只接收展示状态。以所有者和任务 ID 共用一次轮询，组件卸载时取消请求、计时器、监听及 Object URL。账户切换时丢弃旧响应。登录图片和未确认请求分别沿用 IndexedDB 和按账户、模板隔离的恢复键。

## 生成、计费和恢复

- 公开目录加一个稳定 slug。私有定义绑定一个带版本的 ProviderModel、固定参数和输入约束。先复用 Mapper 和组件，模板专属 Prompt 与参数放在私有定义中。
- 新模型根据供应商 Schema 注册能力、带版本的输入输出 Mapper 和独立成本规则。Adapter 负责提交、查询和规范化错误。保留在途快照所引用的版本。模型参数由 Mapper 处理。
- 服务端冻结 Credits、单次售价、币种、模板版本、成本与路由。先按所有者和 `Idempotency-Key` 判定已受理重放。新任务必须确认服务端报价，业务输入冲突返回 409。数据库批次原子地检查预算、占用、素材和 Credits，再写任务、消费和 Outbox。
- 每次实际提交先持久化意图。已有 Request ID 只查询原请求。供应商受理不明时保留成本敞口，人工处理使用 `video:review`、版本、租约、证据和既有 Ledger 返还路径。支付相关修改须覆盖历史订单、重复回调和退款后重放。
- 内部 Mock 只用于本地开发和 fixture。真实推理必须有本次明确授权、测试账户、素材使用权、两端开关及预算。浏览器验收使用离线 HTTP fixture。凭证只放入目标环境 secrets 或忽略的本地文件，私有 Prompt、签名 URL、原图及完整供应商载荷不进入日志或浏览器包。

## 迁移与交付

Schema 的唯一来源是 `packages/data/src/schema`。变更后生成并审查 SQL、snapshot、journal，测试空库和含历史数据的升级。对目标运行 `pnpm db:preflight <local|preview|production>`。本地双 Worker 状态由 `pnpm video:local:init` 初始化。远端迁移、付费推理、部署和发布需各自获得授权。

执行根 `package.json` 中的 lint、三项 typecheck、八组自动化测试、`db:check`、生产构建、Preview 构建和两个 Worker 的 Preview dry-run。浏览器测试需要现有 Playwright 与系统 Chrome，生成相关测试须关闭外部推理。保持上传流大小保护、媒体 HEAD/Range 和所有权验证。随修改同步 API、架构、模板及运维文档，把验收记录与当前规范分开维护。[当前架构](docs/REELBAM_ARCHITECTURE.md) · [API](docs/API_REFERENCE.md) · [引擎与运维](docs/VIDEO_ENGINE_V01.md) · [模板指南](docs/VIDEO_TEMPLATE_GUIDE.md)
