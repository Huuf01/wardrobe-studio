import { describe, expect, it } from 'vitest';
import {
  deltaE2000,
  evaluatePaletteMatch,
  hexToRgb,
  inferUndertone,
  rgbToLab,
} from './cielab';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';

describe('CIELAB color science', () => {
  it('returns 0 distance for identical colors', () => {
    const lab = rgbToLab(hexToRgb('#8A9A7B'));
    expect(deltaE2000(lab, lab)).toBeCloseTo(0, 5);
  });

  it('infers warm vs cool undertones accurately', () => {
    expect(inferUndertone('#C08163')).toBe('warm');
    expect(inferUndertone('#2E5F9E')).toBe('cool');
    expect(inferUndertone('#808080')).toBe('neutral');
  });

  it('classifies Soft Autumn palette matches correctly', () => {
    const softAutumn = presetToColorProfile(
      SEASON_12_PRESETS.find((p) => p.seasonType === 'Soft Autumn')!,
      true,
    );

    const sageMatch = evaluatePaletteMatch(
      [{ hex: '#8B9B7C', name: 'Sage', undertone: 'warm' }],
      softAutumn,
    );
    expect(sageMatch.tier).toBe('great_match');

    const oatmealMatch = evaluatePaletteMatch(
      [{ hex: '#F0EAE0', name: 'Oatmeal', undertone: 'warm' }],
      softAutumn,
    );
    expect(oatmealMatch.tier).toBe('neutral');

    const blackAvoid = evaluatePaletteMatch(
      [{ hex: '#111111', name: 'Black', undertone: 'neutral' }],
      softAutumn,
    );
    expect(blackAvoid.tier).toBe('outside_palette');
  });

  it('returns no_palette when profile is missing', () => {
    const res = evaluatePaletteMatch(
      [{ hex: '#8B9B7C', name: 'Sage', undertone: 'warm' }],
      null,
    );
    expect(res.tier).toBe('no_palette');
  });

  it('includes comprehensive shade-rich palettes with flattering denim/indigo neutrals across all 12 seasons', () => {
    expect(SEASON_12_PRESETS).toHaveLength(12);
    for (const preset of SEASON_12_PRESETS) {
      expect(preset.bestColors.length).toBeGreaterThanOrEqual(16);
      expect(preset.neutrals.length).toBeGreaterThanOrEqual(9);
      expect(preset.avoidColors.length).toBeGreaterThanOrEqual(5);

      // Dark blue wide-leg denim should harmonize as a core neutral / great match for every season
      const profile = presetToColorProfile(preset, true);
      const denimMatch = evaluatePaletteMatch(
        [{ hex: '#253752', name: 'Dark Indigo Denim', undertone: 'cool' }],
        profile,
      );
      expect(['neutral', 'great_match']).toContain(denimMatch.tier);
    }
  });

  it('exempts classic neutral shoes and bags while keeping face-adjacent apparel strict', () => {
    const softSummer = presetToColorProfile(
      SEASON_12_PRESETS.find((p) => p.seasonType === 'Soft Summer')!,
      true,
    );

    // Shoes & bags worn away from the face: classic neutrals always score Neutral
    expect(
      evaluatePaletteMatch(
        [{ hex: '#141414', name: 'Black', undertone: 'neutral' }],
        softSummer,
        'shoes',
      ).tier,
    ).toBe('neutral');
    expect(
      evaluatePaletteMatch(
        [{ hex: '#6B4423', name: 'Cognac Brown', undertone: 'warm' }],
        softSummer,
        'bags',
      ).tier,
    ).toBe('neutral');
    expect(
      evaluatePaletteMatch(
        [{ hex: '#1E2C45', name: 'Navy', undertone: 'cool' }],
        softSummer,
        'shoes',
      ).tier,
    ).toBe('neutral');

    // Face-adjacent apparel stays strict (Optic White remains outside_palette in Soft Summer)
    expect(
      evaluatePaletteMatch(
        [{ hex: '#FFFFFF', name: 'Optic White', undertone: 'neutral' }],
        softSummer,
        'shirts',
      ).tier,
    ).toBe('outside_palette');
  });
});
