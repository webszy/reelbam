# Phase 8.4 · 首次真实 fal 视频与原任务恢复验收

2026-12-04 · 本机 Dev · **VIDEO_GENERATION_E2E_PASSED**

## 原始任务

| 项目 | 实测值 |
| --- | --- |
| 模板与模型 | `christmas-snow-effect`，fal Kling 2.5 Turbo Standard |
| 输入 | Base64，`img_2fa599a2-d8de-4d36-98b1-58f5ef0d1717`，768 × 512 JPEG，14,421 字节 |
| ReelBam Task | `gen_2512447a-ea21-4728-8968-95424aca3984` |
| Attempt | `att_83b79874-c19a-4c39-a7ab-da5acd05487d` |
| Provider Request | `01a24165-7a27-7e02-ba5a-0444a7a8a889` |
| 原 Result 查询端点 | `https://queue.fal.run/fal-ai/kling-video/requests/01a24165-7a27-7e02-ba5a-0444a7a8a889`。成片来源为 `v3b.fal.media`，临时媒体 URL 仅在私有恢复记录中使用。 |
| 原请求推理耗时 | fal 返回 103.689 秒。 |
| 原 Submit / 本阶段新增 Submit | 1 / **0** |
| 成本与账本 | 原预计成本 210,000 micro USD，实际账单 `unknown`。原 `consume` 已完成，数量 0，返还记录 0。恢复前后成本行 ID 和消费操作一致。 |

## 长度差异与恢复

首次推理已进入供应商 `COMPLETED`。原下载器将 fal `file_size` 与 HTTP `Content-Length` 做相等校验，在读取正文前报 `output_length_mismatch`。原代码还在缺失 HTTP 长度时将供应商值用作流长度，并在恢复已写对象时用供应商值检查 R2 HEAD。

| 长度证据 | 字节 |
| --- | ---: |
| fal Result `file_size` | 2,331,209 |
| HTTP `Content-Length` | 2,344,811 |
| 流实际读取 | 2,344,811 |
| 本地私有 R2 HEAD、D1 Asset、浏览器完整下载 | 2,344,811 |

确认两端 `ENABLE_REAL_VIDEO_GENERATION=false`，使用 `video:review inspect` 取得版本 16、`accepted` Attempt 与转存检查点。以原请求号、版本和首次 MP4 的 SHA-256 为证据执行 `video:review recover`。状态依次为 `needs_review → storing → succeeded`，终态版本 18。Worker 对长度差异记录 `video_provider_size_mismatch`，用 MP4 结构、实际字节数及 SHA-256 验证输出，再条件写入 R2、原子登记资产并关联任务。完全相同的恢复命令在终态再次执行，保留 1 条恢复审计、1 项任务、1 个 Attempt 和 1 个输出资产。完成后私有 Attempt 清除了临时媒体描述符。

| 持久化证据 | 值 |
| --- | --- |
| Output Asset | `asset_gen_2512447a-ea21-4728-8968-95424aca3984_att_83b79874-c19a-4c39-a7ab-da5acd05487d` |
| R2 Key | `private/development/generations/gen_2512447a-ea21-4728-8968-95424aca3984/attempts/att_83b79874-c19a-4c39-a7ab-da5acd05487d/outputs/remote/output.mp4` |
| 对象校验 | `video/mp4`，`private, no-store`。R2 SHA-256、D1、首次验证文件及作品库下载均为 `ee035162636e6cd65d6f34033340e04ccc7d1ac08eabddc65d6fa0cad536e389`。资产所有者与原任务一致。 |
| 本地 R2 清点 | 1 张原图、1 个最终 MP4，临时输出对象 0 个。 |

## My Creations 与画面

用原开发访客会话在 Chrome 158.0.8127.108 打开 `/my-creations`，页面显示 AI Christmas Snow Effect 和 Completed。浏览器仅允许本机 GET/HEAD。实测点击播放、暂停、拖至 2.5 秒、继续播放，进度超过 2.7 秒。浏览器原生媒体请求返回 206。显式字节请求返回 `Content-Range: bytes 2000-2099/2344811` 和 100 字节。页面刷新及整个 3001 双 Worker 进程重启后，重复通过同组检查。

通过页面 Download video 下载附件 `reelbam-christmas-snow-effect-2512447a-ea2.mp4`，离线逐帧解码确认 H.264、1176 × 784、24 fps、121 帧、5.041667 秒。原片画面中镜头推向雪地小屋，前景有雪点与金色光带，屋顶和山脊保持稳定。播放地址为同源 `/api/video/assets/{Output Asset ID}`。无会话读取返回 401，另一独立访客访问任务、播放和下载返回 404，作品列表不可见该作品。

## 验证与范围

| 根脚本 | 通过次数 |
| --- | ---: |
| `test:unit` | 187 |
| `test:video` | 37 |
| `test:template` | 99 |
| `test:data` | 167 |
| `test:video-engine` | 73 |
| `test:video-fixture` | 2 |
| `test:creation-browser` | 9 |
| `test:video-browser` | 3 |
| 合计 | **577** |

八组测试失败、跳过和取消均为 0。回归覆盖尺寸误报、缺失尺寸、解码正文、空或截断文件、超限、非法 MP4、暂存失败清理、R2 已写但 D1 登记中断、恢复重放、关闭推理开关后的原请求查询、Credits 幂等以及私有媒体访问。`lint`、三项 typecheck、`db:check`、本地 D1 preflight、生产与 Preview 构建、两个 Worker 的 Preview dry-run 均通过。真实生成开关在验收结束时均为关闭。请求级实际账单仍待供应商凭据。
