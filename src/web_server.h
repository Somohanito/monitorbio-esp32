#pragma once
#include <Arduino.h>

// ============================================================================
//  Servidor web (puerto 80, archivos estáticos + API REST) y
//  WebSocket (puerto 81, streaming de ECG + vitales en tiempo real)
// ============================================================================

class MonitorWebServer {
public:
    void begin();
    void loop();  // procesa clientes WebSocket

    // Llamado por ecg_module cuando hay un lote nuevo de muestras
    void broadcastEcgBatch(const uint16_t* samples, size_t count, bool leadsOff, int bpm);

    // Llamado cuando cambian vitales manuales/automáticos (SpO2, temp, etc.)
    void broadcastVitals(const String& jsonPayload);
};

extern MonitorWebServer monitorWebServer;
