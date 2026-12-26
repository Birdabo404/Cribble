import { describe, expect, it } from 'vitest'
import {
  boardPosition,
  parsePointsPush,
  parseSignalVerified,
  parseVerifiedSignal,
  signalPollMs
} from './signalState'

const VERIFIED = {
  onboarded: true,
  extensionLinked: true,
  firstSignal: { verified: true, points: 40, standing: { rank: 149, totalPlayers: 150 } }
}

describe('parseVerifiedSignal', () => {
  it('reads the server’s points and standing', () => {
    expect(parseVerifiedSignal(VERIFIED)).toEqual({
      points: 40,
      standing: { rank: 149, totalPlayers: 150 }
    })
  })

  it('ignores extensionLinked, which an empty heartbeat sets', () => {
    expect(
      parseVerifiedSignal({
        extensionLinked: true,
        firstSignal: { verified: false, points: 0, standing: null }
      })
    ).toBeNull()
    expect(parseVerifiedSignal({ extensionLinked: true })).toBeNull()
  })

  it('needs points behind the word verified', () => {
    for (const points of [0, -5, NaN, '40', undefined]) {
      expect(parseVerifiedSignal({ firstSignal: { verified: true, points } })).toBeNull()
    }
  })

  it('keeps the points when the standing is missing or malformed', () => {
    expect(
      parseVerifiedSignal({ firstSignal: { verified: true, points: 40, standing: null } })
    ).toEqual({ points: 40, standing: null })
    expect(
      parseVerifiedSignal({
        firstSignal: { verified: true, points: 40, standing: { rank: 0, totalPlayers: 'many' } }
      })
    ).toEqual({ points: 40, standing: { rank: null, totalPlayers: null } })
  })
})

describe('parseSignalVerified', () => {
  it('separates no from unknown', () => {
    expect(parseSignalVerified({ firstSignal: { verified: false } })).toBe(false)
    expect(parseSignalVerified({ firstSignal: null })).toBeNull()
    expect(parseSignalVerified(null)).toBeNull()
  })
})

describe('parsePointsPush', () => {
  it('reads a points push', () => {
    expect(
      parsePointsPush({ type: 'CRIBBLE_POINTS_EARNED', points: 12, domain: 'claude.ai' })
    ).toEqual({ points: 12, domain: 'claude.ai' })
  })

  it('drops the extension’s placeholder domain', () => {
    expect(
      parsePointsPush({ type: 'CRIBBLE_POINTS_EARNED', points: 12, domain: 'unknown' })
    ).toEqual({ points: 12, domain: null })
  })

  it('ignores empty pushes and other messages', () => {
    expect(parsePointsPush({ type: 'CRIBBLE_POINTS_EARNED', points: 0 })).toBeNull()
    expect(parsePointsPush({ type: 'CRIBBLE_POINTS_EARNED' })).toBeNull()
    expect(parsePointsPush({ type: 'CRIBBLE_SYNC_COMPLETE' })).toBeNull()
  })
})

describe('signalPollMs', () => {
  it('asks more often once something was caught', () => {
    expect(signalPollMs(true)).toBeLessThan(signalPollMs(false))
  })
})

describe('boardPosition', () => {
  it('runs from last to first', () => {
    expect(boardPosition({ rank: 150, totalPlayers: 150 })).toBe(0)
    expect(boardPosition({ rank: 1, totalPlayers: 150 })).toBe(1)
    expect(boardPosition({ rank: 1, totalPlayers: 1 })).toBe(1)
  })

  it('draws nothing from numbers that disagree or are missing', () => {
    expect(boardPosition({ rank: 151, totalPlayers: 150 })).toBeNull()
    expect(boardPosition({ rank: null, totalPlayers: 150 })).toBeNull()
    expect(boardPosition(null)).toBeNull()
  })
})
