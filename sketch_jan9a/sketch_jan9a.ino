/**
 * StressCare WROOM-32 — RF11 + OLED UI + BLE telemetry
 *
 * Board: ESP32 Dev Module (WROOM-32)
 * Partition: Minimal SPIFFS (1.9MB APP with OTA)
 *
 * Pins: SDA=21 SCL=22 GSR=34 HAPTIC=25 BAT=35
 *
 * CODE MAP (search these banners to jump):
 *   [1] INCLUDES / PINS / CONSTANTS
 *   [2] GLOBAL STATE
 *   [3] SENSOR READING  — PPG, GSR, TEMP, MPU, BATTERY (raw collect)
 *   [4] PREPROCESSING   — window stats, HRV, quality gates
 *   [5] ML INFERENCE    — chunked Random Forest (background in loop)
 *   [6] OLED UI         — icons, main vitals screen, health screens
 *   [7] BLE
 *   [8] SETUP / LOOP
 */

// =============================================================================
// [1] INCLUDES / PINS / CONSTANTS
// =============================================================================
#include <Arduino.h>
#include <Wire.h>
#include <MAX30105.h>
#include <heartRate.h>
#include <Adafruit_MLX90614.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SH110X.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <SPIFFS.h>
#include <Update.h>
#include <math.h>
#include <string.h>
#include "StressCare_RF_Model.h"

#define FW_VERSION "1.5.1-rf11-v2"
#define SDA_PIN 21
#define SCL_PIN 22
#define GSR_PIN 34
#define HAPTIC_PIN 25
#define BATTERY_PIN 35
#define MPU_ADDR 0x68
#define OLED_ADDR 0x3C

#define SERVICE_UUID "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define CHARACTERISTIC_UUID "beb5483e-36e1-4688-b7f5-ea07361b26aa"
#define COMMAND_CHARACTERISTIC_UUID "beb5483e-36e1-4688-b7f5-ea07361b26ab"
/** Phone → band raw firmware chunks (WRITE / WRITE_NR) */
#define OTA_DATA_CHARACTERISTIC_UUID "beb5483e-36e1-4688-b7f5-ea07361b26ac"

// Early enum so Arduino auto-prototypes compile
enum class PredKind : uint8_t { Waiting, Invalid, Stress, NonStress };
enum class UiMode : uint8_t { Boot, SensorMissing, WearGlove, Updating, Main };

// Timing
const uint32_t WINDOW_MS = 60000;
const uint32_t ACC_PERIOD_US = 20000;   // MPU ~50 Hz
const uint32_t GSR_PERIOD_US = 40000;   // GSR ~25 Hz
const uint32_t TEMP_PERIOD_MS = 1000;   // MLX ~1 Hz
const uint32_t BAT_PERIOD_MS = 30000;
const uint32_t OLED_INTERVAL_MS = 200;
const uint32_t OLED_BEAT_INTERVAL_MS = 50;
const uint32_t HEART_BEAT_ANIM_MS = 180;
const uint32_t BLE_INTERVAL_MS = 1000;
const uint32_t SENSOR_RETRY_MS = 3000;
const uint32_t HEALTH_STABLE_MS = 2000; // glove OK this long before Main
const uint16_t RF_TREES_PER_LOOP = 16;  // chunk size for background ML

// Thresholds (edit here if contact / quality feels wrong)
const float OPEN_ADC = 2000.0f;
const float OPEN_MARGIN = 0.98f;
const int ADC_LOW_LIMIT = 10;
const long CONTACT_IR_MIN = 50000;      // PPG finger/glove contact
const float TEMP_MIN_C = 25.0f;
const float TEMP_MAX_C = 45.0f;
const float MIN_RR_MS = 400.0f, MAX_RR_MS = 1500.0f;
const int MIN_RR_FOR_HRV = 5;
const float MOTION_HIGH_G = 0.20f;
const float MOTION_REJECT_FRAC = 0.12f;
const float RR_REJECT_RATIO_MAX = 0.35f;
const float OFFSET_X = -0.019335f, OFFSET_Y = -0.010799f, OFFSET_Z = -0.014886f;
const float SCALE_X = 1.021137f, SCALE_Y = 1.020350f, SCALE_Z = 1.003944f;
const int MAX_RR = 150;
const int OFFLINE_MAX_ROWS = 48;
const float OFFLINE_WARN_FRAC = 0.80f;
const char *OFFLINE_PATH = "/feat_off.txt";

// =============================================================================
// [2] GLOBAL STATE
// =============================================================================
MAX30105 ppg;
Adafruit_MLX90614 mlx;
Adafruit_SH1106G display(128, 64, &Wire, -1);

bool oledReady = false;
bool ppgOk = false;
bool mlxOk = false;
bool mpuOk = false;
bool bleReady = false;

UiMode uiMode = UiMode::Boot;
uint32_t lastSensorRetryMs = 0;
uint32_t healthOkSinceMs = 0;
char healthMsg[28] = "";
char healthDetail[28] = "";

BLEServer *pServer = nullptr;
BLECharacteristic *pCharacteristic = nullptr;
BLECharacteristic *pCommandCharacteristic = nullptr;
BLECharacteristic *pOtaDataCharacteristic = nullptr;
bool deviceConnected = false;
uint32_t lastBLETime = 0;

// BLE firmware OTA state
bool otaActive = false;
size_t otaExpected = 0;
size_t otaReceived = 0;
uint32_t otaCrcExpect = 0;
uint32_t otaCrc = 0;
uint32_t otaLastProgressNotifyMs = 0;

struct Stats {
  uint32_t n = 0;
  double mean = 0, m2 = 0;
  void reset() { n = 0; mean = 0; m2 = 0; }
  void add(double x) {
    ++n;
    double d = x - mean;
    mean += d / n;
    m2 += d * (x - mean);
  }
  double stddev() const { return n > 1 ? sqrt(m2 / (n - 1)) : NAN; }
};

// Window accumulators (filled during 60s run)
Stats bvpStats, edaStats, tempStats, accStats, magStats;
float rrBuf[MAX_RR];
int rrCount = 0;
uint32_t ppgSamples = 0, contactSamples = 0, beats = 0, rejectedRR = 0;
uint32_t motionSamples = 0, accSamples = 0, accErrors = 0;
uint32_t gsrValid = 0, gsrInvalid = 0, tempErrors = 0;
int gsrMinADC = 4095, gsrMaxADC = 0;
bool haveBeat = false;
uint32_t lastBeatIdx = 0;

bool windowRunning = false;
bool autoRestart = true;
uint32_t windowStartMs = 0, nextAccUs = 0, nextGsrUs = 0, nextTempMs = 0;
uint32_t lastOledMs = 0, bootMs = 0, lastBatMs = 0;
int runNo = 0;

int batteryPercent = -1;
float batteryVoltage = NAN;

// Live values shown on OLED / sent over BLE
long liveIr = 0;
float liveBpm = 0;
float bpmEma = 0;
bool bpmEmaValid = false;
float windowAvgBpm = NAN;
bool hasWindowAvgBpm = false;
uint32_t liveRrMs = 0;
float liveAx = 0, liveAy = 0, liveAz = 0, liveMag = 0;
float liveGsrUs = NAN;
float liveTempC = NAN;
char liveMotion[8] = "ERROR";
bool livePpgContact = false;
bool liveGsrContact = false;
bool liveTempOk = false;
/** Super-admin: skip WearGlove / SensorMissing gates → Main vitals screen */
bool bypassSensorFilters = false;

PredKind localPred = PredKind::Waiting;
float localStressProb = NAN;
char localStressLine[22] = "PLEASE WAIT";

char phoneStressLabel[20] = "";
uint32_t phoneStressMs = 0;
const uint32_t PHONE_STRESS_TTL_MS = 180000;
bool phoneTimeSynced = false;
uint32_t phoneSecOfDay = 0;
uint32_t phoneSyncAtMs = 0;

uint32_t hapticUntilMs = 0;
uint32_t heartBeatUntilMs = 0;
bool oledForceRedraw = false;

// Background RF job (non-blocking)
StressCareRF::PredictJob rfJob;
bool rfJobPendingRestart = false;

// Last 11-feature vector (for offline save after RF completes)
float lastFeatures[11];
bool lastFeaturesValid = false;
bool spiffsOk = false;
uint16_t offlineRowCount = 0;
bool offlineNearFull = false;
bool offlineSyncActive = false;
uint16_t offlineSyncIndex = 0;
uint32_t offlineSyncLastMs = 0;

// OLED icons (MSB-first)
static const uint8_t PROGMEM ICON_HEART_SM[] = {
  0x0C, 0x60, 0x1E, 0xF0, 0x3F, 0xF8, 0x7F, 0xFC,
  0x7F, 0xFC, 0x7F, 0xFC, 0x3F, 0xF8, 0x1F, 0xF0,
  0x0F, 0xE0, 0x07, 0xC0, 0x03, 0x80, 0x01, 0x00,
  0x00, 0x00, 0x00, 0x00
};
static const uint8_t PROGMEM ICON_HEART_LG[] = {
  0x1E, 0x1E, 0x00, 0x3F, 0x3F, 0x00, 0x7F, 0xFF, 0x00,
  0xFF, 0xFF, 0x80, 0xFF, 0xFF, 0x80, 0xFF, 0xFF, 0x80,
  0x7F, 0xFF, 0x00, 0x3F, 0xFE, 0x00, 0x1F, 0xFC, 0x00,
  0x0F, 0xF8, 0x00, 0x07, 0xF0, 0x00, 0x03, 0xE0, 0x00,
  0x01, 0xC0, 0x00, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00
};
static const uint8_t PROGMEM ICON_THERMO[] = {
  0x18, 0x24, 0x24, 0x24, 0x24, 0x24, 0x24, 0x24,
  0x24, 0x42, 0x81, 0x81, 0x42, 0x3C
};
static const uint8_t PROGMEM ICON_DROP[] = {
  0x08, 0x08, 0x1C, 0x1C, 0x3E, 0x3E, 0x7F, 0x7F,
  0x7F, 0x3E, 0x3E, 0x1C
};

// =============================================================================
// Small helpers
// =============================================================================
void triggerHeartBeatAnim() {
  heartBeatUntilMs = millis() + HEART_BEAT_ANIM_MS;
  oledForceRedraw = true;
}

void hapticOn(uint16_t ms) {
  digitalWrite(HAPTIC_PIN, HIGH);
  hapticUntilMs = millis() + ms;
}

void serviceHaptic() {
  if (hapticUntilMs && (int32_t)(millis() - hapticUntilMs) >= 0) {
    digitalWrite(HAPTIC_PIN, LOW);
    hapticUntilMs = 0;
  }
}

/** Smooth live BPM (EMA + contact gate). Prefer window-avg after first good 60s. */
void updateLiveBpmSmooth(float instantBpm) {
  if (!isfinite(instantBpm) || instantBpm < 40.0f || instantBpm > 180.0f) return;
  if (!livePpgContact && !bypassSensorFilters) return;
  if (!bpmEmaValid) {
    bpmEma = instantBpm;
    bpmEmaValid = true;
  } else {
    // Reject wild jumps vs EMA unless jump is sustained next beats (soft clamp)
    float delta = instantBpm - bpmEma;
    if (fabsf(delta) > 35.0f) instantBpm = bpmEma + (delta > 0 ? 12.0f : -12.0f);
    bpmEma = 0.78f * bpmEma + 0.22f * instantBpm;
  }
  liveBpm = hasWindowAvgBpm && isfinite(windowAvgBpm) ? windowAvgBpm : bpmEma;
}

uint32_t offlineCaptureTs() {
  if (phoneTimeSynced) {
    return phoneSecOfDay + (millis() - phoneSyncAtMs) / 1000UL;
  }
  return millis() / 1000UL;
}

void refreshOfflineCount() {
  offlineRowCount = 0;
  offlineNearFull = false;
  if (!spiffsOk || !SPIFFS.exists(OFFLINE_PATH)) return;
  File f = SPIFFS.open(OFFLINE_PATH, FILE_READ);
  if (!f) return;
  while (f.available()) {
    String line = f.readStringUntil('\n');
    line.trim();
    if (line.length() > 8) offlineRowCount++;
  }
  f.close();
  offlineNearFull = offlineRowCount >= (uint16_t)(OFFLINE_MAX_ROWS * OFFLINE_WARN_FRAC);
}

bool appendOfflineFeatureRow(const float feats[11], uint8_t label, float prob) {
  if (!spiffsOk) return false;
  if (offlineRowCount >= OFFLINE_MAX_ROWS) {
    offlineNearFull = true;
    return false;
  }
  File f = SPIFFS.open(OFFLINE_PATH, FILE_APPEND);
  if (!f) return false;
  // OFFLINE_ROW:ts,f0..f10,label,prob  (features+label only — no raw vitals)
  char buf[220];
  int n = snprintf(buf, sizeof(buf), "%lu", (unsigned long)offlineCaptureTs());
  for (int i = 0; i < 11; i++) {
    n += snprintf(buf + n, sizeof(buf) - n, ",%.5f", feats[i]);
    if (n >= (int)sizeof(buf) - 24) break;
  }
  n += snprintf(buf + n, sizeof(buf) - n, ",%u,%.4f\n", (unsigned)label, prob);
  f.print(buf);
  f.close();
  offlineRowCount++;
  offlineNearFull = offlineRowCount >= (uint16_t)(OFFLINE_MAX_ROWS * OFFLINE_WARN_FRAC);
  Serial.printf("Offline feat saved rows=%u label=%u\n", offlineRowCount, (unsigned)label);
  return true;
}

void clearOfflineStore() {
  if (!spiffsOk) return;
  SPIFFS.remove(OFFLINE_PATH);
  offlineRowCount = 0;
  offlineNearFull = false;
  Serial.println("Offline feat store cleared");
}

bool notifyBleLine(const char *line) {
  if (!deviceConnected || !pCharacteristic || !line) return false;
  pCharacteristic->setValue((uint8_t *)line, strlen(line));
  pCharacteristic->notify();
  return true;
}

void beginOfflineSync() {
  if (!spiffsOk || !deviceConnected) return;
  refreshOfflineCount();
  offlineSyncActive = true;
  offlineSyncIndex = 0;
  offlineSyncLastMs = 0;
  char hdr[48];
  snprintf(hdr, sizeof(hdr), "OFF:BEGIN,%u", (unsigned)offlineRowCount);
  notifyBleLine(hdr);
  Serial.printf("Offline sync begin rows=%u\n", offlineRowCount);
}

void serviceOfflineSync() {
  if (!offlineSyncActive || !deviceConnected) {
    if (!deviceConnected) offlineSyncActive = false;
    return;
  }
  uint32_t now = millis();
  if (offlineSyncLastMs && (uint32_t)(now - offlineSyncLastMs) < 80) return;
  offlineSyncLastMs = now;

  if (!SPIFFS.exists(OFFLINE_PATH)) {
    notifyBleLine("OFF:END,0");
    offlineSyncActive = false;
    return;
  }

  File f = SPIFFS.open(OFFLINE_PATH, FILE_READ);
  if (!f) {
    notifyBleLine("OFF:END,0");
    offlineSyncActive = false;
    return;
  }
  uint16_t idx = 0;
  String line;
  while (f.available()) {
    line = f.readStringUntil('\n');
    line.trim();
    if (line.length() < 8) continue;
    if (idx == offlineSyncIndex) break;
    idx++;
  }
  f.close();

  if (idx != offlineSyncIndex || line.length() < 8) {
    notifyBleLine("OFF:END");
    offlineSyncActive = false;
    Serial.println("Offline sync END (waiting SYNC:DONE to clear)");
    return;
  }

  char out[240];
  snprintf(out, sizeof(out), "OFF:%u/%u,%s",
           (unsigned)(offlineSyncIndex + 1), (unsigned)offlineRowCount, line.c_str());
  notifyBleLine(out);
  offlineSyncIndex++;
}

/** Running CRC-32 (init 0xFFFFFFFF, finalize with ~crc). */
uint32_t crc32Feed(uint32_t crc, const uint8_t *data, size_t len) {
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (int b = 0; b < 8; b++) {
      uint32_t mask = -(crc & 1u);
      crc = (crc >> 1) ^ (0xEDB88320u & mask);
    }
  }
  return crc;
}

void otaAbort(const char *reason) {
  if (Update.isRunning()) Update.abort();
  otaActive = false;
  otaExpected = 0;
  otaReceived = 0;
  otaCrc = 0;
  otaCrcExpect = 0;
  char msg[64];
  snprintf(msg, sizeof(msg), "OTA:ERR,%s", reason ? reason : "abort");
  notifyBleLine(msg);
  Serial.println(msg);
  oledForceRedraw = true;
}

bool otaBegin(size_t size, uint32_t crcExpect) {
  if (otaActive) otaAbort("restart");
  if (size < 1024 || size > 1900000UL) {
    otaAbort("bad_size");
    return false;
  }
  if (!Update.begin(size, U_FLASH)) {
    otaAbort("begin_fail");
    return false;
  }
  otaActive = true;
  otaExpected = size;
  otaReceived = 0;
  otaCrcExpect = crcExpect;
  otaCrc = 0xFFFFFFFFu;
  autoRestart = false;
  windowRunning = false;
  notifyBleLine("OTA:READY");
  Serial.printf("OTA BEGIN size=%u crc=%08lx\n", (unsigned)size, (unsigned long)crcExpect);
  strncpy(localStressLine, "UPDATING", sizeof(localStressLine));
  uiMode = UiMode::Updating;
  oledForceRedraw = true;
  return true;
}

void otaWriteChunk(const uint8_t *data, size_t len) {
  if (!otaActive || !data || !len) return;
  size_t written = Update.write(const_cast<uint8_t *>(data), len);
  if (written != len) {
    otaAbort("write_fail");
    return;
  }
  otaCrc = crc32Feed(otaCrc, data, len);
  otaReceived += written;
  uint32_t now = millis();
  if (!otaLastProgressNotifyMs || (uint32_t)(now - otaLastProgressNotifyMs) >= 400) {
    otaLastProgressNotifyMs = now;
    char msg[48];
    snprintf(msg, sizeof(msg), "OTA:PROG,%u,%u", (unsigned)otaReceived, (unsigned)otaExpected);
    notifyBleLine(msg);
    oledForceRedraw = true;
  }
}

void otaFinish() {
  if (!otaActive) {
    otaAbort("not_active");
    return;
  }
  if (otaReceived != otaExpected) {
    otaAbort("size_mismatch");
    return;
  }
  uint32_t finalCrc = ~otaCrc;
  if (otaCrcExpect != 0 && finalCrc != otaCrcExpect) {
    otaAbort("crc_mismatch");
    return;
  }
  if (!Update.end(true)) {
    otaAbort("end_fail");
    return;
  }
  notifyBleLine("OTA:OK");
  Serial.println("OTA OK — rebooting");
  delay(400);
  ESP.restart();
}

void setLocalPrediction(PredKind kind, float prob) {
  localPred = kind;
  localStressProb = prob;
  if (kind == PredKind::Waiting) {
    strncpy(localStressLine, "PLEASE WAIT", sizeof(localStressLine));
  } else if (kind == PredKind::Invalid) {
    strncpy(localStressLine, "INVALID SIGNAL", sizeof(localStressLine));
  } else if (kind == PredKind::Stress) {
    snprintf(localStressLine, sizeof(localStressLine), "STRESS %.0f%%", prob * 100.0f);
  } else {
    snprintf(localStressLine, sizeof(localStressLine), "NO STRESS");
  }
}

void syncPhoneTime(unsigned h, unsigned m, unsigned s) {
  if (h > 23 || m > 59 || s > 59) return;
  phoneSecOfDay = (uint32_t)h * 3600UL + (uint32_t)m * 60UL + s;
  phoneSyncAtMs = millis();
  phoneTimeSynced = true;
  Serial.printf("OLED clock synced: %02u:%02u:%02u\n", h, m, s);
}

bool sensorsHardwareOk() { return ppgOk && mlxOk && mpuOk; }

// =============================================================================
// [3] SENSOR READING
//     Yahan har sensor se RAW / live values collect hoti hain.
//     Window stats yahan add hoti hain; HRV math PREPROCESSING section mein hai.
// =============================================================================

// --- GSR helper: ADC -> microsiemens (conductance) ---
float adcToConductance(int adc) {
  float a = adc * (1023.0f / 4095.0f);
  float open = OPEN_ADC * (1023.0f / 4095.0f);
  float den = open - a;
  if (den <= 0) return NAN;
  float resistance = ((1024.0f + 2.0f * a) * 10000.0f) / den;
  return (resistance > 0) ? 1000000.0f / resistance : NAN;
}

// --- BATTERY (GPIO35) — voltage divider, % for OLED header ---
void readBattery() {
  uint32_t total = 0;
  for (int i = 0; i < 16; i++) total += analogReadMilliVolts(BATTERY_PIN);
  float adcV = (total / 16.0f) / 1000.0f;
  batteryVoltage = adcV * 2.0f;
  float pct = ((batteryVoltage - 3.0f) / 1.2f) * 100.0f;
  batteryPercent = (int)constrain(pct, 0.0f, 100.0f);
}

// --- MPU6050 (I2C 0x68) — accelerometer XYZ + motion band ---
bool mpuWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool initMpu() {
  if (!mpuWrite(0x6B, 0)) return false;      // wake
  if (!mpuWrite(0x1C, 0x10)) return false;   // ±8g
  if (!mpuWrite(0x1A, 0x04)) return false;   // DLPF
  return true;
}

bool readAcceleration() {
  // Collecting: AX, AY, AZ (g), magnitude, MOV label
  if (!mpuOk) {
    strncpy(liveMotion, "ERROR", sizeof(liveMotion));
    return false;
  }
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)6, (uint8_t)true) != 6) return false;
  int16_t rx = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t ry = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rz = (int16_t)((Wire.read() << 8) | Wire.read());
  if (abs((int32_t)rx) >= 32760 || abs((int32_t)ry) >= 32760 || abs((int32_t)rz) >= 32760) {
    return false;
  }
  float x = (rx / 4096.0f - OFFSET_X) * SCALE_X;
  float y = (ry / 4096.0f - OFFSET_Y) * SCALE_Y;
  float z = (rz / 4096.0f - OFFSET_Z) * SCALE_Z;
  float mag = sqrtf(x * x + y * y + z * z);
  liveAx = x;
  liveAy = y;
  liveAz = z;
  liveMag = mag;
  float dyn = fabsf(mag - 1.0f);
  if (dyn < 0.15f) strncpy(liveMotion, "LOW", sizeof(liveMotion));
  else if (dyn < 0.6f) strncpy(liveMotion, "MED", sizeof(liveMotion));
  else strncpy(liveMotion, "HIGH", sizeof(liveMotion));

  if (windowRunning) {
    accStats.add(x);
    accStats.add(y);
    accStats.add(z);
    magStats.add(mag);
    ++accSamples;
    if (dyn >= MOTION_HIGH_G) ++motionSamples;
  }
  return true;
}

// --- GSR (GPIO34 ADC) — skin conductance uS ---
void readGSR() {
  // Collecting: GSR conductance (uS). Open-circuit / too-low => not wearing properly
  int adc = analogRead(GSR_PIN);
  if (adc < gsrMinADC) gsrMinADC = adc;
  if (adc > gsrMaxADC) gsrMaxADC = adc;
  if (adc <= ADC_LOW_LIMIT || adc >= OPEN_ADC * OPEN_MARGIN) {
    liveGsrContact = false;
    if (windowRunning) ++gsrInvalid;
    return;
  }
  float uS = adcToConductance(adc);
  if (!isfinite(uS) || uS <= 0) {
    liveGsrContact = false;
    if (windowRunning) ++gsrInvalid;
    return;
  }
  liveGsrUs = uS;
  liveGsrContact = true;
  if (windowRunning) {
    edaStats.add(uS);
    ++gsrValid;
  }
}

// --- MLX90614 (I2C) — object temperature C ---
void readTemperature() {
  // Collecting: skin/object temperature. Out of 25..45C => misaligned / no body
  if (!mlxOk) {
    liveTempOk = false;
    return;
  }
  float t = mlx.readObjectTempC();
  if (!isfinite(t) || t < TEMP_MIN_C || t > TEMP_MAX_C) {
    liveTempOk = false;
    if (windowRunning) ++tempErrors;
    return;
  }
  liveTempC = t;
  liveTempOk = true;
  if (windowRunning) tempStats.add(t);
}

// --- MAX30105 PPG (I2C) — IR, beats, live BPM ---
bool initPpg() {
  if (!ppg.begin(Wire, I2C_SPEED_STANDARD)) return false;
  ppg.setup(60, 1, 2, 100, 411, 4096);
  ppg.setPulseAmplitudeRed(0x1F);
  ppg.setPulseAmplitudeIR(0x1F);
  ppg.setPulseAmplitudeGreen(0);
  return true;
}

void processPPG() {
  // Collecting: IR samples, beat events, live BPM/RR
  if (!ppgOk) {
    livePpgContact = false;
    return;
  }
  ppg.check();
  while (ppg.available()) {
    long ir = ppg.getFIFOIR();
    ppg.nextSample();
    liveIr = ir;
    livePpgContact = (ir >= CONTACT_IR_MIN);

    if (!windowRunning) {
      if (!livePpgContact) {
        haveBeat = false;
        continue;
      }
      if (checkForBeat(ir)) {
        triggerHeartBeatAnim();
        static uint32_t lastBeatMs = 0;
        uint32_t now = millis();
        if (lastBeatMs > 0) {
          uint32_t delta = now - lastBeatMs;
          if (delta >= (uint32_t)MIN_RR_MS && delta <= (uint32_t)MAX_RR_MS) {
            liveRrMs = delta;
            updateLiveBpmSmooth(60000.0f / (float)delta);
          }
        }
        lastBeatMs = now;
      }
      continue;
    }

    ++ppgSamples;
    if (!livePpgContact) {
      haveBeat = false;
      continue;
    }
    ++contactSamples;
    bvpStats.add(ir);
    if (!checkForBeat(ir)) continue;
    triggerHeartBeatAnim();
    ++beats;
    if (haveBeat) {
      float deltaNom = (ppgSamples - lastBeatIdx) * 10.0f;
      if (deltaNom >= MIN_RR_MS && deltaNom <= MAX_RR_MS && rrCount < MAX_RR) {
        rrBuf[rrCount++] = deltaNom;
        liveRrMs = (uint32_t)deltaNom;
        updateLiveBpmSmooth(60000.0f / deltaNom);
      } else {
        ++rejectedRR;
      }
    }
    lastBeatIdx = ppgSamples;
    haveBeat = true;
  }
}

// Init / retry sensors (NEVER infinite-hang)
void tryInitSensors() {
  if (!ppgOk) {
    ppgOk = initPpg();
    Serial.println(ppgOk ? "PPG OK" : "PPG missing (will retry)");
  }
  if (!mlxOk) {
    mlxOk = mlx.begin();
    Serial.println(mlxOk ? "TEMP OK" : "MLX90614 missing (will retry)");
  }
  if (!mpuOk) {
    mpuOk = initMpu();
    Serial.println(mpuOk ? "MPU OK" : "MPU6050 missing (will retry)");
  }
}

// =============================================================================
// [4] PREPROCESSING
//     60s window ke baad: HRV (from PPG RR), EDA/TEMP/ACC stats, quality gates.
//     Output = 11 features for RF model.
// =============================================================================
void resetWindow() {
  bvpStats.reset();
  edaStats.reset();
  tempStats.reset();
  accStats.reset();
  magStats.reset();
  rrCount = 0;
  ppgSamples = 0;
  contactSamples = 0;
  beats = 0;
  rejectedRR = 0;
  motionSamples = 0;
  accSamples = 0;
  accErrors = 0;
  gsrValid = 0;
  gsrInvalid = 0;
  tempErrors = 0;
  gsrMinADC = 4095;
  gsrMaxADC = 0;
  haveBeat = false;
  lastBeatIdx = 0;
}

void startWindow() {
  if (rfJob.active) return; // wait until background ML finishes
  resetWindow();
  if (ppgOk) ppg.clearFIFO();
  windowStartMs = millis();
  nextAccUs = micros();
  nextGsrUs = nextAccUs;
  nextTempMs = windowStartMs + TEMP_PERIOD_MS;
  windowRunning = true;
  ++runNo;
  if (localPred == PredKind::Waiting || localPred == PredKind::Invalid) {
    setLocalPrediction(PredKind::Waiting, NAN);
  }
  Serial.printf("\nSTART RUN %d (60s) FW=%s heap=%u\n",
                runNo, FW_VERSION, ESP.getFreeHeap());
}

// Builds 11-feature vector + quality; starts chunked RF if ready.
void finishWindowAndStartMl() {
  processPPG();
  windowRunning = false;
  uint32_t elapsed = millis() - windowStartMs;
  if (!elapsed) elapsed = 1;
  float hz = (ppgSamples * 1000.0f) / elapsed;
  float periodMs = ppgSamples ? (float)elapsed / ppgSamples : 10.0f;

  // --- PPG / HRV preprocessing: correct RR intervals, SDNN, RMSSD, BPM ---
  int kept = 0;
  for (int i = 0; i < rrCount; ++i) {
    float corrected = rrBuf[i] * (periodMs / 10.0f);
    if (corrected >= MIN_RR_MS && corrected <= MAX_RR_MS) rrBuf[kept++] = corrected;
    else ++rejectedRR;
  }
  rrCount = kept;

  double meanRR = 0, sdnn = NAN, rmssd = NAN, bpm = NAN;
  for (int i = 0; i < rrCount; ++i) meanRR += rrBuf[i];
  if (rrCount > 0) meanRR /= rrCount;
  if (rrCount >= 2) bpm = 60000.0 / meanRR;
  if (rrCount >= MIN_RR_FOR_HRV) {
    double sdSum = 0, rmssdSum = 0;
    for (int i = 0; i < rrCount; ++i) {
      double d = rrBuf[i] - meanRR;
      sdSum += d * d;
      if (i > 0) {
        double dd = rrBuf[i] - rrBuf[i - 1];
        rmssdSum += dd * dd;
      }
    }
    sdnn = sqrt(sdSum / (rrCount - 1));
    rmssd = sqrt(rmssdSum / (rrCount - 1));
  }

  // --- Quality gates (PPG contact, motion, GSR, TEMP, ACC counts) ---
  float motionFraction = accSamples ? (float)motionSamples / accSamples : 1;
  float contactFraction = ppgSamples ? (float)contactSamples / ppgSamples : 0;
  uint32_t rrAttempts = rrCount + rejectedRR;
  float rrRejectFraction = rrAttempts ? (float)rejectedRR / rrAttempts : 1;
  bool motionBad = motionFraction >= MOTION_REJECT_FRAC;
  bool rrBad = rrAttempts >= 8 && rrRejectFraction >= RR_REJECT_RATIO_MAX;
  bool peakMismatch = isfinite(bpm) && beats > (uint32_t)(bpm * 1.35f + 8.0f);
  bool contactOk = contactFraction >= 0.70f;
  bool hrvValid = contactOk && !motionBad && !rrBad && !peakMismatch &&
                  hz >= 70 && hz <= 130 && rrCount >= MIN_RR_FOR_HRV &&
                  isfinite(bpm) && bpm >= 40 && bpm <= 180 &&
                  isfinite(sdnn) && isfinite(rmssd) && sdnn > 0 && rmssd > 0;
  bool gsrQuality = gsrValid >= 1000;
  bool otherSensorsOk = tempStats.n >= 40 && accSamples >= 2000;

  if (isfinite(bpm)) {
    windowAvgBpm = (float)bpm;
    hasWindowAvgBpm = true;
    updateLiveBpmSmooth((float)bpm);
    liveBpm = windowAvgBpm;
  }

  Serial.printf("\n===== FINAL 60s FEATURES - RUN %d =====\n", runNo);
  Serial.printf("FW: %s\n", FW_VERSION);
  if (edaStats.n) {
    Serial.printf("EDA_Mean: %.6f uS\n", edaStats.mean);
    Serial.printf("EDA_Std: %.6f uS\n", edaStats.stddev());
  } else Serial.println("EDA_Mean/Std: INVALID");
  Serial.printf("TEMP_Mean: %.6f\nTEMP_Std: %.6f\n", tempStats.mean, tempStats.stddev());
  Serial.printf("ACC_Mean: %.6f\nACC_Std: %.6f\n", accStats.mean, accStats.stddev());
  Serial.printf("ACC_Magnitude_Mean: %.6f\nACC_Magnitude_Std: %.6f\n",
                magStats.mean, magStats.stddev());
  if (isfinite(bpm)) Serial.printf("HR_Est_BPM: %.6f\n", bpm);
  else Serial.println("HR_Est_BPM: INVALID");
  if (hrvValid) Serial.printf("HRV_RMSSD: %.6f\nHRV_SDNN: %.6f\n", rmssd, sdnn);
  else Serial.println("HRV_RMSSD/SDNN: INVALID");
  Serial.printf("quality hrv=%s motion=%.3f rrReject=%.3f contact=%.3f gsr=%s\n",
                hrvValid ? "YES" : "NO", motionFraction, rrRejectFraction, contactFraction,
                gsrQuality ? "PASS" : "FAIL");

  // Feature order MUST match training / StressCare_RF_Model.h
  float features[11] = {
      (float)edaStats.mean, (float)edaStats.stddev(),       // GSR
      (float)tempStats.mean, (float)tempStats.stddev(),     // TEMP
      (float)accStats.mean, (float)accStats.stddev(),       // ACC XYZ
      (float)magStats.mean, (float)magStats.stddev(),       // ACC mag
      (float)bpm, (float)rmssd, (float)sdnn};               // PPG HRV

  bool inferenceReady = hrvValid && gsrQuality && otherSensorsOk &&
                        edaStats.n >= 2 && tempStats.n >= 2 &&
                        accStats.n >= 2 && magStats.n >= 2;

  memcpy(lastFeatures, features, sizeof(lastFeatures));
  lastFeaturesValid = inferenceReady;

  if (inferenceReady) {
    // Start background RF — does NOT block loop
    StressCareRF::predictJobBegin(rfJob, features);
    setLocalPrediction(PredKind::Waiting, NAN);
    strncpy(localStressLine, "ML RUNNING", sizeof(localStressLine));
    Serial.println("RF chunked inference started...");
  } else {
    Serial.println("RF SKIPPED: sensor/HRV quality failure");
    setLocalPrediction(PredKind::Invalid, NAN);
    // Offline: still store features + INVALID label when phone disconnected
    if (!deviceConnected && lastFeaturesValid) {
      appendOfflineFeatureRow(lastFeatures, 2, NAN);
    } else if (!deviceConnected) {
      appendOfflineFeatureRow(features, 2, NAN);
      lastFeaturesValid = true;
    }
    if (autoRestart) rfJobPendingRestart = true;
  }

  Serial.printf("Free heap: %u\n", ESP.getFreeHeap());
  Serial.println("EXPERIMENTAL — not medically validated");
  Serial.println("==============================");
}

// =============================================================================
// [5] ML INFERENCE (background chunks in loop)
// =============================================================================
void serviceMlInference() {
  // Still running: do a few trees, then return (keeps OLED/sensors alive)
  if (rfJob.active) {
    if (!StressCareRF::predictJobStep(rfJob, RF_TREES_PER_LOOP)) return;
  } else if (!rfJob.done) {
    // Idle — optional deferred window restart after quality-fail path
    if (rfJobPendingRestart && !windowRunning && uiMode == UiMode::Main) {
      rfJobPendingRestart = false;
      startWindow();
    }
    return;
  }

  // Job just finished (or began invalid) — apply OLED result
  if (rfJob.done) {
    float stressProb = StressCareRF::predictJobResult(rfJob);
    uint8_t offlineLabel = 2;
    float offlineProb = NAN;
    if (isfinite(stressProb)) {
      Serial.printf("RF STRESS PROBABILITY: %.2f%%\n", stressProb * 100.0f);
      Serial.printf("RF PREDICTION: %s\n", stressProb >= 0.5f ? "STRESS" : "NON-STRESS");
      offlineProb = stressProb;
      if (stressProb >= 0.5f) {
        setLocalPrediction(PredKind::Stress, stressProb);
        offlineLabel = 1;
        hapticOn(300);
      } else {
        setLocalPrediction(PredKind::NonStress, stressProb);
        offlineLabel = 0;
      }
    } else {
      Serial.println("RF SKIPPED: invalid model inputs");
      setLocalPrediction(PredKind::Invalid, NAN);
      offlineLabel = 2;
    }
    // BT off → persist features+label only (no raw vitals)
    if (!deviceConnected && lastFeaturesValid) {
      appendOfflineFeatureRow(lastFeatures, offlineLabel, offlineProb);
    }
    rfJob.done = false;
    if (autoRestart && uiMode == UiMode::Main) startWindow();
  }
}

// =============================================================================
// [6] OLED UI
//     - Boot splash
//     - Sensor missing / wear glove screens
//     - Main vitals UI (mock layout + beating heart)
// =============================================================================
void drawBatteryIcon(int16_t x, int16_t y, int pct) {
  display.drawRect(x, y, 14, 8, SH110X_WHITE);
  display.fillRect(x + 14, y + 2, 2, 4, SH110X_WHITE);
  int bars = 0;
  if (pct >= 75) bars = 3;
  else if (pct >= 40) bars = 2;
  else if (pct >= 15) bars = 1;
  for (int i = 0; i < bars; i++) {
    display.fillRect(x + 2 + i * 4, y + 2, 3, 4, SH110X_WHITE);
  }
}

bool initOledWithRetry(uint8_t attempts = 5) {
  for (uint8_t i = 0; i < attempts; i++) {
    if (display.begin(OLED_ADDR, true)) {
      oledReady = true;
      return true;
    }
    delay(80);
  }
  oledReady = false;
  return false;
}

void showBootSplash(const char *line2) {
  if (!oledReady) return;
  display.clearDisplay();
  display.setTextColor(SH110X_WHITE);
  display.setTextSize(1);
  display.setCursor(20, 18);
  display.print("STRESSCARE");
  display.drawRoundRect(10, 34, 108, 18, 3, SH110X_WHITE);
  display.setCursor(16, 39);
  display.print(line2);
  display.display();
}

// Full-screen: I2C sensor(s) not found
void drawSensorMissingScreen() {
  display.clearDisplay();
  display.setTextColor(SH110X_WHITE);
  display.setTextSize(1);
  display.setCursor(4, 0);
  display.print("SENSORS NOT WORKING");
  display.drawLine(0, 10, 127, 10, SH110X_WHITE);
  display.setCursor(0, 16);
  display.print(ppgOk ? "PPG: OK" : "PPG: MISSING");
  display.setCursor(0, 28);
  display.print(mlxOk ? "TEMP: OK" : "TEMP: MISSING");
  display.setCursor(0, 40);
  display.print(mpuOk ? "MOV: OK" : "MOV: MISSING");
  display.setCursor(0, 54);
  display.print("Retrying...");
  display.display();
}

// Full-screen: hardware OK but contact / alignment bad
void drawWearGloveScreen() {
  display.clearDisplay();
  display.setTextColor(SH110X_WHITE);
  display.setTextSize(1);
  display.setCursor(8, 0);
  display.print("WEAR GLOVE");
  display.drawLine(0, 10, 127, 10, SH110X_WHITE);
  display.setCursor(0, 18);
  display.print(healthMsg);
  display.setCursor(0, 32);
  display.print(healthDetail);
  display.setCursor(0, 50);
  display.print("Align sensor & wait");
  display.display();
}

// Full-screen while phone pushes band software (.bin)
void drawUpdatingScreen() {
  display.clearDisplay();
  display.setTextColor(SH110X_WHITE);
  display.setTextSize(1);
  display.setCursor(28, 0);
  display.print("UPDATING");
  display.drawLine(0, 10, 127, 10, SH110X_WHITE);

  display.setCursor(10, 18);
  display.print("Installing update");
  display.setCursor(22, 30);
  display.print("Please wait...");

  uint8_t pct = 0;
  if (otaExpected > 0) {
    uint32_t p = (otaReceived * 100UL) / otaExpected;
    if (p > 100) p = 100;
    pct = (uint8_t)p;
  }

  display.drawRect(8, 46, 112, 10, SH110X_WHITE);
  uint8_t fill = (uint8_t)((pct * 110UL) / 100UL);
  if (fill > 0) display.fillRect(9, 47, fill, 8, SH110X_WHITE);

  display.setCursor(52, 58);
  if (pct < 10) display.print(' ');
  if (pct < 100) display.print(' ');
  display.print(pct);
  display.print('%');
  display.display();
}

// Main vitals UI (header / HR / temp-gsr / status / MOV)
void drawMainUi(uint32_t now) {
  bool heartBig = heartBeatUntilMs != 0 && (int32_t)(now - heartBeatUntilMs) < 0;
  if (!heartBig) heartBeatUntilMs = 0;

  display.clearDisplay();
  display.setTextColor(SH110X_WHITE);

  // --- Header: brand + battery ---
  display.setTextSize(1);
  display.setCursor(0, 1);
  display.print("STRESSCARE");
  int batPct = batteryPercent >= 0 ? batteryPercent : 0;
  drawBatteryIcon(86, 1, batteryPercent >= 0 ? batPct : 0);
  if (batteryPercent >= 0) {
    display.setCursor(batPct >= 10 ? 104 : 110, 1);
    display.print(batPct);
    display.print('%');
  } else {
    display.setCursor(104, 1);
    display.print("--%");
  }
  display.drawLine(0, 11, 127, 11, SH110X_WHITE);

  // --- Middle left: heart + BPM (PPG) ---
  display.drawLine(63, 12, 63, 40, SH110X_WHITE);
  if (heartBig) display.drawBitmap(1, 13, ICON_HEART_LG, 20, 16, SH110X_WHITE);
  else display.drawBitmap(3, 15, ICON_HEART_SM, 16, 14, SH110X_WHITE);
  int16_t hx = heartBig ? 4 : 5;
  int16_t hy = heartBig ? 20 : 21;
  display.drawLine(hx, hy, hx + 3, hy, SH110X_BLACK);
  display.drawLine(hx + 3, hy, hx + 5, hy - 4, SH110X_WHITE);
  display.drawLine(hx + 5, hy - 4, hx + 7, hy + 5, SH110X_WHITE);
  display.drawLine(hx + 7, hy + 5, hx + 9, hy, SH110X_WHITE);
  display.drawLine(hx + 9, hy, hx + 12, hy, SH110X_BLACK);

  display.setTextSize(2);
  display.setCursor(26, 14);
  if (liveBpm > 0) {
    int bpm = (int)(liveBpm + 0.5f);
    if (bpm > 999) bpm = 999;
    if (bpm < 100) display.print(' ');
    display.print(bpm);
  } else {
    display.print("--");
  }
  display.setTextSize(1);
  display.setCursor(34, 32);
  display.print("BPM");

  // --- Middle right: TEMP + GSR ---
  display.drawBitmap(67, 13, ICON_THERMO, 8, 14, SH110X_WHITE);
  display.setCursor(77, 16);
  if (isfinite(liveTempC) && liveTempOk) {
    display.print(liveTempC, 1);
    display.print('C');
  } else {
    display.print("--.-C");
  }
  display.drawBitmap(67, 28, ICON_DROP, 8, 12, SH110X_WHITE);
  display.setCursor(77, 30);
  display.print("GSR ");
  if (isfinite(liveGsrUs) && liveGsrContact) display.print(liveGsrUs, 1);
  else display.print("--");

  display.drawLine(0, 41, 127, 41, SH110X_WHITE);

  // --- Bottom: prediction / analyzing + progress + MOV ---
  display.drawRoundRect(0, 43, 93, 20, 3, SH110X_WHITE);
  display.drawLine(4, 52, 7, 52, SH110X_WHITE);
  display.drawLine(7, 52, 9, 46, SH110X_WHITE);
  display.drawLine(9, 46, 11, 56, SH110X_WHITE);
  display.drawLine(11, 56, 13, 50, SH110X_WHITE);
  display.drawLine(13, 50, 18, 50, SH110X_WHITE);

  char statusLine[14];
  if (offlineNearFull && !deviceConnected) {
    strncpy(statusLine, "CONNECT PHONE", sizeof(statusLine));
  } else if (rfJob.active) {
    strncpy(statusLine, "ML RUNNING", sizeof(statusLine));
  } else if (localPred == PredKind::Stress && isfinite(localStressProb)) {
    snprintf(statusLine, sizeof(statusLine), "STRESS %.0f%%", localStressProb * 100.0f);
  } else if (localPred == PredKind::NonStress) {
    strncpy(statusLine, "NO STRESS", sizeof(statusLine));
  } else if (localPred == PredKind::Invalid) {
    strncpy(statusLine, "INVALID", sizeof(statusLine));
  } else if (windowRunning) {
    strncpy(statusLine, "ANALYZING...", sizeof(statusLine));
  } else {
    strncpy(statusLine, "PLEASE WAIT", sizeof(statusLine));
  }
  statusLine[sizeof(statusLine) - 1] = '\0';
  display.setCursor(20, 45);
  display.print(statusLine);

  display.drawRect(20, 55, 64, 5, SH110X_WHITE);
  uint8_t fill = 0;
  if (rfJob.active) {
    fill = (uint8_t)((rfJob.treeIndex * 62UL) / StressCareRF::TREE_COUNT);
  } else if (windowRunning) {
    uint32_t e = now - windowStartMs;
    if (e > WINDOW_MS) e = WINDOW_MS;
    fill = (uint8_t)((e * 62UL) / WINDOW_MS);
  } else if (localPred == PredKind::Stress || localPred == PredKind::NonStress) {
    fill = 62;
  }
  if (fill > 0) display.fillRect(21, 56, fill, 3, SH110X_WHITE);

  display.setCursor(94, 48);
  display.print("MOV");
  display.setCursor(94, 57);
  display.print(liveMotion);

  display.display();
}

// Decide which UI mode + refresh OLED
void updateHealthAndUiMode() {
  // Band software / model install in progress — never show Wear Glove
  if (otaActive) {
    uiMode = UiMode::Updating;
    return;
  }

  // Super-admin bypass: show main vitals even if contact/filters fail
  if (bypassSensorFilters) {
    uiMode = UiMode::Main;
    healthOkSinceMs = healthOkSinceMs ? healthOkSinceMs : millis();
    return;
  }

  if (!sensorsHardwareOk()) {
    uiMode = UiMode::SensorMissing;
    healthOkSinceMs = 0;
    return;
  }

  // Prefer specific misaligned sensor message
  if (!livePpgContact) {
    strncpy(healthMsg, "PPG not aligned", sizeof(healthMsg));
    strncpy(healthDetail, "Finger on heart sensor", sizeof(healthDetail));
    uiMode = UiMode::WearGlove;
    healthOkSinceMs = 0;
    return;
  }
  if (!liveGsrContact) {
    strncpy(healthMsg, "GSR not aligned", sizeof(healthMsg));
    strncpy(healthDetail, "Skin contact on GSR pads", sizeof(healthDetail));
    uiMode = UiMode::WearGlove;
    healthOkSinceMs = 0;
    return;
  }
  if (!liveTempOk) {
    strncpy(healthMsg, "TEMP not aligned", sizeof(healthMsg));
    strncpy(healthDetail, "Sensor toward skin", sizeof(healthDetail));
    uiMode = UiMode::WearGlove;
    healthOkSinceMs = 0;
    return;
  }
  if (strcmp(liveMotion, "ERROR") == 0) {
    strncpy(healthMsg, "MOV not working", sizeof(healthMsg));
    strncpy(healthDetail, "Check MPU6050 wiring", sizeof(healthDetail));
    uiMode = UiMode::WearGlove;
    healthOkSinceMs = 0;
    return;
  }

  if (healthOkSinceMs == 0) healthOkSinceMs = millis();
  if ((uint32_t)(millis() - healthOkSinceMs) >= HEALTH_STABLE_MS) {
    uiMode = UiMode::Main;
  } else {
    uiMode = UiMode::WearGlove;
    strncpy(healthMsg, "Sensors OK", sizeof(healthMsg));
    strncpy(healthDetail, "Hold still...", sizeof(healthDetail));
  }
}

void updateOled() {
  if (!oledReady) return;
  uint32_t now = millis();
  bool heartBig = heartBeatUntilMs != 0 && (int32_t)(now - heartBeatUntilMs) < 0;
  uint32_t interval = (uiMode == UiMode::Main && heartBig) ? OLED_BEAT_INTERVAL_MS : OLED_INTERVAL_MS;
  if (!oledForceRedraw && (uint32_t)(now - lastOledMs) < interval) return;
  oledForceRedraw = false;
  lastOledMs = now;

  if (uiMode == UiMode::Updating || otaActive) {
    drawUpdatingScreen();
  } else if (uiMode == UiMode::SensorMissing) {
    drawSensorMissingScreen();
  } else if (uiMode == UiMode::WearGlove) {
    drawWearGloveScreen();
  } else {
    drawMainUi(now);
  }
}

// =============================================================================
// [7] BLE
// =============================================================================
void sendBleTelemetry() {
  if (!deviceConnected || !pCharacteristic) return;

  char tempText[16];
  if (isfinite(liveTempC) && liveTempOk) snprintf(tempText, sizeof(tempText), "%.1f", liveTempC);
  else strncpy(tempText, "ERROR", sizeof(tempText));

  char gsrText[16];
  if (isfinite(liveGsrUs) && liveGsrContact) snprintf(gsrText, sizeof(gsrText), "%.1f", liveGsrUs);
  else strncpy(gsrText, "0.0", sizeof(gsrText));

  // Device ML fields for phone dual-compare (super-admin)
  const char *dml =
      localPred == PredKind::Stress     ? "STRESS"
      : localPred == PredKind::NonStress ? "NOSTRESS"
      : localPred == PredKind::Invalid   ? "INV"
                                         : "WAIT";
  int dpPct = (isfinite(localStressProb) ? (int)lroundf(localStressProb * 100.0f) : -1);

  char packet[192];
  snprintf(packet, sizeof(packet),
           "BPM:%d,TEMP:%s,GSR:%s,ACC:%.2f,AX:%.2f,AY:%.2f,AZ:%.2f,IR:%ld,RR:%lu,MOV:%s,BAT:%d,FW:%s,DML:%s,DP:%d",
           (int)liveBpm, tempText, gsrText, liveMag, liveAx, liveAy, liveAz,
           liveIr, (unsigned long)liveRrMs, liveMotion,
           batteryPercent >= 0 ? batteryPercent : 0, FW_VERSION, dml, dpPct);

  pCharacteristic->setValue((uint8_t *)packet, strlen(packet));
  pCharacteristic->notify();
}

class MyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *server) override {
    deviceConnected = true;
    Serial.println("Mobile App Connected via BLE!");
  }
  void onDisconnect(BLEServer *server) override {
    deviceConnected = false;
    phoneStressLabel[0] = '\0';
    phoneStressMs = 0;
    Serial.println("Mobile App Disconnected.");
    server->startAdvertising();
  }
};

class MyCharacteristicCallbacks : public BLECharacteristicCallbacks {
  // Mobile only sends: ML:STRESSED | ML:NO_STRESS | ML:PLEASE_WAIT
  // Diagnostic only — OLED uses local RF, not this label.
  void applyPhoneLabel(String label) {
    label.trim();
    label.toUpperCase();
    label.replace('_', ' ');  // NO_STRESS -> NO STRESS

    if (label == "NO STRESS" || label == "NOSTRESS") {
      label = "NO STRESS";
    } else if (label == "PLEASE WAIT" || label == "PLEASEWAIT") {
      label = "PLEASE WAIT";
    } else if (label == "STRESSED" || label == "STRESS") {
      label = "STRESSED";
    } else {
      return;  // ignore unknown
    }

    label.toCharArray(phoneStressLabel, sizeof(phoneStressLabel));
    phoneStressMs = millis();
    Serial.print("Phone ML (diag only): ");
    Serial.println(phoneStressLabel);
  }

  bool applyPhoneTime(String cmd) {
    int timeIdx = cmd.indexOf("TIME:");
    if (timeIdx < 0) return false;
    String t = cmd.substring(timeIdx + 5);
    t.trim();
    int c1 = t.indexOf(':');
    int c2 = t.indexOf(':', c1 + 1);
    if (c1 < 0 || c2 < 0) return false;
    syncPhoneTime((unsigned)t.substring(0, c1).toInt(),
                  (unsigned)t.substring(c1 + 1, c2).toInt(),
                  (unsigned)t.substring(c2 + 1).toInt());
    return true;
  }

  void onWrite(BLECharacteristic *characteristic) override {
    String cmd = characteristic->getValue();
    if (cmd.length() == 0) {
      uint8_t *data = characteristic->getData();
      size_t len = characteristic->getLength();
      if (data && len) {
        cmd = "";
        for (size_t i = 0; i < len; i++) cmd += (char)data[i];
      }
    }
    if (!cmd.length()) return;
    cmd.trim();
    String cmdUpper = cmd;
    cmdUpper.toUpperCase();
    Serial.print("BLE <- ");
    Serial.println(cmdUpper);

    // App commands: BUZZ:ON/OFF | TIME:HH:MM:SS | ML:... | CFG:BYPASS:ON/OFF
    if (cmdUpper.startsWith("BUZZ:ON")) { hapticOn(5000); return; }
    if (cmdUpper.startsWith("BUZZ:OFF")) {
      digitalWrite(HAPTIC_PIN, LOW);
      hapticUntilMs = 0;
      return;
    }
    if (cmdUpper.startsWith("CFG:BYPASS:ON")) {
      bypassSensorFilters = true;
      oledForceRedraw = true;
      Serial.println("Bypass sensor filters ON");
      return;
    }
    if (cmdUpper.startsWith("CFG:BYPASS:OFF")) {
      bypassSensorFilters = false;
      healthOkSinceMs = 0;
      oledForceRedraw = true;
      Serial.println("Bypass sensor filters OFF");
      return;
    }
    if (cmdUpper.startsWith("SYNC:START")) {
      beginOfflineSync();
      return;
    }
    if (cmdUpper.startsWith("SYNC:DONE")) {
      clearOfflineStore();
      offlineSyncActive = false;
      notifyBleLine("OFF:CLEARED");
      return;
    }
    // OTA:BEGIN,<size>,<crc32> | OTA:END | OTA:ABORT
    if (cmdUpper.startsWith("OTA:BEGIN,")) {
      int c1 = cmdUpper.indexOf(',');
      int c2 = cmdUpper.indexOf(',', c1 + 1);
      if (c1 > 0 && c2 > c1) {
        size_t sz = (size_t)strtoul(cmdUpper.substring(c1 + 1, c2).c_str(), nullptr, 10);
        uint32_t crc = (uint32_t)strtoul(cmdUpper.substring(c2 + 1).c_str(), nullptr, 16);
        otaBegin(sz, crc);
      } else {
        otaAbort("bad_begin");
      }
      return;
    }
    if (cmdUpper.startsWith("OTA:END")) {
      otaFinish();
      return;
    }
    if (cmdUpper.startsWith("OTA:ABORT")) {
      otaAbort("abort");
      return;
    }
    if (applyPhoneTime(cmdUpper)) return;

    int mlIdx = cmdUpper.indexOf("ML:");
    if (mlIdx >= 0) applyPhoneLabel(cmdUpper.substring(mlIdx + 3));
  }
};

class MyOtaDataCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *characteristic) override {
    if (!otaActive) return;
    uint8_t *data = characteristic->getData();
    size_t len = characteristic->getLength();
    if (data && len) otaWriteChunk(data, len);
  }
};

void setupBle() {
  BLEDevice::init("STRESSCARE_BAND");
  BLEDevice::setMTU(185);
  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  BLEService *pService = pServer->createService(SERVICE_UUID);
  pCharacteristic = pService->createCharacteristic(
      CHARACTERISTIC_UUID,
      BLECharacteristic::PROPERTY_READ |
          BLECharacteristic::PROPERTY_NOTIFY |
          BLECharacteristic::PROPERTY_WRITE |
          BLECharacteristic::PROPERTY_WRITE_NR);
  pCharacteristic->setCallbacks(new MyCharacteristicCallbacks());
  pCharacteristic->addDescriptor(new BLE2902());
  pCharacteristic->setValue("Init");

  pCommandCharacteristic = pService->createCharacteristic(
      COMMAND_CHARACTERISTIC_UUID,
      BLECharacteristic::PROPERTY_WRITE |
          BLECharacteristic::PROPERTY_WRITE_NR);
  pCommandCharacteristic->setCallbacks(new MyCharacteristicCallbacks());
  pCommandCharacteristic->setValue("");

  pOtaDataCharacteristic = pService->createCharacteristic(
      OTA_DATA_CHARACTERISTIC_UUID,
      BLECharacteristic::PROPERTY_WRITE |
          BLECharacteristic::PROPERTY_WRITE_NR);
  pOtaDataCharacteristic->setCallbacks(new MyOtaDataCallbacks());
  pOtaDataCharacteristic->setValue("");

  pService->start();
  BLEAdvertising *pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setScanResponse(true);
  pAdvertising->setMinPreferred(0x06);
  pAdvertising->setMinPreferred(0x12);
  BLEDevice::startAdvertising();
  bleReady = true;
  Serial.println("BLE active: STRESSCARE_BAND");
}

// =============================================================================
// [8] SETUP / LOOP
//     Boot order: OLED first → sensors (no hang) → BLE → loop
// =============================================================================
void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(HAPTIC_PIN, OUTPUT);
  digitalWrite(HAPTIC_PIN, LOW);
  analogReadResolution(12);
  analogSetPinAttenuation(GSR_PIN, ADC_11db);
  analogSetPinAttenuation(BATTERY_PIN, ADC_11db);

  spiffsOk = SPIFFS.begin(true);
  if (spiffsOk) {
    refreshOfflineCount();
    Serial.printf("SPIFFS OK offline_rows=%u\n", (unsigned)offlineRowCount);
  } else {
    Serial.println("SPIFFS mount failed — offline feat store disabled");
  }

  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(100000);
  Wire.setTimeOut(50);

  // 1) OLED first (retry) — user always sees something if panel works
  uiMode = UiMode::Boot;
  if (initOledWithRetry(5)) {
    showBootSplash("OLED ready");
    delay(200);
    showBootSplash("Starting sensors");
  } else {
    Serial.println("OLED init failed — continuing headless");
  }

  // 2) Sensors — never while(true); missing ones retry in loop
  tryInitSensors();
  if (oledReady) {
    if (sensorsHardwareOk()) showBootSplash("Sensors OK");
    else showBootSplash("Check sensors");
    delay(250);
  }

  // 3) Battery + prediction defaults + BLE
  readBattery();
  setLocalPrediction(PredKind::Waiting, NAN);
  setupBle();

  nextAccUs = micros();
  nextGsrUs = nextAccUs;
  nextTempMs = millis() + TEMP_PERIOD_MS;
  lastBatMs = millis();
  lastSensorRetryMs = millis();
  bootMs = millis();
  rfJob.active = false;
  rfJob.done = false;

  Serial.println();
  Serial.println("STRESSCARE RF11 + OLED + BLE");
  Serial.printf("FW=%s trees=%u nodes=%lu\n", FW_VERSION,
                (unsigned)StressCareRF::TREE_COUNT,
                (unsigned long)StressCareRF::NODE_COUNT);
  Serial.printf("Flash=%u FreeHeap=%u\n", ESP.getFlashChipSize(), ESP.getFreeHeap());
  Serial.println("Pins: SDA21 SCL22 GSR34 HAPTIC25 BAT35");
  Serial.println("Serial: START | AUTO | STOP | VER");
}

void loop() {
  serviceHaptic();
  serviceMlInference(); // background RF chunks
  serviceOfflineSync(); // feature+label dump while phone pulls

  // Serial commands
  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    cmd.toUpperCase();
    if (cmd == "STOP") autoRestart = false;
    else if (!windowRunning && !rfJob.active && cmd == "START") {
      autoRestart = false;
      startWindow();
    } else if (!windowRunning && !rfJob.active && cmd == "AUTO") {
      autoRestart = true;
      startWindow();
    } else if (cmd == "VER" || cmd == "VERSION") {
      Serial.printf("FW_VERSION=%s\n", FW_VERSION);
    }
  }

  uint32_t nowMs = millis();
  uint32_t nowUs = micros();

  // Retry missing I2C sensors periodically
  if (!sensorsHardwareOk() && (uint32_t)(nowMs - lastSensorRetryMs) >= SENSOR_RETRY_MS) {
    lastSensorRetryMs = nowMs;
    tryInitSensors();
  }

  // --- SENSOR SAMPLING (only if that sensor inited) ---
  if ((uint32_t)(nowMs - lastBatMs) >= BAT_PERIOD_MS) {
    lastBatMs = nowMs;
    readBattery();
  }

  processPPG(); // PPG / HR

  if ((int32_t)(nowUs - nextAccUs) >= 0) {
    nextAccUs += ACC_PERIOD_US;
    if (!readAcceleration()) {
      if (windowRunning) ++accErrors;
      strncpy(liveMotion, "ERROR", sizeof(liveMotion));
    }
  }

  if ((int32_t)(nowUs - nextGsrUs) >= 0) {
    nextGsrUs += GSR_PERIOD_US;
    readGSR();
  }

  if ((int32_t)(nowMs - nextTempMs) >= 0) {
    nextTempMs += TEMP_PERIOD_MS;
    readTemperature();
  }

  // UI mode from live health
  updateHealthAndUiMode();

  // 60s window only on Main UI (glove OK) and not during ML
  if (uiMode == UiMode::Main && !rfJob.active) {
    if (!windowRunning) {
      if (runNo == 0 && (uint32_t)(nowMs - bootMs) >= 5000) startWindow();
      else if (rfJobPendingRestart) {
        rfJobPendingRestart = false;
        startWindow();
      }
    } else if ((uint32_t)(nowMs - windowStartMs) >= WINDOW_MS) {
      finishWindowAndStartMl();
    }
  } else if (windowRunning && uiMode != UiMode::Main) {
    // Lost contact mid-window — stop cleanly, show INVALID
    windowRunning = false;
    setLocalPrediction(PredKind::Invalid, NAN);
  }

  if (bleReady && (uint32_t)(nowMs - lastBLETime) >= BLE_INTERVAL_MS) {
    lastBLETime = nowMs;
    sendBleTelemetry();
  }

  updateOled();
}
