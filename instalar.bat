@echo off
title Instalador SEMMCA - MONITORBIO
echo ===================================================
echo   Instalando dependencias y cargando MONITORBIO
echo ===================================================

where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Python no esta instalado. Instalalo desde python.org marcando "Add Python to PATH".
    pause
    exit /b 1
)

echo [1/3] Instalando PlatformIO y dependencias...
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

echo [2/3] Compilando y subiendo firmware al ESP32...
python -m platformio run -t upload
if %errorlevel% neq 0 (
    echo [ERROR] No se pudo subir el firmware. Revisa el cable USB o el driver CP2102/CH340.
    pause
    exit /b 1
)

echo [3/3] Subiendo interfaz web (LittleFS) al ESP32...
python -m platformio run -t uploadfs
if %errorlevel% neq 0 (
    echo [ERROR] No se pudo subir la interfaz web LittleFS.
    pause
    exit /b 1
)

echo ===================================================
echo   LISTO. Conectate al Wi-Fi del ESP32 y abre:
echo   http://192.168.4.1
echo ===================================================
pause
