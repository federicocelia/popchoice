import { describe, expect, it } from 'vitest';

import { sanitizePlainText } from './sanitize.js';

describe('sanitizePlainText', () => {
  describe('Legitimate user input', () => {
    it('preserves ordinary movie answers', () => {
      const input = 'Interstellar is my favorite movie';

      expect(sanitizePlainText(input)).toBe(input);
    });

    it('preserves punctuation and apostrophes', () => {
      const input = "I love Nolan's movies!";

      expect(sanitizePlainText(input)).toBe(input);
    });

    it('preserves Unicode characters', () => {
      const input = 'Amélie, 日本語, español';

      expect(sanitizePlainText(input)).toBe(input);
    });

    it('preserves meaningful spaces between words', () => {
      const input = 'I love science fiction movies';

      expect(sanitizePlainText(input)).toBe(input);
    });

    it('removes leading and trailing whitespace', () => {
      expect(sanitizePlainText('   Interstellar   ')).toBe('Interstellar');
    });

    it('handles empty input', () => {
      expect(sanitizePlainText('')).toBe('');
    });

    it('handles whitespace-only input', () => {
      expect(sanitizePlainText('   ')).toBe('');
    });
  });

  describe('HTML element removal', () => {
    it('removes formatting tags but preserves movie titles', () => {
      expect(sanitizePlainText('<strong>Interstellar</strong>')).toBe('Interstellar');
    });

    it('removes nested HTML elements', () => {
      expect(sanitizePlainText('<div><strong>Great</strong> movie</div>')).toBe('Great movie');
    });

    it('removes HTML attributes', () => {
      const result = sanitizePlainText('<p class="movie" id="123">Inception</p>');

      expect(result).toBe('Inception');
    });

    it('removes event-handler attributes', () => {
      const result = sanitizePlainText('<div onclick="alert(1)">Movie</div>');

      expect(result).toBe('Movie');
      expect(result).not.toContain('onclick');
    });

    it('removes anchor elements and their attributes', () => {
      const result = sanitizePlainText('<a href="https://example.com">Movie</a>');

      expect(result).toBe('Movie');
      expect(result).not.toContain('href');
    });

    it('removes empty HTML elements', () => {
      expect(sanitizePlainText('<div></div>')).toBe('');
    });

    it('removes HTML comments', () => {
      expect(sanitizePlainText('Movie<!-- hidden comment -->')).toBe('Movie');
    });
  });

  describe('Executable content removal', () => {
    it('removes script elements and their contents', () => {
      const result = sanitizePlainText('<script>alert(1)</script>Movie');

      expect(result).toBe('Movie');
    });

    it('removes scripts between legitimate text', () => {
      const result = sanitizePlainText('Before<script>alert(1)</script>After');

      expect(result).toBe('BeforeAfter');
    });

    it('removes style elements and their contents', () => {
      const result = sanitizePlainText('<style>body { color: red; }</style>Movie');

      expect(result).toBe('Movie');
    });

    it('removes textarea elements and their contents', () => {
      const result = sanitizePlainText('<textarea>Hidden content</textarea>Movie');

      expect(result).toBe('Movie');
    });

    it('removes option elements and their contents', () => {
      const result = sanitizePlainText('<option>Hidden content</option>Movie');

      expect(result).toBe('Movie');
    });
  });

  describe('HTML injection protection', () => {
    it('removes image elements with event handlers', () => {
      const result = sanitizePlainText('<img src="invalid" onerror="alert(1)">Movie');

      expect(result).toBe('Movie');
      expect(result).not.toContain('onerror');
    });

    it('removes JavaScript URL attributes', () => {
      const result = sanitizePlainText('<a href="javascript:alert(1)">Movie</a>');

      expect(result).toBe('Movie');
      expect(result).not.toContain('javascript:');
    });

    it('removes SVG elements and event handlers', () => {
      const result = sanitizePlainText('<svg onload="alert(1)"></svg>Movie');

      expect(result).toBe('Movie');
      expect(result).not.toContain('onload');
    });

    it('removes executable elements mixed with formatting', () => {
      const result = sanitizePlainText('<script>alert(1)</script><b>Movie</b>');

      expect(result).toBe('Movie');
    });

    it.each([
      '<script>alert(1)</script>Movie',
      '<div onclick="alert(1)">Movie</div>',
      '<img src="invalid" onerror="alert(1)">Movie',
      '<svg onload="alert(1)"></svg>Movie',
      '<a href="javascript:alert(1)">Movie</a>',
    ])('never preserves raw HTML markup from %s', (input) => {
      const result = sanitizePlainText(input);

      expect(result).not.toContain('<');
      expect(result).not.toContain('>');
    });
  });

  describe('HTML entity protection', () => {
    it('preserves encoded ampersands', () => {
      const result = sanitizePlainText('Tom &amp; Jerry');

      expect(result).toBe('Tom &amp; Jerry');
    });

    it('does not decode encoded script markup into raw HTML', () => {
      const result = sanitizePlainText('&lt;script&gt;alert(1)&lt;/script&gt;');

      expect(result).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');

      expect(result).not.toContain('<');
      expect(result).not.toContain('>');
    });

    it('does not produce raw angle brackets from encoded HTML', () => {
      const inputs = ['&lt;div&gt;Movie&lt;/div&gt;', '&#60;script&#62;alert(1)&#60;/script&#62;'];

      for (const input of inputs) {
        const result = sanitizePlainText(input);

        expect(result).not.toContain('<');
        expect(result).not.toContain('>');
      }
    });
  });

  describe('Combined questionnaire inputs', () => {
    it('preserves legitimate answers while removing formatting', () => {
      const result = sanitizePlainText('I love <strong>Inception</strong> because it is amazing.');

      expect(result).toBe('I love Inception because it is amazing.');
    });

    it('removes script content and surrounding whitespace', () => {
      const result = sanitizePlainText('  <script>alert(1)</script><b>Interstellar</b>  ');

      expect(result).toBe('Interstellar');
    });

    it('returns an empty string when input contains only a script', () => {
      const result = sanitizePlainText('<script>alert(1)</script>');

      expect(result).toBe('');
    });
  });
});
