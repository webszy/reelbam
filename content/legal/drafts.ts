import type { LegalDocument, LegalPolicyKey } from '../../app/utils/legal-policies'
import privacy from './privacy-policy.json'
import terms from './terms-of-service.json'
import payment from './payment-refund-policy.json'

export const drafts = { privacy, terms, payment } satisfies Record<LegalPolicyKey, LegalDocument>
