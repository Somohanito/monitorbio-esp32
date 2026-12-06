# Monitor Multiparamétrico ESP32 — Etapa 1 (ECG)

Sistema modular de monitoreo biomédico basado en ESP32, con interfaz web
embebida (sin apps nativas) accesible desde cualquier navegador.

## 1. Hardware — Etapa 1 (lo que ya tienes)

| Componente              | Notas                                                             |
|--------------------------|--------------------------------------------------------------------|
| ESP32 DevKit (30/38 pin) | Cualquier variante con suficiente flash (4MB mínimo)              |
| Módulo ECG AD8232        | 3 electrodos desechables (RA, LA, RL)                              |
| Módulo microSD (SPI)     | Para pacientes, expedientes e historial                            |
| Fuente 5V / cable USB    | Alimentación de la ESP32                                           |

## 2. Conexiones

```
AD8232                ESP32
------                -----
3.3V      ─────────── 3V3
GND       ─────────── GND
OUTPUT    ─────────── GPIO34  (ADC1_CH6)
LO+       ─────────── GPIO32
LO-       ─────────── GPIO33
SDN       ─────────── GPIO25   (opcional; HIGH = encendido)

Módulo microSD         ESP32
---------------        -----
VCC       ─────────── 5V (o 3.3V, según el módulo)
GND       ─────────── GND
CS        ─────────── GPIO5
SCK       ─────────── GPIO18
MOSI      ─────────── GPIO23
MISO      ─────────── GPIO19
```

> ⚠ El AD8232 usa GPIO34, un pin **solo-entrada** del ESP32: no lo reutilices
> para otra cosa. Los electrodos van en RA (brazo derecho), LA (brazo
> izquierdo) y RL (pierna derecha/referencia), típicamente en configuración
> Lead I para pruebas de escritorio.

Pines reservados (no usados aún, para no chocar con las próximas etapas):
`GPIO21/22` → I2C (pulso/SpO₂ MAX30102), `GPIO27` → 1-Wire (temperatura DS18B20).

## 3. Arquitectura de software

```
┌─────────────────────────────── ESP32 ───────────────────────────────┐
│                                                                       │
│  ecg_module.cpp   ── timer HW a 250Hz ── ADC(GPIO34) ── buffer ──┐   │
│                                                                    │   │
│  storage_manager.cpp ── SD.h ── /patients/*.json, *_history.jsonl│   │
│                                                                    │   │
│  wifi_manager.cpp ── STA (red del usuario) con fallback a AP     │   │
│                        + mDNS → monitor.local                    │   │
│                                                                    ▼   │
│  web_server.cpp ── AsyncWebServer (puerto 80) ───────────────────────┤
│      ├── Archivos estáticos (LittleFS)  →  carpeta /data            │
│      ├── API REST  /api/patients, /api/status, /api/wifi            │
│      └── WebSocket /ws  →  streaming de ECG + vitales en vivo       │
└───────────────────────────────────────────────────────────────────┘
                              │  WiFi (HTTP + WS)
                              ▼
                 Navegador (Chrome/Safari/Edge/Firefox)
                 index.html + CSS + JS vanilla (sin frameworks)
                   - Canvas: trazo ECG con barrido tipo clínico
                   - Formularios: captura manual de vitales
                   - jsPDF (vendorizado): reportes PDF offline
```

**Decisiones de diseño clave:**
- **Todo corre en la ESP32**, sin backend externo: pacientes y mediciones se
  guardan en la microSD como JSON. Esto es adecuado para uso individual o de
  consultorio pequeño; si más adelante necesitas multiusuario concurrente
  pesado o respaldo en la nube, ese es el momento de introducir un backend
  (Etapa futura, opcional).
- **PDF se genera en el navegador**, no en la ESP32: generar PDFs en un
  microcontrolador es costoso en RAM/flash. El ESP32 solo entrega datos
  crudos vía REST; jsPDF (vendorizado localmente, ~350KB) arma el documento
  del lado del cliente. Esto funciona incluso sin internet, en modo punto de
  acceso.
- **WebSocket y HTTP comparten el puerto 80**: un solo servidor, más simple
  de mantener y de atravesar por el navegador.
- **Modo automático vs. manual**: cada tarjeta de vital en la interfaz tiene
  un indicador de fuente ("ECG auto" / "Manual"). Cuando integres un sensor
  nuevo (SpO₂, temperatura), solo tienes que hacer que ese sensor llame a
  `monitorWebServer.broadcastVitals(...)` con el mismo formato JSON que ya
  usa el formulario manual — la interfaz no necesita cambios.

## 4. Diseño de datos (microSD)

```
/patients/index.json              [{ id, nombre, fechaAlta }, ...]   (listado ligero)
/patients/P0001.json              expediente completo del paciente
/patients/P0001_history.jsonl     una línea JSON por medición (append-only)
```

Ejemplo de `P0001.json`:
```json
{
  "id": "P0001",
  "nombre": "Juan Pérez",
  "edad": 34,
  "sexo": "M",
  "expediente": "EXP-2026-001",
  "notas": "Hipertensión controlada",
  "fechaAlta": 182345
}
```

Ejemplo de línea en `P0001_history.jsonl`:
```json
{"hr":72,"spo2":97,"temp":36.5,"weight":78.2,"height":175,"bodyfat":18.4,"ts":9532110}
```

> **Nota sobre fechas:** en la Etapa 1, `ts` es `millis()` (tiempo desde el
> encendido), no una fecha real. En cuanto la ESP32 tenga acceso a internet
> (modo estación), añade sincronización NTP (`configTime()`) para guardar
> timestamps reales — es un cambio de una función, ya está previsto en el
> código con un comentario en `storage_manager.cpp`.

## 5. Plan de desarrollo por etapas

**Etapa 1 — (este repositorio) ECG + gestión de pacientes**
- ESP32 + AD8232 + microSD.
- Interfaz web con ECG en tiempo real, registro de pacientes, captura manual
  de todos los demás parámetros, historial, alarmas básicas (FC/SpO₂/Temp),
  reportes PDF.

**Etapa 2 — Pulso y SpO₂ (MAX30102, I2C)**
- Nuevo archivo `spo2_module.cpp` que reemplaza la captura manual de SpO₂ por
  lectura automática. Cambio en la interfaz: solo la etiqueta de fuente pasa
  de "Manual" a "Auto" — el JSON que viaja por WebSocket ya tiene el campo
  `spo2` definido desde la Etapa 1.

**Etapa 3 — Temperatura (DS18B20, 1-Wire)**
- Mismo patrón: `temp_module.cpp`, sustituye la captura manual.

**Etapa 4 — Báscula inteligente (Bluetooth / BLE)**
- `bt_scale_module.cpp` usando `NimBLE-Arduino` para conectarse a básculas
  BLE compatibles (protocolo depende de la marca — hay que confirmarlo
  cuando adquieras el equipo). Sustituye peso/IMC/composición corporal
  manual.

**Etapa 5 — Presión arterial, frecuencia respiratoria**
- Requiere hardware adicional (brazalete oscilométrico o sensor de flujo).
  Se integra con el mismo patrón modular.

**Etapa 6 (opcional) — Nube y telemedicina**
- Solo si decides salir del modelo "todo en la ESP32": añadir un backend
  (p.ej. servidor Node/Python) que sincronice periódicamente la microSD, o
  cambiar el almacenamiento a una base de datos remota. Es un cambio de
  arquitectura mayor, por eso se deja como etapa explícitamente separada.

## 6. Compilar y cargar (PlatformIO / VS Code)

```bash
# 1. Compilar y subir el firmware
pio run -t upload

# 2. Subir la interfaz web (carpeta data/) al sistema de archivos LittleFS
pio run -t uploadfs

# 3. Monitor serie (para ver logs, IP asignada, etc.)
pio device monitor
```

Al encender por primera vez, la ESP32 no tendrá credenciales WiFi guardadas,
así que levantará su propio punto de acceso:

- **SSID:** `MonitorBiomedico`
- **Contraseña:** `monitor2026` (cámbiala en `src/config.h` antes de usar)
- **IP:** `192.168.4.1`

Conéctate a esa red desde tu celular o laptop y abre `http://192.168.4.1` (o
`http://monitor.local`) en el navegador. Desde **Ajustes → Red WiFi** puedes
guardar la red de tu casa/consultorio; al reiniciar, la ESP32 se conectará a
ella y podrás acceder por `http://monitor.local` o por su IP en esa red.

## 7. Limitaciones conocidas de esta etapa (léelas antes de usar en clínica)

- La detección de pico R para el BPM es un algoritmo de umbral simple, útil
  para visualización y una estimación aproximada de frecuencia cardíaca —
  **no es un algoritmo clínicamente validado** (tipo Pan-Tompkins). No debe
  usarse para decisiones diagnósticas.
- Los timestamps son tiempo de actividad (`millis()`), no fecha/hora real,
  hasta que se agregue sincronización NTP en modo estación.
- El historial completo se lee en memoria al pedirlo (`getHistory`); con
  pacientes de uso muy prolongado convendrá paginar o indexar por fecha.
- Este proyecto es un prototipo académico/de desarrollo, no un dispositivo
  médico certificado.
