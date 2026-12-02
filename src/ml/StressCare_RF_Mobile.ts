/** StressCare Random Forest JSON inference for React Native / Expo.
 * Import the generated JSON asset or load an approved downloaded JSON file.
 * The model is NOT trained on-device. Probability is the mean of leaf stress
 * probabilities across all trees, just like sklearn RandomForestClassifier.
 */
export interface StressCareModel {
  version: string;
  featureNames: string[];
  treeCount: number;
  treeOffsets: number[];
  nodeFeatures: number[];
  nodeRights: number[];
  thresholds: number[];
  stressProbabilities: number[];
}

export const FEATURE_NAMES = [
  'EDA_Mean', 'EDA_Std', 'TEMP_Mean', 'TEMP_Std',
  'ACC_Mean', 'ACC_Std', 'ACC_Magnitude_Mean', 'ACC_Magnitude_Std',
  'HR_Est_BPM', 'HRV_RMSSD_Est_ms', 'HRV_SDNN_Est_ms',
] as const;

export function predictStressProbability(model: StressCareModel, features: readonly number[]): number {
  if (features.length !== FEATURE_NAMES.length ||
      features.some(x => !Number.isFinite(x))) {
    throw new Error('Expected exactly 11 finite raw StressCare features');
  }
  if (model.featureNames.join('|') !== FEATURE_NAMES.join('|') ||
      model.treeOffsets.length !== model.treeCount + 1) {
    throw new Error('Incompatible StressCare model schema');
  }
  let total = 0;
  for (let treeIndex = 0; treeIndex < model.treeCount; treeIndex++) {
    const base = model.treeOffsets[treeIndex];
    let index = base;
    while (model.nodeFeatures[index] >= 0) {
      const featureIndex = model.nodeFeatures[index];
      index = features[featureIndex] <= model.thresholds[index]
        ? index + 1
        : base + model.nodeRights[index];
    }
    total += model.stressProbabilities[index];
  }
  return total / model.treeCount;
}

export function predictStress(model: StressCareModel, features: readonly number[]) {
  const probability = predictStressProbability(model, features);
  return { label: probability >= 0.5 ? 'STRESS' as const : 'NON_STRESS' as const,
           stressProbability: probability, modelVersion: model.version };
}
