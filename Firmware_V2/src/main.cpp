/*
*
* MAIN SKETCH - Main entry point for the firmware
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
#include <connection.h>
#include <firststart.h>
#include <thermal.h>
#include <hardware.h>
#include <globalvariables.h>
#include <globaldefines.h>
#include <calibration.h>

/*######################## PUBLIC FUNCTION BODIES #############################*/

/* Main entry point */
void setup()
{
	//Init the hardware components
	initHardware();

	//Check for firmware upgrade done
	checkFWUpgrade();

	//Enter USB connection if no display attached
	if (checkNoDisplay())
		serialInit();

	//Check for hardware issues
	checkHardware();

	//Do the first start setup if required
	if (checkFirstStart())
		firstStart();

	//Read all settings from EEPROM
	readEEPROM();

	//Radiometric Leptons skip the 30 s warmup (calStatus is already standard), which is where the
	//saved temperature limit preset gets loaded for the others: load it now
	if (calStatus == cal_standard)
		applySavedLimits();

	//Show the live mode helper if required
	if (checkLiveModeHelper())
		liveModeHelper();

	//Go to the live Mode
	liveMode();
}

/* Loop not used */
void loop()
{
}
