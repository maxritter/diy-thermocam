#include <Arduino.h>
#include <EEPROM.h>
#include <cassert>
#include <cstdio>
#include <cstring>
#include <sys/stat.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <hardware.h>
#include <display.h>
#include <gui.h>
#include <livemode.h>
#include <mainmenu.h>
#include <settingsmenu.h>
#include <loadmenu.h>
#include <videomenu.h>
#include <create.h>
#include <calibration.h>
#include <camera.h>
#include <save.h>
#include <mlx90614.h>
#include <videomenu.h>
#include <i2c_t3.h>
#include <cmath>
#include "sim_harness.h"

static int g_passed = 0;
#define RUN_TEST(fn) do { fn(); g_passed++; printf("  PASS: %s\n", #fn); } while (0)

static bool fb_has_nonzero_color(uint16_t col) {
	for (int i = 0; i < 320 * 240; ++i)
		if (sim_fb[i] == col) return true;
	return false;
}

static void test_boot_splash_v1_and_v2() {
	sim::reset_state();
	teensyVersion = teensyVersion_old;
	bootScreen();
	assert(fb_has_nonzero_color(UI_ACCENT));
	assert(fb_has_nonzero_color(UI_BG_DARK));

	teensyVersion = teensyVersion_new;
	bootScreen();
	assert(fb_has_nonzero_color(UI_INDIGO));
	assert(fb_has_nonzero_color(UI_ACCENT_HI));
}

static void test_live_hud_v2_hq_and_v1_lowres() {
	sim::reset_state();
	sim::synthesize_thermal_scene(true);
	displayInfos();
	displayBuffer();
	assert(fb_has_nonzero_color(UI_HUD_TEXT));
	assert(fb_has_nonzero_color(UI_HUD_OK));

	sim::reset_state();
	sim::synthesize_thermal_scene(false);
	displayInfos();
	displayBuffer();
	assert(fb_has_nonzero_color(UI_HUD_TEXT));
	assert(fb_has_nonzero_color(UI_HUD_ACCENT));
}

// Live loop with the real create.cpp pipeline: a good frame, then a Lepton read that fails
// (frame timeout, resync, or menu abort). The failed frame must not change the colour-scale
// limits, the hotspot/coldspot readings, or save a .DAT from whatever smallBuffer then holds.
static void test_failed_lepton_read_keeps_scale_and_hotspot() {
	for (int hq = 0; hq <= 1; ++hq) {
		sim::reset_state();
		sim::synthesize_thermal_scene(hq != 0);
		createThermalImg();
		displayInfos();
		displayBuffer();
		const uint16_t mn = minValue, mx = maxValue;
		const uint16_t mnVal = minTempVal, mxVal = maxTempVal;
		const uint16_t mnPos = minTempPos, mxPos = maxTempPos;
		assert(calFunction(mn) > 15.0f && calFunction(mx) < 60.0f);

		sim::set_lepton_fails(true);
		imgSave = imgSave_create;
		assert(!createThermalImg());
		printf("    %s failed read: scale %.2f..%.2f, hotspot %.2f (was %.2f..%.2f)\n",
			hq ? "V2 HQ" : "V1/low-res", calFunction(minValue), calFunction(maxValue),
			calFunction(maxTempVal), calFunction(mn), calFunction(mx));
		assert(minValue == mn && maxValue == mx);
		assert(minTempVal == mnVal && maxTempVal == mxVal);
		assert(minTempPos == mnPos && maxTempPos == mxPos);
		assert(sim::raw_save_count() == 0);

		// The next good frame is measured and saved normally
		sim::set_lepton_fails(false);
		assert(createThermalImg());
		assert(minValue == mn && maxValue == mx && maxTempPos == mxPos);
		assert(sim::raw_save_count() == 1);
		imgSave = imgSave_disabled;
	}
}

// ---------------------------------------------------------------------------
// Live HUD label geometry (strings from the user report, longest values, Fahrenheit)
// ---------------------------------------------------------------------------

struct HudScene {
	bool hq;
	bool fahrenheit;
	bool warmup;
	float spot;        // display units
	float minC, maxC;  // Celsius, radiometric Lepton 3.5
	int minX, minY, maxX, maxY; // marker positions in screen pixels (even)
};

static uint16_t raw_for_celsius(float c) {
	return static_cast<uint16_t>(lroundf((c + 273.15f) * 100.0f));
}

static std::vector<sim::HudItem> render_hud_scene(const HudScene& s) {
	sim::reset_state();
	sim::synthesize_thermal_scene(s.hq);
	tempFormat = s.fahrenheit ? tempFormat_fahrenheit : tempFormat_celcius;
	calStatus = s.warmup ? cal_warmup : cal_standard;
	calTimer = static_cast<long>(millis()) - 8000; // "22s left"
	spotTemp = s.spot;
	minValue = minTempVal = raw_for_celsius(s.minC);
	maxValue = maxTempVal = raw_for_celsius(s.maxC);
	minTempPos = static_cast<uint16_t>((s.minY / 2) * 160 + (s.minX / 2));
	maxTempPos = static_cast<uint16_t>((s.maxY / 2) * 160 + (s.maxX / 2));
	sim::hud_log_start();
	displayInfos();
	std::vector<sim::HudItem> log = sim::hud_log_stop();
	displayBuffer();
	return log;
}

static const sim::HudItem* box_before(const std::vector<sim::HudItem>& log, size_t textIdx) {
	for (size_t i = textIdx; i-- > 0;)
		if (!log[i].isText) return &log[i];
	return nullptr;
}

static const sim::HudItem* find_text(const std::vector<sim::HudItem>& log, const char* text, size_t* idx) {
	for (size_t i = 0; i < log.size(); ++i)
		if (log[i].isText && log[i].text == text) { *idx = i; return &log[i]; }
	return nullptr;
}

static bool overlaps(const sim::HudItem& a, int x0, int y0, int x1, int y1) {
	return a.x0 <= x1 && x0 <= a.x1 && a.y0 <= y1 && y0 <= a.y1;
}

static int g_minMarginX = 1000;

// Every HUD string must lie inside the box blended right before it, with at least 1 px around it
static void assert_texts_inside_boxes(const std::vector<sim::HudItem>& log, const char* scene) {
	for (size_t i = 0; i < log.size(); ++i) {
		if (!log[i].isText) continue;
		const sim::HudItem& t = log[i];
		const sim::HudItem* b = box_before(log, i);
		int ml = b ? t.x0 - b->x0 : -1, mr = b ? b->x1 - t.x1 : -1;
		bool ok = b && ml >= 1 && mr >= 1 && t.y0 > b->y0 && t.y1 < b->y1;
		if (!ok) {
			printf("    %s: \"%s\" ink x %d..%d y %d..%d, box x %d..%d y %d..%d\n", scene, t.text.c_str(),
				t.x0, t.x1, t.y0, t.y1, b ? b->x0 : -1, b ? b->x1 : -1, b ? b->y0 : -1, b ? b->y1 : -1);
		}
		assert(ok);
		g_minMarginX = std::min(g_minMarginX, std::min(ml, mr));
	}
}

static void test_hud_boxes_cover_report_strings() {
	const HudScene scenes[] = {
		// warmup: "Sensor warmup, 22s left", "WARMUP", "17.24C", C/H markers
		{false, false, true, 17.24f, 15.0f, 30.0f, 40, 60, 220, 180},
		{true, false, true, 17.24f, 15.0f, 30.0f, 40, 60, 220, 180},
		// longest Celsius values: "-20.00C" / "380.00C" spot, "-20.00" / "380.00" labels, bar "-20".."380"
		{false, false, false, -20.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		{true, false, false, -20.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		{false, false, false, 380.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		{true, false, false, 380.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		// Fahrenheit: "716.00F" / "-4.00F" spot, "-4.00" / "716.00" labels
		{false, true, false, 716.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		{true, true, false, 716.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		{false, true, false, -4.0f, -20.0f, 380.0f, 40, 60, 220, 180},
		{true, true, false, -4.0f, -20.0f, 380.0f, 40, 60, 220, 180},
	};
	for (const HudScene& s : scenes) {
		char name[64];
		snprintf(name, sizeof(name), "%s %s%s spot %.2f", s.hq ? "V2 HQ" : "V1/low-res",
			s.fahrenheit ? "F" : "C", s.warmup ? " warmup" : "", s.spot);
		std::vector<sim::HudItem> log = render_hud_scene(s);
		size_t idx = 0;
		if (s.warmup) {
			assert(find_text(log, "Sensor warmup, 22s left", &idx));
			assert(find_text(log, "WARMUP", &idx));
		}
		char spot[16];
		snprintf(spot, sizeof(spot), "%.2f%c", s.spot, s.fahrenheit ? 'F' : 'C');
		assert(find_text(log, spot, &idx));
		assert_texts_inside_boxes(log, name);
	}
	printf("    smallest horizontal text-to-box margin: %d px\n", g_minMarginX);
}

// MLX90614 spot sensor: an SMBus read whose PEC byte does not match (a bit error on the bus) must
// not change the reading. Vectors: datasheet read-word example 0x3AD2 / PEC 0x30, the rest from an
// independent bitwise CRC-8 (poly 0x07) over {0xB4, cmd, 0xB5, LSB, MSB}.
static void mlx_queue(uint8_t lsb, uint8_t msb, uint8_t pec) {
	Wire.rx.push_back(lsb);
	Wire.rx.push_back(msb);
	Wire.rx.push_back(pec);
}

static void test_mlx90614_pec_rejects_bit_errors() {
	sim::reset_state();
	Wire.rx.clear();
	mlx_queue(0xD2, 0x3A, 0x30); // 28.00 C, datasheet PEC
	float good = mlx90614_getTemp();
	assert(fabsf(good - 28.00f) < 0.01f);

	// MSB bit error 0x3A -> 0x3E (48.48 C, in range) with the original PEC, on the read and its retry
	mlx_queue(0xD2, 0x3E, 0x30);
	mlx_queue(0xD2, 0x3E, 0x30);
	float glitch = mlx90614_getTemp();
	printf("    bit error on the bus: spot %.2f C (last good %.2f C)\n", glitch, good);
	assert(fabsf(glitch - good) < 0.01f);
	assert(Wire.rx.empty()); // one retry, then the last good value

	// A bad first read and a good retry: the retry is used
	mlx_queue(0xD2, 0x3E, 0x30);
	mlx_queue(0xD4, 0x3A, 0x4E); // 28.04 C
	assert(fabsf(mlx90614_getTemp() - 28.04f) < 0.01f);

	// Ambient register (command 0x06) is checked with its own command byte
	mlx_queue(0x80, 0x39, 0x09); // 21.24 C
	assert(fabsf(mlx90614_getAmb() - 21.24f) < 0.01f);

	// A burst of 15 failing reads on this good sensor (ESD, connector): checking stays on, every
	// read keeps the last good value (a board whose PEC never matched: see test_v2_core)
	for (int i = 0; i < 15; ++i) {
		mlx_queue(0xE0, 0x3A, 0x00);
		mlx_queue(0xE0, 0x3A, 0x00);
		assert(fabsf(mlx90614_getTemp() - 28.04f) < 0.01f);
	}
	assert(Wire.rx.empty());
	mlx_queue(0xE0, 0x3A, 0xE3); // 28.28 C with its PEC: updates again
	assert(fabsf(mlx90614_getTemp() - 28.28f) < 0.01f);
	Wire.rx.clear();
}

// A dead Lepton during an image save: the save gives up after about 3 s of failed reads, so the
// live loop accepts input again (it ignores touches and buttons while imgSave is set)
static void test_failed_reads_during_save_give_up() {
	sim::reset_state();
	sim::synthesize_thermal_scene(false);
	assert(createLiveImage());
	// imgSaveStart() with the visual camera: the JPEG is written before the thermal frame
	visualEnabled = true;
	createSDName(saveFilename);
	camera_get(camera_save);
	assert(sim::visual_jpeg_count() == 1);
	imgSave = imgSave_create;
	sim::set_lepton_fails(true);
	const uint32_t t0 = millis();
	sim::hud_log_start();
	while ((imgSave == imgSave_create) && (millis() - t0 < 10000u)) {
		createLiveImage();
		delay(400); // a real failed read takes 1.2 s
	}
	std::vector<sim::HudItem> log = sim::hud_log_stop();
	size_t idx = 0;
	printf("    save with a dead Lepton: imgSave %d after %u ms, visual JPEGs left %d\n",
		static_cast<int>(imgSave), static_cast<unsigned>(millis() - t0), sim::visual_jpeg_count());
	assert(imgSave == imgSave_disabled);
	assert(sim::visual_jpeg_count() == 0);
	assert(millis() - t0 <= 5000u); // 3 s of failed reads, the 1 s message, one loop step
	assert(find_text(log, "Save failed", &idx) != nullptr);
	assert(sim::raw_save_count() == 0);
}

// Studio (protocol v2) save: a fresh-frame request whose Lepton read fails reports failure and
// leaves the last good statistics alone (the handler then replies with an error, writing nothing)
static void test_studio_acquire_fails_on_failed_read() {
	sim::reset_state();
	sim::synthesize_thermal_scene(false);
	sim::set_lepton_script({true});
	sim::set_lepton_fails(true);
	assert(acquireRawFrameStats(400u));
	const uint16_t mn = minValue, mx = maxValue, mxVal = maxTempVal;
	convertColors(true); // the Studio BMP path colours smallBuffer in place
	bool ok = acquireRawFrameStats(400u);
	printf("    Studio fresh frame after a failed read: ok=%d, limits %.2f..%.2f (were %.2f..%.2f)\n",
		ok, calFunction(minValue), calFunction(maxValue), calFunction(mn), calFunction(mx));
	assert(!ok);
	assert(minValue == mn && maxValue == mx && maxTempVal == mxVal);
}

// A temperature point without a value yet (raw 0, e.g. added while the read failed) is not drawn
// as -273.15
static void test_temp_point_without_value_not_drawn() {
	sim::reset_state();
	sim::synthesize_thermal_scene(true);
	clearTempPoints();
	tempPoints[0][0] = 60 * 160 + 40 + 1;
	tempPoints[0][1] = 0;
	tempPoints[1][0] = 30 * 160 + 100 + 1;
	tempPoints[1][1] = 30000; // 26.85 C
	sim::hud_log_start();
	displayInfos();
	std::vector<sim::HudItem> log = sim::hud_log_stop();
	size_t idx = 0;
	bool shown = find_text(log, "-273.15", &idx) != nullptr;
	printf("    temp point with raw 0 drawn as -273.15: %s\n", shown ? "yes" : "no");
	assert(!shown);
	assert(find_text(log, "26.85", &idx));
	clearTempPoints();
}

static int count_screen_pixels(uint16_t col, int x0, int y0, int x1, int y1) {
	int n = 0;
	for (int y = y0; y <= y1; ++y)
		for (int x = x0; x <= x1; ++x)
			if (sim_fb[y * 320 + x] == col) n++;
	return n;
}

// Screens that redraw from the frame buffers must not show a stale buffer after a failed read
static void test_menus_keep_screen_on_failed_read() {
	const uint16_t sentinel = 0x1234;
	// Hot/cold threshold preview (templimitsmenu.cpp, same helper as the manual limits preview)
	sim::reset_state();
	sim::synthesize_thermal_scene(true);
	for (int i = 0; i < 19200; ++i) smallBuffer[i] = sentinel;
	sim::set_lepton_fails(true);
	hotColdMode = hotColdMode_hot;
	sim::push_tap(237, 209); // OK
	hotColdChooser();
	int preview = count_screen_pixels(sentinel, 80, 32, 239, 151);
	hotColdMode = hotColdMode_disabled;

	// Combined-mode alignment refresh (adjustcombined.cpp)
	sim::reset_state();
	sim::synthesize_thermal_scene(true);
	for (int i = 0; i < 76800; ++i) bigBuffer[i] = sentinel;
	sim::set_lepton_fails(true);
	adjustCombinedRefresh();
	int adjust = count_screen_pixels(sentinel, 0, 0, 319, 239);
	printf("    stale pixels drawn after a failed read: limits preview %d, combined alignment %d\n", preview, adjust);
	assert(preview == 0 && adjust == 0);
}

// Video recording overlays (normal REC and INTERVAL REC) with their longest strings
static void test_video_overlay_boxes_cover_text() {
	for (int hq = 0; hq <= 1; ++hq) {
		sim::reset_state();
		sim::synthesize_thermal_scene(hq != 0);
		const char* name = hq ? "V2 HQ video overlay" : "V1/low-res video overlay";
		sim::hud_log_start();
		drawVideoRecordingOverlay(99999, 99u * 60u + 59u);
		assert_texts_inside_boxes(sim::hud_log_stop(), name);
		sim::hud_log_start();
		drawVideoIntervalOverlay(false, 99999, 3600);
		assert_texts_inside_boxes(sim::hud_log_stop(), name);
		sim::hud_log_start();
		drawVideoIntervalOverlay(true, 99999, 0);
		assert_texts_inside_boxes(sim::hud_log_stop(), name);
	}
}

// The min/max labels sit beside their marker: never on the marker, the centre spot reticle,
// or the spot temperature pill, and always on-screen clear of the top/bottom pills and colour bar
static void test_minmax_labels_clear_of_markers_and_reticle() {
	const int pts[][2] = {
		{160, 120}, {170, 120}, {150, 112}, {160, 132}, {160, 150}, {176, 140}, {140, 104},
		{0, 0}, {318, 0}, {0, 238}, {318, 238}, {258, 120}, {300, 120}, {160, 2}, {160, 236},
		{100, 60}, {240, 200},
	};
	for (int hq = 0; hq <= 1; ++hq) {
		for (const auto& p : pts) {
			HudScene s = {hq != 0, false, false, 380.0f, -20.0f, 380.0f,
				(p[0] < 160) ? 250 : 30, 200, p[0], p[1]};
			std::vector<sim::HudItem> log = render_hud_scene(s);
			size_t spotIdx = 0, idx = 0;
			assert(find_text(log, "380.00C", &spotIdx));
			const sim::HudItem* pill = box_before(log, spotIdx);
			const char* labels[2] = {"-20.00", "380.00"};
			const int at[2][2] = {{s.minX, s.minY}, {s.maxX, s.maxY}};
			for (int k = 0; k < 2; ++k) {
				assert(find_text(log, labels[k], &idx));
				const sim::HudItem* b = box_before(log, idx);
				int16_t mx, my;
				calculatePointPos(&mx, &my, static_cast<uint16_t>((at[k][1] / 2) * 160 + at[k][0] / 2));
				bool onMarker = overlaps(*b, mx - 4, my - 4, mx + 4, my + 4);
				bool onReticle = overlaps(*b, 144, 104, 175, 135);
				bool onPill = overlaps(*b, pill->x0, pill->y0, pill->x1, pill->y1);
				bool offArea = b->x0 < 2 || b->x1 > 261 || b->y0 < 22 || b->y1 > 217;
				if (onMarker || onReticle || onPill || offArea) {
					printf("    %s label %s for marker (%d,%d): box x %d..%d y %d..%d%s%s%s%s\n",
						hq ? "V2 HQ" : "V1/low-res", labels[k], mx, my, b->x0, b->x1, b->y0, b->y1,
						onMarker ? " ON MARKER" : "", onReticle ? " ON RETICLE" : "",
						onPill ? " ON SPOT PILL" : "", offArea ? " OFF AREA" : "");
				}
				assert(!onMarker && !onReticle && !onPill && !offArea);
			}
		}
	}
}

// Each min/max label box must stay off BOTH markers, the reticle, the spot pill and, during
// warmup, the "Sensor warmup" pill
static void check_label_boxes(const HudScene& s, const char* minLabel, const char* maxLabel, const char* spotText) {
	std::vector<sim::HudItem> log = render_hud_scene(s);
	size_t idx = 0;
	assert(find_text(log, spotText, &idx));
	const sim::HudItem pill = *box_before(log, idx);
	sim::HudItem warm = {false, 0, 0, -1, -1, ""};
	if (s.warmup) {
		assert(find_text(log, "Sensor warmup, 22s left", &idx));
		warm = *box_before(log, idx);
	}
	int16_t mk[2][2];
	calculatePointPos(&mk[0][0], &mk[0][1], static_cast<uint16_t>((s.minY / 2) * 160 + s.minX / 2));
	calculatePointPos(&mk[1][0], &mk[1][1], static_cast<uint16_t>((s.maxY / 2) * 160 + s.maxX / 2));
	const char* labels[2] = {minLabel, maxLabel};
	for (int k = 0; k < 2; ++k) {
		assert(find_text(log, labels[k], &idx));
		const sim::HudItem* b = box_before(log, idx);
		bool onMarker = false;
		for (int m = 0; m < 2; ++m)
			onMarker = onMarker || overlaps(*b, mk[m][0] - 4, mk[m][1] - 4, mk[m][0] + 4, mk[m][1] + 4);
		bool onReticle = spotEnabled && overlaps(*b, 144, 104, 175, 135);
		bool onPill = overlaps(*b, pill.x0, pill.y0, pill.x1, pill.y1);
		bool onWarmup = s.warmup && overlaps(*b, warm.x0, warm.y0, warm.x1, warm.y1);
		if (onMarker || onReticle || onPill || onWarmup) {
			printf("    %s label %s (markers %d,%d / %d,%d): box x %d..%d y %d..%d%s%s%s%s\n",
				s.hq ? "V2 HQ" : "V1/low-res", labels[k], mk[0][0], mk[0][1], mk[1][0], mk[1][1],
				b->x0, b->x1, b->y0, b->y1, onMarker ? " ON A MARKER" : "", onReticle ? " ON RETICLE" : "",
				onPill ? " ON SPOT PILL" : "", onWarmup ? " ON WARMUP PILL" : "");
		}
		assert(!onMarker && !onReticle && !onPill && !onWarmup);
	}
}

// Close markers: the min label must not cover the max marker (and the other way round)
static void test_minmax_labels_avoid_the_other_marker() {
	const int pairs[][4] = {{60, 100, 76, 100}, {76, 100, 60, 100}, {120, 60, 120, 76}, {200, 180, 214, 186}};
	for (int hq = 0; hq <= 1; ++hq)
		for (const auto& p : pairs)
			check_label_boxes({hq != 0, false, false, 17.24f, 12.5f, 56.03f, p[0], p[1], p[2], p[3]},
				"12.50", "56.03", "17.24C");
}

// During warmup the labels must stay above the "Sensor warmup, Ns left" pill (y 198..213)
static void test_warmup_labels_avoid_warmup_pill() {
	const int pts[][2] = {{100, 206}, {160, 200}, {60, 196}, {250, 210}};
	for (int hq = 0; hq <= 1; ++hq)
		for (const auto& p : pts)
			check_label_boxes({hq != 0, false, true, 17.24f, 15.0f, 30.0f, 30, 60, p[0], p[1]},
				"C", "H", "17.24C");
}

static void test_main_menu_navigation_and_serial_poll() {
	sim::reset_state();
	byte page = 0;
	drawMainMenu(page);
	// Tap "More >" (237, 209), then tap "< Live" (83, 209)
	sim::push_tap(237, 209);
	sim::push_tap(83, 209);
	mainMenuHandler(&page);
	assert(page == 1);
	assert(sim::serial_poll_count() > 0);
}

static void test_palette_picker_selection_and_apply() {
	sim::reset_state();
	colorScheme = colorScheme_ironblack;
	// Ironblack is index 10 -> page 2 (indices 8, 9, 10, 11). Tap row 3 (index 11 = Lava) at (120, 160), then Apply (200, 209)
	sim::push_tap(120, 160);
	sim::push_tap(200, 209);
	bool exitLive = colorMenu();
	assert(exitLive);
	assert(colorScheme == colorScheme_lava);
	assert(EEPROM.read(eeprom_colorScheme) == colorScheme_lava);
}

static void test_overlays_grid_and_theme_cycle() {
	sim::reset_state();
	assert(uiThemeMode == uiTheme_dark);
	assert(spotEnabled == true);
	// Tap Spot tile (tile index 3 -> col 0, row 1 -> center 58, 108)
	// Tap Theme tile (tile index 7 -> col 1, row 2 -> center 160, 159)
	// Tap "< Back" (83, 209)
	sim::push_tap(58, 108);
	sim::push_tap(160, 159);
	sim::push_tap(83, 209);
	bool exitLive = liveDispMenu();
	assert(!exitLive);
	assert(spotEnabled == false);
	assert(uiThemeMode == uiTheme_light);
	assert(EEPROM.read(eeprom_uiTheme) == uiTheme_light);
}

static void test_theme_menu_all_three_modes() {
	sim::reset_state();
	// Tap High-Contrast card (160, 160), then "< Back" (83, 209)
	sim::push_tap(160, 160);
	sim::push_tap(83, 209);
	themeMenu();
	assert(uiThemeMode == uiTheme_highContrast);
	assert(EEPROM.read(eeprom_uiTheme) == uiTheme_highContrast);
	assert(fb_has_nonzero_color(0xFFFFu)); // pure white border/text
}

static void test_status_screen_v1_and_v2() {
	sim::reset_state();
	sim::push_tap(83, 209); // "< Back"
	showStatusScreen();
	assert(fb_has_nonzero_color(UI_OK));
	assert(sim::serial_poll_count() > 0);

	// Also verify V1 (smallBuffer only, no bigBuffer) renders cleanly without crashing
	sim::reset_state();
	teensyVersion = teensyVersion_old;
	hqRes = false;
	bigBuffer = nullptr;
	sim::push_tap(83, 209);
	showStatusScreen();
	assert(fb_has_nonzero_color(UI_OK));
}

static void test_load_menu_date_picker_minus_plus_fixed() {
	sim::reset_state();
	int items[3] = {2024, 2025, 2026};
	// Tap "+" (button 1 at 272, 106) -> moves from index 0 to index 1, then Choose (237, 209)
	sim::push_tap(272, 106);
	sim::push_tap(237, 209);
	int chosen = loadMenu((char*)"LOAD FILE: YEAR", items, 3);
	assert(chosen == 1);

	// Tap "-" (button 0 at 48, 106) -> wraps from index 0 to index 2, then Choose (237, 209)
	sim::push_tap(48, 106);
	sim::push_tap(237, 209);
	int chosenWrap = loadMenu((char*)"LOAD FILE: YEAR", items, 3);
	assert(chosenWrap == 2);
}

static void test_touch_release_lockout_arms_correctly() {
	sim::reset_state();
	touchIrqFlag = true;
	showMenu = showMenu_desired;
	longTouch = true;
	ui_waitTouchReleaseAndLockout(250u);
	assert(!touchIrqFlag);
	assert(showMenu == showMenu_disabled);
	assert(!longTouch);
	assert(touchLockoutUntilMs >= millis() + 200u);
}

static void test_emissivity_menu_presets_stepper_and_save() {
	sim::reset_state();
	// Tap "Metal 0.70" preset (btn 5 at x=240..308, y=108..176 -> 274, 142),
	// then tap "+" (btn 1 at 273, 67) -> 0.71, then tap "Save" (btn 7 at 237, 209)
	sim::push_tap(274, 142);
	sim::push_tap(273, 67);
	sim::push_tap(237, 209);
	emissivityMenu();
	// 0.71 * 8192 = 5816
	assert(sim::sim_rad_emissivity_q313() == 5816u);
}

static void test_firmware_update_menu_cancel_and_confirm() {
	sim::reset_state();
	// Tap "No" (left pill at 83, 209) -> must NOT enter bootloader
	sim::push_tap(83, 209);
	firmwareUpdateMenu();
	assert(sim::bootloader_enter_count() == 0);

	// Tap "Yes" (right pill at 237, 209) -> enters HalfKay bootloader once
	sim::push_tap(237, 209);
	firmwareUpdateMenu();
	assert(sim::bootloader_enter_count() == 1);
}

static void export_screenshots(const std::string& dir) {
	mkdir(dir.c_str(), 0755);

	// 1. V2 Boot splash
	sim::reset_state();
	bootScreen();
	sim::save_png_2x(dir + "/01-boot-v2.png");

	// 2. V1 Boot splash
	sim::reset_state();
	teensyVersion = teensyVersion_old;
	bootScreen();
	sim::save_png_2x(dir + "/01b-boot-v1.png");

	// 3. V2 HQ Live HUD (Ironblack)
	sim::reset_state();
	sim::synthesize_thermal_scene(true);
	displayInfos();
	displayBuffer();
	sim::save_png_2x(dir + "/02-live-hud-v2-hq.png");

	// 4. V1 160x120 Live HUD (Rainbow)
	sim::reset_state();
	colorScheme = colorScheme_rainbow;
	sim::synthesize_thermal_scene(false);
	displayInfos();
	displayBuffer();
	sim::save_png_2x(dir + "/02b-live-hud-v1.png");

	// 5. V2 Main Menu Page 1 & 2 (Dark) + Page 2 V1 + Light Theme
	sim::reset_state();
	drawMainMenu(0);
	sim::save_png_2x(dir + "/03-main-menu-p1-dark.png");
	drawMainMenu(1);
	sim::save_png_2x(dir + "/03b-main-menu-p2-v2-dark.png");
	teensyVersion = teensyVersion_old;
	laserEnabled = true;
	drawMainMenu(1);
	sim::save_png_2x(dir + "/03c-main-menu-p2-v1-dark.png");
	teensyVersion = teensyVersion_new;
	ui_setThemeMode(uiTheme_light);
	drawMainMenu(0);
	sim::save_png_2x(dir + "/03d-main-menu-p1-light.png");

	// 6. Visual Palette Picker & 3x3 Overlays Grid
	sim::reset_state();
	drawColorMenuPage(2, colorScheme_ironblack);
	sim::save_png_2x(dir + "/04-palette-picker.png");
	drawLiveDispGrid();
	sim::save_png_2x(dir + "/05-overlays-grid.png");

	// 7. Settings, Hardware Settings (6-tile), Emissivity, System Status, Gallery, Video Mode
	settingsMenu();
	sim::save_png_2x(dir + "/06-settings.png");
	hardwareMenu();
	sim::save_png_2x(dir + "/06b-hardware-v2.png");
	teensyVersion = teensyVersion_old;
	hardwareMenu();
	sim::save_png_2x(dir + "/06c-hardware-v1.png");
	teensyVersion = teensyVersion_new;
	sim::push_tap(83, 209); // exit after rendering Emissivity screen
	emissivityMenu();
	sim::save_png_2x(dir + "/06d-emissivity.png");
	drawStatusScreen();
	sim::save_png_2x(dir + "/07-status-v2.png");
	drawLoadMenu();
	sim::save_png_2x(dir + "/08-gallery.png");
	drawVideoModeMenu();
	sim::save_png_2x(dir + "/09-video-mode.png");

	// 8. Live HUD labels: warmup, hotspot at the centre reticle, longest Fahrenheit values
	const HudScene warmupV1 = {false, false, true, 17.24f, 15.0f, 30.0f, 40, 60, 220, 180};
	const HudScene warmupV2 = {true, false, true, 17.24f, 15.0f, 30.0f, 40, 60, 220, 180};
	const HudScene centreV1 = {false, false, false, 17.24f, 12.5f, 56.03f, 60, 70, 160, 120};
	const HudScene centreV2 = {true, false, false, 17.24f, 12.5f, 56.03f, 60, 70, 160, 120};
	const HudScene fahrV1 = {false, true, false, 716.0f, -20.0f, 380.0f, 40, 60, 164, 132};
	render_hud_scene(warmupV1);
	sim::save_png_2x(dir + "/10-live-warmup-v1.png");
	render_hud_scene(warmupV2);
	sim::save_png_2x(dir + "/10b-live-warmup-v2-hq.png");
	render_hud_scene(centreV1);
	sim::save_png_2x(dir + "/11-live-hotspot-centre-v1.png");
	render_hud_scene(centreV2);
	sim::save_png_2x(dir + "/11b-live-hotspot-centre-v2-hq.png");
	render_hud_scene(fahrV1);
	sim::save_png_2x(dir + "/12-live-fahrenheit-extremes-v1.png");

	// 9. Labels at the edges: hottest point beside the colour bar, coldest point at the bottom bar
	const HudScene edgeV1 = {false, false, false, 21.5f, 12.5f, 56.03f, 160, 212, 258, 120};
	const HudScene edgeV2 = {true, false, false, 21.5f, 12.5f, 56.03f, 160, 212, 258, 120};
	render_hud_scene(edgeV1);
	sim::save_png_2x(dir + "/13-live-edges-v1.png");
	render_hud_scene(edgeV2);
	sim::save_png_2x(dir + "/13b-live-edges-v2-hq.png");

	printf("Exported 24 2x (640x480) PNG screenshots to %s/\n", dir.c_str());
}

int main(int argc, char** argv) {
	if (argc >= 3 && strcmp(argv[1], "--screenshots") == 0) {
		export_screenshots(argv[2]);
		return 0;
	}
	printf("Running Firmware 2.54 V1/V2 UI simulator tests...\n");
	RUN_TEST(test_boot_splash_v1_and_v2);
	RUN_TEST(test_live_hud_v2_hq_and_v1_lowres);
	RUN_TEST(test_failed_lepton_read_keeps_scale_and_hotspot);
	RUN_TEST(test_hud_boxes_cover_report_strings);
	RUN_TEST(test_minmax_labels_clear_of_markers_and_reticle);
	RUN_TEST(test_minmax_labels_avoid_the_other_marker);
	RUN_TEST(test_warmup_labels_avoid_warmup_pill);
	RUN_TEST(test_video_overlay_boxes_cover_text);
	RUN_TEST(test_mlx90614_pec_rejects_bit_errors);
	RUN_TEST(test_failed_reads_during_save_give_up);
	RUN_TEST(test_studio_acquire_fails_on_failed_read);
	RUN_TEST(test_temp_point_without_value_not_drawn);
	RUN_TEST(test_menus_keep_screen_on_failed_read);
	RUN_TEST(test_main_menu_navigation_and_serial_poll);
	RUN_TEST(test_palette_picker_selection_and_apply);
	RUN_TEST(test_overlays_grid_and_theme_cycle);
	RUN_TEST(test_theme_menu_all_three_modes);
	RUN_TEST(test_status_screen_v1_and_v2);
	RUN_TEST(test_load_menu_date_picker_minus_plus_fixed);
	RUN_TEST(test_touch_release_lockout_arms_correctly);
	RUN_TEST(test_emissivity_menu_presets_stepper_and_save);
	RUN_TEST(test_firmware_update_menu_cancel_and_confirm);
	printf("All %d simulator tests passed!\n", g_passed);
	return 0;
}
