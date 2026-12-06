#include "storage_manager.h"
#include "config.h"
#include <SD.h>
#include <SPI.h>
#include <LittleFS.h>
#include <FS.h>

StorageManager storageManager;

static fs::FS* s_fs = &SD;

bool StorageManager::begin() {
    if (SD.begin(PIN_SD_CS)) {
        s_fs = &SD;
        Serial.println("[SD] Tarjeta microSD montada correctamente");
    } else {
        Serial.println("[SD] No disponible, intentando respaldo en LittleFS...");
        if (!LittleFS.begin(false) && !LittleFS.begin(true)) {
            Serial.println("[Storage] ERROR: ni microSD ni LittleFS disponibles");
            _ready = false;
            return false;
        }
        s_fs = &LittleFS;
        Serial.println("[Storage] Respaldo activo en LittleFS");
    }

    if (!s_fs->exists(SD_PATH_PATIENTS)) {
        s_fs->mkdir(SD_PATH_PATIENTS);
    }
    if (!s_fs->exists(SD_PATH_INDEX)) {
        File f = s_fs->open(SD_PATH_INDEX, FILE_WRITE);
        if (f) { f.print("[]"); f.close(); }
    }
    _ready = true;
    return true;
}

String StorageManager::nextPatientId() {
    JsonDocument idx;
    getPatientIndex(idx);
    int maxNum = 0;
    for (JsonObject entry : idx.as<JsonArray>()) {
        String existing = entry["id"] | "";
        if (existing.startsWith("P")) {
            int num = existing.substring(1).toInt();
            if (num > maxNum) maxNum = num;
        }
    }
    char buf[16];
    snprintf(buf, sizeof(buf), "P%04d", maxNum + 1);
    return String(buf);
}

bool StorageManager::getPatientIndex(JsonDocument& out) {
    if (!_ready) return false;
    File f = s_fs->open(SD_PATH_INDEX, FILE_READ);
    if (!f) return false;
    DeserializationError err = deserializeJson(out, f);
    f.close();
    return !err;
}

String StorageManager::createPatient(JsonDocument& patientData) {
    if (!_ready) return "";
    String id = nextPatientId();
    patientData["id"] = id;
    patientData["fechaAlta"] = millis();

    String path = String(SD_PATH_PATIENTS) + "/" + id + ".json";
    File f = s_fs->open(path, FILE_WRITE);
    if (!f) return "";
    serializeJson(patientData, f);
    f.close();

    JsonDocument idx;
    getPatientIndex(idx);
    JsonArray arr = idx.as<JsonArray>();
    JsonObject entry = arr.add<JsonObject>();
    entry["id"] = id;
    entry["nombre"] = patientData["nombre"] | "Paciente";
    entry["expediente"] = patientData["expediente"] | "";
    entry["fechaAlta"] = patientData["fechaAlta"];

    File fi = s_fs->open(SD_PATH_INDEX, FILE_WRITE);
    if (fi) { serializeJson(idx, fi); fi.close(); }

    return id;
}

bool StorageManager::updatePatient(const String& id, JsonDocument& patientData) {
    if (!_ready) return false;
    String path = String(SD_PATH_PATIENTS) + "/" + id + ".json";
    if (!s_fs->exists(path)) return false;
    patientData["id"] = id;
    File f = s_fs->open(path, FILE_WRITE);
    if (!f) return false;
    serializeJson(patientData, f);
    f.close();

    JsonDocument idx;
    getPatientIndex(idx);
    for (JsonObject entry : idx.as<JsonArray>()) {
        if (entry["id"].as<String>() == id) {
            entry["nombre"] = patientData["nombre"] | entry["nombre"];
            entry["expediente"] = patientData["expediente"] | "";
            break;
        }
    }
    File fi = s_fs->open(SD_PATH_INDEX, FILE_WRITE);
    if (fi) { serializeJson(idx, fi); fi.close(); }
    return true;
}

bool StorageManager::getPatient(const String& id, JsonDocument& out) {
    if (!_ready) return false;
    String path = String(SD_PATH_PATIENTS) + "/" + id + ".json";
    File f = s_fs->open(path, FILE_READ);
    if (!f) return false;
    DeserializationError err = deserializeJson(out, f);
    f.close();
    return !err;
}

bool StorageManager::deletePatient(const String& id) {
    if (!_ready) return false;
    String path = String(SD_PATH_PATIENTS) + "/" + id + ".json";
    String histPath = String(SD_PATH_PATIENTS) + "/" + id + "_history.jsonl";
    s_fs->remove(path);
    if (s_fs->exists(histPath)) s_fs->remove(histPath);

    JsonDocument idx;
    getPatientIndex(idx);
    JsonDocument filtered;
    JsonArray filteredArr = filtered.to<JsonArray>();
    for (JsonObject entry : idx.as<JsonArray>()) {
        if (entry["id"].as<String>() != id) filteredArr.add(entry);
    }
    File fi = s_fs->open(SD_PATH_INDEX, FILE_WRITE);
    if (fi) { serializeJson(filtered, fi); fi.close(); }
    return true;
}

bool StorageManager::appendMeasurement(const String& patientId, JsonDocument& measurement) {
    if (!_ready) return false;
    if (!measurement.is<JsonObject>() || measurement.as<JsonObject>().size() == 0) {
        return false;
    }
    measurement["ts"] = millis();
    String path = String(SD_PATH_PATIENTS) + "/" + patientId + "_history.jsonl";
    File f = s_fs->open(path, FILE_APPEND);
    if (!f) return false;
    serializeJson(measurement, f);
    f.println();
    f.close();
    return true;
}

bool StorageManager::getHistory(const String& patientId, JsonDocument& out, int limit) {
    if (!_ready) return false;
    String path = String(SD_PATH_PATIENTS) + "/" + patientId + "_history.jsonl";
    if (!s_fs->exists(path)) { out.to<JsonArray>(); return true; }

    File f = s_fs->open(path, FILE_READ);
    if (!f) return false;

    JsonArray arr = out.to<JsonArray>();
    while (f.available()) {
        String line = f.readStringUntil('\n');
        if (line.length() < 2) continue;
        JsonDocument lineDoc;
        if (deserializeJson(lineDoc, line) == DeserializationError::Ok && lineDoc.is<JsonObject>()) {
            arr.add(lineDoc);
        }
    }
    f.close();

    while ((int)arr.size() > limit) {
        arr.remove(0);
    }
    return true;
}