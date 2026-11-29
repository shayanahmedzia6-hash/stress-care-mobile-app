import { FEATURE_ORDER } from './featuresConfig';
import type { MlFeatureName, MlFeatureVector, MlSample, MlWindowQuality } from './types';

function mean(xs: number[]): number {
  if (!xs.length) return NaN;
  let s = 0;
  for (const v of xs) s += v;
  return s / xs.length;
}

function std(xs: number[], mu?: number): number {
  if (xs.length < 2) return 0;
  const m = mu ?? mean(xs);
  let s = 0;
  for (const v of xs) {
    const d = v - m;
    s += d * d;
  }
  return Math.sqrt(s / xs.length);
}

function finite(xs: number[]): number[] {
  return xs.filter((v) => Number.isFinite(v));
}

/**
 * Build the 13-feature vector from a closed 60s BLE window.
 *
 * Provisional proxies (until ESP32 RR/PPG upgrade):
 * - BVP_* from IR series
 * - HRV_* from successive valid BPM → approximate RR intervals
 */
export function extractFeatures(samples: MlSample[]): MlFeatureVector | null {
  if (samples.length < 8) return null;

  const windowStartMs = samples[0].ts;
  const windowEndMs = samples[samples.length - 1].ts;

  const ir = finite(samples.map((s) => s.ir));
  const gsr = finite(samples.map((s) => s.gsr));
  const temp = finite(samples.map((s) => s.temp).filter((t) => t >= 25 && t <= 45));
  const ax = finite(samples.map((s) => s.ax));
  const ay = finite(samples.map((s) => s.ay));
  const az = finite(samples.map((s) => s.az));
  const mag = finite(
    samples.map((s) => {
      if (Number.isFinite(s.acc) && s.acc > 0) return s.acc;
      return Math.sqrt(s.ax * s.ax + s.ay * s.ay + s.az * s.az);
    })
  );
  const bpm = finite(samples.map((s) => s.bpm).filter((b) => b >= 40 && b <= 180));

  // Prefer real beat-to-beat RR from ESP32; fall back to BPM-derived RR
  const rrFromBand = finite(
    samples
      .map((s) => s.rrMs)
      .filter((v): v is number => v != null && v >= 375 && v <= 1200)
  );
  // Deduplicate sticky last-RR repeats from 1 Hz BLE (same RR echoed each second)
  const rrMs: number[] = [];
  if (rrFromBand.length >= 3) {
    for (const v of rrFromBand) {
      if (rrMs.length === 0 || Math.abs(rrMs[rrMs.length - 1] - v) > 1) {
        rrMs.push(v);
      }
    }
  }
  const usedRealRr = rrMs.length >= 3;
  if (!usedRealRr) {
    rrMs.length = 0;
    for (const b of bpm) {
      rrMs.push(60000 / b);
    }
  }

  let hrvRmssd = NaN;
  let hrvSdnn = NaN;
  if (rrMs.length >= 3) {
    const diffs: number[] = [];
    for (let i = 1; i < rrMs.length; i++) {
      const d = rrMs[i] - rrMs[i - 1];
      diffs.push(d * d);
    }
    hrvRmssd = Math.sqrt(mean(diffs));
    hrvSdnn = std(rrMs);
  }

  const named = {
    BVP_Mean: mean(ir),
    BVP_Std: std(ir),
    EDA_Mean: mean(gsr),
    EDA_Std: std(gsr),
    TEMP_Mean: mean(temp),
    TEMP_Std: std(temp),
    // WESAD ACC_* used axis-wise aggregate mean/std across X/Y/Z samples
    ACC_Mean: mean([...ax, ...ay, ...az]),
    ACC_Std: std([...ax, ...ay, ...az]),
    ACC_Magnitude_Mean: mean(mag),
    ACC_Magnitude_Std: std(mag),
    HR_Est_BPM: mean(bpm),
    HRV_RMSSD_Est_ms: hrvRmssd,
    HRV_SDNN_Est_ms: hrvSdnn,
  } as Record<MlFeatureName, number>;

  const requiredCore: MlFeatureName[] = [
    'EDA_Mean',
    'TEMP_Mean',
    'ACC_Magnitude_Mean',
  ];
  for (const key of requiredCore) {
    if (!Number.isFinite(named[key])) return null;
  }

  let quality: MlWindowQuality = 'OK';
  const provisional =
    !Number.isFinite(named.BVP_Mean) ||
    ir.length < 8 ||
    !Number.isFinite(named.HR_Est_BPM) ||
    bpm.length < 5 ||
    !Number.isFinite(named.HRV_RMSSD_Est_ms) ||
    !Number.isFinite(named.HRV_SDNN_Est_ms);

  if (provisional) {
    // Fill only when we have a weak but finite proxy; otherwise insufficient.
    if (!Number.isFinite(named.BVP_Mean) && ir.length > 0) {
      named.BVP_Mean = mean(ir);
      named.BVP_Std = std(ir);
    }
    if (!Number.isFinite(named.HR_Est_BPM)) {
      // No valid BPM in window — cannot run a meaningful HR/HRV path
      return null;
    }
    if (!Number.isFinite(named.HRV_RMSSD_Est_ms)) {
      // Single-rate BPM → use tiny variability placeholder from bpm std
      const bpmStd = std(bpm);
      named.HRV_RMSSD_Est_ms = Math.max(10, bpmStd * 8);
      named.HRV_SDNN_Est_ms = Math.max(10, bpmStd * 6);
    }
    quality = 'PROVISIONAL';
  }

  // 1 Hz IR ≠ WESAD BVP waveform — keep provisional until higher-rate PPG
  if (quality === 'OK' && !usedRealRr) {
    quality = 'PROVISIONAL';
  } else if (quality === 'OK') {
    // Real RR present, but BVP still IR-proxy
    quality = 'PROVISIONAL';
  }

  // Replace remaining NaNs with safe zeros only after quality flag set — still skip if core broken
  for (const key of FEATURE_ORDER) {
    if (!Number.isFinite(named[key])) {
      named[key] = 0;
      quality = 'PROVISIONAL';
    }
  }

  const values = FEATURE_ORDER.map((k) => named[k]);
  return {
    values,
    named,
    quality,
    sampleCount: samples.length,
    windowStartMs,
    windowEndMs,
  };
}
