/*
 * CompostIQ smart-bin firmware — ESP32 (Arduino core)
 * ---------------------------------------------------------------------------
 * Implements SPEC section 9:
 *   - Deposit handshake without a lid reader: the app opens a short-lived
 *     deposit session on the server; this unit polls for it, waits for the
 *     resident to open and close the lid by hand, lets the load cell settle
 *     and posts the weight difference with the session ID.
 *   - Per-device credentials from an ignored `secrets.h` header
 *     (x-device-id / x-device-key). There are NO hard-coded key fallbacks.
 *   - Safety interlocks: lid/limit switch, motor timeout, pump flow limit,
 *     local and remote emergency stop; commands are refused during e-stop.
 *
 * Libraries (Arduino Library Manager):
 *   - ArduinoJson (v7)
 *   - OneWire (Paul Stoffregen)
 *   - DallasTemperature (Miles Burton)
 *   - HX711 (bogde)  — https://github.com/bogde/HX711
 * Board: "ESP32 Dev Module" (or your exact ESP32 variant).
 *
 * PROVISIONAL PIN MAP: the repository contained no earlier pin mapping. Confirm
 * the #defines below against your wiring before flashing.
 *
 * This sketch has NOT been compiled or flashed as part of the web/app build.
 * Hardware behaviour is listed under "needs hardware to verify" in README.md.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <HX711.h>

#include "secrets.h" // ignored by git; copy secrets.h.example -> secrets.h

#if !defined(WIFI_SSID) || !defined(WIFI_PASS) || !defined(API_BASE_URL) || !defined(DEVICE_ID) || !defined(DEVICE_KEY)
#error "Fill in firmware/compostiq_bin/secrets.h from secrets.h.example. No key fallback is provided."
#endif

#define FW_VERSION "compostiq-bin-2.0.0"

/* ----------------------------- Pin map ---------------------------------- */
#define PIN_DS18B20 4         // DS18B20 temperature sensor (4.7 kOhm pull-up to 3V3)
#define PIN_MOISTURE_ADC 34   // Capacitive moisture sensor analog out (ADC1)
#define PIN_HX711_DT 32       // HX711 data
#define PIN_HX711_SCK 33      // HX711 clock
#define PIN_RELAY_MOTOR 26    // Stirring motor relay
#define PIN_RELAY_PUMP 27     // Water pump relay
#define PIN_LID_SWITCH 25     // Lid / limit switch (to GND, INPUT_PULLUP)
#define PIN_ESTOP 14          // Physical emergency-stop loop (NC to GND, INPUT_PULLUP)
#define PIN_FLOW_METER -1     // Optional YF-S201-style pulse flow meter; -1 = not fitted

/* Relay modules are commonly active-low. Change these two if your board uses
 * active-high relays. */
#define RELAY_ON_LEVEL LOW
#define RELAY_OFF_LEVEL HIGH

#define LID_CLOSED_LEVEL LOW    // switch conducts to GND when the lid is closed
#define ESTOP_ACTIVE_LEVEL LOW  // emergency-stop loop is closed/grounded when pressed

/* ------------------------- Limits and calibration ------------------------ */
const float HX711_CALIBRATION = 2280.0f;  // counts per kg; calibrate with a known mass
const float MIN_DEPOSIT_KG = 0.05f;
const float WEIGHT_MAX_KG = 40.0f;

const int MOISTURE_RAW_DRY = 3200; // ADC reading in air
const int MOISTURE_RAW_WET = 1200; // ADC reading in water

const uint32_t MOTOR_HARD_MAX_MS = 45000UL; // firmware timeout no matter what the server asks
const float MAX_SPRAY_LITRES_PER_RUN = 2.0f; // firmware pump limit per command
const float PUMP_FLOW_L_PER_MIN = 1.5f;      // fallback time-based flow when no meter is fitted
const float FLOW_METER_PULSES_PER_LITRE = 450.0f; // YF-S201 nominal ~450 pulses/L

/* ---------------------------- Timing ------------------------------------- */
const uint32_t HEARTBEAT_INTERVAL_MS = 10000UL;
const uint32_t READINGS_INTERVAL_MS = 15000UL;
const uint32_t COMMANDS_INTERVAL_MS = 4000UL;
const uint32_t SESSION_POLL_MS = 2000UL;
const uint32_t SESSION_WAIT_MS = 90000UL;
const uint32_t LID_SETTLE_MS = 2500UL;

/* ---------------------------- Globals ------------------------------------ */
OneWire oneWire(PIN_DS18B20);
DallasTemperature tempSensors(&oneWire);
HX711 scale;

bool remoteEmergencyStop = false;
String lastHandledSessionId = "";
uint32_t lastSessionPoll = 0;
uint32_t lastHeartbeat = 0;
uint32_t lastReadings = 0;
uint32_t lastCommands = 0;
uint32_t lastWifiAttempt = 0;
volatile uint32_t flowPulses = 0;

/* ---------------------------- Helpers ------------------------------------ */
bool lidClosed() {
  return digitalRead(PIN_LID_SWITCH) == LID_CLOSED_LEVEL;
}

bool localEstopActive() {
  return digitalRead(PIN_ESTOP) == ESTOP_ACTIVE_LEVEL;
}

bool estopActive() {
  return remoteEmergencyStop || localEstopActive();
}

void stopActuators() {
  digitalWrite(PIN_RELAY_MOTOR, RELAY_OFF_LEVEL);
  digitalWrite(PIN_RELAY_PUMP, RELAY_OFF_LEVEL);
}

void IRAM_ATTR onFlowPulse() {
  flowPulses++;
}

float round2(float v) {
  return roundf(v * 100.0f) / 100.0f;
}

bool apiRequest(const char* method, const String& path, const String& body, String& responseBody) {
  if (WiFi.status() != WL_CONNECTED) return false;
  WiFiClient client;
  HTTPClient http;
  String url = String(API_BASE_URL) + path;
  if (!http.begin(client, url)) return false;
  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-id", DEVICE_ID);
  http.addHeader("x-device-key", DEVICE_KEY);
  int code;
  if (strcmp(method, "GET") == 0) {
    code = http.GET();
  } else {
    code = http.POST(body);
  }
  responseBody = http.getString();
  http.end();
  if (code < 200 || code >= 300) {
    Serial.printf("[api] %s %s -> HTTP %d: %s\n", method, path.c_str(), code, responseBody.c_str());
    return false;
  }
  return true;
}

/* ------------------------- Sensor reads ---------------------------------- */
float readTemperatureC() {
  tempSensors.requestTemperatures();
  float t = tempSensors.getTempCByIndex(0);
  if (t <= -100.0f || t > 100.0f) return NAN; // sensor not connected / bad reading
  return t;
}

float readMoisturePercent() {
  int raw = analogRead(PIN_MOISTURE_ADC);
  float pct = 100.0f * (float)(MOISTURE_RAW_DRY - raw) / (float)(MOISTURE_RAW_DRY - MOISTURE_RAW_WET);
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;
  return pct;
}

float readWeightKgOnce() {
  if (!scale.is_ready()) return NAN;
  float w = scale.get_units(3);
  if (!isfinite(w)) return NAN;
  return w;
}

float readStableWeightKg(uint32_t timeoutMs) {
  unsigned long start = millis();
  while (millis() - start < timeoutMs) {
    float w = readWeightKgOnce();
    if (isfinite(w)) return w;
    delay(100);
  }
  return NAN;
}

/* ------------------------- Server reporting ------------------------------ */
void sendHeartbeat() {
  String resp;
  if (!apiRequest("POST", "/api/device/heartbeat", String("{\"firmware\":\"") + FW_VERSION + "\"}", resp)) return;
  JsonDocument doc;
  if (deserializeJson(doc, resp)) return;
  if (doc["emergencyStop"].is<bool>()) remoteEmergencyStop = doc["emergencyStop"].as<bool>();
  if (remoteEmergencyStop) stopActuators();
}

void sendReadings() {
  JsonDocument doc;
  float t = readTemperatureC();
  if (isfinite(t)) doc["temperature"] = round2(t);
  else doc["temperature"] = nullptr;

  doc["moisture"] = round2(readMoisturePercent());

  float w = readStableWeightKg(2000);
  if (isfinite(w)) doc["weightKg"] = round2(w);
  else doc["weightKg"] = nullptr;

  String body;
  serializeJson(doc, body);
  String resp;
  apiRequest("POST", "/api/device/readings", body, resp);
}

void ackCommand(const String& commandId, const char* status, const String& detail) {
  JsonDocument doc;
  doc["status"] = status;
  doc["detail"] = detail.substring(0, 240);
  String body;
  serializeJson(doc, body);
  String resp;
  apiRequest("POST", "/api/device/commands/" + commandId + "/ack", body, resp);
}

/* ------------------------- Actuator routines ----------------------------- */
bool runStir(unsigned long requestedSec, String& detail) {
  unsigned long sec = requestedSec == 0 ? 20UL : requestedSec;
  if (sec * 1000UL > MOTOR_HARD_MAX_MS) sec = MOTOR_HARD_MAX_MS / 1000UL;

  if (estopActive()) {
    detail = "Refused: emergency stop active";
    return false;
  }
  if (!lidClosed()) {
    detail = "Refused: lid is open";
    return false;
  }

  digitalWrite(PIN_RELAY_MOTOR, RELAY_ON_LEVEL);
  unsigned long started = millis();
  bool ok = true;
  while (millis() - started < sec * 1000UL) {
    if (estopActive()) {
      ok = false;
      detail = "Stopped: emergency stop active";
      break;
    }
    if (!lidClosed()) {
      ok = false;
      detail = "Stopped: lid opened during stir";
      break;
    }
    delay(25);
  }
  digitalWrite(PIN_RELAY_MOTOR, RELAY_OFF_LEVEL);
  if (ok) {
    detail = "Stir completed for " + String(sec) + " s";
  }
  return ok;
}

bool runSpray(float requestedLitres, String& detail) {
  if (!(requestedLitres > 0.0f)) {
    detail = "Refused: litres missing";
    return false;
  }
  if (estopActive()) {
    detail = "Refused: emergency stop active";
    return false;
  }
  if (!lidClosed()) {
    detail = "Refused: lid is open";
    return false;
  }

  float targetLitres = requestedLitres;
  if (targetLitres > MAX_SPRAY_LITRES_PER_RUN) targetLitres = MAX_SPRAY_LITRES_PER_RUN;

  const bool hasMeter = PIN_FLOW_METER >= 0;
  const unsigned long timeBasedMs = (unsigned long)((targetLitres / PUMP_FLOW_L_PER_MIN) * 60000.0f);
  const unsigned long hardTimeoutMs = timeBasedMs + 8000UL;

  flowPulses = 0;
  digitalWrite(PIN_RELAY_PUMP, RELAY_ON_LEVEL);
  unsigned long started = millis();
  float delivered = 0.0f;
  bool ok = true;

  while (true) {
    if (estopActive()) {
      ok = false;
      detail = "Stopped: emergency stop active";
      break;
    }
    if (!lidClosed()) {
      ok = false;
      detail = "Stopped: lid opened during spray";
      break;
    }
    unsigned long elapsed = millis() - started;
    if (hasMeter) {
      delivered = (float)flowPulses / FLOW_METER_PULSES_PER_LITRE;
    } else {
      delivered = ((float)elapsed / 60000.0f) * PUMP_FLOW_L_PER_MIN;
    }
    if (delivered >= targetLitres) break;
    if (elapsed >= hardTimeoutMs) {
      ok = false;
      detail = "Stopped: pump flow limit timeout after " + String(delivered, 2) + " L";
      break;
    }
    delay(25);
  }

  digitalWrite(PIN_RELAY_PUMP, RELAY_OFF_LEVEL);
  if (ok) {
    detail = "Sprayed " + String(delivered, 2) + " L (requested " + String(requestedLitres, 2) + " L, capped " + String(targetLitres, 2) + " L) in " + String((millis() - started) / 1000.0f, 1) + " s";
  }
  return ok;
}

/* ------------------------- Command polling ------------------------------- */
void handleCommands() {
  String resp;
  if (!apiRequest("GET", "/api/device/commands", "", resp)) return;
  JsonDocument doc;
  if (deserializeJson(doc, resp)) return;

  if (doc["emergencyStop"].is<bool>()) remoteEmergencyStop = doc["emergencyStop"].as<bool>();
  if (remoteEmergencyStop) stopActuators();

  if (!doc["commands"].is<JsonArray>()) return;
  for (JsonObject cmd : doc["commands"].as<JsonArray>()) {
    String id = cmd["commandId"].as<String>();
    String type = cmd["type"].as<String>();
    JsonObject payload = cmd["payload"].as<JsonObject>();
    if (id.length() == 0) continue;

    String detail = "";
    bool ok = false;
    if (estopActive()) {
      detail = "Refused: emergency stop active";
    } else if (type == "stir") {
      unsigned long durationSec = payload["durationSec"] | 20;
      ok = runStir(durationSec, detail);
    } else if (type == "spray") {
      float litres = payload["litres"] | 0.0f;
      ok = runSpray(litres, detail);
    } else {
      detail = "Unsupported command type: " + type;
    }
    Serial.printf("[cmd] %s %s -> %s (%s)\n", type.c_str(), id.c_str(), ok ? "executed" : "failed", detail.c_str());
    ackCommand(id, ok ? "executed" : "failed", detail);
  }
}

/* ------------------------- Deposit handshake ----------------------------- */
/*
 * App opens a deposit session -> this unit polls GET /api/device/deposit-session.
 * The resident opens the lid by hand, places waste, closes the lid. Once the
 * load cell settles the weight difference (after - baseline) is posted with the
 * session ID. One session per bin; the server remains the source of truth and
 * expires stale sessions.
 */
void handleDepositSession() {
  if (millis() - lastSessionPoll < SESSION_POLL_MS) return;
  lastSessionPoll = millis();

  String resp;
  if (!apiRequest("GET", "/api/device/deposit-session", "", resp)) return;
  JsonDocument doc;
  if (deserializeJson(doc, resp)) return;

  if (!doc["session"]["id"].is<const char*>()) return; // session: null
  String sessionId = doc["session"]["id"].as<String>();
  if (sessionId.length() == 0 || sessionId == lastHandledSessionId) return;

  lastHandledSessionId = sessionId;
  Serial.println("[deposit] session opened: " + sessionId);

  float baseline = readStableWeightKg(6000);
  if (!isfinite(baseline)) {
    Serial.println("[deposit] no stable baseline reading; skipping session");
    return;
  }

  // Wait for the resident to open the lid by hand.
  unsigned long waitStart = millis();
  bool opened = false;
  while (millis() - waitStart < SESSION_WAIT_MS) {
    if (estopActive()) stopActuators();
    if (!lidClosed()) {
      opened = true;
      break;
    }
    delay(100);
  }
  if (!opened) {
    Serial.println("[deposit] timed out waiting for lid to open");
    return;
  }

  // Wait for the lid to be closed again, then let the load cell settle.
  unsigned long closedStart = millis();
  while (millis() - closedStart < SESSION_WAIT_MS) {
    if (lidClosed()) break;
    delay(100);
  }
  if (!lidClosed()) {
    Serial.println("[deposit] timed out waiting for lid to close");
    return;
  }
  delay(LID_SETTLE_MS);

  float after = readStableWeightKg(6000);
  if (!isfinite(after)) {
    Serial.println("[deposit] no stable weight reading after lid closed");
    return;
  }
  float delta = after - baseline;
  if (delta < MIN_DEPOSIT_KG || delta > WEIGHT_MAX_KG) {
    Serial.printf("[deposit] ignoring out-of-range delta %.2f kg\n", delta);
    return;
  }

  JsonDocument out;
  out["sessionId"] = sessionId;
  out["weightKg"] = round2(delta);
  String body;
  serializeJson(out, body);
  String outResp;
  if (apiRequest("POST", "/api/device/deposits", body, outResp)) {
    Serial.printf("[deposit] recorded %.2f kg\n", delta);
  } else {
    Serial.println("[deposit] upload failed: " + outResp);
  }
}

/* ------------------------- WiFi ------------------------------------------ */
void ensureWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (lastWifiAttempt != 0 && millis() - lastWifiAttempt < 15000UL) return;
  lastWifiAttempt = millis();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.println("[wifi] reconnecting...");
}

/* ------------------------- Setup / loop ---------------------------------- */
void setup() {
  Serial.begin(115200);
  delay(200);

  pinMode(PIN_RELAY_MOTOR, OUTPUT);
  digitalWrite(PIN_RELAY_MOTOR, RELAY_OFF_LEVEL);
  pinMode(PIN_RELAY_PUMP, OUTPUT);
  digitalWrite(PIN_RELAY_PUMP, RELAY_OFF_LEVEL);
  pinMode(PIN_LID_SWITCH, INPUT_PULLUP);
  pinMode(PIN_ESTOP, INPUT_PULLUP);

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_MOISTURE_ADC, ADC_11db);

  tempSensors.begin();
  tempSensors.setResolution(12);

  scale.begin(PIN_HX711_DT, PIN_HX711_SCK);
  scale.set_scale(HX711_CALIBRATION);
  delay(500);
  if (scale.is_ready()) scale.tare();
  else Serial.println("[scale] HX711 not ready at boot; check wiring");

  if (PIN_FLOW_METER >= 0) {
    pinMode(PIN_FLOW_METER, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_FLOW_METER), onFlowPulse, FALLING);
  }

  Serial.printf("\nCompostIQ firmware %s — device %s\n", FW_VERSION, DEVICE_ID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000UL) {
    delay(500);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[wifi] connected %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("\n[wifi] not connected yet; will keep retrying");
  }
  lastWifiAttempt = millis();
}

void loop() {
  ensureWiFi();
  if (estopActive()) stopActuators();

  if (millis() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
    lastHeartbeat = millis();
    sendHeartbeat();
  }
  if (millis() - lastReadings >= READINGS_INTERVAL_MS) {
    lastReadings = millis();
    sendReadings();
  }
  if (millis() - lastCommands >= COMMANDS_INTERVAL_MS) {
    lastCommands = millis();
    handleCommands();
  }
  handleDepositSession();
  delay(50);
}
