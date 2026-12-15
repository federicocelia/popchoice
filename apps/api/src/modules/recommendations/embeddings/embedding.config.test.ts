import { describe, expect, it } from 'vitest';

import { getEmbeddingConfig, validateEmbedding } from './embedding.config.js';

const validEnvironment = {
  EMBEDDING_PROVIDER: 'openai',
  EMBEDDING_MODEL: 'text-embedding-3-small',
  EMBEDDING_DIMENSIONS: '1536',
};

describe('embedding configuration', () => {
  describe('provider and model validation', () => {
    it('accepts the configured OpenAI model', () => {
      expect(getEmbeddingConfig(validEnvironment)).toEqual({
        provider: 'openai',
        model: 'text-embedding-3-small',
        dimensions: 1536,
      });
    });

    it('accepts a supported alternative provider', () => {
      expect(
        getEmbeddingConfig({
          EMBEDDING_PROVIDER: 'cohere',
          EMBEDDING_MODEL: 'embed-v4.0',
          EMBEDDING_DIMENSIONS: '1536',
        }),
      ).toEqual({
        provider: 'cohere',
        model: 'embed-v4.0',
        dimensions: 1536,
      });
    });

    it('rejects an unsupported provider', () => {
      expect(() =>
        getEmbeddingConfig({
          ...validEnvironment,
          EMBEDDING_PROVIDER: 'unknown',
        }),
      ).toThrow();
    });

    it('rejects an unsupported model', () => {
      expect(() =>
        getEmbeddingConfig({
          ...validEnvironment,
          EMBEDDING_MODEL: 'unknown-model',
        }),
      ).toThrow('Unsupported embedding model');
    });

    it('rejects a model belonging to another provider', () => {
      expect(() =>
        getEmbeddingConfig({
          ...validEnvironment,
          EMBEDDING_MODEL: 'embed-v4.0',
        }),
      ).toThrow('Unsupported embedding model');
    });

    it('rejects incorrect dimensions', () => {
      expect(() =>
        getEmbeddingConfig({
          ...validEnvironment,
          EMBEDDING_DIMENSIONS: '768',
        }),
      ).toThrow('Embedding dimension mismatch');
    });

    it.each(['0', '-1', '1.5', 'invalid'])(
      'rejects invalid dimension configuration: %s',
      (dimensions) => {
        expect(() =>
          getEmbeddingConfig({
            ...validEnvironment,
            EMBEDDING_DIMENSIONS: dimensions,
          }),
        ).toThrow();
      },
    );

    it('rejects missing configuration', () => {
      expect(() => getEmbeddingConfig({})).toThrow();
    });
  });

  describe('embedding vector validation', () => {
    const config = {
      provider: 'openai' as const,
      model: 'text-embedding-3-small',
      dimensions: 3,
    };

    it('accepts a valid numerical vector', () => {
      expect(validateEmbedding([0.1, -0.2, 0.3], config)).toEqual([0.1, -0.2, 0.3]);
    });

    it('rejects an empty vector', () => {
      expect(() => validateEmbedding([], config)).toThrow('Embedding dimension mismatch');
    });

    it('rejects incorrect vector dimensions', () => {
      expect(() => validateEmbedding([0.1, 0.2], config)).toThrow('Embedding dimension mismatch');
    });

    it('rejects non-array input', () => {
      expect(() => validateEmbedding('invalid', config)).toThrow('Embedding must be an array');
    });

    it.each([NaN, Infinity, -Infinity, '0.5', null])(
      'rejects invalid vector value: %s',
      (value) => {
        expect(() => validateEmbedding([0.1, value, 0.3], config)).toThrow(
          'Embedding contains invalid numerical values',
        );
      },
    );
  });
});
