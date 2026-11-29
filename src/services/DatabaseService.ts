import * as SQLite from 'expo-sqlite';

export type VitalReadingRow = {
  id: number;
  timestamp: number;
  heartRate: number;
  hrvRmssd: number;
  gsrMicrosiemens: number;
  skinTempCelsius: number;
  accelMagnitude: number;
  stressScore: number;
  irValue: number;
  motionLevel: string;
  rawPacket: string | null;
};

export type StressSessionRow = {
  id: number;
  startTime: number;
  endTime: number | null;
  label: string;
  avgStress: number;
  avgHeartRate: number;
  avgGsr: number;
  avgTemp: number;
  durationSeconds: number;
};

class DatabaseService {
  private db: SQLite.SQLiteDatabase | null = null;
  private initPromise: Promise<void> | null = null;

  async init(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const database = await SQLite.openDatabaseAsync('stresscare.db');
      await database.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS vital_readings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp INTEGER NOT NULL,
          heart_rate REAL NOT NULL,
          hrv_rmssd REAL NOT NULL,
          gsr_microsiemens REAL NOT NULL,
          skin_temp_celsius REAL NOT NULL,
          accel_magnitude REAL NOT NULL,
          stress_score REAL NOT NULL,
          ir_value REAL NOT NULL DEFAULT 0,
          motion_level TEXT NOT NULL DEFAULT 'LOW',
          raw_packet TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_vital_ts ON vital_readings(timestamp);

        CREATE TABLE IF NOT EXISTS stress_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          start_time INTEGER NOT NULL,
          end_time INTEGER,
          label TEXT NOT NULL,
          avg_stress REAL NOT NULL DEFAULT 0,
          avg_heart_rate REAL NOT NULL DEFAULT 0,
          avg_gsr REAL NOT NULL DEFAULT 0,
          avg_temp REAL NOT NULL DEFAULT 0,
          duration_seconds INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS pss_results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp INTEGER NOT NULL,
          score INTEGER NOT NULL,
          category TEXT NOT NULL,
          mood TEXT,
          notes TEXT
        );

        CREATE TABLE IF NOT EXISTS ml_predictions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp INTEGER NOT NULL,
          window_start INTEGER NOT NULL,
          window_end INTEGER NOT NULL,
          probability_stress REAL NOT NULL,
          label INTEGER NOT NULL,
          label_text TEXT NOT NULL,
          stress_score REAL NOT NULL,
          quality TEXT NOT NULL,
          model_version TEXT NOT NULL,
          features_json TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ml_pred_ts ON ml_predictions(timestamp);

        CREATE TABLE IF NOT EXISTS ml_feature_windows (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          captured_at INTEGER NOT NULL,
          features_json TEXT NOT NULL,
          label INTEGER NOT NULL,
          label_text TEXT NOT NULL,
          probability REAL,
          source TEXT NOT NULL,
          model_version TEXT,
          device_fw TEXT,
          synced INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_feat_synced ON ml_feature_windows(synced, captured_at);
      `);
      this.db = database;
    })();

    return this.initPromise;
  }

  private async getDb(): Promise<SQLite.SQLiteDatabase> {
    await this.init();
    if (!this.db) throw new Error('SQLite failed to open');
    return this.db;
  }

  async insertVitalReading(reading: {
    timestamp?: number;
    heartRate: number;
    hrvRmssd: number;
    gsrMicrosiemens: number;
    skinTempCelsius: number;
    accelMagnitude: number;
    stressScore: number;
    irValue?: number;
    motionLevel?: string;
    rawPacket?: string | null;
  }): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT INTO vital_readings (
        timestamp, heart_rate, hrv_rmssd, gsr_microsiemens, skin_temp_celsius,
        accel_magnitude, stress_score, ir_value, motion_level, raw_packet
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reading.timestamp ?? Date.now(),
        reading.heartRate,
        reading.hrvRmssd,
        reading.gsrMicrosiemens,
        reading.skinTempCelsius,
        reading.accelMagnitude,
        reading.stressScore,
        reading.irValue ?? 0,
        reading.motionLevel ?? 'LOW',
        reading.rawPacket ?? null,
      ]
    );
  }

  async getRecentReadings(limit = 200): Promise<VitalReadingRow[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{
      id: number;
      timestamp: number;
      heart_rate: number;
      hrv_rmssd: number;
      gsr_microsiemens: number;
      skin_temp_celsius: number;
      accel_magnitude: number;
      stress_score: number;
      ir_value: number;
      motion_level: string;
      raw_packet: string | null;
    }>(
      `SELECT * FROM vital_readings ORDER BY timestamp DESC LIMIT ?`,
      [limit]
    );

    return rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      heartRate: r.heart_rate,
      hrvRmssd: r.hrv_rmssd,
      gsrMicrosiemens: r.gsr_microsiemens,
      skinTempCelsius: r.skin_temp_celsius,
      accelMagnitude: r.accel_magnitude,
      stressScore: r.stress_score,
      irValue: r.ir_value,
      motionLevel: r.motion_level,
      rawPacket: r.raw_packet,
    }));
  }

  async getReadingsSince(sinceMs: number): Promise<VitalReadingRow[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{
      id: number;
      timestamp: number;
      heart_rate: number;
      hrv_rmssd: number;
      gsr_microsiemens: number;
      skin_temp_celsius: number;
      accel_magnitude: number;
      stress_score: number;
      ir_value: number;
      motion_level: string;
      raw_packet: string | null;
    }>(
      `SELECT * FROM vital_readings WHERE timestamp >= ? ORDER BY timestamp ASC`,
      [sinceMs]
    );

    return rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      heartRate: r.heart_rate,
      hrvRmssd: r.hrv_rmssd,
      gsrMicrosiemens: r.gsr_microsiemens,
      skinTempCelsius: r.skin_temp_celsius,
      accelMagnitude: r.accel_magnitude,
      stressScore: r.stress_score,
      irValue: r.ir_value,
      motionLevel: r.motion_level,
      rawPacket: r.raw_packet,
    }));
  }

  async getDailyStressAverages(days = 7): Promise<{ label: string; value: number }[]> {
    const db = await this.getDb();
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const rows = await db.getAllAsync<{ day: string; avg_stress: number }>(
      `SELECT date(timestamp / 1000, 'unixepoch', 'localtime') AS day,
              AVG(stress_score) AS avg_stress
       FROM vital_readings
       WHERE timestamp >= ?
       GROUP BY day
       ORDER BY day ASC`,
      [since]
    );

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return rows.map((r) => {
      const d = new Date(r.day + 'T00:00:00');
      return {
        label: dayNames[d.getDay()] || r.day.slice(5),
        value: Math.round(r.avg_stress || 0),
      };
    });
  }

  async startSession(label: string): Promise<number> {
    const db = await this.getDb();
    const result = await db.runAsync(
      `INSERT INTO stress_sessions (start_time, label) VALUES (?, ?)`,
      [Date.now(), label]
    );
    return Number(result.lastInsertRowId);
  }

  async endSession(
    sessionId: number,
    stats: {
      avgStress: number;
      avgHeartRate: number;
      avgGsr: number;
      avgTemp: number;
      durationSeconds: number;
    }
  ): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `UPDATE stress_sessions SET
        end_time = ?, avg_stress = ?, avg_heart_rate = ?, avg_gsr = ?,
        avg_temp = ?, duration_seconds = ?
       WHERE id = ?`,
      [
        Date.now(),
        stats.avgStress,
        stats.avgHeartRate,
        stats.avgGsr,
        stats.avgTemp,
        stats.durationSeconds,
        sessionId,
      ]
    );
  }

  async getRecentSessions(limit = 10): Promise<StressSessionRow[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{
      id: number;
      start_time: number;
      end_time: number | null;
      label: string;
      avg_stress: number;
      avg_heart_rate: number;
      avg_gsr: number;
      avg_temp: number;
      duration_seconds: number;
    }>(
      `SELECT * FROM stress_sessions
       WHERE end_time IS NOT NULL
       ORDER BY start_time DESC LIMIT ?`,
      [limit]
    );

    return rows.map((r) => ({
      id: r.id,
      startTime: r.start_time,
      endTime: r.end_time,
      label: r.label,
      avgStress: r.avg_stress,
      avgHeartRate: r.avg_heart_rate,
      avgGsr: r.avg_gsr,
      avgTemp: r.avg_temp,
      durationSeconds: r.duration_seconds,
    }));
  }

  async insertPssResult(result: {
    score: number;
    category: string;
    mood: string;
    notes: string;
    timestamp?: number;
  }): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT INTO pss_results (timestamp, score, category, mood, notes) VALUES (?, ?, ?, ?, ?)`,
      [
        result.timestamp ?? Date.now(),
        result.score,
        result.category,
        result.mood,
        result.notes,
      ]
    );
  }

  /** Keep DB lean — drop readings older than N days */
  async pruneOldReadings(keepDays = 30): Promise<void> {
    const db = await this.getDb();
    const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
    await db.runAsync(`DELETE FROM vital_readings WHERE timestamp < ?`, [cutoff]);
    await db.runAsync(`DELETE FROM ml_predictions WHERE timestamp < ?`, [cutoff]);
  }

  async insertMlPrediction(row: {
    timestamp?: number;
    windowStartMs: number;
    windowEndMs: number;
    probabilityStress: number;
    label: number;
    labelText: string;
    stressScore: number;
    quality: string;
    modelVersion: string;
    featuresJson: string;
  }): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT INTO ml_predictions (
        timestamp, window_start, window_end, probability_stress, label,
        label_text, stress_score, quality, model_version, features_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.timestamp ?? Date.now(),
        row.windowStartMs,
        row.windowEndMs,
        row.probabilityStress,
        row.label,
        row.labelText,
        row.stressScore,
        row.quality,
        row.modelVersion,
        row.featuresJson,
      ]
    );
  }

  async getRecentMlPredictions(limit = 20): Promise<
    {
      id: number;
      timestamp: number;
      probabilityStress: number;
      labelText: string;
      stressScore: number;
      quality: string;
      modelVersion: string;
    }[]
  > {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{
      id: number;
      timestamp: number;
      probability_stress: number;
      label_text: string;
      stress_score: number;
      quality: string;
      model_version: string;
    }>(
      `SELECT id, timestamp, probability_stress, label_text, stress_score, quality, model_version
       FROM ml_predictions ORDER BY timestamp DESC LIMIT ?`,
      [limit]
    );
    return rows.map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      probabilityStress: r.probability_stress,
      labelText: r.label_text,
      stressScore: r.stress_score,
      quality: r.quality,
      modelVersion: r.model_version,
    }));
  }

  async insertFeatureWindow(row: {
    capturedAt?: number;
    features: number[];
    label: number;
    labelText: string;
    probability?: number | null;
    source: 'device' | 'phone';
    modelVersion?: string;
    deviceFw?: string;
  }): Promise<number> {
    const db = await this.getDb();
    const result = await db.runAsync(
      `INSERT INTO ml_feature_windows (
        captured_at, features_json, label, label_text, probability, source, model_version, device_fw, synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        row.capturedAt ?? Date.now(),
        JSON.stringify(row.features),
        row.label,
        row.labelText,
        row.probability ?? null,
        row.source,
        row.modelVersion ?? null,
        row.deviceFw ?? null,
      ]
    );
    return result.lastInsertRowId;
  }

  async getUnsyncedFeatureWindows(limit = 100): Promise<
    {
      id: number;
      capturedAt: number;
      features: number[];
      label: number;
      labelText: string;
      probability: number | null;
      source: string;
      modelVersion: string | null;
      deviceFw: string | null;
    }[]
  > {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{
      id: number;
      captured_at: number;
      features_json: string;
      label: number;
      label_text: string;
      probability: number | null;
      source: string;
      model_version: string | null;
      device_fw: string | null;
    }>(
      `SELECT * FROM ml_feature_windows WHERE synced = 0 ORDER BY captured_at ASC LIMIT ?`,
      [limit]
    );
    return rows.map((r) => {
      let features: number[] = [];
      try {
        features = JSON.parse(r.features_json);
      } catch {
        features = [];
      }
      return {
        id: r.id,
        capturedAt: r.captured_at,
        features,
        label: r.label,
        labelText: r.label_text,
        probability: r.probability,
        source: r.source,
        modelVersion: r.model_version,
        deviceFw: r.device_fw,
      };
    });
  }

  async markFeatureWindowsSynced(ids: number[]): Promise<void> {
    if (!ids.length) return;
    const db = await this.getDb();
    const placeholders = ids.map(() => '?').join(',');
    await db.runAsync(
      `UPDATE ml_feature_windows SET synced = 1 WHERE id IN (${placeholders})`,
      ids
    );
  }
}

export const databaseService = new DatabaseService();
