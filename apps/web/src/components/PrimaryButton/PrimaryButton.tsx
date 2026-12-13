import type { ButtonHTMLAttributes, ReactNode } from 'react';

import styles from './PrimaryButton.module.css';

interface PrimaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  isLoading?: boolean;
}

export default function PrimaryButton({
  children,
  isLoading = false,
  disabled,
  type = 'button',
  ...props
}: PrimaryButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={styles.button}
      disabled={disabled || isLoading}
      aria-busy={isLoading}
    >
      {isLoading ? 'Loading...' : children}
    </button>
  );
}
