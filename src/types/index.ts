export type MainTab =
  | 'DASHBOARD'
  | 'MONITORING'
  | 'ANALYTICS'
  | 'INTERVENTIONS'
  | 'PROFILE';

export type AppPhase = 'onboarding' | 'auth' | 'profile_complete' | 'main';

export type ActiveOverlay =
  | 'NONE'
  | 'BLE_PAIRING'
  | 'CALIBRATION'
  | 'GUIDED_BREATHING'
  | 'AUDIO_PLAYER'
  | 'PSS_QUESTIONNAIRE'
  | 'MIGRAINE_DETAIL'
  | 'NOTIFICATIONS'
  | 'FEEDBACK'
  | 'AUTH'
  | 'ONBOARDING'
  | 'MODEL_UPDATE';

export type StressCategory = 'LOW' | 'NORMAL' | 'ELEVATED' | 'HIGH';

export interface LiveVitals {
  heartRate: number;
  hrvRmssd: number;
  gsrMicrosiemens: number;
  skinTempCelsius: number;
  accelMagnitude: number;
  stressScore: number;
  stressCategory: StressCategory;
  batteryPercent: number;
  isBandConnected: boolean;
  deviceName: string;
  motionLevel: string;
}

export interface HistoryPoint {
  time: string;
  stress: number;
  hr: number;
  hrv: number;
  gsr: number;
  temp: number;
}

/** Rolling live samples for sparkline / oscilloscope charts */
export interface WaveformBuffers {
  heartRate: number[];
  gsr: number[];
  temp: number[];
  accel: number[];
  stress: number[];
}

export interface StoredSession {
  id: number;
  label: string;
  startTime: number;
  durationSeconds: number;
  avgStress: number;
  avgHeartRate: number;
  avgGsr: number;
  avgTemp: number;
}

export interface CalibrationStep {
  title: string;
  description: string;
  isCompleted: boolean;
  isInProgress: boolean;
  value: string;
}

export type BreathingPhaseType = 'INHALE' | 'HOLD_IN' | 'EXHALE' | 'HOLD_OUT';

export interface BreathingPhaseConfig {
  type: BreathingPhaseType;
  label: string;
  seconds: number;
}

export interface PssResult {
  score: number;
  category: string;
  mood: string;
  notes: string;
  timestamp: number;
}

export interface DiscoveredDevice {
  id: string;
  name: string;
  rssi: number;
  batteryLevel: number;
}

export interface BleConnectionState {
  isScanning: boolean;
  isConnecting: boolean;
  connectedDeviceId: string | null;
  lastError: string | null;
  lastRawPacket: string | null;
  irValue: number;
}

/** Latest phone-side RF prediction (60s window; independent of band RF). */
export interface MlPredictionState {
  probabilityStress: number;
  labelText: 'Non-stress' | 'Stress';
  stressScore: number;
  category: StressCategory;
  quality: 'OK' | 'PROVISIONAL' | 'INSUFFICIENT';
  modelVersion: string;
  windowStartMs: number;
  windowEndMs: number;
  timestamp: number;
  windowProgress: number;
}

/** Latest ESP32 RF11 prediction (from BLE DML/DP) — super-admin dual compare. */
export interface DeviceMlState {
  labelText: 'Stress' | 'No Stress' | 'Waiting' | 'Invalid';
  probabilityPct: number | null;
  timestamp: number;
}
