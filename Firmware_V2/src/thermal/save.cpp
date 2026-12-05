/*
*
* SAVE - Save images and videos to the internal storage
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
#include <globalvariables.h>
#include <TimeLib.h>
#include <hardware.h>
#include <gui.h>
#include <sd.h>
#include <display.h>
#include <fonts.h>
#include <load.h>
#include <create.h>
#include <livemode.h>
#include <camera.h>
#include <touchscreen.h>
#include <connection.h>
#include <v2_core.h>
#include <save.h>

/*######################### STATIC DATA DECLARATIONS ##########################*/

//160 x 120 bitmap header
static const char bmp_header_small[66] = { 0x42, 0x4D, 0x00, 0x00, 0x00, 0x00, 0x00,
0x00, 0x00, 0x00, 0x42, 0x00, 0x00, 0x00, 0x28, 0x00, 0x00,
0x00, 0xA0, 0x00, 0x00, 0x00, 0x88, 0xFF, 0xFF, 0xFF, 0x01,
0x00, 0x10, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF8, 0x00,
0x00, 0xE0, 0x07, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00 };

//320 x 240 bitmap header
static const char bmp_header_middle[66] = { 0x42, 0x4D, 0x36, 0x58, 0x02, 0x00, 0x00,
0x00, 0x00, 0x00, 0x42, 0x00, 0x00, 0x00, 0x28, 0x00, 0x00,
0x00, 0x40, 0x01, 0x00, 0x00, 0xF0, 0x00, 0x00, 0x00, 0x01,
0x00, 0x10, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x58, 0x02,
0x00, 0xC4, 0x0E, 0x00, 0x00, 0xC4, 0x0E, 0x00, 0x00, 0x00,
0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF8, 0x00,
0x00, 0xE0, 0x07, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00 };

//640 x 480 bitmap header
static const char bmp_header_large[66] = { 0x42, 0x4D, 0x36, 0x60, 0x09, 0x00, 0x00,
0x00, 0x00, 0x00, 0x42, 0x00, 0x00, 0x00, 0x28, 0x00, 0x00, 0x00,
0x80, 0x02, 0x00, 0x00, 0xE0, 0x01, 0x00, 0x00, 0x01, 0x00, 0x10,
0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x60, 0x09, 0x00, 0xC4, 0x0E,
0x00, 0x00, 0xC4, 0x0E, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
0x00, 0x00, 0x00, 0x00, 0xF8, 0x00, 0x00, 0xE0, 0x07, 0x00, 0x00,
0x1F, 0x00, 0x00, 0x00 };

/*######################## PUBLIC FUNCTION BODIES #############################*/

/* Creates a filename from the current time & date */
void createSDName(char* filename, boolean folder) {
	char tmp[15];
	snprintf(tmp, sizeof(tmp), "%04d%02d%02d%02d%02d%02d",
		year(), month(), day(), hour(), minute(), second());
	memcpy(filename, tmp, 14);
	if (folder)
		filename[14] = '\0';
}

/* Creates a bmp file for the thermal image */
bool createBMPFile(char* filename) {
	//File extension and open (O_TRUNC avoids appending corrupt data on same-second overwrite)
	strcpy(&filename[14], ".BMP");
	if (!sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC))
		return false;
	//Write the BMP header
	return sdFile.write((const uint8_t*)bmp_header_large, 66) == 66;
}

/* Creates a JPEG file for the visual image */
void createJPEGFile(char* dirname) {
	//Go into the video folder and add extension
	if (dirname != NULL)
	{
		sd.chdir(dirname);
		strcpy(&saveFilename[5], ".JPG");
	}
	else
		strcpy(&saveFilename[14], ".JPG");
	//Create the file (truncate: a second save within the same second must replace, not append)
	sdFile.open(saveFilename, O_RDWR | O_CREAT | O_TRUNC);
}

/* Creates a folder for the video capture */
void createVideoFolder(char* dirname) {
	//Start alternative clock line
	startAltClockline();

	//Build the dir from the current time & date
	createSDName(dirname, true);

	//Create folder
	sd.mkdir(dirname);

	//Go into that folder
	sd.chdir(dirname);

	//End alternative clock line
	endAltClockline();
}

/* Start the image save procedure */
void imgSaveStart() {
	//ThermocamV4 or DIY-Thermocam V2 - check SD card (touch to cancel, keeps USB responsive)
	if (!checkSDCard()) {
		showModalCard("NO SD CARD", "Insert a microSD card to save.", "", "Touch screen to cancel");
		ui_waitTouchRelease();
		while (!checkSDCard()) {
			checkSerial();
			if (touch_touched()) {
				ui_waitTouchRelease();
				imgSave = imgSave_disabled;
				displayBuffer();
				return;
			}
			delay(20);
		}
		displayBuffer();
	}

	//Check if there is at least 1MB of space left
	if (getSDSpace() < 1000) {
		//Show message
		showFullMessage((char*) "The SD card is full");
		delay(1000);

		//Disable and return
		imgSave = imgSave_disabled;
		return;
	}

	//Build save filename from the current time & date
	createSDName(saveFilename);

	//Set text color
	changeTextColor();
	//Set background transparent
	display_setBackColor(VGA_TRANSPARENT);
	//Display to screen in big font
	display_setFont(bigFont);

	//Capture visual image if enabled and saving
	if (visualEnabled && (displayMode == displayMode_thermal) && (checkDiagnostic(diag_camera)))
	{
		//Show hold steady message
		if (spotEnabled)
			display_print((char*) "HOLD STEADY", CENTER, 70);
		else
			display_print((char*) "HOLD STEADY", CENTER, 90);

		//Wait a second
		delay(1000);

		//Capture visual frame
		camera_capture();

		//Show save message
		if (spotEnabled)
			display_print((char*) "SAVING", CENTER, 170);
		else
			display_print((char*) "SAVING", CENTER, 130);

		//Save visual image in full-res
		camera_get(camera_save);
	}

	//Show save message
	else {
		if (spotEnabled)
			display_print((char*) "SAVING", CENTER, 70);
		else
			display_print((char*) "SAVING", CENTER, 110);
	}

	//Set marker to create image
	imgSave = imgSave_create;
	//Switch back to small font
	display_setFont(smallFont);
}

/* Creates the filename for the video frames */
void frameFilename(char* filename, uint16_t count) {
	filename[0] = '0' + count / 10000 % 10;
	filename[1] = '0' + count / 1000 % 10;
	filename[2] = '0' + count / 100 % 10;
	filename[3] = '0' + count / 10 % 10;
	filename[4] = '0' + count % 10;
}

/* Save video frame to image file (bulk sector-buffered 160x120 BMP) */
void saveVideoFrame(char* filename, char* dirname) {
	//Begin SD Transmission
	startAltClockline();

	//Switch to video folder
	sd.chdir(dirname);
	// Open the file for writing
	if (!sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC)) {
		endAltClockline();
		return;
	}

	//Write 160x120 BMP header
	bool ok = (sdFile.write((const uint8_t*)bmp_header_small, 66) == 66);

	//Write 160x120 RGB565 data in 640-byte chunks (2 rows per bulk write)
	uint8_t rowBuf[640];
	size_t off = 0;
	for (int i = 0; ok && i < 19200; i++) {
		uint16_t v = smallBuffer[i];
		rowBuf[off++] = static_cast<uint8_t>(v & 0x00FFu);
		rowBuf[off++] = static_cast<uint8_t>((v & 0xFF00u) >> 8);
		if (off == sizeof(rowBuf)) {
			if (sdFile.write(rowBuf, off) != off) ok = false;
			off = 0;
		}
	}
	if (ok && off > 0 && sdFile.write(rowBuf, off) != off) ok = false;

	//Close the file
	sdFile.close();
	//Switch Clock back to Standard
	endAltClockline();
}

/* Process video frames with modern 2026 themed progress card */
void processVideoFrames(int framesCaptured, char* dirname) {
	char buffer[40];
	char filename[] = "00000.DAT";
	int framesConverted = 0;

	auto drawProgress = [&](int done) {
		display_setColor(UI_SURFACE);
		display_fillRoundRect(12, 46, 308, 196);
		display_setColor(UI_BORDER);
		display_drawRoundRect(12, 46, 308, 196);
		display_setFont(smallFont);
		display_setBackColor(UI_SURFACE);
		display_setColor(UI_TEXT);
		display_print((char*)"Converting .DAT -> .BMP frames", CENTER, 60);
		display_setColor(UI_TEXT_MUTED);
		snprintf(buffer, sizeof(buffer), "Folder: %s", dirname);
		display_print(buffer, CENTER, 84);

		// Progress bar (x=28..292, w=264)
		display_setColor(UI_ELEVATED);
		display_fillRoundRect(28, 114, 292, 134);
		display_setColor(UI_BORDER);
		display_drawRoundRect(28, 114, 292, 134);
		if (framesCaptured > 0 && done > 0) {
			uint32_t fillW = (static_cast<uint32_t>(done) * 260u) / static_cast<uint32_t>(framesCaptured);
			if (fillW > 260u) fillW = 260u;
			if (fillW > 4u) {
				display_setColor(UI_ACCENT);
				display_fillRoundRect(30, 116, 30 + static_cast<int>(fillW), 132);
			}
		}

		display_setColor(UI_ACCENT);
		snprintf(buffer, sizeof(buffer), "%d / %d frames", done, framesCaptured);
		display_print(buffer, CENTER, 148);
		display_setColor(UI_TEXT_MUTED);
		display_print((char*)"Press top button to abort", CENTER, 174);
	};

	drawTitle((char*)"VIDEO CONVERSION");
	drawProgress(0);

	//Switch to processing mode
	videoSave = videoSave_processing;

	//Go through all the frames in the folder
	for (framesConverted = 0; framesConverted < framesCaptured; framesConverted++) {
		//Button pressed, exit
		if (videoSave != videoSave_processing)
			break;

		//Get filename
		frameFilename(filename, framesConverted);
		strcpy(&filename[5], ".DAT");

		//Load Raw data
		loadRawData(filename, dirname);

		//Apply low-pass filter
		if (filterType == filterType_box)
			boxFilter();
		else if (filterType == filterType_gaussian)
			gaussianFilter();

		//Find min / max position
		if (minMaxPoints != minMaxPoints_disabled)
			refreshMinMax();

		//Convert lepton data to RGB565 colors
		convertColors(true);

		//Display additional information
		bool hqRes_old = hqRes;
		hqRes = false;
		displayInfos();
		hqRes = hqRes_old;

		//Save frame to image file
		strcpy(&filename[5], ".BMP");
		saveVideoFrame(filename, dirname);

		//Update themed progress card
		drawProgress(framesConverted + 1);
	}

	//All images converted!
	showFullMessage((char*) "Video converted");
	delay(1000);
}

/* Saves raw data for an image or a video frame (bulk-buffered, 100% V1/V2/V3/V4 .DAT compatible) */
void saveRawData(bool isImage, char* name, uint16_t framesCaptured) {
	//Start SD
	startAltClockline();

	bool opened = false;
	//Create filename for image
	if (isImage) {
		sd.chdir("/");
		strcpy(&name[14], ".DAT");
		opened = sdFile.open(name, O_RDWR | O_CREAT | O_TRUNC);
	}
	//Create filename for video frame
	else {
		char filename[] = "00000.DAT";
		frameFilename(filename, framesCaptured);
		sd.chdir(name);
		opened = sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC);
	}

	if (!opened) {
		endAltClockline();
		if (!isImage && videoSave == videoSave_recording)
			videoSave = videoSave_processing;
		if (!serialMode) {
			showFullMessage((char*)"Error saving .DAT!");
			delay(1000);
		}
		return;
	}

	// 1024-byte (2-sector) stack write buffer: reduces 38,805 single-byte writes to 38 bulk writes!
	uint8_t ioBuf[1024];
	size_t off = 0;
	bool writeOk = true;
	auto flushBuf = [&]() {
		if (off > 0) {
			if (writeOk && sdFile.write(ioBuf, off) != off)
				writeOk = false;
			off = 0;
		}
	};
	auto putU8 = [&](uint8_t b) {
		if (off == sizeof(ioBuf)) flushBuf();
		ioBuf[off++] = b;
	};
	auto putBE16 = [&](uint16_t v) {
		if (off + 2 > sizeof(ioBuf)) flushBuf();
		ioBuf[off++] = static_cast<uint8_t>(v >> 8);
		ioBuf[off++] = static_cast<uint8_t>(v & 0xFFu);
	};

	//For the Lepton2 sensor, write 4800 raw values
	if ((leptonVersion != leptonVersion_3_0_shutter) && (leptonVersion != leptonVersion_3_5_shutter)) {
		for (int line = 0; writeOk && line < 60; line++) {
			const uint16_t* row = &smallBuffer[line * 2 * 160];
			for (int column = 0; column < 80; column++) {
				putBE16(row[column * 2]);
			}
		}
	}
	//For the Lepton3 sensor, write 19200 raw values
	else {
		for (int i = 0; writeOk && i < 19200; i += 512) {
			size_t chunk = (19200 - i >= 512) ? 512u : static_cast<size_t>(19200 - i);
			flushBuf();
			v2_core::pack_be16_row(&smallBuffer[i], ioBuf, chunk);
			if (sdFile.write(ioBuf, chunk * 2u) != (chunk * 2u))
				writeOk = false;
		}
	}

	//Write min and max
	putBE16(minValue);
	putBE16(maxValue);

	//Write the object temp
	uint8_t farray[4];
	floatToBytes(farray, spotTemp);
	for (int i = 0; i < 4; i++) putU8(farray[i]);

	//Write the color scheme, temp format, spot, colorbar, minMaxPoints
	putU8(colorScheme);
	putU8(tempFormat);
	putU8(spotEnabled);
	putU8((calStatus == cal_warmup) ? 0u : static_cast<uint8_t>(colorbarEnabled));
	putU8(minMaxPoints);

	//Write calibration offset and slope
	floatToBytes(farray, (float)calOffset);
	for (int i = 0; i < 4; i++) putU8(farray[i]);
	floatToBytes(farray, (float)calSlope);
	for (int i = 0; i < 4; i++) putU8(farray[i]);

	//Write temperature points
	for (byte i = 0; i < 96; i++) {
		putBE16(tempPoints[i][0]);
		putBE16(tempPoints[i][1]);
	}

	flushBuf();
	if (!sdFile.close()) writeOk = false;
	//Switch Clock back to Standard
	endAltClockline();

	if (!writeOk) {
		if (!isImage && videoSave == videoSave_recording)
			videoSave = videoSave_processing;
		if (!serialMode) {
			showFullMessage((char*)"Error writing SD card!");
			delay(1000);
		}
	}
}

/* End the image save procedure */
void imgSaveEnd() {
	//Save Bitmap image if activated or in visual / combined mode
	if (convertEnabled || (displayMode == displayMode_visual) || (displayMode == displayMode_combined))
		saveBuffer(saveFilename);

	//Refresh free space
	refreshFreeSpace();

	//Disable image save marker
	imgSave = imgSave_disabled;
}

/* Saves the content of the screen buffer to the sd card (bulk-buffered 640x480 BMP) */
void saveBuffer(char* filename) {
	//Switch to alternative clockline
	startAltClockline();
	sd.chdir("/");

	//Create file
	if (!createBMPFile(filename)) {
		endAltClockline();
		if (!serialMode) {
			showFullMessage((char*)"Error saving BMP!");
			delay(1000);
		}
		return;
	}

	// Single 1280-byte row buffer (640 RGB565 pixels = 1 BMP scanline):
	// Reduces V1 BMP save from 614,400 single-byte writes to 480 bulk writes!
	uint8_t rowBuf[1280];
	bool ok = true;

	//Use 320x240 bigBuffer only on Teensy 3.6 when hqRes is active and bigBuffer is allocated
	if ((teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != NULL)) {
		for (int16_t y = 239; ok && y >= 0; y--) {
			v2_core::bmp_expand_row_320_to_640(&bigBuffer[y * 320], rowBuf);
			if (sdFile.write(rowBuf, 1280) != 1280) ok = false;
			if (ok && sdFile.write(rowBuf, 1280) != 1280) ok = false;
		}
	}
	//Teensy 3.1/3.2 (or Teensy 3.6 with hqRes disabled) - expand 160x120 smallBuffer to 640x480
	else {
		for (int16_t y = 119; ok && y >= 0; y--) {
			v2_core::bmp_expand_row_160_to_640(&smallBuffer[y * 160], rowBuf);
			for (uint8_t dup = 0; ok && dup < 4; dup++) {
				if (sdFile.write(rowBuf, 1280) != 1280) ok = false;
			}
		}
	}

	//Close file
	if (!sdFile.close()) ok = false;

	//End SD Transmission
	endAltClockline();

	if (!ok && !serialMode) {
		showFullMessage((char*)"Error writing BMP!");
		delay(1000);
	}
}
