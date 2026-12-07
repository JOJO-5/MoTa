import { describe, it, expect, beforeEach } from 'vitest'
import { evaluate, getContext } from './expr.js'
import { dispatch, State, createInitialState } from '../state/store.js'

describe('expression evaluator', () => {
  beforeEach(() => {
    dispatch({ type: 'LOAD_STATE', state: createInitialState('MT0', 6, 6) })
    dispatch({ type: 'SET_HERO', hero: { hp: 100, atk: 20, def: 10, mdef: 5 } })
  })

  it('evaluates literals', () => {
    expect(evaluate('42')).toBe(42)
    expect(evaluate('3.14')).toBe(3.14)
    expect(evaluate('"hello"')).toBe('hello')
    expect(evaluate('true')).toBe(true)
    expect(evaluate('false')).toBe(false)
  })

  it('evaluates arithmetic', () => {
    expect(evaluate('2 + 3')).toBe(5)
    expect(evaluate('10 - 4')).toBe(6)
    expect(evaluate('3 * 4')).toBe(12)
    expect(evaluate('10 / 3')).toBe(3)
    expect(evaluate('10 % 3')).toBe(1)
  })

  it('evaluates comparisons', () => {
    expect(evaluate('5 > 3')).toBe(true)
    expect(evaluate('5 < 3')).toBe(false)
    expect(evaluate('5 == 5')).toBe(true)
    expect(evaluate('5 != 3')).toBe(true)
  })

  it('evaluates logical', () => {
    expect(evaluate('true && false')).toBe(false)
    expect(evaluate('true || false')).toBe(true)
    expect(evaluate('!false')).toBe(true)
  })

  it('reads hero attributes', () => {
    expect(evaluate('hp')).toBe(100)
    expect(evaluate('atk')).toBe(20)
    expect(evaluate('def')).toBe(10)
    expect(evaluate('mdef')).toBe(5)
  })

  it('reads flags and values', () => {
    dispatch({ type: 'SET_FLAG', name: 'hasYellowKey', value: true })
    expect(evaluate('hasYellowKey')).toBe(true)
    dispatch({ type: 'SET_VALUE', name: 'coins', value: 50 })
    expect(evaluate('coins')).toBe(50)
  })

  it('reads digit-prefixed stage flags without rewriting quoted values', () => {
    dispatch({ type: 'SET_FLAG', name: '20F打开', value: 1 })
    expect(evaluate('(flag:20F打开===1)')).toBe(true)
    expect(evaluate('flag:20F打开===0')).toBe(false)
    expect(evaluate('"flag:20F打开"')).toBe('flag:20F打开')
  })

  it('evaluates complex conditions', () => {
    dispatch({ type: 'SET_HERO', hero: { atk: 50 } })
    expect(evaluate('atk > 30')).toBe(true)
    expect(evaluate('hp > 50 && atk > 30')).toBe(true)
  })

  it('handles division by zero', () => {
    expect(evaluate('10 / 0')).toBe(0)
  })

  it('handles string concatenation', () => {
    expect(evaluate('"hello" + " world"')).toBe('hello world')
    expect(evaluate('"value: " + 123')).toBe('value: 123')
  })

  it('handles member expression', () => {
    expect(evaluate('hero.hp')).toBe(100)
    expect(evaluate('hero.atk')).toBe(20)
    expect(evaluate('hero.mdef')).toBe(5)
  })

  it('supports legacy core.status.hard conditions', () => {
    expect(evaluate("core.status.hard == 'Premium'")).toBe(true)
    expect(evaluate('flag:hard<=2')).toBe(false)
    dispatch({ type: 'SET_FLAG', name: 'hard', value: 2 })
    expect(evaluate("core.status.hard == 'Basic'")).toBe(true)
    expect(evaluate("core.status.hard == 'Premium'")).toBe(false)
  })

  it('accepts strict equality syntax used by legacy auto events', () => {
    expect(evaluate('flag:hard===2')).toBe(false)
    dispatch({ type: 'SET_FLAG', name: 'hard', value: 2 })
    expect(evaluate('flag:hard===2')).toBe(true)
  })

  it('uses the real key counts for key-recycling shop eligibility', () => {
    dispatch({ type: 'SET_HERO', hero: { keys: { yellowKey: 2, blueKey: 0, redKey: 1 } } })
    // A stale legacy item must not stand in for an absent key.
    dispatch({ type: 'SET_VALUE', name: 'item:greenKey', value: 4 })
    expect(evaluate('item:yellowKey')).toBe(2)
    expect(evaluate('item:yellowKey>=1')).toBe(true)
    expect(evaluate('item:blueKey>=1')).toBe(false)
    expect(evaluate('item:redKey>=1')).toBe(true)
    expect(evaluate('item:greenKey>=1')).toBe(false)
    expect(evaluate("core.hasItem('yellowKey')")).toBe(true)
    expect(evaluate("core.hasItem('greenKey')")).toBe(false)

    dispatch({ type: 'USE_KEY', keyType: 'redKey' })
    expect(evaluate('item:redKey>=1')).toBe(false)
  })

  it('recognizes exact tool counts and does not grant stale, absent or invalid tools', () => {
    const save = createInitialState('MT0', 6, 6)
    dispatch({
      type: 'LOAD_STATE',
      state: {
        ...save,
        hero: { ...save.hero, items: ['book', 'bomb', 'pickaxe'] },
        values: { 'item:bomb': 3, 'item:pickaxe': 0, 'item:invalidTool': Infinity },
      },
    })
    expect(evaluate('item:book')).toBe(1)
    expect(evaluate('item:bomb')).toBe(3)
    expect(evaluate('item:bomb>=2')).toBe(true)
    expect(evaluate('item:pickaxe>=1')).toBe(false)
    expect(evaluate("core.hasItem('pickaxe')")).toBe(false)
    expect(evaluate('item:unknown==0')).toBe(true)
    expect(evaluate('item:invalidTool>=1')).toBe(false)
    expect(evaluate("core.hasItem('constructor')")).toBe(false)
  })

  it('supports legacy equipment checks used by the upgrade chain', () => {
    dispatch({ type: 'SET_HERO', hero: { equipment: { weapon: 'sword1' } } })
    expect(evaluate("core.hasEquip('sword1')")).toBe(true)
    expect(evaluate("core.hasEquip('shield1')")).toBe(false)

    dispatch({ type: 'SET_VALUE', name: 'item:shield1', value: 1 })
    expect(evaluate("core.hasEquip('shield1')")).toBe(true)
  })
})
