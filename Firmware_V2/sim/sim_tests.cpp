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

	printf("Exported 17 2x (640x480) PNG screenshots to %s/\n", dir.c_str());
}

int main(int argc, char** argv) {
	if (argc >= 3 && strcmp(argv[1], "--screenshots") == 0) {
		export_screenshots(argv[2]);
		return 0;
	}
	printf("Running Firmware 2.53 V1/V2 UI simulator tests...\n");
	RUN_TEST(test_boot_splash_v1_and_v2);
	RUN_TEST(test_live_hud_v2_hq_and_v1_lowres);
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
