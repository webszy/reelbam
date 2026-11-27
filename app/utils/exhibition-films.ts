import { listFeaturedTemplates } from '~~/shared/templates'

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
  href: `/templates/${string}`
}

export interface PlaceholderFilm extends FilmDetails {
  type: 'placeholder'
  href: `/demo_templates?template=${string}`
  artwork: 'aperture' | 'fold' | 'horizon' | 'beam' | 'phase' | 'reflection' | 'arch' | 'silk' | 'prism' | 'dunes'
  status: 'Coming soon' | 'In production' | 'Template soon'
}

export type ExhibitionFilm = PublishedFilm | PlaceholderFilm

function placeholder(id: string, title: string, category: string, artwork: PlaceholderFilm['artwork']): PlaceholderFilm {
  return { id, title, category, artwork, type: 'placeholder', status: 'Coming soon', href: `/demo_templates?template=${encodeURIComponent(id)}` }
}

export const exhibitionFilms: readonly ExhibitionFilm[] = [
  ...listFeaturedTemplates().map((template): PublishedFilm => ({
    type: 'published',
    id: template.slug,
    title: template.title,
    category: template.category,
    cover: `/exhibition/${template.slug}.webp`,
    still: `/exhibition/${template.slug}-still.webp`,
    preview: template.previewVideoUrl,
    duration: template.previewDurationSeconds,
    href: `/templates/${template.slug}`,
  })),
  placeholder('soft-portrait', 'Soft Portrait', 'Portrait', 'aperture'),
  placeholder('silver-fold', 'Silver Fold', 'Material', 'fold'),
  placeholder('steam-kitchen', 'Steam Kitchen', 'Food', 'reflection'),
  placeholder('afterimage', 'Afterimage', 'Abstract', 'aperture'),
  placeholder('product-orbit', 'Product Orbit', 'Commerce', 'phase'),
  placeholder('low-tide', 'Low Tide', 'Landscape', 'horizon'),
  placeholder('desk-ritual', 'Desk Ritual', 'Lifestyle', 'fold'),
  placeholder('light-study', 'Light Study', 'Studio', 'beam'),
  placeholder('moon-phase', 'Moon Phase', 'Celestial', 'phase'),
  placeholder('still-water', 'Still Water', 'Nature', 'reflection'),
  placeholder('coastal-haze', 'Coastal Haze', 'Travel', 'horizon'),
  placeholder('stone-arch', 'Stone Arch', 'Architecture', 'arch'),
  placeholder('silk-drift', 'Silk Drift', 'Textile', 'silk'),
  placeholder('cut-glass', 'Cut Glass', 'Studio', 'prism'),
  placeholder('dune-lines', 'Dune Lines', 'Landscape', 'dunes'),
]

export function getDemoFilm(id: unknown): PlaceholderFilm | undefined {
  return exhibitionFilms.find((film): film is PlaceholderFilm =>
    film.type === 'placeholder' && (id === undefined || film.id === id),
  )
}
