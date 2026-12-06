/*
 * LIVE MODE - Modern 2026 Zero-Flicker HUD composited directly into framebuffer
 * Supports both V2 HQ (320x240 bigBuffer) and V1 / V2 Low-Res (160x120 smallBuffer).
 *
 * DIY-Thermocam Firmware — GNU GPL v3.0 — Copyright by Max Ritter
 * http://www.diy-thermocam.net | https://github.com/maxritter/diy-thermocam
 */

#include <Arduino.h>
#include <stdio.h>
#include <string.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <battery.h>
#include <TimeLib.h>
#include <calibration.h>
#include <thermal.h>
#include <gui.h>
#include <create.h>
#include <fonts.h>
#include <v2_core.h>
#include <livemode.h>

static constexpr uint16_t HUD_PILL_BG = UI_HUD_BG;

static inline bool hudIsHQ() {
	return (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL);
}

/* On-screen width of HUD text in the current font. V2 HQ draws the fixed 8 px smallFont 1:1;
   the 160x120 buffer gets the proportional tinyFont at 2x, where each glyph advances
   2 * (xDelta + 1) px (display_print), about 10 px per digit. */
int hudTextWidth(const char* s)
{
	int w = display_getStringWidth(const_cast<char*>(s));
	return hudIsHQ() ? w : w * 2;
}

/* Inclusive screen rectangle */
struct HudRect {
	int x0, y0, x1, y1;
};

static bool hudOverlap(const HudRect& a, const HudRect& b)
{
	return (a.x0 <= b.x1) && (b.x0 <= a.x1) && (a.y0 <= b.y1) && (b.y0 <= a.y1);
}

static int hudClamp(int v, int lo, int hi)
{
	return (v < lo) ? lo : ((v > hi) ? hi : v);
}

/* Centre spot reticle of showSpot() with its ticks, also as rounded on the 160x120 buffer */
static constexpr HudRect HUD_SPOT_RETICLE = {144, 104, 175, 135};

/* Spot temperature text, e.g. "17.24C" */
static void formatSpotText(char* buffer, size_t size)
{
	floatToChar(buffer, spotTemp);
	size_t n = strlen(buffer);
	if (n + 1 < size) {
		buffer[n] = (tempFormat == tempFormat_fahrenheit) ? 'F' : 'C';
		buffer[n + 1] = '\0';
	}
}

/* Spot temperature pill below the reticle for a text of width textW */
static HudRect spotPillRect(int textW)
{
	int tx = 160 - (textW / 2);
	return {tx - 5, 140, tx + textW + 4, 155};
}

/* Min label of the current frame, so the max label avoids it */
static HudRect s_minLabel;
static bool s_minLabelShown = false;

/* Both min/max markers of the current frame (7x7), so no label covers either of them */
static HudRect s_markers[2];
static int s_markerCount = 0;

static HudRect pointMarkerRect(uint16_t pixelIndex)
{
	int16_t x, y;
	calculatePointPos(&x, &y, pixelIndex);
	return {x - 3, y - 3, x + 3, y + 3};
}

static bool hudLabelFits(const HudRect& r, const HudRect& area, const HudRect* keep, int nKeep)
{
	if ((r.x0 < area.x0) || (r.x1 > area.x1) || (r.y0 < area.y0) || (r.y1 > area.y1))
		return false;
	//Keep 2 px clear, so two dark pills never touch and read as one
	const HudRect spaced = {r.x0 - 2, r.y0 - 2, r.x1 + 2, r.y1 + 2};
	for (int i = 0; i < nKeep; i++)
		if (hudOverlap(spaced, keep[i]))
			return false;
	return true;
}

/* Place a min/max label of pw x ph beside its marker: right, left, below or above, clear of both
   markers, the spot reticle, the spot pill and the min label, inside the area free of other HUD
   pills (above the warmup pill at y 198 while it shows) */
static HudRect placePointLabel(int16_t xpos, int16_t ypos, int pw, int ph)
{
	const int gap = 4;
	const bool bar = colorbarEnabled && (calStatus != cal_warmup) && (displayMode != displayMode_visual);
	const HudRect area = {4, 24, bar ? 260 : 315, (calStatus == cal_warmup) ? 196 : 215};

	HudRect keep[5];
	int nKeep = 0;
	for (int i = 0; i < s_markerCount; i++)
		keep[nKeep++] = s_markers[i];
	if (spotEnabled) {
		char spot[16];
		formatSpotText(spot, sizeof(spot));
		keep[nKeep++] = HUD_SPOT_RETICLE;
		keep[nKeep++] = spotPillRect(hudTextWidth(spot));
	}
	if (s_minLabelShown)
		keep[nKeep++] = s_minLabel;

	//A marker on or next to the reticle or a label: place beside all of them together
	HudRect anchor = {xpos - 3, ypos - 3, xpos + 3, ypos + 3};
	for (int pass = 0; pass < 2; pass++) {
		for (int i = 0; i < nKeep; i++) {
			HudRect grown = {anchor.x0 - gap, anchor.y0 - gap, anchor.x1 + gap, anchor.y1 + gap};
			if (hudOverlap(grown, keep[i])) {
				if (keep[i].x0 < anchor.x0) anchor.x0 = keep[i].x0;
				if (keep[i].y0 < anchor.y0) anchor.y0 = keep[i].y0;
				if (keep[i].x1 > anchor.x1) anchor.x1 = keep[i].x1;
				if (keep[i].y1 > anchor.y1) anchor.y1 = keep[i].y1;
			}
		}
	}

	int sideY = hudClamp(ypos - (ph / 2), area.y0, area.y1 - ph + 1);
	int midX = hudClamp(xpos - (pw / 2), area.x0, area.x1 - pw + 1);
	int xs[4] = {anchor.x1 + gap + 1, anchor.x0 - gap - pw, midX, midX};
	int ys[4] = {sideY, sideY, anchor.y1 + gap + 1, anchor.y0 - gap - ph};
	//Clear of everything; if crowded, at least clear of both markers (they come first in keep)
	for (int pass = 0; pass < 2; pass++) {
		for (int i = 0; i < 4; i++) {
			HudRect r = {xs[i], ys[i], xs[i] + pw - 1, ys[i] + ph - 1};
			if (hudLabelFits(r, area, keep, (pass == 0) ? nKeep : s_markerCount))
				return r;
		}
	}
	//Very crowded: right or left of the marker itself, whichever fits the screen
	int x = xpos + 3 + gap + 1;
	if (x + pw - 1 > area.x1)
		x = xpos - 3 - gap - pw;
	x = hudClamp(x, area.x0, area.x1 - pw + 1);
	return {x, sideY, x + pw - 1, sideY + ph - 1};
}

static void drawBatteryHQ(bool charging)
{
	int px = charging ? 246 : 254;
	int pw = 316 - px;
	display_blendRect(px, 4, pw, 16, HUD_PILL_BG, 5);

	int bx = px + 5;
	display_setColor(UI_HUD_TEXT);
	display_drawRect(bx, 8, bx + 13, 15);
	display_drawVLine(bx + 14, 10, 4);

	int fillW = (batPercentage * 10 + 50) / 100;
	if (fillW < 1) fillW = 1;
	if (fillW > 10) fillW = 10;
	word barCol = (batPercentage <= 20) ? UI_HUD_ERR : (charging ? UI_HUD_ACCENT : UI_HUD_OK);
	display_setColor(barCol);
	display_fillRect(bx + 2, 10, bx + 1 + fillW, 13);

	display_setColor(UI_HUD_TEXT);
	char buf[8];
	snprintf(buf, sizeof(buf), charging ? "%d%%+" : "%d%%", batPercentage);
	display_print(buf, bx + 18, 6);
}

static void drawBatteryCompact(bool charging)
{
	char buf[8];
	snprintf(buf, sizeof(buf), charging ? "%d%%+" : "%d%%", batPercentage);
	int pw = hudTextWidth(buf) + 12;
	int px = 316 - pw;
	display_blendRect(px, 4, pw, 16, HUD_PILL_BG, 5);
	display_setColor((batPercentage <= 20) ? UI_HUD_ERR : UI_HUD_TEXT);
	display_print(buf, px + 6, 6);
}

/* Display battery status pill with crisp mini gauge icon */
void displayBatteryStatus()
{
	if (batTimer == 0)
		batTimer = millis();
	if ((millis() - batTimer) > 60000) {
		checkBattery();
		batTimer = millis();
	}

	if (batPercentage == -1) {
		display_blendRect(264, 4, 52, 16, HUD_PILL_BG, 5);
		display_setColor(UI_HUD_ACCENT);
		display_fillCircle(272, 12, 3);
		display_setColor(UI_HUD_TEXT);
		display_print((char*)"USB", 282, 6);
	} else if (batPercentage == 0) {
		display_blendRect(266, 4, 50, 16, UI_HUD_ERR, 6);
		display_setColor(UI_HUD_TEXT);
		display_print((char*)"LOW", 278, 6);
	} else {
		bool charging = usbPowerConnected && (batPercentage != 100);
		if (hudIsHQ()) drawBatteryHQ(charging);
		else drawBatteryCompact(charging);
	}
	changeTextColor();
}

/* Display current time pill in bottom-left */
void displayTime()
{
	char buf[12];
	snprintf(buf, sizeof(buf), "%02d:%02d:%02d", hour(), minute(), second());
	int pw = hudTextWidth(buf) + 8;
	display_blendRect(4, 220, pw, 16, HUD_PILL_BG, 5);
	display_print(buf, 8, 222);
}

/* Display current date pill in top-left */
void displayDate()
{
	char buf[14];
	snprintf(buf, sizeof(buf), "%02d.%02d.%04d", day(), month(), year());
	int pw = hudTextWidth(buf) + 8;
	display_blendRect(4, 4, pw, 16, HUD_PILL_BG, 5);
	display_print(buf, 8, 6);
}

/* Display the warmup message pill on screen */
void displayWarmup()
{
	char buffer[28];
	uint32_t elapsed = (millis() - static_cast<uint32_t>(calTimer)) / 1000u;
	int remaining = (elapsed < 30u) ? static_cast<int>(30u - elapsed) : 0;
	snprintf(buffer, sizeof(buffer), "Sensor warmup, %2ds left", remaining);
	int pw = hudTextWidth(buffer) + 14;
	int px = (320 - pw) / 2;
	display_blendRect(px, 198, pw, 16, HUD_PILL_BG, 6);
	display_setColor(UI_HUD_ACCENT);
	display_print(buffer, px + 6, 200);
	changeTextColor();
}

/* Display current temperature range mode pill in top-center (zero EEPROM reads!) */
void displayTempMode()
{
	const char* label;
	word dotCol = UI_HUD_ACCENT;
	if (serialMode) {
		label = "USB PC";
		dotCol = UI_HUD_CYAN;
	} else if (calStatus == cal_warmup) {
		label = "WARMUP";
		dotCol = UI_HUD_ACCENT;
	} else if (limitsLocked) {
		label = "LOCK";
		dotCol = UI_HUD_ERR;
	} else if (autoMode) {
		label = "AUTO";
		dotCol = UI_HUD_OK;
	} else if (minMaxPresetCache == minMax_preset1) {
		label = "PRESET 1";
	} else if (minMaxPresetCache == minMax_preset2) {
		label = "PRESET 2";
	} else if (minMaxPresetCache == minMax_preset3) {
		label = "PRESET 3";
	} else {
		label = "MANUAL";
	}

	int tw = hudTextWidth(label);
	int pw = tw + 22;
	int px = (320 - pw) / 2;
	display_blendRect(px, 4, pw, 16, HUD_PILL_BG, 5);
	display_setColor(dotCol);
	display_fillCircle(px + 8, 12, 3);
	changeTextColor();
	display_print(const_cast<char*>(label), px + 16, 6);
}

/* Display minimum (cyan) or maximum (amber) point marker & readout pill */
void displayMinMaxPoint(bool isMin)
{
	int16_t xpos, ypos;
	calculatePointPos(&xpos, &ypos, isMin ? minTempPos : maxTempPos);

	word col = isMin ? UI_HUD_CYAN : UI_HUD_ACCENT;
	display_setColor(col);
	display_fillCircle(xpos, ypos, 3);

	char buf[12];
	if (calStatus != cal_warmup) {
		floatToChar(buf, calFunction(isMin ? minTempVal : maxTempVal));
	} else {
		buf[0] = isMin ? 'C' : 'H';
		buf[1] = '\0';
	}
	int pw = hudTextWidth(buf) + 8;
	HudRect r = placePointLabel(xpos, ypos, pw, 15);
	if (isMin) {
		s_minLabel = r;
		s_minLabelShown = true;
	}

	// Nearly opaque: the label often sits on the hottest or coldest area, where a lighter pill
	// lets the background wash out the coloured text.
	display_blendRect(r.x0, r.y0, pw, 15, HUD_PILL_BG, 7);
	display_setColor(col);
	display_print(buf, r.x0 + 4, r.y0 + 2);
	changeTextColor();
}

/* Display free SD space pill in bottom-right */
void displayFreeSpace()
{
	int tw = display_getStringWidth(const_cast<char*>(sdInfo.c_str()));
	if (!hudIsHQ()) tw *= 2;
	int pw = tw + 10;
	if (pw < 60) pw = 60;
	if (pw > 160) pw = 160;
	int px = 316 - pw;
	display_blendRect(px, 220, pw, 16, HUD_PILL_BG, 5);
	display_print(sdInfo, px + 5, 222);
}

/* Show crisp open-ring center spot reticle & translucent temperature pill */
void showSpot()
{
	char buffer[16];
	display_drawCircle(160, 120, 9);
	display_drawHLine(145, 120, 5);
	display_drawHLine(171, 120, 5);
	display_drawVLine(160, 105, 5);
	display_drawVLine(160, 131, 5);

	formatSpotText(buffer, sizeof(buffer));
	int w = hudTextWidth(buffer);
	HudRect pill = spotPillRect(w);
	display_blendRect(pill.x0, pill.y0, pill.x1 - pill.x0 + 1, pill.y1 - pill.y0 + 1, HUD_PILL_BG, 6);
	display_print(buffer, pill.x0 + 5, 142);
}

/* Show the color bar on screen (framed with translucent label backdrop) */
void showColorBar() {
	byte red, green, blue, fac;
	byte count = 0;

	const bool isHQ = hudIsHQ();

	//Calculate color bar height corresponding on color elements
	byte height;
	if (isHQ)
		height = 240 - ((240 - (colorElements / 2)) / 2);
	else
		height = 120 - ((120 - (colorElements / 4)) / 2);

	//Calculate color level for hot and cold (guarded against maxValue <= minValue)
	float colorLevel = 0.0f;
	if ((hotColdMode != hotColdMode_disabled) && (displayMode != displayMode_combined) && (maxValue > minValue))
		colorLevel = (tempToRaw(hotColdLevel) * 1.0f - minValue) / (maxValue * 1.0f - minValue);

	int barRows = isHQ ? (colorElements / 2) : (colorElements / 4);
	int yTopScreen = isHQ ? (static_cast<int>(height) - barRows + 1) : ((static_cast<int>(height) - barRows + 1) * 2);
	int yBotScreen = isHQ ? static_cast<int>(height) : (static_cast<int>(height) * 2);

	//Subtle 1px dark slate frame outside colorbar
	display_setColor(15, 23, 42);
	display_drawHLine(297, yTopScreen - 1, 19);
	display_drawHLine(297, yBotScreen + 1, 19);
	display_drawVLine(297, yTopScreen, yBotScreen - yTopScreen + 1);
	display_drawVLine(315, yTopScreen, yBotScreen - yTopScreen + 1);

	//Display color bar
	fac = isHQ ? 2 : 4;
	for (int i = 0; i < (colorElements - 1); i++) {
		if ((i % fac) == 0) {
			if ((hotColdMode == hotColdMode_hot) && (i >= (colorLevel * colorElements)) && (calStatus != cal_warmup) && (displayMode != displayMode_combined))
				getHotColdColors(&red, &green, &blue);
			else if ((hotColdMode == hotColdMode_cold) && (i <= (colorLevel * colorElements)) && (calStatus != cal_warmup) && (displayMode != displayMode_combined))
				getHotColdColors(&red, &green, &blue);
			else {
				red = colorMap[i * 3];
				green = colorMap[(i * 3) + 1];
				blue = colorMap[(i * 3) + 2];
			}
			display_setColor(red, green, blue);
			int rowY = isHQ ? (height - count) : ((height - count) * 2);
			display_drawHLine(298, rowY, 17);
			count++;
		}
	}

	//Tick labels from bottom (min) to top (max), right-aligned at x = 294
	fac = isHQ ? 1 : 2;
	int labelY[4];
	for (int i = 0; i < 4; i++)
		labelY[i] = (height * fac) - 5 - (i * (colorElements / 6));
	float min = calFunction(minValue);
	float max = calFunction(maxValue);
	float step = (max - min) / 3.0f;
	char labels[4][12];
	int widths[4];
	int widest = 0;
	for (int i = 0; i < 4; i++) {
		v2_core::format_temp_int(labels[i], sizeof(labels[i]), (i == 3) ? max : (min + (i * step)));
		widths[i] = hudTextWidth(labels[i]);
		if (widths[i] > widest)
			widest = widths[i];
	}

	//Translucent dark backdrop behind tick labels, widened for 4-character values
	int backX = 262;
	if (294 - widest - 2 < backX)
		backX = 294 - widest - 2;
	int backTop = yTopScreen - 6;
	if (labelY[3] - 2 < backTop)
		backTop = labelY[3] - 2;
	int backBottom = yBotScreen + 7;
	display_blendRect(backX, backTop, 295 - backX, backBottom - backTop + 1, UI_HUD_BG, 4);

	//Set text color
	changeTextColor();

	const int order[4] = {0, 2, 1, 3};
	for (int k = 0; k < 4; k++) {
		int i = order[k];
		int x = 294 - widths[i];
		if (x < 0) x = 0;
		display_print(labels[i], x, labelY[i]);
	}
}

static void drawLiveStatusChrome()
{
	if (batteryEnabled) displayBatteryStatus();
	if (timeEnabled) displayTime();
	if (dateEnabled) displayDate();
	if (storageEnabled) displayFreeSpace();
	if (calStatus == cal_warmup) displayWarmup();
	if (!showMenu) displayTempMode();
}

/* Composite ALL HUD overlays into the active framebuffer in RAM before ONE atomic LCD write */
void displayInfos()
{
	changeTextColor();
	display_setBackColor(VGA_TRANSPARENT);
	display_setFont((uint8_t*)(hudIsHQ() ? smallFont : tinyFont));

	display_writeToImage = true;
	checkWarmup();
	s_minLabelShown = false;
	s_markerCount = 0;
	if (minMaxPoints & minMaxPoints_min) s_markers[s_markerCount++] = pointMarkerRect(minTempPos);
	if (minMaxPoints & minMaxPoints_max) s_markers[s_markerCount++] = pointMarkerRect(maxTempPos);

	if ((imgSave != imgSave_create) && (!videoSave))
		drawLiveStatusChrome();

	if (minMaxPoints & minMaxPoints_min) displayMinMaxPoint(true);
	if (minMaxPoints & minMaxPoints_max) displayMinMaxPoint(false);
	if (spotEnabled) showSpot();
	if (colorbarEnabled && (calStatus != cal_warmup) && (displayMode != displayMode_visual))
		showColorBar();

	showTemperatures();
	display_writeToImage = false;
}
