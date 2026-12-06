#include <Arduino.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <touchscreen.h>
#include <fonts.h>
#include <gui.h>
#include <buttons.h>
#include <mainmenu.h>
#include <settingsmenu.h>
#include <load.h>
#include <loadmenu.h>
#include <videomenu.h>
#include <perf.h>
#include <tc_thermal_core.h>
#include <livemode.h>
#include <temperature.h>
#include "sim_harness.h"

#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

extern uint16_t sim_fb[320 * 240];

static int g_passed = 0;
static int g_failed = 0;

static void check(bool cond, const char* test_name, const std::string& detail) {
	if (!cond) {
		std::fprintf(stderr, "  FAIL [%s]: %s\n", test_name, detail.c_str());
		throw std::runtime_error(detail);
	}
}

static void run_test(const char* name, void (*fn)()) {
	std::printf("[RUN ] %s\n", name);
	try {
		fn();
		g_passed++;
		std::printf("[PASS] %s\n", name);
	} catch (const std::exception& e) {
		std::fprintf(stderr, "[FAIL] %s -> %s\n", name, e.what());
		g_failed++;
	}
}

static void reset_ui_state() {
	g_sim.reset(1000u);
	sim_sd_clear();
	ui_setThemeMode(uiTheme_dark);
	buttons_init();
	buttons_setTextFont(smallFont);
	display_setFont(smallFont);
	display_writeToImage = false;
	touch_capacitive = false;
	diagnostic = diag_ok;
	batPercentage = 84;
	batMillivolts = 3980;
	g_perf = {};
	g_perf.live_fps_x100 = 876;
	loadTouch = loadTouch_none;
	showMenu = showMenu_opened;
	spotEnabled = true;
	colorbarEnabled = true;
	minMaxPoints = minMaxPoints_disabled;
}

// 1. Regression test for V4 Gallery infinite refresh loop on XPT2046 resistive touchscreen:
//    User enters Gallery -> taps Images -> sits idle for 3 seconds while XPT2046 SPI polling
//    pulses PENIRQ and returns stale "Images" tap coordinates with z=0 -> then taps < Back.
static void test_gallery_images_no_infinite_refresh_xpt2046() {
	reset_ui_state();
	sim_sd_add_dat_image("20261125120000.DAT", 30000u);
	sim_sd_add_dat_image("20261125120005.DAT", 31000u);

	// Enable real XPT2046 hardware behavior: SPI poll pulses PENIRQ + stale coords when z==0
	g_sim.xpt2046_penirq_glitch_on_poll = true;
	g_sim.xpt2046_stale_coords = true;
	g_sim.setWatchdog(8000u);

	// t=1100: tap "Images" card center (83, 114) — which also overlaps loadTouch_previous (10..140, 90..150)!
	g_sim.scheduleTap(1100u, 83, 114, 50u);
	// Sit completely idle from t=1150 to t=4200 (3+ seconds!)
	// t=4200: tap "< Back" HUD pill (268, 217) to exit Gallery viewer
	g_sim.scheduleTap(4200u, 268, 217, 50u);

	loadFiles();

	// Should have loaded & flushed the latest image ONCE (NOT looped dozens of times during the 3s idle!)
	check(g_sim.stats.atomic_flushes == 1u,
		"gallery_images_idle_stability",
		"expected exactly 1 atomic image render while idle, got " + std::to_string(g_sim.stats.atomic_flushes));
	// Make sure we actually waited until the t=4200 Back tap (did not exit prematurely)
	check(g_sim.now_ms >= 4200u,
		"gallery_images_stayed_open",
		"exited prematurely at " + std::to_string(g_sim.now_ms) + " ms");
}

// 2. Gallery navigation test: enter Images with 2 images, tap center (should NOT reload),
//    tap Previous (<), tap Next (>), then exit cleanly.
static void test_gallery_images_navigation_and_center_tap() {
	reset_ui_state();
	sim_sd_add_dat_image("20261125120000.DAT", 30000u);
	sim_sd_add_dat_image("20261125120005.DAT", 31000u);

	g_sim.xpt2046_penirq_glitch_on_poll = true;
	g_sim.xpt2046_stale_coords = true;
	g_sim.setWatchdog(10000u);

	g_sim.scheduleTap(1100u, 83, 114, 40u);   // Images card -> render #1
	g_sim.scheduleTap(2000u, 160, 120, 40u);  // Center tap on still image -> MUST NOT reload!
	g_sim.scheduleTap(3000u, 25, 120, 40u);   // "<" Previous -> render #2
	g_sim.scheduleTap(4500u, 295, 120, 40u);  // ">" Next -> render #3
	g_sim.scheduleTap(6000u, 268, 217, 40u);  // "< Back" -> exit

	// Between the first image (t=2000) and leaving (t=5900), navigation must not wipe the
	// screen: images replace each other in one atomic flush (no full-screen "Loading.." flash)
	uint32_t fills_at_open = 0, fills_before_exit = 0;
	g_sim.on_tick = [&](uint32_t now) {
		if (fills_at_open == 0 && now >= 2000u) fills_at_open = g_sim.stats.direct_fill_scr + 1u;
		if (fills_before_exit == 0 && now >= 5900u) fills_before_exit = g_sim.stats.direct_fill_scr + 1u;
	};

	loadFiles();

	check(g_sim.stats.atomic_flushes == 3u,
		"gallery_nav_flush_count",
		"expected 3 image renders (open + prev + next; center tap ignored), got " +
			std::to_string(g_sim.stats.atomic_flushes));
	check(fills_at_open != 0 && fills_before_exit == fills_at_open,
		"gallery_nav_no_full_screen_flash",
		"previous/next wiped the whole screen " + std::to_string(fills_before_exit - fills_at_open) + " time(s)");
}

// 3. Regression test: empty video folder must NOT cause an infinite loop in loadFiles().
static void test_gallery_empty_video_folder_no_infinite_loop() {
	reset_ui_state();
	sim_sd_add_video_folder("20261125120000", 0u); // empty video folder!
	g_sim.setWatchdog(5000u);

	// Tap "Videos" card center (237, 114)
	g_sim.scheduleTap(1100u, 237, 114, 40u);

	loadFiles();

	// Should show "Empty video folder" once and exit cleanly well before watchdog
	check(g_sim.now_ms < 4000u,
		"empty_video_folder_exits",
		"expected clean exit after empty video folder, elapsed to " + std::to_string(g_sim.now_ms) + " ms");
}

// 3b. Viewing an image loads its temperature points; leaving the gallery must give back the
//     user's own live points instead of keeping the image's (or none).
static void test_gallery_restores_live_temp_points() {
	reset_ui_state();
	sim_sd_add_dat_image("20261125120000.DAT", 30000u);
	g_sim.setWatchdog(6000u);
	for (int i = 0; i < 96; i++) { tempPoints[i][0] = 0; tempPoints[i][1] = 0; }
	tempPoints[0][0] = 5000u;
	tempPoints[0][1] = 29500u;

	g_sim.scheduleTap(1100u, 83, 114, 40u);   // Images card -> open image (clears points)
	g_sim.scheduleTap(2500u, 268, 217, 40u);  // "< Back" -> exit gallery

	loadFiles();

	check(tempPoints[0][0] == 5000u && tempPoints[0][1] == 29500u,
		"gallery_live_temp_points_restored",
		"expected live point (5000, 29500), got (" + std::to_string(tempPoints[0][0]) + ", " +
			std::to_string(tempPoints[0][1]) + ")");
}

// 3c. Files named with out-of-range dates (month 13, hour 99, ...) are skipped: the gallery Find
//     uses the name fields as array indices and would write past its stack arrays.
static void test_gallery_skips_out_of_range_file_names() {
	reset_ui_state();
	sim_sd_add_dat_image("20261399990000.DAT", 30000u); // month 13, day 99, hour 99
	sim_sd_add_dat_image("20260000000000.DAT", 30000u); // month 00, day 00
	sim_sd_add_dat_image("20261231246000.DAT", 30000u); // hour 24, minute 60
	g_sim.setWatchdog(6000u);

	g_sim.scheduleTap(1100u, 83, 114, 40u);   // Images card -> must report "No images found"
	g_sim.scheduleTap(3000u, 40, 209, 40u);   // "< Back" on the gallery chooser -> exit

	loadFiles();

	check(g_sim.stats.atomic_flushes == 0u,
		"gallery_out_of_range_names_skipped",
		"expected no image to open, got " + std::to_string(g_sim.stats.atomic_flushes) + " renders");
	check(g_sim.now_ms < 5500u,
		"gallery_out_of_range_names_exit",
		"gallery did not exit cleanly, now " + std::to_string(g_sim.now_ms) + " ms");
}

// 3d. Deleting a video folder must remove every file, even with a gap in the frame numbers
//     (the old sequential walk stopped at the gap, so rmdir failed and the video stayed).
static void test_delete_video_with_frame_gap() {
	reset_ui_state();
	g_sim.setWatchdog(6000u);
	sim_sd_add_video_folder("20261125120000", 12u);
	sim_sd_add_raw_file("/20261125120000/000005.BMP", std::vector<uint8_t>(66u, 0u));
	sd.remove("/20261125120000/000003.DAT"); // gap
	g_sim.scheduleTap(1200u, 237, 209, 40u); // "Yes" in the delete confirmation
	char dir[20] = "20261125120000";
	deleteVideo(dir);
	check(!sim_sd_exists("/20261125120000"),
		"delete_video_gap_folder_removed", "video folder with a frame gap was not removed");
	check(!sim_sd_exists("/20261125120000/000011.DAT") && !sim_sd_exists("/20261125120000/000005.BMP"),
		"delete_video_gap_files_removed", "frames after the gap or companion BMPs were left behind");
}

// 3e. Frame counting: one directory pass for contiguous folders, sequential fallback with gaps.
static void test_video_frame_count_fast_and_gap_fallback() {
	reset_ui_state();
	sim_sd_add_video_folder("20261125120000", 25u);
	sim_sd_add_raw_file("/20261125120000/000004.BMP", std::vector<uint8_t>(66u, 0u));
	sd.chdir("/20261125120000");
	const char* dir = "20261125120000";
	check(getVideoFrameNumber(dir) == 25u, "video_frame_count_contiguous", "expected 25 frames");
	// Folder that cannot be opened (unknown name): sequential fallback must still count frames
	check(getVideoFrameNumber("20991231235959") == 25u, "video_frame_count_open_fail_fallback",
		"expected the sequential fallback to count 25 frames in the current folder");
	sd.remove("/20261125120000/000010.DAT");
	check(getVideoFrameNumber(dir) == 10u, "video_frame_count_gap_fallback",
		"expected 10 playable frames before the gap, got " + std::to_string(getVideoFrameNumber(dir)));
	sd.chdir("/");
}

// 3f. Row-buffered BMP loading must give exactly the pixels of the original byte-by-byte loop.
static void test_bmp_load_matches_reference() {
	reset_ui_state();
	std::vector<uint8_t> bmp(66u + 640u * 480u * 2u, 0u);
	for (size_t i = 0; i < 640u * 480u; ++i) {
		uint16_t v = static_cast<uint16_t>((i * 2654435761u) >> 16);
		bmp[66u + i * 2u] = static_cast<uint8_t>(v & 0xFFu);
		bmp[66u + i * 2u + 1u] = static_cast<uint8_t>(v >> 8);
	}
	sim_sd_add_raw_file("/20261125120000.BMP", bmp);
	// Reference: the original loop (later writes win)
	std::vector<uint16_t> expect(320u * 240u, 0u);
	size_t pos = 66u;
	for (int y = 479; y >= 0; y--) {
		for (int x = 0; x < 640; x++) {
			uint8_t lo = bmp[pos++], hi = bmp[pos++];
			expect[(x / 2) + ((y / 2) * 320)] = static_cast<uint16_t>((hi << 8) | lo);
		}
	}
	char name[20] = "20261125120000.BMP";
	loadBMPToBuffer(name);
	size_t mismatches = 0;
	for (size_t i = 0; i < expect.size(); ++i)
		if (bigBuffer[i] != expect[i]) ++mismatches;
	check(mismatches == 0u, "bmp_load_matches_reference",
		std::to_string(mismatches) + " pixels differ from the byte-by-byte reference");
}

// 4. Regression test: valid video folder stays paused cleanly on first frame, then exits on < Back.
static void test_gallery_video_paused_idle_and_exit() {
	reset_ui_state();
	sim_sd_add_video_folder("20261125120000", 3u);
	g_sim.xpt2046_penirq_glitch_on_poll = true;
	g_sim.xpt2046_stale_coords = true;
	g_sim.setWatchdog(8000u);

	// Tap "Videos" card (237, 114) — overlaps loadTouch_next (180..310, 90..150)!
	g_sim.scheduleTap(1100u, 237, 114, 50u);
	// Stay idle for 2.5 seconds on paused frame 1/3, then tap "< Back" (268, 217)
	g_sim.scheduleTap(3800u, 268, 217, 50u);

	loadFiles();

	check(g_sim.stats.atomic_flushes == 1u,
		"video_paused_single_render",
		"expected 1 frame render while paused, got " + std::to_string(g_sim.stats.atomic_flushes));
	check(g_sim.now_ms >= 3800u,
		"video_stayed_open",
		"video exited prematurely at " + std::to_string(g_sim.now_ms) + " ms");
}

// 5. Regression test for Status screen weird/flickering refresh:
//    Sit on Status screen for 3.2 seconds with STATIC telemetry -> must NOT wipe LCD directly
//    and must NOT redraw redundantly!
static void test_status_screen_zero_flicker_idle() {
	reset_ui_state();
	g_sim.setWatchdog(6000u);

	// Tap "< Back" pill (83, 209) after 3.2s idle
	g_sim.scheduleTap(4200u, 83, 209, 50u);

	showStatusScreen();

	check(g_sim.stats.direct_fill_scr == 0u,
		"status_zero_direct_fill_scr",
		"Status screen called direct-to-LCD display_fillScr() " +
			std::to_string(g_sim.stats.direct_fill_scr) + " times (causes visible full-screen wipe/flicker!)");
	check(g_sim.stats.atomic_flushes == 1u,
		"status_static_single_atomic_flush",
		"expected 1 atomic flush when telemetry is unchanged over 3.2s, got " +
			std::to_string(g_sim.stats.atomic_flushes));
}

// 6. Status screen live update test: when MCU temp actually changes during idle,
//    Status screen MUST refresh atomically (via bigBuffer, 0 direct_fill_scr) and update framebuffer pixels!
static void test_status_screen_updates_atomically_on_change() {
	reset_ui_state();
	g_sim.setWatchdog(6000u);

	std::vector<uint16_t> first_fb;
	bool changed_temp = false;
	g_sim.on_tick = [&](uint32_t now) {
		if (first_fb.empty() && g_sim.stats.atomic_flushes >= 1u) {
			first_fb.assign(sim_fb, sim_fb + 320 * 240);
		}
		if (!changed_temp && now >= 2100u) {
			changed_temp = true;
			g_sim.sim_mcu_temp_c = 47.8f; // visible change in THERMAL card
		}
	};

	g_sim.scheduleTap(3800u, 83, 209, 50u); // "< Back"

	showStatusScreen();

	check(g_sim.stats.direct_fill_scr == 0u,
		"status_update_zero_direct_fill_scr",
		"Status screen update used direct display_fillScr() (" +
			std::to_string(g_sim.stats.direct_fill_scr) + ")");
	check(g_sim.stats.atomic_flushes == 2u,
		"status_update_exact_two_flushes",
		"expected 2 atomic flushes (initial + 1 telemetry change), got " +
			std::to_string(g_sim.stats.atomic_flushes));
	bool pixels_changed = (first_fb.size() == 320u * 240u) &&
		(std::memcmp(first_fb.data(), sim_fb, sizeof(sim_fb)) != 0);
	check(pixels_changed,
		"status_update_pixels_changed",
		"Status screen framebuffer did not reflect updated MCU temperature");
}

// 7. Regression test: tapping "< Back" in Gallery (12, 190, 142, 36) with a slightly long hold (220 ms)
//    must return to Main Menu and MUST NOT bleed through onto "< Live" (same rect 12, 190, 142, 36)!
static void test_back_button_no_bleed_through_to_live() {
	reset_ui_state();
	g_sim.setWatchdog(8000u);

	// Start in mainMenuHandler on page 0
	byte pos = 0;
	drawMainMenu(pos);
	// t=1100: tap "Gallery" tile (160, 146)
	g_sim.scheduleTap(1100u, 160, 146, 50u);
	// t=1500: tap "< Back" in Gallery (83, 208) and HOLD for 240 ms (> buttons_checkButtons 150ms timeout!)
	g_sim.scheduleTap(1500u, 83, 208, 240u);
	// Stay in Main Menu until t=3500, THEN tap "< Live" explicitly (83, 208)
	g_sim.scheduleTap(3500u, 83, 208, 40u);

	mainMenuHandler(&pos);

	check(g_sim.now_ms >= 3500u,
		"back_no_bleed_through",
		"Main Menu exited early at " + std::to_string(g_sim.now_ms) +
			" ms — Gallery < Back bled through into Main Menu < Live!");
}

// 8. Gallery Back button works cleanly directly from Main Menu -> Gallery -> < Back
static void test_gallery_menu_idle_and_back() {
	reset_ui_state();
	g_sim.xpt2046_penirq_glitch_on_poll = true;
	g_sim.setWatchdog(6000u);

	// Stay idle on Gallery screen for 2.5s, then tap < Back (83, 208)
	g_sim.scheduleTap(3500u, 83, 208, 40u);

	loadFiles();

	// drawLoadMenu() should run exactly ONCE
	check(g_sim.stats.direct_fill_scr == 1u,
		"gallery_menu_single_draw",
		"expected 1 drawLoadMenu() call, got " + std::to_string(g_sim.stats.direct_fill_scr));
	check(g_sim.now_ms >= 3500u,
		"gallery_menu_stayed_open",
		"exited prematurely at " + std::to_string(g_sim.now_ms) + " ms");
}

// 9. Unit check: loadTouchProcess() ignores stale coordinates when touch pressure z == 0
static void test_load_touch_ignores_zero_pressure() {
	reset_ui_state();
	g_sim.xpt2046_stale_coords = true;
	g_sim.last_x = 83;
	g_sim.last_y = 114; // squarely inside loadTouch_previous
	loadTouch = loadTouch_none;
	loadTouchProcess();
	check(loadTouch == loadTouch_none,
		"load_touch_zero_pressure",
		"loadTouchProcess() decoded stale coordinates with z==0 into action " + std::to_string(loadTouch));
}

// 10. Gallery video playback: tap Play pill (with spotEnabled=true -> py=66),
//     play multiple frames atomically with zero direct_fill_scr flicker, pause, then < Back.
static void test_gallery_video_play_pause_and_exit() {
	reset_ui_state();
	spotEnabled = true;
	sim_sd_add_video_folder("20261125120000", 4u);
	g_sim.xpt2046_penirq_glitch_on_poll = true;
	g_sim.xpt2046_stale_coords = true;
	g_sim.setWatchdog(10000u);

	g_sim.scheduleTap(1100u, 237, 114, 40u); // Videos card
	// Play pill with spotEnabled=true is at x=108..212, y=66..98 -> tap (160, 75)
	g_sim.scheduleTap(1600u, 160, 75, 40u);  // Play!
	// Wait while frames play, then tap center (160, 120) to pause
	g_sim.scheduleTap(1800u, 160, 120, 40u); // Pause!
	// Then tap < Back (268, 217) to exit
	g_sim.scheduleTap(2500u, 268, 217, 40u); // Exit!

	loadFiles();

	check(g_sim.stats.atomic_flushes >= 3u,
		"video_played_frames",
		"expected >= 3 atomic video frame flushes (paused + playback + re-paused), got " +
			std::to_string(g_sim.stats.atomic_flushes));
}

// 11. Palette picker: navigate pages, pick a palette, stay idle (zero extra draws), then Apply.
static void test_palette_picker_flow() {
	reset_ui_state();
	g_sim.setWatchdog(8000u);
	colorScheme = colorScheme_ironblack;

	// Buttons: 0=<Back (12,192,78,34), 1=Prev (96,192,44,34), 2=Apply (146,192,112,34), 3=Next (264,192,44,34), 4..7=slots
	g_sim.scheduleTap(1500u, 286, 209, 40u); // Next page
	g_sim.scheduleTap(2000u, 118, 209, 40u); // Prev page
	g_sim.scheduleTap(2500u, 160, 52, 40u);  // Select slot 0 on current page
	g_sim.scheduleTap(4500u, 202, 209, 40u); // Idle 2s, then Apply

	bool applied = colorMenu();
	check(applied, "palette_applied", "expected colorMenu() to return true on Apply");
	// 1 initial draw + Next + Prev + Slot select = 4 total fillScr (0 spurious idle redraws!)
	check(g_sim.stats.direct_fill_scr == 4u,
		"palette_exact_draws",
		"expected 4 screen draws in palette picker, got " + std::to_string(g_sim.stats.direct_fill_scr));
}

// 12. Overlays / Live Display grid: toggle Spot, toggle Theme, stay idle 1.5s, return < Back.
static void test_overlays_grid_flow() {
	reset_ui_state();
	g_sim.setWatchdog(8000u);
	ui_setThemeMode(uiTheme_dark);

	// Tile 8 (Theme) is index 7 -> col=1, row=2 -> x=114..206, y=137..182
	g_sim.scheduleTap(1500u, 160, 160, 40u); // Cycle Dark -> Light
	g_sim.scheduleTap(2000u, 160, 160, 40u); // Cycle Light -> Hi-Con
	// Idle 1.5s, then tap < Back (12,192,142,34) -> (83, 209)
	g_sim.scheduleTap(3500u, 83, 209, 40u);

	bool toLive = liveDispMenu();
	check(!toLive, "overlays_back_returns_false", "expected < Back to return false");
	check(uiThemeMode == uiTheme_highContrast, "overlays_theme_cycled", "expected theme to cycle to High-Contrast");
	check(g_sim.stats.direct_fill_scr == 3u,
		"overlays_no_idle_redraw",
		"expected 3 draws (initial + 2 theme toggles), got " + std::to_string(g_sim.stats.direct_fill_scr));
}

// 13. Temp Limits (Range) -> Manual -> New -> Manual Limit Editor:
//     Verifies NO SPI print spam while idle (previously printed Min/Max every loop!), Min/Max adjust, Preset Save -> Temporary.
// Range -> Manual -> "< Back" in the preset chooser must leave the camera in Auto mode.
static void test_temp_limits_manual_back_keeps_auto() {
	reset_ui_state();
	g_sim.setWatchdog(6000u);
	autoMode = true;
	limitsLocked = false;
	g_sim.scheduleTap(1200u, 237, 106, 40u);  // Manual card
	g_sim.scheduleTap(1700u, 83, 209, 40u);   // "< Back" pill in CHOOSE PRESET carousel
	bool ok = tempLimits();
	check(!ok, "temp_limits_back_returns_false", "expected tempLimits() to report cancel");
	check(autoMode, "temp_limits_back_keeps_auto", "Back from Manual left the camera in manual mode");
}

static void test_temp_limits_manual_no_idle_spam() {
	reset_ui_state();
	g_sim.setWatchdog(12000u);
	autoMode = true;

	uint32_t ops_at_manual_idle_start = 0;
	uint32_t ops_at_manual_idle_end = 0;
	g_sim.on_tick = [&](uint32_t now) {
		if (ops_at_manual_idle_start == 0 && now >= 2600u) ops_at_manual_idle_start = g_sim.stats.direct_draw_ops;
		if (ops_at_manual_idle_end == 0 && now >= 4600u) ops_at_manual_idle_end = g_sim.stats.direct_draw_ops;
	};

	// tempLimits(): Manual is (166, 46, 142, 120) -> (237, 106)
	g_sim.scheduleTap(1200u, 237, 106, 40u);
	// tempLimitsPresets(): default pos=0 ("New"), unified bottom-right OK is (166, 192, 142, 34) -> (237, 209)
	g_sim.scheduleTap(1700u, 237, 209, 40u);
	// Now inside tempLimitsManualHandler()! Sit idle from t=2600..4600 (2 seconds) -> must have ZERO draw ops!
	// t=4800: tap Min button (12, 48, 56, 120) -> (40, 108)
	g_sim.scheduleTap(4800u, 40, 108, 40u);
	// t=5200: tap "+" (252, 48, 56, 120) -> (280, 108) to raise min by 1C
	g_sim.scheduleTap(5200u, 280, 108, 40u);
	// t=5600: tap "Done" (166, 192, 142, 34) -> (237, 209) to leave minChange mode
	g_sim.scheduleTap(5600u, 237, 209, 40u);
	// t=6000: tap "OK" (237, 209) -> enters tempLimitsPresetSaveMenu (default pos=1 Preset 1)
	g_sim.scheduleTap(6000u, 237, 209, 40u);
	// t=6500: tap "<" (12, 66, 46, 80) -> (35, 106) to pick Temporary (pos=0)
	g_sim.scheduleTap(6500u, 35, 106, 40u);
	// t=7000: tap unified bottom-right "OK" (237, 209) -> saves and exits
	g_sim.scheduleTap(7000u, 237, 209, 40u);

	bool ok = tempLimits();
	check(ok, "temp_limits_manual_saved", "expected tempLimits() manual flow to return true");
	check(ops_at_manual_idle_end == ops_at_manual_idle_start,
		"temp_limits_manual_zero_idle_spi_spam",
		"tempLimitsManualHandler() executed " +
			std::to_string(ops_at_manual_idle_end - ops_at_manual_idle_start) +
			" direct draw ops during 2s idle!");
}

// 14. Hot/Cold (Isotherm) full flow: Hot -> select color -> adjust limit -> OK, then Disabled.
static void test_hot_cold_menu_flow() {
	reset_ui_state();
	g_sim.setWatchdog(10000u);

	// hotColdMenu(): Hot=(12,46,92,122)->(58,107)
	g_sim.scheduleTap(1200u, 58, 107, 40u);
	// hotColdColorMenu(): ">"=(262,66,46,80)->(285,106), unified bottom-right OK=(237,209)
	g_sim.scheduleTap(1700u, 285, 106, 40u);
	g_sim.scheduleTap(2200u, 237, 209, 40u);
	// hotColdChooserHandler(): "+"=(252,48,56,120)->(280,108), OK=(166,192,142,34)->(237,209)
	g_sim.scheduleTap(2700u, 280, 108, 40u);
	g_sim.scheduleTap(3200u, 237, 209, 40u);

	bool ok = hotColdMenu();
	check(ok, "hot_cold_hot_applied", "expected hotColdMenu() Hot flow to return true");
	check(hotColdMode == hotColdMode_hot, "hot_cold_mode_hot", "expected hotColdMode == hot");
}

// 15. Temp Points menu: Clear + < Back cleanly with zero idle redraws.
static void test_temp_points_menu_flow() {
	reset_ui_state();
	g_sim.setWatchdog(8000u);
	tempPoints[0][0] = 100;

	// Clear=(216,46,92,122)->(262,107), then < Back=(12,192,142,34)->(83,209)
	g_sim.scheduleTap(1200u, 262, 107, 40u);
	g_sim.scheduleTap(3000u, 83, 209, 40u);

	bool res = tempPointsMenu();
	check(!res, "temp_points_back", "expected tempPointsMenu() < Back to return false");
	check(tempPoints[0][0] == 0, "temp_points_cleared", "expected tempPoints to be cleared");
}

// 16. Settings menu & ALL submenus (General/Time/Date/BMP, Hardware/Battery/Gain/Format/MTP, Display/Format/Rotation/Timeout/Theme)
//     + bleed-through test when holding "Settings" tile on Main Menu (overlaps "Theme" tile!).
static void test_all_settings_submenus_and_bleed_through() {
	reset_ui_state();
	g_sim.setWatchdog(25000u);

	byte pos = 0;
	drawMainMenu(pos);
	// Hold Settings tile (262, 146) for 230ms (>150ms buttons_checkButtons timeout) — MUST NOT trigger Theme tile!
	g_sim.scheduleTap(1100u, 262, 146, 230u);
	// Inside Settings: General=(83,77), Hardware=(237,77), Display=(83,149), Theme=(237,149), <Back=(83,209)
	// 1) General -> Time -> Hour -> + -> <Back -> <Back -> Date -> Year -> + -> <Back -> <Back -> BMP Conv -> Enabled -> <Back -> <Back
	g_sim.scheduleTap(2000u, 83, 77, 40u);   // General
	g_sim.scheduleTap(2400u, 83, 77, 40u);   // Time
	g_sim.scheduleTap(2800u, 83, 77, 40u);   // Hour
	g_sim.scheduleTap(3200u, 272, 92, 40u);  // +
	g_sim.scheduleTap(3600u, 83, 208, 40u);  // < Back to Time
	g_sim.scheduleTap(4000u, 83, 209, 40u);  // < Back to General
	g_sim.scheduleTap(4400u, 237, 77, 40u);  // Date
	g_sim.scheduleTap(4800u, 83, 149, 40u);  // Year
	g_sim.scheduleTap(5200u, 272, 92, 40u);  // +
	g_sim.scheduleTap(5600u, 83, 208, 40u);  // < Back to Date
	g_sim.scheduleTap(6000u, 83, 209, 40u);  // < Back to General
	g_sim.scheduleTap(6400u, 160, 149, 40u); // BMP Conversion
	g_sim.scheduleTap(6800u, 237, 106, 40u); // Enabled
	g_sim.scheduleTap(7200u, 237, 209, 40u); // Save -> General
	g_sim.scheduleTap(7600u, 83, 209, 40u);  // < Back to Settings
	// 2) Hardware (3x2 grid: Battery=(58,72), Gain=(160,72), Emiss=(262,72), Format=(58,146), USB MTP=(160,146), FW Upd=(262,146))
	g_sim.scheduleTap(8000u, 237, 77, 40u);  // Hardware
	g_sim.scheduleTap(8400u, 58,  72, 40u);  // Battery Gauge
	g_sim.scheduleTap(8800u, 83, 209, 40u);  // No (unified y=192..226)
	g_sim.scheduleTap(9200u, 160, 72, 40u);  // Lepton Gain
	g_sim.scheduleTap(9600u, 237, 106, 40u); // Low gain (-10C..+450C)
	g_sim.scheduleTap(10000u, 237, 209, 40u);// Save
	g_sim.scheduleTap(10400u, 58, 146, 40u); // Format SD
	g_sim.scheduleTap(10800u, 83, 209, 40u); // No
	g_sim.scheduleTap(11200u, 160, 146, 40u);// USB MTP
	g_sim.scheduleTap(11600u, 83, 209, 40u); // No
	g_sim.scheduleTap(12000u, 83, 209, 40u); // < Back to Settings
	// 3) Display -> Temp Format (F + Save) -> Disp Rotation (Rotate 180 + Save) -> Screen Timeout (5 Min + Save) -> Theme (Light + <Back) -> <Back
	g_sim.scheduleTap(12400u, 83, 149, 40u); // Display
	g_sim.scheduleTap(12800u, 83, 77, 40u);  // Temp Format
	g_sim.scheduleTap(13200u, 237, 106, 40u);// Fahrenheit
	g_sim.scheduleTap(13600u, 237, 209, 40u);// Save
	g_sim.scheduleTap(14000u, 237, 77, 40u); // Disp Rotation
	g_sim.scheduleTap(14400u, 83, 77, 40u);  // Rotate 180
	g_sim.scheduleTap(14800u, 237, 209, 40u);// Save
	g_sim.scheduleTap(15200u, 83, 149, 40u); // Screen Timeout
	g_sim.scheduleTap(15600u, 237, 77, 40u); // 5 Min
	g_sim.scheduleTap(16000u, 237, 209, 40u);// Save -> Display
	g_sim.scheduleTap(16400u, 237, 149, 40u);// Theme
	g_sim.scheduleTap(16800u, 160, 114, 40u);// Light
	g_sim.scheduleTap(17200u, 83, 209, 40u); // < Back to Display
	g_sim.scheduleTap(17600u, 83, 209, 40u); // < Back to Settings
	// Exit Settings -> back to Main Menu -> tap < Live
	g_sim.scheduleTap(18000u, 83, 209, 40u); // < Back to Main Menu
	g_sim.scheduleTap(18800u, 83, 208, 40u); // < Live

	mainMenuHandler(&pos);

	check(convertEnabled == true, "settings_bmp_enabled", "expected BMP conversion enabled");
	check(leptonGainMode == lepton_gain_low, "settings_gain_low", "expected Lepton low gain");
	check(tempFormat == tempFormat_fahrenheit, "settings_temp_f", "expected Fahrenheit format");
	check(rotationVert == true, "settings_rot_180", "expected 180 deg rotation");
	check(screenOffTime == screenOffTime_5min, "settings_timeout_5m", "expected 5 min screen timeout");
	check(uiThemeMode == uiTheme_light, "settings_theme_light", "expected Light theme");
}

// 17. Video Recording (Normal mode): records multiple frames atomically, stops cleanly on top button,
//     creates .DAT frames on SD, and ALWAYS restores SD CWD back to "/"!
// Recordings start a new folder every 1000 frames with names restarting at 000000; BMP conversion
// must convert every folder with its own frame count (it used to convert only the last folder,
// with the total count).
static void test_video_recording_converts_every_folder() {
	reset_ui_state();
	g_sim.setWatchdog(400000u);
	convertEnabled = true;
	showMenu = showMenu_opened;
	bool stopped = false;
	g_sim.on_tick = [&](uint32_t now) {
		if (!stopped && videoSave == videoSave_recording && now >= 150000u) {
			videoSave = videoSave_processing; // top button stops recording
			stopped = true;
		}
	};
	g_sim.scheduleTap(1200u, 83, 106, 40u); // Normal recording card

	videoMode();
	convertEnabled = false;

	check(stopped, "video_multi_folder_stopped", "recording did not reach the stop time");
	check(g_sim_video_conversions.size() == 2u,
		"video_multi_folder_conversion_count",
		"expected 2 folder conversions, got " + std::to_string(g_sim_video_conversions.size()));
	if (g_sim_video_conversions.size() == 2u) {
		const auto& a = g_sim_video_conversions[0];
		const auto& b = g_sim_video_conversions[1];
		check(a.dir == "20261125143208" && a.frames == 1000u && a.cwd == "/20261125143208",
			"video_multi_folder_first",
			"first folder: " + a.dir + " frames " + std::to_string(a.frames) + " cwd " + a.cwd);
		check(b.dir == "20261125143209" && b.frames > 0u && b.frames < 1000u && b.cwd == "/20261125143209",
			"video_multi_folder_second",
			"second folder: " + b.dir + " frames " + std::to_string(b.frames) + " cwd " + b.cwd);
		check(sim_sd_exists("/20261125143209/000000.DAT") &&
			sim_sd_exists("/20261125143209/" + [&] { char n[16]; std::snprintf(n, sizeof(n), "%06lu.DAT", static_cast<unsigned long>(b.frames - 1u)); return std::string(n); }()),
			"video_multi_folder_frames_on_sd",
			"second folder frame files do not match its frame count");
	}
	check(sim_sd_cwd() == "/", "video_multi_folder_restores_root_cwd", "cwd not restored to /");
}

static void test_video_recording_normal_and_cwd_restore() {
	reset_ui_state();
	g_sim.setWatchdog(10000u);
	convertEnabled = false;
	showMenu = showMenu_opened;

	uint32_t direct_fills_during_rec = 0;
	uint32_t direct_fills_before_rec = 0;
	bool rec_started = false;
	bool stopped = false;

	g_sim.on_tick = [&](uint32_t now) {
		if (!rec_started && videoSave == videoSave_recording) {
			rec_started = true;
			direct_fills_before_rec = g_sim.stats.direct_fill_scr;
		}
		if (rec_started && !stopped && now >= 3200u) {
			direct_fills_during_rec = g_sim.stats.direct_fill_scr - direct_fills_before_rec;
			// Simulate top push button ISR stopping recording
			videoSave = videoSave_processing;
			stopped = true;
		}
	};

	// Tap Normal card (12, 38, 142, 136) -> (83, 106)
	g_sim.scheduleTap(1200u, 83, 106, 40u);

	videoMode();

	check(rec_started && stopped, "video_rec_ran_and_stopped", "video recording did not start/stop cleanly");
	check(direct_fills_during_rec == 0u,
		"video_rec_zero_direct_fill_scr",
		"video recording loop used direct display_fillScr() (" + std::to_string(direct_fills_during_rec) + ")");
	check(g_sim.stats.atomic_flushes >= 5u,
		"video_rec_atomic_frames",
		"expected >= 5 atomic recorded preview frames, got " + std::to_string(g_sim.stats.atomic_flushes));
	check(sim_sd_exists("/20261125143208/000000.DAT"),
		"video_rec_saved_dat",
		"expected /20261125143208/000000.DAT to exist on SD");
	check(sim_sd_cwd() == "/",
		"video_rec_restores_root_cwd",
		"videoCapture() left SD CWD at '" + sim_sd_cwd() + "' instead of '/'!");
	check(videoSave == videoSave_disabled, "video_rec_state_disabled", "videoSave not reset to disabled");
}

// 18. Video Recording (Interval / Time-Lapse mode): open Interval chooser, step interval, record, stop, CWD == "/".
static void test_video_recording_interval_flow() {
	reset_ui_state();
	g_sim.setWatchdog(12000u);
	convertEnabled = false;
	showMenu = showMenu_opened;

	bool stopped = false;
	g_sim.on_tick = [&](uint32_t now) {
		if (!stopped && videoSave == videoSave_recording && now >= 5200u) {
			videoSave = videoSave_processing;
			stopped = true;
		}
	};

	// Tap Interval card (166, 38, 142, 136) -> (237, 106)
	g_sim.scheduleTap(1200u, 237, 106, 40u);
	// Interval chooser: ">"=(285,106) -> 5s, "<"=(35,106) -> 1s, unified bottom-right OK=(237,209)
	g_sim.scheduleTap(1600u, 285, 106, 40u);
	g_sim.scheduleTap(2000u, 35, 106, 40u);
	g_sim.scheduleTap(2400u, 237, 209, 40u);

	videoMode();

	check(stopped, "interval_rec_stopped", "interval recording did not run & stop cleanly");
	check(sim_sd_exists("/20261125143208/000000.DAT"), "interval_frame_0_saved", "expected frame 0 saved");
	check(sim_sd_exists("/20261125143208/000001.DAT"), "interval_frame_1_saved", "expected frame 1 saved after 1s interval");
	check(sim_sd_cwd() == "/", "interval_cwd_root", "expected SD CWD restored to '/'");
}

// 19. Gallery Convert to BMP: must re-render the exact .DAT cleanly (ZERO Gallery HUD pills burned into BMP!),
//     write matching .BMP filename, and block duplicate conversion on a second tap.
static void test_gallery_convert_image_clean_bmp_no_hud_and_repeat() {
	reset_ui_state();
	sim_sd_add_dat_image("20261125120000.DAT", 28500u);
	sim_sd_add_dat_image("20261125120005.DAT", 31500u);
	g_sim.setWatchdog(12000u);

	// Precompute expected clean bigBuffer under loadSettings() (same state as inside loadFiles())
	loadSettings();
	loadRawData(const_cast<char*>("20261125120005.DAT"));
	renderRawDataToBuffer();
	std::vector<uint16_t> expected_clean(bigBuffer, bigBuffer + (320u * 240u));
	// Also verify displayGUI() actually modifies bigBuffer (so the comparison below is non-vacuous!)
	displayGUI(2, const_cast<char*>("25.11.26 12:00:05"));
	std::vector<uint16_t> with_gallery_hud(bigBuffer, bigBuffer + (320u * 240u));
	check(with_gallery_hud != expected_clean,
		"convert_hud_differs_from_clean",
		"sanity check failed: displayGUI() did not modify bigBuffer");

	// Reset stats and run full Gallery -> Images -> Convert -> Yes -> Convert again (already converted) -> < Back
	g_sim.stats = {};
	g_sim.scheduleTap(1100u, 83, 114, 40u);   // Images card (opens 20261125120005.DAT with Gallery HUD in bigBuffer)
	g_sim.scheduleTap(1800u, 50, 217, 40u);   // Convert pill (12..88, 206..228 -> inside loadTouch_convert 10..140, 160..230)
	g_sim.scheduleTap(2300u, 237, 201, 40u);  // Confirm dialog "Yes" button (166..308, 184..218)
	// After 1000ms "Image converted" banner, openImage reloads; tap Convert a second time -> "Image is already converted"
	g_sim.scheduleTap(4200u, 50, 217, 40u);   // Convert again -> must NOT call saveBuffer a second time!
	g_sim.scheduleTap(5500u, 268, 217, 40u);  // < Back -> exit Gallery

	loadFiles();

	check(g_sim.save_buffer_calls == 1u,
		"convert_called_once",
		"expected exactly 1 saveBuffer call (second Convert must detect existing BMP), got " +
			std::to_string(g_sim.save_buffer_calls));
	check(g_sim.last_saved_bmp_name == "20261125120005.BMP",
		"convert_matching_bmp_name",
		"expected saved BMP name 20261125120005.BMP, got " + g_sim.last_saved_bmp_name);
	check(sim_sd_exists("/20261125120005.BMP"),
		"convert_bmp_exists_on_sd",
		"expected /20261125120005.BMP to exist on virtual SD");
	check(g_sim.last_saved_bmp_pixels == expected_clean,
		"convert_bmp_clean_no_gallery_hud",
		"saved BMP pixels differed from clean renderRawDataToBuffer() (Gallery HUD buttons leaked into BMP!)");
	check(sim_sd_cwd() == "/",
		"convert_cwd_root",
		"expected SD CWD '/' after convertImage, got " + sim_sd_cwd());
}

// 20. Unified Settings bottom bar: tapping < Back on option pickers discards unsaved changes; Save commits.
static void test_settings_back_cancels_without_saving() {
	reset_ui_state();
	g_sim.setWatchdog(8000u);
	convertEnabled = false;
	tempFormat = tempFormat_celcius;

	// Enter BMP Conversion -> toggle Enabled (237, 106) -> tap < Back (83, 209) -> must remain false!
	g_sim.scheduleTap(1200u, 237, 106, 40u); // Enabled
	g_sim.scheduleTap(1700u, 83,  209, 40u); // < Back (cancel!)
	convertImageMenu(false);
	check(convertEnabled == false, "bmp_back_cancels", "expected < Back to discard unsaved BMP Conversion toggle");

	// Enter Temp Format -> toggle Fahrenheit (237, 106) -> tap < Back (83, 209) -> must remain Celsius!
	g_sim.reset(1000u);
	g_sim.setWatchdog(8000u);
	g_sim.scheduleTap(1200u, 237, 106, 40u); // Fahrenheit
	g_sim.scheduleTap(1700u, 83,  209, 40u); // < Back (cancel!)
	tempFormatMenu(false);
	check(tempFormat == tempFormat_celcius, "temp_format_back_cancels", "expected < Back to discard unsaved Temp Format toggle");
}

// 21. On-device Emissivity menu: preset tap + stepper + Save commits Q3.13; < Back cancels cleanly.
static void test_emissivity_menu_presets_stepper_and_cancel() {
	reset_ui_state();
	g_sim.setWatchdog(10000u);
	g_sim.sim_scene_emissivity = tc_core::emissivity_pct_to_q313(95u);

	// Tap Metal preset (0.70, x=240..308, y=108..176 -> 274,142), then '+' twice (273,67) -> 0.72, then Save (237,209)
	g_sim.scheduleTap(1200u, 274, 142, 40u); // Metal (0.70)
	g_sim.scheduleTap(1600u, 273,  67, 40u); // + -> 0.71
	g_sim.scheduleTap(2000u, 273,  67, 40u); // + -> 0.72
	g_sim.scheduleTap(2400u, 237, 209, 40u); // Save
	emissivityMenu();
	check(tc_core::q313_to_emissivity_pct(g_sim.sim_scene_emissivity) == 72u,
		"emissivity_save_commits_72",
		"expected saved emissivity 72%, got " + std::to_string(tc_core::q313_to_emissivity_pct(g_sim.sim_scene_emissivity)));

	// Re-open, tap Skin (0.98, x=88..156 -> 122,142), then < Back (83,209) -> must remain 72%!
	g_sim.reset(1000u);
	g_sim.setWatchdog(8000u);
	g_sim.sim_scene_emissivity = tc_core::emissivity_pct_to_q313(72u);
	g_sim.scheduleTap(1200u, 122, 142, 40u); // Skin (0.98)
	g_sim.scheduleTap(1600u,  83, 209, 40u); // < Back (cancel)
	emissivityMenu();
	check(tc_core::q313_to_emissivity_pct(g_sim.sim_scene_emissivity) == 72u,
		"emissivity_back_cancels",
		"expected < Back to keep emissivity at 72%");
}

// 22. On-device Firmware Update confirmation: No cancels safely, Yes invokes HalfKay bootloader jump.
static void test_firmware_update_menu_cancel_and_confirm() {
	reset_ui_state();
	g_sim.setWatchdog(8000u);
	// Tap No (83, 209) -> must NOT reboot
	g_sim.scheduleTap(1200u, 83, 209, 40u);
	firmwareUpdateMenu();
	check(g_sim.bootloader_reboot_calls == 0u,
		"fw_update_no_cancels",
		"expected No to cancel HalfKay jump");

	// Tap Yes (237, 209) -> must invoke enterBootloaderMode() exactly once
	g_sim.reset(1000u);
	g_sim.setWatchdog(8000u);
	g_sim.scheduleTap(1200u, 237, 209, 40u);
	firmwareUpdateMenu();
	check(g_sim.bootloader_reboot_calls == 1u,
		"fw_update_yes_enters_bootloader",
		"expected Yes to invoke enterBootloaderMode() once");
}

// Live HUD: every string inside the box blended before it, and the min/max labels beside their
// marker, never on the marker, the centre spot reticle or the spot temperature pill, and always
// on-screen clear of the top/bottom pills and the colour bar.
static bool hud_overlap(const SimHudItem& a, int x0, int y0, int x1, int y1) {
	return a.x0 <= x1 && x0 <= a.x1 && a.y0 <= y1 && y0 <= a.y1;
}

static const SimHudItem* hud_box_before(const std::vector<SimHudItem>& log, size_t idx) {
	for (size_t i = idx; i-- > 0;)
		if (!log[i].isText) return &log[i];
	return nullptr;
}

static size_t hud_find_text(const std::vector<SimHudItem>& log, const std::string& text) {
	for (size_t i = 0; i < log.size(); ++i)
		if (log[i].isText && log[i].text == text) return i;
	return log.size();
}

static void test_live_hud_labels_clear_of_reticle() {
	const char* T = "live_hud_labels_clear_of_reticle";
	const int pts[][2] = {
		{160, 120}, {170, 120}, {150, 112}, {160, 132}, {160, 150}, {176, 140}, {140, 104},
		{0, 0}, {318, 0}, {0, 238}, {318, 228}, {258, 120}, {300, 120}, {160, 2}, {160, 236},
		{100, 60}, {240, 200},
	};
	for (int f = 0; f <= 1; ++f) {
		for (const auto& p : pts) {
			reset_ui_state();
			showMenu = showMenu_disabled;
			minMaxPoints = minMaxPoints_both;
			tempFormat = f ? tempFormat_fahrenheit : tempFormat_celcius;
			const float lo = -20.0f, hi = 380.0f;
			minValue = minTempVal = static_cast<uint16_t>(std::lround((lo + 273.15f) / leptonCalSlope));
			maxValue = maxTempVal = static_cast<uint16_t>(std::lround((hi + 273.15f) / leptonCalSlope));
			spotTemp = f ? 716.0f : 380.0f;
			const int minX = (p[0] < 160) ? 250 : 30, minY = 200;
			minTempPos = static_cast<uint16_t>((minY / 2) * 160 + minX / 2);
			maxTempPos = static_cast<uint16_t>((p[1] / 2) * 160 + p[0] / 2);

			sim_hud_log_start();
			displayInfos();
			std::vector<SimHudItem> log = sim_hud_log_stop();

			for (size_t i = 0; i < log.size(); ++i) {
				if (!log[i].isText) continue;
				const SimHudItem* b = hud_box_before(log, i);
				const SimHudItem& t = log[i];
				check(b && t.x0 > b->x0 && t.x1 < b->x1 && t.y0 > b->y0 && t.y1 < b->y1, T,
					"text \"" + t.text + "\" not inside its box");
			}

			char spot[16], lbl[2][12];
			floatToChar(spot, spotTemp);
			std::strcat(spot, f ? "F" : "C");
			floatToChar(lbl[0], rawToTemp(minTempVal));
			floatToChar(lbl[1], rawToTemp(maxTempVal));
			size_t spotIdx = hud_find_text(log, spot);
			check(spotIdx < log.size(), T, std::string("spot text missing: ") + spot);
			const SimHudItem* pill = hud_box_before(log, spotIdx);
			const int at[2][2] = {{minX, minY}, {p[0], p[1]}};
			for (int k = 0; k < 2; ++k) {
				size_t idx = hud_find_text(log, lbl[k]);
				check(idx < log.size(), T, std::string("label missing: ") + lbl[k]);
				const SimHudItem* b = hud_box_before(log, idx);
				int mx = at[k][0], my = at[k][1];
				bool onMarker = hud_overlap(*b, mx - 4, my - 4, mx + 4, my + 4);
				bool onReticle = hud_overlap(*b, 144, 104, 175, 135);
				bool onPill = hud_overlap(*b, pill->x0, pill->y0, pill->x1, pill->y1);
				bool offArea = b->x0 < 2 || b->x1 > 261 || b->y0 < 22 || b->y1 > 217;
				char detail[160];
				std::snprintf(detail, sizeof(detail), "label %s for marker (%d,%d): box x %d..%d y %d..%d%s%s%s%s",
					lbl[k], mx, my, b->x0, b->x1, b->y0, b->y1, onMarker ? " ON MARKER" : "",
					onReticle ? " ON RETICLE" : "", onPill ? " ON SPOT PILL" : "", offArea ? " OFF AREA" : "");
				check(!onMarker && !onReticle && !onPill && !offArea, T, detail);
			}
		}
	}
}

// Close min/max markers: neither label may cover either marker
static void test_live_hud_labels_avoid_the_other_marker() {
	const char* T = "live_hud_labels_avoid_the_other_marker";
	const int pairs[][4] = {{60, 100, 76, 100}, {76, 100, 60, 100}, {120, 60, 120, 76}, {200, 180, 214, 186}};
	for (const auto& p : pairs) {
		reset_ui_state();
		showMenu = showMenu_disabled;
		minMaxPoints = minMaxPoints_both;
		tempFormat = tempFormat_celcius;
		minValue = minTempVal = static_cast<uint16_t>(std::lround((12.5f + 273.15f) / leptonCalSlope));
		maxValue = maxTempVal = static_cast<uint16_t>(std::lround((56.03f + 273.15f) / leptonCalSlope));
		spotTemp = 17.24f;
		minTempPos = static_cast<uint16_t>((p[1] / 2) * 160 + p[0] / 2);
		maxTempPos = static_cast<uint16_t>((p[3] / 2) * 160 + p[2] / 2);

		sim_hud_log_start();
		displayInfos();
		std::vector<SimHudItem> log = sim_hud_log_stop();

		char lbl[2][12];
		floatToChar(lbl[0], rawToTemp(minTempVal));
		floatToChar(lbl[1], rawToTemp(maxTempVal));
		for (int k = 0; k < 2; ++k) {
			size_t idx = hud_find_text(log, lbl[k]);
			check(idx < log.size(), T, std::string("label missing: ") + lbl[k]);
			const SimHudItem* b = hud_box_before(log, idx);
			for (int m = 0; m < 2; ++m) {
				int mx = p[m * 2], my = p[m * 2 + 1];
				char detail[160];
				std::snprintf(detail, sizeof(detail), "label %s: box x %d..%d y %d..%d covers marker (%d,%d)",
					lbl[k], b->x0, b->x1, b->y0, b->y1, mx, my);
				check(!hud_overlap(*b, mx - 4, my - 4, mx + 4, my + 4), T, detail);
			}
		}
	}
}

int main() {
	run_test("live_hud_labels_clear_of_reticle", test_live_hud_labels_clear_of_reticle);
	run_test("live_hud_labels_avoid_the_other_marker", test_live_hud_labels_avoid_the_other_marker);
	run_test("gallery_menu_idle_and_back", test_gallery_menu_idle_and_back);
	run_test("gallery_images_no_infinite_refresh_xpt2046", test_gallery_images_no_infinite_refresh_xpt2046);
	run_test("gallery_images_navigation_and_center_tap", test_gallery_images_navigation_and_center_tap);
	run_test("gallery_empty_video_folder_no_infinite_loop", test_gallery_empty_video_folder_no_infinite_loop);
	run_test("gallery_restores_live_temp_points", test_gallery_restores_live_temp_points);
	run_test("gallery_skips_out_of_range_file_names", test_gallery_skips_out_of_range_file_names);
	run_test("bmp_load_matches_reference", test_bmp_load_matches_reference);
	run_test("delete_video_with_frame_gap", test_delete_video_with_frame_gap);
	run_test("video_frame_count_fast_and_gap_fallback", test_video_frame_count_fast_and_gap_fallback);
	run_test("gallery_video_paused_idle_and_exit", test_gallery_video_paused_idle_and_exit);
	run_test("gallery_video_play_pause_and_exit", test_gallery_video_play_pause_and_exit);
	run_test("status_screen_zero_flicker_idle", test_status_screen_zero_flicker_idle);
	run_test("status_screen_updates_atomically_on_change", test_status_screen_updates_atomically_on_change);
	run_test("back_button_no_bleed_through_to_live", test_back_button_no_bleed_through_to_live);
	run_test("load_touch_ignores_zero_pressure", test_load_touch_ignores_zero_pressure);
	run_test("palette_picker_flow", test_palette_picker_flow);
	run_test("overlays_grid_flow", test_overlays_grid_flow);
	run_test("temp_limits_manual_back_keeps_auto", test_temp_limits_manual_back_keeps_auto);
	run_test("temp_limits_manual_no_idle_spam", test_temp_limits_manual_no_idle_spam);
	run_test("hot_cold_menu_flow", test_hot_cold_menu_flow);
	run_test("temp_points_menu_flow", test_temp_points_menu_flow);
	run_test("all_settings_submenus_and_bleed_through", test_all_settings_submenus_and_bleed_through);
	run_test("video_recording_normal_and_cwd_restore", test_video_recording_normal_and_cwd_restore);
	run_test("video_recording_interval_flow", test_video_recording_interval_flow);
	run_test("video_recording_converts_every_folder", test_video_recording_converts_every_folder);
	run_test("gallery_convert_image_clean_bmp_no_hud_and_repeat", test_gallery_convert_image_clean_bmp_no_hud_and_repeat);
	run_test("settings_back_cancels_without_saving", test_settings_back_cancels_without_saving);
	run_test("emissivity_menu_presets_stepper_and_cancel", test_emissivity_menu_presets_stepper_and_cancel);
	run_test("firmware_update_menu_cancel_and_confirm", test_firmware_update_menu_cancel_and_confirm);

	std::printf("\nSimulator UI test summary: %d passed, %d failed\n", g_passed, g_failed);
	return (g_failed == 0) ? 0 : 1;
}
