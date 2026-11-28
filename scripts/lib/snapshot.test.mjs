import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vite-plus/test'

import { writeSnapshot } from '../../src/data/snapshot.ts'
import { listJsonFiles, readJson } from '../../src/data/store.ts'

// The backup writes the API's export over data/: what is already there stays byte for
// byte, what the API no longer has goes, and what isn't the API's stays.

const snapshot = {
  revision: 1,
  manifest: readJson('manifest.json'),
  places: readJson('places.json'),
  trips: listJsonFiles('trips').map((file) => readJson(file)),
  moments: listJsonFiles('moments').map((file) => readJson(file)),
  routes: readJson('routes.json'),
}

async function copyOfData() {
  const root = await mkdtemp(join(tmpdir(), 'hyoban-snapshot-test-'))

  await cp('data', root, { recursive: true })

  return root
}

test('writing data/ back over itself changes nothing', async () => {
  assert.deepEqual(await writeSnapshot(snapshot, await copyOfData()), [])
})

// The removal case needs two Moments and a trip on disk. A shell without them gets fixtures
// in the temp copy only; they are not records of anyone's life.
const fixtureMoments = [
  {
    uid: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    occurredAt: '2026-01-01T00:00:00+08:00',
    text: 'One.',
  },
  {
    uid: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
    occurredAt: '2026-01-02T00:00:00+08:00',
    text: 'Two.',
  },
]
const fixtureTrip = {
  id: 'fixture-trip',
  title: 'Fixture',
  start: '2026-01-01',
  end: '2026-01-02',
}

function sampleSnapshot() {
  return {
    ...snapshot,
    moments: snapshot.moments.length >= 2 ? snapshot.moments : fixtureMoments,
    trips: snapshot.trips.length >= 1 ? snapshot.trips : [fixtureTrip],
  }
}

test('what the API no longer has is removed, and devices.json is left alone', async () => {
  const root = await copyOfData()
  const sample = sampleSnapshot()
  await writeSnapshot(sample, root)
  const [gone, edited, ...rest] = sample.moments
  const changed = { ...edited, text: `${edited.text}!` }
  const devices = await readFile(join(root, 'devices.json'), 'utf8')
  const goneFile = listJsonFiles('moments', root).find((file) => file.endsWith(`${gone.uid}.json`))
  const editedFile = listJsonFiles('moments', root).find((file) =>
    file.endsWith(`${edited.uid}.json`),
  )

  await writeFile(join(root, 'stray.txt'), 'not a record')

  const written = await writeSnapshot(
    { ...sample, moments: [changed, ...rest], trips: sample.trips.slice(1) },
    root,
  )

  assert.deepEqual(
    written.sort((first, second) => first.localeCompare(second)),
    [editedFile, goneFile, `trips/${sample.trips[0].id}.json`].sort((first, second) =>
      first.localeCompare(second),
    ),
  )
  assert.deepEqual(readJson(editedFile, root), changed)
  assert.equal(await readFile(join(root, 'devices.json'), 'utf8'), devices)
  assert.equal(await readFile(join(root, 'stray.txt'), 'utf8'), 'not a record')
})
