/*
 *
 * BATTERY - Measure the lithium battery status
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
#include <ADC.h>
#include <EEPROM.h>
#include <hardware.h>
#include <gui.h>
#include <v2_core.h>
#include <battery.h>

/*######################## PUBLIC FUNCTION BODIES #############################*/

/* A method to calculate the lipo percentage out of its voltage */
int getLipoPerc(float vol) {
	if (vol >= 4.10)
		return 100;
	if (vol >= 4.00)
		return 90;
	if (vol >= 3.93)
		return 80;
	if (vol >= 3.88)
		return 70;
	if (vol >= 3.84)
		return 60;
	if (vol >= 3.80)
		return 50;
	if (vol >= 3.76)
		return 40;
	if (vol >= 3.73)
		return 30;
	if (vol >= 3.70)
		return 20;
	if (vol >= 3.66)
		return 10;
	if (vol >= 3.00)
		return 0;
	return -1;
}

/* Measure the battery voltage and convert it to percent */
void checkBattery(bool start, bool calibrate) {
	static v2_core::BatteryGauge s_gauge;

	//Check if the device is charging
	int vUSB = analogRead(pin_usb_measure);
	usbPowerConnected = (vUSB > 50);

	//Average 8 ADC samples (Teensyduino 1.62.0 ADC API); a negative value is an ADC error
	int32_t rawSum = 0;
	bool adcError = false;
	for (int i = 0; i < 8; i++) {
		int r = batMeasure->analogRead(pin_bat_measure);
		if (r < 0) { adcError = true; break; }
		rawSum += r;
	}
	//Battery is not working if the ADC fails and the camera is not powered by USB
	//(the old check compared the already-scaled voltage with -1 and could never trigger)
	if (adcError) {
		if (vUSB <= 50)
			setDiagnostic(diag_bat);
		batPercentage = -1;
		batMillivolts = 0;
		return;
	}
	float vBat = ((rawSum / 8.0f) * 1.5f * 3.3f) / batMeasure->adc0->getMaxValue();

	//If not charging, add some value to correct the voltage
	if (vUSB <= 50)
	{
		//DIY-Thermocam V1
		if ((teensyVersion == teensyVersion_old) && (mlx90614Version == mlx90614Version_new))
			vBat += 0.05;
		//Thermocam V4
		else if ((teensyVersion == teensyVersion_old) && (mlx90614Version == mlx90614Version_old))
			vBat += 0.25;
		//DIY-Thermocam V2
		else
			vBat += 0.15;
	}

	//Recalibrate the battery gauge
	if (calibrate)
	{
		//Calculate value to correct
		float compensation = (4.15 - vBat) * 100;
		batComp = (int8_t) round(compensation);

		//Save to EEPROM
		EEPROM.write(eeprom_batComp, batComp);
	}

	//At first launch, read value from EEPROM
	if(start)
		batComp = EEPROM.read(eeprom_batComp);

	//Correct voltage
	if (batComp != 0)
		vBat += (float) batComp / 100.0;

	//Smoothed percentage that does not climb back up while discharging
	batPercentage = v2_core::battery_gauge_update(s_gauge, vBat, usbPowerConnected, start || calibrate);
	batMillivolts = (batPercentage < 0) ? 0u : static_cast<uint16_t>(lroundf(s_gauge.filtered_v * 1000.0f));

	//Show warning on startup if the battery is low
	if ((batPercentage <= 20) && (batPercentage != -1) && (start)) {
		showFullMessage((char*) "Battery almost empty, charge");
		delay(1000);
	}
}
