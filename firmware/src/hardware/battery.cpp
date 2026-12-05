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
 * https://github.com/maxritter/diy-thermocam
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
#include <tc_thermal_core.h>
#include <battery.h>

/*######################## PUBLIC FUNCTION BODIES #############################*/

static tc_core::BatteryGauge s_gauge;

/* A method to calculate the lipo percentage out of its voltage */
int getLipoPerc(float vol) {
	return tc_core::lipo_percent(vol);
}

/* Average several ADC samples; returns a negative value if the ADC reports an error */
static int readBatteryRaw() {
	static constexpr int kSamples = 8;
	int32_t sum = 0;
	for (int i = 0; i < kSamples; i++) {
		int r = batMeasure->analogRead(pin_bat_measure);
		if (r < 0)
			return -1;
		sum += r;
	}
	return static_cast<int>(sum / kSamples);
}

/* Measure the battery voltage and convert it to percent */
void checkBattery(bool start, bool calibrate) {
	bool usbConnected = isUSBConnected();
	int raw = readBatteryRaw();

	//Battery is not working if the ADC fails and the camera is not powered by USB
	if (raw < 0) {
		if (!usbConnected)
			setDiagnostic(diag_bat);
		batPercentage = -1;
		batMillivolts = 0;
		return;
	}

	//Read battery voltage (1:1.5 divider, 3.3 V reference)
	float vBat = (raw * 1.5f * 3.3f) / batMeasure->adc0->getMaxValue();

	//If not charging, add some value to correct the voltage
	if (!usbConnected)
		vBat += 0.15f;

	//Recalibrate the battery gauge
	if (calibrate)
	{
		//Calculate value to correct
		float compensation = (4.15f - vBat) * 100.0f;
		batComp = static_cast<int8_t>(roundf(compensation));

		//Save to EEPROM
		EEPROM.write(eeprom_batComp, static_cast<uint8_t>(batComp));
	}

	//At first launch, read value from EEPROM
	if (start)
		batComp = static_cast<int8_t>(EEPROM.read(eeprom_batComp));

	//Correct voltage
	if (batComp != 0)
		vBat += static_cast<float>(batComp) / 100.0f;

	//Smoothed percentage that does not climb back up while discharging
	batPercentage = static_cast<int8_t>(tc_core::battery_gauge_update(s_gauge, vBat, usbConnected, start || calibrate));
	batMillivolts = (batPercentage < 0) ? 0u : static_cast<uint16_t>(roundf(s_gauge.filtered_v * 1000.0f));

	//Show warning on startup if the battery is low
	if ((batPercentage <= 20) && (batPercentage != -1) && (start)) {
		showFullMessage((char*) "Battery almost empty, charge");
		delay(1000);
	}
}
