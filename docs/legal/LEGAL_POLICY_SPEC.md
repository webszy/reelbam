# ReelBam legal policy baseline

**v1.0 · Draft for review · 2026-12-07.** The three documents have no effective date. Creating a draft does not approve a business rule. Public checkout settings, missing consent evidence and operational contacts require a separate release decision.

| Document | Canonical route | English source of record | Scope |
| --- | --- | --- | --- |
| Privacy Policy | `/privacy` | [privacy-policy.json](../../content/legal/privacy-policy.json) | Account, Uploaded Images, private Creations, providers, analytics, retention and requests |
| Terms of Service | `/terms` | [terms-of-service.json](../../content/legal/terms-of-service.json) | Eligibility, rights, model terms, use rules, complaints, termination and remedies |
| Payment & Refund Policy | `/refund-policy` | [payment-refund-policy.json](../../content/legal/payment-refund-policy.json) | One-time offers, acceptance, delivery, restoration, refund review and consumer rights |

## Confirmed baseline

- **Product Requirement** · Only Store the Results. Use Uploaded Images for the requested generation, necessary safety checks and recovery. Retain finished videos, any supported result thumbnails and necessary business records. The current UI uses template posters. Users may need to upload again. No permanent history, public marketing license or universal provider deletion promise has been approved.
- **Verified** · Separate the local photo draft, private R2 input, fal request history, provider media and private R2 output. An unresolved job can keep an input past its expiry. The application uses fal retention preferences. Target-account coverage and downstream deletion remain subject to verification.
- **Verified** · Generate Once is a template-bound Generation Entitlement. Reserve on booking, consume on successful output settlement, release on confirmed failure if still eligible. Each purchased Credits Pack expires 365 days after payment. Credits restored after failure retain their original grant constraints. A cash refund must have a separate payment record.
- **Verified** · Purchases use the frozen order offer. Newly created Stripe orders use Managed Payments. Discounts are offer-specific. The only general source of current prices is checkout and the product catalog. Live generation is restricted. Test Credits are not a sign-up benefit.
- **Pending Decision** · The suggested seven-day voluntary refund period, exceptions, governing law, controller identity, contact channels, deletion operations, retention commitments and rules for photos of minors await approval. See [decisions and scenarios](LEGAL_PENDING_DECISIONS.md). The drafts mark unresolved details with `TODO before publication`.

## Editing and review

Edit the English version, last-updated date, stable section IDs and paragraphs in the three JSON sources. Plain-text fields render through Vue interpolation. Source-controlled links and provider descriptions are rendered separately. Match significant edits to the [implementation audit](LEGAL_IMPLEMENTATION_AUDIT.md), [dated provider and competitor evidence](LEGAL_RESEARCH.md) and [changelog](LEGAL_CHANGELOG.md). Product rules and code evidence can change independently.

`pnpm dev` serves the drafts on the existing routes. `import.meta.dev` gates the content import at compile time. Production and `build:preview` both serve unpublished notices, use `noindex, nofollow`, and omit the draft prose and internal TODOs from client and Worker artifacts. The sitemap covers published product pages only. Opening a legal link does not record acceptance. The template uploader links to the shared photo FAQ. Its answer and the ownership, failure and refund answers link to the relevant policies. The footer, sign-in and pricing pages also provide policy links.

Before a separately authorized release, approve the open decisions for the launch markets, verify the actual operator/contact, media access, merchant and processor settings, and compare any live policies with the version being replaced. Preserve the approved version and dates, remove resolved placeholders, and make an intentional code change to serve the approved content. Check canonical URLs, effective and revision dates, navigation and the release bundle before deployment.
