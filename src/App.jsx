import { useRef, useEffect, useState, useCallback } from 'react';
import Header from './components/Header';
import CameraSection from './components/CameraSection';
import InfoPanel from './components/InfoPanel';
import { useAppState } from './hooks/useAppState';
import { DetectionService } from './services/DetectionService';
import { CameraService } from './services/CameraService';
import { RootFactsService } from './services/RootFactsService';
import { APP_CONFIG, isValidDetection } from './utils/config';
import { createDelay, logError } from './utils/common';

function App() {
  const { state, actions } = useAppState();
  const detectionCleanupRef = useRef(null);
  const isRunningRef = useRef(false);
  const [currentTone, setCurrentTone] = useState('normal');
  const [copyStatus, setCopyStatus] = useState('');

  // Inisialisasi services saat mount
  useEffect(() => {
    const detector = new DetectionService();
    const camera = new CameraService();
    const generator = new RootFactsService();

    actions.setServices({ detector, camera, generator });

    let cvProgress = 0;
    let genProgress = 0;

    const updateStatus = () => {
      const avg = Math.round((cvProgress + genProgress) / 2);
      actions.setModelStatus(`Memuat Model AI... ${avg}%`);
    };

    const loadAll = async () => {
      try {
        await Promise.all([
          detector.loadModel((p) => {
            cvProgress = p;
            updateStatus();
          }),
          generator.loadModel((p) => {
            genProgress = p;
            updateStatus();
          }),
        ]);
        actions.setModelStatus('Model AI Siap');
      } catch (err) {
        logError('App loadAll', err);
        actions.setModelStatus('Gagal Memuat Model');
        actions.setError('Gagal memuat model AI. Refresh halaman untuk coba lagi.');
      }
    };

    loadAll();

    return () => {
      if (detectionCleanupRef.current) {
        detectionCleanupRef.current();
      }
    };
  }, []);

  // Detection loop
  const startDetectionLoop = useCallback(
    async (detector, camera, generator) => {
      isRunningRef.current = true;
      const { detectionConfidenceThreshold, analyzingDelay, factsGenerationDelay, detectionRetryInterval } = APP_CONFIG;

      const loop = async () => {
        if (!isRunningRef.current) return;

        if (!camera.isReady()) {
          await createDelay(detectionRetryInterval);
          if (isRunningRef.current) loop();
          return;
        }

        try {
          const result = await detector.predict(camera.video);

          if (result && result.score * 100 >= detectionConfidenceThreshold) {
            actions.setAppState('analyzing');
            actions.setDetectionResult(result);
            await createDelay(analyzingDelay);

            if (!isRunningRef.current) return;

            actions.setAppState('result');
            actions.setFunFactData(null);

            await createDelay(100); // beri waktu UI render loading

            if (!isRunningRef.current) return;

            const fact = await generator.generateFacts(result.className);
            actions.setFunFactData(fact || 'error');

            await createDelay(factsGenerationDelay);

            if (!isRunningRef.current) return;

            actions.setAppState('idle');
            actions.setDetectionResult(null);
            actions.setFunFactData(null);
          }
        } catch (err) {
          logError('Detection loop', err);
        }

        await createDelay(detectionRetryInterval);
        if (isRunningRef.current) loop();
      };

      loop();

      return () => {
        isRunningRef.current = false;
      };
    },
    [actions],
  );

  // Toggle kamera
  const handleToggleCamera = useCallback(async () => {
    const { detector, camera, generator } = state.services;
    if (!detector || !camera || !generator) return;

    if (state.isRunning) {
      // Stop
      isRunningRef.current = false;
      if (detectionCleanupRef.current) {
        detectionCleanupRef.current();
        detectionCleanupRef.current = null;
      }
      camera.stopCamera();
      actions.setRunning(false);
      actions.resetResults();
    } else {
      // Start
      try {
        await camera.startCamera();
        actions.setRunning(true);
        actions.resetResults();
        const cleanup = await startDetectionLoop(detector, camera, generator);
        detectionCleanupRef.current = cleanup;
      } catch (err) {
        logError('handleToggleCamera', err);
        actions.setError(err.message);
        actions.setRunning(false);
      }
    }
  }, [state.isRunning, state.services, actions, startDetectionLoop]);

  // Tone change
  const handleToneChange = useCallback(
    (tone) => {
      setCurrentTone(tone);
      if (state.services.generator) {
        state.services.generator.setTone(tone);
      }
    },
    [state.services.generator],
  );

  // Copy to clipboard
  const handleCopyFact = useCallback(async () => {
    if (!state.funFactData || state.funFactData === 'error') return;
    try {
      await navigator.clipboard.writeText(state.funFactData);
      setCopyStatus('Tersalin!');
      setTimeout(() => setCopyStatus(''), 2000);
    } catch {
      setCopyStatus('Gagal menyalin');
    }
  }, [state.funFactData]);

  return (
    <div className="app-container">
      <Header modelStatus={state.modelStatus} />

      <main className="main-content">
        <CameraSection
          isRunning={state.isRunning}
          onToggleCamera={handleToggleCamera}
          onToneChange={handleToneChange}
          services={state.services}
          modelStatus={state.modelStatus}
          error={state.error}
          currentTone={currentTone}
        />

        <InfoPanel
          appState={state.appState}
          detectionResult={state.detectionResult}
          funFactData={state.funFactData}
          error={state.error}
          onCopyFact={handleCopyFact}
          copyStatus={copyStatus}
        />
      </main>

      <footer className="footer">
        <p>Powered by TensorFlow.js &amp; Transformers.js</p>
      </footer>

      {state.error && (
        <div
          style={{
            position: 'fixed',
            bottom: '1rem',
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: '380px',
            padding: '0.875rem 1rem',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 'var(--radius-md)',
            color: '#991b1b',
            fontSize: '0.8125rem',
            boxShadow: 'var(--shadow-lg)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            zIndex: 1000,
          }}
        >
          <strong>Error:</strong> {state.error}
          <button
            onClick={() => actions.setError(null)}
            style={{
              marginLeft: 'auto',
              background: 'transparent',
              border: 'none',
              fontSize: '1.25rem',
              cursor: 'pointer',
              color: '#991b1b',
              padding: 0,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
