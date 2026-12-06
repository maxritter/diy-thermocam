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
// A blended HUD box, or the ink extent of one printed string (inclusive screen pixels)
struct HudItem {
	bool isText;
	int x0, y0, x1, y1;
	std::string text;
};
void hud_log_start();
std::vector<HudItem> hud_log_stop();

void reset_state();
void push_tap(int x, int y, int hold_polls = 2, int release_polls = 2);
void clear_touches();
void set_serial_trigger_once(bool v);
int serial_poll_count();
int bootloader_enter_count();
uint16_t sim_rad_emissivity_q313();
bool save_png_2x(const std::string& path);
void synthesize_thermal_scene(bool hq_v2);
void set_lepton_fails(bool fails);
int raw_save_count();
int bmp_save_count();
// Visual JPEGs a save left on the fake SD card
int visual_jpeg_count();
// Results of the next Lepton reads (true = good frame); afterwards set_lepton_fails applies
void set_lepton_script(const std::vector<bool>& results);
} // namespace sim
