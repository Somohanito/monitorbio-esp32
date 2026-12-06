#include "ecg_module.h"

EcgModule ecgModule;

static volatile uint16_t s_ringBuffer[256];
static volatile size_t   s_head = 0;
static volatile size_t   s_tail = 0;
static hw_timer_t*       s_timer = nullptr;
static portMUX_TYPE       s_mux = portMUX_INITIALIZER_UNLOCKED;

static uint32_t s_lastPeakMs = 0;
static int      s_bpm = 0;
static uint16_t s_recentMax = 0;
static uint16_t s_recentMin = 4095;
static bool     s_rising = false;

void IRAM_ATTR EcgModule::onTimer() {
    portENTER_CRITICAL_ISR(&s_mux);
    uint16_t val = analogRead(PIN_ECG_OUTPUT);
    size_t next = (s_head + 1) % 256;
    if (next != s_tail) {
        s_ringBuffer[s_head] = val;
        s_head = next;
    }
    portEXIT_CRITICAL_ISR(&s_mux);
}

void EcgModule::begin(EcgBatchCallback callback) {
    _callback = callback;

    pinMode(PIN_ECG_LO_PLUS, INPUT);
    pinMode(PIN_ECG_LO_MINUS, INPUT);
    pinMode(PIN_ECG_SDN, OUTPUT);
    digitalWrite(PIN_ECG_SDN, HIGH);

    analogReadResolution(12);
    analogSetPinAttenuation(PIN_ECG_OUTPUT, ADC_11db);

#if ESP_ARDUINO_VERSION_MAJOR >= 3
    s_timer = timerBegin(1000000);
    timerAttachInterrupt(s_timer, &EcgModule::onTimer);
    timerAlarm(s_timer, 1000000 / ECG_SAMPLE_RATE_HZ, true, 0);
#else
    s_timer = timerBegin(0, 80, true);
    timerAttachInterrupt(s_timer, &EcgModule::onTimer, true);
    timerAlarmWrite(s_timer, 1000000 / ECG_SAMPLE_RATE_HZ, true);
    timerAlarmEnable(s_timer);
#endif
}

bool EcgModule::isLeadsOff() const {
    return digitalRead(PIN_ECG_LO_PLUS) == HIGH || digitalRead(PIN_ECG_LO_MINUS) == HIGH;
}

int EcgModule::getLastBpm() const {
    return isLeadsOff() ? 0 : s_bpm;
}

void EcgModule::detectPeak(uint16_t raw, uint32_t nowMs) {
    if (isLeadsOff()) {
        s_bpm = 0;
        s_lastPeakMs = 0;
        s_recentMax = 0;
        s_recentMin = 4095;
        s_rising = false;
        return;
    }

    s_recentMax = max(s_recentMax, raw);
    s_recentMin = min(s_recentMin, raw);
    uint16_t span = (s_recentMax > s_recentMin) ? (s_recentMax - s_recentMin) : 0;
    if (span < 250) return;

    uint16_t mid = (s_recentMax + s_recentMin) / 2;
    uint16_t threshold = mid + (span * 55) / 100;

    if (!s_rising && raw > threshold) {
        s_rising = true;
        if (s_lastPeakMs > 0) {
            uint32_t rr = nowMs - s_lastPeakMs;
            if (rr >= 320 && rr <= 1600) {
                int instantBpm = 60000 / rr;
                s_bpm = (s_bpm == 0) ? instantBpm : ((s_bpm * 3 + instantBpm) / 4);
            }
        }
        s_lastPeakMs = nowMs;
    } else if (s_rising && raw < mid) {
        s_rising = false;
    }

    s_recentMax = s_recentMax - (s_recentMax - mid) / 200;
    s_recentMin = s_recentMin + (mid - s_recentMin) / 200;
}

void EcgModule::update() {
    static uint16_t batch[ECG_BATCH_SIZE];
    static size_t   batchCount = 0;

    bool leadsOffNow = isLeadsOff();
    if (leadsOffNow) {
        s_bpm = 0;
        s_lastPeakMs = 0;
    }

    while (s_tail != s_head) {
        uint16_t val;
        portENTER_CRITICAL(&s_mux);
        val = s_ringBuffer[s_tail];
        s_tail = (s_tail + 1) % 256;
        portEXIT_CRITICAL(&s_mux);

        if (!leadsOffNow) {
            detectPeak(val, millis());
        }

        batch[batchCount++] = val;
        if (batchCount >= ECG_BATCH_SIZE) {
            if (_callback) _callback(batch, batchCount, leadsOffNow);
            batchCount = 0;
        }
    }
}