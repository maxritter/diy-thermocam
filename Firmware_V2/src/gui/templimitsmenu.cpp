/*
 * TEMP LIMITS, ISOTHERM & TEMP POINTS MENUS (DIY-Thermocam V1 & V2)
 *
 * DIY-Thermocam Firmware — GNU GPL v3.0 — Copyright by Max Ritter
 * http://www.diy-thermocam.net | https://github.com/maxritter/diy-thermocam
 */

#include <Arduino.h>
#include <EEPROM.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <buttons.h>
#include <fonts.h>
#include <lepton.h>
#include <calibration.h>
#include <thermal.h>
#include <hardware.h>
#include <create.h>
#include <gui.h>
#include <connection.h>
#include <touchscreen.h>
#include <mainmenu.h>

namespace {

int runCarouselSelector(const char* title, int initialPos, int itemCount, void (*drawItem)(int))
{
	int pos = initialPos;
	mainMenuBackground();
	mainMenuTitle(const_cast<char*>(title));
	drawSelectionMenu();
	drawItem(pos);
	ui_waitTouchRelease();

	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 3) return pos;
			if (pressed == 2) return -1;
			if (pressed == 0) pos = (pos > 0) ? (pos - 1) : (itemCount - 1);
			else if (pressed == 1) pos = (pos + 1 < itemCount) ? (pos + 1) : 0;
			else { delay(5); continue; }
			drawItem(pos);
		}
		delay(5);
	}
}

struct PresetSlotAddr {
	uint16_t minHigh;
	uint16_t minLow;
	uint16_t maxHigh;
	uint16_t maxLow;
	uint16_t compBase;
	uint16_t setFlag;
	byte presetId;
};

static const PresetSlotAddr kPresetSlots[3] = {
	{eeprom_minValue1High, eeprom_minValue1Low, eeprom_maxValue1High, eeprom_maxValue1Low,
	 eeprom_minMax1Comp, eeprom_minMax1Set, minMax_preset1},
	{eeprom_minValue2High, eeprom_minValue2Low, eeprom_maxValue2High, eeprom_maxValue2Low,
	 eeprom_minMax2Comp, eeprom_minMax2Set, minMax_preset2},
	{eeprom_minValue3High, eeprom_minValue3Low, eeprom_maxValue3High, eeprom_maxValue3Low,
	 eeprom_minMax3Comp, eeprom_minMax3Set, minMax_preset3}
};

void savePresetSlot(byte slotIdx)
{
	if (slotIdx == 0)
	{
		EEPROM.write(eeprom_minMaxPreset, minMax_temporary);
		minMaxPresetCache = minMax_temporary;
		return;
	}
	const PresetSlotAddr& s = kPresetSlots[slotIdx - 1];
	uint8_t farray[4];
	floatToBytes(farray, calComp);
	EEPROM.write(s.minHigh, (minValue >> 8) & 0xFFu);
	EEPROM.write(s.minLow, minValue & 0xFFu);
	EEPROM.write(s.maxHigh, (maxValue >> 8) & 0xFFu);
	EEPROM.write(s.maxLow, maxValue & 0xFFu);
	for (int i = 0; i < 4; i++)
		EEPROM.write(s.compBase + i, farray[i]);
	EEPROM.write(s.setFlag, eeprom_setValue);
	EEPROM.write(eeprom_minMaxPreset, s.presetId);
	minMaxPresetCache = s.presetId;
}

bool loadPresetSlot(byte slotIdx)
{
	const PresetSlotAddr& s = kPresetSlots[slotIdx - 1];
	if (EEPROM.read(s.setFlag) != eeprom_setValue)
	{
		char msg[24];
		snprintf(msg, sizeof(msg), "Preset %u not saved", static_cast<unsigned>(slotIdx));
		showFullMessage(msg, true);
		delay(1000);
		return false;
	}
	EEPROM.write(eeprom_minMaxPreset, s.presetId);
	minMaxPresetCache = s.presetId;
	readTempLimits();
	return true;
}

void drawManualLimitLabels()
{
	char minC[12];
	char maxC[12];
	const int minT = static_cast<int>(lroundf(calFunction(minValue)));
	const int maxT = static_cast<int>(lroundf(calFunction(maxValue)));
	const char unit = (tempFormat == tempFormat_celcius) ? 'C' : 'F';
	snprintf(minC, sizeof(minC), "Min:%d%c", minT, unit);
	snprintf(maxC, sizeof(maxC), "Max:%d%c", maxT, unit);

	display_setFont(smallFont);
	display_setBackColor(UI_BG_DARK);
	display_setColor(UI_TEXT);
	display_print(minC, 80, 156);
	display_print(maxC, 178, 156);
	display_setFont(bigFont);
}

void enterLimitEditMode(bool& editFlag)
{
	ui_drawPill(166, 192, 142, 34, "Done", uiPill_primary);
	buttons_relabelButton(2, (char*)"-", true);
	buttons_relabelButton(3, (char*)"+", true);
	editFlag = true;
}

void leaveLimitEditMode(bool& minChange, bool& maxChange)
{
	ui_drawPill(166, 192, 142, 34, "OK", uiPill_primary);
	buttons_relabelButton(2, (char*)"Min", true);
	buttons_relabelButton(3, (char*)"Max", true);
	minChange = false;
	maxChange = false;
}

void adjustManualMinMax(int pressedButton, bool& minChange, bool& maxChange)
{
	int minT = static_cast<int>(lroundf(calFunction(minValue)));
	int maxT = static_cast<int>(lroundf(calFunction(maxValue)));

	if (pressedButton == 2)
	{
		if (!minChange && !maxChange)
			enterLimitEditMode(minChange);
		else if (minChange && minT > -70)
			minValue = tempToRaw(static_cast<float>(minT - 1));
		else if (maxChange && maxT > (minT + 1))
			maxValue = tempToRaw(static_cast<float>(maxT - 1));
	}
	else if (pressedButton == 3)
	{
		if (!minChange && !maxChange)
			enterLimitEditMode(maxChange);
		else if (maxChange && maxT < 450)
			maxValue = tempToRaw(static_cast<float>(maxT + 1));
		else if (minChange && minT < (maxT - 1))
			minValue = tempToRaw(static_cast<float>(minT + 1));
	}
}

void drawHotColdLimitLabel()
{
	char margin[20];
	snprintf(margin, sizeof(margin), "Limit: %d%c", hotColdLevel, tempFormat ? 'F' : 'C');
	display_setFont(smallFont);
	display_setBackColor(UI_BG_DARK);
	display_setColor(UI_ACCENT);
	display_print(margin, CENTER, 156);
}

int16_t defaultHotColdLevel()
{
	const float ratio = (hotColdMode == hotColdMode_cold) ? 0.2f : 0.8f;
	uint16_t raw = static_cast<uint16_t>(lroundf(ratio * (maxValue - minValue) + minValue));
	return static_cast<int16_t>(lroundf(calFunction(raw)));
}

} // namespace

/* Menu to add, remove, or clear on-screen temperature measurement points. */
bool tempPointsMenu()
{
	while (true)
	{
		uint8_t ptCount = 0;
		for (byte i = 0; i < 96; ++i) {
			if (tempPoints[i][0] != 0) ptCount++;
		}
		char cntBadge[16];
		snprintf(cntBadge, sizeof(cntBadge), "%u ACTIVE", static_cast<unsigned>(ptCount));
		char clrSub[12];
		snprintf(clrSub, sizeof(clrSub), "%u Pts", static_cast<unsigned>(ptCount));

		ui_beginScreen("TEMP. POINTS", cntBadge);
		buttons_deleteAllButtons();
		buttons_addButton(12,  46,  92,  122, (char*)"", 0x0010);
		buttons_addButton(114, 46,  92,  122, (char*)"", 0x0010);
		buttons_addButton(216, 46,  92,  122, (char*)"", 0x0010);
		buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010);
		ui_drawCard(12,  46, 92, 122, "Add",    "Tap Img", false);
		ui_drawCard(114, 46, 92, 122, "Remove", "Tap Pt",  false);
		ui_drawCard(216, 46, 92, 122, "Clear",  clrSub,    ptCount > 0);
		ui_drawPill(12,  192, 142, 34, "< Back", uiPill_secondary);
		ui_waitTouchRelease();

		bool needRedraw = false;
		while (!needRedraw)
		{
			if (checkSerial()) { needRedraw = true; break; }
			if (touch_touched())
			{
				int pressed = buttons_checkButtons(true);
				if (pressed == 0) { tempPointFunction(false); needRedraw = true; }
				else if (pressed == 1) { tempPointFunction(true); needRedraw = true; }
				else if (pressed == 2)
				{
					clearTempPoints();
					showFullMessage((char*)"All points cleared", true);
					delay(1000);
					needRedraw = true;
				}
				else if (pressed == 3) return false;
			}
			delay(5);
		}
	}
}

void hotColdColorMenuString(int pos)
{
	static const char* const kColors[5] = {"White", "Black", "Red", "Green", "Blue"};
	const char* text = (pos >= 0 && pos < 5) ? kColors[pos] : "";
	mainMenuSelection(const_cast<char*>(text));
}

bool hotColdColorMenu()
{
	int initial = (hotColdMode == hotColdMode_hot) ? 2 : ((hotColdMode == hotColdMode_cold) ? 4 : 0);
	int chosen = runCarouselSelector("SELECT COLOR", initial, 5, hotColdColorMenuString);
	if (chosen < 0) return false;
	hotColdColor = static_cast<byte>(chosen);
	EEPROM.write(eeprom_hotColdColor, hotColdColor);
	return true;
}

void hotColdChooserHandler()
{
	drawHotColdLimitLabel();
	ui_waitTouchRelease();

	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true, true);
			if (pressed == 0)
			{
				EEPROM.write(eeprom_hotColdLevelHigh, (hotColdLevel >> 8) & 0xFF);
				EEPROM.write(eeprom_hotColdLevelLow, hotColdLevel & 0xFF);
				return;
			}
			if (pressed == 1)
			{
				if (hotColdLevel > -70) hotColdLevel--;
			}
			else if (pressed == 2)
			{
				if (hotColdLevel < 450) hotColdLevel++;
			}
			else if (pressed == 3)
			{
				createThermalImg(true);
				display_drawBitmap(80, 32, 160, 120, smallBuffer, 1);
				continue;
			}
			else
			{
				delay(5);
				continue;
			}
			createThermalImg(true);
			display_drawBitmap(80, 32, 160, 120, smallBuffer, 1);
			drawHotColdLimitLabel();
		}
		delay(5);
	}
}

void hotColdChooser()
{
	ui_beginScreen("SET THRESHOLD", (hotColdMode == hotColdMode_hot) ? "HOT" : "COLD", true);
	createThermalImg(true);
	display_drawBitmap(80, 32, 160, 120, smallBuffer, 1);

	buttons_deleteAllButtons();
	buttons_setTextFont(bigFont);
	buttons_addButton(166, 192, 142, 34, (char*)"", 0x0010); // 0: OK
	buttons_addButton(12,  66,  54,  80, (char*)"-", 0, true);
	buttons_addButton(254, 66,  54,  80, (char*)"+", 0, true);
	buttons_addButton(80,  32,  160, 120, (char*)"", 0x0010); // 3: tap preview to refresh
	buttons_drawButton(1);
	buttons_drawButton(2);
	ui_drawPill(166, 192, 142, 34, "OK", uiPill_primary);
	buttons_setTextFont(smallFont);
	hotColdChooserHandler();
}

bool hotColdMenu()
{
	auto drawCards = [&]() {
		ui_beginScreen("HOT / COLD ISOTHERM");
		buttons_deleteAllButtons();
		buttons_addButton(12,  46,  92,  122, (char*)"", 0x0010);
		buttons_addButton(114, 46,  92,  122, (char*)"", 0x0010);
		buttons_addButton(216, 46,  92,  122, (char*)"", 0x0010);
		buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010);
		ui_drawCard(12,  46, 92, 122, "Off",  "Normal", hotColdMode == hotColdMode_disabled);
		ui_drawCard(114, 46, 92, 122, "Cold", "Below",  hotColdMode == hotColdMode_cold);
		ui_drawCard(216, 46, 92, 122, "Hot",  "Above",  hotColdMode == hotColdMode_hot);
		ui_drawPill(12,  192, 142, 34, "< Back", uiPill_secondary);
	};

	drawCards();
	ui_waitTouchRelease();

	while (true)
	{
		if (checkSerial())
			drawCards();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 3) return false;
			if (pressed == 0)
			{
				hotColdMode = hotColdMode_disabled;
				EEPROM.write(eeprom_hotColdMode, hotColdMode);
				return true;
			}
			if (pressed == 1 || pressed == 2)
			{
				byte prevMode = hotColdMode;
				hotColdMode = (pressed == 1) ? hotColdMode_cold : hotColdMode_hot;
				if (!hotColdColorMenu())
				{
					hotColdMode = prevMode;
					drawCards();
					continue;
				}
				hotColdLevel = defaultHotColdLevel();
				hotColdChooser();
				EEPROM.write(eeprom_hotColdMode, hotColdMode);
				return true;
			}
		}
		delay(5);
	}
}

void tempLimitsPresetSaveString(int pos)
{
	static const char* const kLabels[4] = {"Temporary", "Preset 1", "Preset 2", "Preset 3"};
	const char* text = (pos >= 0 && pos < 4) ? kLabels[pos] : "";
	mainMenuSelection(const_cast<char*>(text));
}

bool tempLimitsPresetSaveMenu()
{
	int chosen = runCarouselSelector("SAVE PRESET", 0, 4, tempLimitsPresetSaveString);
	if (chosen < 0) return false;
	savePresetSlot(static_cast<byte>(chosen));
	return true;
}

bool tempLimitsManualHandler()
{
	bool minChange = false;
	bool maxChange = false;
	drawManualLimitLabels();
	ui_waitTouchRelease();

	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true, true);
			if (pressed == 0)
			{
				return false;
			}
			if (pressed == 1)
			{
				if (minChange || maxChange)
				{
					leaveLimitEditMode(minChange, maxChange);
					continue;
				}
				if (tempLimitsPresetSaveMenu())
					return true;
				tempLimitsManual();
				return true;
			}
			if (pressed == 2 || pressed == 3)
			{
				adjustManualMinMax(pressed, minChange, maxChange);
				createThermalImg(true);
				display_drawBitmap(80, 32, 160, 120, smallBuffer, 1);
				drawManualLimitLabels();
			}
			else if (pressed == 4)
			{
				createThermalImg(true);
				display_drawBitmap(80, 32, 160, 120, smallBuffer, 1);
			}
		}
		delay(5);
	}
}

void tempLimitsManual()
{
	ui_beginScreen("MANUAL LIMITS", "RANGE");
	autoMode = false;
	createThermalImg(true);
	display_drawBitmap(80, 32, 160, 120, smallBuffer, 1);

	buttons_deleteAllButtons();
	buttons_setTextFont(smallFont);
	buttons_addButton(12,  192, 142, 34, (char*)"", 0x0010); // 0: < Back
	buttons_addButton(166, 192, 142, 34, (char*)"", 0x0010); // 1: OK / Done
	buttons_addButton(12,  66,  54,  80, (char*)"Min", 0, true);
	buttons_addButton(254, 66,  54,  80, (char*)"Max", 0, true);
	buttons_addButton(80,  32,  160, 120, (char*)"", 0x0010); // 4: refresh preview
	buttons_drawButton(2);
	buttons_drawButton(3);
	ui_drawPill(12,  192, 142, 34, "< Back", uiPill_secondary);
	ui_drawPill(166, 192, 142, 34, "OK",     uiPill_primary);
	tempLimitsManualHandler();
}

void tempLimitsPresetsString(int pos)
{
	static const char* const kLabels[4] = {"New", "Preset 1", "Preset 2", "Preset 3"};
	const char* text = (pos >= 0 && pos < 4) ? kLabels[pos] : "";
	mainMenuSelection(const_cast<char*>(text));
}

bool tempLimitsPresets()
{
	while (true)
	{
		int chosen = runCarouselSelector("MANUAL PRESETS", 0, 4, tempLimitsPresetsString);
		if (chosen < 0) return false;
		if (chosen == 0)
		{
			tempLimitsManual();
			return true;
		}
		if (loadPresetSlot(static_cast<byte>(chosen)))
			return true;
	}
}

/* Switch FLIR Lepton 3.5 High Gain (-10..+140 C) vs Low Gain (-10..+450 C). */
void changeGain()
{
	bool isLow = (gainMode == lepton_3_5_gain_low);
	auto redraw = [&]() {
		ui_beginScreen("LEPTON 3.5 GAIN");
		buttons_deleteAllButtons();
		buttons_addButton(12,  46,  142, 120, (char*)"", 0x0010); // 0: High
		buttons_addButton(166, 46,  142, 120, (char*)"", 0x0010); // 1: Low
		buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010); // 2: < Back
		buttons_addButton(166, 192, 142, 34,  (char*)"", 0x0010); // 3: Save
		ui_drawCard(12,  46, 142, 120, "High Gain", "-10 to +140C", !isLow);
		ui_drawCard(166, 46, 142, 120, "Low Gain",  "-10 to +450C",  isLow);
		ui_drawPill(12,  192, 142, 34, "< Back", uiPill_secondary);
		ui_drawPill(166, 192, 142, 34, "Save",   uiPill_primary);
	};

	redraw();
	ui_waitTouchRelease();

	while (true)
	{
		if (checkSerial())
			redraw();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 0 && isLow)
			{
				isLow = false;
				ui_drawCard(12,  46, 142, 120, "High Gain", "-10 to +140C", true);
				ui_drawCard(166, 46, 142, 120, "Low Gain",  "-10 to +450C", false);
			}
			else if (pressed == 1 && !isLow)
			{
				isLow = true;
				ui_drawCard(12,  46, 142, 120, "High Gain", "-10 to +140C", false);
				ui_drawCard(166, 46, 142, 120, "Low Gain",  "-10 to +450C", true);
			}
			else if (pressed == 2)
			{
				return;
			}
			else if (pressed == 3)
			{
				bool prevLow = (gainMode == lepton_3_5_gain_low);
				if (isLow != prevLow)
				{
					if (isLow) lepton_3_5_set_low_gain();
					else lepton_3_5_set_high_gain();
					EEPROM.write(eeprom_lepton_3_5_gain, gainMode);
					lepton_ffc(true, true);
				}
				return;
			}
		}
		delay(5);
	}
}

/* Temperature Limits hub menu (Auto / Manual / Gain on Lepton 3.5). */
bool tempLimits()
{
	const bool hasGain = (leptonVersion == leptonVersion_3_5_shutter);
	auto drawCards = [&]() {
		ui_beginScreen("TEMP. LIMITS", autoMode ? "AUTO" : "MANUAL", !autoMode);
		buttons_deleteAllButtons();
		if (hasGain)
		{
			buttons_addButton(12,  46,  92,  122, (char*)"", 0x0010); // 0: Auto
			buttons_addButton(114, 46,  92,  122, (char*)"", 0x0010); // 1: Manual
			buttons_addButton(216, 46,  92,  122, (char*)"", 0x0010); // 2: Gain
			buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010); // 3: < Back
			ui_drawCard(12,  46, 92, 122, "Auto",   "Dynamic", autoMode);
			ui_drawCard(114, 46, 92, 122, "Manual", "Presets", !autoMode);
			ui_drawCard(216, 46, 92, 122, "Gain",   (gainMode == lepton_3_5_gain_low) ? "450C" : "140C", false);
		}
		else
		{
			buttons_addButton(12,  46,  142, 122, (char*)"", 0x0010); // 0: Auto
			buttons_addButton(166, 46,  142, 122, (char*)"", 0x0010); // 1: Manual
			buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010); // 2: < Back
			ui_drawCard(12,  46, 142, 122, "Auto",   "Dynamic Range", autoMode);
			ui_drawCard(166, 46, 142, 122, "Manual", "Custom / Presets", !autoMode);
		}
		ui_drawPill(12, 192, 142, 34, "< Back", uiPill_secondary);
	};

	drawCards();
	ui_waitTouchRelease();

	while (true)
	{
		if (checkSerial())
			drawCards();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 0)
			{
				autoMode = true;
				limitsLocked = false;
				EEPROM.write(eeprom_minMaxPreset, minMax_temporary);
				minMaxPresetCache = minMax_temporary;
				lepton_ffcMode(true);
				return true;
			}
			if (pressed == 1)
			{
				if (tempLimitsPresets())
					return true;
				drawCards();
			}
			else if (hasGain && pressed == 2)
			{
				changeGain();
				drawCards();
			}
			else if ((!hasGain && pressed == 2) || (hasGain && pressed == 3))
			{
				return false;
			}
		}
		delay(5);
	}
}
