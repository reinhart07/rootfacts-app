import { pipeline, env } from '@huggingface/transformers';
import { isWebGPUSupported, logError } from '../utils/common.js';
import { TONE_CONFIG } from '../utils/config.js';

// Cache model in browser
env.useBrowserCache = true;
env.allowLocalModels = false;

const TONE_PROMPTS = {
  normal: (veg) =>
    `Write a short, interesting fun fact about ${veg} in 2-3 sentences. Be informative and clear.`,
  funny: (veg) =>
    `Write a hilarious and witty fun fact about ${veg} in 2-3 sentences. Use humor and be entertaining.`,
  professional: (veg) =>
    `Write a professional and scientific fun fact about ${veg} in 2-3 sentences. Use formal language and cite nutritional or botanical information.`,
  casual: (veg) =>
    `Write a casual and friendly fun fact about ${veg} in 2-3 sentences. Write like you're texting a friend.`,
};

export class RootFactsService {
  constructor() {
    this.generator = null;
    this.isModelLoaded = false;
    this.isGenerating = false;
    this.config = null;
    this.currentBackend = null;
    this.currentTone = TONE_CONFIG.defaultTone;
  }

  async loadModel(onProgress) {
    try {
      // Advanced: Backend Adaptive for Transformers.js
      let device = 'wasm';
      if (isWebGPUSupported()) {
        try {
          device = 'webgpu';
          console.log('✅ Transformers.js akan mencoba WebGPU');
        } catch {
          device = 'wasm';
          console.warn('⚠️ WebGPU tidak tersedia, fallback ke WASM');
        }
      }

      if (onProgress) onProgress(10);

      this.generator = await pipeline(
        'text2text-generation',
        'Xenova/LaMini-Flan-T5-77M',
        {
          dtype: 'q4',
          device,
          progress_callback: (p) => {
            if (p.status === 'progress' && onProgress) {
              onProgress(Math.round(p.progress || 0));
            }
          },
        },
      );

      this.isModelLoaded = true;
      this.currentBackend = device;
      if (onProgress) onProgress(100);
      console.log(`✅ Transformers.js model dimuat via ${device}`);
      return true;
    } catch (error) {
      logError('RootFactsService.loadModel', error);
      // Try fallback to wasm
      if (this.currentBackend !== 'wasm') {
        console.warn('⚠️ Retry dengan WASM backend...');
        try {
          this.generator = await pipeline(
            'text2text-generation',
            'Xenova/LaMini-Flan-T5-77M',
            { dtype: 'q4', device: 'wasm' },
          );
          this.isModelLoaded = true;
          this.currentBackend = 'wasm';
          return true;
        } catch (fallbackError) {
          logError('RootFactsService.loadModel fallback', fallbackError);
          throw fallbackError;
        }
      }
      throw error;
    }
  }

  setTone(tone) {
    if (TONE_CONFIG.availableTones.some((t) => t.value === tone)) {
      this.currentTone = tone;
      console.log(`🎭 Tone diubah ke: ${tone}`);
    }
  }

  async generateFacts(vegetableName) {
    if (!this.isReady() || this.isGenerating) return null;

    this.isGenerating = true;
    try {
      const promptFn = TONE_PROMPTS[this.currentTone] || TONE_PROMPTS.normal;
      const prompt = promptFn(vegetableName);

      const result = await this.generator(prompt, {
        max_new_tokens: 120,
        temperature: 0.7,
        top_p: 0.9,
        do_sample: true,
        repetition_penalty: 1.3,
      });

      const text =
        result?.[0]?.generated_text ||
        result?.[0]?.translation_text ||
        null;

      return text ? text.trim() : null;
    } catch (error) {
      logError('RootFactsService.generateFacts', error);
      return null;
    } finally {
      this.isGenerating = false;
    }
  }

  isReady() {
    return this.generator !== null && this.isModelLoaded;
  }
}
