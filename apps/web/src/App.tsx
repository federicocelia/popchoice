import './App.css';
import { useState } from 'react';

import BrandHeader from './components/BrandHeader/BrandHeader';
import PrimaryButton from './components/PrimaryButton/PrimaryButton';
import TextArea from './components/TextArea/TextArea';
import LoadingState from './components/LoadingState/LoadingState';
import ErrorState from './components/ErrorState/ErrorState';

function App() {
  const [answer, setAnswer] = useState('');
  const [showLoading, setShowLoading] = useState(false);
  const [showError, setShowError] = useState(false);

  return (
    <main
      style={{
        maxWidth: '480px',
        margin: '0 auto',
        padding: '32px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: '32px',
      }}
    >
      <BrandHeader />

      <TextArea
        id="favorite-movie"
        label="What's your favorite movie and why?"
        value={answer}
        onChange={setAnswer}
        placeholder="Tell us about your favorite movie..."
      />

      <PrimaryButton
        onClick={() => {
          setShowLoading(!showLoading);
          setShowError(false);
        }}
      >
        Test Loading
      </PrimaryButton>

      <PrimaryButton
        onClick={() => {
          setShowError(!showError);
          setShowLoading(false);
        }}
      >
        Test Error
      </PrimaryButton>

      {showLoading && <LoadingState message="Finding your movie..." />}

      {showError && (
        <ErrorState message="Something went wrong." onRetry={() => setShowError(false)} />
      )}
    </main>
  );
}

export default App;
