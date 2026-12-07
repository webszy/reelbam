# Legal research for version 1.0

核查日期为 **2026-12-07（Asia/Shanghai）**。下列 43 个官方地址经匿名 HTTP GET 复核。42 个返回可读正文或模型目录数据。Link 支持入口返回 HTTP 200，但静态响应只有页面标题；其职责与权限以 Stripe 的 Managed Payments 文档为依据。竞品栏记录各平台的公开表述，后台实现未经验证。

## 五家平台的对照

| 平台与原始来源 | 原图、作品、肖像、授权 | 收费、失败、退款与终止 | ReelBam 的取舍 |
| --- | --- | --- | --- |
| Effect Farm · [Privacy](https://effectfarm.com/privacy) · [Terms](https://effectfarm.com/terms) · [Refund](https://effectfarm.com/refund-policy) · [AUP](https://effectfarm.com/acceptable-use) | 原图 7 天内删除，成片留到用户删除或提出请求。声明不用上传训练。上传者保留权利，服务许可有限。禁止未成年人出镜，要求本人或取得明确授权。 | 一次购买、积分不过期。失败返积分，交付后 7 天内可免费重做一次，购买后 14 天内可申请退未用积分，包括部分用过的包。可因违规封禁。 | 采用失败、已交付和现金请求三个独立场景。其免费重做、访客钱包、保留期限、禁拍规则和部分包退款不适用作本站现状。 |
| EffectDrop · [Privacy](https://effectdrop.com/privacy-policy) · [Terms](https://effectdrop.com/terms-of-service) · [Refund](https://effectdrop.com/refund-policy) | 声明成功或失败后清原图，人工复核最长 7 天，成片留到删除请求。区分脸部照片和人脸特征模板。声明不用照片或视频训练。禁止未成年人、名人和公众人物的照片。 | 结果不明人工核实，明确失败退积分。未用包 7 天内可退，包积分不过期，重复付款及法定权利另列。列出举报、停权、申诉联系信息。 | 采用不明任务回查和有权投诉的结构。本站没有该 7 天清图上限、邮件下载链接或同样的自愿退款政策。 |
| Pollo AI · [Privacy](https://pollo.ai/privacy-policy) · [Terms](https://pollo.ai/terms-and-conditions) · [Refund](https://pollo.ai/refund-policy) | iOS 照片段落称渲染后短期删除，并区分 Apple 登录生物识别和图像处理。条款保留用户权利，同时授权改进、推广及公开区再利用。材料不足以给每种模型的输入和成片指定统一期限。 | 自愿退款限订阅积分，购买后 3 天、用量有门槛，加购积分排除。退款请求提供账号和订单，禁止无权使用肖像或违规内容。 | 采用最少查单资料和肖像授权说明。本站没有公开创作区或推广授权，未采用订阅、退款手续费或加购不退规则。 |
| PixVerse · [Privacy](https://pixverse.ai/en/privacy-policy) · [Terms](https://pixverse.ai/en/terms-of-service) · [Paid Service](https://pixverse.ai/en/terms-of-paid-service) · [Community Guidelines](https://pixverse.ai/en/community-guidelines) | 隐私按目的和法律需要保留，未核实统一的原图或视频日数。付费自研模型、第三方模型及平台创意素材有不同商用规则。隐私页另称临时提取的面部数据在完成处理后删除。条款允许按其条件以汇总、匿名方式改进和训练。 | 日赠、月度和购买积分规则各异，购买积分不过期，无现金兑换。列出付费服务、消费者例外、投诉、内容处理和停权规则。 | 采用按积分来源、模型和素材逐项判断。本站无自研模型训练权、无限期购买积分或订阅产品。 |
| Pika · [Privacy](https://pika.art/privacy-policy) · [Terms](https://pika.art/terms-of-service) · [AUP](https://pika.art/acceptable-use-policy) | 普通记录按用途保留。AI Self 的脸部扫描和语音另有专门条款。一般条款允许部分匿名或汇总内容用于模型开发，商用范围受计划及第三方模型限制。 | 预付积分通常自购买起 365 天到期。区分账号因违约终止和其他终止，后者对未用预付积分有独立退款申请规则。AUP 覆盖 NCII、欺骗、儿童安全和保护机制。 | 采用不同终止原因及权利救济的区分。本站不提供 AI Self、声音克隆、公共社区或训练授权。其特殊数据期限不适用。 |

ReelBam 的作品保留天数、免费重做次数、自愿现金退款标准和账号关闭后的余额处理均不能由竞品多数决定。上述来源也没有为每个平台的每个模型提供独立训练、商用和下游删除保证。调研中无法确认的事项在这里保持未知。

## fal.ai 和当前模型

| 依据 | 查明的范围以及本站应处理的事项 |
| --- | --- |
| [Terms §§2, 4, 6](https://fal.ai/legal/terms-of-service) · [API Services §2](https://fal.ai/legal/api-services) · [AUP §§1–9](https://fal.ai/legal/acceptable-use-policy) | API 集成方须落实终端用户成年条件（Terms §2 要求 18 岁或所在地法定成年年龄，AUP §8 另单列禁止未满 18 岁使用，草稿同时满足两项）、有约束力的用户协议及禁用规则，保护上游 API。AUP 涵盖侵犯肖像、儿童性虐待、NCII、欺诈、敏感个人信息和生物识别数据。需核对真实人像场景及必要同意。仅在 Footer 放链接不能证明接受或年龄。 |
| [Privacy](https://fal.ai/legal/privacy-policy) · [DPA](https://fal.ai/legal/data-processing-addendum) · [API Services §2.3–2.5](https://fal.ai/legal/api-services) | 第三方 API 模型可接收客户内容。fal 对客户内容训练的限制扩展到受覆盖的第三方 API，排除标记为 Pending Enterprise Ready 或提前另行通知的端点。该条款也将排除端点划出 fal 的信息安全及 DPA 等义务范围。主协议对匿名或汇总 Usage Data 的使用有独立约定。确认实际账户签约文本、例外通知及分包链。 |
| [模型页](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video) · [模型 API 说明](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/standard/image-to-video/api) · [精确端点目录查询](https://api.fal.ai/v1/models?endpoint_id=fal-ai%2Fkling-video%2Fv2.5-turbo%2Fstandard%2Fimage-to-video&expand=enterprise_status) | 模型页标明 Commercial use。目录经匿名只读 GET 成功读取，返回同一 endpoint、`metadata.license_type = commercial`、`enterprise_status = ready`。这是该端点当天的公开证据。未取得另行签署的账户合同或单独 Kling 权利转让书。无推理请求。素材、配乐、模板及人物仍各自需要足够权利。 |
| [Retention / Zero Data Retention](https://fal.ai/docs/documentation/model-apis/media-expiration) · [File ACL](https://fal.ai/docs/documentation/model-apis/file-access-controls) · [Delete request payloads](https://fal.ai/docs/platform-apis/v1/models/requests/payloads) | 请求历史默认 90 天，本站对生成提交显式关闭该历史载荷存储。CDN 文件另有生命周期偏好。默认凭 URL 可读，可设置 ACL。模型部署方的日志与持久化另受其控制。ZDR 需确认端点、账户与覆盖范围。已完成请求可按 ID 清载荷及输出 CDN 文件，输入 CDN 文件另行处理。ReelBam 当前没有调用此删除 API。 |

## 身份、托管、分析和交易

| 来源 | 对本产品的意义 |
| --- | --- |
| Clerk [Privacy](https://clerk.com/legal/privacy) · [DPA](https://clerk.com/legal/dpa) | 区分 Clerk 自身业务和受应用委托处理的认证数据。申请 ReelBam 业务数据的访问或删除需由本站处理。实际登录因子及 UserButton 可见操作需要目标实例核验。 |
| Cloudflare [Privacy](https://www.cloudflare.com/privacypolicy/) · [Customer DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) | 边缘网络会收到连接数据，客户内容托管受客户协议约束。列明 Workers、R2、D1 和 Queues 各自的数据，目标环境的地区、日志、备份、公开访问配置须单独核实。 |
| Google [Privacy](https://policies.google.com/privacy) · UK ICO [storage and access exceptions](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/) | 浏览器会直接请求 GA4。英国统计用途例外有范围、告知和免费便捷反对机制等条件，不能由关闭广告个性化推出豁免。按目标市场复核同意、拒绝及撤回路径。 |
| Stripe [Privacy](https://stripe.com/privacy)· [Restricted Businesses](https://stripe.com/legal/restricted-businesses) · [Website Checklist](https://docs.stripe.com/get-started/checklist/website) | 根据实际国家、数字内容及预付权益核验业务资格和限制。展示可用联系渠道、交付、退款、价格和币种。成人内容、侵权及冒用不能单靠付款风控处理。商户上线资格未核实。 |
| Stripe [Managed Payments](https://docs.stripe.com/payments/managed-payments/how-it-works) · [Link transaction support](https://support.link.com/topics/sold-through-link) · [Refunds](https://docs.stripe.com/refunds) · [Disputes](https://docs.stripe.com/disputes/how-disputes-work) | 新订单通过 Merchant of Record。Link 处理交易支持，产品交付仍需 ReelBam 处理。Stripe 在某些情形可于原交易后 60 天内退款，联系商户后 48 小时无回应也可能处理。默认偏好和具体买家条款需核对。上述时间均不是本站的自愿退款承诺。需要接收商户主动或 Stripe 发起的退款并对账。 |
| EU [withdrawal rights](https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm) · UK [online selling and downloads](https://www.gov.uk/online-and-distance-selling-for-businesses/online-selling) | 远程交易可能有 14 日撤回权。数字内容即时供给与服务履行的条件不同。按 Generate Once、已履行生成、预付 Credits 分别审查交易定性、明确同意、知悉后果、持久载体确认和缺陷救济。购买按钮、支付回跳或积分发放均不足以单独证明放弃法定权利。 |

未访问任何生产控制台、私人合同、顾客订单或被保护的作品。各供应商实际账户设置与目标市场的最终法律判断列入[发布决策](LEGAL_PENDING_DECISIONS.md)。
