// Legacy USB protocol v1 (Thermal Live Viewer) against the real connection.cpp and create.cpp.
// Built with -DSIM_REAL_CONNECTION so the sim's checkSerial() stub steps aside.
#include <Arduino.h>
#include <cassert>
#include <cstdio>
#include <string>
#include <globaldefines.h>
#include <globalvariables.h>
#include <connection.h>
#include <create.h>
#include <calibration.h>
#include "sim_harness.h"

static int g_passed = 0;
#define RUN_TEST(fn) do { fn(); g_passed++; printf("  PASS: %s\n", #fn); } while (0)

// Run the protocol v1 frame loop: one Lepton read per command, `firstGood` good reads, then failures
static std::string run_session(bool hq, const std::string& commands, int firstGood) {
	sim::reset_state();
	sim::synthesize_thermal_scene(hq);
	sim::set_lepton_script(std::vector<bool>(static_cast<size_t>(firstGood), true));
	sim::set_lepton_fails(true);
	Serial.host = commands + static_cast<char>(CMD_END);
	serialOutput();
	return Serial.out;
}

// A raw frame requested after a colour frame, when the next Lepton read fails, must not send the
// colour-converted buffer as raw data, and the limits must stay those of the last good frame.
static void test_raw_frame_after_failed_read_sends_no_frame() {
	sim::reset_state();
	sim::synthesize_thermal_scene(false);
	const uint16_t mn = minValue, mx = maxValue;
	std::string one = run_session(false, std::string(1, static_cast<char>(CMD_FRAME_COLOR)), 1);
	std::string two = run_session(false, std::string{static_cast<char>(CMD_FRAME_COLOR), static_cast<char>(CMD_FRAME_RAW)}, 1);
	printf("    colour frame %zu bytes; then failed read + raw request: %zu more bytes, limits %.2f..%.2f (were %.2f..%.2f)\n",
		one.size(), two.size() - one.size(), calFunction(minValue), calFunction(maxValue), calFunction(mn), calFunction(mx));
	assert(two.size() == one.size() + 1);
	assert(static_cast<uint8_t>(two.back()) == CMD_INVALID);
	assert(minValue == mn && maxValue == mx);
}

// Display frames: the second one, after a failed read, must not re-scan and re-colour the already
// coloured buffer (V1/low-res) or re-filter the stale one (V2 HQ); nothing new is sent.
static void test_display_frame_after_failed_read_sends_no_frame() {
	for (int hq = 0; hq <= 1; ++hq) {
		const std::string disp(1, static_cast<char>(CMD_FRAME_DISPLAY));
		sim::reset_state();
		sim::synthesize_thermal_scene(hq != 0);
		const uint16_t mnVal = minTempVal, mxVal = maxTempVal, mxPos = maxTempPos;
		std::string one = run_session(hq != 0, disp, 1);
		std::string two = run_session(hq != 0, disp + disp, 1);
		printf("    %s display frame %zu bytes; after failed read: %zu more bytes, hotspot %.2f (was %.2f)\n",
			hq ? "V2 HQ" : "V1/low-res", one.size(), two.size() - one.size(),
			calFunction(maxTempVal), calFunction(mxVal));
		assert(two.size() == one.size() + 1);
		assert(static_cast<uint8_t>(two.back()) == CMD_INVALID);
		assert(minTempVal == mnVal && maxTempVal == mxVal && maxTempPos == mxPos);
	}
}

// A save request whose Lepton read fails must not write a .BMP of stale data or acknowledge a save
static void test_save_frame_after_failed_read_saves_nothing() {
	sim::reset_state();
	sim::synthesize_thermal_scene(false);
	convertEnabled = true;
	visualEnabled = true; // the visual JPEG is written before the Lepton read
	sim::set_lepton_fails(true);
	Serial.host = std::string{static_cast<char>(CMD_FRAME_SAVE), static_cast<char>(CMD_END)};
	serialOutput();
	printf("    failed read + save request: reply %u (%zu bytes), BMP saves %d, visual JPEGs left %d\n",
		Serial.out.empty() ? 999u : static_cast<uint8_t>(Serial.out[0]), Serial.out.size(), sim::bmp_save_count(),
		sim::visual_jpeg_count());
	assert(Serial.out.size() == 1);
	assert(static_cast<uint8_t>(Serial.out[0]) == CMD_INVALID);
	assert(sim::bmp_save_count() == 0 && sim::raw_save_count() == 0);
	assert(sim::visual_jpeg_count() == 0);
}

int main() {
	printf("Running Firmware V1/V2 USB protocol v1 simulator tests...\n");
	RUN_TEST(test_raw_frame_after_failed_read_sends_no_frame);
	RUN_TEST(test_display_frame_after_failed_read_sends_no_frame);
	RUN_TEST(test_save_frame_after_failed_read_saves_nothing);
	printf("All %d protocol v1 simulator tests passed!\n", g_passed);
	return 0;
}
