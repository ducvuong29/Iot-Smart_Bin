#include <WiFi.h>
#include <HTTPClient.h>

#if __has_include("device-config.h")
#include "device-config.h"
#else
const char *WIFI_SSID = "YOUR_WIFI_NAME";
const char *WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char *TELEMETRY_URL = "http://192.168.1.10:8000/api/telemetry";
const char *BIN_ID = "esp32-01";
#endif

constexpr int TRIGGER_PIN = 25;
constexpr int ECHO_PIN = 26;

float measureDistance() {
  digitalWrite(TRIGGER_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIGGER_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIGGER_PIN, LOW);
  return pulseIn(ECHO_PIN, HIGH, 30000) * 0.0343f / 2.0f;
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIGGER_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Waiting for Wi-Fi");
    delay(5000);
    return;
  }
  const float distance = measureDistance();
  const bool sensorError = distance < 2 || distance > 400;

  WiFiClient client;
  HTTPClient http;
  if (http.begin(client, TELEMETRY_URL)) {
    http.setConnectTimeout(2500);
    http.setTimeout(2500);
    http.addHeader("Content-Type", "application/json");
    char payload[128];
    if (sensorError) {
      snprintf(payload, sizeof(payload), "{\"bin_id\":\"%s\",\"sensor_error\":true}", BIN_ID);
    } else {
      snprintf(payload, sizeof(payload), "{\"bin_id\":\"%s\",\"distance_cm\":%.2f}", BIN_ID, distance);
    }
    const int code = http.POST(String(payload));
    if (sensorError) {
      Serial.printf("Sensor error, HTTP %d\n", code);
    } else {
      Serial.printf("Distance %.2f cm, HTTP %d\n", distance, code);
    }
    http.end();
  } else {
    Serial.println("Invalid telemetry URL");
  }
  delay(10000);
}
