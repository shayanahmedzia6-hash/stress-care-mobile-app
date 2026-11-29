export type MlFeatureName =
  | 'BVP_Mean'
  | 'BVP_Std'
  | 'EDA_Mean'
  | 'EDA_Std'
  | 'TEMP_Mean'
  | 'TEMP_Std'
  | 'ACC_Mean'
  | 'ACC_Std'
  | 'ACC_Magnitude_Mean'
  | 'ACC_Magnitude_Std'
  | 'HR_Est_BPM'
  | 'HRV_RMSSD_Est_ms'
  | 'HRV_SDNN_Est_ms';

export type MlWindowQuality = 'OK' | 'PROVISIONAL' | 'INSUFFICIENT';

export type MlSample = {
  ts: number;
  bpm: number;
  gsr: number;
  temp: number;
  ax: number;
  ay: number;
  az: number;
  acc: number;
  ir: number;
  /** Beat-to-beat RR from ESP32 when available (ms). */
  rrMs: number | null;
  motion: string;
};

export type MlFeatureVector = {
  values: number[];
  named: Record<MlFeatureName, number>;
  quality: MlWindowQuality;
  sampleCount: number;
  windowStartMs: number;
  windowEndMs: number;
};

export type MlPrediction = {
  probabilityStress: number;
  label: 0 | 1;
  labelText: 'Non-stress' | 'Stress';
  stressScore: number;
  category: 'LOW' | 'NORMAL' | 'ELEVATED' | 'HIGH';
  quality: MlWindowQuality;
  features: number[];
  namedFeatures: Record<string, number>;
  modelVersion: string;
  windowStartMs: number;
  windowEndMs: number;
  timestamp: number;
};
