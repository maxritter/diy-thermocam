/*
 * LIVE MODE - 2026 Zero-Flicker HUD composited directly into bigBuffer (320x240 RGB565)
 */

#include <Arduino.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <battery.h>
#include <temperature.h>
#include <TimeLib.h>
#include <hardware.h>
#include <thermal.h>
#include <gui.h>
#include <create.h>
#include <fonts.h>
#include <perf.h>
#include <livemode.h>

static constexpr uint16_t HUD_PILL_BG = UI_HUD_BG;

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

/* Centre spot reticle of showSpot() with its ticks */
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
   markers, the spot reticle, the spot pill and the min label, inside the area free of other HUD pills */
static HudRect placePointLabel(int16_t xpos, int16_t ypos, int pw, int ph)
{
	const int gap = 4;
	const HudRect area = {4, 24, colorbarEnabled ? 261 : 315, 215};

	HudRect keep[5];
	int nKeep = 0;
	for (int i = 0; i < s_markerCount; i++)
		keep[nKeep++] = s_markers[i];
	if (spotEnabled) {
		char spot[16];
		formatSpotText(spot, sizeof(spot));
		keep[nKeep++] = HUD_SPOT_RETICLE;
		keep[nKeep++] = spotPillRect(static_cast<int>(strlen(spot)) * 8);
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

/* Display battery status pill with crisp mini gauge icon */
void displayBatteryStatus()
{
	if (batTimer == 0)
		batTimer = millis();
	if ((millis() - batTimer) > 60000)
	{
		checkBattery();
		batTimer = millis();
	}

	if (batPercentage == -1)
	{
		display_blendRect(264, 4, 52, 16, HUD_PILL_BG, 5);
		display_setColor(UI_HUD_ACCENT);
		display_fillCircle(272, 12, 3);
		display_setColor(UI_HUD_TEXT);
		display_print((char *)"USB", 282, 6);
	}
	else if (batPercentage == 0)
	{
		display_blendRect(266, 4, 50, 16, UI_HUD_ERR, 6);
		display_setColor(UI_HUD_TEXT);
		display_print((char *)"LOW", 278, 6);
	}
	else
	{
		bool charging = isUSBConnected() && (batPercentage != 100);
		int px = charging ? 246 : 254;
		int pw = 316 - px;
		display_blendRect(px, 4, pw, 16, HUD_PILL_BG, 5);

		// Crisp mini battery outline + proportional fill bar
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
		if (charging)
			snprintf(buf, sizeof(buf), "%d%%+", batPercentage);
		else
			snprintf(buf, sizeof(buf), "%d%%", batPercentage);
		display_print(buf, bx + 18, 6);
	}
	changeTextColor();
}

/* Display current time pill in bottom-left */
void displayTime()
{
	display_blendRect(4, 220, 72, 16, HUD_PILL_BG, 5);
	char buf[12];
	snprintf(buf, sizeof(buf), "%02d:%02d:%02d", hour(), minute(), second());
	display_print(buf, 8, 222);
}

/* Display current date pill in top-left */
void displayDate()
{
	display_blendRect(4, 4, 88, 16, HUD_PILL_BG, 5);
	char buf[14];
	snprintf(buf, sizeof(buf), "%02d.%02d.%04d", day(), month(), year());
	display_print(buf, 8, 6);
}

/* Display current temperature range mode pill in top-center (zero EEPROM reads!) */
void displayTempMode()
{
	const char* label;
	word dotCol = UI_HUD_ACCENT;
	if (serialMode) {
		label = "USB PC";
		dotCol = UI_HUD_CYAN;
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

	int tw = static_cast<int>(strlen(label)) * 8;
	int pw = tw + 22;
	int px = (320 - pw) / 2;
	display_blendRect(px, 4, pw, 16, HUD_PILL_BG, 5);
	display_setColor(dotCol);
	display_fillCircle(px + 8, 12, 3);
	changeTextColor();
	display_print((char *)label, px + 16, 6);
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
	floatToChar(buf, rawToTemp(isMin ? minTempVal : maxTempVal));
	int tw = static_cast<int>(strlen(buf)) * 8;
	int pw = tw + 8;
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
	int len = sdInfo.length();
	int pw = (len * 8) + 10;
	if (pw < 60) pw = 60;
	if (pw > 140) pw = 140;
	int px = 316 - pw;
	display_blendRect(px, 220, pw, 16, HUD_PILL_BG, 5);
	display_print(sdInfo, px + 5, 222);
}

/* Show crisp open-ring center spot sensor & translucent temperature pill */
void showSpot()
{
	char buffer[16];
	display_drawCircle(160, 120, 9);
	display_drawHLine(145, 120, 5);
	display_drawHLine(171, 120, 5);
	display_drawVLine(160, 105, 5);
	display_drawVLine(160, 131, 5);

	formatSpotText(buffer, sizeof(buffer));
	HudRect pill = spotPillRect(static_cast<int>(strlen(buffer)) * 8);
	display_blendRect(pill.x0, pill.y0, pill.x1 - pill.x0 + 1, pill.y1 - pill.y0 + 1, HUD_PILL_BG, 6);
	display_print(buffer, pill.x0 + 5, 142);
}

/* Composite ALL HUD overlays into bigBuffer in RAM before ONE atomic LCD write */
void displayInfos()
{
	uint32_t t0 = micros();
	changeTextColor();
	display_setBackColor(VGA_TRANSPARENT);
	display_setFont((uint8_t *)smallFont);

	display_writeToImage = true;
	s_minLabelShown = false;
	s_markerCount = 0;
	if (minMaxPoints & minMaxPoints_min) s_markers[s_markerCount++] = pointMarkerRect(minTempPos);
	if (minMaxPoints & minMaxPoints_max) s_markers[s_markerCount++] = pointMarkerRect(maxTempPos);

	if ((imgSave != imgSave_create) && (!videoSave))
	{
		if (batteryEnabled)
			displayBatteryStatus();
		if (timeEnabled)
			displayTime();
		if (dateEnabled)
			displayDate();
		if (storageEnabled)
			displayFreeSpace();
		if (!showMenu)
			displayTempMode();
	}

	if (minMaxPoints & minMaxPoints_min)
		displayMinMaxPoint(true);
	if (minMaxPoints & minMaxPoints_max)
		displayMinMaxPoint(false);

	if (spotEnabled)
		showSpot();

	if (colorbarEnabled)
		showColorBar();

	showTemperatures();

	display_writeToImage = false;
	g_perf.overlay_us = micros() - t0;
}
