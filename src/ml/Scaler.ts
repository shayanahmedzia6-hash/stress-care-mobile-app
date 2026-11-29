import { FEATURE_ORDER, SCALER_FEATURE_ORDER, SCALER_MEAN, SCALER_SCALE } from './featuresConfig';

/** Apply training-time StandardScaler: (x - mean) / scale */
export function normalizeFeatures(values: number[]): number[] {
  if (values.length !== FEATURE_ORDER.length) {
    throw new Error(`Expected ${FEATURE_ORDER.length} features, got ${values.length}`);
  }
  // Defensive: feature order in scaler must match features.json
  for (let i = 0; i < FEATURE_ORDER.length; i++) {
    if (FEATURE_ORDER[i] !== SCALER_FEATURE_ORDER[i]) {
      throw new Error('features.json and scaler.json feature_order mismatch');
    }
  }

  return values.map((v, i) => {
    const scale = SCALER_SCALE[i];
    if (!Number.isFinite(v) || !Number.isFinite(SCALER_MEAN[i]) || !Number.isFinite(scale) || scale === 0) {
      return 0;
    }
    return (v - SCALER_MEAN[i]) / scale;
  });
}
