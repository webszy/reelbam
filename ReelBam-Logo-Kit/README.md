# ReelBam Logo Kit / v1

Brand: ReelBam • reelbam.app
Slogan: Make it reel.

## Use in Nuxt
Copy the contents of `public/` into your Nuxt project's `public/` directory. Use `/brand/logo-dark-bg.svg` for the current dark homepage and `/brand/logo-light-bg.svg` for light pages. Both have transparent backgrounds. The SVGs are real vector paths (no embedded bitmap and no font dependency). They are approximate vector reconstructions of the approved generated PNG; small differences in curves and gradient shading are expected. For the exact original visual, use the PNGs or the optimized WebP versions. The PNGs preserve original artwork with transparent margins trimmed and detached low-alpha noise removed; the dark-background text is recolored ivory. Source PNG is unchanged.

```vue
<img src="/brand/logo-dark-bg.svg" alt="ReelBam" width="150" height="27" />
```

```ts
useHead({
  link: [
    { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
    { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' }
  ]
})
```

## Folders
- public/brand: SVG horizontal logos, wordmarks, square symbol; WebP horizontal logo variants (960px wide).
- public: favicon.svg, multi-size favicon.ico, apple-touch-icon.png (180px), icon-192.png and icon-512.png.
- png: transparent high-resolution original-derived lockups and wordmarks, square vector-derived symbols, favicon PNG sizes, social avatar.
- monochrome: black, white and orange path-based logos and symbols; useful for one-color placement.
- source: original generated artwork, unchanged.
- preview.jpg: visual reference.

## Suggested colors
- Accent orange: #F86A24
- Ink: #101110
- Ivory: #F7F6F2
These are proposed practical brand tokens, not a previously approved brand palette.

## Usage
- Current homepage: ivory wordmark on dark surfaces. Use dark wordmark for light surfaces.
- Preserve aspect ratio, avoid stretching, leave space around the logo. At small sizes, prefer the standalone symbol. Favicon/app tile uses the ribbon core (without speed trails) for legibility.
- PNG/WebP assets have transparency unless they are the dark favicon/app tile or preview board.
- No trademark clearance or legal originality search has been performed.
