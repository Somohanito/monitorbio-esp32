#include "wifi_manager.h"
#include "config.h"
#include <WiFi.h>
#include <ESPmDNS.h>
#include <Preferences.h>

WifiManagerModule wifiManager;
static Preferences prefs;

bool WifiManagerModule::connectStation() {
    prefs.begin("wifi", true); // solo lectura
    String ssid = prefs.getString("ssid", "");
    String pass = prefs.getString("pass", "");
    prefs.end();

    if (ssid.length() == 0) return false;

    Serial.printf("[WiFi] Conectando a '%s'...\n", ssid.c_str());
    WiFi.mode(WIFI_STA);
    WiFi.setHostname(DEVICE_HOSTNAME);
    WiFi.begin(ssid.c_str(), pass.c_str());

    uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
        delay(300);
        Serial.print(".");
    }
    Serial.println();

    if (WiFi.status() == WL_CONNECTED) {
        Serial.printf("[WiFi] Conectado. IP: %s\n", WiFi.localIP().toString().c_str());
        return true;
    }
    Serial.println("[WiFi] No se pudo conectar a la red guardada.");
    return false;
}

void WifiManagerModule::startAccessPoint() {
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASSWORD);
    Serial.printf("[WiFi] Punto de acceso activo. SSID: %s  IP: %s\n",
                  AP_SSID, WiFi.softAPIP().toString().c_str());
}

void WifiManagerModule::startMdns() {
    if (MDNS.begin(DEVICE_HOSTNAME)) {
        // El WebSocket ("/ws") va adjunto al mismo AsyncWebServer, por lo que
        // comparte el puerto 80 con la interfaz web; no se anuncia aparte.
        MDNS.addService("http", "tcp", 80);
        Serial.printf("[mDNS] Disponible en http://%s.local\n", DEVICE_HOSTNAME);
    } else {
        Serial.println("[mDNS] ERROR al iniciar mDNS");
    }
}

void WifiManagerModule::begin() {
    if (connectStation()) {
        _mode = WifiMode::STATION;
    } else {
        startAccessPoint();
        _mode = WifiMode::ACCESS_POINT;
    }
    startMdns();
}

String WifiManagerModule::getIp() const {
    return _mode == WifiMode::STATION
        ? WiFi.localIP().toString()
        : WiFi.softAPIP().toString();
}

bool WifiManagerModule::saveCredentials(const String& ssid, const String& password) {
    prefs.begin("wifi", false);
    prefs.putString("ssid", ssid);
    prefs.putString("pass", password);
    prefs.end();
    return true;
}
