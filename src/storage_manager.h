#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>

// ============================================================================
//  Gestión de pacientes / expedientes / historial sobre tarjeta microSD
//
//  Estructura de archivos:
//    /patients/index.json           -> lista ligera {id, nombre, fechaAlta}
//    /patients/<id>.json            -> expediente completo del paciente
//    /patients/<id>_history.jsonl   -> una línea JSON por medición (append-only)
// ============================================================================

class StorageManager {
public:
    bool begin();                                  // monta la SD, crea carpetas si faltan
    bool isReady() const { return _ready; }

    // Pacientes / expedientes
    String createPatient(JsonDocument& patientData); // retorna el id generado
    bool   updatePatient(const String& id, JsonDocument& patientData);
    bool   getPatient(const String& id, JsonDocument& out);
    bool   getPatientIndex(JsonDocument& out);       // lista para la pantalla de selección
    bool   deletePatient(const String& id);

    // Historial de mediciones (ECG resumido, signos vitales manuales/automáticos)
    bool   appendMeasurement(const String& patientId, JsonDocument& measurement);
    bool   getHistory(const String& patientId, JsonDocument& out, int limit = 200);

private:
    bool _ready = false;
    String nextPatientId();
};

extern StorageManager storageManager;
