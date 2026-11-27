import {
  getPublishedTemplateBySlug,
  listPublishedTemplates,
  type PublicTemplate,
} from './templates'

export interface TemplateSample {
  videoUrl: string
  posterUrl: string
  label: string
  description: string
  credit: string
  durationSeconds?: number
  uploadDate?: string
}

export interface TemplateCopyBlock {
  eyebrow: string
  title: string
}

export interface TemplatePage {
  h1: string
  subtitle: string
  badge: string
  chips: readonly string[]
  sampleNote: string
  samples: readonly TemplateSample[]
  problem?: TemplateCopyBlock & { items: readonly { title: string; body: string }[] }
  compare?: TemplateCopyBlock & {
    withoutLabel: string
    withLabel: string
    rows: readonly { without: string; with: string }[]
  }
  howTo: TemplateCopyBlock & {
    steps: readonly { title: string; body: string }[]
    cta: string
  }
  showcase: TemplateCopyBlock & {
    body: string
    beforeLabel: string
    beforeText: string
    afterLabel: string
  }
  about: TemplateCopyBlock & { paragraphs: readonly string[] }
  features: TemplateCopyBlock & { items: readonly { title: string; body: string }[] }
  scenes?: TemplateCopyBlock & {
    cta: string
    items: readonly { title: string; body: string; sample?: TemplateSample }[]
  }
  faq: { title: string; body: string; items: readonly { q: string; a: string }[] }
  relatedSlugs: readonly string[]
  finalCta: { title: string; body: string; cta: string }
}

export interface TemplateView {
  template: PublicTemplate
  page: TemplatePage
  related: PublicTemplate[]
}

function demoSample(template: PublicTemplate): TemplateSample {
  return {
    videoUrl: template.previewVideoUrl,
    posterUrl: template.posterUrl,
    label: `${template.title} preview`,
    description: template.description,
    credit: 'Reelbam demo preview. Not a customer render.',
    durationSeconds: template.previewDurationSeconds,
    uploadDate: template.previewUploadDate,
  }
}

function templatePage(template: PublicTemplate): TemplatePage {
  const sample = demoSample(template)
  const ratio = template.generationOptions.aspectRatio
  const seconds = template.generationOptions.duration
  return {
    h1: `${template.title} AI Video`,
    subtitle: template.description,
    badge: template.category,
    chips: [...template.tags, ratio],
    sampleNote: `This ${template.title} preview is a Reelbam demo clip. The form does not generate it.`,
    samples: [sample],
    problem: {
      eyebrow: 'The catch',
      title: `Getting a ${template.title} shot takes more than pressing record`,
      items: [
        { title: 'The setup is specific', body: template.description },
        { title: 'The frame is easy to miss', body: `${template.title} is built as a ${ratio} clip. A casual landscape take usually crops the subject.` },
        { title: 'One action is enough', body: 'A long performance is hard to trim into the preset length. The template wants a single clear move.' },
      ],
    },
    compare: {
      eyebrow: 'Side by side',
      title: `Filming ${template.title} vs. using the template`,
      withoutLabel: 'Film it yourself',
      withLabel: `With ${template.title}`,
      rows: [
        { without: 'Build the set and the light', with: 'Start from the preset look' },
        { without: 'Direct the subject on camera', with: 'Write the character and the action' },
        { without: `Reframe for ${ratio}`, with: `The frame stays ${ratio}` },
        { without: 'Edit the length afterward', with: `The preset length is ${seconds} seconds` },
      ],
    },
    howTo: {
      eyebrow: 'How it works',
      title: `How to make a ${template.title} video`,
      steps: [
        { title: 'Name the character', body: `Say who or what appears in ${template.title}.` },
        { title: 'Describe the action', body: 'One move is enough. Extra detail is optional.' },
        { title: 'Check the form', body: 'Generation is not open yet. Checking the form does not create a video or use credits.' },
      ],
      cta: 'Back to the form',
    },
    showcase: {
      eyebrow: 'The look',
      title: `Words in, a ${template.title} clip out`,
      body: `${template.description} You describe the subject. The template keeps the setup.`,
      beforeLabel: 'What you write',
      beforeText: `Character: the subject of ${template.title}\nAction: one clear move\nDetails: optional`,
      afterLabel: 'Template preview',
    },
    about: {
      eyebrow: 'About this template',
      title: `What ${template.title} is`,
      paragraphs: [
        `${template.title} is a Reelbam ${template.category.toLowerCase()} template. ${template.description}`,
        'The fields on this page are the only public inputs. The internal prompt and model settings stay on the server, and this version does not call a generator.',
      ],
    },
    features: {
      eyebrow: 'Features',
      title: `What ${template.title} keeps still`,
      items: [
        { title: 'Text fields', body: 'Fill the labeled fields. There is no photo upload and no prompt box.' },
        { title: 'Preset frame', body: `The aspect ratio is ${ratio}.` },
        { title: 'Preset length', body: `The template length is ${seconds} seconds.` },
        { title: 'Closed generation', body: 'The button validates text only. It does not start a render.' },
      ],
    },
    scenes: {
      eyebrow: 'Uses',
      title: `Ways to use ${template.title}`,
      cta: 'Fill the form',
      items: [
        { title: `Lead with ${template.title}`, body: template.description, sample },
        { title: 'Change only the subject', body: `Keep the ${template.category.toLowerCase()} setup and rewrite the character and action.` },
      ],
    },
    faq: {
      title: 'Questions, answered',
      body: 'Generation is closed on this page. This form does not show a per-video credit cost.',
      items: [
        { q: `What is ${template.title}?`, a: `${template.title} is a Reelbam template. ${template.description}` },
        { q: 'Do I upload a photo?', a: 'No. The public inputs are text fields defined for this template.' },
        { q: 'Can I generate a video now?', a: 'No. The button checks the form and stops. It does not create a video or use credits.' },
        { q: 'What frame and length does it use?', a: `${template.title} is preset to ${ratio} and ${seconds} seconds.` },
      ],
    },
    relatedSlugs: [],
    finalCta: {
      title: `Write a ${template.title} clip`,
      body: 'The form checks your text. Video generation is not open, and nothing is charged.',
      cta: 'Go to the form',
    },
  }
}

export function resolveTemplateView(slug: string): TemplateView | undefined {
  const template = getPublishedTemplateBySlug(slug)
  if (!template) return undefined
  const page = templatePage(template)
  const slugs = page.relatedSlugs.length > 0
    ? page.relatedSlugs
    : listPublishedTemplates().filter(item => item.slug !== template.slug).slice(0, 3).map(item => item.slug)
  const related = slugs
    .map(item => getPublishedTemplateBySlug(item))
    .filter((item): item is PublicTemplate => item !== undefined && item.slug !== template.slug)
  return { template, page, related }
}
