#pragma once
#include <Arduino.h>
#include <functional>
#include "config.h"

// Callback invocado cada vez que hay un lote de muestras de ECG listo.
// samples: valores crudos del ADC (0-4095), leadsOff: true si los electrodos
// están desconectados (LO+ o LO- en HIGH).
using EcgBatchCallback = std::function<void(const uint16_t* samples, size_t count, bool leadsOff)>;

class EcgModule {
public:
    void begin(EcgBatchCallback callback);
    void update();              // llamar en cada loop(); vacía el buffer si hay datos listos
    bool isLeadsOff() const;
    int  getLastBpm() const;    // estimación simple de BPM por detección de picos

private:
    static void IRAM_ATTR onTimer();
    void processSample(uint16_t raw);
    void detectPeak(uint16_t raw, uint32_t nowMs);

    EcgBatchCallback _callback;
};

extern EcgModule ecgModule;
