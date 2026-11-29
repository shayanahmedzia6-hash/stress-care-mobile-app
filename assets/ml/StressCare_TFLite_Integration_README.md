# StressCare — TFLite Mobile Integration README

## Purpose
This handoff is for integrating the **binary Stress / Non-stress** TensorFlow Lite model into the **React Native Expo** mobile application. Inference runs **on the phone**, not on the ESP32-S3.

## Files to hand over
Place these files from the **Colab `/content/output/` folder** together in one ZIP:

- `stresscare_binary_60s.tflite` — trained TensorFlow Lite model
- `scaler.json` — exact training-time scaling parameters
- `features.json` — exact feature names and order
- `evaluation.json` — test evaluation report
- `test_predictions.csv` — optional, if generated

**Do not use `StressCare_TFLite_Starter.zip` as the model handoff**: that is the training starter package, not the trained model.

## Model and evaluation
- Task: binary classification, label `0 = Non-stress`, `1 = Stress`.
- Window: **60 seconds, fixed, non-overlapping** (not sliding).
- Dataset: original WESAD processed data, 704 windows from 15 participants.
- Train / validation / test: 427 / 138 / 139 original windows, with separate participants in each split.
- SMOTE: training subset only; 662 resampled training rows.
- Reported WESAD test accuracy: **97.84%** (136/139).
- Stress precision: **96.67%**, recall: **93.55%**, F1: **95.08%**.
- Confusion matrix (rows actual [Non-stress, Stress], columns predicted [Non-stress, Stress]): `[[107,1],[2,29]]`.
- **Not yet validated on the actual StressCare wearable.** Do not represent these metrics as real-world or clinical accuracy.

## Hardware-to-mobile data flow
1. ESP32-S3 samples sensors and transmits data over BLE.
2. Mobile app buffers exactly one **60-second non-overlapping window** of timestamped, quality-checked sensor data.
3. App computes **all model-required features**, in the exact order specified in `features.json`.
4. App applies **exactly** the scaler parameters in `scaler.json` (do not recompute normalization from phone data).
5. App sends the correctly shaped `float32` tensor to the TFLite runtime.
6. App interprets the output using the **verified model output shape, activation and decision threshold**. Do not assume a two-class vector or a 0.5 threshold without inspecting the model/training script.
7. App displays and stores the prediction, timestamp, model version, window quality and input feature values (e.g. in SQLite).
8. Optionally send the predicted label back to ESP32-S3 over BLE for OLED / haptic feedback.

## React Native Expo notes
- Native TFLite runtimes generally require an **Expo development build / custom dev client**; **Expo Go is not sufficient** for arbitrary native modules.
- Select a maintained React Native TFLite runtime compatible with the project's Expo SDK and architecture; verify Android/iOS build support before integration.
- Verify model input/output tensor shapes and types using a TFLite interpreter or model inspection script before wiring UI.
- Test inference on a known **preprocessed test window** against Colab's output before testing live BLE data.

## Critical compatibility warning
The training model expects **13 physiological features**, not the ESP32's raw BLE fields. The current BLE fields (`BPM`, `GSR`, `TEMP`, `ACC`, `AX`, `AY`, `AZ`, `IR`, `MOV`) are **not automatically equivalent** to the WESAD-derived features.

- **BVP** features from WESAD cannot be reconstructed by treating one IR sample per second as a BVP waveform.
- **HRV** needs accurate beat-to-beat intervals from sufficiently frequent, high-quality PPG sampling. One BPM reading per second is insufficient.
- **GSR/EDA** scales and **temperature** measurement sites/units may differ from WESAD; calibration and domain validation are needed.
- Do **not** fill unavailable features with arbitrary zeros or substitute raw IR for BVP. If the app cannot calculate all features compatibly, retrain an appropriately matched feature set before relying on predictions.

## Developer acceptance checklist
- [ ] All four required files included and readable
- [ ] Exact ordered features and scaler schema inspected
- [ ] Input/output tensor shape, dtype, and output threshold verified
- [ ] Expo development build runs the TFLite model offline
- [ ] Known Colab test vector gives matching TFLite prediction on mobile
- [ ] Fixed 60-second window logic implemented with missing-data checks
- [ ] All 13 features can be calculated validly, or model is retrained
- [ ] Live wearable validation completed before making accuracy claims

## How to create the handoff ZIP in Colab
```python
import shutil
from google.colab import files
shutil.make_archive('/content/StressCare_TFLite_Model', 'zip', '/content/output')
files.download('/content/StressCare_TFLite_Model.zip')
```

This README was prepared from the evaluation metrics supplied by the project team. Exact `features.json`, `scaler.json`, and `.tflite` file contents were not available for inspection here, so their tensor/scaler formats must be verified during integration.
