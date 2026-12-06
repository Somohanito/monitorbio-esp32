#include "spo2_module.h"
#include <Wire.h>
#include "MAX30105.h"
#include "heartRate.h"

SpO2Module spo2Module;

static MAX30105 particleSensor;
static uint8_t  s_beatCount = 0;
static float    s_irBaseline = 0;
static float    s_irPrevFiltered = 0;
static bool     s_irPeakArmed = false;

static float calcSpO2Window(const uint32_t* irBuf, const uint32_t* redBuf, uint16_t count) {
    if (count < 15) return 0;

    uint32_t irMax = 0, irMin = UINT32_MAX;
    uint32_t redMax = 0, redMin = UINT32_MAX;
    double irSum = 0, redSum = 0;

    for (uint16_t i = 0; i < count; i++) {
        irMax = max(irMax, irBuf[i]);
        irMin = min(irMin, irBuf[i]);
        redMax = max(redMax, redBuf[i]);
        redMin = min(redMin, redBuf[i]);
        irSum += irBuf[i];
        redSum += redBuf[i];
    }

    double irDC = irSum / count;
    double redDC = redSum / count;
    double irAC = irMax - irMin;
    double redAC = redMax - redMin;

    if (irDC <= 0 || redDC <= 0 || irAC <= 0) return 0;

    double R = (redAC / redDC) / (irAC / irDC);
    float spo2 = 110.0f - 25.0f * (float)R;
    if (spo2 > 100.0f) spo2 = 100.0f;
    if (spo2 < 0.0f) spo2 = 0.0f;
    return spo2;
}

bool SpO2Module::begin(VitalsCallback callback) {
    _callback = callback;
    Wire.begin();

    if (!particleSensor.begin(Wire, I2C_SPEED_FAST)) {
        Serial.println("[SpO2] MAX30102 no detectado en el bus I2C (SDA/SCL)");
        return false;
    }

    byte ledBrightness = 60;
    byte sampleAverage = 4;
    byte ledMode       = 2;
    int  sampleRate    = 100;
    int  pulseWidth    = 411;
    int  adcRange      = 4096;

    particleSensor.setup(ledBrightness, sampleAverage, ledMode,
                          sampleRate, pulseWidth, adcRange);

    Serial.println("[SpO2] MAX30102 listo");
    return true;
}

float SpO2Module::calculateSpO2() {
    return calcSpO2Window(_irBuffer, _redBuffer, SPO2_SAMPLE_WINDOW);
}

void SpO2Module::update() {
    uint32_t now = millis();

    if (now - _lastSampleMs < SPO2_SAMPLE_INTERVAL_MS) return;
    _lastSampleMs = now;

    long irValue = particleSensor.getIR();
    long redValue = particleSensor.getRed();

    _lastReading.fingerDetected = (irValue > SPO2_FINGER_MIN_IR);

    if (!_lastReading.fingerDetected) {
        _lastReading.validReading = false;
        _lastReading.bpm = 0;
        _lastReading.spo2 = 0;
        _bufferIndex = 0;
        _bufferFilled = false;
        _lastBeatMs = 0;
        _rateSpot = 0;
        _currentBpm = 0;
        s_beatCount = 0;
        s_irBaseline = 0;
        s_irPrevFiltered = 0;
        s_irPeakArmed = false;
    } else {
        if (s_irBaseline == 0) {
            s_irBaseline = (float)irValue;
        } else {
            s_irBaseline = 0.95f * s_irBaseline + 0.05f * (float)irValue;
        }
        float acSignal = (float)irValue - s_irBaseline;

        bool beatHit = checkForBeat(irValue);
        if (!beatHit) {
            if (acSignal > 120.0f && s_irPrevFiltered <= 120.0f && !s_irPeakArmed) {
                s_irPeakArmed = true;
                beatHit = true;
            } else if (acSignal < 0.0f) {
                s_irPeakArmed = false;
            }
        }
        s_irPrevFiltered = acSignal;

        if (beatHit) {
            if (_lastBeatMs == 0) {
                _lastBeatMs = now;
            } else {
                long delta = now - _lastBeatMs;
                if (delta >= 320 && delta <= 1600) {
                    _lastBeatMs = now;
                    float bpm = 60000.0f / (float)delta;
                    _beatsArray[_rateSpot] = bpm;
                    _rateSpot = (_rateSpot + 1) % RATE_ARRAY_SIZE;
                    if (s_beatCount < RATE_ARRAY_SIZE) s_beatCount++;

                    float sum = 0;
                    for (uint8_t i = 0; i < s_beatCount; i++) {
                        sum += _beatsArray[i];
                    }
                    _currentBpm = sum / s_beatCount;
                } else if (delta > 1600) {
                    _lastBeatMs = now;
                }
            }
        }

        _irBuffer[_bufferIndex] = irValue;
        _redBuffer[_bufferIndex] = redValue;
        _bufferIndex++;

        if (_bufferIndex >= SPO2_SAMPLE_WINDOW) {
            _bufferIndex = 0;
            _bufferFilled = true;
        }

        uint16_t availableSamples = _bufferFilled ? SPO2_SAMPLE_WINDOW : _bufferIndex;
        if (availableSamples >= 25) {
            float spo2Val = calcSpO2Window(_irBuffer, _redBuffer, availableSamples);
            _lastReading.spo2 = spo2Val;
            _lastReading.bpm = _currentBpm;
            _lastReading.validReading = (spo2Val >= 80.0f && spo2Val <= 100.0f);
        }
    }

    if (now - _lastReportMs >= SPO2_REPORT_INTERVAL_MS) {
        _lastReportMs = now;
        if (_callback) _callback(_lastReading);
    }
}

VitalsReading SpO2Module::getLastReading() const {
    return _lastReading;
}