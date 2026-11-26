import { getTemplateBySlug, isPublishedTemplate } from '~~/shared/templates'

interface FilmDetails {
  id: string
  title: string
  category: string
}

export interface PublishedFilm extends FilmDetails {
  type: 'published'
  cover: string
  still?: string
  preview: string
  duration?: number
  templateHref: string
}

export interface PlaceholderFilm extends FilmDetails {
  type: 'placeholder'
  artwork: 'aperture' | 'fold' | 'horizon' | 'beam' | 'phase' | 'reflection'
  status: 'Coming soon' | 'In production' | 'Template soon'
}

export type ExhibitionFilm = PublishedFilm | PlaceholderFilm

function catalogFilm(slug: string, artwork: PlaceholderFilm['artwork']): ExhibitionFilm {
  const template = getTemplateBySlug(slug)
  if (!template) throw new Error(`Unknown exhibition template: ${slug}`)
  const details = { id: template.slug, title: template.title, category: template.category }
  if (!isPublishedTemplate(template) || !template.featured) {
    return { ...details, type: 'placeholder', artwork, status: 'Coming soon' }
  }
  return {
    ...details,
    type: 'published',
    cover: `/exhibition/${slug}.webp`,
    still: `/exhibition/${slug}-still.webp`,
    preview: template.previewVideoUrl,
    duration: template.previewDurationSeconds,
    templateHref: `/templates/${slug}`,
  }
}

export const exhibitionFilms: readonly ExhibitionFilm[] = [
  catalogFilm('night-walk', 'beam'),
  catalogFilm('soft-portrait', 'aperture'),
  { type: 'placeholder', id: 'silver-fold', title: 'Silver Fold', category: 'Material', artwork: 'fold', status: 'Coming soon' },
  catalogFilm('steam-kitchen', 'reflection'),
  { type: 'placeholder', id: 'afterimage', title: 'Afterimage', category: 'Abstract', artwork: 'aperture', status: 'Coming soon' },
  catalogFilm('product-orbit', 'phase'),
  { type: 'placeholder', id: 'low-tide', title: 'Low Tide', category: 'Landscape', artwork: 'horizon', status: 'Coming soon' },
  catalogFilm('desk-ritual', 'fold'),
  { type: 'placeholder', id: 'light-study', title: 'Light Study', category: 'Studio', artwork: 'beam', status: 'Coming soon' },
  { type: 'placeholder', id: 'moon-phase', title: 'Moon Phase', category: 'Celestial', artwork: 'phase', status: 'Coming soon' },
  { type: 'placeholder', id: 'still-water', title: 'Still Water', category: 'Nature', artwork: 'reflection', status: 'Coming soon' },
  catalogFilm('coastal-haze', 'horizon'),
] as const satisfies readonly ExhibitionFilm[] & { length: 12 }
