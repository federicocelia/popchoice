import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import PrimaryButton from './PrimaryButton';

describe('PrimaryButton', () => {
  it('renders the provided label', () => {
    render(<PrimaryButton>Let's Go</PrimaryButton>);

    expect(screen.getByRole('button', { name: "Let's Go" })).toBeInTheDocument();
  });

  it('defaults to type button to prevent accidental form submission', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn((event: React.SubmitEvent) => {
      event.preventDefault();
    });

    render(
      <form onSubmit={handleSubmit}>
        <PrimaryButton>Click Me</PrimaryButton>
      </form>,
    );

    const button = screen.getByRole('button');

    expect(button).toHaveAttribute('type', 'button');

    await user.click(button);

    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it('submits a form when explicitly configured as submit', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn((event: React.SubmitEvent) => {
      event.preventDefault();
    });

    render(
      <form onSubmit={handleSubmit}>
        <PrimaryButton type="submit">Submit</PrimaryButton>
      </form>,
    );

    await user.click(screen.getByRole('button'));

    expect(handleSubmit).toHaveBeenCalledOnce();
  });

  it('executes its click handler exactly once per click', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(<PrimaryButton onClick={handleClick}>Let's Go</PrimaryButton>);

    await user.click(screen.getByRole('button'));

    expect(handleClick).toHaveBeenCalledOnce();
  });

  it('prevents mouse interaction when disabled', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <PrimaryButton disabled onClick={handleClick}>
        Let's Go
      </PrimaryButton>,
    );

    const button = screen.getByRole('button');

    expect(button).toBeDisabled();

    await user.click(button);

    expect(handleClick).not.toHaveBeenCalled();
  });

  it('prevents interaction while loading', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <PrimaryButton isLoading onClick={handleClick}>
        Let's Go
      </PrimaryButton>,
    );

    const button = screen.getByRole('button');

    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Loading...');

    await user.click(button);

    expect(handleClick).not.toHaveBeenCalled();
  });

  it('prevents keyboard activation when disabled', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <>
        <PrimaryButton disabled onClick={handleClick}>
          Disabled
        </PrimaryButton>

        <PrimaryButton>Enabled</PrimaryButton>
      </>,
    );

    await user.tab();

    expect(screen.getByRole('button', { name: 'Enabled' })).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(handleClick).not.toHaveBeenCalled();
  });

  it('supports keyboard activation when enabled', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(<PrimaryButton onClick={handleClick}>Activate</PrimaryButton>);

    await user.tab();

    const button = screen.getByRole('button');

    expect(button).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(handleClick).toHaveBeenCalledOnce();
  });

  it('updates correctly when loading state changes', () => {
    const { rerender } = render(<PrimaryButton isLoading={false}>Let's Go</PrimaryButton>);

    const button = screen.getByRole('button');

    expect(button).toBeEnabled();
    expect(button).toHaveTextContent("Let's Go");

    rerender(<PrimaryButton isLoading>Let's Go</PrimaryButton>);

    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Loading...');

    rerender(<PrimaryButton isLoading={false}>Let's Go</PrimaryButton>);

    expect(button).toBeEnabled();
    expect(button).toHaveTextContent("Let's Go");
  });

  it('forwards standard HTML attributes', () => {
    render(
      <PrimaryButton
        id="test-button"
        aria-label="Start recommendation"
        title="Start"
        data-testid="primary-button"
      >
        Let's Go
      </PrimaryButton>,
    );

    const button = screen.getByTestId('primary-button');

    expect(button).toHaveAttribute('id', 'test-button');
    expect(button).toHaveAttribute('aria-label', 'Start recommendation');
    expect(button).toHaveAttribute('title', 'Start');
  });

  it('remains disabled when loading finishes if explicitly disabled', () => {
    const { rerender } = render(
      <PrimaryButton disabled isLoading>
        Let's Go
      </PrimaryButton>,
    );

    const button = screen.getByRole('button');

    expect(button).toBeDisabled();

    rerender(
      <PrimaryButton disabled isLoading={false}>
        Let's Go
      </PrimaryButton>,
    );

    expect(button).toBeDisabled();
  });

  it('correctly exposes loading state to assistive technologies', () => {
    const { rerender } = render(<PrimaryButton isLoading={false}>Let's Go</PrimaryButton>);

    const button = screen.getByRole('button');

    expect(button).toHaveAttribute('aria-busy', 'false');
    expect(button).toBeEnabled();

    rerender(<PrimaryButton isLoading>Let's Go</PrimaryButton>);

    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();

    rerender(<PrimaryButton isLoading={false}>Let's Go</PrimaryButton>);

    expect(button).toHaveAttribute('aria-busy', 'false');
    expect(button).toBeEnabled();
  });
});
