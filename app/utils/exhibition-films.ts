import { getPublishedTemplateBySlug } from '~~/shared/templates'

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

function published(slug: string, exhibitionCover?: string): PublishedFilm {
  const template = getPublishedTemplateBySlug(slug)
  if (!template) throw new Error(`Exhibition template must be published: ${slug}`)
  return {
    type: 'published',
    id: slug,
    title: template.title,
    category: template.category,
    cover: exhibitionCover ? `/exhibition/${exhibitionCover}.webp` : template.posterUrl,
    still: exhibitionCover ? `/exhibition/${exhibitionCover}-still.webp` : undefined,
    preview: template.previewVideoUrl,
    duration: template.previewDurationSeconds,
    templateHref: `/templates/${slug}`,
  }
}

export const exhibitionFilms: readonly ExhibitionFilm[] = [
  published('night-walk', 'night-walk'),
  published('soft-portrait', 'soft-portrait'),
  { type: 'placeholder', id: 'silver-fold', title: 'Silver Fold', category: 'Material', artwork: 'fold', status: 'Coming soon' },
  published('steam-kitchen', 'steam-kitchen'),
  { type: 'placeholder', id: 'afterimage', title: 'Afterimage', category: 'Abstract', artwork: 'aperture', status: 'Coming soon' },
  published('product-orbit', 'product-orbit'),
  { type: 'placeholder', id: 'low-tide', title: 'Low Tide', category: 'Landscape', artwork: 'horizon', status: 'Coming soon' },
  published('desk-ritual', 'desk-ritual'),
  { type: 'placeholder', id: 'light-study', title: 'Light Study', category: 'Studio', artwork: 'beam', status: 'Coming soon' },
  { type: 'placeholder', id: 'moon-phase', title: 'Moon Phase', category: 'Celestial', artwork: 'phase', status: 'Coming soon' },
  { type: 'placeholder', id: 'still-water', title: 'Still Water', category: 'Nature', artwork: 'reflection', status: 'Coming soon' },
  published('coastal-haze', 'coastal-haze'),
] as const satisfies readonly ExhibitionFilm[] & { length: 12 }
