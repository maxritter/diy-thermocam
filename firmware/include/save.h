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

#ifndef SAVE_H
#define SAVE_H

#include <Arduino.h>

/*########################## PUBLIC PROCEDURES ################################*/

void createSDName(char* filename, boolean folder = false);
void frameFilename(char* filename, uint32_t count);
void imgSaveEnd();
void imgSaveStart();
void processVideoFrames(uint32_t framesCaptured, char* dirname, uint32_t doneBefore = 0,
                        uint32_t totalAll = 0, bool lastFolder = true);
// Writes a 640x480 BMP of `frame` (defaults to bigBuffer, the frame currently being composed)
void saveBuffer(char* filename, const unsigned short* frame = nullptr);
void saveRawData(bool isImage, char* name, uint32_t framesCaptured = 0);
void saveVideoFrame(char* filename);

#endif /* SAVE_H */
