/*
*
* THERMAL - Main functions in the live mode
*
* DIY-Thermocam Firmware
*
* GNU General Public License v3.0
*
* Copyright by Max Ritter
*
* http://www.diy-thermocam.net
* https://github.com/maxritter/DIY-Thermocam
*
*/

/*################################# INCLUDES ##################################*/

#include <Arduino.h>
#include <globaldefines.h>
#include <touchscreen.h>
#include <hardware.h>
#include <gui.h>
#include <lepton.h>
#include <EEPROM.h>
#include <calibration.h>
#include <create.h>
#include <display.h>
#include <fonts.h>
#include <colorschemes.h>
#include <camera.h>
#include <connection.h>
#include <mainmenu.h>
#include <save.h>
#include <livemode.h>
#include <videomenu.h>
#include <globalvariables.h>
#include <v2_core.h>
#include <thermal.h>

/*######################## PUBLIC FUNCTION BODIES #############################*/

static bool isLiveModeAcceptingInput() {
	return !showMenu && !videoSave && !longTouch && !imgSave && !serialMode;
}

/* Non-blocking Touch ISR: only latches edge flag & honors post-menu lockout */
void touchIRQ() {
	if (touchLockoutUntilMs != 0 && static_cast<int32_t>(millis() - touchLockoutUntilMs) < 0)
		return;
	if (isLiveModeAcceptingInput())
		touchIrqFlag = true;
}

/* Non-blocking Button ISR: only latches edge flag (zero busy-wait in ISR!) */
void buttonIRQ() {
	//Contact bounce on release produces extra rising edges: one press must not both stop the
	//recording and abort the BMP conversion that follows it
	static uint32_t lastVideoEdgeMs = 0;
	if (videoSave == videoSave_recording || videoSave == videoSave_processing) {
		uint32_t now = millis();
		if ((now - lastVideoEdgeMs) < 300u)
			return;
		lastVideoEdgeMs = now;
		videoSave = (videoSave == videoSave_recording) ? videoSave_processing : videoSave_menu;
		return;
	}
	if (isLiveModeAcceptingInput())
		buttonIrqFlag = true;
}

/* Poll deferred touch / button presses in main loop without blocking IRQs */
static void pollLiveInputs() {
	if (touchLockoutUntilMs != 0) {
		if (static_cast<int32_t>(millis() - touchLockoutUntilMs) < 0) {
			touchIrqFlag = false;
		} else {
			touchLockoutUntilMs = 0;
		}
	}

	if (touchIrqFlag) {
		touchIrqFlag = false;
		screenPressed = true;
		uint32_t startTime = millis();
		while ((millis() - startTime) < 1000u) {
			bool stillPressed = touch_capacitive ? touch_touched() : (!digitalRead(pin_touch_irq));
			if (!stillPressed) break;
			if (Serial.available() > 0) return; // yield immediately to USB host
			delay(2);
		}
		if ((millis() - startTime) < 1000u) {
			if (showMenu == showMenu_disabled)
				showMenu = showMenu_desired;
		} else if (displayMode != displayMode_visual) {
			longTouch = true;
		}
	}

	if (buttonIrqFlag) {
		buttonIrqFlag = false;
		screenPressed = true;
		uint32_t startTime = millis();
		while (extButtonPressed() && ((millis() - startTime) < 1000u)) {
			if (Serial.available() > 0) return;
			delay(2);
		}
		if ((millis() - startTime) < 1000u)
			imgSave = imgSave_set;
		else
			videoSave = videoSave_menu;
	}
}

static void cycleManualTempPreset() {
	static const uint16_t kSetFlags[3] = {eeprom_minMax1Set, eeprom_minMax2Set, eeprom_minMax3Set};
	static const byte kPresetIds[3] = {minMax_preset1, minMax_preset2, minMax_preset3};
	static const char* const kMessages[3] = {"Switch to Preset 1", "Switch to Preset 2", "Switch to Preset 3"};

	byte current = minMaxPresetCache;
	int startIdx = (current >= minMax_preset1 && current <= minMax_preset3) ? (current - minMax_preset1) : -1;

	for (int step = 1; step <= 3; ++step) {
		int cand = (startIdx + step) % 3;
		if (cand == startIdx) continue;
		if (EEPROM.read(kSetFlags[cand]) == eeprom_setValue) {
			showTransMessage(const_cast<char*>(kMessages[cand]));
			EEPROM.write(eeprom_minMaxPreset, kPresetIds[cand]);
			minMaxPresetCache = kPresetIds[cand];
			readTempLimits();
			return;
		}
	}
	showTransMessage((char*) "No other Preset");
}

/* Handler for a long touch press */
void longTouchHandler() {
	if (autoMode) {
		limitsLocked = !limitsLocked;
		lepton_ffcMode(!limitsLocked);
		showTransMessage(limitsLocked ? (char*) "Limits locked" : (char*) "Limits unlocked");
	} else {
		cycleManualTempPreset();
	}

	longTouch = false;
	ui_waitTouchReleaseAndLockout(250u);
}

/* Change the display options */
void changeDisplayOptions(byte* pos) {
	switch (*pos) {
		//Battery
	case 0:
		batteryEnabled = !batteryEnabled;
		EEPROM.write(eeprom_batteryEnabled, batteryEnabled);
		break;

		//Time
	case 1:
		timeEnabled = !timeEnabled;
		EEPROM.write(eeprom_timeEnabled, timeEnabled);
		break;

		//Date
	case 2:
		dateEnabled = !dateEnabled;
		EEPROM.write(eeprom_dateEnabled, dateEnabled);
		break;

		//Spot
	case 3:
		spotEnabled = !spotEnabled;
		EEPROM.write(eeprom_spotEnabled, spotEnabled);
		break;

		//Colorbar
	case 4:
		colorbarEnabled = !colorbarEnabled;
		EEPROM.write(eeprom_colorbarEnabled, colorbarEnabled);
		break;

		//Storage
	case 5:
		storageEnabled = !storageEnabled;
		EEPROM.write(eeprom_storageEnabled, storageEnabled);
		break;

		//Filter
	case 6:
		if (filterType == filterType_box)
			filterType = filterType_gaussian;
		else if (filterType == filterType_gaussian)
			filterType = filterType_none;
		else
			filterType = filterType_box;
		EEPROM.write(eeprom_filterType, filterType);
		break;

		//Text color
	case 7:
		if (textColor == textColor_white)
			textColor = textColor_black;
		else if (textColor == textColor_black)
			textColor = textColor_red;
		else if (textColor == textColor_red)
			textColor = textColor_green;
		else if (textColor == textColor_green)
			textColor = textColor_blue;
		else
			textColor = textColor_white;
		EEPROM.write(eeprom_textColor, textColor);
		break;

		//Hottest or coldest display
	case 8:
		if (minMaxPoints == minMaxPoints_disabled)
			minMaxPoints = minMaxPoints_min;
		else if (minMaxPoints == minMaxPoints_min)
			minMaxPoints = minMaxPoints_max;
		else if (minMaxPoints == minMaxPoints_max)
			minMaxPoints = minMaxPoints_both;
		else
			minMaxPoints = minMaxPoints_disabled;
		EEPROM.write(eeprom_minMaxPoints, minMaxPoints);
		break;
	}
}

/* Map to the right color scheme */
void selectColorScheme() {
	//Select the right color scheme
	switch (colorScheme) {
		//Arctic
	case colorScheme_arctic:
		colorMap = colorMap_arctic;
		colorElements = 240;
		break;

		//Black-Hot
	case colorScheme_blackHot:
		colorMap = colorMap_blackHot;
		colorElements = 224;
		break;

		//Blue-Red
	case colorScheme_blueRed:
		colorMap = colorMap_blueRed;
		colorElements = 192;
		break;

		//Coldest
	case colorScheme_coldest:
		colorMap = colorMap_coldest;
		colorElements = 224;
		break;

		//Contrast
	case colorScheme_contrast:
		colorMap = colorMap_contrast;
		colorElements = 224;
		break;

		//Double-Rainbow
	case colorScheme_doubleRainbow:
		colorMap = colorMap_doubleRainbow;
		colorElements = 256;
		break;

		//Gray-Red
	case colorScheme_grayRed:
		colorMap = colorMap_grayRed;
		colorElements = 224;
		break;

		//Glowbow
	case colorScheme_glowBow:
		colorMap = colorMap_glowBow;
		colorElements = 224;
		break;

		//Grayscale
	case colorScheme_grayscale:
		colorMap = colorMap_grayscale;
		colorElements = 256;
		break;

		//Hottest
	case colorScheme_hottest:
		colorMap = colorMap_hottest;
		colorElements = 224;
		break;

		//Ironblack
	case colorScheme_ironblack:
		colorMap = colorMap_ironblack;
		colorElements = 256;
		break;

		//Lava
	case colorScheme_lava:
		colorMap = colorMap_lava;
		colorElements = 240;
		break;

		//Medical
	case colorScheme_medical:
		colorMap = colorMap_medical;
		colorElements = 224;
		break;

		//Rainbow
	case colorScheme_rainbow:
		colorMap = colorMap_rainbow;
		colorElements = 256;
		break;

		//Wheel 1
	case colorScheme_wheel1:
		colorMap = colorMap_wheel1;
		colorElements = 256;
		break;

		//Wheel 2
	case colorScheme_wheel2:
		colorMap = colorMap_wheel2;
		colorElements = 256;
		break;

		//Wheel 3
	case colorScheme_wheel3:
		colorMap = colorMap_wheel3;
		colorElements = 256;
		break;

		//White-Hot
	case colorScheme_whiteHot:
		colorMap = colorMap_whiteHot;
		colorElements = 224;
		break;

		//Yellow
	case colorScheme_yellow:
		colorMap = colorMap_yellow;
		colorElements = 224;
		break;
	}

	//Precompute RGB565 LUT for fast integer convertColors
	v2_core::build_rgb565_lut(colorMap, colorElements, colorMap565);
}

/* Change the color scheme for the thermal image */
void changeColorScheme(byte* pos) {
	//Align position to color scheme
	colorScheme = *pos;
	//Map to the right color scheme
	selectColorScheme();
	//Save to EEPROM
	EEPROM.write(eeprom_colorScheme, colorScheme);
}

/* Show the thermal/visual/combined image on the screen */
void showImage() {
	//Draw clean thermal image on screen if not in menu nor in video save
	if ((!showMenu) && (!videoSave))
		displayBuffer();

	//If an image is being saved, draw SAVING card directly to LCD (never into buffer/.BMP!)
	if (imgSave == imgSave_create) {
		if (!serialMode) {
			display_writeToImage = false;
			int by = spotEnabled ? 62 : 104;
			display_setColor(UI_SURFACE);
			display_fillRoundRect(94, by - 6, 226, by + 22);
			display_setColor(UI_ACCENT);
			display_drawRoundRect(94, by - 6, 226, by + 22);
			display_setBackColor(UI_SURFACE);
			display_setColor(UI_TEXT);
			display_setFont(bigFont);
			display_print((char*) "SAVING", CENTER, by);
			display_setFont((uint8_t*) smallFont);
			changeTextColor();
		}
		imgSave = imgSave_save;
	}
}

/* Init procedure for the live mode */
void liveModeInit() {
	//Activate laser if enabled on old HW
	if (laserEnabled && (teensyVersion == teensyVersion_old))
		digitalWrite(pin_laser, HIGH);

	//Select color scheme
	selectColorScheme();

	//For visual / combined, change cam res and take first shot
	if (displayMode != displayMode_thermal)
		camera_setDisplayRes();

	//Attach non-blocking edge-flag interrupts
	attachInterrupt(pin_button, buttonIRQ, RISING);
	attachInterrupt(pin_touch_irq, touchIRQ, FALLING);

	//Disable showmenu & clear edge flags
	showMenu = showMenu_disabled;
	longTouch = false;
	touchIrqFlag = false;
	buttonIrqFlag = false;

	//Clear temperature points array
	clearTempPoints();
}

/* Main entry point for the live mode */
void liveMode() {
	//Init
	liveModeInit();

	uint32_t lastFrameUs = micros();

	//Main Loop
	while (true) {
		//Check for serial connection
		checkSerial();

		//Poll deferred touch & button interrupts safely outside ISR context
		pollLiveInputs();

		//Check for screen sleep
		screenOffCheck();

		//If touch IRQ has been triggered, open menu
		if (showMenu == showMenu_desired) {
			mainMenu();
			lastFrameUs = micros();
		}

		//Start the image save procedure
		if (imgSave == imgSave_set)
			imgSaveStart();

		//Go into video mode
		if (videoSave == videoSave_menu) {
			videoMode();
			lastFrameUs = micros();
		}

		//Long touch handler
		if ((longTouch) && (calStatus == cal_standard)) {
			longTouchHandler();
			lastFrameUs = micros();
		}

		uint32_t loopT0 = micros();

		//Create thermal image, or visual / combined image
		bool newFrame = createLiveImage();

		//Lepton read failed: keep the last frame on screen instead of drawing stale buffer data
		if (!newFrame)
			continue;

		//Display additional information
		displayInfos();

		//Show the content on the screen
		showImage();

		//Save the converted / visual image
		if (imgSave == imgSave_save)
			imgSaveEnd();

		//Record live frame rate & loop time for Status screen and Protocol v2 telemetry
		uint32_t nowUs = micros();
		liveLoopUs = nowUs - loopT0;
		uint32_t period = nowUs - lastFrameUs;
		lastFrameUs = nowUs;
		if (period > 0u) {
			uint32_t fps = 100000000u / period;
			if (fps > 6000u) fps = 6000u;
			liveFpsX100 = (liveFpsX100 == 0u)
				? static_cast<uint16_t>(fps)
				: static_cast<uint16_t>((static_cast<uint32_t>(liveFpsX100) * 3u + fps) >> 2);
		}
	}
}
