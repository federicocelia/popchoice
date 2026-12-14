import { describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('react-dom/client', () => ({
  createRoot: vi.fn(() => ({
    render: vi.fn(),
  })),
}));

vi.mock('./App.tsx', () => ({
  default: () => <div>Mock App</div>,
}));

describe('Application bootstrap', () => {
  it('mounts the application inside React StrictMode', async () => {
    const rootElement = document.createElement('div');

    rootElement.id = 'root';

    document.body.appendChild(rootElement);

    try {
      await import('./main');

      expect(createRoot).toHaveBeenCalledWith(rootElement);

      const root = vi.mocked(createRoot).mock.results[0]?.value;

      expect(root).toBeDefined();
      expect(root.render).toHaveBeenCalledOnce();

      const renderedElement = root.render.mock.calls[0][0];

      expect(renderedElement.type).toBe(StrictMode);
      expect(renderedElement.props.children).toBeDefined();
    } finally {
      rootElement.remove();
    }
  });
});
