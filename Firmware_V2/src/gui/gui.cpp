/*
 * GUI - Modern 2026 Dark-Slate + Thermal Amber On-Device UI for DIY-Thermocam V1 & V2
 *
 * DIY-Thermocam Firmware — GNU GPL v3.0 — Copyright by Max Ritter
 * http://www.diy-thermocam.net | https://github.com/maxritter/diy-thermocam
 */

#include <Arduino.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <touchscreen.h>
#include <fonts.h>
#include <buttons.h>
#include <hardware.h>
#include <battery.h>
#include <sd.h>
#include <lepton.h>
#include <connection.h>
#include <tc_proto_v2.h>
#include <v2_core.h>
#include <gui.h>

// Runtime Dark (default), Daylight Light, and High-Contrast theme palettes
static const UiThemePalette kDarkTheme = {
	0x0862, // bg:          #0B0D12 obsidian
	0x10C4, // surface:     #161A23 dark card
	0x1926, // elevated:    #1E2430 elevated
	0x2967, // border:      #282E3D 1px border
	0xF7DF, // text:        #F4F6FA crisp white
	0x8CB5, // muted:       #8B94A8 muted slate
	0xF364, // accent:      #F36D21 Ironbow amber
	0xFF96, // accent_hi:   #FFF2B2 ivory core
	0xC241, // accent_dark: #C24908 deep amber
	0x0862, // accent_fg:   #0B0D12 dark ink on amber
	0x18AC, // indigo:      #1B1464
	0xA12D, // magenta:     #A4246E
	0x3DFF, // cyan:        #38BDF8
	0x262B, // ok:          #22C55E
	0xEA28  // err:         #EF4444
};

static const UiThemePalette kLightTheme = {
	0xF7DF, // bg:          #F8FAFC crisp daylight canvas
	0xFFFF, // surface:     #FFFFFF pure white card
	0xE73C, // elevated:    #E2E8F0 subtle pill
	0xCEBC, // border:      #CBD5E1 clean slate border
	0x08A5, // text:        #0F172A deep ink
	0x4AA9, // muted:       #475569 legible slate
	0xE2C2, // accent:      #E05A14 high-contrast daylight orange
	0xFF96, // accent_hi:   #FFF2B2 ivory core
	0xB201, // accent_dark: #B44108 deep orange
	0xFFFF, // accent_fg:   #FFFFFF white ink on daylight orange
	0x18AC, // indigo:      #1B1464
	0xA12D, // magenta:     #A4246E
	0x0479, // cyan:        #0284C7 daylight cyan
	0x1527, // ok:          #16A34A daylight green
	0xD945  // err:         #DC2626 daylight red
};

static const UiThemePalette kHighContrastTheme = {
	0x0000, // bg:          #000000 pure black
	0x0841, // surface:     #080808 near-black card
	0x18E3, // elevated:    #181818 high-contrast pill
	0xFFFF, // border:      #FFFFFF crisp white border
	0xFFFF, // text:        #FFFFFF pure white ink
	0xD69A, // muted:       #D0D0D0 bright gray
	0xFD40, // accent:      #FFAA00 vivid high-vis amber
	0xFFE0, // accent_hi:   #FFFF00 pure yellow
	0xD380, // accent_dark: #D07000 deep amber
	0x0000, // accent_fg:   #000000 pure black ink on amber
	0x18AC, // indigo:      #1B1464
	0xA12D, // magenta:     #A4246E
	0x07FF, // cyan:        #00FFFF pure cyan
	0x07E0, // ok:          #00FF00 pure green
	0xF800  // err:         #FF0000 pure red
};

UiThemePalette g_uiTheme = kDarkTheme;
bool uiLightTheme = false;
uint8_t uiThemeMode = uiTheme_dark;

void ui_setThemeMode(uint8_t mode)
{
	if (mode > uiTheme_highContrast) mode = uiTheme_dark;
	uiThemeMode = mode;
	uiLightTheme = (mode == uiTheme_light);
	if (mode == uiTheme_light)
		g_uiTheme = kLightTheme;
	else if (mode == uiTheme_highContrast)
		g_uiTheme = kHighContrastTheme;
	else
		g_uiTheme = kDarkTheme;
	buttons_setButtonColors(UI_TEXT, UI_TEXT_MUTED, UI_BORDER, UI_ACCENT, UI_SURFACE);
}

void ui_setTheme(bool light)
{
	ui_setThemeMode(light ? uiTheme_light : uiTheme_dark);
}

const char* ui_themeName(uint8_t mode)
{
	if (mode == uiTheme_light) return "Light";
	if (mode == uiTheme_highContrast) return "Hi-Con";
	return "Dark";
}

#define UI_BG        UI_BG_DARK
#define UI_MUTED     UI_TEXT_MUTED
#define UI_AMBER     UI_ACCENT
static constexpr uint16_t UI_AMBER_HI  = 0xFD20; // #FFA500 hot amber
static constexpr uint16_t UI_CRIMSON   = 0xE8C4; // #E81A24 thermal crimson

/* Converts a given float to char array */
void floatToChar(char* buffer, float val)
{
	v2_core::format_float_2dp(buffer, 10, val);
}

/* Sets the text color to the right one */
void changeTextColor()
{
	if (textColor == textColor_red)
		display_setColor(VGA_RED);
	else if (textColor == textColor_black)
		display_setColor(VGA_BLACK);
	else if (textColor == textColor_green)
		display_setColor(VGA_GREEN);
	else if (textColor == textColor_blue)
		display_setColor(VGA_BLUE);
	else
		display_setColor(VGA_WHITE);
}

/* Shows a full screen or modal card message */
void showFullMessage(char* message, bool small)
{
	if (!small)
	{
		display_fillScr(UI_BG);
		display_setColor(UI_SURFACE);
		display_fillRoundRect(16, 82, 304, 158);
		display_setColor(UI_BORDER);
		display_drawRoundRect(16, 82, 304, 158);
		display_setColor(UI_AMBER);
		display_fillRect(18, 84, 302, 87);
	}
	else
	{
		display_setColor(UI_SURFACE);
		display_fillRoundRect(12, 12, 308, 228);
		display_setColor(UI_BORDER);
		display_drawRoundRect(12, 12, 308, 228);
		display_setColor(UI_AMBER);
		display_fillRect(14, 14, 306, 17);
	}

	display_setFont(smallFont);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_TEXT);
	display_print(message, CENTER, 114);
}

/* Shows a unified 2026 multi-line modal card (title + body + footer hint) */
void showModalCard(const char* title, const char* line1, const char* line2, const char* hint)
{
	display_fillScr(UI_BG);
	display_setColor(UI_SURFACE);
	display_fillRoundRect(12, 24, 308, 216);
	display_setColor(UI_BORDER);
	display_drawRoundRect(12, 24, 308, 216);
	display_setColor(UI_AMBER);
	display_fillRect(14, 26, 306, 30);

	display_setFont(bigFont);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_ACCENT);
	display_print(const_cast<char*>(title), CENTER, 46);

	display_setFont(smallFont);
	display_setColor(UI_TEXT);
	if (line1 && line1[0])
		display_print(const_cast<char*>(line1), CENTER, 92);
	if (line2 && line2[0])
		display_print(const_cast<char*>(line2), CENTER, 116);

	if (hint && hint[0])
	{
		display_setColor(UI_BORDER);
		display_drawHLine(28, 160, 264);
		display_setColor(UI_MUTED);
		display_print(const_cast<char*>(hint), CENTER, 178);
	}
}

/* Bounded wait for finger release so a button tap never bleeds into the next screen */
void ui_waitTouchRelease(uint32_t maxMs)
{
	uint32_t t0 = millis();
	while (touch_touched() && ((millis() - t0) < maxMs))
	{
		delay(5);
	}
}

/* Wait for finger release + settle + arm post-menu touch lockout */
void ui_waitTouchReleaseAndLockout(uint32_t lockoutMs)
{
	ui_waitTouchRelease(1500u);
	delay(120);
	ui_waitTouchRelease(300u);
	noInterrupts();
	touchIrqFlag = false;
	showMenu = showMenu_disabled;
	longTouch = false;
	touchLockoutUntilMs = millis() + lockoutMs;
	if (touchLockoutUntilMs == 0)
		touchLockoutUntilMs = 1;
	interrupts();
}

/* Unified 28px non-touch top header bar shared by every menu, settings screen, and modal */
void ui_beginScreen(const char* title, const char* rightBadge, bool accentBadge)
{
	display_fillScr(UI_BG);
	display_setColor(UI_SURFACE);
	display_fillRect(0, 0, 319, 28);
	display_setColor(UI_AMBER);
	display_drawHLine(0, 28, 320);

	display_setFont(smallFont);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_TEXT);
	if (title && title[0])
		display_print(const_cast<char*>(title), 12, 8);

	if (rightBadge && rightBadge[0])
	{
		int rx = 308 - static_cast<int>(strlen(rightBadge)) * 8;
		display_setColor(accentBadge ? UI_AMBER : UI_MUTED);
		display_print(const_cast<char*>(rightBadge), rx, 8);
	}
}

/* Unified bezel-safe bottom action pill (standard geometry: y=192, h=34) */
void ui_drawPill(int x, int y, int w, int h, const char* label, UiPillStyle style)
{
	uint16_t fill = UI_SURFACE;
	uint16_t border = UI_BORDER;
	uint16_t ink = UI_TEXT;
	if (style == uiPill_primary)
	{
		fill = UI_ACCENT;
		border = UI_ACCENT;
		ink = UI_ACCENT_FG;
	}
	else if (style == uiPill_danger)
	{
		fill = UI_ERR;
		border = UI_ERR;
		ink = 0xFFFF;
	}
	display_setColor(fill);
	display_fillRoundRect(x, y, x + w, y + h);
	display_setColor(border);
	display_drawRoundRect(x, y, x + w, y + h);
	display_setFont(smallFont);
	display_setBackColor(fill);
	display_setColor(ink);
	if (label && label[0])
	{
		int tx = x + (w - static_cast<int>(strlen(label)) * 8) / 2;
		int ty = y + (h - 12) / 2;
		display_print(const_cast<char*>(label), tx, ty);
	}
}

/* Unified titled card with optional live status/value pill subtitle */
void ui_drawCard(int x, int y, int w, int h, const char* title, const char* subtitle, bool active)
{
	display_setColor(UI_SURFACE);
	display_fillRoundRect(x, y, x + w, y + h);
	display_setColor(active ? UI_ACCENT : UI_BORDER);
	display_drawRoundRect(x, y, x + w, y + h);

	display_setFont(smallFont);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_TEXT);

	if (subtitle && subtitle[0])
	{
		int titleY = (h >= 90) ? (y + h / 2 - 22) : (y + 11);
		int tx = x + (w - static_cast<int>(strlen(title)) * 8) / 2;
		display_print(const_cast<char*>(title), tx, titleY);

		int pad = (w >= 120) ? 14 : 6;
		int pillY0 = (h >= 90) ? (y + h / 2 + 2) : (y + h - 27);
		int pillY1 = pillY0 + 18;
		uint16_t pillBg = active ? UI_ACCENT : UI_ELEVATED;
		uint16_t pillFg = active ? UI_ACCENT_FG : UI_MUTED;
		display_setColor(pillBg);
		display_fillRoundRect(x + pad, pillY0, x + w - pad, pillY1);
		display_setBackColor(pillBg);
		display_setColor(pillFg);
		int sx = x + (w - static_cast<int>(strlen(subtitle)) * 8) / 2;
		display_print(const_cast<char*>(subtitle), sx, pillY0 + 3);
	}
	else if (title && title[0])
	{
		int tx = x + (w - static_cast<int>(strlen(title)) * 8) / 2;
		int ty = y + (h - 12) / 2;
		display_print(const_cast<char*>(title), tx, ty);
	}
}

/* Unified full-width list card (left title + active dot + right status badge pill) */
void ui_drawWideCard(int x, int y, int w, int h, const char* title, const char* badge, bool active)
{
	display_setColor(UI_SURFACE);
	display_fillRoundRect(x, y, x + w, y + h);
	display_setColor(active ? UI_ACCENT : UI_BORDER);
	display_drawRoundRect(x, y, x + w, y + h);

	int textY = y + (h - 12) / 2;
	if (active)
	{
		display_setColor(UI_ACCENT);
		display_fillCircle(x + 14, y + h / 2, 4);
	}
	display_setFont(smallFont);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_TEXT);
	if (title && title[0])
		display_print(const_cast<char*>(title), active ? (x + 26) : (x + 14), textY);

	if (badge && badge[0])
	{
		int bw = static_cast<int>(strlen(badge)) * 8 + 16;
		int bx0 = x + w - 10 - bw;
		int bx1 = x + w - 10;
		int by0 = y + (h - 20) / 2;
		int by1 = by0 + 20;
		uint16_t pillBg = active ? UI_ACCENT : UI_ELEVATED;
		uint16_t pillFg = active ? UI_ACCENT_FG : UI_MUTED;
		display_setColor(pillBg);
		display_fillRoundRect(bx0, by0, bx1, by1);
		display_setBackColor(pillBg);
		display_setColor(pillFg);
		display_print(const_cast<char*>(badge), bx0 + 8, by0 + 4);
	}
}

/* Shared 2026 Yes/No confirmation modal with unified 28px header and standard bottom bar */
bool ui_confirmDialog(const char* title, const char* headline, const char* line1, const char* line2, bool highlightYes, bool destructive)
{
	ui_beginScreen(title, destructive ? "CONFIRM" : nullptr, destructive);

	display_setColor(UI_SURFACE);
	display_fillRoundRect(12, 38, 308, 180);
	display_setColor(destructive ? UI_ERR : UI_BORDER);
	display_drawRoundRect(12, 38, 308, 180);
	display_setColor(destructive ? UI_ERR : UI_AMBER);
	display_fillRect(14, 40, 306, 43);

	display_setFont(smallFont);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_TEXT);
	if (headline && headline[0])
		display_print(const_cast<char*>(headline), CENTER, 68);
	display_setColor(UI_MUTED);
	if (line1 && line1[0])
		display_print(const_cast<char*>(line1), CENTER, 106);
	if (line2 && line2[0])
		display_print(const_cast<char*>(line2), CENTER, 128);

	buttons_deleteAllButtons();
	buttons_addButton(166, 192, 142, 34, (char*)"", 0x0010); // 0: Yes (always right)
	buttons_addButton(12,  192, 142, 34, (char*)"", 0x0010); // 1: No  (always left)

	UiPillStyle yesStyle = destructive ? uiPill_danger : uiPill_primary;
	ui_drawPill(12,  192, 142, 34, "No",  uiPill_secondary);
	ui_drawPill(166, 192, 142, 34, "Yes", yesStyle);
	(void)highlightYes;

	ui_waitTouchRelease(1000u);
	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 0) return true;
			if (pressed == 1) return false;
		}
		delay(5);
	}
}

/* Shows a transient status toast in live mode */
void showTransMessage(char* msg)
{
	display_setColor(UI_SURFACE);
	display_fillRoundRect(34, 88, 286, 146);
	display_setColor(UI_AMBER);
	display_drawRoundRect(34, 88, 286, 146);
	display_setBackColor(UI_SURFACE);
	display_setColor(UI_TEXT);
	display_setFont(bigFont);
	display_print(msg, CENTER, 109);
	display_setFont(smallFont);
	delay(800);
}

/* Draw a BigFont value in the center of a stepper menu */
void drawCenterElement(int element)
{
	display_setColor(UI_SURFACE);
	display_fillRoundRect(96, 66, 224, 146);
	display_setColor(UI_ACCENT);
	display_drawRoundRect(96, 66, 224, 146);
	display_setFont(bigFont);
	display_setColor(UI_ACCENT);
	display_setBackColor(UI_SURFACE);
	display_printNumI(element, CENTER, 98, 2, '0');
	display_setFont(smallFont);
}

/* Draws the clean full-bleed background for menus */
void drawMainMenuBorder()
{
	display_fillScr(UI_BG);
}

/* Draw a sleek full-bleed 2026 submenu title header (unified 28px bar) */
void drawTitle(char* name, bool firstStart)
{
	ui_beginScreen(name, firstStart ? "SETUP" : nullptr, firstStart);
}

/* Shows the hardware self-diagnostics screen (2-column compact 8-module POST grid) */
void showDiagnostic()
{
	ui_beginScreen("SELF-DIAGNOSTIC", "POST");

	static const char* const kNames[8] = {
		"Spot Sensor", "Display", "Visual Cam", "Touchscreen",
		"SD Card", "Battery", "Lepton I2C", "Lepton Data"
	};
	static const byte kBits[8] = {
		diag_spot, diag_display, diag_camera, diag_touch,
		diag_sd, diag_bat, diag_lep_conf, diag_lep_data
	};

	for (int i = 0; i < 8; ++i)
	{
		int col = i & 1;
		int row = i >> 1;
		int x = (col == 0) ? 12 : 166;
		int y = 38 + row * 38;
		bool ok = checkDiagnostic(kBits[i]);
		display_setColor(UI_SURFACE);
		display_fillRoundRect(x, y, x + 142, y + 32);
		display_setColor(ok ? UI_BORDER : UI_ERR);
		display_drawRoundRect(x, y, x + 142, y + 32);
		display_setFont(smallFont);
		display_setBackColor(UI_SURFACE);
		display_setColor(UI_TEXT);
		display_print(const_cast<char*>(kNames[i]), x + 8, y + 10);
		display_setColor(ok ? UI_OK : UI_ERR);
		display_print(const_cast<char*>(ok ? "OK" : "FAIL"), x + (ok ? 118 : 102), y + 10);
	}

	display_setBackColor(UI_BG);
	display_setColor(UI_MUTED);
	display_print((char*)"Continuing startup...", CENTER, 206);

	uint32_t t0 = millis();
	while ((millis() - t0) < 1500u)
	{
		checkSerial();
		delay(10);
	}
}

/* Draw the modern 2026 Boot splash with Ironbow Thermal Lens emblem (replaces 10.4 KB logoBitmap!) */
void bootScreen()
{
	setDisplayRotation();
	buttons_init();
	buttons_setTextFont((uint8_t*)smallFont);
	display_setFont(smallFont);

	display_fillScr(UI_BG);

	// Top & bottom Ironbow amber accent hairlines
	display_setColor(UI_AMBER);
	display_fillRect(0, 0, 319, 2);
	display_fillRect(0, 237, 319, 239);

	// Ironbow Thermal Lens emblem centered at (160, 82)
	const int cx = 160, cy = 82;
	display_setColor(UI_SURFACE);
	display_fillRoundRect(cx - 44, cy - 36, cx + 44, cy + 36);
	display_setColor(UI_BORDER);
	display_drawRoundRect(cx - 44, cy - 36, cx + 44, cy + 36);
	display_setColor(UI_INDIGO);
	display_fillCircle(cx, cy, 28);
	display_setColor(UI_MAGENTA);
	display_fillCircle(cx, cy, 22);
	display_setColor(UI_CRIMSON);
	display_fillCircle(cx, cy, 16);
	display_setColor(UI_AMBER);
	display_fillCircle(cx, cy, 11);
	display_setColor(UI_AMBER_HI);
	display_fillCircle(cx, cy, 6);
	display_setColor(UI_ACCENT_HI);
	display_fillCircle(cx, cy, 3);

	display_setFont(bigFont);
	display_setBackColor(UI_BG);
	display_setColor(UI_TEXT);
	display_print((char*)"DIY-THERMOCAM", CENTER, 138);

	display_setFont(smallFont);
	display_setColor(UI_AMBER);
	if (teensyVersion == teensyVersion_new)
		display_print((char*)"DIY-THERMOCAM V2  |  T3.6", CENTER, 166);
	else
		display_print((char*)"DIY-THERMOCAM V1  |  T3.2", CENTER, 166);

	display_setColor(UI_BORDER);
	display_drawHLine(72, 188, 176);
	display_setColor(UI_MUTED);
	display_print((char*)Version, CENTER, 200);

	delay(1200);
}

static const char* leptonShortName()
{
	switch (leptonVersion)
	{
	case leptonVersion_3_5_shutter:   return "LEP 3.5 RAD";
	case leptonVersion_2_5_shutter:   return "LEP 2.5 RAD";
	case leptonVersion_3_0_shutter:   return "LEP 3.0";
	case leptonVersion_2_0_noShutter: return "LEP 2.0 NS";
	default:                          return "LEP 2.0";
	}
}

/* Draw 2026 live Status & Telemetry screen (atomic RAM-composited on V2 HQ) */
void drawStatusScreen()
{
	const bool useBuf = (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL);
	const bool prevWrite = display_writeToImage;
	if (useBuf) display_writeToImage = true;

	//"FW x.yz" from VersionBuildStr ("x.yz (date)") so the badge always matches the build
	char fwBadge[16];
	snprintf(fwBadge, sizeof(fwBadge), "FW %.*s", static_cast<int>(strcspn(VersionBuildStr, " ")), VersionBuildStr);
	ui_beginScreen("SYSTEM STATUS", fwBadge, true);

	auto drawMetricCard = [](int x, int y, int w, int h, const char* label, const char* val, uint16_t valColor) {
		display_setColor(UI_SURFACE);
		display_fillRoundRect(x, y, x + w, y + h);
		display_setColor(UI_BORDER);
		display_drawRoundRect(x, y, x + w, y + h);
		display_setFont(smallFont);
		display_setBackColor(UI_SURFACE);
		display_setColor(UI_MUTED);
		display_print(const_cast<char*>(label), x + 8, y + 5);
		display_setColor(valColor);
		display_print(const_cast<char*>(val), x + 8, y + 21);
	};

	char buf[48];
	// Row 1: Live FPS & VoSPI Link
	snprintf(buf, sizeof(buf), "%.2f FPS", liveFpsX100 / 100.0f);
	drawMetricCard(12, 36, 142, 38, "LIVE RATE", buf, UI_OK);

	snprintf(buf, sizeof(buf), "RES:%lu CRC:%lu",
		static_cast<unsigned long>(vospiResyncCount),
		static_cast<unsigned long>(vospiCrcErrorCount));
	drawMetricCard(166, 36, 142, 38, "VOSPI LINK", buf,
		(vospiResyncCount == 0 && vospiCrcErrorCount == 0) ? UI_OK : UI_AMBER);

	// Row 2: Power & SD Storage
	if (batPercentage < 0)
		snprintf(buf, sizeof(buf), "USB POWER");
	else
		snprintf(buf, sizeof(buf), "%d%% (%u mV)", static_cast<int>(batPercentage), static_cast<unsigned>(batMillivolts));
	drawMetricCard(12, 80, 142, 38, "POWER", buf, (batPercentage == 0) ? UI_ERR : UI_TEXT);

	snprintf(buf, sizeof(buf), "%s", sdInfo.c_str());
	drawMetricCard(166, 80, 142, 38, "SD CARD", buf, checkDiagnostic(diag_sd) ? UI_TEXT : UI_ERR);

	// Row 3: Sensor (+ emissivity for radiometric Lepton) & Thermal
	if (lepton_isRadiometric() && checkDiagnostic(diag_lep_conf)) {
		tc_v2::RadParams rp{};
		uint8_t ep = lepton_getRadParams(rp) ? v2_core::q313_to_emissivity_pct(rp.scene_emissivity) : 100u;
		snprintf(buf, sizeof(buf), "%s e%u.%02u",
			(leptonVersion == leptonVersion_3_5_shutter) ? "L3.5" : "L2.5",
			ep / 100u, ep % 100u);
		drawMetricCard(12, 124, 142, 38, "SENSOR / EMISS", buf, UI_CYAN);
	} else {
		drawMetricCard(12, 124, 142, 38, "SENSOR", leptonShortName(), UI_CYAN);
	}

	if (isfinite(leptonFpaTempC) && leptonFpaTempC > -40.0f && leptonFpaTempC < 125.0f)
		snprintf(buf, sizeof(buf), "FPA %.1fC", leptonFpaTempC);
	else
		snprintf(buf, sizeof(buf), "AMB %.1fC", ambTemp);
	drawMetricCard(166, 124, 142, 38, "THERMAL", buf, UI_TEXT);

	// Footer diagnostics summary
	display_setBackColor(UI_BG);
	display_setColor(UI_MUTED);
	snprintf(buf, sizeof(buf), "DIAG 0x%02X | %s %uMHz | %s",
		static_cast<unsigned>(diagnostic),
		(teensyVersion == teensyVersion_new) ? "V2" : "V1",
		static_cast<unsigned>(F_CPU / 1000000u),
		ui_themeName(uiThemeMode));
	display_print(buf, 12, 170);

	ui_drawPill(12, 192, 142, 34, "< Back", uiPill_secondary);

	display_writeToImage = prevWrite;
	if (useBuf) displayBuffer();
}

namespace {
struct StatusSnapshot {
	uint16_t live_fps_x100;
	uint32_t vospi_resyncs;
	uint32_t vospi_crc_errors;
	int8_t bat_pct;
	uint16_t bat_mv;
	int16_t temp_x10;
	byte diag;
	uint8_t theme;

	bool operator!=(const StatusSnapshot& o) const {
		return memcmp(this, &o, sizeof(StatusSnapshot)) != 0;
	}
};

StatusSnapshot captureStatusSnapshot() {
	StatusSnapshot s{};
	s.live_fps_x100 = liveFpsX100;
	s.vospi_resyncs = vospiResyncCount;
	s.vospi_crc_errors = vospiCrcErrorCount;
	s.bat_pct = batPercentage;
	s.bat_mv = batMillivolts;
	float t = (isfinite(leptonFpaTempC) && leptonFpaTempC > -40.0f && leptonFpaTempC < 125.0f)
		? leptonFpaTempC : ambTemp;
	s.temp_x10 = isfinite(t) ? static_cast<int16_t>(lroundf(t * 10.0f)) : 0;
	s.diag = diagnostic;
	s.theme = uiThemeMode;
	return s;
}
} // namespace

/* Interactive Status & Telemetry screen (refreshes only when values change, polls checkSerial) */
void showStatusScreen()
{
	buttons_deleteAllButtons();
	buttons_addButton(12, 192, 142, 34, (char*)"", 0x0010);
	checkBattery(false, false);
	if (checkDiagnostic(diag_lep_conf))
		lepton_getFpaTempC();
	StatusSnapshot prevSnap = captureStatusSnapshot();
	drawStatusScreen();
	ui_waitTouchRelease(1000u);

	uint32_t lastRefreshMs = millis();
	while (true)
	{
		if (checkSerial())
		{
			prevSnap = captureStatusSnapshot();
			drawStatusScreen();
		}
		if ((millis() - lastRefreshMs) >= 1000u)
		{
			lastRefreshMs = millis();
			checkBattery(false, false);
			StatusSnapshot curSnap = captureStatusSnapshot();
			if (curSnap != prevSnap)
			{
				prevSnap = curSnap;
				drawStatusScreen();
			}
		}
		if (touch_touched())
		{
			int btn = buttons_checkButtons(true);
			if (btn == 0) return;
		}
		delay(5);
	}
}
