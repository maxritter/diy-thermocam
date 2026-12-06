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

#include <math.h>
#include <stdio.h>
#include <string.h>
#include <v2_core.h>

namespace v2_core {

static const uint16_t kCrc16CcittLut[256] = {
	0x0000, 0x1021, 0x2042, 0x3063, 0x4084, 0x50A5, 0x60C6, 0x70E7,
	0x8108, 0x9129, 0xA14A, 0xB16B, 0xC18C, 0xD1AD, 0xE1CE, 0xF1EF,
	0x1231, 0x0210, 0x3273, 0x2252, 0x52B5, 0x4294, 0x72F7, 0x62D6,
	0x9339, 0x8318, 0xB37B, 0xA35A, 0xD3BD, 0xC39C, 0xF3FF, 0xE3DE,
	0x2462, 0x3443, 0x0420, 0x1401, 0x64E6, 0x74C7, 0x44A4, 0x5485,
	0xA56A, 0xB54B, 0x8528, 0x9509, 0xE5EE, 0xF5CF, 0xC5AC, 0xD58D,
	0x3653, 0x2672, 0x1611, 0x0630, 0x76D7, 0x66F6, 0x5695, 0x46B4,
	0xB75B, 0xA77A, 0x9719, 0x8738, 0xF7DF, 0xE7FE, 0xD79D, 0xC7BC,
	0x48C4, 0x58E5, 0x6886, 0x78A7, 0x0840, 0x1861, 0x2802, 0x3823,
	0xC9CC, 0xD9ED, 0xE98E, 0xF9AF, 0x8948, 0x9969, 0xA90A, 0xB92B,
	0x5AF5, 0x4AD4, 0x7AB7, 0x6A96, 0x1A71, 0x0A50, 0x3A33, 0x2A12,
	0xDBFD, 0xCBDC, 0xFBBF, 0xEB9E, 0x9B79, 0x8B58, 0xBB3B, 0xAB1A,
	0x6CA6, 0x7C87, 0x4CE4, 0x5CC5, 0x2C22, 0x3C03, 0x0C60, 0x1C41,
	0xEDAE, 0xFD8F, 0xCDEC, 0xDDCD, 0xAD2A, 0xBD0B, 0x8D68, 0x9D49,
	0x7E97, 0x6EB6, 0x5ED5, 0x4EF4, 0x3E13, 0x2E32, 0x1E51, 0x0E70,
	0xFF9F, 0xEFBE, 0xDFDD, 0xCFFC, 0xBF1B, 0xAF3A, 0x9F59, 0x8F78,
	0x9188, 0x81A9, 0xB1CA, 0xA1EB, 0xD10C, 0xC12D, 0xF14E, 0xE16F,
	0x1080, 0x00A1, 0x30C2, 0x20E3, 0x5004, 0x4025, 0x7046, 0x6067,
	0x83B9, 0x9398, 0xA3FB, 0xB3DA, 0xC33D, 0xD31C, 0xE37F, 0xF35E,
	0x02B1, 0x1290, 0x22F3, 0x32D2, 0x4235, 0x5214, 0x6277, 0x7256,
	0xB5EA, 0xA5CB, 0x95A8, 0x8589, 0xF56E, 0xE54F, 0xD52C, 0xC50D,
	0x34E2, 0x24C3, 0x14A0, 0x0481, 0x7466, 0x6447, 0x5424, 0x4405,
	0xA7DB, 0xB7FA, 0x8799, 0x97B8, 0xE75F, 0xF77E, 0xC71D, 0xD73C,
	0x26D3, 0x36F2, 0x0691, 0x16B0, 0x6657, 0x7676, 0x4615, 0x5634,
	0xD94C, 0xC96D, 0xF90E, 0xE92F, 0x99C8, 0x89E9, 0xB98A, 0xA9AB,
	0x5844, 0x4865, 0x7806, 0x6827, 0x18C0, 0x08E1, 0x3882, 0x28A3,
	0xCB7D, 0xDB5C, 0xEB3F, 0xFB1E, 0x8BF9, 0x9BD8, 0xABBB, 0xBB9A,
	0x4A75, 0x5A54, 0x6A37, 0x7A16, 0x0AF1, 0x1AD0, 0x2AB3, 0x3A92,
	0xFD2E, 0xED0F, 0xDD6C, 0xCD4D, 0xBDAA, 0xAD8B, 0x9DE8, 0x8DC9,
	0x7C26, 0x6C07, 0x5C64, 0x4C45, 0x3CA2, 0x2C83, 0x1CE0, 0x0CC1,
	0xEF1F, 0xFF3E, 0xCF5D, 0xDF7C, 0xAF9B, 0xBFBA, 0x8FD9, 0x9FF8,
	0x6E17, 0x7E36, 0x4E55, 0x5E74, 0x2E93, 0x3EB2, 0x0ED1, 0x1EF0
};

float celsius_to_fahrenheit(float tc) {
	return (9.0f / 5.0f) * tc + 32.0f;
}

float fahrenheit_to_celsius(float tf) {
	return (tf - 32.0f) * (5.0f / 9.0f);
}

bool cal_slope_valid(float slope) {
	return isfinite(slope) && (slope >= kCalSlopeMin) && (slope <= kCalSlopeMax);
}

bool cal_comp_valid(float comp) {
	return isfinite(comp) && (comp >= kCalCompMinC) && (comp <= kCalCompMaxC);
}

float clamp_cal_comp(float comp) {
	if (!isfinite(comp)) return 0.0f;
	if (comp < kCalCompMinC) return kCalCompMinC;
	if (comp > kCalCompMaxC) return kCalCompMaxC;
	return comp;
}

float cal_offset_celsius(bool radiometric, float ambC, float slope, float comp) {
	if (radiometric) {
		return -273.15f;
	}
	float s = cal_slope_valid(slope) ? slope : kCalStdSlope;
	float a = (isfinite(ambC) && ambC >= -40.0f && ambC <= 125.0f) ? ambC : 25.0f;
	float c = clamp_cal_comp(comp);
	return a - (s * 8192.0f) + c;
}

float raw_to_celsius(uint16_t rawValue, bool radiometric, float ambC, float slope, float comp) {
	float s = cal_slope_valid(slope) ? slope : (radiometric ? 0.01f : kCalStdSlope);
	float offset = cal_offset_celsius(radiometric, ambC, s, comp);
	return (s * static_cast<float>(rawValue)) + offset;
}

uint16_t celsius_to_raw(float tempC, bool radiometric, float ambC, float slope, float comp) {
	float s = cal_slope_valid(slope) ? slope : (radiometric ? 0.01f : kCalStdSlope);
	float offset = cal_offset_celsius(radiometric, ambC, s, comp);
	float raw = (tempC - offset) / s;
	if (!isfinite(raw) || raw <= 0.0f) return 0u;
	if (raw >= 65535.0f) return 65535u;
	return static_cast<uint16_t>(lroundf(raw));
}

float compensate_calib_step(
	float spotC,
	uint16_t minRaw,
	uint16_t maxRaw,
	float ambC,
	float slope,
	float currentComp) {
	float comp = clamp_cal_comp(currentComp);
	if (!isfinite(spotC) || spotC < -70.0f || spotC > 380.0f) {
		return comp;
	}
	if (minRaw >= maxRaw) {
		return comp;
	}

	float minC = raw_to_celsius(minRaw, false, ambC, slope, comp);
	float maxC = raw_to_celsius(maxRaw, false, ambC, slope, comp);

	// Additive adjustment in Celsius so the thermal span brackets spotC without oscillating.
	if (spotC < (minC - 1.0f)) {
		comp += (spotC - minC);
	} else if (spotC > (maxC + 1.0f)) {
		comp += (spotC - maxC);
	}

	return clamp_cal_comp(comp);
}

bool preset_valid(uint16_t minRaw, uint16_t maxRaw, float comp, bool radiometric) {
	if (minRaw == 0u || maxRaw == 0u || minRaw >= maxRaw) {
		return false;
	}
	if (!radiometric && !cal_comp_valid(comp)) {
		return false;
	}
	return true;
}

bool vospi_packet_crc_ok(const uint8_t packet[164]) {
	uint16_t expected = (static_cast<uint16_t>(packet[2]) << 8) | static_cast<uint16_t>(packet[3]);
	uint16_t crc = 0x0000u;

	uint8_t b0 = packet[0] & 0x0Fu;
	crc = (crc << 8) ^ kCrc16CcittLut[((crc >> 8) ^ b0) & 0xFFu];
	crc = (crc << 8) ^ kCrc16CcittLut[((crc >> 8) ^ packet[1]) & 0xFFu];
	// Bytes 2 and 3 (the CRC field itself) are treated as zero per FLIR Lepton IDD.
	crc = (crc << 8) ^ kCrc16CcittLut[(crc >> 8) & 0xFFu];
	crc = (crc << 8) ^ kCrc16CcittLut[(crc >> 8) & 0xFFu];

	for (int i = 4; i < 164; i++) {
		crc = (crc << 8) ^ kCrc16CcittLut[((crc >> 8) ^ packet[i]) & 0xFFu];
	}
	return crc == expected;
}

bool vospi_crc_gate_accept(VospiCrcGate& g, bool crc_ok) {
	if (crc_ok) {
		g.consecutive_fails = 0;
		if (g.valid_packets < kVospiCrcTrustedAfter) g.valid_packets++;
		// One segment of valid CRCs proves the sensor sends them: never bypass again
		if (g.valid_packets >= kVospiCrcTrustedAfter) g.bypass = false;
		return true;
	}
	if (g.bypass) return true;
	if (g.consecutive_fails < 255u) g.consecutive_fails++;
	if ((g.consecutive_fails >= kVospiCrcBypassAfter) && (g.valid_packets < kVospiCrcTrustedAfter))
		g.bypass = true;
	return false;
}

bool pec_gate_accept(PecGate& g, bool pec_ok) {
	if (pec_ok) {
		g.fails_in_row = 0;
		g.ever_matched = true;
		return true;
	}
	if (g.off) return true;
	if (g.fails_in_row < 255u) g.fails_in_row++;
	// Only a sensor whose PEC has never matched is read without it (e.g. another byte layout)
	if ((g.fails_in_row >= kPecGiveUpAfter) && !g.ever_matched) {
		g.off = true;
		return true;
	}
	return false;
}

void gaussian_filter_160x120(uint16_t* buf) {
	uint16_t prevRow[160];
	uint16_t curRow[160];
	memcpy(prevRow, &buf[0], sizeof(prevRow));
	memcpy(curRow, &buf[160], sizeof(curRow));

	for (int y = 1; y < 119; y++) {
		const uint16_t* nextRow = &buf[(y + 1) * 160];
		uint16_t* dstRow = &buf[y * 160];

		for (int x = 1; x < 159; x++) {
			uint32_t sum =
				static_cast<uint32_t>(prevRow[x - 1]) +
				(static_cast<uint32_t>(prevRow[x]) << 1) +
				static_cast<uint32_t>(prevRow[x + 1]) +
				(static_cast<uint32_t>(curRow[x - 1]) << 1) +
				(static_cast<uint32_t>(curRow[x]) << 2) +
				(static_cast<uint32_t>(curRow[x + 1]) << 1) +
				static_cast<uint32_t>(nextRow[x - 1]) +
				(static_cast<uint32_t>(nextRow[x]) << 1) +
				static_cast<uint32_t>(nextRow[x + 1]);
			dstRow[x] = static_cast<uint16_t>((sum + 8u) >> 4);
		}

		memcpy(prevRow, curRow, sizeof(prevRow));
		if (y < 118) {
			memcpy(curRow, nextRow, sizeof(curRow));
		}
	}
}

void box_filter_160x120(uint16_t* buf) {
	uint16_t prevRow[160];
	uint16_t curRow[160];
	memcpy(prevRow, &buf[0], sizeof(prevRow));
	memcpy(curRow, &buf[160], sizeof(curRow));

	for (int y = 1; y < 119; y++) {
		const uint16_t* nextRow = &buf[(y + 1) * 160];
		uint16_t* dstRow = &buf[y * 160];

		for (int x = 1; x < 159; x++) {
			uint32_t sum =
				static_cast<uint32_t>(prevRow[x - 1]) +
				static_cast<uint32_t>(prevRow[x]) +
				static_cast<uint32_t>(prevRow[x + 1]) +
				static_cast<uint32_t>(curRow[x - 1]) +
				static_cast<uint32_t>(curRow[x]) +
				static_cast<uint32_t>(curRow[x + 1]) +
				static_cast<uint32_t>(nextRow[x - 1]) +
				static_cast<uint32_t>(nextRow[x]) +
				static_cast<uint32_t>(nextRow[x + 1]);
			dstRow[x] = static_cast<uint16_t>((sum + 4u) / 9u);
		}

		memcpy(prevRow, curRow, sizeof(prevRow));
		if (y < 118) {
			memcpy(curRow, nextRow, sizeof(curRow));
		}
	}
}

void build_rgb565_lut(const uint8_t* rgbMap, int16_t elements, uint16_t outLut[256]) {
	if (!rgbMap || elements <= 0) {
		memset(outLut, 0, 256u * sizeof(uint16_t));
		return;
	}
	int16_t n = (elements > 256) ? 256 : elements;
	for (int16_t i = 0; i < n; i++) {
		uint8_t r = rgbMap[3 * i];
		uint8_t g = rgbMap[3 * i + 1];
		uint8_t b = rgbMap[3 * i + 2];
		outLut[i] = static_cast<uint16_t>((((r & 0xF8u) | (g >> 5)) << 8) | (((g & 0x1Cu) << 3) | (b >> 3)));
	}
	uint16_t last = outLut[n - 1];
	for (int16_t i = n; i < 256; i++) {
		outLut[i] = last;
	}
}

uint8_t map_raw_to_lut_index(uint16_t raw, uint16_t minVal, uint16_t maxVal, int16_t colorElements) {
	if (colorElements <= 1) return 0u;
	uint32_t maxIdx = static_cast<uint32_t>(colorElements - 1);
	if (raw <= minVal) return 0u;
	if (raw >= maxVal) return static_cast<uint8_t>(maxIdx);
	uint32_t span = static_cast<uint32_t>(maxVal - minVal);
	uint32_t idx = (static_cast<uint32_t>(raw - minVal) * maxIdx) / span;
	if (idx > maxIdx) idx = maxIdx;
	return static_cast<uint8_t>(idx);
}

void format_float_2dp(char* out, size_t outSize, float val) {
	if (!out || outSize == 0u) return;
	if (!isfinite(val)) {
		snprintf(out, outSize, " -- ");
		return;
	}
	if (val > 9999.99f) val = 9999.99f;
	if (val < -999.99f) val = -999.99f;

	int32_t scaled = static_cast<int32_t>(lroundf(val * 100.0f));
	bool neg = (scaled < 0);
	uint32_t mag = static_cast<uint32_t>(neg ? -scaled : scaled);
	uint32_t whole = mag / 100u;
	uint32_t frac = mag % 100u;
	if (neg) {
		snprintf(out, outSize, "-%lu.%02lu", static_cast<unsigned long>(whole), static_cast<unsigned long>(frac));
	} else {
		snprintf(out, outSize, "%lu.%02lu", static_cast<unsigned long>(whole), static_cast<unsigned long>(frac));
	}
}

void format_temp_int(char* out, size_t outSize, float val) {
	if (!out || outSize == 0u) return;
	if (!isfinite(val)) {
		snprintf(out, outSize, "---");
		return;
	}
	if (val > 9999.0f) val = 9999.0f;
	if (val < -999.0f) val = -999.0f;
	int32_t rounded = static_cast<int32_t>(lroundf(val));
	snprintf(out, outSize, "%ld", static_cast<long>(rounded));
}

bool scan_min_max(const uint16_t* buf, size_t count, MinMaxStats& out) {
	uint16_t mn = 65535u;
	uint16_t mx = 0u;
	uint16_t mnPos = 0u;
	uint16_t mxPos = 0u;
	bool found = false;
	if (buf && count > 0u) {
		for (size_t i = 0; i < count; ++i) {
			uint16_t v = buf[i];
			// Raw 0 is never a Lepton reading (e.g. a damaged .DAT): skip it
			if (v == 0u)
				continue;
			found = true;
			if (v < mn) {
				mn = v;
				mnPos = static_cast<uint16_t>(i);
			}
			if (v > mx) {
				mx = v;
				mxPos = static_cast<uint16_t>(i);
			}
		}
	}
	out.min_val = mn;
	out.max_val = mx;
	out.min_pos = mnPos;
	out.max_pos = mxPos;
	return found;
}

uint16_t blend_rgb565(uint16_t bg, uint16_t fg, uint8_t alpha_num_of_8) {
	uint32_t a = (alpha_num_of_8 > 8u) ? 8u : alpha_num_of_8;
	uint32_t inv = 8u - a;
	uint32_t sr = (fg >> 11) & 0x1Fu;
	uint32_t sg = (fg >> 5) & 0x3Fu;
	uint32_t sb = fg & 0x1Fu;
	uint32_t r = (sr * a + ((bg >> 11) & 0x1Fu) * inv) >> 3;
	uint32_t g = (sg * a + ((bg >> 5) & 0x3Fu) * inv) >> 3;
	uint32_t b = (sb * a + (bg & 0x1Fu) * inv) >> 3;
	return static_cast<uint16_t>((r << 11) | (g << 5) | b);
}

void resize_and_center_u16(uint16_t* buf, int w, int h, float factor, uint16_t fill_pixel) {
	if (!buf || w <= 0 || h <= 0) return;
	if (!isfinite(factor) || factor <= 0.0f) return;
	if (factor >= 1.0f) return;

	int newW = static_cast<int>(lroundf(factor * static_cast<float>(w)));
	int newH = static_cast<int>(lroundf(factor * static_cast<float>(h)));
	if (newW <= 0 || newH <= 0 || (newW >= w && newH >= h)) return;
	if (newW > w) newW = w;
	if (newH > h) newH = h;

	// Step 1: Nearest-neighbor downscale into top-left [0..newW) x [0..newH)
	// Safe in-place because x2 >= j and y2 >= i always holds when newW <= w and newH <= h.
	int x_ratio = ((w << 16) / newW) + 1;
	int y_ratio = ((h << 16) / newH) + 1;
	for (int i = 0; i < newH; ++i) {
		int y2 = (i * y_ratio) >> 16;
		if (y2 >= h) y2 = h - 1;
		const uint16_t* srcRow = &buf[y2 * w];
		uint16_t* dstRow = &buf[i * w];
		for (int j = 0; j < newW; ++j) {
			int x2 = (j * x_ratio) >> 16;
			if (x2 >= w) x2 = w - 1;
			dstRow[j] = srcRow[x2];
		}
	}

	// Step 2: Center vertically (bottom-up row copy) and horizontally in O(W*H)
	int rightMove = static_cast<int>(lroundf(static_cast<float>(w - newW) * 0.5f));
	int downMove = static_cast<int>(lroundf(static_cast<float>(h - newH) * 0.5f));
	if (rightMove < 0) rightMove = 0;
	if (rightMove + newW > w) rightMove = w - newW;
	if (downMove < 0) downMove = 0;
	if (downMove + newH > h) downMove = h - newH;

	// Fill bottom rows below downMove + newH
	for (int y = downMove + newH; y < h; ++y) {
		uint16_t* row = &buf[y * w];
		for (int x = 0; x < w; ++x) row[x] = fill_pixel;
	}

	// Copy scaled rows from bottom to top into their centered vertical/horizontal position
	for (int i = newH - 1; i >= 0; --i) {
		uint16_t* srcRow = &buf[i * w];
		uint16_t* dstRow = &buf[(i + downMove) * w];
		memmove(dstRow + rightMove, srcRow, static_cast<size_t>(newW) * sizeof(uint16_t));
		for (int x = 0; x < rightMove; ++x) dstRow[x] = fill_pixel;
		for (int x = rightMove + newW; x < w; ++x) dstRow[x] = fill_pixel;
	}

	// Fill top rows above downMove
	for (int y = 0; y < downMove; ++y) {
		uint16_t* row = &buf[y * w];
		for (int x = 0; x < w; ++x) row[x] = fill_pixel;
	}
}

void bmp_expand_row_160_to_640(const uint16_t* src_row_160, uint8_t* dst_1280) {
	if (!src_row_160 || !dst_1280) return;
	for (int x = 0; x < 160; ++x) {
		uint16_t px = src_row_160[x];
		uint8_t lo = static_cast<uint8_t>(px & 0xFFu);
		uint8_t hi = static_cast<uint8_t>(px >> 8);
		uint8_t* out = dst_1280 + (x * 8);
		out[0] = lo; out[1] = hi;
		out[2] = lo; out[3] = hi;
		out[4] = lo; out[5] = hi;
		out[6] = lo; out[7] = hi;
	}
}

void bmp_expand_row_320_to_640(const uint16_t* src_row_320, uint8_t* dst_1280) {
	if (!src_row_320 || !dst_1280) return;
	for (int x = 0; x < 320; ++x) {
		uint16_t px = src_row_320[x];
		uint8_t lo = static_cast<uint8_t>(px & 0xFFu);
		uint8_t hi = static_cast<uint8_t>(px >> 8);
		uint8_t* out = dst_1280 + (x * 4);
		out[0] = lo; out[1] = hi;
		out[2] = lo; out[3] = hi;
	}
}

void pack_be16_row(const uint16_t* src, uint8_t* dst, size_t count) {
	if (!src || !dst) return;
	for (size_t i = 0; i < count; ++i) {
		uint16_t v = src[i];
		dst[i * 2] = static_cast<uint8_t>(v >> 8);
		dst[i * 2 + 1] = static_cast<uint8_t>(v & 0xFFu);
	}
}

void unpack_be16_row(const uint8_t* src, uint16_t* dst, size_t count) {
	if (!src || !dst) return;
	for (size_t i = 0; i < count; ++i) {
		dst[i] = static_cast<uint16_t>((static_cast<uint16_t>(src[i * 2]) << 8) | src[i * 2 + 1]);
	}
}

uint16_t emissivity_pct_to_q313(uint8_t pct) {
	if (pct < 10u) pct = 10u;
	if (pct > 100u) pct = 100u;
	uint32_t q = (static_cast<uint32_t>(pct) * 8192u + 50u) / 100u;
	if (q < 82u) q = 82u;
	if (q > 8192u) q = 8192u;
	return static_cast<uint16_t>(q);
}

uint8_t q313_to_emissivity_pct(uint16_t q313) {
	if (q313 < 82u || q313 > 8192u) return 100u;
	uint32_t pct = (static_cast<uint32_t>(q313) * 100u + 4096u) / 8192u;
	if (pct < 1u) pct = 1u;
	if (pct > 100u) pct = 100u;
	return static_cast<uint8_t>(pct);
}

int lipo_percent(float v) {
	static const float kSteps[10] = {4.10f, 4.00f, 3.93f, 3.88f, 3.84f, 3.80f, 3.76f, 3.73f, 3.70f, 3.66f};
	for (int i = 0; i < 10; ++i) {
		if (v >= kSteps[i]) return 100 - i * 10;
	}
	return (v >= 3.00f) ? 0 : -1;
}

int battery_gauge_update(BatteryGauge& g, float volts, bool usb, bool reset) {
	const bool reseed = reset || g.last_pct == -2 || usb != g.last_usb || g.filtered_v <= 0.5f;
	if (reseed) {
		g.filtered_v = volts;
	} else {
		g.filtered_v += 0.35f * (volts - g.filtered_v);
	}
	int pct = lipo_percent(g.filtered_v);
	if (!reseed && !usb && g.last_pct >= 0 && pct > g.last_pct) {
		pct = g.last_pct;
	}
	g.last_pct = static_cast<int8_t>(pct);
	g.last_usb = usb;
	return pct;
}

static int16_t clamp_round_i16(float v) {
	if (v > 32767.0f) return 32767;
	if (v < -32768.0f) return -32768;
	return static_cast<int16_t>(lroundf(v));
}

int16_t hot_cold_level_to_c10(int16_t level, bool fahrenheit) {
	float c = fahrenheit ? (static_cast<float>(level) - 32.0f) / 1.8f : static_cast<float>(level);
	return clamp_round_i16(c * 10.0f);
}

int16_t hot_cold_level_from_c10(int16_t c10, bool fahrenheit) {
	float c = static_cast<float>(c10) / 10.0f;
	return clamp_round_i16(fahrenheit ? c * 1.8f + 32.0f : c);
}

bool timestamp_fields_valid(int month, int day, int hour, int minute, int second) {
	return month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour >= 0 && hour <= 23 &&
	       minute >= 0 && minute <= 59 && second >= 0 && second <= 59;
}

}  // namespace v2_core
