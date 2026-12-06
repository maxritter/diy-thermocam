/*
*
* MAIN MENU - Modern 2026 2-page tile launcher, palette picker, and HUD toggles
*
* DIY-Thermocam Firmware (V1 & V2)
*
* GNU General Public License v3.0
*
* Copyright by Max Ritter
*
* http://www.diy-thermocam.net
* https://github.com/maxritter/diy-thermocam
*
*/

#ifndef MAINMENU_H
#define MAINMENU_H

#include <Arduino.h>

/*########################## PUBLIC PROCEDURES ################################*/

bool calibrationRepeat();
void calibrationScreen(bool firstStart = false);
void drawColorMenuPage(byte page, byte selected);
bool colorMenu();
void drawLiveDispGrid();
bool liveDispMenu();
void drawMainMenu(byte pos);
void drawSelectionMenu();
void hotColdChooserHandler();
void hotColdChooser();
bool hotColdColorMenu();
void hotColdColorMenuString(int pos);
bool hotColdMenu();
void hqResolutionMenu();
void changeGain();
void mainMenuBackground();
void mainMenuHandler(byte* pos);
bool mainMenuSelect(byte pos, byte page);
void mainMenuSelection(char* selection);
void mainMenuTitle(char* title);
void mainMenu();
bool massStoragePrompt();
bool modeMenu();
bool tempLimits();
bool tempLimitsManualHandler();
void tempLimitsManual();
bool tempLimitsPresetSaveMenu();
void tempLimitsPresetSaveString(int pos);
bool tempLimitsPresets();
void tempLimitsPresetsString(int pos);
bool tempPointsMenu();

#endif /* MAINMENU_H */
