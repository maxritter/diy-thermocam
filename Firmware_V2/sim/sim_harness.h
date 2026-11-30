#pragma once
#include <cstdint>
#include <string>
#include <vector>

extern uint16_t sim_fb[320 * 240];

struct SimTouchEvent {
	int x;
	int y;
	bool pressed;
};

namespace sim {
void reset_state();
void push_tap(int x, int y, int hold_polls = 2, int release_polls = 2);
void clear_touches();
void set_serial_trigger_once(bool v);
int serial_poll_count();
int bootloader_enter_count();
uint16_t sim_rad_emissivity_q313();
bool save_png_2x(const std::string& path);
void synthesize_thermal_scene(bool hq_v2);
} // namespace sim
