/**
 * Owner-scoped local order status for the billing return page.
 *
 * - Authenticated local user only (Clerk session via ensureLocalUser).
 * - Reads fulfillment evidence and spendable balance without writing.
 * - Never contacts the processor; never derives state from URL query values.
 */
import { getAvailableCredits } from '@reelbam/data/credits/spendable'
import { readPurchasedCredits } from '../../../services/billing/fulfillment'
import { and, eq } from 'drizzle-orm'
import type { BillingOrderStatusResponse } from '../../../types/api'
import { runDatabaseOperation } from '../../../database/client'
import { billingOrders } from '../../../database/schema'
import { findTemplatePurchase, generationPurchaseSlug } from '../../../services/billing/template-purchase'
import { ensureLocalUser } from '../../../services/users'
import {
  handleApiEnvelopeError,
  sendApiEnvelopeError,
} from '../../../utils/errors'

const ORDER_ID_PATTERN
  = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default defineEventHandler(
  async (event): Promise<BillingOrderStatusResponse> => {
    setResponseHeader(event, 'cache-control', 'no-store')

    try {
      const localUser = await ensureLocalUser(event)
      const orderId = getRouterParam(event, 'id')

      if (
        typeof orderId !== 'string'
        || !ORDER_ID_PATTERN.test(orderId.trim())
      ) {
        // Same surface as non-owner / missing: do not leak existence details.
        setResponseStatus(event, 404)
        return {
          success: false,
          data: null,
          code: 'ORDER_NOT_FOUND',
        }
      }

      const normalizedId = orderId.trim()

      const order = await runDatabaseOperation(event, async (database) => {
        const rows = await database
          .select({
            id: billingOrders.id,
            status: billingOrders.status,
            provider: billingOrders.provider,
            snapshot: billingOrders.productSnapshot,
            paidAt: billingOrders.paidAt,
            entitlements: billingOrders.entitlementSnapshot,
            fulfilledAt: billingOrders.fulfilledAt,
          })
          .from(billingOrders)
          .where(
            and(
              eq(billingOrders.id, normalizedId),
              eq(billingOrders.userId, localUser.id),
            ),
          )
          .limit(1)
        return rows[0] ?? null
      })

      if (!order) {
        setResponseStatus(event, 404)
        return {
          success: false,
          data: null,
          code: 'ORDER_NOT_FOUND',
        }
      }

      const slug = order.snapshot?.productType === 'single_generation' ? generationPurchaseSlug(order.snapshot) : undefined
      const purchase = order.provider === 'stripe' && slug
        ? await runDatabaseOperation(event, db => findTemplatePurchase(db, localUser.id, slug, order.id)) : null
      const scope = order.snapshot?.productType === 'single_generation' ? order.snapshot.generation : null
      const credits = order.provider === 'stripe' && order.status === 'paid' && order.fulfilledAt && order.paidAt && order.snapshot?.productType === 'credit_pack'
        ? await runDatabaseOperation(event, async (db) => {
          const purchased = await readPurchasedCredits(db, { orderId: order.id, userId: localUser.id,
            entitlementSnapshot: order.entitlements, paidAt: order.paidAt! })
          return purchased === null ? null : { purchased, available: await getAvailableCredits(db, localUser.id, new Date()) }
        }) : null
      return {
        success: true,
        data: {
          orderId: order.id,
          ...(purchase ? { generationState: purchase.state } : {}),
          ...(credits ? { credits } : {}),
          ...(purchase && scope && order.status === 'paid' && order.paidAt && order.fulfilledAt ? { generation: {
            quantity: scope.successfulGenerations, durationSeconds: scope.resolvedParameters?.durationSeconds ?? null,
            taskId: purchase.taskId, compatible: purchase.state === 'available',
          } } : {}),
          status: order.status,
          fulfillment: order.provider === 'creem' ? 'legacy' : order.fulfilledAt ? 'fulfilled' : 'pending',
          productType: order.snapshot?.productType ?? null,
          templateSlug: order.snapshot?.productType === 'single_generation' ? slug ?? null : order.snapshot?.returnTemplateSlug ?? null,
        },
      }
    }
    catch (error) {
      // Map UNAUTHORIZED / infrastructure through the shared envelope helper.
      // Non-owner and missing orders already returned ORDER_NOT_FOUND above.
      if (
        error
        && typeof error === 'object'
        && 'code' in error
        && (error as { code?: unknown }).code === 'UNAUTHORIZED'
      ) {
        return sendApiEnvelopeError(event, 'UNAUTHORIZED')
      }
      return handleApiEnvelopeError(event, error)
    }
  },
)
