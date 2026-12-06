/*
 * Host unit tests for DIY-Thermocam V1/V2 Firmware 2.4.9 (v2_core + bug regression suite)
 */

#include <assert.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include <globaldefines.h>
#include <v2_core.h>

static int g_passed = 0;

#define RUN_TEST(fn) do { fn(); g_passed++; printf("  PASS: %s\n", #fn); } while (0)

static void test_lepton_version_constants_distinct() {
	assert(leptonVersion_2_0_shutter != leptonVersion_3_0_shutter);
	assert(leptonVersion_2_5_shutter != leptonVersion_3_5_shutter);
	assert(leptonVersion_2_5_shutter == 3);
	assert(leptonVersion_3_5_shutter == 4);
	assert(fwVersion == 254);
	assert(eeprom_uiTheme == 202);
	assert(eeprom_uiTheme > eeprom_radParamsData + 15);
	assert(eeprom_uiTheme < eeprom_fwVersion);
}

static void test_compensate_calib_stability_fahrenheit_and_celsius() {
	// Reproduce Ron Brown's scenario: non-radiometric Lepton in Fahrenheit mode,
	// room temp ~20 C (68 F), scene span 10..15 C (50..59 F).
	// In 2.4.8 this exploded exponentially by -1.8x per frame to +-28,743!
	const float ambC = 22.0f;
	const float slope = 0.03f;
	const uint16_t minRaw = 7800; // ~10.2 C with comp=0
	const uint16_t maxRaw = 7960; // ~15.0 C with comp=0
	const float spotF = 68.17f;
	const float spotC = v2_core::fahrenheit_to_celsius(spotF); // ~20.09 C

	float comp = 0.0f;
	for (int frame = 0; frame < 500; frame++) {
		comp = v2_core::compensate_calib_step(spotC, minRaw, maxRaw, ambC, slope, comp);
		assert(isfinite(comp));
		assert(comp >= v2_core::kCalCompMinC && comp <= v2_core::kCalCompMaxC);
	}
	// After converging, maxC must bracket spotC within 1 C (and stay stable, zero oscillation)
	float minC = v2_core::raw_to_celsius(minRaw, false, ambC, slope, comp);
	float maxC = v2_core::raw_to_celsius(maxRaw, false, ambC, slope, comp);
	assert(spotC >= minC - 1.05f && spotC <= maxC + 1.05f);
	// One more step must not change comp at all
	float compNext = v2_core::compensate_calib_step(spotC, minRaw, maxRaw, ambC, slope, comp);
	assert(fabsf(compNext - comp) < 1e-5f);

	// Also test when spot is colder than minRaw
	float coldComp = 0.0f;
	for (int frame = 0; frame < 200; frame++) {
		coldComp = v2_core::compensate_calib_step(-10.0f, minRaw, maxRaw, ambC, slope, coldComp);
	}
	float coldMinC = v2_core::raw_to_celsius(minRaw, false, ambC, slope, coldComp);
	assert(fabsf(coldMinC - (-10.0f)) < 1.05f);

	// Clamping on extreme/invalid spot readings
	assert(v2_core::compensate_calib_step(NAN, minRaw, maxRaw, ambC, slope, 5.0f) == 5.0f);
	assert(v2_core::compensate_calib_step(9999.0f, minRaw, maxRaw, ambC, slope, 5.0f) == 5.0f);
	// Invalid raw range (minRaw >= maxRaw, e.g. uninitialized 65535..0) must be a no-op
	assert(v2_core::compensate_calib_step(20.0f, 65535, 0, ambC, slope, 2.0f) == 2.0f);
	assert(v2_core::compensate_calib_step(20.0f, 8000, 8000, ambC, slope, 2.0f) == 2.0f);
}

static void test_preset_and_calibration_validation() {
	// Corrupt Preset 1 from Ron's screenshot: calComp ~ +28710 C
	assert(!v2_core::preset_valid(8100, 8200, 28710.0f, false));
	assert(!v2_core::preset_valid(8100, 8200, NAN, false));
	assert(!v2_core::preset_valid(8100, 8200, INFINITY, false));
	assert(!v2_core::preset_valid(8200, 8100, 0.0f, false));
	assert(!v2_core::preset_valid(0, 8200, 0.0f, false));
	assert(v2_core::preset_valid(8100, 8200, 5.5f, false));
	// Radiometric Lepton ignores calComp
	assert(v2_core::preset_valid(29000, 31000, NAN, true));

	assert(!v2_core::cal_slope_valid(0.0f));
	assert(!v2_core::cal_slope_valid(-0.03f));
	assert(!v2_core::cal_slope_valid(NAN));
	assert(!v2_core::cal_slope_valid(5.0f));
	assert(v2_core::cal_slope_valid(0.01f));
	assert(v2_core::cal_slope_valid(0.03f));
	assert(v2_core::cal_slope_valid(0.1f));
}

static void test_temp_to_raw_roundtrip_and_clamping() {
	// Radiometric high gain (0.01 K/LSB)
	uint16_t raw25 = v2_core::celsius_to_raw(25.0f, true, 0.0f, 0.01f, 0.0f);
	assert(raw25 == 29815u);
	assert(fabsf(v2_core::raw_to_celsius(raw25, true, 0.0f, 0.01f, 0.0f) - 25.0f) < 0.02f);

	// Radiometric low gain (0.1 K/LSB)
	uint16_t raw400 = v2_core::celsius_to_raw(400.0f, true, 0.0f, 0.1f, 0.0f);
	assert(raw400 == 6732u);
	assert(fabsf(v2_core::raw_to_celsius(raw400, true, 0.0f, 0.1f, 0.0f) - 400.0f) < 0.15f);

	// Clamping prevents uint16 underflow/overflow
	assert(v2_core::celsius_to_raw(-500.0f, true, 0.0f, 0.01f, 0.0f) == 0u);
	assert(v2_core::celsius_to_raw(5000.0f, true, 0.0f, 0.01f, 0.0f) == 65535u);
}

static uint16_t compute_ref_crc(const uint8_t pkt[164]) {
	uint16_t crc = 0x0000;
	for (int i = 0; i < 164; i++) {
		uint8_t b = pkt[i];
		if (i == 0) b &= 0x0Fu;
		else if (i == 2 || i == 3) b = 0x00u;
		crc ^= static_cast<uint16_t>(b) << 8;
		for (int bit = 0; bit < 8; bit++) {
			crc = (crc & 0x8000u) ? static_cast<uint16_t>((crc << 1) ^ 0x1021u) : static_cast<uint16_t>(crc << 1);
		}
	}
	return crc;
}

static void test_vospi_crc16() {
	uint8_t pkt[164];
	for (int i = 0; i < 164; i++) pkt[i] = static_cast<uint8_t>((i * 37 + 11) & 0xFF);
	pkt[0] = 0x30; // segment 3 in upper nibble (must be masked to 0 for CRC!)
	pkt[1] = 20;
	uint16_t crc = compute_ref_crc(pkt);
	pkt[2] = static_cast<uint8_t>(crc >> 8);
	pkt[3] = static_cast<uint8_t>(crc & 0xFF);
	assert(v2_core::vospi_packet_crc_ok(pkt));

	// Flip a single bit in pixel payload -> must reject!
	pkt[80] ^= 0x01;
	assert(!v2_core::vospi_packet_crc_ok(pkt));
}

static void test_integer_filters_symmetric_and_no_overflow() {
	static uint16_t buf[160 * 120];
	// Constant 65535 must remain 65535 without uint32 overflow
	for (int i = 0; i < 160 * 120; i++) buf[i] = 65535u;
	v2_core::gaussian_filter_160x120(buf);
	assert(buf[60 * 160 + 80] == 65535u);
	v2_core::box_filter_160x120(buf);
	assert(buf[60 * 160 + 80] == 65535u);

	// Impulse response of gaussian must be symmetric (not directional like old in-place filter!)
	memset(buf, 0, sizeof(buf));
	buf[60 * 160 + 80] = 16000u;
	v2_core::gaussian_filter_160x120(buf);
	assert(buf[60 * 160 + 80] == 4000u); // 4/16
	assert(buf[60 * 160 + 79] == 2000u); // 2/16
	assert(buf[60 * 160 + 81] == 2000u); // 2/16 (symmetric!)
	assert(buf[59 * 160 + 80] == 2000u);
	assert(buf[61 * 160 + 80] == 2000u);
	assert(buf[59 * 160 + 79] == 1000u); // 1/16
	assert(buf[61 * 160 + 81] == 1000u); // 1/16 (symmetric!)
}

static void test_lut_mapping_and_divide_by_zero_safety() {
	// Zero-span (min == max) and inverted span (min > max) must not crash or exceed bounds
	assert(v2_core::map_raw_to_lut_index(8000, 8000, 8000, 256) == 0u);
	assert(v2_core::map_raw_to_lut_index(8001, 8000, 8000, 256) == 255u);
	assert(v2_core::map_raw_to_lut_index(8000, 9000, 8000, 224) == 0u);
	assert(v2_core::map_raw_to_lut_index(8500, 8000, 9000, 256) == 127u);
	assert(v2_core::map_raw_to_lut_index(9000, 8000, 9000, 224) == 223u);

	uint8_t rgb[6] = { 255, 0, 0, 0, 255, 0 };
	uint16_t lut[256];
	v2_core::build_rgb565_lut(rgb, 2, lut);
	assert(lut[0] == 0xF800u);
	assert(lut[1] == 0x07E0u);
	assert(lut[255] == 0x07E0u);
}

static void test_formatting_safety() {
	char buf[16];
	v2_core::format_float_2dp(buf, sizeof(buf), -0.50f);
	assert(strcmp(buf, "-0.50") == 0);
	v2_core::format_float_2dp(buf, sizeof(buf), 68.17f);
	assert(strcmp(buf, "68.17") == 0);
	v2_core::format_float_2dp(buf, sizeof(buf), NAN);
	assert(strcmp(buf, " -- ") == 0);

	v2_core::format_temp_int(buf, sizeof(buf), 25.6f);
	assert(strcmp(buf, "26") == 0);
	v2_core::format_temp_int(buf, sizeof(buf), -12.4f);
	assert(strcmp(buf, "-12") == 0);
	v2_core::format_temp_int(buf, sizeof(buf), 50000.0f);
	assert(strcmp(buf, "9999") == 0);
	v2_core::format_temp_int(buf, sizeof(buf), NAN);
	assert(strcmp(buf, "---") == 0);
}

static void test_scan_min_max_single_pass() {
	uint16_t frame[160 * 120];
	for (size_t i = 0; i < 19200; ++i) frame[i] = 29500u;
	frame[1234] = 27100u;
	frame[18000] = 34567u;

	v2_core::MinMaxStats st;
	v2_core::scan_min_max(frame, 19200u, st);
	assert(st.min_val == 27100u);
	assert(st.min_pos == 1234u);
	assert(st.max_val == 34567u);
	assert(st.max_pos == 18000u);
}

static void test_blend_rgb565_bounds_and_midpoint() {
	// alpha 0 -> background unchanged; alpha 8 -> foreground exact
	assert(v2_core::blend_rgb565(0xF800u, 0x001Fu, 0u) == 0xF800u);
	assert(v2_core::blend_rgb565(0xF800u, 0x001Fu, 8u) == 0x001Fu);
	assert(v2_core::blend_rgb565(0xF800u, 0x001Fu, 99u) == 0x001Fu);
	// 50/50 white over black
	uint16_t mid = v2_core::blend_rgb565(0x0000u, 0xFFFFu, 4u);
	assert(((mid >> 11) & 0x1Fu) == 15u);
	assert(((mid >> 5) & 0x3Fu) == 31u);
	assert((mid & 0x1Fu) == 15u);
}

static void test_resize_and_center_fast_matches_expected() {
	uint16_t buf[160 * 120];
	for (int y = 0; y < 120; ++y)
		for (int x = 0; x < 160; ++x)
			buf[y * 160 + x] = static_cast<uint16_t>(1000 + y * 10 + (x / 10));

	v2_core::resize_and_center_u16(buf, 160, 120, 0.8f, 0xFFFFu);
	// Corners must be filled with 0xFFFF (16px border left/right, 12px border top/bottom)
	assert(buf[0] == 0xFFFFu);
	assert(buf[159] == 0xFFFFu);
	assert(buf[119 * 160] == 0xFFFFu);
	assert(buf[119 * 160 + 159] == 0xFFFFu);
	// Center pixel must contain valid downscaled image data (not fill pixel)
	assert(buf[60 * 160 + 80] != 0xFFFFu);
	assert(buf[60 * 160 + 80] >= 1000u && buf[60 * 160 + 80] < 3000u);

	// Factor 1.0 is a safe no-op
	uint16_t orig = buf[60 * 160 + 80];
	v2_core::resize_and_center_u16(buf, 160, 120, 1.0f, 0xFFFFu);
	assert(buf[60 * 160 + 80] == orig);
}

static void test_bmp_row_expansion_and_be16_roundtrip() {
	uint16_t row160[160];
	for (int i = 0; i < 160; ++i) row160[i] = static_cast<uint16_t>(0x1200u + i);
	uint8_t bmp1280[1280];
	v2_core::bmp_expand_row_160_to_640(row160, bmp1280);
	// Pixel 5 repeated 4 times in little-endian at bytes 40..47
	for (int rep = 0; rep < 4; ++rep) {
		assert(bmp1280[5 * 8 + rep * 2] == 0x05u);
		assert(bmp1280[5 * 8 + rep * 2 + 1] == 0x12u);
	}

	uint16_t row320[320];
	for (int i = 0; i < 320; ++i) row320[i] = static_cast<uint16_t>(0xA500u + (i & 0xFF));
	v2_core::bmp_expand_row_320_to_640(row320, bmp1280);
	for (int rep = 0; rep < 2; ++rep) {
		assert(bmp1280[10 * 4 + rep * 2] == 0x0Au);
		assert(bmp1280[10 * 4 + rep * 2 + 1] == 0xA5u);
	}

	// Big-endian .DAT pack/unpack roundtrip
	uint8_t be[320];
	uint16_t out[160];
	v2_core::pack_be16_row(row160, be, 160u);
	assert(be[0] == 0x12u && be[1] == 0x00u);
	assert(be[10] == 0x12u && be[11] == 0x05u);
	v2_core::unpack_be16_row(be, out, 160u);
	assert(memcmp(row160, out, sizeof(row160)) == 0);
}

static void test_emissivity_q313_roundtrip() {
	assert(v2_core::emissivity_pct_to_q313(100) == 8192u);
	assert(v2_core::emissivity_pct_to_q313(95) == 7782u);
	assert(v2_core::emissivity_pct_to_q313(50) == 4096u);
	assert(v2_core::emissivity_pct_to_q313(10) == 819u);
	assert(v2_core::emissivity_pct_to_q313(0) == 819u);   // clamped to 10%
	assert(v2_core::emissivity_pct_to_q313(200) == 8192u); // clamped to 100%

	for (uint8_t p = 10; p <= 100; ++p) {
		uint16_t q = v2_core::emissivity_pct_to_q313(p);
		assert(v2_core::q313_to_emissivity_pct(q) == p);
	}
	// Out-of-range Q3.13 falls back safely to 100%
	assert(v2_core::q313_to_emissivity_pct(0) == 100u);
	assert(v2_core::q313_to_emissivity_pct(9000) == 100u);
}

static void test_battery_gauge_and_name_ranges() {
	assert(v2_core::lipo_percent(4.20f) == 100);
	assert(v2_core::lipo_percent(3.80f) == 50);
	assert(v2_core::lipo_percent(3.50f) == 0);
	assert(v2_core::lipo_percent(2.90f) == -1);
	v2_core::BatteryGauge g;
	assert(v2_core::battery_gauge_update(g, 3.85f, false, false) == 60);
	assert(v2_core::battery_gauge_update(g, 3.70f, false, false) == 40);   // damped sag
	assert(v2_core::battery_gauge_update(g, 3.95f, false, false) == 40);   // no rise on battery
	assert(v2_core::battery_gauge_update(g, 4.02f, true, false) == 90);    // USB re-seeds
	assert(v2_core::battery_gauge_update(g, 4.00f, false, true) == 90);    // calibration re-seeds
	assert(v2_core::hot_cold_level_to_c10(35, false) == 350);
	assert(v2_core::hot_cold_level_to_c10(95, true) == 350);
	assert(v2_core::hot_cold_level_from_c10(355, false) == 36);
	assert(v2_core::hot_cold_level_from_c10(350, true) == 95);
	assert(v2_core::timestamp_fields_valid(12, 31, 23, 59, 59));
	assert(!v2_core::timestamp_fields_valid(0, 1, 0, 0, 0));
	assert(!v2_core::timestamp_fields_valid(13, 1, 0, 0, 0));
	assert(!v2_core::timestamp_fields_valid(1, 32, 0, 0, 0));
	assert(!v2_core::timestamp_fields_valid(1, 1, 24, 0, 0));
	assert(!v2_core::timestamp_fields_valid(1, 1, 0, 60, 0));
	assert(!v2_core::timestamp_fields_valid(1, 1, 0, 0, 60));
}

// A healthy Lepton loses sync now and then; every garbled packet of that burst fails CRC.
// The burst must not switch CRC checking off, or later bit errors reach the frame and the
// colour-scale min/max and hotspot labels jump for a frame.
static void test_vospi_crc_gate_survives_desync_burst() {
	v2_core::VospiCrcGate g;
	for (int i = 0; i < 240; ++i) assert(v2_core::vospi_crc_gate_accept(g, true));
	for (int i = 0; i < 40; ++i) assert(!v2_core::vospi_crc_gate_accept(g, false));
	assert(!v2_core::vospi_crc_gate_accept(g, false)); // corrupted packet after resync
	assert(v2_core::vospi_crc_gate_accept(g, true));
	assert(!v2_core::vospi_crc_gate_accept(g, false));

	// Garbage before the first valid packet (start-up): once valid CRCs arrive, checking resumes.
	v2_core::VospiCrcGate boot;
	for (int i = 0; i < 40; ++i) v2_core::vospi_crc_gate_accept(boot, false);
	for (int i = 0; i < 240; ++i) assert(v2_core::vospi_crc_gate_accept(boot, true));
	assert(!v2_core::vospi_crc_gate_accept(boot, false));

	// A sensor that never sends a valid CRC is still accepted after 32 straight failures.
	v2_core::VospiCrcGate noCrc;
	for (int i = 0; i < 31; ++i) assert(!v2_core::vospi_crc_gate_accept(noCrc, false));
	assert(!v2_core::vospi_crc_gate_accept(noCrc, false));
	for (int i = 0; i < 100; ++i) assert(v2_core::vospi_crc_gate_accept(noCrc, false));
}

// Raw 0 is never a Lepton reading; live frames reject it per packet, but a damaged .DAT loaded in
// the gallery can contain zeros. They must not become min/max (shown as -273.15).
static void test_scan_min_max_skips_raw_zero() {
	static uint16_t buf[19200];
	for (int i = 0; i < 19200; ++i) buf[i] = 30000;
	buf[7] = 31000;
	for (int i = 0; i < 160; ++i) buf[800 + i] = 0;
	v2_core::MinMaxStats st;
	bool found = v2_core::scan_min_max(buf, 19200u, st);
	assert(st.min_val == 30000 && st.max_val == 31000 && st.max_pos == 7);
	assert(found);
	for (int i = 0; i < 19200; ++i) buf[i] = 0;
	v2_core::MinMaxStats none;
	assert(!v2_core::scan_min_max(buf, 19200u, none));
}

// MLX90614 PEC: a board whose PEC never matches stops being checked after 10 failing reads,
// but a sensor that has matched before keeps being checked through any burst of failures
// (ESD, connector), so a corrupted reading is never accepted.
static void test_pec_gate_gives_up_only_without_any_match() {
	v2_core::PecGate never;
	for (int i = 0; i < 9; ++i) assert(!v2_core::pec_gate_accept(never, false));
	assert(v2_core::pec_gate_accept(never, false)); // 10th: checking off
	assert(v2_core::pec_gate_accept(never, false));

	v2_core::PecGate good;
	assert(v2_core::pec_gate_accept(good, true));
	for (int i = 0; i < 40; ++i) assert(!v2_core::pec_gate_accept(good, false));
	assert(v2_core::pec_gate_accept(good, true));
	assert(!v2_core::pec_gate_accept(good, false));
}

int main() {
	printf("Running Firmware 2.54 host tests...\n");
	RUN_TEST(test_lepton_version_constants_distinct);
	RUN_TEST(test_compensate_calib_stability_fahrenheit_and_celsius);
	RUN_TEST(test_preset_and_calibration_validation);
	RUN_TEST(test_temp_to_raw_roundtrip_and_clamping);
	RUN_TEST(test_vospi_crc16);
	RUN_TEST(test_integer_filters_symmetric_and_no_overflow);
	RUN_TEST(test_lut_mapping_and_divide_by_zero_safety);
	RUN_TEST(test_formatting_safety);
	RUN_TEST(test_scan_min_max_single_pass);
	RUN_TEST(test_blend_rgb565_bounds_and_midpoint);
	RUN_TEST(test_resize_and_center_fast_matches_expected);
	RUN_TEST(test_bmp_row_expansion_and_be16_roundtrip);
	RUN_TEST(test_emissivity_q313_roundtrip);
	RUN_TEST(test_battery_gauge_and_name_ranges);
	RUN_TEST(test_vospi_crc_gate_survives_desync_burst);
	RUN_TEST(test_scan_min_max_skips_raw_zero);
	RUN_TEST(test_pec_gate_gives_up_only_without_any_match);
	printf("All %d tests passed!\n", g_passed);
	return 0;
}
