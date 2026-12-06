#pragma once
#include <cstdint>
struct Metro {
	Metro(unsigned long = 0, uint8_t = 0) {}
	bool check() { return false; }
	void reset() {}
};
