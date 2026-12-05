import { test } from 'node:test'
import assert from 'node:assert/strict'

import { EGO_MARKER, findProfile, parseMarkerOutput } from '../lib/ego.mjs'

test('parseMarkerOutput 只取最后一条标记 JSON', () => {
  const stdout = [
    'some ego notice',
    `${EGO_MARKER}{"ok":true,"value":1}`,
    'page log',
    `${EGO_MARKER}{"ok":true,"value":2}`,
  ].join('\n')
  assert.deepEqual(parseMarkerOutput(stdout), { ok: true, value: 2 })
  assert.equal(parseMarkerOutput('no marker'), null)
  assert.equal(parseMarkerOutput(`${EGO_MARKER}not-json`), null)
})

test('findProfile 支持 id 与 name', () => {
  const profiles = [{ id: 'Profile 2', name: 'donghu' }, { id: 'Profile 3', name: 'dsh-social' }]
  assert.equal(findProfile(profiles, 'Profile 3').name, 'dsh-social')
  assert.equal(findProfile(profiles, 'dsh-social').id, 'Profile 3')
  assert.equal(findProfile(profiles, 'missing'), null)
  assert.equal(findProfile(profiles, ''), null)
})
