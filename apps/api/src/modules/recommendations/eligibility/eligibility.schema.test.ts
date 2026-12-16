import { describe, expect, it } from 'vitest';

import { hardConstraintsSchema } from './eligibility.schema.js';

describe('Hard eligibility constraint validation', () => {
  const valid = {
    release: {
      operator: 'after',
      year: 2015,
      inclusive: false,
    },
    excludedGenres: ['Horror'],
  };

  it('accepts valid constraints', () => {
    expect(hardConstraintsSchema.parse(valid)).toEqual(valid);
  });

  it('accepts unrestricted constraints', () => {
    expect(
      hardConstraintsSchema.parse({
        release: null,
        excludedGenres: [],
      }),
    ).toEqual({
      release: null,
      excludedGenres: [],
    });
  });

  it.each([NaN, Infinity, -Infinity, 2015.5, 1800, 2200])(
    'rejects invalid release year %s',
    (year) => {
      expect(() =>
        hardConstraintsSchema.parse({
          ...valid,
          release: {
            operator: 'after',
            year,
            inclusive: false,
          },
        }),
      ).toThrow();
    },
  );

  it('rejects reversed release ranges', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        release: {
          operator: 'range',
          minYear: 2020,
          maxYear: 1990,
        },
      }),
    ).toThrow();
  });

  it('accepts valid release ranges', () => {
    expect(
      hardConstraintsSchema.parse({
        ...valid,
        release: {
          operator: 'range',
          minYear: 1990,
          maxYear: 2020,
        },
      }),
    ).toBeDefined();
  });

  it('rejects unsupported release operators', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        release: {
          operator: 'approximately',
          year: 2015,
          inclusive: false,
        },
      }),
    ).toThrow();
  });

  it('rejects malformed genre arrays', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        excludedGenres: 'Horror',
      }),
    ).toThrow();
  });

  it('rejects empty genre names', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        excludedGenres: [' '],
      }),
    ).toThrow();
  });

  it('rejects non-string genre values', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        excludedGenres: [123],
      }),
    ).toThrow();
  });

  it('rejects unexpected properties', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        unexpected: true,
      }),
    ).toThrow();
  });

  it('rejects an invalid exact-year constraint', () => {
    expect(() =>
      hardConstraintsSchema.parse({
        ...valid,
        release: {
          operator: 'exact',
          year: 2015,
          inclusive: false,
        },
      }),
    ).toThrow();
  });
});
