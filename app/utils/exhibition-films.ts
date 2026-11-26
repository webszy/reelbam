export interface ExhibitionFilm {
  id: string
  title: string
  category: string
  cover: string
  still?: string
  preview: string
  duration: number
  templateHref?: string
}

// The exhibition has its own running order. A work can stand alone or share a
// creation destination with other works. Media paths do not determine links.
export const exhibitionFilms: readonly ExhibitionFilm[] = [
  {
    id: 'night-walk', title: 'Night Walk', category: 'Cinematic', duration: 6.04,
    cover: '/exhibition/night-walk.webp', still: '/exhibition/night-walk-still.webp',
    preview: '/assets/templates/night-walk/preview.mp4', templateHref: '/templates/night-walk',
  },
  {
    id: 'soft-portrait', title: 'Soft Portrait', category: 'Portrait', duration: 6.04,
    cover: '/exhibition/soft-portrait.webp', still: '/exhibition/soft-portrait-still.webp',
    preview: '/assets/templates/soft-portrait/preview.mp4', templateHref: '/templates/soft-portrait',
  },
  {
    id: 'steam-kitchen', title: 'Steam Kitchen', category: 'Food', duration: 6.04,
    cover: '/exhibition/steam-kitchen.webp', still: '/exhibition/steam-kitchen-still.webp',
    preview: '/assets/templates/steam-kitchen/preview.mp4', templateHref: '/templates/steam-kitchen',
  },
  {
    id: 'product-orbit', title: 'Product Orbit', category: 'Commerce', duration: 6.04,
    cover: '/exhibition/product-orbit.webp', still: '/exhibition/product-orbit-still.webp',
    preview: '/assets/templates/product-orbit/preview.mp4', templateHref: '/templates/product-orbit',
  },
  {
    id: 'desk-ritual', title: 'Desk Ritual', category: 'Lifestyle', duration: 6.04,
    cover: '/exhibition/desk-ritual.webp', still: '/exhibition/desk-ritual-still.webp',
    preview: '/assets/templates/desk-ritual/preview.mp4', templateHref: '/templates/desk-ritual',
  },
  {
    id: 'coastal-haze', title: 'Coastal Haze', category: 'Travel', duration: 6.04,
    cover: '/exhibition/coastal-haze.webp', still: '/exhibition/coastal-haze-still.webp',
    preview: '/assets/templates/coastal-haze/preview.mp4', templateHref: '/templates/coastal-haze',
  },
]
