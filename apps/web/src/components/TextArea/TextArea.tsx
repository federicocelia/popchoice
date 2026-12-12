import type { ChangeEvent, TextareaHTMLAttributes } from 'react';

import styles from './TextArea.module.css';

interface TextAreaProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'onChange' | 'value'
> {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export default function TextArea({ label, value, onChange, id, ...props }: TextAreaProps) {
  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    onChange(event.target.value);
  };

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>

      <textarea
        {...props}
        id={id}
        value={value}
        onChange={handleChange}
        className={styles.textarea}
      />
    </div>
  );
}
