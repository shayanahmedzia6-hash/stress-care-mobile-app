import modelWeights from '../../assets/ml/model_weights.json';
import { LABEL_MAPPING, ML_THRESHOLD } from './featuresConfig';
import { extractFeatures } from './FeatureExtractor';
import { normalizeFeatures } from './Scaler';
import type { MlPrediction, MlSample } from './types';

type DenseLayer = {
  kernel_shape: number[];
  kernel: number[];
  bias: number[];
  activation: 'relu' | 'sigmoid' | string;
};

type ModelWeightsFile = {
  format: string;
  modelVersion: string;
  threshold?: number;
  validatedAgainstTflite?: boolean;
  layers: DenseLayer[];
};

const weights = modelWeights as ModelWeightsFile;

function denseForward(input: number[]): number {
  let h = input.slice();
  for (const layer of weights.layers) {
    const [outDim, inDim] = layer.kernel_shape;
    if (h.length !== inDim) {
      throw new Error(`Layer expects in=${inDim}, got ${h.length}`);
    }
    const next = new Array(outDim).fill(0);
    for (let o = 0; o < outDim; o++) {
      let sum = layer.bias[o] ?? 0;
      const row = o * inDim;
      for (let i = 0; i < inDim; i++) {
        sum += layer.kernel[row + i] * h[i];
      }
      if (layer.activation === 'relu') {
        next[o] = sum > 0 ? sum : 0;
      } else if (layer.activation === 'sigmoid') {
        const x = Math.max(-60, Math.min(60, sum));
        next[o] = 1 / (1 + Math.exp(-x));
      } else {
        next[o] = sum;
      }
    }
    h = next;
  }
  return h[0] ?? 0;
}

function categoryFromScore(score: number): MlPrediction['category'] {
  if (score > 65) return 'HIGH';
  if (score > 40) return 'ELEVATED';
  if (score > 20) return 'NORMAL';
  return 'LOW';
}

class StressInferenceService {
  readonly modelVersion = weights.modelVersion || 'stresscare_binary_60s';
  readonly threshold = weights.threshold ?? ML_THRESHOLD;

  /** Run on a closed 60s sample window. Returns null if features insufficient. */
  predictWindow(samples: MlSample[]): MlPrediction | null {
    const features = extractFeatures(samples);
    if (!features) return null;

    const normalized = normalizeFeatures(features.values);
    const probabilityStress = denseForward(normalized);
    const label: 0 | 1 = probabilityStress >= this.threshold ? 1 : 0;
    const labelText = (LABEL_MAPPING[String(label)] ||
      (label === 1 ? 'Stress' : 'Non-stress')) as MlPrediction['labelText'];

    // Map probability → 0..100 score for existing UI gauges
    const stressScore = Math.round(
      Math.min(100, Math.max(0, probabilityStress * 100))
    );

    return {
      probabilityStress,
      label,
      labelText,
      stressScore,
      category: categoryFromScore(stressScore),
      quality: features.quality,
      features: features.values,
      namedFeatures: features.named,
      modelVersion: this.modelVersion,
      windowStartMs: features.windowStartMs,
      windowEndMs: features.windowEndMs,
      timestamp: Date.now(),
    };
  }
}

export const stressInferenceService = new StressInferenceService();
