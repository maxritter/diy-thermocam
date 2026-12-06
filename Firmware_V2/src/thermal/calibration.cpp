/*
 *
 * CALIBRATION - Functions to convert Lepton raw values to absolute values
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
#include <mlx90614.h>
#include <lepton.h>
#include <hardware.h>
#include <connection.h>
#include <mainmenu.h>
#include <display.h>
#include <touchscreen.h>
#include <buttons.h>
#include <gui.h>
#include <fonts.h>
#include <v2_core.h>
#include <calibration.h>

/*###################### PRIVATE FUNCTION BODIES ##############################*/

static bool isRadiometricLepton() {
	return (leptonVersion == leptonVersion_2_5_shutter) || (leptonVersion == leptonVersion_3_5_shutter);
}

/* Help function for least suqare fit */
inline static double sqr(double x) {
	return x*x;
}

/*######################## PUBLIC FUNCTION BODIES #############################*/

/* Converts a given Temperature in Celcius to Fahrenheit */
float celciusToFahrenheit(float Tc) {
	return v2_core::celsius_to_fahrenheit(Tc);
}

/* Converts a given temperature in Fahrenheit to Celcius */
float fahrenheitToCelcius(float Tf) {
	return v2_core::fahrenheit_to_celsius(Tf);
}

/* Refresh ambient temperature once per frame for non-radiometric Lepton */
void refreshAmbTemp() {
	if (!isRadiometricLepton() && checkDiagnostic(diag_spot)) {
		ambTemp = mlx90614_getAmb();
	}
}

/* Function to calculate temperature out of Lepton value */
float calFunction(uint16_t rawValue) {
	bool rad = isRadiometricLepton();
	calOffset = v2_core::cal_offset_celsius(rad, ambTemp, calSlope, calComp);
	float temp = v2_core::raw_to_celsius(rawValue, rad, ambTemp, calSlope, calComp);

	//Convert to Fahrenheit if needed
	if (tempFormat == tempFormat_fahrenheit)
		temp = celciusToFahrenheit(temp);
	return temp;
}

/* Calculate the lepton value out of an absolute temperature */
uint16_t tempToRaw(float temp) {
	//Convert to Celcius if needed
	if (tempFormat == tempFormat_fahrenheit)
		temp = fahrenheitToCelcius(temp);

	bool rad = isRadiometricLepton();
	calOffset = v2_core::cal_offset_celsius(rad, ambTemp, calSlope, calComp);
	return v2_core::celsius_to_raw(temp, rad, ambTemp, calSlope, calComp);
}

/* Calculates the average of the 196 (14x14) pixels in the middle */
uint16_t calcAverage() {
	uint32_t sum = 0;
	for (byte vert = 52; vert < 66; vert++) {
		for (byte horiz = 72; horiz < 86; horiz++) {
			sum += smallBuffer[(vert * 160) + horiz];
		}
	}
	return static_cast<uint16_t>((sum + 98u) / 196u);
}

/* Compensate the calibration with MLX90614 values (additive in Celsius, clamped) */
void compensateCalib() {
	if (isRadiometricLepton() || !checkDiagnostic(diag_spot))
		return;

	//Calculate compensation if auto mode enabled and no limits locked
	if ((autoMode) && (!limitsLocked)) {
		float spotC = (tempFormat == tempFormat_fahrenheit)
			? fahrenheitToCelcius(spotTemp)
			: spotTemp;
		calComp = v2_core::compensate_calib_step(spotC, minValue, maxValue, ambTemp, calSlope, calComp);
	}
}

/* Apply the saved isotherm FFC rule and the selected temperature limit preset */
void applySavedLimits() {
	//Disable auto FFC when isotherm mode
	if (hotColdMode != hotColdMode_disabled)
		lepton_ffcMode(false);

	//Read temperature limits
	readTempLimits();

	//If we loaded one
	if (!autoMode)
	{
		//Switch to manual FFC mode
		if (leptonShutter == leptonShutter_auto)
			lepton_ffcMode(false);

		//Disable limits locked
		limitsLocked = false;
	}
}

/* Checks if the calibration warmup is done */
void checkWarmup() {
	//Activate the calibration after a warmup time of 30s
	if (((calStatus == cal_warmup) && (millis() - calTimer > 30000))) {
		//Set calibration status to standard
		calStatus = cal_standard;
		applySavedLimits();
	}
}

/* Least square fit */
int linreg(int n, const uint16_t x[], const float y[], float* m, float* b, float* r)
{
	double   sumx = 0.0;
	double   sumx2 = 0.0;
	double   sumxy = 0.0;
	double   sumy = 0.0;
	double   sumy2 = 0.0;
	for (int i = 0; i < n; i++)
	{
		sumx += x[i];
		sumx2 += sqr(x[i]);
		sumxy += x[i] * y[i];
		sumy += y[i];
		sumy2 += sqr(y[i]);
	}
	double denom = (n * sumx2 - sqr(sumx));
	if (denom == 0) {
		//singular matrix. can't solve the problem.
		*m = 0;
		*b = 0;
		*r = 0;
		return 1;
	}
	*m = (n * sumxy - sumx * sumy) / denom;
	*b = (sumy * sumx2 - sumx * sumxy) / denom;
	if (r != NULL) {
		*r = (sumxy - sumx * sumy / n) /
				sqrt((sumx2 - sqr(sumx) / n) *
						(sumy2 - sqr(sumy) / n));
	}
	return 0;
}

/* Run the calibration process */
void calibrationProcess(bool serial, bool firstStart) {
	//When in serial mode and using radiometric Lepton, return invalid command
	if (serial && ((leptonVersion == leptonVersion_2_5_shutter) || (leptonVersion == leptonVersion_3_5_shutter))) {
		Serial.write(CMD_INVALID);
		return;
	}

	//Variables
	float calMLX90614[100];
	uint16_t calLepton[100];
	float calCorrelation;
	char result[30];
	uint16_t average;
	uint16_t average_old = 0;
	float temp;
	float temp_old = 0;
	maxValue = 0;
	minValue = 65535;

	//Repeat as long as there is a good calibration
	do {
		//Show the screen when not using serial mode
		if (!serial)
			calibrationScreen(firstStart);

		//Reset counter to zero
		int counter = 0;

		//Get 100 different calibration samples
		while (counter < 100) {
			//Store time elapsed
			long timeElapsed = millis();

			//Repeat measurement as long as there is no new average
			bool frameOk;
			do {
				//Safe delay for bad PCB routing
				delay(10);
				//Get temperatures (a failed read leaves an old, possibly colour-converted buffer)
				frameOk = lepton_getRawValues();
				//Calculate the average
				average = calcAverage();
			} while (!frameOk || (average == average_old) || (average == 0));

			//Store old average
			average_old = average;

			//Measure new value from MLX90614
			temp = mlx90614_getTemp();

			//If the temperature changes too much, do not take that measurement
			if (abs(temp - temp_old) < 10) {
				//Store values
				calLepton[counter] = average;
				calMLX90614[counter] = temp;

				//Find minimum and maximum value
				if (average > maxValue)
					maxValue = average;
				if (average < minValue)
					minValue = average;

				//Refresh status on screen in steps of 10, not for serial
				if (((counter % 10) == 0) && !serial) {
					char buffer[20];
					snprintf(buffer, sizeof(buffer), "Status: %3d%%", counter);
					display_setFont(smallFont);
					display_setBackColor(UI_SURFACE);
					display_setColor(UI_ACCENT);
					display_print(buffer, CENTER, 120);
				}

				//When doing this in serial mode, print counter
				if (serial)
					Serial.write(counter);

				//Raise counter
				counter++;
			}

			//Store old spot temperature
			temp_old = temp;

			//Wait at least 111ms between two measurements (9Hz)
			while ((millis() - timeElapsed) < 111);

			//If the user wants to abort and is not in first start or serial mode
			if (touch_touched() && !firstStart && !serial) {
				int pressedButton = buttons_checkButtons(true);
				//Abort
				if (pressedButton == 0)
					return;
			}
		}

		//Calculate the calibration formula with least square fit
		linreg(100, calLepton, calMLX90614, &calSlope, &calOffset, &calCorrelation);

		//Validate computed slope
		if (!v2_core::cal_slope_valid(calSlope)) {
			calSlope = cal_stdSlope;
			calCorrelation = 0.0f;
		}

		//Refresh MLX90614 ambient temp
		ambTemp = mlx90614_getAmb();

		//Calculate compensation and clamp to safe range
		calComp = v2_core::clamp_cal_comp(calOffset - ambTemp + (calSlope * 8192.0f));

		//When in serial mode, store and send ACK
		if (serial)
		{
			//Set shutter mode back to auto
			lepton_ffcMode(true);

			//Save calibration to EEPROM
			storeCalibration();

			//Send ACK
			Serial.write(CMD_SET_CALIBRATION);

			//Leave
			return;
		}

		//In case the calibration was not good, ask to repeat
		if (calCorrelation < 0.5) {

			//When in first start mode
			if (firstStart) {
				showFullMessage((char*) "Bad calibration, try again", true);
				delay(1000);
			}

			//If the user does not want to repeat, discard
			else if (!calibrationRepeat()) {
				calSlope = cal_stdSlope;
				calStatus = cal_standard;
				break;
			}
		}
	} while (calCorrelation < 0.5);

	//Show the result
	snprintf(result, sizeof(result), "Slope: %1.4f, offset: %.1f", calSlope, calOffset);
	showFullMessage(result);
	delay(2000);

	//Save calibration to EEPROM
	storeCalibration();

	//Show message if not in first start menu
	if (firstStart == false) {
		showFullMessage((char*) "Calibration written to EEPROM", true);
		delay(1000);
	}

	//Restore old font
	display_setFont(smallFont);
}

/* Calibration */
bool calibration() {
	//Still in warmup
	if (calStatus == cal_warmup) {
		showFullMessage((char*) "Please wait for sensor warmup", true);
		delay(1000);
		return false;
	}

	//Radiometric Lepton, no calibration needed
	if ((leptonVersion == leptonVersion_2_5_shutter) || (leptonVersion == leptonVersion_3_5_shutter)) {
		showFullMessage((char*) "Not required for radiometric Lepton", true);
		delay(1000);
		return false;
	}

	//Do a new one
	calibrationProcess();

	return true;
}
