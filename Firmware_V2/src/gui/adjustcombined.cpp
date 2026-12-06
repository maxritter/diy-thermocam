/*
 * ADJUST COMBINED - Visual/Thermal Combined Image Alignment & Presets (V1 & V2)
 *
 * DIY-Thermocam Firmware — GNU GPL v3.0 — Copyright by Max Ritter
 * http://www.diy-thermocam.net | https://github.com/maxritter/diy-thermocam
 */

#include <Arduino.h>
#include <EEPROM.h>
#include <math.h>
#include <stdio.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <gui.h>
#include <hardware.h>
#include <mainmenu.h>
#include <fonts.h>
#include <touchscreen.h>
#include <create.h>
#include <buttons.h>
#include <connection.h>
#include <settingsmenu.h>

namespace {

struct AdjPresetAddr {
	uint16_t left, right, up, down, alpha, factor, setFlag;
	byte presetId;
};

static const AdjPresetAddr kAdjPresets[3] = {
	{eeprom_adjComb1Left, eeprom_adjComb1Right, eeprom_adjComb1Up, eeprom_adjComb1Down,
	 eeprom_adjComb1Alpha, eeprom_adjComb1Factor, eeprom_adjComb1Set, adjComb_preset1},
	{eeprom_adjComb2Left, eeprom_adjComb2Right, eeprom_adjComb2Up, eeprom_adjComb2Down,
	 eeprom_adjComb2Alpha, eeprom_adjComb2Factor, eeprom_adjComb2Set, adjComb_preset2},
	{eeprom_adjComb3Left, eeprom_adjComb3Right, eeprom_adjComb3Up, eeprom_adjComb3Down,
	 eeprom_adjComb3Alpha, eeprom_adjComb3Factor, eeprom_adjComb3Set, adjComb_preset3}
};

void saveAdjCombSlot(byte slotIdx)
{
	if (slotIdx == 0) {
		EEPROM.write(eeprom_adjCombPreset, adjComb_temporary);
		return;
	}
	const AdjPresetAddr& a = kAdjPresets[slotIdx - 1];
	EEPROM.write(a.left, adjCombLeft);
	EEPROM.write(a.right, adjCombRight);
	EEPROM.write(a.up, adjCombUp);
	EEPROM.write(a.down, adjCombDown);
	EEPROM.write(a.alpha, static_cast<byte>(lroundf(adjCombAlpha * 100.0f)));
	EEPROM.write(a.factor, static_cast<byte>(lroundf(adjCombFactor * 100.0f)));
	EEPROM.write(a.setFlag, eeprom_setValue);
	EEPROM.write(eeprom_adjCombPreset, a.presetId);
}

} // namespace

/* Draw the GUI elements for the adjust combined alignment screen */
void adjustCombinedGUI()
{
	changeTextColor();
	display_setFont(bigFont);
	display_setBackColor(VGA_TRANSPARENT);

	// Down arrow
	for (int d = -1; d <= 1; ++d) {
		display_drawLine(150 + d, 225, 160 + d, 235);
		display_drawLine(160 + d, 235, 170 + d, 225);
	}
	// Left arrow
	for (int d = -1; d <= 1; ++d) {
		display_drawLine(15, 110 + d, 5, 120 + d);
		display_drawLine(5, 120 + d, 15, 130 + d);
	}
	// Up arrow
	for (int d = -1; d <= 1; ++d) {
		display_drawLine(150 + d, 15, 160 + d, 5);
		display_drawLine(160 + d, 5, 170 + d, 15);
	}
	// Right arrow
	for (int d = -1; d <= 1; ++d) {
		display_drawLine(305, 110 + d, 315, 120 + d);
		display_drawLine(315, 120 + d, 305, 130 + d);
	}
	// Decrease (-) & Increase (+)
	for (int d = -1; d <= 1; ++d) {
		display_drawLine(5, 225 + d, 25, 225 + d);
		display_drawLine(5, 15 + d, 25, 15 + d);
		display_drawLine(15 + d, 5, 15 + d, 25);
	}
	// Alpha toggle
	display_print((char*)"A", 300, 5);

	// Confirm checkmark
	display_setColor(UI_OK);
	for (int d = -1; d <= 1; ++d) {
		display_drawLine(295 + d, 225, 305 + d, 235);
		display_drawLine(305 + d, 235, 315 + d, 215);
	}
	display_setFont(smallFont);
}

void adjustCombinedRefresh()
{
	//A failed Lepton read keeps the previous image instead of drawing the stale buffer
	if (createVisCombImg())
		displayBuffer();
	adjustCombinedGUI();
}

void adjustCombinedLoading()
{
	showTransMessage((char*)"Updating...");
}

void adjustCombinedPresetSaveString(int pos)
{
	static const char* const kLabels[4] = {"Temporary", "Preset 1", "Preset 2", "Preset 3"};
	const char* text = (pos >= 0 && pos < 4) ? kLabels[pos] : "";
	mainMenuSelection(const_cast<char*>(text));
}

bool adjustCombinedPresetSaveMenu()
{
	int pos = 0;
	mainMenuBackground();
	mainMenuTitle((char*)"SAVE ALIGNMENT");
	drawSelectionMenu();
	adjustCombinedPresetSaveString(pos);
	ui_waitTouchRelease();

	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 3) {
				saveAdjCombSlot(static_cast<byte>(pos));
				return true;
			}
			if (pressed == 2) return false;
			if (pressed == 0) pos = (pos > 0) ? (pos - 1) : 3;
			else if (pressed == 1) pos = (pos < 3) ? (pos + 1) : 0;
			adjustCombinedPresetSaveString(pos);
		}
		delay(5);
	}
}

void adjustCombinedNewMenuHandler(bool firstStart)
{
	char buffer[24];
	ui_waitTouchRelease();

	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			TS_Point p = touch_getPoint();
			uint16_t x = p.x;
			uint16_t y = p.y;

			// Increase zoom factor
			if (x <= 50 && y <= 50) {
				if (adjCombFactor < 1.0f) {
					adjCombFactor += 0.02f;
					if (adjCombFactor > 1.0f) adjCombFactor = 1.0f;
					adjustCombinedRefresh();
				}
			}
			// Decrease zoom factor
			else if (x <= 50 && y >= 190) {
				if (adjCombFactor > 0.70f) {
					adjCombFactor -= 0.02f;
					if (adjCombFactor < 0.70f) adjCombFactor = 0.70f;
					adjustCombinedRefresh();
				}
			}
			// Shift Left
			else if (x <= 50 && y > 50 && y < 190) {
				if (adjCombLeft < 10) {
					if (adjCombRight > 0) adjCombRight--;
					else adjCombLeft++;
					adjustCombinedRefresh();
				}
			}
			// Shift Right
			else if (x >= 270 && y > 50 && y < 190) {
				if (adjCombRight < 10) {
					if (adjCombLeft > 0) adjCombLeft--;
					else adjCombRight++;
					adjustCombinedRefresh();
				}
			}
			// Shift Up
			else if (y <= 50 && x > 50 && x < 270) {
				if (adjCombUp < 10) {
					if (adjCombDown > 0) adjCombDown--;
					else adjCombUp++;
					adjustCombinedRefresh();
				}
			}
			// Shift Down
			else if (y >= 190 && x > 50 && x < 270) {
				if (adjCombDown < 10) {
					if (adjCombUp > 0) adjCombUp--;
					else adjCombDown++;
					adjustCombinedRefresh();
				}
			}
			// Confirm
			else if (x >= 270 && y >= 190) {
				if (firstStart) {
					saveAdjCombSlot(1);
					return;
				}
				if (adjustCombinedPresetSaveMenu())
					return;
				adjustCombinedRefresh();
			}
			// Cycle Alpha
			else if (x >= 270 && y <= 50) {
				if (adjCombAlpha < 0.7f) adjCombAlpha += 0.1f;
				else adjCombAlpha = 0.3f;
				snprintf(buffer, sizeof(buffer), "Alpha: %.1f", adjCombAlpha);
				showTransMessage(buffer);
				adjustCombinedRefresh();
			}
			// Middle tap: refresh preview
			else {
				adjustCombinedRefresh();
			}
			ui_waitTouchRelease();
		}
		delay(5);
	}
}

void adjustCombinedNewMenu(bool firstStart)
{
	byte displayMode_old = displayMode;
	displayMode = displayMode_combined;
	showFullMessage((char*)"Loading alignment view...");
	adjustCombinedRefresh();
	adjustCombinedNewMenuHandler(firstStart);
	displayMode = displayMode_old;
}

void adjustCombinedString(int pos)
{
	static const char* const kLabels[4] = {"New", "Preset 1", "Preset 2", "Preset 3"};
	const char* text = (pos >= 0 && pos < 4) ? kLabels[pos] : "";
	mainMenuSelection(const_cast<char*>(text));
}

bool adjustCombinedMenu()
{
	static byte adjCombMenuPos = 0;
	while (true)
	{
		mainMenuBackground();
		mainMenuTitle((char*)"ADJUST COMBINED");
		drawSelectionMenu();
		adjustCombinedString(adjCombMenuPos);
		ui_waitTouchRelease();

		bool loop = true;
		while (loop)
		{
			checkSerial();
			if (touch_touched())
			{
				int pressed = buttons_checkButtons(true);
				if (pressed == 2) return false;
				if (pressed == 0) {
					adjCombMenuPos = (adjCombMenuPos > 0) ? (adjCombMenuPos - 1) : 3;
					adjustCombinedString(adjCombMenuPos);
				} else if (pressed == 1) {
					adjCombMenuPos = (adjCombMenuPos < 3) ? (adjCombMenuPos + 1) : 0;
					adjustCombinedString(adjCombMenuPos);
				} else if (pressed == 3) {
					if (adjCombMenuPos == 0) {
						adjustCombinedNewMenu();
						return true;
					}
					const AdjPresetAddr& a = kAdjPresets[adjCombMenuPos - 1];
					if (EEPROM.read(a.setFlag) != eeprom_setValue) {
						char msg[24];
						snprintf(msg, sizeof(msg), "Preset %u not saved", static_cast<unsigned>(adjCombMenuPos));
						showFullMessage(msg, true);
						delay(1000);
						loop = false;
					} else {
						EEPROM.write(eeprom_adjCombPreset, a.presetId);
						readAdjustCombined();
						return true;
					}
				}
			}
			delay(5);
		}
	}
}
