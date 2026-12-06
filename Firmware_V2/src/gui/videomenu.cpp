/*
 * VIDEO MENU - Modern 2026 Normal & Drift-Free Interval Video Capture (V1 & V2)
 * Saves lossless PRE-FILTER raw .DAT frames and renders zero-flicker REC pills.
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
#include <touchscreen.h>
#include <loadmenu.h>
#include <save.h>
#include <sd.h>
#include <hardware.h>
#include <mainmenu.h>
#include <lepton.h>
#include <camera.h>
#include <create.h>
#include <gui.h>
#include <livemode.h>
#include <fonts.h>
#include <buttons.h>
#include <connection.h>
#include <videomenu.h>

static int16_t videoInterval;
static uint32_t s_videoStartMs = 0;

void videoIntervalString(int pos)
{
	static const char* const kLabels[8] = {
		"1 second", "5 seconds", "10 seconds", "20 seconds",
		"30 seconds", "1 minute", "5 minutes", "10 minutes"
	};
	const char* text = (pos >= 0 && pos < 8) ? kLabels[pos] : "";
	mainMenuSelection(const_cast<char*>(text));
}

bool videoIntervalHandler(byte* pos)
{
	static const int16_t kIntervals[8] = {1, 5, 10, 20, 30, 60, 300, 600};
	ui_waitTouchRelease();
	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 3) {
				videoInterval = (*pos < 8) ? kIntervals[*pos] : 1;
				return true;
			}
			if (pressed == 2) return false;
			if (pressed == 0) *pos = (*pos > 0) ? (*pos - 1) : 7;
			else if (pressed == 1) *pos = (*pos < 7) ? (*pos + 1) : 0;
			else { delay(5); continue; }
			videoIntervalString(*pos);
		}
		delay(5);
	}
}

bool videoIntervalChooser()
{
	static byte videoIntervalPos = 0;
	mainMenuBackground();
	mainMenuTitle((char*)"CHOOSE INTERVAL");
	drawSelectionMenu();
	videoIntervalString(videoIntervalPos);
	bool rtn = videoIntervalHandler(&videoIntervalPos);
	display_setFont(smallFont);
	buttons_setTextFont(smallFont);
	buttons_deleteAllButtons();
	return rtn;
}

/* Drift-free millis() interval capture with PRE-FILTER lossless .DAT + optional visual JPEG */
static void videoCaptureIntervalDriftFree(uint32_t* nextCaptureMs, int* framesCaptured, char* dirname)
{
	uint32_t nowMs = millis();
	bool due = (*framesCaptured == 0) || (static_cast<int32_t>(nowMs - *nextCaptureMs) >= 0);

	bool captureVis = due && visualEnabled &&
		((videoInterval >= 10) || (teensyVersion == teensyVersion_new)) &&
		checkDiagnostic(diag_camera);
	if (captureVis)
		camera_capture();

	// Acquire, save PRE-FILTER .DAT if due, then filter/scale/colorize for preview.
	// A failed Lepton read saves nothing and stays due, so the next loop retries the frame.
	if (!createThermalImgVideo(due, dirname, static_cast<uint16_t>(*framesCaptured)))
		return;

	if (due) {
		if (captureVis) {
			frameFilename(saveFilename, static_cast<uint16_t>(*framesCaptured));
			camera_get(camera_save, dirname);
		}
		*framesCaptured = *framesCaptured + 1;
		uint32_t intervalMs = static_cast<uint32_t>(videoInterval) * 1000u;
		if (intervalMs == 0u) intervalMs = 1000u;
		if (*framesCaptured == 1) {
			*nextCaptureMs = nowMs + intervalMs;
		} else {
			do {
				*nextCaptureMs += intervalMs;
			} while (static_cast<int32_t>(millis() - *nextCaptureMs) >= 0);
		}
	}

	displayInfos();

	int32_t remMs = static_cast<int32_t>(*nextCaptureMs - millis());
	if (remMs < 0) remMs = 0;
	drawVideoIntervalOverlay(due, *framesCaptured, (remMs + 999) / 1000);
	displayBuffer();
}

/* Draw the INTERVAL REC pill and the saved / next-frame pill into the active framebuffer */
void drawVideoIntervalOverlay(bool saved, int framesCaptured, int32_t remSec)
{
	char buffer[32];
	display_writeToImage = true;
	const bool isHQ = (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL);
	display_setFont((uint8_t*)(isHQ ? smallFont : tinyFont));
	display_setBackColor(VGA_TRANSPARENT);

	//Dot at +10, text at +20; widths from the measured text (V2 HQ keeps 94..225)
	int tw = hudTextWidth("INTERVAL REC");
	int pw = tw + 36;
	int px = (320 - pw) / 2;
	display_blendRect(px, 4, pw, 18, UI_HUD_BG, 6);
	display_setColor(UI_HUD_ACCENT);
	display_drawRoundRect(px, 4, px + pw - 1, 21);
	display_fillCircle(px + 10, 13, 3);
	display_setColor(UI_HUD_TEXT);
	display_print((char*)"INTERVAL REC", px + 20, 7);

	if (saved)
		snprintf(buffer, sizeof(buffer), "Saved frame #%d", framesCaptured);
	else
		snprintf(buffer, sizeof(buffer), "Next in %lds | %d FR", static_cast<long>(remSec), framesCaptured);

	pw = hudTextWidth(buffer) + 14;
	px = (320 - pw) / 2;
	if (px < 6) px = 6;
	display_blendRect(px, 218, pw, 18, UI_HUD_BG, 6);
	display_setColor(UI_HUD_BORDER);
	display_drawRoundRect(px, 218, px + pw - 1, 235);
	display_setColor(UI_HUD_TEXT);
	display_print(buffer, px + 7, 221);

	display_writeToImage = false;
}

/* Draw crisp zero-flicker REC MM:SS + frame counter pills into active framebuffer */
void drawVideoRecordingOverlay(int framesCaptured, uint32_t elapsedSec)
{
	char buffer[32];
	uint32_t mm = elapsedSec / 60u;
	uint32_t ss = elapsedSec % 60u;

	const bool isHQ = (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL);
	display_writeToImage = true;
	display_setFont((uint8_t*)(isHQ ? smallFont : tinyFont));
	display_setBackColor(VGA_TRANSPARENT);

	//Blinking dot at +11, text at +21; widths from the measured text (V2 HQ keeps 108..211)
	snprintf(buffer, sizeof(buffer), "REC %02lu:%02lu",
		static_cast<unsigned long>(mm), static_cast<unsigned long>(ss));
	int pw = hudTextWidth(buffer) + 32;
	int px = (320 - pw) / 2;
	display_blendRect(px, 4, pw, 18, UI_HUD_BG, 6);
	display_setColor(UI_HUD_ERR);
	display_drawRoundRect(px, 4, px + pw - 1, 21);
	if ((elapsedSec & 1u) == 0u) {
		display_fillCircle(px + 11, 13, 4);
	}
	display_setColor(UI_HUD_TEXT);
	display_print(buffer, px + 21, 7);

	snprintf(buffer, sizeof(buffer), "%d FR", framesCaptured);
	pw = hudTextWidth(buffer) + 14;
	px = (320 - pw) / 2;
	display_blendRect(px, 218, pw, 18, UI_HUD_BG, 6);
	display_setColor(UI_HUD_BORDER);
	display_drawRoundRect(px, 218, px + pw - 1, 235);
	display_setColor(UI_HUD_TEXT);
	display_print(buffer, px + 7, 221);

	display_writeToImage = false;
}

/* Normal video capture (saves PRE-FILTER .DAT, renders zero-flicker REC HUD) */
void videoCaptureNormal(char* dirname, int* framesCaptured)
{
	//A failed Lepton read records no frame and keeps the last preview on screen
	if (!createThermalImgVideo(true, dirname, static_cast<uint16_t>(*framesCaptured)))
		return;
	*framesCaptured = *framesCaptured + 1;
	displayInfos();
	uint32_t elapsedSec = (millis() - s_videoStartMs) / 1000u;
	drawVideoRecordingOverlay(*framesCaptured, elapsedSec);
	displayBuffer();
}

/* Video capture session */
void videoCapture()
{
	char dirname[20];
	uint32_t nextCaptureMs = 0;
	int framesCaptured = 0;

	showModalCard(
		"RECORDING READY",
		"Touch screen to toggle backlight.",
		"Press top button to stop capture.",
		"Starting recording...");
	delay(1200);

	createVideoFolder(dirname);
	videoSave = videoSave_recording;
	s_videoStartMs = millis();

	while (videoSave == videoSave_recording)
	{
		if (!digitalRead(pin_touch_irq)) {
			digitalWrite(pin_lcd_backlight, !(checkScreenLight()));
			ui_waitTouchRelease();
		}

		if (videoInterval == 0)
			videoCaptureNormal(dirname, &framesCaptured);
		else
			videoCaptureIntervalDriftFree(&nextCaptureMs, &framesCaptured, dirname);
	}

	if (!checkScreenLight())
		enableScreenLight();

	if ((framesCaptured > 0) && convertPrompt())
		processVideoFrames(framesCaptured, dirname);
	else {
		showFullMessage((char*)"Video capture finished");
		delay(1000);
	}

	refreshFreeSpace();
	videoSave = videoSave_disabled;
}

/* Draw sleek 2026 Video Mode chooser */
void drawVideoModeMenu()
{
	ui_beginScreen("VIDEO MODE", "REC");

	buttons_deleteAllButtons();
	buttons_addButton(12,  38,  142, 136, (char*)"", 0x0010); // 0: Normal
	buttons_addButton(166, 38,  142, 136, (char*)"", 0x0010); // 1: Interval
	buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010); // 2: < Back

	// Normal card
	display_setColor(UI_SURFACE);
	display_fillRoundRect(12, 38, 154, 174);
	display_setColor(UI_ACCENT);
	display_drawRoundRect(12, 38, 154, 174);
	display_setColor(UI_TEXT);
	display_drawCircle(83, 80, 15);
	display_setColor(UI_ERR);
	display_fillCircle(83, 80, 8);
	display_setBackColor(UI_SURFACE);
	display_setFont(bigFont);
	display_setColor(UI_TEXT);
	display_print((char*)"Normal", 35, 114);
	display_setFont(smallFont);
	display_setColor(UI_TEXT_MUTED);
	display_print((char*)"Continuous RAW", 27, 144);

	// Interval card
	display_setColor(UI_SURFACE);
	display_fillRoundRect(166, 38, 308, 174);
	display_setColor(UI_BORDER);
	display_drawRoundRect(166, 38, 308, 174);
	display_setColor(UI_TEXT);
	display_drawCircle(237, 80, 15);
	display_setColor(UI_ACCENT);
	display_drawVLine(237, 70, 11);
	display_drawHLine(237, 80, 9);
	display_setBackColor(UI_SURFACE);
	display_setFont(bigFont);
	display_setColor(UI_TEXT);
	display_print((char*)"Interval", 173, 114);
	display_setFont(smallFont);
	display_setColor(UI_TEXT_MUTED);
	display_print((char*)"Time-Lapse RAW", 181, 144);

	ui_drawPill(12, 192, 142, 34, "< Back", uiPill_secondary);
	display_setBackColor(UI_BG_DARK);
	display_setColor(UI_TEXT_MUTED);
	display_print((char*)"Raw .DAT Clips", 180, 203);
}

/* Video mode entry point */
void videoMode()
{
	if (displayMode != displayMode_thermal) {
		showFullMessage((char*)"Works only in thermal mode");
		delay(1000);
		videoSave = videoSave_disabled;
		return;
	}

	if (!checkSDCard()) {
		showFullMessage((char*)"Waiting for SD card..");
		while (!checkSDCard()) {
			checkSerial();
			delay(100);
		}
		displayBuffer();
	}

	if (getSDSpace() < 1000) {
		showFullMessage((char*)"The SD card is full");
		delay(1000);
		videoSave = videoSave_disabled;
		return;
	}

redraw:
	drawVideoModeMenu();
	ui_waitTouchRelease();

	while (true)
	{
		if (checkSerial())
			drawVideoModeMenu();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			if (pressed == 0) {
				videoInterval = 0;
				videoCapture();
				break;
			}
			if (pressed == 1) {
				if (!videoIntervalChooser())
					goto redraw;
				videoCapture();
				break;
			}
			if (pressed == 2) {
				videoSave = videoSave_disabled;
				return;
			}
		}
		delay(5);
	}
}
