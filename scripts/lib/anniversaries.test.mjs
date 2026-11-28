import assert from 'node:assert/strict'
import { test } from 'vite-plus/test'

import {
  defineAnnualEvent,
  defineBirthday,
  defineDatedEvent,
  defineYearlyAnniversary,
  getCalendarAnniversaries,
  gregorianDate,
  lunarDate,
} from '../../src/anniversaries.ts'

// The site's own list is empty. These cases keep the matching, against a list passed in.
const definitions = [
  defineBirthday({
    birthYear: 1999,
    date: lunarDate(8, 16),
    icon: 'i-lucide-cake-slice',
    id: 'birthday',
  }),
  defineYearlyAnniversary({
    date: gregorianDate(8, 17),
    icon: 'i-lucide-car-front',
    id: 'car',
    initialLabel: '提车日',
    name: '提车',
    startYear: 2025,
  }),
  defineAnnualEvent({
    date: gregorianDate(12, 16),
    icon: 'i-lucide-rotate-ccw',
    id: 'driver-license-points-reset',
    label: '驾驶证清分',
  }),
  defineDatedEvent({
    dateKey: '2028-12-16',
    icon: 'i-lucide-calendar-clock',
    id: 'driver-license-expiry',
    label: '驾驶证有效期截止',
  }),
]

const on = (dateKey) => getCalendarAnniversaries(dateKey, definitions)

test('marks the lunar birthday on its Gregorian date each year', () => {
  assert.deepEqual(on('2024-09-18'), [
    {
      description: '25 岁生日（农历八月十六）',
      icon: 'i-lucide-cake-slice',
      id: 'birthday',
      label: '生日\u200325 岁',
    },
  ])
  assert.deepEqual(on('2025-10-07'), [
    {
      description: '26 岁生日（农历八月十六）',
      icon: 'i-lucide-cake-slice',
      id: 'birthday',
      label: '生日\u200326 岁',
    },
  ])
  assert.equal(on('2025-10-08').length, 0)
})

test('marks the delivery date and following anniversaries', () => {
  assert.deepEqual(on('2025-08-17'), [
    {
      description: '提车日',
      icon: 'i-lucide-car-front',
      id: 'car',
      label: '提车日',
    },
  ])
  assert.deepEqual(on('2026-08-17'), [
    {
      description: '提车 1 周年',
      icon: 'i-lucide-car-front',
      id: 'car',
      label: '提车 1 周年',
    },
  ])
  assert.equal(on('2026-08-18').length, 0)
})

test('marks the annual driver-license reset and its fixed expiry date', () => {
  assert.deepEqual(on('2027-12-16'), [
    {
      description: '驾驶证清分',
      icon: 'i-lucide-rotate-ccw',
      id: 'driver-license-points-reset',
      label: '驾驶证清分',
    },
  ])
  assert.deepEqual(on('2028-12-16'), [
    {
      description: '驾驶证清分',
      icon: 'i-lucide-rotate-ccw',
      id: 'driver-license-points-reset',
      label: '驾驶证清分',
    },
    {
      description: '驾驶证有效期截止',
      icon: 'i-lucide-calendar-clock',
      id: 'driver-license-expiry',
      label: '驾驶证有效期截止',
    },
  ])
  assert.equal(on('2029-12-16').length, 1)
  assert.equal(on('2028-12-17').length, 0)
})
