import styles from './BrandHeader.module.css';

interface BrandHeaderProps {
  size?: 'small' | 'large';
}

export default function BrandHeader({ size = 'large' }: BrandHeaderProps) {
  return (
    <header className={`${styles.header} ${styles[size]}`}>
      <div className={styles.logoContainer}>
        <img src="/popChoice.icon.svg" alt="" className={styles.logo} />
      </div>

      <span className={styles.wordmark}>PopChoice</span>
    </header>
  );
}
