import { useState } from 'react';

import { describe, expect, it, vi } from 'vitest';

import { render, screen } from '@testing-library/react';

import userEvent from '@testing-library/user-event';

import TextArea from './TextArea';

// Test harness that behaves like a real controlled parent.
function ControlledTextArea({
  initialValue = '',
  disabled = false,
  readOnly = false,
  maxLength,
}: {
  initialValue?: string;
  disabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
}) {
  const [value, setValue] = useState(initialValue);

  return (
    <TextArea
      id="favorite-movie"
      label="What's your favorite movie and why?"
      value={value}
      onChange={setValue}
      disabled={disabled}
      readOnly={readOnly}
      maxLength={maxLength}
    />
  );
}

describe('TextArea - questionnaire input behavior', () => {
  it('associates the textarea with its visible label', () => {
    render(<ControlledTextArea />);

    const textarea = screen.getByRole('textbox', {
      name: /what's your favorite movie and why/i,
    });

    expect(textarea).toBeInTheDocument();

    expect(textarea).toHaveAttribute('id', 'favorite-movie');
  });

  it('updates its controlled value when the user types', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea />);

    const textarea = screen.getByRole('textbox');

    await user.type(textarea, 'Interstellar is my favorite movie');

    expect(textarea).toHaveValue('Interstellar is my favorite movie');
  });

  it('forwards the complete input value to the parent', async () => {
    const user = userEvent.setup();

    const handleChange = vi.fn();

    function TestComponent() {
      const [value, setValue] = useState('');

      const handleInputChange = (newValue: string) => {
        handleChange(newValue);
        setValue(newValue);
      };

      return (
        <TextArea
          id="favorite-movie"
          label="Favorite movie"
          value={value}
          onChange={handleInputChange}
        />
      );
    }

    render(<TestComponent />);

    await user.type(screen.getByRole('textbox'), 'Matrix');

    expect(handleChange).toHaveBeenLastCalledWith('Matrix');

    expect(screen.getByRole('textbox')).toHaveValue('Matrix');
  });

  it('preserves whitespace exactly as entered', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea />);

    const textarea = screen.getByRole('textbox');

    await user.type(textarea, '  Interstellar  ');

    expect(textarea).toHaveValue('  Interstellar  ');
  });

  it('preserves special characters without altering them', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea />);

    const textarea = screen.getByRole('textbox');

    const input = 'Café, 日本語 & cinema!';

    await user.click(textarea);
    await user.paste(input);

    expect(textarea).toHaveValue(input);
  });

  it('treats HTML-like text as plain input', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea />);

    const textarea = screen.getByRole('textbox');

    const input = '<script>alert("test")</script>';

    await user.click(textarea);
    await user.paste(input);

    expect(textarea).toHaveValue(input);

    expect(document.querySelector('script')).not.toBeInTheDocument();
  });

  it('prevents modifications when disabled', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea initialValue="Interstellar" disabled />);

    const textarea = screen.getByRole('textbox');

    expect(textarea).toBeDisabled();

    await user.type(textarea, 'Modified');

    expect(textarea).toHaveValue('Interstellar');
  });

  it('prevents modifications when read-only', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea initialValue="Interstellar" readOnly />);

    const textarea = screen.getByRole('textbox');

    expect(textarea).toHaveAttribute('readonly');

    await user.type(textarea, 'Modified');

    expect(textarea).toHaveValue('Interstellar');
  });

  it('respects the maximum input length', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea maxLength={10} />);

    const textarea = screen.getByRole('textbox');

    await user.type(textarea, '123456789012345');

    expect(textarea).toHaveValue('1234567890');

    expect((textarea as HTMLTextAreaElement).value.length).toBe(10);
  });

  it('allows editing existing answers', async () => {
    const user = userEvent.setup();

    render(<ControlledTextArea initialValue="Interstellar" />);

    const textarea = screen.getByRole('textbox');

    await user.clear(textarea);

    await user.type(textarea, 'Inception');

    expect(textarea).toHaveValue('Inception');
  });

  it('preserves the value when the parent rerenders', () => {
    const handleChange = vi.fn();

    const { rerender } = render(
      <TextArea
        id="favorite-movie"
        label="Favorite movie"
        value="Interstellar"
        onChange={handleChange}
      />,
    );

    rerender(
      <TextArea
        id="favorite-movie"
        label="Favorite movie"
        value="Interstellar"
        onChange={handleChange}
        placeholder="Tell us why"
      />,
    );

    expect(screen.getByRole('textbox')).toHaveValue('Interstellar');
  });

  it('reflects changes supplied by its parent', () => {
    const handleChange = vi.fn();

    const { rerender } = render(
      <TextArea
        id="favorite-movie"
        label="Favorite movie"
        value="Interstellar"
        onChange={handleChange}
      />,
    );

    rerender(
      <TextArea
        id="favorite-movie"
        label="Favorite movie"
        value="Inception"
        onChange={handleChange}
      />,
    );

    expect(screen.getByRole('textbox')).toHaveValue('Inception');
  });
});
