import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-backend-webgpu';
import { isWebGPUSupported, validateModelMetadata, logError } from '../utils/common.js';

export class DetectionService {
  constructor() {
    this.model = null;
    this.labels = [];
    this.config = null;
  }

  async loadModel(onProgress) {
    try {
      // Advanced: Backend Adaptive
      if (isWebGPUSupported()) {
        try {
          await tf.setBackend('webgpu');
          await tf.ready();
          console.log('✅ TensorFlow.js menggunakan WebGPU backend');
        } catch {
          console.warn('⚠️ WebGPU gagal, fallback ke WebGL');
          await tf.setBackend('webgl');
          await tf.ready();
        }
      } else {
        await tf.setBackend('webgl');
        await tf.ready();
        console.log('✅ TensorFlow.js menggunakan WebGL backend');
      }

      if (onProgress) onProgress(20);

      // Load metadata
      const metaRes = await fetch('/model/metadata.json');
      const metadata = await metaRes.json();

      if (!validateModelMetadata(metadata)) {
        throw new Error('Metadata model tidak valid');
      }

      this.labels = metadata.labels;
      if (onProgress) onProgress(50);

      // Load model
      this.model = await tf.loadLayersModel('/model/model.json', {
        onProgress: (fraction) => {
          if (onProgress) onProgress(50 + Math.round(fraction * 40));
        },
      });

      if (onProgress) onProgress(100);
      console.log('✅ Model berhasil dimuat. Labels:', this.labels);
      return true;
    } catch (error) {
      logError('DetectionService.loadModel', error);
      throw error;
    }
  }

  async predict(imageElement) {
    if (!this.isLoaded()) return null;

    return tf.tidy(() => {
      // Preprocess image
      const tensor = tf.browser
        .fromPixels(imageElement)
        .resizeNearestNeighbor([224, 224])
        .toFloat()
        .div(tf.scalar(127.5))
        .sub(tf.scalar(1))
        .expandDims(0);

      const predictions = this.model.predict(tensor);
      const scores = predictions.dataSync();

      // Find best prediction
      let maxScore = 0;
      let maxIndex = 0;
      for (let i = 0; i < scores.length; i++) {
        if (scores[i] > maxScore) {
          maxScore = scores[i];
          maxIndex = i;
        }
      }

      return {
        className: this.labels[maxIndex],
        score: maxScore,
        isValid: maxScore > 0,
        allScores: Array.from(scores).map((s, i) => ({
          label: this.labels[i],
          score: s,
        })),
      };
    });
  }

  isLoaded() {
    return this.model !== null && this.labels.length > 0;
  }
}
