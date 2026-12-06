#pragma once
// Fake i2c_t3 bus for host tests: requestFrom() serves bytes the test queued in `rx`
#include <Arduino.h>
#include <deque>

#ifndef I2C_NOSTOP
#define I2C_NOSTOP 0
#define I2C_STOP 1
#endif

struct SimWire {
	std::deque<uint8_t> rx;
	size_t available_ = 0;
	void begin() {}
	void beginTransmission(int) {}
	size_t write(uint8_t) { return 1; }
	size_t send(uint8_t) { return 1; }
	uint8_t endTransmission(int = I2C_STOP) { return 0; }
	uint8_t requestFrom(int, int n) {
		available_ = std::min(rx.size(), static_cast<size_t>(n));
		return static_cast<uint8_t>(available_);
	}
	int read() {
		if (available_ == 0 || rx.empty()) return -1;
		available_--;
		int b = rx.front();
		rx.pop_front();
		return b;
	}
};
inline SimWire Wire;
