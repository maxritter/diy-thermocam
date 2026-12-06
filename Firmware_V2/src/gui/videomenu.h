/*
*
* VIDEO MENU - Record continuous or time-lapse thermal videos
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

#ifndef VIDEOMENU_H
#define VIDEOMENU_H

#include <Arduino.h>

/*########################## PUBLIC PROCEDURES ################################*/

void drawVideoModeMenu();
void drawVideoRecordingOverlay(int framesCaptured, uint32_t elapsedSec);
void drawVideoIntervalOverlay(bool saved, int framesCaptured, int32_t remSec);
void videoCaptureNormal(char* dirname, int* framesCaptured);
void videoCapture();
bool videoIntervalChooser();
bool videoIntervalHandler(byte* pos);
void videoIntervalString(int pos);
void videoMode();

#endif /* VIDEOMENU_H */
