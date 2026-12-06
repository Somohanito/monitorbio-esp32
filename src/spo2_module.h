#pragma once
#include <Arduino.h>
#include <functional>
#include "config.h"

// Lectura consolidada de FC + SpO2 en un momento dado.
struct VitalsReading {
    float bpm;
    float spo2;
    bool  fingerDetected;
    bool  validReading;
};

// Callback invocado periódicamente con la última lectura disponible
// (se dispara aunque no haya dedo puesto, para poder reflejar ese
// estado en la interfaz también).
using VitalsCallback = std::function<void(const VitalsReading& reading)>;

class SpO2Module {
public:
    // Inicializa el MAX30102 por I2C. Devuelve false si no se detecta
    // el sensor en el bus (revisa cableado SDA/SCL).
    bool begin(VitalsCallback callback);

    // Debe llamarse en cada loop(); internamente decide cuándo muestrear
    // el sensor y cuándo invocar el callback (no en cada llamada).
    void update();

    VitalsReading getLastReading() const;

private:
    float calculateSpO2();

    VitalsCallback _callback;
    VitalsReading  _lastReading = {0, 0, false, false};

    uint32_t _lastSampleMs  = 0;
    uint32_t _lastReportMs  = 0;
    uint32_t _lastBeatMs    = 0;

    static const uint8_t RATE_ARRAY_SIZE = 4;
    float   _beatsArray[RATE_ARRAY_SIZE] = {0};
    uint8_t _rateSpot = 0;
    float   _currentBpm = 0;

    uint32_t _irBuffer[SPO2_SAMPLE_WINDOW];
    uint32_t _redBuffer[SPO2_SAMPLE_WINDOW];
    uint16_t _bufferIndex = 0;
    bool     _bufferFilled = false;
};

extern SpO2Module spo2Module;