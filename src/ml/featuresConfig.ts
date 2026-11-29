import featuresJson from '../../assets/ml/features.json';
import scalerJson from '../../assets/ml/scaler.json';
import type { MlFeatureName } from './types';

export const FEATURE_ORDER = featuresJson.feature_order as MlFeatureName[];
export const WINDOW_SECONDS = featuresJson.window_seconds as number;
export const ML_THRESHOLD = featuresJson.threshold as number;
export const ML_INPUT_SHAPE = featuresJson.input_shape as number[];
export const LABEL_MAPPING = featuresJson.label_mapping as Record<string, string>;

export const SCALER_MEAN = scalerJson.mean as number[];
export const SCALER_SCALE = scalerJson.scale as number[];
export const SCALER_FEATURE_ORDER = scalerJson.feature_order as MlFeatureName[];

if (FEATURE_ORDER.length !== 13) {
  throw new Error(`Expected 13 features, got ${FEATURE_ORDER.length}`);
}
if (SCALER_MEAN.length !== FEATURE_ORDER.length || SCALER_SCALE.length !== FEATURE_ORDER.length) {
  throw new Error('scaler.json length mismatch vs features.json');
}
