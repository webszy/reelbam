import type { TemplateFaqItem } from './single-image-template'

export const photoPrivacyNotice = {
  text: 'Photos are processed privately to generate your video.',
  faqId: 'faq-uploaded-photos',
} as const

const paymentPolicy = { text: 'Payment & Refund Policy', href: '/refund-policy' }

export const sharedTemplateFaqs: readonly TemplateFaqItem[] = [
  {
    id: photoPrivacyNotice.faqId,
    question: 'What happens to my uploaded photos?',
    answer: 'ReelBam stores your uploaded photo privately to make your video. When you start generation, fal.ai receives the photo and template instructions and may keep temporary files or processing logs. On ReelBam, originals normally become eligible for cleanup after 24 hours, including unused uploads. Running jobs and jobs under review can keep the original longer. Your finished video is saved privately in My Creations with no fixed retention period. Download a copy you want to keep.',
    link: { text: 'Privacy Policy', href: '/privacy' },
  },
  {
    id: 'faq-video-ownership',
    question: 'Who owns the generated videos?',
    answer: 'As between you and ReelBam, you keep any rights you have in your video. Copyright protection and exclusivity are not guaranteed. To share it or use it commercially, you need permission for the material and people shown, and your use must follow the provider’s terms and applicable law.',
    link: { text: 'Terms of Service', href: '/terms' },
  },
  {
    id: 'faq-generation-failure',
    question: 'What happens if video generation fails?',
    answer: 'Check the job in My Creations. Once failure is confirmed, an eligible Generate Once purchase becomes available again. Credits go back to the original grants with their original expiry dates. Previous refunds, revocations or expiry can affect how many Credits you can spend again.',
    link: paymentPolicy,
  },
  {
    id: 'faq-refunds',
    question: 'Can I get a refund?',
    answer: 'You can request a review of a duplicate charge, missing purchase, defective or repeatedly undelivered video, or unused purchase. A failed generation does not automatically trigger a cash refund. Approved refunds normally go back to the original payment method. Your statutory rights still apply.',
    link: paymentPolicy,
  },
]
