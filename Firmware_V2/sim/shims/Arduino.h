#pragma once
// Like the real Arduino.h, this shim is an umbrella header for its users
// IWYU pragma: begin_exports
#include <cstdint>
#include <cstddef>
#include <cstring>
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <cctype>
#include <algorithm>
#include <string>
// IWYU pragma: end_exports

using byte = uint8_t;
using word = uint16_t;
using boolean = bool;

#ifndef PROGMEM
#define PROGMEM
#endif
#ifndef DMAMEM
#define DMAMEM
#endif
#ifndef pgm_read_byte
#define pgm_read_byte(addr) (*(const uint8_t *)(addr))
#endif
#ifndef F_CPU_ACTUAL
#define F_CPU_ACTUAL 450000000u
#endif
#ifndef HIGH
#define HIGH 1
#endif
#ifndef LOW
#define LOW 0
#endif
#ifndef INPUT
#define INPUT 0
#endif
#ifndef OUTPUT
#define OUTPUT 1
#endif
#ifndef INPUT_PULLDOWN
#define INPUT_PULLDOWN 2
#endif
#ifndef F_CPU
#define F_CPU 144000000u
#endif
#ifndef A14
#define A14 40
#endif
#ifndef A16
#define A16 40
#endif
#ifndef RISING
#define RISING 1
#endif
#ifndef FALLING
#define FALLING 2
#endif

struct String {
	std::string s;
	String() = default;
	String(const char* p) : s(p ? p : "") {}
	String(const std::string& str) : s(str) {}
	String(int v) : s(std::to_string(v)) {}
	size_t length() const { return s.size(); }
	String substring(size_t from, size_t to) const {
		return (from >= s.size()) ? String() : String(s.substr(from, (to > from) ? (to - from) : 0));
	}
	bool operator>=(const String& o) const { return s >= o.s; }
	const char* c_str() const { return s.c_str(); }
	void toCharArray(char* buf, size_t bufsize) const {
		if (!buf || bufsize == 0) return;
		std::strncpy(buf, s.c_str(), bufsize - 1);
		buf[bufsize - 1] = '\0';
	}
};

uint32_t millis();
uint32_t micros();
void delay(uint32_t ms);
void delayMicroseconds(uint32_t us);
int digitalRead(int pin);
void digitalWrite(int pin, int val);
int analogRead(int pin);
void pinMode(int pin, int mode);
void noInterrupts();
void interrupts();
void attachInterrupt(int pin, void (*fn)(), int mode);
void detachInterrupt(int pin);
void yield();

inline char* itoa(int value, char* str, int base) {
	if (base == 16) std::snprintf(str, 16, "%x", value);
	else std::snprintf(str, 16, "%d", value);
	return str;
}

inline char* dtostrf(double val, signed char width, unsigned char prec, char* s) {
	std::snprintf(s, 26, "%*.*f", (int)width, (int)prec, val);
	return s;
}

// USB serial: `in` holds received bytes, `out` what the camera sent. `host` holds commands a
// request/response host (Thermal Live Viewer) sends one at a time, each once `in` is empty.
struct SimSerial {
	std::string in;
	std::string out;
	std::string host;
	void begin(unsigned long) {}
	int available() {
		if (in.empty() && !host.empty()) {
			in.push_back(host[0]);
			host.erase(0, 1);
		}
		return static_cast<int>(in.size());
	}
	int peek() { return in.empty() ? -1 : static_cast<uint8_t>(in[0]); }
	int read() {
		if (in.empty()) return -1;
		int c = static_cast<uint8_t>(in[0]);
		in.erase(0, 1);
		return c;
	}
	String readString() { String s(in); in.clear(); return s; }
	size_t write(uint8_t b) { out.push_back(static_cast<char>(b)); return 1; }
	size_t write(const uint8_t* p, size_t n) { out.append(reinterpret_cast<const char*>(p), n); return n; }
	void flush() {}
	void clear() { in.clear(); }
};
inline SimSerial Serial;
