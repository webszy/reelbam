import { listPublishedTemplates } from '../../shared/templates'
import { PUBLIC_SITE_ORIGIN, absoluteSiteUrl, templateCanonical } from '../../shared/template-seo'

export default defineEventHandler((event) => {
  const pages = ['/', '/templates', '/pricing'].map(path => absoluteSiteUrl(PUBLIC_SITE_ORIGIN, path))
  const templates = listPublishedTemplates().map(template => templateCanonical(PUBLIC_SITE_ORIGIN, template.slug))
  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + [...pages, ...templates].map(url => `<url><loc>${url}</loc></url>`).join('\n') + '\n</urlset>'
})
