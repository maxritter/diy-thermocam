/*
 * FIRST START - Modern 2026 First-Time Setup Wizard (DIY-Thermocam V1 & V2)
 *
 * DIY-Thermocam Firmware — GNU GPL v3.0 — Copyright by Max Ritter
 * http://www.diy-thermocam.net | https://github.com/maxritter/diy-thermocam
 */

#include <Arduino.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <EEPROM.h>
#include <display.h>
#include <fonts.h>
#include <touchscreen.h>
#include <colorschemes.h>
#include <thermal.h>
#include <settingsmenu.h>
#include <calibration.h>
#include <TimeLib.h>
#include <mlx90614.h>
#include <sd.h>
#include <hardware.h>
#include <gui.h>
#include <connection.h>
#include <firststart.h>

boolean checkFirstStart()
{
	return EEPROM.read(eeprom_firstStart) != eeprom_setValue;
}

void welcomeScreen()
{
	const char* hwTitle = (teensyVersion == teensyVersion_new)
		? "DIY-THERMOCAM V2"
		: ((mlx90614Version == mlx90614Version_new) ? "DIY-THERMOCAM V1" : "THERMOCAM V4");
	showModalCard(
		hwTitle,
		"Welcome to first-time setup.",
		"Guides you through basic settings.",
		"Touch screen to continue");

	while (!touch_touched()) {
		checkSerial();
		checkForUpdater();
		delay(5);
	}
	ui_waitTouchRelease();
}

void infoScreen(String* text, bool cont)
{
	display_fillScr(UI_BG_DARK);
	display_setColor(UI_SURFACE);
	display_fillRoundRect(12, 12, 308, 228);
	display_setColor(UI_BORDER);
	display_drawRoundRect(12, 12, 308, 228);
	display_setColor(UI_ACCENT);
	display_fillRect(14, 14, 306, 17);

	display_setBackColor(UI_SURFACE);
	display_setFont(bigFont);
	display_printC(text[0], CENTER, 26, UI_ACCENT);

	display_setFont(smallFont);
	display_printC(text[1], CENTER, 58,  UI_TEXT);
	display_printC(text[2], CENTER, 78,  UI_TEXT);
	display_printC(text[3], CENTER, 98,  UI_TEXT);
	display_printC(text[4], CENTER, 118, UI_TEXT);
	display_printC(text[5], CENTER, 142, UI_TEXT_MUTED);
	display_printC(text[6], CENTER, 162, UI_TEXT_MUTED);

	if (cont) {
		display_setColor(UI_BORDER);
		display_drawHLine(28, 186, 264);
		display_printC("Touch screen to continue", CENTER, 200, UI_ACCENT);
		while (!touch_touched()) {
			checkSerial();
			checkForUpdater();
			delay(5);
		}
		ui_waitTouchRelease();
	}
}

void timeDateScreen()
{
	String text[7];
	text[0] = "Set Time & Date";
	text[1] = "In the next screens, you can";
	text[2] = "set the time and date, so ";
	text[3] = "that it matches your current";
	text[4] = "time zone. If the settings do";
	text[5] = "not survive a reboot, check";
	text[6] = "the coin cell battery voltage.";
	infoScreen(text);

	setTime(12, 30, 0, 1, 1, 2026);
	timeMenu(true);
	timeMenuHandler(true);
	dateMenu(true);
	dateMenuHandler(true);
}

void tempFormatScreen()
{
	String text[7];
	text[0] = "Set Temp. Format";
	text[1] = "In the next screen, you can";
	text[2] = "set the temperature format";
	text[3] = "for the temperature display.";
	text[4] = "Choose between Celsius or";
	text[5] = "Fahrenheit, the conversion will";
	text[6] = "be done automatically.";
	infoScreen(text);
	tempFormatMenu(true);
}

void convertImageScreen()
{
	String text[7];
	text[0] = "Convert DAT to BMP";
	text[1] = "In the next screen, select if";
	text[2] = "you also want to create a bitmap";
	text[3] = "file for every saved thermal";
	text[4] = "raw image file on the device.";
	text[5] = "You can still convert images man-";
	text[6] = "ually in the Gallery later.";
	infoScreen(text);
	convertImageMenu(true);
}

void visualImageScreen()
{
	String text[7];
	text[0] = "Save visual image";
	text[1] = "In the next screen, choose";
	text[2] = "if you want to save an addi-";
	text[3] = "tional visual image together";
	text[4] = "with each saved thermal image.";
	text[5] = "Enable this if you want to";
	text[6] = "create combined images on the PC.";
	infoScreen(text);
	visualImageMenu(true);
}

void combinedAlignmentScreen()
{
	String text[7];
	text[0] = "Combined Alignment";
	text[1] = "In the next screen, you can";
	text[2] = "move, increase or decrease";
	text[3] = "the visual image on top of the";
	text[4] = "thermal image. Press the A-button";
	text[5] = "to change the alpha transparency";
	text[6] = "and touch the middle to refresh.";
	infoScreen(text);

	colorScheme = colorScheme_rainbow;
	selectColorScheme();
	showMenu = showMenu_disabled;
	adjustCombinedNewMenu(true);
}

void calibrationHelperScreen()
{
	String text[7];
	text[0] = "Calibration";
	text[1] = "Before using the device, you need";
	text[2] = "to calibrate it first. Point the ";
	text[3] = "device to different hot and cold";
	text[4] = "objects in the surrounding area";
	text[5] = "slowly, until the calibration";
	text[6] = "process has been completed.";
	infoScreen(text);
	calibrationProcess(false, true);
}

void firstFormat()
{
	if ((mlx90614Version == mlx90614Version_old) || (teensyVersion == teensyVersion_new)) {
		showFullMessage((char*)"Checking SD card..");
		if (!checkSDCard()) {
			showFullMessage((char*)"Please insert SD card");
			while (!checkSDCard()) {
				checkSerial();
				delay(500);
			}
		}
	}
	showFullMessage((char*)"Formatting SD card..");
	formatCard();
	showFullMessage((char*)"Formatting finished!");
	delay(1000);
}

void firstStartComplete()
{
	String text[7];
	text[0] = "Setup completed";
	text[1] = "The first-time setup is";
	text[2] = "now complete. Please reboot";
	text[3] = "the device by turning the";
	text[4] = "power switch off and on again.";
	text[5] = "Afterwards, you will be redirected";
	text[6] = "to the first start helper menu.";
	infoScreen(text, false);

	while (true) {
		checkSerial();
		delay(10);
	}
}

boolean checkLiveModeHelper()
{
	return EEPROM.read(eeprom_liveHelper) != eeprom_setValue;
}

void liveModeHelper()
{
	String text[7];
	text[0] = "First time helper";
	text[1] = "To enter the menu in live mode";
	text[2] = "touch the screen short. Pressing";
	text[3] = "the push button on top of the";
	text[4] = "device short saves an image to";
	text[5] = "the internal storage, pressing";
	text[6] = "it longer records a video.";
	infoScreen(text);

	text[1] = "You can lock the temperature limits";
	text[2] = "by touching the screen longer in ";
	text[3] = "live mode. Doing it again switches";
	text[4] = "back to auto mode. Connect via USB";
	text[5] = "to stream live or browse the SD";
	text[6] = "card in DIY-Thermocam Studio.";
	infoScreen(text);

	showFullMessage((char*)"Please wait..");
	EEPROM.write(eeprom_liveHelper, eeprom_setValue);
}

void stdEEPROMSet()
{
	EEPROM.write(eeprom_rotationVert, false);
	EEPROM.write(eeprom_rotationHorizont, false);
	EEPROM.write(eeprom_spotEnabled, true);
	EEPROM.write(eeprom_colorbarEnabled, true);
	EEPROM.write(eeprom_batteryEnabled, true);
	EEPROM.write(eeprom_timeEnabled, true);
	EEPROM.write(eeprom_dateEnabled, true);
	EEPROM.write(eeprom_storageEnabled, true);
	EEPROM.write(eeprom_displayMode, displayMode_thermal);
	EEPROM.write(eeprom_textColor, textColor_white);
	EEPROM.write(eeprom_minMaxPoints, minMaxPoints_disabled);
	EEPROM.write(eeprom_screenOffTime, screenOffTime_disabled);
	EEPROM.write(eeprom_hotColdMode, hotColdMode_disabled);
	EEPROM.write(eeprom_colorScheme, colorScheme_rainbow);
	EEPROM.write(eeprom_filterType, filterType_gaussian);
	EEPROM.write(eeprom_noShutter, false);
	EEPROM.write(eeprom_massStorage, 0);
	EEPROM.write(eeprom_hqRes, true);
	EEPROM.write(eeprom_lepton_3_5_gain, lepton_3_5_gain_high);
	EEPROM.write(eeprom_uiTheme, uiTheme_dark);

	if ((teensyVersion == teensyVersion_old) && (mlx90614Version == mlx90614Version_new))
		EEPROM.write(eeprom_batComp, 0);
	else if ((teensyVersion == teensyVersion_old) && (mlx90614Version == mlx90614Version_old))
		EEPROM.write(eeprom_batComp, 0);
	else
		EEPROM.write(eeprom_batComp, 0);

	EEPROM.write(eeprom_fwVersion, fwVersion);
	EEPROM.write(eeprom_firstStart, eeprom_setValue);
	EEPROM.write(eeprom_liveHelper, false);
}

void firstStart()
{
	clearEEPROM();
	welcomeScreen();
	timeDateScreen();
	tempFormatScreen();
	convertImageScreen();
	if (checkDiagnostic(diag_camera)) {
		visualImageScreen();
		combinedAlignmentScreen();
	}
	if ((leptonVersion != leptonVersion_2_5_shutter) && (leptonVersion != leptonVersion_3_5_shutter))
		calibrationHelperScreen();
	firstFormat();
	stdEEPROMSet();
	firstStartComplete();
}
