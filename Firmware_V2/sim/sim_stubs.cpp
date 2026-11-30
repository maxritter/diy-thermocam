#include <Arduino.h>
#include <EEPROM.h>
#include <TimeLib.h>
#include <Metro.h>
#include <Bounce.h>
#include <SdFat.h>
#include <ADC.h>
#include <deque>
#include <cmath>
#include <globaldefines.h>
#include <globalvariables.h>
#include <colorschemes.h>
#include <v2_core.h>
#include <display.h>
#include <gui.h>
#include <touchscreen.h>
#include <thermal.h>
#include <create.h>
#include <calibration.h>
#include <hardware.h>
#include <battery.h>
#include <lepton.h>
#include <camera.h>
#include <sd.h>
#include <save.h>
#include <load.h>
#include <massstorage.h>
#include <connection.h>
#include <tc_proto_v2.h>
#include "sim_harness.h"

// Global state definitions matching globalvariables.cpp
static uint16_t s_bigBuf[320 * 240];
static uint16_t s_smallBuf[160 * 120];
unsigned short* bigBuffer = s_bigBuf;
unsigned short* smallBuffer = s_smallBuf;

Metro screenOff(0);
boolean screenPressed = false;
byte screenOffTime = screenOffTime_disabled;
Bounce buttonDebouncer(pin_button, 200);
Bounce touchDebouncer(pin_touch_irq, 200);
SdFat sd;
SdFile sdFile;
SimEEPROM EEPROM;
String sdInfo = "14820/15192 MB";
char saveFilename[20] = "20261130101500.DAT";
ADC* batMeasure = nullptr;
int8_t batPercentage = 85;
uint16_t batMillivolts = 4060;
bool usbPowerConnected = false;
long batTimer = 0;
int8_t batComp = 0;
bool convertEnabled = false;
bool visualEnabled = false;
bool autoMode = true;
bool limitsLocked = false;
bool rotationVert = false;
bool rotationHorizont = false;
bool batteryEnabled = true;
bool timeEnabled = true;
bool dateEnabled = true;
bool spotEnabled = true;
bool colorbarEnabled = true;
bool storageEnabled = true;
byte filterType = filterType_gaussian;
byte minMaxPoints = minMaxPoints_both;
bool tempFormat = tempFormat_celcius;
byte textColor = textColor_white;
bool laserEnabled = false;
byte displayMode = displayMode_thermal;
bool hqRes = true;
bool gainMode = lepton_3_5_gain_high;
byte leptonVersion = leptonVersion_3_5_shutter;
byte leptonShutter = leptonShutter_autoRAD;
char leptonPartNum[32] = "05-070850";
float leptonFpaTempC = 31.4f;
uint32_t vospiResyncCount = 0;
uint32_t vospiCrcErrorCount = 0;
uint16_t liveFpsX100 = 875;
uint32_t liveLoopUs = 24000;
byte minMaxPresetCache = minMax_temporary;
boolean mlx90614Version = mlx90614Version_new;
byte teensyVersion = teensyVersion_new;
byte diagnostic = diag_ok;
byte colorScheme = colorScheme_ironblack;
const byte* colorMap = colorMap_ironblack;
uint16_t colorMap565[256];
int16_t colorElements = 256;
float calOffset = -273.15f;
float calSlope = 0.01f;
byte calStatus = cal_standard;
float calComp = 0.0f;
long calTimer = 0;
uint16_t maxValue = 32815;
uint16_t minValue = 29415;
float spotTemp = 34.25f;
float ambTemp = 23.5f;
uint16_t minTempPos = 24 * 160 + 28;
uint16_t minTempVal = 29415;
uint16_t maxTempPos = 54 * 160 + 96;
uint16_t maxTempVal = 32815;
byte hotColdMode = hotColdMode_disabled;
int16_t hotColdLevel = 45;
byte hotColdColor = hotColdColor_red;
uint16_t tempPoints[96][2] = {};
float adjCombAlpha = 0.5f;
float adjCombFactor = 1.0f;
byte adjCombLeft = 0, adjCombRight = 0, adjCombUp = 0, adjCombDown = 0;
volatile byte imgSave = imgSave_disabled;
volatile byte videoSave = videoSave_disabled;
volatile byte showMenu = showMenu_disabled;
volatile bool longTouch = false;
volatile bool serialMode = false;
volatile byte loadTouch = loadTouch_none;
volatile bool touchIrqFlag = false;
volatile bool buttonIrqFlag = false;
volatile uint32_t touchLockoutUntilMs = 0;

volatile bool touch_capacitive = true;

namespace {
uint32_t s_nowMs = 1000;
std::deque<SimTouchEvent> s_touches;
TS_Point s_lastPt(160, 120, 0);
bool s_serialTriggerOnce = false;
int s_serialPolls = 0;
int s_bootloaderEnters = 0;
tc_v2::RadParams s_radParams = {7782, 29515, 8192, 29515, 8192, 29515, 0, 29515, 0x03};
} // namespace

uint32_t millis() { return s_nowMs; }
uint32_t micros() { return s_nowMs * 1000u; }
void delay(uint32_t ms) { s_nowMs += ms; }
void delayMicroseconds(uint32_t) {}
int digitalRead(int) { return HIGH; }
void digitalWrite(int, int) {}
int analogRead(int) { return 0; }
void pinMode(int, int) {}
void noInterrupts() {}
void interrupts() {}
void attachInterrupt(int, void (*)(), int) {}
void detachInterrupt(int) {}
void yield() {}

// Touch queue
volatile bool touch_touched() {
	if (s_touches.empty()) return false;
	SimTouchEvent ev = s_touches.front();
	s_touches.pop_front();
	if (ev.pressed) s_lastPt = TS_Point(ev.x, ev.y, 1);
	return ev.pressed;
}
TS_Point touch_getPoint() { return s_lastPt; }
void touch_setRotation(bool) {}

// SdFat shim methods
bool FsFile::open(const char*, int) { return false; }
bool FsFile::openNext(FsFile*, int) { return false; }
void FsFile::close() { open_ = false; }
int FsFile::read() { return -1; }
size_t FsFile::getName(char* buf, size_t len) const { if (buf && len) buf[0] = '\0'; return 0; }
bool SdFs::chdir(const char*) { return true; }
bool SdFs::mkdir(const char*) { return true; }
bool SdFs::exists(const char*) { return false; }
bool SdFs::remove(const char*) { return true; }
bool SdFs::rmdir(const char*) { return true; }

// Hardware/Thermal stubs for GUI simulator
bool checkDiagnostic(byte device) { return (diagnostic >> device) & 1; }
void setDiagnostic(byte device) { diagnostic &= ~(1 << device); }
void floatToBytes(uint8_t* farray, float val) { memcpy(farray, &val, 4); }
float bytesToFloat(uint8_t* farray) { float v = 0; memcpy(&v, farray, 4); return v; }
void startAltClockline(boolean) {}
void endAltClockline() {}
void enterBootloaderMode() { s_bootloaderEnters++; }
boolean checkSDCard() { return true; }
void readAdjustCombined() {}
void readTempLimits() {}
void initScreenOffTimer() {}
void setDisplayRotation() {}
void disableScreenLight() {}
void enableScreenLight() {}
bool checkScreenLight() { return true; }
void toggleLaser(bool) { laserEnabled = !laserEnabled; }
void toggleDisplay() {}
bool screenOffCheck() { return false; }
void displayBuffer() {
	if ((teensyVersion == teensyVersion_new) && hqRes && bigBuffer)
		display_writeScreen(bigBuffer, 0);
	else
		display_writeScreen(smallBuffer, 1);
}
void checkBattery(bool, bool) {}
bool checkSerial() {
	s_serialPolls++;
	if (s_serialTriggerOnce) { s_serialTriggerOnce = false; return true; }
	return false;
}
void checkForUpdater() {}
bool lepton_ffc(bool, bool) { return false; }
void lepton_ffcMode(bool) {}
bool lepton_isRadiometric() { return leptonVersion == leptonVersion_2_5_shutter || leptonVersion == leptonVersion_3_5_shutter; }
float lepton_getFpaTempC() { return leptonFpaTempC; }
void lepton_3_5_set_high_gain() { gainMode = lepton_3_5_gain_high; calSlope = 0.01f; }
void lepton_3_5_set_low_gain() { gainMode = lepton_3_5_gain_low; calSlope = 0.1f; }
bool lepton_getRadParams(tc_v2::RadParams& out) { out = s_radParams; return true; }
bool lepton_setRadParams(const tc_v2::RadParams& in) { s_radParams = in; return true; }
void camera_setDisplayRes() {}
void camera_setSaveRes() {}
void camera_capture() {}
void camera_get(byte, char*) {}
bool calibration() { return false; }
void checkWarmup() {}
float calFunction(uint16_t rawValue) {
	float tc = v2_core::raw_to_celsius(rawValue, lepton_isRadiometric(), ambTemp, calSlope, calComp);
	return tempFormat ? v2_core::celsius_to_fahrenheit(tc) : tc;
}
uint16_t tempToRaw(float temp) {
	float tc = tempFormat ? v2_core::fahrenheit_to_celsius(temp) : temp;
	return v2_core::celsius_to_raw(tc, lepton_isRadiometric(), ambTemp, calSlope, calComp);
}
void massStorage() {}
uint32_t getSDSpace() { return 14820u * 1024u; }
void refreshFreeSpace() {}
void formatCard() {}
void saveBuffer(char*) {}
void processVideoFrames(int, char*) {}
void createVideoFolder(char* d) { strcpy(d, "20261130101500"); }
void frameFilename(char* f, uint16_t c) { snprintf(f, 6, "%05u", static_cast<unsigned>(c)); }
void loadFiles() {}
void loadRawData(char*, char*) {}
void renderRawDataToBuffer() {}
void loadBMPImage(char*) {}
void loadTouchIRQ() {}
void clearTempPoints() { memset(tempPoints, 0, sizeof(tempPoints)); }
void tempPointFunction(bool) {}
void createThermalImg(bool) {}
void createThermalImgVideo(bool, char*, uint16_t) {}
void createVisCombImg() {}
void showTemperatures() {}
void calculatePointPos(int16_t* xpos, int16_t* ypos, uint16_t pixelIndex) {
	*xpos = (pixelIndex % 160) * 2;
	*ypos = (pixelIndex / 160) * 2;
	if (*ypos > 238) *ypos = 228;
	if (*xpos > 318) *xpos = 318;
}
void getHotColdColors(byte* r, byte* g, byte* b) {
	if (hotColdColor == hotColdColor_red) { *r = 255; *g = 0; *b = 0; }
	else if (hotColdColor == hotColdColor_blue) { *r = 0; *g = 0; *b = 255; }
	else { *r = 255; *g = 255; *b = 255; }
}

void selectColorScheme() {
	switch (colorScheme) {
	case colorScheme_arctic: colorMap = colorMap_arctic; colorElements = 240; break;
	case colorScheme_blackHot: colorMap = colorMap_blackHot; colorElements = 224; break;
	case colorScheme_blueRed: colorMap = colorMap_blueRed; colorElements = 192; break;
	case colorScheme_coldest: colorMap = colorMap_coldest; colorElements = 224; break;
	case colorScheme_contrast: colorMap = colorMap_contrast; colorElements = 224; break;
	case colorScheme_doubleRainbow: colorMap = colorMap_doubleRainbow; colorElements = 256; break;
	case colorScheme_grayRed: colorMap = colorMap_grayRed; colorElements = 224; break;
	case colorScheme_glowBow: colorMap = colorMap_glowBow; colorElements = 224; break;
	case colorScheme_grayscale: colorMap = colorMap_grayscale; colorElements = 256; break;
	case colorScheme_hottest: colorMap = colorMap_hottest; colorElements = 224; break;
	case colorScheme_ironblack: colorMap = colorMap_ironblack; colorElements = 256; break;
	case colorScheme_lava: colorMap = colorMap_lava; colorElements = 240; break;
	case colorScheme_medical: colorMap = colorMap_medical; colorElements = 224; break;
	case colorScheme_rainbow: colorMap = colorMap_rainbow; colorElements = 256; break;
	case colorScheme_wheel1: colorMap = colorMap_wheel1; colorElements = 256; break;
	case colorScheme_wheel2: colorMap = colorMap_wheel2; colorElements = 256; break;
	case colorScheme_wheel3: colorMap = colorMap_wheel3; colorElements = 256; break;
	case colorScheme_whiteHot: colorMap = colorMap_whiteHot; colorElements = 224; break;
	default: colorMap = colorMap_yellow; colorElements = 224; break;
	}
	v2_core::build_rgb565_lut(colorMap, colorElements, colorMap565);
}

void changeColorScheme(byte* pos) {
	colorScheme = *pos;
	selectColorScheme();
	EEPROM.write(eeprom_colorScheme, colorScheme);
}

void changeDisplayOptions(byte* pos) {
	switch (*pos) {
	case 0: batteryEnabled = !batteryEnabled; break;
	case 1: timeEnabled = !timeEnabled; break;
	case 2: dateEnabled = !dateEnabled; break;
	case 3: spotEnabled = !spotEnabled; break;
	case 4: colorbarEnabled = !colorbarEnabled; break;
	case 5: storageEnabled = !storageEnabled; break;
	case 6: filterType = (filterType + 1) % 3; break;
	case 7: textColor = (textColor + 1) % 5; break;
	case 8: minMaxPoints = (minMaxPoints + 1) % 4; break;
	}
}

void showColorBar() {
	char buffer[12];
	const bool isHQ = (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != nullptr);
	byte height = isHQ ? (240 - ((240 - (colorElements / 2)) / 2)) : (120 - ((120 - (colorElements / 4)) / 2));
	int barRows = isHQ ? (colorElements / 2) : (colorElements / 4);
	int yTop = isHQ ? (static_cast<int>(height) - barRows + 1) : ((static_cast<int>(height) - barRows + 1) * 2);
	int yBot = isHQ ? static_cast<int>(height) : (static_cast<int>(height) * 2);

	display_setColor(15, 23, 42);
	display_drawHLine(297, yTop - 1, 19);
	display_drawHLine(297, yBot + 1, 19);
	display_drawVLine(297, yTop, yBot - yTop + 1);
	display_drawVLine(315, yTop, yBot - yTop + 1);

	byte fac = isHQ ? 2 : 4;
	byte count = 0;
	for (int i = 0; i < (colorElements - 1); ++i) {
		if ((i % fac) == 0) {
			display_setColor(colorMap[i * 3], colorMap[i * 3 + 1], colorMap[i * 3 + 2]);
			int rowY = isHQ ? (height - count) : ((height - count) * 2);
			display_drawHLine(298, rowY, 17);
			count++;
		}
	}
	display_blendRect(262, yTop - 6, 33, (yBot - yTop) + 14, UI_HUD_BG, 4);
	changeTextColor();
	float mn = calFunction(minValue), mx = calFunction(maxValue), step = (mx - mn) / 3.0f;
	int charW = 8;
	int sf = isHQ ? 1 : 2;
	auto printLbl = [&](float val, int y) {
		v2_core::format_temp_int(buffer, sizeof(buffer), val);
		int x = 294 - static_cast<int>(strlen(buffer)) * charW;
		if (x < 0) x = 0;
		display_print(buffer, x, y);
	};
	printLbl(mn, (height * sf) - 5);
	for (int i = 2; i >= 1; --i) printLbl(mn + i * step, (height * sf) - 5 - i * (colorElements / 6));
	printLbl(mx, (height * sf) - 5 - 3 * (colorElements / 6));
}

namespace sim {

void reset_state() {
	s_nowMs = 1000;
	s_touches.clear();
	s_serialTriggerOnce = false;
	s_serialPolls = 0;
	s_bootloaderEnters = 0;
	s_radParams = {7782, 29515, 8192, 29515, 8192, 29515, 0, 29515, 0x03};
	ui_setThemeMode(uiTheme_dark);
	teensyVersion = teensyVersion_new;
	hqRes = true;
	bigBuffer = s_bigBuf;
	smallBuffer = s_smallBuf;
	diagnostic = diag_ok;
	colorScheme = colorScheme_ironblack;
	selectColorScheme();
	autoMode = true;
	limitsLocked = false;
	calStatus = cal_standard;
	displayMode = displayMode_thermal;
	batteryEnabled = timeEnabled = dateEnabled = spotEnabled = colorbarEnabled = storageEnabled = true;
	minMaxPoints = minMaxPoints_both;
	tempFormat = tempFormat_celcius;
	textColor = textColor_white;
	batPercentage = 85;
	batMillivolts = 4060;
	usbPowerConnected = false;
	liveFpsX100 = 875;
	vospiResyncCount = 0;
	vospiCrcErrorCount = 0;
}

void push_tap(int x, int y, int hold_polls, int release_polls) {
	s_touches.push_back({x, y, false});
	for (int i = 0; i < hold_polls; ++i) s_touches.push_back({x, y, true});
	for (int i = 0; i < release_polls; ++i) s_touches.push_back({x, y, false});
}

void clear_touches() { s_touches.clear(); }
void set_serial_trigger_once(bool v) { s_serialTriggerOnce = v; }
int serial_poll_count() { return s_serialPolls; }
int bootloader_enter_count() { return s_bootloaderEnters; }
uint16_t sim_rad_emissivity_q313() { return s_radParams.scene_emissivity; }

void synthesize_thermal_scene(bool hq_v2) {
	teensyVersion = hq_v2 ? teensyVersion_new : teensyVersion_old;
	hqRes = hq_v2;
	bigBuffer = hq_v2 ? s_bigBuf : nullptr;
	selectColorScheme();

	// Realistic synthetic PCB hot IC + cool heatsink gradient in smallBuffer
	for (int y = 0; y < 120; ++y) {
		for (int x = 0; x < 160; ++x) {
			float dx1 = (x - 96.0f) / 22.0f, dy1 = (y - 54.0f) / 18.0f;
			float hot = expf(-(dx1 * dx1 + dy1 * dy1));
			float dx2 = (x - 28.0f) / 24.0f, dy2 = (y - 24.0f) / 20.0f;
			float cold = expf(-(dx2 * dx2 + dy2 * dy2));
			float raw = 30100.0f + 2700.0f * hot - 700.0f * cold + 120.0f * sinf(x * 0.08f);
			s_smallBuf[y * 160 + x] = static_cast<uint16_t>(raw);
		}
	}
	v2_core::MinMaxStats st;
	v2_core::scan_min_max(s_smallBuf, 19200u, st);
	minValue = st.min_val;
	maxValue = st.max_val;
	minTempVal = st.min_val; minTempPos = st.min_pos;
	maxTempVal = st.max_val; maxTempPos = st.max_pos;
	spotTemp = calFunction(s_smallBuf[60 * 160 + 80]);

	if (hq_v2) {
		const uint32_t xStep = (159u << 16) / 320u;
		const uint32_t yStep = (119u << 16) / 240u;
		uint32_t yFp = 0;
		for (int y = 0; y < 240; ++y, yFp += yStep) {
			uint32_t sy = yFp >> 16, wy = (yFp >> 8) & 0xFFu, iwy = 256u - wy;
			const uint16_t* r0 = &s_smallBuf[sy * 160u];
			const uint16_t* r1 = r0 + 160u;
			uint32_t xFp = 0;
			for (int x = 0; x < 320; ++x, xFp += xStep) {
				uint32_t sx = xFp >> 16, wx = (xFp >> 8) & 0xFFu, iwx = 256u - wx;
				uint32_t top = (r0[sx] * iwx + r0[sx + 1] * wx) >> 8;
				uint32_t bot = (r1[sx] * iwx + r1[sx + 1] * wx) >> 8;
				uint16_t v = static_cast<uint16_t>((top * iwy + bot * wy) >> 8);
				uint8_t idx = v2_core::map_raw_to_lut_index(v, minValue, maxValue, colorElements);
				s_bigBuf[y * 320 + x] = colorMap565[idx];
			}
		}
	} else {
		for (int i = 0; i < 19200; ++i) {
			uint8_t idx = v2_core::map_raw_to_lut_index(s_smallBuf[i], minValue, maxValue, colorElements);
			s_smallBuf[i] = colorMap565[idx];
		}
	}
}

} // namespace sim
