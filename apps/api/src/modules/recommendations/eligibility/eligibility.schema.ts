import { z } from 'zod';

const yearSchema = z.number().int().min(1888).max(2100);

const boundarySchema = z
  .object({
    operator: z.enum(['before', 'after']),
    year: yearSchema,
    inclusive: z.boolean(),
  })
  .strict();

const exactSchema = z
  .object({
    operator: z.literal('exact'),
    year: yearSchema,
    inclusive: z.literal(true),
  })
  .strict();

const rangeSchema = z
  .object({
    operator: z.literal('range'),
    minYear: yearSchema,
    maxYear: yearSchema,
  })
  .strict()
  .refine((value) => value.minYear <= value.maxYear, {
    message: 'Invalid release year range',
  });

export const releaseConstraintSchema = z.union([boundarySchema, exactSchema, rangeSchema]);

export const hardConstraintsSchema = z
  .object({
    release: releaseConstraintSchema.nullable(),

    excludedGenres: z.array(z.string().trim().min(1).max(100)),
  })
  .strict();
