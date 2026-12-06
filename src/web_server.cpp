#include "web_server.h"
#include "config.h"
#include "storage_manager.h"
#include "wifi_manager.h"
#include <LittleFS.h>
#include <ESPAsyncWebServer.h>
#include <ArduinoJson.h>
#include <cstdlib>
#include <cstring>

MonitorWebServer monitorWebServer;

static AsyncWebServer server(80);
static AsyncWebSocket ws("/ws");

static void sendJsonError(AsyncWebServerRequest* req, int code, const String& msg) {
    JsonDocument doc;
    doc["error"] = msg;
    String out;
    serializeJson(doc, out);
    req->send(code, "application/json", out);
}

static bool collectJsonBody(AsyncWebServerRequest* req, uint8_t* data, size_t len,
                            size_t index, size_t total, JsonDocument& doc) {
    if (index == 0) {
        if (req->_tempObject) {
            free(req->_tempObject);
            req->_tempObject = nullptr;
        }
        char* buf = static_cast<char*>(malloc(total + 1));
        if (!buf) return false;
        buf[0] = '\0';
        req->_tempObject = buf;
    }

    char* buf = static_cast<char*>(req->_tempObject);
    if (!buf) return false;

    memcpy(buf + index, data, len);
    buf[index + len] = '\0';

    if (index + len < total) {
        return false;
    }

    DeserializationError err = deserializeJson(doc, static_cast<const char*>(buf), total);
    free(buf);
    req->_tempObject = nullptr;

    if (err || !doc.is<JsonObject>()) {
        sendJsonError(req, 400, "JSON inválido en la petición");
        return false;
    }
    return true;
}

static void onWsEvent(AsyncWebSocket* server, AsyncWebSocketClient* client,
                       AwsEventType type, void* arg, uint8_t* data, size_t len) {
    if (type == WS_EVT_CONNECT) {
        Serial.printf("[WS] Cliente #%u conectado\n", client->id());
    } else if (type == WS_EVT_DISCONNECT) {
        Serial.printf("[WS] Cliente #%u desconectado\n", client->id());
    }
}

static void registerPatientRoutes() {
    // 1. Rutas de historial primero para evitar colisión de prefijo con /api/patients
    server.on("^\\/api\\/patients\\/([A-Za-z0-9]+)\\/history$", HTTP_GET, [](AsyncWebServerRequest* req) {
        String id = req->pathArg(0);
        JsonDocument doc;
        storageManager.getHistory(id, doc);
        String out;
        serializeJson(doc, out);
        req->send(200, "application/json", out);
    });

    server.on(
        "^\\/api\\/patients\\/([A-Za-z0-9]+)\\/history$",
        HTTP_POST,
        [](AsyncWebServerRequest* req) {},
        nullptr,
        [](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
            JsonDocument doc;
            if (!collectJsonBody(req, data, len, index, total, doc)) return;

            String id = req->pathArg(0);
            if (!storageManager.appendMeasurement(id, doc)) {
                sendJsonError(req, 400, "Medición vacía o error al guardar");
                return;
            }
            req->send(201, "application/json", "{\"ok\":true}");
        }
    );

    // 2. Rutas de paciente individual (/api/patients/{id})
    server.on("^\\/api\\/patients\\/([A-Za-z0-9]+)$", HTTP_GET, [](AsyncWebServerRequest* req) {
        String id = req->pathArg(0);
        JsonDocument doc;
        if (!storageManager.getPatient(id, doc)) {
            sendJsonError(req, 404, "Paciente no encontrado");
            return;
        }
        doc["id"] = id;
        String out;
        serializeJson(doc, out);
        req->send(200, "application/json", out);
    });

    auto handleUpdatePatient = [](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        JsonDocument doc;
        if (!collectJsonBody(req, data, len, index, total, doc)) return;

        String id = req->pathArg(0);
        String nombre = doc["nombre"] | "";
        nombre.trim();
        if (nombre.length() == 0) {
            sendJsonError(req, 400, "El nombre del paciente es obligatorio");
            return;
        }
        doc["nombre"] = nombre;

        if (!storageManager.updatePatient(id, doc)) {
            sendJsonError(req, 404, "Paciente no encontrado");
            return;
        }
        req->send(200, "application/json", "{\"ok\":true}");
    };

    server.on("^\\/api\\/patients\\/([A-Za-z0-9]+)$", HTTP_PUT, [](AsyncWebServerRequest* req) {}, nullptr, handleUpdatePatient);
    server.on("^\\/api\\/patients\\/([A-Za-z0-9]+)$", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr, handleUpdatePatient);

    server.on("^\\/api\\/patients\\/([A-Za-z0-9]+)$", HTTP_DELETE, [](AsyncWebServerRequest* req) {
        String id = req->pathArg(0);
        storageManager.deletePatient(id);
        req->send(200, "application/json", "{\"ok\":true}");
    });

    // 3. Colección raíz (/api/patients exacto)
    server.on("^\\/api\\/patients$", HTTP_GET, [](AsyncWebServerRequest* req) {
        JsonDocument idx;
        storageManager.getPatientIndex(idx);
        String out;
        serializeJson(idx, out);
        req->send(200, "application/json", out);
    });

    server.on(
        "^\\/api\\/patients$",
        HTTP_POST,
        [](AsyncWebServerRequest* req) {},
        nullptr,
        [](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
            JsonDocument doc;
            if (!collectJsonBody(req, data, len, index, total, doc)) return;

            String nombre = doc["nombre"] | "";
            nombre.trim();
            if (nombre.length() == 0) {
                sendJsonError(req, 400, "El nombre del paciente es obligatorio");
                return;
            }
            doc["nombre"] = nombre;

            String id = storageManager.createPatient(doc);
            if (id.length() == 0) {
                sendJsonError(req, 500, "No se pudo guardar el paciente");
                return;
            }
            JsonDocument resp;
            resp["id"] = id;
            String out;
            serializeJson(resp, out);
            req->send(201, "application/json", out);
        }
    );
}

static void registerSystemRoutes() {
    server.on("/api/status", HTTP_GET, [](AsyncWebServerRequest* req) {
        JsonDocument doc;
        doc["hostname"] = DEVICE_HOSTNAME;
        doc["ip"] = wifiManager.getIp();
        doc["mode"] = wifiManager.getMode() == WifiMode::STATION ? "station" : "access_point";
        doc["sdReady"] = storageManager.isReady();
        doc["freeHeap"] = ESP.getFreeHeap();
        String out;
        serializeJson(doc, out);
        req->send(200, "application/json", out);
    });

    server.on(
        "/api/wifi",
        HTTP_POST,
        [](AsyncWebServerRequest* req) {},
        nullptr,
        [](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
            JsonDocument doc;
            if (!collectJsonBody(req, data, len, index, total, doc)) return;

            String ssid = doc["ssid"] | "";
            String pass = doc["password"] | "";
            if (ssid.length() == 0) {
                sendJsonError(req, 400, "SSID requerido");
                return;
            }
            wifiManager.saveCredentials(ssid, pass);
            req->send(200, "application/json",
                      "{\"ok\":true,\"note\":\"Reinicia el equipo para aplicar la nueva red\"}");
        }
    );
}

void MonitorWebServer::begin() {
    if (!LittleFS.begin(true)) {
        Serial.println("[LittleFS] ERROR al montar el sistema de archivos web");
    }

    ws.onEvent(onWsEvent);
    server.addHandler(&ws);

    registerPatientRoutes();
    registerSystemRoutes();

    server.serveStatic("/", LittleFS, "/")
          .setDefaultFile("index.html")
          .setCacheControl("no-cache, no-store, must-revalidate");

    server.onNotFound([](AsyncWebServerRequest* req) {
        sendJsonError(req, 404, "Recurso no encontrado");
    });

    server.begin();
    Serial.println("[HTTP] Servidor web iniciado en el puerto 80");
    Serial.println("[WS]   WebSocket disponible en /ws");
}

void MonitorWebServer::loop() {
    ws.cleanupClients();
}

void MonitorWebServer::broadcastEcgBatch(const uint16_t* samples, size_t count, bool leadsOff, int bpm) {
    if (ws.count() == 0) return;

    JsonDocument doc;
    doc["type"] = "ecg";
    doc["leadsOff"] = leadsOff;
    doc["bpm"] = bpm;
    JsonArray arr = doc["samples"].to<JsonArray>();
    for (size_t i = 0; i < count; i++) arr.add(samples[i]);

    String out;
    serializeJson(doc, out);
    ws.textAll(out);
}

void MonitorWebServer::broadcastVitals(const String& jsonPayload) {
    if (ws.count() == 0) return;
    ws.textAll(jsonPayload);
}