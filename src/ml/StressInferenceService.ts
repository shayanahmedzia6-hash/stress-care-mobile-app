import { ML_THRESHOLD } from './featuresConfig';
import { extractFeatures } from './FeatureExtractor';
import {
  getActiveRfModel,
  predictRfStressProbability,
  RF_MODEL_VERSION,
  RF_THRESHOLD,
} from './RfPredictor';
import type { MlPrediction, MlSample } from './types';

function categoryFromScore(score: number): MlPrediction['category'] {
  if (score > 65) return 'HIGH';
  if (score > 40) return 'ELEVATED';
  if (score > 20) return 'NORMAL';
  return 'LOW';
}

/**
 * Phone-side Random Forest (same trees as ESP32 StressCare_RF_Model.h).
 * Runs independently of band RF for dual-compare.
 */
class StressInferenceService {
  get modelVersion() {
    return getActiveRfModel().version || RF_MODEL_VERSION;
  }
  readonly threshold = RF_THRESHOLD ?? ML_THRESHOLD ?? 0.5;

  /** Run on a closed 60s sample window. Returns null if features insufficient. */
  predictWindow(samples: MlSample[]): MlPrediction | null {
    const features = extractFeatures(samples);
    if (!features) return null;

    // ESP32 RF order (11 raw features) — same as sketch_jan9a.ino
    const rf11 = [
      features.named.EDA_Mean,
      features.named.EDA_Std,
      features.named.TEMP_Mean,
      features.named.TEMP_Std,
      features.named.ACC_Mean,
      features.named.ACC_Std,
      features.named.ACC_Magnitude_Mean,
      features.named.ACC_Magnitude_Std,
      features.named.HR_Est_BPM,
      features.named.HRV_RMSSD_Est_ms,
      features.named.HRV_SDNN_Est_ms,
    ];

    const probabilityStress = predictRfStressProbability(rf11);
    if (!Number.isFinite(probabilityStress)) return null;

    const label: 0 | 1 = probabilityStress >= this.threshold ? 1 : 0;
    const labelText = (label === 1 ? 'Stress' : 'Non-stress') as MlPrediction['labelText'];
    const stressScore = Math.round(Math.min(100, Math.max(0, probabilityStress * 100)));

    return {
      probabilityStress,
      label,
      labelText,
      stressScore,
      category: categoryFromScore(stressScore),
      quality: features.quality,
      features: rf11,
      namedFeatures: {
        EDA_Mean: rf11[0],
        EDA_Std: rf11[1],
        TEMP_Mean: rf11[2],
        TEMP_Std: rf11[3],
        ACC_Mean: rf11[4],
        ACC_Std: rf11[5],
        ACC_Magnitude_Mean: rf11[6],
        ACC_Magnitude_Std: rf11[7],
        HR_Est_BPM: rf11[8],
        HRV_RMSSD: rf11[9],
        HRV_SDNN: rf11[10],
      },
      modelVersion: this.modelVersion,
      windowStartMs: features.windowStartMs,
      windowEndMs: features.windowEndMs,
      timestamp: Date.now(),
    };
  }
}

export const stressInferenceService = new StressInferenceService();
