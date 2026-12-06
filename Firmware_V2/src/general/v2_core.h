/*
 *
 * V2_CORE - Hardware-independent thermal math, filters, VoSPI CRC & formatting
 *
 * DIY-Thermocam Firmware (V1 / V2 - Teensy 3.2 / 3.6)
 *
 * GNU General Public License v3.0
 *
 * Copyright by Max Ritter
 *
 */

#ifndef V2_CORE_H
#define V2_CORE_H

#include <stddef.h>
#include <stdint.h>

namespace v2_core {

static constexpr float kCalStdSlope = 0.0300f;
static constexpr float kCalCompMinC = -80.0f;
static constexpr float kCalCompMaxC = 80.0f;
static constexpr float kCalSlopeMin = 0.001f;
static constexpr float kCalSlopeMax = 1.0f;

float celsius_to_fahrenheit(float tc);
float fahrenheit_to_celsius(float tf);

bool cal_slope_valid(float slope);
bool cal_comp_valid(float comp);
float clamp_cal_comp(float comp);

// Computes offset in Celsius and converts raw 16-bit Lepton value to Celsius.
float cal_offset_celsius(bool radiometric, float ambC, float slope, float comp);
float raw_to_celsius(uint16_t rawValue, bool radiometric, float ambC, float slope, float comp);
uint16_t celsius_to_raw(float tempC, bool radiometric, float ambC, float slope, float comp);

// Stable additive calibration compensation in Celsius (eliminates Fahrenheit oscillation).
// Returns the updated, clamped calComp in Celsius.
float compensate_calib_step(
	float spotC,
	uint16_t minRaw,
	uint16_t maxRaw,
	float ambC,
	float slope,
	float currentComp);

// Validate an EEPROM preset's raw limits & calComp before loading.
bool preset_valid(uint16_t minRaw, uint16_t maxRaw, float comp, bool radiometric);

// FLIR Lepton VoSPI CCITT CRC-16 verification (poly 0x1021, init 0x0000).
bool vospi_packet_crc_ok(const uint8_t packet[164]);

// Decides per packet whether a failed CRC rejects it. Only a sensor that never sends valid CRCs
// is trusted without them (after 32 straight failures); once 60 packets (one segment) passed
// CRC, a desync burst can no longer switch checking off.
static constexpr uint8_t kVospiCrcBypassAfter = 32;
static constexpr uint8_t kVospiCrcTrustedAfter = 60;
struct VospiCrcGate {
	uint8_t consecutive_fails = 0;
	uint8_t valid_packets = 0;
	bool bypass = false;
};
bool vospi_crc_gate_accept(VospiCrcGate& g, bool crc_ok);

// MLX90614 SMBus PEC: decides per read whether a PEC mismatch rejects it. If the PEC has never
// matched this session, checking stops after 10 failing reads in a row, so a board whose PEC
// never matches does not freeze the spot value; once it has matched, checking never stops.
static constexpr uint8_t kPecGiveUpAfter = 10;
struct PecGate {
	uint8_t fails_in_row = 0;
	bool ever_matched = false;
	bool off = false;
};
bool pec_gate_accept(PecGate& g, bool pec_ok);

// True symmetric 3x3 integer filters using a 2-row rolling line buffer (zero float).
void gaussian_filter_160x120(uint16_t* buf);
void box_filter_160x120(uint16_t* buf);

// Precompute RGB565 LUT from 3-byte RGB888 colormap.
void build_rgb565_lut(const uint8_t* rgbMap, int16_t elements, uint16_t outLut[256]);

// Map a raw 16-bit Lepton pixel to [0, colorElements - 1] safely even when maxVal <= minVal.
uint8_t map_raw_to_lut_index(uint16_t raw, uint16_t minVal, uint16_t maxVal, int16_t colorElements);

// Format float with 2 decimal places safely (handles -0.50, NaN, Inf, bounds).
void format_float_2dp(char* out, size_t outSize, float val);

// Clamp an integer temperature display string to safe bounds for colorbar/labels.
void format_temp_int(char* out, size_t outSize, float val);

// Fused single-pass min/max + position scan (halves buffer passes per frame).
struct MinMaxStats {
	uint16_t min_val = 65535;
	uint16_t max_val = 0;
	uint16_t min_pos = 0;
	uint16_t max_pos = 0;
};
// Skips raw 0; returns false (out left at its 65535/0 defaults) when no pixel is non-zero
bool scan_min_max(const uint16_t* buf, size_t count, MinMaxStats& out);

// Fast integer RGB565 alpha blend (alpha_num_of_8 in 0..8).
uint16_t blend_rgb565(uint16_t bg, uint16_t fg, uint8_t alpha_num_of_8);

// Fast resize + center for combined visual/thermal alignment using memmove (O(W*H) instead of O(shift*W*H)).
void resize_and_center_u16(uint16_t* buf, int w, int h, float factor, uint16_t fill_pixel = 0xFFFFu);

// Bulk BMP 640px row expansion helpers (little-endian RGB565, 1280 bytes/row).
void bmp_expand_row_160_to_640(const uint16_t* src_row_160, uint8_t* dst_1280);
void bmp_expand_row_320_to_640(const uint16_t* src_row_320, uint8_t* dst_1280);

// Bulk big-endian 16-bit pack/unpack for lossless V1/V2/V3/V4 .DAT I/O.
void pack_be16_row(const uint16_t* src, uint8_t* dst, size_t count);
void unpack_be16_row(const uint8_t* src, uint16_t* dst, size_t count);

// Radiometric emissivity percentage (10..100%) <-> FLIR Lepton Q3.13 fixed-point (819..8192).
uint16_t emissivity_pct_to_q313(uint8_t pct);
uint8_t q313_to_emissivity_pct(uint16_t q313);

// LiPo state of charge in 10 % steps from cell voltage; -1 below 3.0 V (no or broken battery).
int lipo_percent(float volts);

// Battery gauge: smooths ADC noise and load sag; while discharging the percentage never rises.
// A USB plug change or an explicit reset re-seeds it.
struct BatteryGauge {
	float filtered_v = 0.0f;
	int8_t last_pct = -2;  // -2 = no reading yet
	bool last_usb = false;
};
int battery_gauge_update(BatteryGauge& g, float volts, bool usb, bool reset);

// Hot/cold level is kept in whole display degrees (°C or °F); protocol v2 carries 0.1 °C.
int16_t hot_cold_level_to_c10(int16_t level, bool fahrenheit);
int16_t hot_cold_level_from_c10(int16_t c10, bool fahrenheit);

// SD names are YYYYMMDDhhmmss; the gallery Find indexes arrays with these fields.
bool timestamp_fields_valid(int month, int day, int hour, int minute, int second);

}  // namespace v2_core

#endif /* V2_CORE_H */
