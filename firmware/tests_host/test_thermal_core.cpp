#include "tc_thermal_core.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <regex>
#include <string>
#include <vector>

using namespace tc_core;

void run_proto_v2_tests();

static void test_temp_and_float_format() {
	assert(std::fabs(celsius_to_fahrenheit(0.0f) - 32.0f) < 1e-4f);
	assert(std::fabs(celsius_to_fahrenheit(100.0f) - 212.0f) < 1e-4f);
	assert(std::fabs(fahrenheit_to_celsius(32.0f) - 0.0f) < 1e-4f);
	assert(std::fabs(raw_to_temp(29515, 0.01f, false) - 22.0f) < 1e-3f);
	assert(temp_to_raw(22.0f, 0.01f, false) == 29515);
	assert(temp_to_raw(-300.0f, 0.01f, false) == 0);
	assert(temp_to_raw(1000.0f, 0.01f, false) == 65535);

	char buf[16];
	format_float_2dp(buf, sizeof(buf), -0.45f);
	assert(std::strcmp(buf, "-0.45") == 0);
	format_float_2dp(buf, sizeof(buf), -0.05f);
	assert(std::strcmp(buf, "-0.05") == 0);
	format_float_2dp(buf, sizeof(buf), -0.004f);
	assert(std::strcmp(buf, "0.00") == 0);
	format_float_2dp(buf, sizeof(buf), -12.34f);
	assert(std::strcmp(buf, "-12.34") == 0);
	format_float_2dp(buf, sizeof(buf), 25.05f);
	assert(std::strcmp(buf, "25.05") == 0);
	format_float_2dp(buf, sizeof(buf), -0.999f);
	assert(std::strcmp(buf, "-1.00") == 0);

	// Integer colorbar label formatting (no "-0", safe rounding & extremes)
	format_temp_int(buf, sizeof(buf), -0.4f);
	assert(std::strcmp(buf, "0") == 0);
	format_temp_int(buf, sizeof(buf), -0.6f);
	assert(std::strcmp(buf, "-1") == 0);
	format_temp_int(buf, sizeof(buf), 24.5f);
	assert(std::strcmp(buf, "25") == 0);
	format_temp_int(buf, sizeof(buf), 123.6f);
	assert(std::strcmp(buf, "124") == 0);
	format_temp_int(buf, sizeof(buf), -100.4f);
	assert(std::strcmp(buf, "-100") == 0);
	format_temp_int(buf, sizeof(buf), NAN);
	assert(std::strcmp(buf, "---") == 0);

	// Radiometric scene emissivity percent <-> Lepton Q3.13 round-trip & clamping
	assert(emissivity_pct_to_q313(100) == 8192u);
	assert(emissivity_pct_to_q313(95) == 7782u);
	assert(emissivity_pct_to_q313(10) == 819u);
	assert(emissivity_pct_to_q313(0) == emissivity_pct_to_q313(10));
	assert(emissivity_pct_to_q313(150) == 8192u);
	assert(q313_to_emissivity_pct(8192u) == 100u);
	assert(q313_to_emissivity_pct(7782u) == 95u);
	assert(q313_to_emissivity_pct(819u) == 10u);
	assert(q313_to_emissivity_pct(82u) == 1u);
	assert(q313_to_emissivity_pct(0u) == 100u);
	assert(q313_to_emissivity_pct(65535u) == 100u);
	for (uint8_t pct = 10; pct <= 100; ++pct) {
		assert(q313_to_emissivity_pct(emissivity_pct_to_q313(pct)) == pct);
	}
}

static void test_lut_and_convert_colors() {
	uint8_t cmap[256 * 3];
	for (int i = 0; i < 256; ++i) {
		cmap[i * 3 + 0] = static_cast<uint8_t>(i);
		cmap[i * 3 + 1] = static_cast<uint8_t>(255 - i);
		cmap[i * 3 + 2] = static_cast<uint8_t>(i / 2);
	}
	uint16_t lut[256];
	build_rgb565_lut(cmap, 256, lut);
	assert(lut[0] == pack_rgb565(0, 255, 0));
	assert(lut[255] == pack_rgb565(255, 0, 127));

	// Guard min == max (must not divide by zero)
	uint16_t flat[8] = {30000, 30000, 30000, 30000, 30000, 30000, 30000, 30000};
	convert_colors_u16(flat, 8, 30000, 30000, lut, 256, 0, 0, 0xF800);
	for (int i = 0; i < 8; ++i) assert(flat[i] == lut[0]);

	// Normal linear ramp + hot highlight
	uint16_t ramp[5] = {29000, 29500, 30000, 30500, 31000};
	convert_colors_u16(ramp, 5, 29000, 31000, lut, 256, 2, 30800, 0xF800);
	assert(ramp[0] == lut[0]);
	assert(ramp[2] == lut[127] || ramp[2] == lut[128]);
	assert(ramp[4] == 0xF800);
}

static void test_filters_and_upscalers() {
	std::vector<uint16_t> small(SMALL_PIXELS, 30000);
	small[60 * SMALL_W + 80] = 31000;
	MinMaxStats st{};
	scan_min_max(small.data(), small.size(), st);
	assert(st.min_val == 30000 && st.max_val == 31000);
	assert(st.max_pos == 60 * SMALL_W + 80);

	std::vector<uint16_t> g = small;
	filter_gaussian_3x3(g.data(), SMALL_W, SMALL_H);
	assert(g[60 * SMALL_W + 80] == 30250); // (12*30000 + 4*31000)/16 = 30250
	assert(g[60 * SMALL_W + 81] == 30125); // (14*30000 + 2*31000)/16 = 30125

	std::vector<uint16_t> b = small;
	filter_box_3x3(b.data(), SMALL_W, SMALL_H);
	assert(b[60 * SMALL_W + 80] == 30111); // (8*30000 + 31000 + 4)/9 = 30111

	// Upscalers preserve constant fields and stay bounded on step edges
	std::vector<uint16_t> step(SMALL_PIXELS, 28000);
	for (int y = 0; y < SMALL_H; ++y)
		for (int x = 80; x < SMALL_W; ++x)
			step[y * SMALL_W + x] = 32000;

	std::vector<uint16_t> big_lin(BIG_PIXELS, 0), big_sharp(BIG_PIXELS, 0);
	upscale_bilinear_2x(step.data(), big_lin.data());
	upscale_sharp_2x(step.data(), big_sharp.data());
	for (int i = 0; i < BIG_PIXELS; ++i) {
		assert(big_lin[i] >= 28000 && big_lin[i] <= 32000);
		assert(big_sharp[i] >= 28000 && big_sharp[i] <= 32000);
	}
	assert(big_lin[0] == 28000 && big_lin[BIG_PIXELS - 1] == 32000);
	assert(big_sharp[0] == 28000 && big_sharp[BIG_PIXELS - 1] == 32000);
}

static void test_vospi_mapping_and_crc() {
	uint8_t pkt[164] = {};
	pkt[0] = 0x10; // seg 1 in top nibble
	pkt[1] = 20;   // line 20
	for (int c = 0; c < 80; ++c) {
		uint16_t v = static_cast<uint16_t>(1000 + c);
		pkt[4 + 2 * c] = static_cast<uint8_t>(v >> 8);
		pkt[5 + 2 * c] = static_cast<uint8_t>(v & 0xFF);
	}
	uint16_t crc = vospi_crc16(pkt);
	pkt[2] = static_cast<uint8_t>(crc >> 8);
	pkt[3] = static_cast<uint8_t>(crc & 0xFF);
	assert(vospi_packet_crc_ok(pkt));
	pkt[0] |= 0xA0; // top 4 bits masked out by VoSPI CRC spec
	assert(vospi_packet_crc_ok(pkt));
	pkt[50] ^= 0x01;
	assert(!vospi_packet_crc_ok(pkt));
	pkt[50] ^= 0x01;

	// Verify 256-entry LUT matches bitwise CRC-16/CCITT-XMODEM across all 256 byte values
	auto ref_crc = [](const uint8_t p[164]) -> uint16_t {
		uint16_t c = 0;
		for (int i = 0; i < 164; ++i) {
			uint8_t b = p[i];
			if (i == 0) b &= 0x0Fu;
			else if (i == 2 || i == 3) b = 0;
			c ^= static_cast<uint16_t>(b) << 8;
			for (int bit = 0; bit < 8; ++bit)
				c = (c & 0x8000u) ? static_cast<uint16_t>((c << 1) ^ 0x1021u) : static_cast<uint16_t>(c << 1);
		}
		return c;
	};
	assert(vospi_crc16(pkt) == ref_crc(pkt));
	for (int seed = 0; seed < 4; ++seed) {
		uint8_t p2[164];
		for (int i = 0; i < 164; ++i) p2[i] = static_cast<uint8_t>((i * 37 + seed * 73) & 0xFF);
		assert(vospi_crc16(p2) == ref_crc(p2));
	}

	// Verify all 8 mapping combos write in-bounds and place pixels at expected corners
	for (int is_l3 = 0; is_l3 <= 1; ++is_l3) {
		for (int rv = 0; rv <= 1; ++rv) {
			for (int rh = 0; rh <= 1; ++rh) {
				std::vector<uint16_t> buf(SMALL_PIXELS, 0);
				lepton_map_packet(pkt, 0, 1, is_l3 != 0, rv != 0, rh != 0, buf.data());
				if (is_l3 && !rv && !rh) {
					assert(buf[0] == 1000 && buf[79] == 1079);
				} else if (is_l3 && !rv && rh) {
					assert(buf[0] == 1079 && buf[79] == 1000);
				} else if (!is_l3 && !rv && !rh) {
					assert(buf[0] == 1000 && buf[1] == 1000 && buf[160] == 1000);
				}
			}
		}
	}
}

static void test_dat_roundtrip() {
	std::vector<uint16_t> orig(SMALL_PIXELS);
	for (int i = 0; i < SMALL_PIXELS; ++i) orig[i] = static_cast<uint16_t>(28000 + (i % 4000));

	DatImageMeta m{};
	m.is_lepton3 = true;
	m.min_val = 28000;
	m.max_val = 31999;
	m.spot_temp = 26.75f;
	m.color_scheme = 13;
	m.temp_format = 0;
	m.spot_enabled = 1;
	m.colorbar_enabled = 1;
	m.min_max_points = 3;
	m.cal_offset = -273.15f;
	m.cal_slope = 0.01f;
	m.has_temp_points = true;
	m.temp_points[0][0] = 1234;
	m.temp_points[0][1] = 29999;

	std::vector<uint8_t> raw(DAT_SIZE_LEPTON3_BIG);
	size_t n = dat_encode(raw.data(), raw.size(), orig.data(), m);
	assert(n == DAT_SIZE_LEPTON3_BIG);

	std::vector<uint16_t> dec(SMALL_PIXELS, 0);
	DatImageMeta dm{};
	assert(dat_decode(raw.data(), n, dec.data(), dm));
	assert(dec == orig);
	assert(dm.min_val == 28000 && dm.max_val == 31999);
	assert(std::fabs(dm.spot_temp - 26.75f) < 1e-4f);
	assert(dm.temp_points[0][0] == 1234 && dm.temp_points[0][1] == 29999);

	// Also verify Lepton 2.5 small (9621 B)
	m.is_lepton3 = false;
	m.has_temp_points = false;
	std::vector<uint8_t> raw2(DAT_SIZE_LEPTON2_SMALL);
	assert(dat_encode(raw2.data(), raw2.size(), orig.data(), m) == DAT_SIZE_LEPTON2_SMALL);
	assert(dat_decode(raw2.data(), raw2.size(), dec.data(), dm));
	assert(!dm.is_lepton3 && !dm.has_temp_points);
}

static void test_colormap_lengths() {
	std::ifstream cs_in("../src/general/colorschemes.cpp");
	assert(cs_in.good());
	std::string cs_src((std::istreambuf_iterator<char>(cs_in)), std::istreambuf_iterator<char>());
	std::ifstream th_in("../src/thermal/thermal.cpp");
	assert(th_in.good());
	std::string th_src((std::istreambuf_iterator<char>(th_in)), std::istreambuf_iterator<char>());

	std::regex case_re(R"(case colorScheme_(\w+):\s*colorMap = colorMap_(\w+);\s*colorElements = (\d+);)");
	int matched = 0;
	for (auto it = std::sregex_iterator(th_src.begin(), th_src.end(), case_re); it != std::sregex_iterator(); ++it) {
		std::string name = (*it)[2].str();
		int elems = std::stoi((*it)[3].str());
		assert(elems == 192 || elems == 224 || elems == 240 || elems == 256);
		size_t pos = cs_src.find("colorMap_" + name + "[]");
		assert(pos != std::string::npos);
		size_t open = cs_src.find('{', pos);
		size_t close = cs_src.find('}', open);
		assert(open != std::string::npos && close != std::string::npos);
		int commas = 0;
		for (size_t i = open; i < close; ++i) if (cs_src[i] == ',') ++commas;
		assert(commas + 1 >= elems * 3);
		++matched;
	}
	assert(matched == 19);
}

static void test_battery_gauge_and_limits() {
	// Same 10 % steps as the original getLipoPerc() table
	assert(lipo_percent(4.20f) == 100);
	assert(lipo_percent(4.10f) == 100);
	assert(lipo_percent(4.05f) == 90);
	assert(lipo_percent(3.80f) == 50);
	assert(lipo_percent(3.66f) == 10);
	assert(lipo_percent(3.50f) == 0);
	assert(lipo_percent(2.90f) == -1);
	assert(lipo_percent(0.0f) == -1);

	BatteryGauge g;
	// First reading seeds the filter directly
	assert(battery_gauge_update(g, 3.85f, false, false) == 60);
	// A single sag spike is damped: 3.85 -> 3.7975 V (40 %) instead of the raw 3.70 V (20 %)
	int p = battery_gauge_update(g, 3.70f, false, false);
	assert(p == 40);
	assert(std::fabs(g.filtered_v - 3.7975f) < 1e-4f);
	// Recovery after the sag must not raise the gauge while discharging
	assert(battery_gauge_update(g, 3.95f, false, false) == 40);
	assert(battery_gauge_update(g, 3.95f, false, false) == 40);
	// Plugging USB in re-seeds immediately and allows a rise
	assert(battery_gauge_update(g, 4.02f, true, false) == 90);
	// While charging the value follows the filter upward
	for (int i = 0; i < 10; ++i) battery_gauge_update(g, 4.15f, true, false);
	assert(g.last_pct == 100);
	// Unplugging re-seeds at the resting voltage
	assert(battery_gauge_update(g, 3.89f, false, false) == 70);
	// An explicit reset (calibration) re-seeds too
	assert(battery_gauge_update(g, 4.00f, false, true) == 90);
	// No battery stays -1 and does not latch a stale value
	BatteryGauge none;
	assert(battery_gauge_update(none, 0.2f, true, false) == -1);
	assert(battery_gauge_update(none, 0.2f, true, false) == -1);

	// Gain switch: 300 K is 30000 raw in high gain (0.01) and 3000 raw in low gain (0.1)
	assert(rescale_raw_for_slope(30000, 0.01f, 0.1f) == 3000);
	assert(rescale_raw_for_slope(3000, 0.1f, 0.01f) == 30000);
	assert(rescale_raw_for_slope(7000, 0.1f, 0.01f) == 65535);  // 700 K does not fit: clamp
	assert(rescale_raw_for_slope(30000, 0.01f, 0.01f) == 30000);
	assert(rescale_raw_for_slope(1234, 0.0f, 0.1f) == 1234);     // unknown slope: unchanged
	assert(is_known_tlinear_slope(0.01f) && is_known_tlinear_slope(0.1f));
	assert(!is_known_tlinear_slope(-273.15f) && !is_known_tlinear_slope(0.0f));

	// Hot/cold level: display degrees <-> protocol 0.1 °C, and unit switches
	assert(hot_cold_level_to_c10(35, false) == 350);
	assert(hot_cold_level_to_c10(95, true) == 350);     // 95 °F = 35 °C
	assert(hot_cold_level_to_c10(-10, false) == -100);
	assert(hot_cold_level_from_c10(350, false) == 35);
	assert(hot_cold_level_from_c10(355, false) == 36);  // rounds, does not truncate
	assert(hot_cold_level_from_c10(350, true) == 95);
	assert(hot_cold_level_from_c10(-100, true) == 14);
	assert(hot_cold_level_convert(40, false, true) == 104);
	assert(hot_cold_level_convert(104, true, false) == 40);
	assert(hot_cold_level_convert(40, false, false) == 40);
	assert(hot_cold_level_from_c10(hot_cold_level_to_c10(450, false), false) == 450);

	assert(timestamp_fields_valid(1, 1, 0, 0, 0));
	assert(timestamp_fields_valid(12, 31, 23, 59, 59));
	assert(!timestamp_fields_valid(0, 1, 0, 0, 0));   // month 00 -> months[-1]
	assert(!timestamp_fields_valid(13, 1, 0, 0, 0));
	assert(!timestamp_fields_valid(99, 99, 99, 99, 99));
	assert(!timestamp_fields_valid(1, 0, 0, 0, 0));
	assert(!timestamp_fields_valid(1, 32, 0, 0, 0));
	assert(!timestamp_fields_valid(1, 1, 24, 0, 0));
	assert(!timestamp_fields_valid(1, 1, 0, 60, 0));
	assert(!timestamp_fields_valid(1, 1, 0, 0, 60));

	assert(temp_limits_valid(100, 200));
	assert(!temp_limits_valid(200, 200));
	assert(!temp_limits_valid(300, 200));
	assert(!temp_limits_valid(0xFFFF, 0xFFFF));
}

// An all-zero VoSPI packet passes CRC-16 (it maps to line 0) and the spotmeter can answer 0.
// Raw 0 must never become a min/max or spot value: it would show as -273.15.
static void test_raw_zero_never_shown() {
	std::vector<uint16_t> small(SMALL_PIXELS, 30000);
	small[5] = 31000;
	for (int i = 0; i < 160; ++i) small[400 + i] = 0; // one zeroed line
	MinMaxStats st{};
	assert(scan_min_max(small.data(), small.size(), st));
	assert(st.min_val == 30000 && st.max_val == 31000 && st.max_pos == 5);
	assert(st.min_pos != 400);

	std::vector<uint16_t> zeros(SMALL_PIXELS, 0);
	MinMaxStats none{};
	assert(!scan_min_max(zeros.data(), zeros.size(), none));

	assert(spotmeter_to_celsius(0, true, 24.5f) == 24.5f);
	assert(spotmeter_to_celsius(0, false, 24.5f) == 24.5f);
	assert(std::fabs(spotmeter_to_celsius(29815, true, 0.0f) - 25.0f) < 0.01f);  // 298.15 K
	assert(std::fabs(spotmeter_to_celsius(5232, false, 0.0f) - 250.05f) < 0.05f); // low gain
}

static void test_lepton_cci_boot_and_ffc_helpers() {
	// Status 0x0006: BOOT_STATUS=1, BOOT_MODE=1, BUSY=0 -> ready
	assert(lepton_cci_booted_ready(0x0006));
	assert(lepton_cci_booted_ready(0x0006 | (0x00 << 8)));
	// Still busy or not yet booted
	assert(!lepton_cci_booted_ready(-1));
	assert(!lepton_cci_booted_ready(0x0000));
	assert(!lepton_cci_booted_ready(0x0002));
	assert(!lepton_cci_booted_ready(0x0004));
	assert(!lepton_cci_booted_ready(0x0007)); // BUSY=1

	// Signed 8-bit LEP_RESULT in upper byte
	assert(lepton_cci_response_code(0x0006) == 0);
	assert(lepton_cci_response_code(0xFF06) == -1); // LEP_ERROR
	assert(lepton_cci_response_code(0xFE06) == -2); // LEP_NOT_READY
	assert(lepton_cci_response_code(-1) == -1);

	// SYS_FFC_STATUS: 1 = busy, 2 = collecting frames
	assert(!lepton_ffc_is_active(-100));
	assert(!lepton_ffc_is_active(0));
	assert(lepton_ffc_is_active(1));
	assert(lepton_ffc_is_active(2));
}

int main() {
	test_raw_zero_never_shown();
	test_lepton_cci_boot_and_ffc_helpers();
	run_proto_v2_tests();
	test_battery_gauge_and_limits();
	test_temp_and_float_format();
	test_lut_and_convert_colors();
	test_filters_and_upscalers();
	test_vospi_mapping_and_crc();
	test_dat_roundtrip();
	test_colormap_lengths();
	std::printf("ALL HOST C++17 UNIT TESTS PASSED!\n");
	return 0;
}
