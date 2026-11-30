/*
 * LOAD MENU - Modern 2026 Gallery Chooser, Image/Video Viewer & Converter (V1 & V2)
 *
 * DIY-Thermocam Firmware — GNU GPL v3.0 — Copyright by Max Ritter
 * http://www.diy-thermocam.net | https://github.com/maxritter/diy-thermocam
 */

#include <Arduino.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <display.h>
#include <gui.h>
#include <save.h>
#include <fonts.h>
#include <touchscreen.h>
#include <hardware.h>
#include <buttons.h>
#include <connection.h>
#include <sd.h>
#include <load.h>
#include <loadmenu.h>

/* Draw sleek 2026 Gallery (Load Menu) screen with bezel-safe >=12px margins */
void drawLoadMenu()
{
	ui_beginScreen("GALLERY", sdInfo.c_str());

	buttons_deleteAllButtons();
	buttons_addButton(12,  38,  142, 136, (char*)"", 0x0010); // 0: Images
	buttons_addButton(166, 38,  142, 136, (char*)"", 0x0010); // 1: Videos
	buttons_addButton(12,  192, 142, 34,  (char*)"", 0x0010); // 2: < Back

	// Left card: Images (vector photo frame icon)
	display_setColor(UI_SURFACE);
	display_fillRoundRect(12, 38, 154, 174);
	display_setColor(UI_ACCENT);
	display_drawRoundRect(12, 38, 154, 174);
	const int lcx = 83, lcy = 80;
	display_setColor(UI_TEXT);
	display_drawRoundRect(lcx - 22, lcy - 14, lcx + 22, lcy + 14);
	display_setColor(UI_ACCENT);
	display_fillCircle(lcx - 9, lcy - 4, 4);
	display_setColor(UI_TEXT);
	display_drawLine(lcx - 16, lcy + 11, lcx - 2, lcy - 3);
	display_drawLine(lcx - 2,  lcy - 3,  lcx + 6, lcy + 5);
	display_drawLine(lcx + 6,  lcy + 5,  lcx + 15, lcy - 4);
	display_setBackColor(UI_SURFACE);
	display_setFont(bigFont);
	display_setColor(UI_TEXT);
	display_print((char*)"Images", 35, 114);
	display_setFont(smallFont);
	display_setColor(UI_TEXT_MUTED);
	display_print((char*)".DAT / .BMP", 39, 144);

	// Right card: Videos (vector play triangle icon)
	display_setColor(UI_SURFACE);
	display_fillRoundRect(166, 38, 308, 174);
	display_setColor(UI_BORDER);
	display_drawRoundRect(166, 38, 308, 174);
	const int rcx = 237, rcy = 80;
	display_setColor(UI_TEXT);
	display_drawRoundRect(rcx - 22, rcy - 14, rcx + 22, rcy + 14);
	display_setColor(UI_ACCENT);
	for (int d = -9; d <= 9; ++d) {
		int len = 14 - (abs(d) * 14) / 10;
		if (len > 0) display_drawHLine(rcx - 5, rcy + d, len);
	}
	display_setBackColor(UI_SURFACE);
	display_setFont(bigFont);
	display_setColor(UI_TEXT);
	display_print((char*)"Videos", 189, 114);
	display_setFont(smallFont);
	display_setColor(UI_TEXT_MUTED);
	display_print((char*)"Recorded Clips", 181, 144);

	ui_drawPill(12, 192, 142, 34, "< Back", uiPill_secondary);
	display_setBackColor(UI_BG_DARK);
	display_setColor(UI_TEXT_MUTED);
	display_print((char*)"SD Card Media", 184, 203);
}

/* Draw sleek Gallery viewer HUD pills (translucent in RAM on V2 HQ, clean solid on direct LCD) */
void displayGUI(int imgCount, char* infoText)
{
	const bool inBuf = display_writeToImage;

	auto drawHudAction = [&](int x, int y, int w, const char* label, bool accent = false) {
		if (inBuf) {
			display_blendRect(x, y, w, 22, UI_HUD_BG, 6);
			display_setBackColor(VGA_TRANSPARENT);
		} else {
			display_setColor(UI_HUD_BG);
			display_fillRoundRect(x, y, x + w - 1, y + 21);
			display_setBackColor(UI_HUD_BG);
		}
		display_setColor(accent ? UI_HUD_ACCENT : UI_HUD_BORDER);
		display_drawRect(x, y, x + w - 1, y + 21);
		display_setFont(smallFont);
		display_setColor(accent ? UI_HUD_ACCENT : UI_HUD_TEXT);
		int tx = x + (w - static_cast<int>(strlen(label)) * 8) / 2;
		display_print(const_cast<char*>(label), tx, y + 5);
	};

	drawHudAction(12, 10, 56, "Find");
	drawHudAction(240, 10, 68, "Delete");
	if (imgCount != 1) {
		drawHudAction(12, 109, 26, "<");
		drawHudAction(282, 109, 26, ">");
	}
	drawHudAction(12, 206, 76, "Convert");
	drawHudAction(228, 206, 80, "< Back", true);

	int iw = static_cast<int>(strlen(infoText)) * 8 + 12;
	int ix = (320 - iw) / 2;
	if (ix < 72) ix = 72;
	if (ix + iw > 236) iw = 236 - ix;
	if (iw > 8) {
		if (inBuf) {
			display_blendRect(ix, 10, iw, 22, UI_HUD_BG, 6);
			display_setBackColor(VGA_TRANSPARENT);
		} else {
			display_setColor(UI_HUD_BG);
			display_fillRect(ix, 10, ix + iw - 1, 31);
			display_setBackColor(UI_HUD_BG);
		}
		display_setColor(UI_HUD_BORDER);
		display_drawRect(ix, 10, ix + iw - 1, 31);
		display_setFont(smallFont);
		display_setColor(UI_HUD_TEXT);
		int tx = ix + (iw - static_cast<int>(strlen(infoText)) * 8) / 2;
		display_print(infoText, tx, 15);
	}
	changeTextColor();
}

static void drawPlayPill()
{
	int py = spotEnabled ? 66 : 104;
	if (display_writeToImage) {
		display_blendRect(108, py, 105, 33, UI_HUD_BG, 6);
		display_setBackColor(VGA_TRANSPARENT);
	} else {
		display_setColor(UI_HUD_BG);
		display_fillRoundRect(108, py, 212, py + 32);
		display_setBackColor(UI_HUD_BG);
	}
	display_setColor(UI_ACCENT);
	display_drawRoundRect(108, py, 212, py + 32);
	display_setColor(UI_HUD_TEXT);
	display_setFont(bigFont);
	display_print((char*)"Play", CENTER, py + 8);
	display_setFont(smallFont);
	changeTextColor();
}

/* Confirm and delete a recorded video folder and all of its frames. */
void deleteVideo(char* dirname)
{
	if (!ui_confirmDialog("DELETE VIDEO", "Delete this recorded video?",
		"This removes all .DAT / .BMP", "frames in this recording folder.", false, true)) {
		startAltClockline();
		sd.chdir("/");
		endAltClockline();
		return;
	}
	showFullMessage((char*)"Delete video..");
	startAltClockline();
	dirname[14] = '\0';
	sd.chdir("/");
	sd.chdir(dirname);
	uint16_t videoCounter = 0;
	char filename[] = "00000.DAT";
	while (true) {
		frameFilename(filename, videoCounter);
		if (!sd.exists(filename))
			break;
		sd.remove(filename);
		strcpy(&filename[5], ".BMP");
		if (sd.exists(filename)) sd.remove(filename);
		strcpy(&filename[5], ".JPG");
		if (sd.exists(filename)) sd.remove(filename);
		strcpy(&filename[5], ".DAT");
		videoCounter++;
	}
	sd.chdir("/");
	sd.rmdir(dirname);
	endAltClockline();
	showFullMessage((char*)"Video deleted");
	delay(1000);
}

/* Confirm and delete a thermal image and any companion .BMP/.JPG files. */
void deleteImage(char* filename)
{
	if (!ui_confirmDialog("DELETE IMAGE", "Delete this thermal image?",
		"This also removes any matching", ".BMP or .JPG companion file.", false, true)) {
		return;
	}
	showFullMessage((char*)"Delete image..");
	startAltClockline();
	sd.chdir("/");
	sd.remove(filename);
	strcpy(&filename[14], ".JPG");
	if (sd.exists(filename)) sd.remove(filename);
	strcpy(&filename[14], ".BMP");
	if (sd.exists(filename)) sd.remove(filename);
	endAltClockline();
	showFullMessage((char*)"Image deleted");
	delay(1000);
}

/* Confirm converting raw .DAT image/video data into 640x480 .BMP bitmaps. */
bool convertPrompt()
{
	return ui_confirmDialog("CONVERT TO BMP", "Convert raw thermal data?",
		"Creates 640x480 .BMP bitmap(s)", "alongside the original .DAT.", true, false);
}

/* Convert a raw image cleanly to BMP (re-renders without Gallery HUD overlay!) */
void convertImage(char* filename)
{
	if (filename[15] == 'B') {
		showFullMessage((char*)"Image is already converted");
		delay(500);
		return;
	}

	strcpy(&filename[14], ".BMP");
	startAltClockline();
	sd.chdir("/");
	bool exists = sd.exists(filename);
	endAltClockline();

	if (exists) {
		showFullMessage((char*)"Image is already converted");
		delay(500);
		strcpy(&filename[14], ".DAT");
		return;
	}

	if (!convertPrompt()) {
		strcpy(&filename[14], ".DAT");
		return;
	}

	showFullMessage((char*)"Converting image to BMP..");
	strcpy(&filename[14], ".DAT");
	loadRawData(filename);
	renderRawDataToBuffer();
	saveBuffer(filename);

	showFullMessage((char*)"Image converted");
	delay(1000);
	strcpy(&filename[14], ".DAT");
}

/* Convert a raw video to BMP frames */
void convertVideo(char* dirname)
{
	uint16_t frames = getVideoFrameNumber(dirname);
	char filename[] = "00000.BMP";

	startAltClockline();
	dirname[14] = '\0';
	sd.chdir("/");
	sd.chdir(dirname);
	frameFilename(filename, 0);
	bool exists = sd.exists(filename);
	endAltClockline();

	if (exists) {
		showFullMessage((char*)"Video is already converted");
		delay(500);
		return;
	}

	if (!convertPrompt())
		return;

	showFullMessage((char*)"Converting video to BMP..");
	delay(600);
	processVideoFrames(frames, dirname);
	videoSave = videoSave_disabled;
}

/* Loads an image from the SDCard and prints it on screen */
void openImage(char* filename, int imgCount)
{
	showFullMessage((char*)"Please wait, image is loading..");

	char nameStr[20] = {
		filename[6], filename[7], '.',
		filename[4], filename[5], '.',
		filename[2], filename[3], ' ',
		filename[8], filename[9], ':',
		filename[10], filename[11], ':',
		filename[12], filename[13], '\0'
	};

	const bool isHQ = (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL);
	if (filename[15] == 'D') {
		loadRawData(filename);
		renderRawDataToBuffer();
		if (isHQ) {
			display_writeToImage = true;
			displayGUI(imgCount, nameStr);
			display_writeToImage = false;
			displayBuffer();
		} else {
			displayBuffer();
			displayGUI(imgCount, nameStr);
		}
	} else if (filename[15] == 'B') {
		loadBMPImage(filename);
		displayGUI(imgCount, nameStr);
	} else {
		showFullMessage((char*)"Unsupported file type");
		delay(1000);
		return;
	}

	attachInterrupt(pin_touch_irq, loadTouchIRQ, FALLING);
	while (loadTouch == loadTouch_none) {
		checkSerial();
		delay(5);
	}
	detachInterrupt(pin_touch_irq);
}

uint16_t getVideoFrameNumber(char* dirname)
{
	uint16_t videoCounter = 0;
	char filename[] = "00000.DAT";
	startAltClockline();
	sd.chdir("/");
	sd.chdir(dirname);
	while (true) {
		frameFilename(filename, videoCounter);
		if (sd.exists(filename))
			videoCounter++;
		else
			break;
	}
	endAltClockline();
	return videoCounter;
}

void displayVideoFrame(int i, char* dirname)
{
	char filename[] = "00000.DAT";
	frameFilename(filename, i);
	loadRawData(filename, dirname);
	renderRawDataToBuffer();
}

/* Play a video from the internal storage (zero-flicker HUD on V2 HQ + serial polling) */
void playVideo(char* dirname, int imgCount)
{
	char buffer[16];
	int frameNumber = 0;
	uint16_t numberOfFrames = getVideoFrameNumber(dirname);
	if (numberOfFrames == 0) {
		showFullMessage((char*)"Empty video folder");
		delay(1000);
		loadTouch = loadTouch_exit;
		return;
	}
	const bool isHQ = (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL);

showFrame:
	displayVideoFrame(frameNumber, dirname);
	snprintf(buffer, sizeof(buffer), "%d / %u", frameNumber + 1, static_cast<unsigned>(numberOfFrames));
	if (isHQ) {
		display_writeToImage = true;
		displayGUI(imgCount, buffer);
		drawPlayPill();
		display_writeToImage = false;
		displayBuffer();
	} else {
		displayBuffer();
		displayGUI(imgCount, buffer);
		drawPlayPill();
	}

	do {
		while (!touch_touched()) {
			checkSerial();
			delay(5);
		}
		loadTouchIRQ();
	} while (loadTouch == loadTouch_none);

	ui_waitTouchRelease();
	if (loadTouch != loadTouch_middle)
		return;
	loadTouch = loadTouch_none;

	while (true) {
		for (; frameNumber < numberOfFrames; frameNumber++) {
			checkSerial();
			if (touch_touched())
				loadTouchIRQ();
			if (loadTouch == loadTouch_middle) {
				ui_waitTouchRelease();
				goto showFrame;
			}
			if (loadTouch != loadTouch_none)
				return;

			displayVideoFrame(frameNumber, dirname);
			snprintf(buffer, sizeof(buffer), "%d / %u", frameNumber + 1, static_cast<unsigned>(numberOfFrames));
			if (isHQ) {
				display_writeToImage = true;
				displayGUI(imgCount, buffer);
				display_writeToImage = false;
				displayBuffer();
			} else {
				displayBuffer();
				displayGUI(imgCount, buffer);
			}
		}
		frameNumber = 0;
	}
}

/* Date/Time Find picker (fixed - / + button mapping + modern 2026 stepper + checkSerial) */
int loadMenu(char* title, int* array, int length)
{
	ui_beginScreen(title, "FIND");
	buttons_deleteAllButtons();
	buttons_setTextFont(bigFont);
	buttons_addButton(12,  66,  72,  80, (char*)"-");
	buttons_addButton(236, 66,  72,  80, (char*)"+");
	buttons_addButton(12,  192, 142, 34, (char*)"", 0x0010); // 2: < Back
	buttons_addButton(166, 192, 142, 34, (char*)"", 0x0010); // 3: Choose
	buttons_drawButton(0);
	buttons_drawButton(1);
	buttons_setTextFont(smallFont);
	ui_drawPill(12,  192, 142, 34, "< Back", uiPill_secondary);
	ui_drawPill(166, 192, 142, 34, "Choose", uiPill_primary);

	int currentPos = 0;
	drawCenterElement(array[currentPos]);
	ui_waitTouchRelease();

	while (true)
	{
		checkSerial();
		if (touch_touched())
		{
			int pressed = buttons_checkButtons(true);
			// Minus (button 0) -> previous element
			if (pressed == 0) {
				currentPos = (currentPos > 0) ? (currentPos - 1) : (length - 1);
				drawCenterElement(array[currentPos]);
			}
			// Plus (button 1) -> next element
			else if (pressed == 1) {
				currentPos = (currentPos + 1 < length) ? (currentPos + 1) : 0;
				drawCenterElement(array[currentPos]);
			}
			// Back
			else if (pressed == 2) {
				return -1;
			}
			// Choose
			else if (pressed == 3) {
				return currentPos;
			}
		}
		delay(5);
	}
}
