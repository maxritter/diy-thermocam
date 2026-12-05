/*
 *
 * HARDWARE - Main hardware functions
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
#include <SdFat.h>
#include <sd.h>
#include <gui.h>
#include <EEPROM.h>
#include <display.h>
#include <TimeLib.h>
#include <touchscreen.h>
#include <i2c_t3.h>
#include <calibration.h>
#include <camera.h>
#include <battery.h>
#include <lepton.h>
#include <mlx90614.h>
#include <firststart.h>
#include <connection.h>
#include <v2_core.h>
#include <hardware.h>

extern "C" void _reboot_Teensyduino_(void);

/*######################## PUBLIC FUNCTION BODIES #############################*/

/* Converts a float to four bytes */
void floatToBytes(uint8_t* farray, float val)
{
	union
	{
		float f;
		unsigned long ul;
	} u;
	u.f = val;
	farray[0] = u.ul & 0x00FF;
	farray[1] = (u.ul & 0xFF00) >> 8;
	farray[2] = (u.ul & 0xFF0000) >> 16;
	farray[3] = (u.ul & 0xFF000000) >> 24;
}

/* Converts four bytes back to float */
float bytesToFloat(uint8_t* farray)
{
	union
	{
		float f;
		unsigned long ul;
	} u;
	u.ul = (farray[3] << 24) | (farray[2] << 16) | (farray[1] << 8)
			| (farray[0]);
	return u.f;
}

/* Switch the SPI clockline to pin 14 */
void startAltClockline(boolean sdStart)
{
	CORE_PIN13_CONFIG = PORT_PCR_MUX(1);
	CORE_PIN14_CONFIG = PORT_PCR_DSE | PORT_PCR_MUX(2);
	if (sdStart)
		sd.begin(pin_sd_cs, SPI_FULL_SPEED);
}

/* Switch the SPI clockline back to pin 13 */
void endAltClockline()
{
	CORE_PIN13_CONFIG = PORT_PCR_DSE | PORT_PCR_MUX(2);
	CORE_PIN14_CONFIG = PORT_PCR_MUX(1);
}

/* Checks if the sd card is inserted for ThermocamV4 */
boolean checkSDCard()
{
	//ThermocamV4 or DIY-Thermocam V2 - try init SD card
	if ((mlx90614Version == mlx90614Version_old)
			|| (teensyVersion == teensyVersion_new))
		return beginSD();

	//All other do not need the check
	return true;
}

/* Reads the adjust combined settings from EEPROM */
void readAdjustCombined()
{
	//Adjust combined selection
	byte adjCombPreset;
	byte read = EEPROM.read(eeprom_adjCombPreset);
	if ((read >= adjComb_preset1) && (read <= adjComb_preset3))
		adjCombPreset = read;
	else
		adjCombPreset = adjComb_temporary;
	//Adjust combined preset 1
	if ((adjCombPreset == adjComb_preset1)
			&& (EEPROM.read(eeprom_adjComb1Set) == eeprom_setValue))
	{
		adjCombDown = EEPROM.read(eeprom_adjComb1Down);
		adjCombLeft = EEPROM.read(eeprom_adjComb1Left);
		adjCombRight = EEPROM.read(eeprom_adjComb1Right);
		adjCombUp = EEPROM.read(eeprom_adjComb1Up);
		adjCombAlpha = EEPROM.read(eeprom_adjComb1Alpha) / 100.0;
		adjCombFactor = EEPROM.read(eeprom_adjComb1Factor) / 100.0;
	}
	//Adjust combined preset 2
	else if ((adjCombPreset == adjComb_preset2)
			&& (EEPROM.read(eeprom_adjComb2Set) == eeprom_setValue))
	{
		adjCombDown = EEPROM.read(eeprom_adjComb2Down);
		adjCombLeft = EEPROM.read(eeprom_adjComb2Left);
		adjCombRight = EEPROM.read(eeprom_adjComb2Right);
		adjCombUp = EEPROM.read(eeprom_adjComb2Up);
		adjCombAlpha = EEPROM.read(eeprom_adjComb2Alpha) / 100.0;
		adjCombFactor = EEPROM.read(eeprom_adjComb2Factor) / 100.0;
	}
	//Adjust combined preset 3
	else if ((adjCombPreset == adjComb_preset3)
			&& (EEPROM.read(eeprom_adjComb3Set) == eeprom_setValue))
	{
		adjCombDown = EEPROM.read(eeprom_adjComb3Down);
		adjCombLeft = EEPROM.read(eeprom_adjComb3Left);
		adjCombRight = EEPROM.read(eeprom_adjComb3Right);
		adjCombUp = EEPROM.read(eeprom_adjComb3Up);
		adjCombAlpha = EEPROM.read(eeprom_adjComb3Alpha) / 100.0;
		adjCombFactor = EEPROM.read(eeprom_adjComb3Factor) / 100.0;
	}
	//Load defaults
	else
	{
		adjCombDown = 0;
		adjCombUp = 0;
		adjCombLeft = 0;
		adjCombRight = 0;
		adjCombAlpha = 0.5;
		adjCombFactor = 1.0;
	}
	//Set factor to standard if invalid
	if ((adjCombFactor < 0.7) || (adjCombFactor > 1.0))
		adjCombFactor = 1.0;
	//Offsets drive fillEdges() loops over smallBuffer rows/columns: the UI allows 0..10, and a
	//corrupted byte above ~23 made those loops write far outside the buffer (or never end)
	if (adjCombUp > 10) adjCombUp = 0;
	if (adjCombDown > 10) adjCombDown = 0;
	if (adjCombLeft > 10) adjCombLeft = 0;
	if (adjCombRight > 10) adjCombRight = 0;
	if ((adjCombAlpha < 0.0) || (adjCombAlpha > 1.0))
		adjCombAlpha = 0.5;
}

/* Clears the whole EEPROM */
void clearEEPROM()
{
	for (unsigned int i = 100; i < 250; i++)
		EEPROM.write(i, 0);
}

/* Checks if a FW upgrade has been done */
void checkFWUpgrade()
{
	//If the first start setup has not been completed, skip
	if (checkFirstStart())
		return;

	//Read current FW version from EEPROM
	byte eepromVersion = EEPROM.read(eeprom_fwVersion);

	//Show message after firmware upgrade
	if (eepromVersion != fwVersion)
	{
		//Upgrade from old Thermocam-V4 firmware
		if ((mlx90614Version == mlx90614Version_old)
				&& (EEPROM.read(eeprom_liveHelper) != eeprom_setValue))
		{
			//Clear EEPROM
			clearEEPROM();
			//Show message and wait
			showFullMessage((char*) "FW update completed, pls restart");
			while (true)
				;
		}
		//Upgrade
		if (fwVersion > eepromVersion)
		{
			//If coming from a firmware version smaller than 2.00, clear EEPROM
			if (eepromVersion < 200)
				clearEEPROM();

			//Clear adjust combined settings when coming from FW smaller than 2.13
			if (eepromVersion < 213)
			{
				EEPROM.write(eeprom_adjCombPreset, adjComb_temporary);
				EEPROM.write(eeprom_adjComb1Set, 0);
				EEPROM.write(eeprom_adjComb2Set, 0);
				EEPROM.write(eeprom_adjComb3Set, 0);
			}

			//Clear temperature presets when coming from a FW smaller than 2.43
			if (eepromVersion < 243)
			{
				EEPROM.write(eeprom_minMax1Set, 0);
				EEPROM.write(eeprom_minMax2Set, 0);
				EEPROM.write(eeprom_minMax3Set, 0);
				EEPROM.write(eeprom_minMaxPreset, 0);
			}

			//Set Lepton3.5 gain mode to high for FW smaller than 2.47
			if(eepromVersion < 247)
			{
				EEPROM.write(eeprom_lepton_3_5_gain, lepton_3_5_gain_high);
			}

			//Validate & heal corrupt presets or calibration slope when upgrading to 2.49
			if (eepromVersion < 249)
			{
				bool isRad = (leptonVersion == leptonVersion_2_5_shutter)
						|| (leptonVersion == leptonVersion_3_5_shutter);
				const byte presetRegs[3][6] = {
					{ eeprom_minMax1Set, eeprom_minValue1High, eeprom_minValue1Low, eeprom_maxValue1High, eeprom_maxValue1Low, eeprom_minMax1Comp },
					{ eeprom_minMax2Set, eeprom_minValue2High, eeprom_minValue2Low, eeprom_maxValue2High, eeprom_maxValue2Low, eeprom_minMax2Comp },
					{ eeprom_minMax3Set, eeprom_minValue3High, eeprom_minValue3Low, eeprom_maxValue3High, eeprom_maxValue3Low, eeprom_minMax3Comp }
				};
				byte activePreset = EEPROM.read(eeprom_minMaxPreset);
				for (int p = 0; p < 3; p++)
				{
					if (EEPROM.read(presetRegs[p][0]) == eeprom_setValue)
					{
						uint16_t mn = (static_cast<uint16_t>(EEPROM.read(presetRegs[p][1])) << 8)
								| EEPROM.read(presetRegs[p][2]);
						uint16_t mx = (static_cast<uint16_t>(EEPROM.read(presetRegs[p][3])) << 8)
								| EEPROM.read(presetRegs[p][4]);
						uint8_t farray[4];
						for (int i = 0; i < 4; i++)
							farray[i] = EEPROM.read(presetRegs[p][5] + i);
						float comp = bytesToFloat(farray);
						if (!v2_core::preset_valid(mn, mx, comp, isRad))
						{
							EEPROM.write(presetRegs[p][0], 0);
							if (activePreset == (p + 1))
								EEPROM.write(eeprom_minMaxPreset, minMax_temporary);
						}
					}
				}
				if (EEPROM.read(eeprom_calSlopeSet) == eeprom_setValue)
				{
					uint8_t farray[4];
					for (int i = 0; i < 4; i++)
						farray[i] = EEPROM.read(eeprom_calSlopeBase + i);
					if (!v2_core::cal_slope_valid(bytesToFloat(farray)))
						EEPROM.write(eeprom_calSlopeSet, 0);
				}
			}

			//Initialize 2026 UI theme to Dark default when upgrading from FW < 2.51
			if (eepromVersion < 251)
			{
				EEPROM.write(eeprom_uiTheme, uiTheme_dark);
			}

			//Show upgrade completed message
			showFullMessage((char*) "Update completed, restart device");
			//Set EEPROM firmware version to current one
			EEPROM.write(eeprom_fwVersion, fwVersion);
			//Wait for hard-reset
			while (true)
				;
		}

		//Show downgrade completed message
		showFullMessage((char*) "Downgrade completed, restart device");
		//Set EEPROM firmware version to current one
		EEPROM.write(eeprom_fwVersion, fwVersion);
		//Wait for hard-reset
		while (true)
			;
	}
}

/* Reads the calibration slope from EEPROM */
void readCalibration()
{
	uint8_t farray[4];
	//Read slope
	for (int i = 0; i < 4; i++)
		farray[i] = EEPROM.read(eeprom_calSlopeBase + i);
	float loaded = bytesToFloat(farray);
	calSlope = v2_core::cal_slope_valid(loaded) ? loaded : cal_stdSlope;
}

/* Reads the old settings from EEPROM */
void readEEPROM()
{
	byte read;
	//Temperature format
	read = EEPROM.read(eeprom_tempFormat);
	if ((read == tempFormat_celcius) || (read == tempFormat_fahrenheit))
		tempFormat = read;
	else
		tempFormat = tempFormat_celcius;
	//Color scheme
	read = EEPROM.read(eeprom_colorScheme);
	if ((read >= 0) && (read <= (colorSchemeTotal - 1)))
		colorScheme = read;
	else
		colorScheme = colorScheme_rainbow;
	//Convert Enabled
	read = EEPROM.read(eeprom_convertEnabled);
	if ((read == false) || (read == true))
		convertEnabled = read;
	else
		convertEnabled = false;
	//Visual Enabled, only enable if camera is connected
	read = EEPROM.read(eeprom_visualEnabled);
	if (((read == false) || (read == true)) && checkDiagnostic(diag_camera))
		visualEnabled = read;
	else
		visualEnabled = false;
	//Battery Enabled
	read = EEPROM.read(eeprom_batteryEnabled);
	if ((read == false) || (read == true))
		batteryEnabled = read;
	else
		batteryEnabled = false;
	//Time Enabled
	read = EEPROM.read(eeprom_timeEnabled);
	if ((read == false) || (read == true))
		timeEnabled = read;
	else
		timeEnabled = false;
	//Date Enabled
	read = EEPROM.read(eeprom_dateEnabled);
	if ((read == false) || (read == true))
		dateEnabled = read;
	else
		dateEnabled = false;
	//Storage Enabled
	read = EEPROM.read(eeprom_storageEnabled);
	if ((read == false) || (read == true))
		storageEnabled = read;
	else
		storageEnabled = false;
	//Spot Enabled, only load when spot sensor is working
	read = EEPROM.read(eeprom_spotEnabled);
	if (((read == false) || (read == true)) && checkDiagnostic(diag_spot))
		spotEnabled = read;
	else
		spotEnabled = false;
	//Filter Type
	read = EEPROM.read(eeprom_filterType);
	if ((read == filterType_none) || (read == filterType_box)
			|| (read == filterType_gaussian))
		filterType = read;
	else
		filterType = filterType_gaussian;
	//Colorbar Enabled
	read = EEPROM.read(eeprom_colorbarEnabled);
	if ((read == false) || (read == true))
		colorbarEnabled = read;
	else
		colorbarEnabled = true;
	//Display Mode, only load when camera is connected
	read = EEPROM.read(eeprom_displayMode);
	if (((read == displayMode_thermal) || (read == displayMode_visual)
			|| (read == displayMode_combined)) && checkDiagnostic(diag_camera))
		displayMode = read;
	else
		displayMode = displayMode_thermal;
	//Text color
	read = EEPROM.read(eeprom_textColor);
	if ((read >= textColor_white) && (read <= textColor_blue))
		textColor = read;
	else
		textColor = textColor_white;
	//Horizontal mirroring
	read = EEPROM.read(eeprom_rotationHorizont);
	if ((read == false) || (read == true))
		rotationHorizont = read;
	else
		rotationHorizont = false;
	//Hot / cold mode
	read = EEPROM.read(eeprom_hotColdMode);
	if ((read >= hotColdMode_disabled) && (read <= hotColdMode_hot))
		hotColdMode = read;
	else
		hotColdMode = hotColdMode_disabled;
	//Hot / cold level and color
	if (hotColdMode != hotColdMode_disabled)
	{
		int16_t level = static_cast<int16_t>((EEPROM.read(eeprom_hotColdLevelHigh) << 8)
				+ EEPROM.read(eeprom_hotColdLevelLow));
		//Out-of-range data turns the mode off; an invalid color left the isotherm RGB uninitialised
		if ((level >= -100) && (level <= 1000))
			hotColdLevel = level;
		else
			hotColdMode = hotColdMode_disabled;
		read = EEPROM.read(eeprom_hotColdColor);
		hotColdColor = (read <= hotColdColor_blue) ? read : hotColdColor_white;
	}
	//Calibration slope
	read = EEPROM.read(eeprom_calSlopeSet);
	if ((leptonVersion == leptonVersion_2_5_shutter)
			|| (leptonVersion == leptonVersion_3_5_shutter))
		calSlope = lepton_get_resolution();
	else if (read == eeprom_setValue)
		readCalibration();
	else
		calSlope = cal_stdSlope;
	//Min/Max Points
	read = EEPROM.read(eeprom_minMaxPoints);
	if ((read == minMaxPoints_disabled) || (read == minMaxPoints_min)
			|| (read == minMaxPoints_max) || (read == minMaxPoints_both))
		minMaxPoints = read;
	else
		minMaxPoints = minMaxPoints_disabled;
	//HQ res, V2 only
	if (teensyVersion == teensyVersion_new)
	{
		read = EEPROM.read(eeprom_hqRes);
		if ((read == false) || (read == true))
			hqRes = read;
		else
			hqRes = true;

	}
	//Gain Mode, Lepton3.5 only
	if (leptonVersion == leptonVersion_3_5_shutter)
	{
		read = EEPROM.read(eeprom_lepton_3_5_gain);
		if (read == lepton_3_5_gain_high)
		{
			lepton_3_5_set_high_gain();
		}
		else if(read == lepton_3_5_gain_low)
		{
			lepton_3_5_set_low_gain();
		}
		else
		{
			lepton_3_5_set_high_gain();
		}
	}

	//UI Theme (0 = Dark default, 1 = Daylight Light, 2 = High-Contrast)
	read = EEPROM.read(eeprom_uiTheme);
	ui_setThemeMode((read <= uiTheme_highContrast) ? read : uiTheme_dark);

	//Cache active temp-limit preset in RAM so live HUD never reads EEPROM per frame
	read = EEPROM.read(eeprom_minMaxPreset);
	minMaxPresetCache = (read <= minMax_preset3) ? read : minMax_temporary;

	//Align combined settings
	readAdjustCombined();
}

/* Checks the specific device from the diagnostic variable */
bool checkDiagnostic(byte device)
{
	//Returns false if the device does not work
	return (diagnostic >> device) & 1;
}

/* Sets the status of a specific device from the diagnostic variable */
void setDiagnostic(byte device)
{
	diagnostic &= ~(1 << device);
}

/* Checks for hardware issues */
void checkHardware()
{
	//When returning from mass storage, do not check
	if (EEPROM.read(eeprom_massStorage) == eeprom_setValue)
	{
		EEPROM.write(eeprom_massStorage, 0);
		diagnostic = diag_ok;
	}

	//If the diagnostic is not okay show info
	if (diagnostic != diag_ok)
		showDiagnostic();

	//If there is a problem with the visual camera, switch to thermal
	if (!checkDiagnostic(diag_camera))
	{
		//We switch to thermal mode
		displayMode = displayMode_thermal;
		//And disable the visual image save
		visualEnabled = false;
	}
}

/* Stores the current calibration to EEPROM */
void storeCalibration()
{
	uint8_t farray[4];
	//Store slope
	floatToBytes(farray, (float) calSlope);
	for (int i = 0; i < 4; i++)
		EEPROM.write(eeprom_calSlopeBase + i, (farray[i]));
	EEPROM.write(eeprom_calSlopeSet, eeprom_setValue);
}

/* A method to check if the touch screen is pressed */
boolean touchScreenPressed()
{
	//Check button status with debounce
	touchDebouncer.update();
	return touchDebouncer.read();
}

/* A method to check if the external button is pressed */
boolean extButtonPressed()
{
	//Check button status with debounce
	buttonDebouncer.update();
	return buttonDebouncer.read();
}

/* Initialize the GPIO pins */
void initGPIO()
{
	//Deactivate the laser for old HW
	if (teensyVersion == teensyVersion_old)
	{
		pinMode(pin_laser, OUTPUT);
		digitalWrite(pin_laser, LOW);
		laserEnabled = false;
	}
	//Set the touch IRQ pin to input
	pinMode(pin_touch_irq, INPUT);
	//For Teensy 3.6, activate internal pulldown for button
	if (teensyVersion == teensyVersion_new)
		pinMode(pin_button, INPUT_PULLDOWN);
	//Set button as input for Teensy 3.1/3.2
	else
		pinMode(pin_button, INPUT);
	//Activate display backlight
	pinMode(pin_lcd_backlight, OUTPUT);
	digitalWrite(pin_lcd_backlight, HIGH);
}

/* Disables all Chip-Select lines on the SPI bus */
void initSPI()
{
	pinMode(pin_lcd_dc, OUTPUT);
	pinMode(pin_touch_cs, OUTPUT);
	pinMode(pin_lepton_cs, OUTPUT);
	pinMode(pin_sd_cs, OUTPUT);
	pinMode(pin_lcd_cs, OUTPUT);
	pinMode(pin_cam_cs, OUTPUT);
	digitalWrite(pin_lcd_dc, HIGH);
	digitalWrite(pin_touch_cs, HIGH);
	digitalWrite(pin_lepton_cs, HIGH);
	digitalWrite(pin_sd_cs, HIGH);
	digitalWrite(pin_lcd_cs, HIGH);
	digitalWrite(pin_cam_cs, HIGH);
	SPI.begin();
}

/* Inits the I2C Bus */
void initI2C()
{
	//Start the Bus
	Wire.begin();
	//Bounded 25 ms I2C timeout (covers 32-byte Lepton CCI reads without hanging forever)
	Wire.setDefaultTimeout(25000);
	//Use external pullups for new HW
	if (teensyVersion == teensyVersion_new)
		Wire.pinConfigure(I2C_PINS_18_19, I2C_PULLUP_EXT);
	//Use internal pullups for old HW
	else
		Wire.pinConfigure(I2C_PINS_18_19, I2C_PULLUP_INT);
}

/* Init the Analog-Digital-Converter for the battery measure */
void initADC()
{
	//Init ADC (Teensyduino 1.62.0 ADC API)
	batMeasure = new ADC();
	//set number of averages
	batMeasure->adc0->setAveraging(4);
	//set bits of resolution
	batMeasure->adc0->setResolution(12);
	//change the conversion speed
	batMeasure->adc0->setConversionSpeed(ADC_CONVERSION_SPEED::MED_SPEED);
	//change the sampling speed
	batMeasure->adc0->setSamplingSpeed(ADC_SAMPLING_SPEED::MED_SPEED);
	//set battery pin as input
	pinMode(pin_bat_measure, INPUT);
}

/* Init the buffer(s) */
void initBuffer()
{
	//For Teensy 3.6, init 320x240 buffer
	if (teensyVersion == teensyVersion_new)
	{
		bigBuffer = (uint16_t*) malloc(153600);
		if (bigBuffer != NULL)
			memset(bigBuffer, 0, 153600);
	}

	//Init 160x120 buffer for all devices
	smallBuffer = (uint16_t*) malloc(38400);
	if (smallBuffer != NULL)
		memset(smallBuffer, 0, 38400);
}

/* Display the content of the small/big buffer on the screen */
void displayBuffer()
{
	//Display 320x240 for Teensy 3.6
	if ((teensyVersion == teensyVersion_new) && (hqRes))
		display_writeScreen(bigBuffer, 0);
	//160x120 for Teensy 3.1 / 3.2
	else
		display_writeScreen(smallBuffer, 1);
}

/* Detect which teensy version is used */
void detectTeensyVersion()
{
	//Teensy 3.6 used in the DIY-Thermocam V2
#if defined(__MK66FX1M0__)
	teensyVersion = teensyVersion_new;
	//Teensy 3.1 / 3.2 used in the old hardware generations
#elif defined(__MK20DX256__)
	teensyVersion = teensyVersion_old;
#endif

	//Set hardware version to detect V1/V2 over EEPROM
	EEPROM.write(eeprom_teensyVersion, teensyVersion);
}

/* Sets the display rotation depending on the setting */
void setDisplayRotation()
{
	if (rotationVert)
	{
		display_setRotation(135);
		touch_setRotation(true);
	}
	else
	{
		display_setRotation(45);
		touch_setRotation(false);
	}
}

/* Reads the temperature limits from EEPROM */
void readTempLimits()
{
	//Some variables to get started
	byte minValueHigh, minValueLow, maxValueHigh, maxValueLow, minMaxComp;
	bool found = false;

	//Min / max selection
	byte minMaxPreset;
	byte read = EEPROM.read(eeprom_minMaxPreset);
	if ((read >= minMax_preset1) && (read <= minMax_preset3))
		minMaxPreset = read;
	else
		minMaxPreset = minMax_temporary;

	//Min / max preset 1
	if ((minMaxPreset == minMax_preset1)
			&& (EEPROM.read(eeprom_minMax1Set) == eeprom_setValue))
	{
		minValueHigh = eeprom_minValue1High;
		minValueLow = eeprom_minValue1Low;
		maxValueHigh = eeprom_maxValue1High;
		maxValueLow = eeprom_maxValue1Low;
		minMaxComp = eeprom_minMax1Comp;
		found = true;
	}
	//Min / max preset 2
	else if ((minMaxPreset == minMax_preset2)
			&& (EEPROM.read(eeprom_minMax2Set) == eeprom_setValue))
	{
		minValueHigh = eeprom_minValue2High;
		minValueLow = eeprom_minValue2Low;
		maxValueHigh = eeprom_maxValue2High;
		maxValueLow = eeprom_maxValue2Low;
		minMaxComp = eeprom_minMax2Comp;
		found = true;
	}
	//Min / max preset 3
	else if ((minMaxPreset == minMax_preset3)
			&& (EEPROM.read(eeprom_minMax3Set) == eeprom_setValue))
	{
		minValueHigh = eeprom_minValue3High;
		minValueLow = eeprom_minValue3Low;
		maxValueHigh = eeprom_maxValue3High;
		maxValueLow = eeprom_maxValue3Low;
		minMaxComp = eeprom_minMax3Comp;
		found = true;
	}

	//Apply settings only if preset values are valid (guards against corrupt EEPROM / white-black lockouts)
	if (found)
	{
		uint16_t loadedMin =
				(static_cast<uint16_t>(EEPROM.read(minValueHigh)) << 8) + EEPROM.read(minValueLow);
		uint16_t loadedMax =
				(static_cast<uint16_t>(EEPROM.read(maxValueHigh)) << 8) + EEPROM.read(maxValueLow);
		uint8_t farray[4];
		for (int i = 0; i < 4; i++)
			farray[i] = EEPROM.read(minMaxComp + i);
		float loadedComp = bytesToFloat(farray);
		bool isRad = (leptonVersion == leptonVersion_2_5_shutter)
				|| (leptonVersion == leptonVersion_3_5_shutter);
		if (v2_core::preset_valid(loadedMin, loadedMax, loadedComp, isRad))
		{
			minValue = loadedMin;
			maxValue = loadedMax;
			calComp = isRad ? 0.0f : v2_core::clamp_cal_comp(loadedComp);
			autoMode = false;
			minMaxPresetCache = minMaxPreset;
		}
		else
		{
			EEPROM.write(eeprom_minMaxPreset, minMax_temporary);
			minMaxPresetCache = minMax_temporary;
			calComp = 0.0f;
			autoMode = true;
		}
	}
	else
	{
		minMaxPresetCache = minMax_temporary;
	}
}

/* Set the screen-off time and (re)arm its timer; the countdown restarts now */
void applyScreenOffTime(byte value)
{
	if ((value != screenOffTime_5min) && (value != screenOffTime_20min))
		value = screenOffTime_disabled;
	screenOffTime = value;
	if (screenOffTime == screenOffTime_5min)
		screenOff = Metro(300000, false);
	else if (screenOffTime == screenOffTime_20min)
		screenOff = Metro(1200000, false);
	screenOff.reset();
	screenPressed = false;
}

/* Init the screen off timer */
void initScreenOffTimer()
{
	applyScreenOffTime(EEPROM.read(eeprom_screenOffTime));
}

/* Get time from the RTC */
time_t getTeensy3Time()
{
	return Teensy3Clock.get();
}

/* Init the time and correct it if required */
void initRTC()
{
	//Get the time from the Teensy
	setSyncProvider(getTeensy3Time);

	//Check if year is lower than 2017
	if ((year() < 2017) && (EEPROM.read(eeprom_firstStart) == eeprom_setValue))
	{
		showFullMessage((char*) "Empty coin cell battery");
		delay(1000);
		setTime(0, 0, 0, 1, 1, 2026);
		Teensy3Clock.set(now());
	}
}

/* Disable the screen backlight */
void disableScreenLight()
{
	digitalWrite(pin_lcd_backlight, LOW);
}

/* Enables the screen backlight */
void enableScreenLight()
{
	digitalWrite(pin_lcd_backlight, HIGH);
}

/* Checks if the screen backlight is on or off*/
bool checkScreenLight()
{
	return digitalRead(pin_lcd_backlight);
}

/* Disable automatic FFC when saved in EEPROM */
void checkNoFFC()
{
	//Set value found
	if (EEPROM.read(eeprom_noShutter) == eeprom_setValue)
	{
		//Disable auto FFC mode
		lepton_ffcMode(false);

		//Set lepton shutter to none
		leptonShutter = leptonShutter_none;
	}
}

//Get the spot temperature from Lepton or MLX90614 (and refresh ambient temp once per frame)
void getSpotTemp()
{
	//Get spot value from radiometric Lepton
	if ((leptonVersion == leptonVersion_2_5_shutter)
			|| (leptonVersion == leptonVersion_3_5_shutter))
		spotTemp = lepton_spotTemp();

	//Get object and ambient temperatures from MLX90614
	else
	{
		if (checkDiagnostic(diag_spot))
		{
			spotTemp = mlx90614_getTemp();
			ambTemp = mlx90614_getAmb();
		}
	}

	//Convert to Fahrenheit if required
	if (tempFormat == tempFormat_fahrenheit)
		spotTemp = celciusToFahrenheit(spotTemp);
}

/* Switches the laser on or off*/
void toggleLaser(bool message)
{
	//Thermocam V4 or DIY-Thermocam V2 does not support this
	if ((mlx90614Version == mlx90614Version_old)
			|| (teensyVersion == teensyVersion_new))
		return;

	//Laser enabled, switch off
	if (laserEnabled)
	{
		digitalWrite(pin_laser, LOW);
		laserEnabled = false;
		if (message)
		{
			showFullMessage((char*) "Laser is now off", true);
			delay(1000);
		}
	}
	//Laser disabled, switch on
	else
	{
		digitalWrite(pin_laser, HIGH);
		laserEnabled = true;
		if (message)
		{
			showFullMessage((char*) "Laser is now on", true);
			delay(1000);
		}
	}
}

/* Reboot into PJRC HalfKay bootloader mode for Studio / Teensy Loader flashing */
void enterBootloaderMode()
{
	if (laserEnabled)
		toggleLaser(false);
	enableScreenLight();
	showFullMessage((char*) "Firmware Update Mode...");
	Serial.send_now();
	delay(50);
	_reboot_Teensyduino_();
}

/* Toggle the display (keeps USB Studio connectable while sleeping!) */
void toggleDisplay()
{
	showFullMessage((char*) "Screen off, touch to wake", true);
	delay(800);
	disableScreenLight();
	//Wait for touch press while polling USB serial
	while (!touch_touched())
	{
		if (checkSerial())
			break;
		delay(10);
	}
	//Turning screen on
	showFullMessage((char*) "Turning screen on..", true);
	enableScreenLight();
	delay(400);
	ui_waitTouchReleaseAndLockout(250u);
}

/* Check if the screen was pressed in the time period */
bool screenOffCheck()
{
	//Timer exceeded
	if ((screenOff.check()) && (screenOffTime != screenOffTime_disabled))
	{
		//No touch press in the last interval
		if (screenPressed == false)
		{
			toggleDisplay();
			screenOff.reset();
			return true;
		}
		//Touch pressed, restart timer
		screenPressed = false;
		screenOff.reset();
		return false;
	}
	return false;
}

/* Init the hardware */
void initHardware()
{
	//Init UART
	Serial.begin(115200);
	//Detect teensy version
	detectTeensyVersion();
	//Init GPIO
	initGPIO();
	//Init SPI
	initSPI();
	//Init I2C
	initI2C();
	//Init ADC
	initADC();
	//Init display
	display_init();
	//Show bootscreen
	bootScreen();
	//Init touch
	touch_init();
	//Init camera
	camera_init();
	//Init lepton
	lepton_init();
	//Init spot sensor
	mlx90614_init();
	//Init SD card
	initSD();
	//Keep bounded 25 ms I2C timeout during runtime so bus glitches cannot freeze the camera
	Wire.setDefaultTimeout(25000);
	//Init screen off timer
	initScreenOffTimer();
	//Init the buffer(s)
	initBuffer();
	//Check battery for the first time
	checkBattery(true);
	//Init the realtime clock
	initRTC();
	//If no automatic FFC desired, disable it forever
	checkNoFFC();
}
