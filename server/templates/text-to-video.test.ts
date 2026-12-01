import assert from 'node:assert/strict'
import test from 'node:test'
import { renderPrivatePrompt } from './private.ts'
import { prepareTextToVideo } from './text-to-video.ts'

test('text-to-video prepare stays closed and does not return a prompt', () => {
  const closed = prepareTextToVideo('night-walk')
  assert.deepEqual(closed, { available: false, reason: 'unknown_template' })
  assert.equal('prompt' in closed, false)
  assert.deepEqual(prepareTextToVideo('lantern-draft'), { available: false, reason: 'unknown_template' })
  assert.deepEqual(prepareTextToVideo('neon-night'), { available: false, reason: 'unknown_template' })
  assert.deepEqual(prepareTextToVideo('not-a-template'), { available: false, reason: 'unknown_template' })
})

test('private prompt rendering stays on the server helper', () => {
  const rendered = renderPrivatePrompt('night-walk', {
    imageAssetId: 'img_photo',
  })
  assert.ok(rendered)
  assert.match(rendered, /Animate the supplied photograph/)
  assert.doesNotMatch(rendered, /img_photo/)
  assert.doesNotMatch(rendered, /\{\{character\}\}/)
  assert.equal(renderPrivatePrompt('lantern-draft', {}), undefined)
})
