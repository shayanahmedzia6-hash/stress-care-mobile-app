import bundledModel from '../../assets/ml/rf_model.json';
import {
  FEATURE_NAMES,
  predictStressProbability,
  type StressCareModel,
} from './StressCare_RF_Mobile';

let activeModel: StressCareModel = bundledModel as StressCareModel;

export function getActiveRfModel(): StressCareModel {
  return activeModel;
}

/** Swap active RF after a successful phone+band install. */
export function setActiveRfModel(model: StressCareModel): void {
  if (
    !model ||
    !Array.isArray(model.featureNames) ||
    model.featureNames.length !== 11 ||
    !model.treeCount ||
    !Array.isArray(model.treeOffsets)
  ) {
    throw new Error('Invalid RF model schema');
  }
  activeModel = model;
}

export function resetActiveRfModelToBundled(): void {
  activeModel = bundledModel as StressCareModel;
}

/** Same walk as zip StressCare_RF_Mobile / ESP32 header. */
export function predictRfStressProbability(x: number[]): number {
  try {
    return predictStressProbability(activeModel, x);
  } catch {
    return NaN;
  }
}

export function validateRfModelJson(raw: unknown): StressCareModel {
  const model = raw as StressCareModel;
  if (!model || typeof model !== 'object') {
    throw new Error('Model JSON is empty');
  }
  if (!Array.isArray(model.featureNames) || model.featureNames.length !== 11) {
    throw new Error('Model must have 11 featureNames');
  }
  if (model.featureNames.join('|') !== FEATURE_NAMES.join('|')) {
    throw new Error('Model featureNames do not match StressCare RF11 order');
  }
  if (!model.treeCount || !Array.isArray(model.treeOffsets)) {
    throw new Error('Model missing treeCount / treeOffsets');
  }
  if (model.treeOffsets.length !== model.treeCount + 1) {
    throw new Error('Incompatible treeOffsets length');
  }
  if (
    !Array.isArray(model.nodeFeatures) ||
    !Array.isArray(model.nodeRights) ||
    !Array.isArray(model.thresholds) ||
    !Array.isArray(model.stressProbabilities)
  ) {
    throw new Error('Model missing node arrays');
  }
  // Smoke one prediction with zeros — throws if structurally broken
  predictStressProbability(model, new Array(11).fill(0));
  return model;
}

export const RF_MODEL_VERSION =
  (bundledModel as StressCareModel).version || 'rf11-wesad-group-split-v2';
export const RF_THRESHOLD = 0.5;
export { FEATURE_NAMES };
