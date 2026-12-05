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
* https://github.com/maxritter/diy-thermocam
*
*/

/*################################# INCLUDES ##################################*/

#include <Arduino.h>
#include <TimeLib.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <hardware.h>
#include <gui.h>
#include <sdcard.h>
#include <lepton.h>
#include <display.h>
#include <fonts.h>
#include <load.h>
#include <create.h>
#include <livemode.h>
#include <perf.h>
#include <save.h>

// Reusable 8 KB SD write buffer in RAM (replaces 38,400 single-byte SD writes!)
static uint8_t s_sdWriteBuf[8192];

/*######################### STATIC DATA DECLARATIONS ##########################*/

//160 x 120 bitmap header
static const char bmp_header_small[66] = {0x42, 0x4D, 0x00, 0x00, 0x00, 0x00, 0x00,
										  0x00, 0x00, 0x00, 0x42, 0x00, 0x00, 0x00, 0x28, 0x00, 0x00,
										  0x00, 0xA0, 0x00, 0x00, 0x00, 0x88, 0xFF, 0xFF, 0xFF, 0x01,
										  0x00, 0x10, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
										  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
										  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF8, 0x00,
										  0x00, 0xE0, 0x07, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00};

//640 x 480 bitmap header
static const char bmp_header_large[66] = {0x42, 0x4D, 0x36, 0x60, 0x09, 0x00, 0x00,
										  0x00, 0x00, 0x00, 0x42, 0x00, 0x00, 0x00, 0x28, 0x00, 0x00, 0x00,
										  0x80, 0x02, 0x00, 0x00, 0xE0, 0x01, 0x00, 0x00, 0x01, 0x00, 0x10,
										  0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0x60, 0x09, 0x00, 0xC4, 0x0E,
										  0x00, 0x00, 0xC4, 0x0E, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
										  0x00, 0x00, 0x00, 0x00, 0xF8, 0x00, 0x00, 0xE0, 0x07, 0x00, 0x00,
										  0x1F, 0x00, 0x00, 0x00};

/*######################## PUBLIC FUNCTION BODIES #############################*/

/* Creates a filename from the current time & date */
/* True if an image (.DAT/.BMP) or a video folder with this 14-character stem already exists */
static bool sdNameTaken(const char *stem)
{
	char path[24];
	snprintf(path, sizeof(path), "/%.14s", stem);
	if (sd.exists(path))
		return true;
	snprintf(path, sizeof(path), "/%.14s.DAT", stem);
	if (sd.exists(path))
		return true;
	snprintf(path, sizeof(path), "/%.14s.BMP", stem);
	return sd.exists(path);
}

void createSDName(char *filename, boolean folder)
{
	(void)folder;
	char stem[16];
	//Names have 1 s resolution: a second capture in the same second would replace the first,
	//so wait for the next second instead (keeps the YYYYMMDDhhmmss format the gallery parses)
	for (int attempt = 0; attempt < 3; attempt++)
	{
		//One time snapshot, so a rollover between fields cannot mix two different seconds
		time_t t = now();
		snprintf(stem, sizeof(stem), "%04d%02d%02d%02d%02d%02d",
		         year(t), month(t), day(t), hour(t), minute(t), second(t));
		if (!sdNameTaken(stem))
			break;
		uint32_t waitStart = millis();
		while ((now() == t) && ((millis() - waitStart) < 1100u))
			delay(5);
	}
	memcpy(filename, stem, 15);
}

/* Start the image save procedure */
void imgSaveStart()
{
	//Check if there is at least 1MB of space left
	if (getSDSpace() < 1000)
	{
		//Show message
		showFullMessage((char *)"The SD card is full");
		delay(1000);

		//Disable and return
		imgSave = imgSave_disabled;
		return;
	}

	//Build save filename from the current time & date
	createSDName(saveFilename);

	//Mark create: showImage() flushes clean bigBuffer, then draws SAVING card directly to LCD
	imgSave = imgSave_create;
}

/* Creates the filename for the video frames */
void frameFilename(char *filename, uint32_t count)
{
	filename[0] = '0' + count / 100000 % 10;
	filename[1] = '0' + count / 10000 % 10;
	filename[2] = '0' + count / 1000 % 10;
	filename[3] = '0' + count / 100 % 10;
	filename[4] = '0' + count / 10 % 10;
	filename[5] = '0' + count % 10;
}

/* Save video frame to image file */
void saveVideoFrame(char *filename)
{
	// Open the file for writing (truncate so a leftover file is replaced, not appended to)
	if (!sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC))
	{
		beginSD();
		if (!sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC))
		{
			showFullMessage((char *)"Error saving BMP!");
			delay(1000);
			return;
		}
	}

	//Write 160x120 BMP header + bulk buffered RGB565 pixels (with full SD write/close checks)
	bool ok = (sdFile.write((const uint8_t *)bmp_header_small, 66) == 66u);
	size_t off = 0;
	for (int i = 0; ok && i < 19200; i++)
	{
		uint16_t v = smallBuffer[i];
		s_sdWriteBuf[off++] = v & 0xFFu;
		s_sdWriteBuf[off++] = (v >> 8) & 0xFFu;
		if (off == sizeof(s_sdWriteBuf)) {
			if (sdFile.write(s_sdWriteBuf, off) != off) ok = false;
			off = 0;
		}
	}
	if (ok && off > 0 && sdFile.write(s_sdWriteBuf, off) != off) ok = false;
	if (!sdFile.close()) ok = false;
	if (ok) {
		sdNoteBytesWritten(66 + 38400);
	} else if (!serialMode) {
		showFullMessage((char *)"Error writing BMP!");
		delay(1000);
	}
}

/* Process video frames with a progress card that is drawn once and then only updated in place
   (bar growth + counter text), so the screen does not flicker while frames convert.
   doneBefore/totalAll give one combined progress when a recording spans several folders. */
void processVideoFrames(uint32_t framesCaptured, char *dirname, uint32_t doneBefore, uint32_t totalAll, bool lastFolder)
{
	char buffer[48];
	char filename[] = "000000.DAT";
	uint32_t framesConverted = 0;
	const uint32_t total = (totalAll >= doneBefore + framesCaptured) ? totalAll : (doneBefore + framesCaptured);
	static int s_barFillW = 0;
	uint32_t lastUpdateMs = 0;

	auto drawFolderLine = [&]() {
		display_setFont(smallFont);
		display_setBackColor(UI_SURFACE);
		display_setColor(UI_TEXT_MUTED);
		snprintf(buffer, sizeof(buffer), "     Folder: %.14s     ", dirname);
		display_print(buffer, CENTER, 84);
	};

	//Static card: drawn once per conversion, not per frame
	auto drawCard = [&]() {
		drawTitle((char *)"Video Conversion");
		display_setColor(UI_SURFACE);
		display_fillRoundRect(12, 46, 308, 196);
		display_setColor(UI_BORDER);
		display_drawRoundRect(12, 46, 308, 196);
		display_setFont(smallFont);
		display_setBackColor(UI_SURFACE);
		display_setColor(UI_TEXT);
		display_print((char *)"Converting .DAT -> .BMP frames", CENTER, 60);
		// Empty progress bar track (x=28..292)
		display_setColor(UI_ELEVATED);
		display_fillRoundRect(28, 114, 292, 134);
		display_setColor(UI_BORDER);
		display_drawRoundRect(28, 114, 292, 134);
		display_setColor(UI_TEXT_MUTED);
		display_print((char *)"Press top button to abort", CENTER, 174);
		s_barFillW = 0;
	};

	//In-place update: only the new part of the bar and a fixed-width, opaque counter line
	auto updateProgress = [&](uint32_t done, bool force) {
		uint32_t now = millis();
		if (!force && (now - lastUpdateMs) < 150u)
			return;
		lastUpdateMs = now;
		int fillW = static_cast<int>((total > 0) ? ((done * 260u) / total) : 0u);
		if (fillW > 260) fillW = 260;
		if (fillW > s_barFillW) {
			display_setColor(UI_ACCENT);
			display_fillRect(30 + s_barFillW, 116, 30 + fillW, 132);
			s_barFillW = fillW;
		}
		char line[28];
		snprintf(line, sizeof(line), "%lu / %lu frames",
			static_cast<unsigned long>(done), static_cast<unsigned long>(total));
		//Center in a constant 26-character field so a shorter number never leaves old digits behind
		const size_t kWidth = 26;
		size_t len = strlen(line);
		if (len > kWidth) len = kWidth;
		size_t left = (kWidth - len) / 2;
		memset(buffer, ' ', kWidth);
		memcpy(buffer + left, line, len);
		buffer[kWidth] = '\0';
		display_setFont(smallFont);
		display_setBackColor(UI_SURFACE);
		display_setColor(UI_ACCENT);
		display_print(buffer, CENTER, 148);
	};

	if (doneBefore == 0)
		drawCard();
	drawFolderLine();
	updateProgress(doneBefore, true);

	//Switch to processing mode
	videoSave = videoSave_processing;

	//Go through all the frames in the folder
	for (framesConverted = 0; framesConverted < framesCaptured; framesConverted++)
	{
		//Button pressed, exit
		if (videoSave != videoSave_processing)
			break;

		//Get filename
		frameFilename(filename, framesConverted);
		strcpy(&filename[6], ".DAT");

		//Load Raw data; never write a BMP of a stale frame when the .DAT is missing or broken
		if (!loadRawData(filename))
		{
			//loadRawData showed an error message: bring the card back
			drawCard();
			drawFolderLine();
			updateProgress(doneBefore + framesConverted + 1, true);
			continue;
		}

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
		displayInfos();

		//Save frame to image file
		strcpy(&filename[6], ".BMP");
		saveVideoFrame(filename);

		//Update the progress card in place (throttled)
		updateProgress(doneBefore + framesConverted + 1, false);
	}
	updateProgress(doneBefore + framesConverted, true);

	//All images converted!
	if (lastFolder || videoSave != videoSave_processing)
	{
		showFullMessage((char *)"Video converted");
		delay(1000);
	}
}

static bool openRawDataFile(bool isImage, char *name, uint32_t framesCaptured)
{
	if (isImage)
	{
		sd.chdir("/");
		strcpy(&name[14], ".DAT");
		if (sdFile.open(name, O_RDWR | O_CREAT | O_TRUNC))
			return true;
		beginSD();
		if (sdFile.open(name, O_RDWR | O_CREAT | O_TRUNC))
			return true;
		if (!serialMode) {
			showFullMessage((char *)"Error saving image!");
			delay(1000);
		}
		return false;
	}

	char fileName[] = "000000.DAT";
	frameFilename(fileName, framesCaptured);
	if (sdFile.open(fileName, O_RDWR | O_CREAT | O_TRUNC))
		return true;
	beginSD();
	sd.chdir(("/" + String(name)).c_str());
	if (sdFile.open(fileName, O_RDWR | O_CREAT | O_TRUNC))
		return true;
	if (!serialMode) {
		showFullMessage((char *)"Error saving frame!");
		delay(1000);
	}
	return false;
}

/* Saves raw data for an image or a video frame (8 KB bulk-buffered, 100% V1/V2/V3 .DAT compatible) */
void saveRawData(bool isImage, char *name, uint32_t framesCaptured)
{
	uint32_t t0 = micros();
	if (!openRawDataFile(isImage, name, framesCaptured))
		return;

	size_t off = 0;
	bool writeOk = true;
	auto flush_buf = [&]() {
		if (off > 0) {
			if (writeOk && sdFile.write(s_sdWriteBuf, off) != off) {
				writeOk = false;
			}
			off = 0;
		}
	};
	auto put_u8 = [&](uint8_t b) {
		if (off == sizeof(s_sdWriteBuf)) flush_buf();
		s_sdWriteBuf[off++] = b;
	};
	auto put_be16 = [&](uint16_t v) {
		if (off + 2 > sizeof(s_sdWriteBuf)) flush_buf();
		s_sdWriteBuf[off++] = static_cast<uint8_t>(v >> 8);
		s_sdWriteBuf[off++] = static_cast<uint8_t>(v & 0xFFu);
	};

	uint32_t totalBytes = 0;
	if (leptonVersion == leptonVersion_2_5_shutter)
	{
		for (int line = 0; line < 60; line++)
		{
			for (int column = 0; column < 80; column++)
			{
				put_be16(smallBuffer[(line * 2 * 160) + (column * 2)]);
			}
		}
		totalBytes = 9600u + 21u + 384u;
	}
	else
	{
		for (int i = 0; i < 19200; i++)
		{
			put_be16(smallBuffer[i]);
		}
		totalBytes = 38400u + 21u + 384u;
	}

	put_be16(minValue);
	put_be16(maxValue);

	uint8_t farray[4];
	floatToBytes(farray, spotTemp);
	for (int i = 0; i < 4; i++) put_u8(farray[i]);

	put_u8(colorScheme);
	put_u8(tempFormat);
	put_u8(spotEnabled);
	put_u8(colorbarEnabled);
	put_u8(minMaxPoints);

	floatToBytes(farray, -273.15f);
	for (int i = 0; i < 4; i++) put_u8(farray[i]);
	floatToBytes(farray, leptonCalSlope);
	for (int i = 0; i < 4; i++) put_u8(farray[i]);

	for (byte i = 0; i < 96; i++)
	{
		put_be16(tempPoints[i][0]);
		put_be16(tempPoints[i][1]);
	}

	flush_buf();
	if (!sdFile.close()) writeOk = false;
	if (writeOk) {
		sdNoteBytesWritten(totalBytes);
	} else {
		if (!isImage && videoSave == videoSave_recording) {
			videoSave = videoSave_processing;
		}
		if (!serialMode) {
			showFullMessage((char *)"Error writing SD card!");
			delay(1000);
		}
	}
	g_perf.sd_write_us = micros() - t0;
}

/* End the image save procedure */
void imgSaveEnd()
{
	//Save Bitmap image if activated. showImage() already swapped the double buffer, so the
	//clean frame that matches the .DAT (without HUD pills) is now bigBufferBack, not bigBuffer.
	if (convertEnabled)
		saveBuffer(saveFilename, bigBufferBack);

	//Update cached free space string without expensive full-FAT cluster walk
	uint32_t totalMB = getSDTotalKB() / 1024u;
	uint32_t freeMB = getSDFreeKB() / 1024u;
	if (totalMB != 0)
		sdInfo = String(freeMB) + "/" + String(totalMB) + " MB";

	//Disable image save marker & ensure Lepton capture stays armed
	imgSave = imgSave_disabled;
	disableSPIIRQ = false;
	lepton_startFrame();
}

/* Saves the content of the screen buffer to the sd card (8 KB buffered 640x480 BMP) */
void saveBuffer(char *filename, const unsigned short *frame)
{
	uint32_t t0 = micros();
	const uint16_t *src = frame ? frame : bigBuffer;
	sd.chdir("/");
	strcpy(&filename[14], ".BMP");
	if (!sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC))
	{
		beginSD();
		if (!sdFile.open(filename, O_RDWR | O_CREAT | O_TRUNC))
		{
			if (!serialMode) {
				showFullMessage((char *)"Error saving BMP!");
				delay(1000);
			}
			return;
		}
	}

	bool ok = (sdFile.write((const uint8_t *)bmp_header_large, 66) == 66u);

	// Pack 3 double-lines (3 * 2 * 1280 = 7680 B <= 8192 B) per bulk SD write!
	size_t off = 0;
	for (int16_t y = 239; ok && y >= 0; y--)
	{
		const uint16_t* row = &src[y * 320];
		uint8_t* lineBuf = &s_sdWriteBuf[off];
		for (uint16_t x = 0; x < 320; x++)
		{
			uint16_t pixel = row[x];
			uint8_t lo = pixel & 0xFFu;
			uint8_t hi = (pixel >> 8) & 0xFFu;
			lineBuf[x * 4]     = lo;
			lineBuf[x * 4 + 1] = hi;
			lineBuf[x * 4 + 2] = lo;
			lineBuf[x * 4 + 3] = hi;
		}
		// Duplicate row immediately in buffer for 2x vertical scale (640x480)
		memcpy(&s_sdWriteBuf[off + 1280], lineBuf, 1280);
		off += 2560;
		if (off >= 7680) {
			if (sdFile.write(s_sdWriteBuf, off) != off) ok = false;
			off = 0;
		}
	}
	if (ok && off > 0 && sdFile.write(s_sdWriteBuf, off) != off) ok = false;
	if (!sdFile.close()) ok = false;
	if (ok) {
		sdNoteBytesWritten(614466u);
	} else if (!serialMode) {
		showFullMessage((char *)"Error writing BMP!");
		delay(1000);
	}
	g_perf.sd_write_us += (micros() - t0);
}
