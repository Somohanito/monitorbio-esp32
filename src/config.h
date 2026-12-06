#pragma once
#include <Arduino.h>

// ============================================================================
//  CONFIGURACIÓN GENERAL DEL MONITOR
// ============================================================================

// ---------- Identidad del equipo ----------
#define DEVICE_HOSTNAME     "monitor"          // -> http://monitor.local
#define AP_SSID             "MonitorBiomedico"
#define AP_PASSWORD         "monitor2026"      // cámbiala antes de usar en clínica

// ---------- Pines: módulo ECG AD8232 ----------
// AD8232 -> ESP32
//   OUTPUT -> GPIO34 (ADC1_CH6, solo entrada, ideal para señal analógica)
//   LO+    -> GPIO32
//   LO-    -> GPIO33
//   SDN    -> GPIO25 (opcional, apagado/shutdown del AD8232)
//   3.3V   -> 3V3
//   GND    -> GND
#define PIN_ECG_OUTPUT      34
#define PIN_ECG_LO_PLUS     32
#define PIN_ECG_LO_MINUS    33
#define PIN_ECG_SDN         25

// ---------- Pines: tarjeta microSD (SPI) ----------
// Módulo microSD -> ESP32   (bus SPI compartido, VSPI por defecto)
//   CS   -> GPIO5
//   SCK  -> GPIO18
//   MOSI -> GPIO23
//   MISO -> GPIO19
//   VCC  -> 5V (o 3.3V según el módulo)
//   GND  -> GND
#define PIN_SD_CS            5

// ---------- Pines reservados para futuros sensores (no usados aún) ----------
// MAX30102 (pulso / SpO2)  -> I2C  SDA=21 SCL=22 (bus I2C por defecto del ESP32)
#define PIN_I2C_SDA          21
#define PIN_I2C_SCL          22
// DS18B20 (temperatura)    -> GPIO27 (1-Wire)
#define PIN_TEMP_ONEWIRE     27
// Báscula inteligente      -> Bluetooth (no requiere pin, ver bt_scale_module)

// ---------- Muestreo de ECG ----------
#define ECG_SAMPLE_RATE_HZ   250      // frecuencia clínica estándar (250-500Hz)
#define ECG_BATCH_SIZE       10       // muestras agrupadas por paquete WebSocket

// ---------- Umbrales de alarma por defecto (ajustables desde la interfaz) ----------
#define DEFAULT_HR_MIN       50
#define DEFAULT_HR_MAX       120
#define DEFAULT_SPO2_MIN     90
#define DEFAULT_TEMP_MIN     35.5
#define DEFAULT_TEMP_MAX     38.0

// ---------- Rutas en la microSD ----------
#define SD_PATH_PATIENTS     "/patients"
#define SD_PATH_INDEX        "/patients/index.json"


// ---------- SpO2 / Frecuencia cardíaca (MAX30102) ----------
#define SPO2_SAMPLE_WINDOW        100    // muestras usadas para calcular SpO2
#define SPO2_FINGER_MIN_IR        50000  // umbral IR para detectar dedo colocado
#define SPO2_SAMPLE_INTERVAL_MS   10     // ~100 muestras/seg (recomendado por el sensor)
#define SPO2_REPORT_INTERVAL_MS   200    // cada cuánto se envía al WebSocket (5 veces/seg)