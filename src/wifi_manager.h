#pragma once
#include <Arduino.h>

// ============================================================================
//  Administrador de WiFi:
//   - Intenta conectarse a la red guardada en NVS (Preferences).
//   - Si falla en 15s, levanta un punto de acceso propio (192.168.4.1) para
//     que el usuario configure la red desde la interfaz web (data/wifi.html).
//   - Publica mDNS como "monitor.local" en cualquiera de los dos modos.
// ============================================================================

enum class WifiMode { STATION, ACCESS_POINT };

class WifiManagerModule {
public:
    void begin();
    WifiMode getMode() const { return _mode; }
    String   getIp() const;

    // Usado por la interfaz de configuración para guardar nueva red
    bool saveCredentials(const String& ssid, const String& password);

private:
    WifiMode _mode = WifiMode::ACCESS_POINT;
    bool connectStation();
    void startAccessPoint();
    void startMdns();
};

extern WifiManagerModule wifiManager;
