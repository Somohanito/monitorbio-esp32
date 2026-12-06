#include <Arduino.h>
#include <ArduinoJson.h>
#include "config.h"
#include "wifi_manager.h"
#include "storage_manager.h"
#include "ecg_module.h"
#include "spo2_module.h"
#include "web_server.h"

void setup() {
    Serial.begin(115200);
    delay(300);
    Serial.println("\n=== Monitor Multiparamétrico ESP32 — iniciando ===");

    storageManager.begin();
    wifiManager.begin();
    monitorWebServer.begin();

    ecgModule.begin([](const uint16_t* samples, size_t count, bool leadsOff) {
        monitorWebServer.broadcastEcgBatch(samples, count, leadsOff, ecgModule.getLastBpm());
    });

    if (!spo2Module.begin([](const VitalsReading& v) {
            JsonDocument doc;
            doc["type"] = "vitals";
            doc["bpm"] = v.bpm;
            doc["spo2"] = v.spo2;
            doc["fingerDetected"] = v.fingerDetected;
            doc["validReading"] = v.validReading;

            String json;
            serializeJson(doc, json);
            monitorWebServer.broadcastVitals(json);
        })) {
        Serial.println("[SpO2] Advertencia: continuando sin sensor MAX30102");
    }

    Serial.println("=== Sistema listo ===");
    Serial.printf("Accede desde tu navegador a: http://%s.local  o  http://%s\n",
                   DEVICE_HOSTNAME, wifiManager.getIp().c_str());
}

void loop() {
    ecgModule.update();
    spo2Module.update();
    monitorWebServer.loop();
}