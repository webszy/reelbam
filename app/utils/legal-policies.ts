export const legalPolicies = {
  privacy: { path: '/privacy', title: 'Privacy Policy', description: 'How ReelBam handles your photos, private videos, account information, payments and site activity.' },
  terms: { path: '/terms', title: 'Terms of Service', description: 'Rules for using ReelBam templates, uploading photos and using the AI videos you generate.' },
  payment: { path: '/refund-policy', title: 'Payment & Refund Policy', description: 'How Generate Once, Credits Packs, generation failures and payment reviews work on ReelBam.' },
} as const

export type LegalPolicyKey = keyof typeof legalPolicies

export interface LegalDocument {
  version: string
  updated: string
  sections: {
    id: string
    heading: string
    paragraphs: string[]
    points?: string[]
    links?: { text: string, href: string }[]
    providers?: { name: string, purpose: string, information: string, policy: string }[]
  }[]
}
