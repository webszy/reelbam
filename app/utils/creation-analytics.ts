type CreationEvent = 'template_viewed' | 'image_upload_started' | 'image_upload_succeeded' | 'image_upload_failed'
  | 'generation_requested' | 'generation_result_viewed' | 'video_download_clicked'
  | 'create_again_clicked' | 'my_creations_viewed'

export function trackCreation(event: CreationEvent, template?: string, task?: string, error?: string) {
  if (typeof window === 'undefined') return
  const target = window as Window & { gtag?: (...args: unknown[]) => void }
  target.gtag?.('event', event, { template_slug: template, task_id: task, error_category: error,
    test_mode: true, environment: window.location.hostname,
    page_location: window.location.origin + window.location.pathname })
}
