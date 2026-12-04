import { and, eq, isNull, sql } from 'drizzle-orm'
import { billingOrders, billingPrices, billingProducts, productEntitlements, type OrderProductSnapshot, type SingleGenerationScope } from '@reelbam/data/schema'
import type { Database } from '@reelbam/data/client'
import { generationCatalog } from '@reelbam/video-core/catalog'
import { availableImage } from '@reelbam/data/video/admission'
import { videoAssets } from '@reelbam/data/schema'
import { templatePurchaseQuery, findTemplatePurchase, pendingTopUpQuery, findPendingTopUp } from '../../../services/billing/template-purchase'
import { BILLING_PRODUCTS, catalogCodes, creditPackEntitlement } from '../../../../shared/billing-catalog'
import { getTemplateBySlug, singleGenerationOffer } from '../../../../shared/templates'
import { getPrivateTemplateConfig } from '../../../templates/private'
import type { PurchaseIntent } from '../../../services/billing-checkout'
import { AppError, CheckoutError } from '../../errors'
import { matchesCheckoutEntitlement } from '../domain/credit-ledger'
import { isStripeCheckoutUrl, type StripeProvider } from '../providers/stripe'

function resolvePurchase(intent: PurchaseIntent): { key: keyof typeof BILLING_PRODUCTS, generation?: SingleGenerationScope } {
  if ('productKey' in intent) return { key: intent.productKey }
  const template = getTemplateBySlug(intent.templateSlug)
  const config = getPrivateTemplateConfig(intent.templateSlug)
  const offer = template && singleGenerationOffer(template.pricing)
  if (template?.status !== 'published' || !config || config.templateId !== template.id || !offer
    || offer.amount !== BILLING_PRODUCTS[offer.productKey].amount || offer.currency !== BILLING_PRODUCTS[offer.productKey].currency) throw new CheckoutError('INVALID_PURCHASE')
  const route = generationCatalog({}).models.providerModel(config.providerModelId)
  const parameters = { ...route?.execution?.generationDefaults, ...config.defaultParameters }
  const { durationSeconds, resolution } = parameters
  if (!route || route.modelId !== config.modelId || !durationSeconds || !resolution) throw new AppError('SERVICE_UNAVAILABLE')
  return { key: offer.productKey, generation: {
    successfulGenerations: 1, templateId: template.id, templateVersion: config.templateVersion, modelId: config.modelId,
    providerModelId: config.providerModelId, providerModelRevision: route.revision, generationMode: config.generationMode, normalizedInputs: intent.imageAssetId ? { imageAssetId: intent.imageAssetId } : {}, resolvedParameters: { ...parameters, durationSeconds, resolution },
  } }
}

export async function loadCheckoutCatalog(db: Database, key: keyof typeof BILLING_PRODUCTS) {
  const contract = BILLING_PRODUCTS[key]
  const { productCode, priceCode } = catalogCodes(key)
  const [row] = await db.select({ price: billingPrices, product: billingProducts }).from(billingPrices)
    .innerJoin(billingProducts, eq(billingProducts.id, billingPrices.productId))
    .where(and(eq(billingPrices.provider, 'stripe'), eq(billingPrices.code, `stripe_${priceCode}`))).limit(1)
  const priceId = row?.price.providerPriceId
  if (!row || !contract.enabled || !row.product.active || !row.price.active || !priceId || !/^price_[A-Za-z0-9]+$/.test(priceId)
    || ![key, productCode].includes(row.product.code) || row.product.productKind !== contract.productType || row.price.billingType !== 'one_time'
    || row.price.amount !== contract.amount || row.price.currency !== contract.currency) throw new AppError('SERVICE_UNAVAILABLE')
  const entitlement = contract.productType === 'credit_pack' ? creditPackEntitlement(contract) : null
  if (entitlement) {
    const items = await db.select().from(productEntitlements).where(eq(productEntitlements.productId, row.product.id))
    if (items.length !== 1 || !matchesCheckoutEntitlement(items[0]!, entitlement)) throw new AppError('SERVICE_UNAVAILABLE')
  }
  return { ...row, priceId, entitlements: entitlement ? [entitlement] : [] }
}

export async function initiateCheckout(input: { database: Database, userId: string, intent: PurchaseIntent, idempotencyKey: string, origin: string, provider: StripeProvider }) {
  const { database: db, userId, intent, idempotencyKey, origin, provider } = input
  const where = and(eq(billingOrders.userId, userId), eq(billingOrders.checkoutIdempotencyKey, idempotencyKey))
  const findOrder = async () => (await db.select().from(billingOrders).where(where).limit(1))[0]
  let order = await findOrder()
  if (!order) {
    const { key, generation } = resolvePurchase(intent)
    if ('templateSlug' in intent && intent.imageAssetId) {
      const [owned] = await db.select({ id: videoAssets.id }).from(videoAssets).where(availableImage(userId, intent.imageAssetId, new Date()))
      if (!owned) throw new CheckoutError('INVALID_PURCHASE')
    }
    const item = await loadCheckoutCatalog(db, key)
    const providerProductId = await provider.productForPrice(item.priceId, item.price.amount, item.price.currency)
    const common = { productKey: key, providerProductId, providerPriceId: item.priceId, checkoutOrigin: origin, live: provider.live }
    const snapshot: OrderProductSnapshot = generation ? { ...common, productType: 'single_generation', generation, templateSlug: 'templateSlug' in intent ? intent.templateSlug : undefined } : { ...common, productType: 'credit_pack', ...('productKey' in intent && intent.returnTemplateSlug ? { returnTemplateSlug: intent.returnTemplateSlug } : {}) }
    const now = new Date()
    const newId = crypto.randomUUID()
    // Reuse the primary-key conflict guard if another tab already owns an open purchase.
    const active = 'templateSlug' in intent ? templatePurchaseQuery(userId, intent.templateSlug)
      : intent.returnTemplateSlug ? pendingTopUpQuery(userId, intent.returnTemplateSlug) : null
    const id = active ? sql<string>`coalesce((select id from (${active})), ${newId})` : newId
    await db.insert(billingOrders).values({ id, userId, productId: item.product.id, priceId: item.price.id,
      status: 'pending', amount: item.price.amount, currency: item.price.currency, productNameSnapshot: item.product.name,
      priceCodeSnapshot: item.price.code, entitlementSnapshot: item.entitlements, productSnapshot: snapshot, provider: 'stripe',
      checkoutIdempotencyKey: idempotencyKey, createdAt: now, updatedAt: now }).onConflictDoNothing()
    order = await findOrder()
    if (!order && 'templateSlug' in intent) {
      const current = await findTemplatePurchase(db, userId, intent.templateSlug)
      if (current) return { orderId: current.orderId, checkoutUrl: `/templates/${encodeURIComponent(intent.templateSlug)}?order=${encodeURIComponent(current.orderId)}` }
    }
    if (!order && 'productKey' in intent && intent.returnTemplateSlug) {
      const current = await findPendingTopUp(db, userId, intent.returnTemplateSlug)
      if (current) return { orderId: current.id, checkoutUrl: `/pricing?order=${encodeURIComponent(current.id)}` }
    }
  }
  const snapshot = order?.productSnapshot
  if (!order || order.provider !== 'stripe' || !snapshot?.providerPriceId || !snapshot.checkoutOrigin || snapshot.live !== provider.live
    || ('templateSlug' in intent ? snapshot.productType !== 'single_generation' || snapshot.templateSlug !== intent.templateSlug || snapshot.generation.normalizedInputs.imageAssetId !== intent.imageAssetId
      : snapshot.productType !== 'credit_pack' || snapshot.productKey !== intent.productKey || snapshot.returnTemplateSlug !== intent.returnTemplateSlug)) throw new CheckoutError('IDEMPOTENCY_KEY_REUSED')
  if (order.status === 'paid') return { orderId: order.id, checkoutUrl: `/pricing?order=${encodeURIComponent(order.id)}` }
  if (order.status !== 'pending' || (order.checkoutExpiresAt && order.checkoutExpiresAt.getTime() <= Date.now())) throw new CheckoutError('CHECKOUT_FAILED')
  if (order.providerCheckoutUrl && isStripeCheckoutUrl(order.providerCheckoutUrl)) return { orderId: order.id, checkoutUrl: order.providerCheckoutUrl }
  // Stripe may prune idempotency keys after 24 hours. A lost response cannot be retried indefinitely.
  if (Date.now() - order.createdAt.getTime() >= 23 * 3600000) throw new CheckoutError('CHECKOUT_CREATION_UNKNOWN')
  const orderId = order.id
  const session = await provider.create({ orderId: order.id, userId, productKey: snapshot.productKey, productType: snapshot.productType,
    priceId: snapshot.providerPriceId, amount: order.amount, currency: order.currency, origin: snapshot.checkoutOrigin,
    cancelPath: snapshot.productType === 'single_generation' ? `/templates/${encodeURIComponent(snapshot.templateSlug!)}` : snapshot.returnTemplateSlug ? `/templates/${encodeURIComponent(snapshot.returnTemplateSlug)}` : '/pricing' }).catch(async (error: unknown) => {
    if (error instanceof CheckoutError && error.code === 'CHECKOUT_FAILED') {
      const now = new Date()
      await db.update(billingOrders).set({ status: 'failed', failureCode: 'CHECKOUT_PROVIDER_REJECTED', failedAt: now, updatedAt: now })
        .where(and(eq(billingOrders.id, orderId), eq(billingOrders.status, 'pending'), isNull(billingOrders.providerCheckoutId)))
    }
    throw error
  })
  await db.update(billingOrders).set({ providerCheckoutId: session.id, providerCheckoutUrl: session.url, checkoutExpiresAt: session.expiresAt, updatedAt: new Date() })
    .where(and(eq(billingOrders.id, order.id), eq(billingOrders.status, 'pending'), isNull(billingOrders.providerCheckoutId)))
  const saved = await findOrder()
  if (saved?.status !== 'pending' || saved.providerCheckoutId !== session.id || saved.providerCheckoutUrl !== session.url) throw new CheckoutError('CHECKOUT_IN_PROGRESS')
  return { orderId: order.id, checkoutUrl: session.url }
}
