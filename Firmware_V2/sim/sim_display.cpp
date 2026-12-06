#include <Arduino.h>
#include <zlib.h>
#include <globaldefines.h>
#include <globalvariables.h>
#include <v2_core.h>
#include <display.h>
#include "sim_harness.h"

uint16_t sim_fb[320 * 240];
boolean display_writeToImage = false;

struct current_font {
	uint8_t* font;
	uint8_t x_size;
	uint8_t y_size;
	uint8_t offset;
	uint8_t numchars;
};

static current_font cfont = {nullptr, 8, 12, 0x20, 95};
static boolean transparent = false;
static word fgColor = 0xFFFF;
static word bgColor = 0x0000;

static inline bool useSmallBuf() {
	return display_writeToImage && ((teensyVersion == teensyVersion_old) || (!hqRes) || (!bigBuffer));
}

static inline bool useBigBuf() {
	return display_writeToImage && (teensyVersion == teensyVersion_new) && hqRes && (bigBuffer != nullptr);
}

static inline void putPxScreen(int x, int y, word color) {
	if (x < 0 || x >= 320 || y < 0 || y >= 240) return;
	if (useBigBuf()) {
		bigBuffer[y * 320 + x] = color;
	} else if (useSmallBuf()) {
		if (smallBuffer) smallBuffer[(y >> 1) * 160 + (x >> 1)] = color;
	} else {
		sim_fb[y * 320 + x] = color;
	}
}

static inline void putPxSmall(int sx, int sy, word color) {
	if (sx >= 0 && sx < 160 && sy >= 0 && sy < 120 && smallBuffer) {
		smallBuffer[sy * 160 + sx] = color;
	}
}

// HUD log: blended boxes and the ink extent of each printed string, in screen pixels
static bool s_hudLogOn = false;
static std::vector<sim::HudItem> s_hudLog;
static bool s_inkActive = false;
static sim::HudItem s_ink;

static void inkScreenPx(int x0, int y0, int x1, int y1) {
	if (!s_inkActive) return;
	if (s_ink.x1 < s_ink.x0) { s_ink.x0 = x0; s_ink.y0 = y0; s_ink.x1 = x1; s_ink.y1 = y1; return; }
	s_ink.x0 = std::min(s_ink.x0, x0); s_ink.y0 = std::min(s_ink.y0, y0);
	s_ink.x1 = std::max(s_ink.x1, x1); s_ink.y1 = std::max(s_ink.y1, y1);
}

void display_clrScr() { display_fillScr(0x0000); }
void display_clrXY() {}
void display_enterSleepMode() {}
void display_exitSleepMode() {}
byte display_InitLCD() { return 0; }
void display_init() {}
void display_setRotation(uint8_t) {}
uint8_t display_readcommand8(uint8_t, uint8_t) { return 0x55; }

void display_setColor(byte r, byte g, byte b) {
	fgColor = static_cast<word>(((r & 0xF8u) << 8) | ((g & 0xFCu) << 3) | (b >> 3));
}
void display_setColor(word color) { fgColor = color; }
word display_getColor() { return fgColor; }

void display_setBackColor(byte r, byte g, byte b) {
	bgColor = static_cast<word>(((r & 0xF8u) << 8) | ((g & 0xFCu) << 3) | (b >> 3));
	transparent = false;
}
void display_setBackColor(uint32_t color) {
	if (color == VGA_TRANSPARENT) transparent = true;
	else { bgColor = static_cast<word>(color & 0xFFFFu); transparent = false; }
}
word display_getBackColor() { return bgColor; }

void display_setFont(const uint8_t* font) {
	cfont.font = const_cast<uint8_t*>(font);
	cfont.x_size = font[0];
	cfont.y_size = font[1];
	cfont.offset = font[2];
	cfont.numchars = font[3];
}
uint8_t* display_getFont() { return cfont.font; }
uint8_t display_getFontXsize() { return cfont.x_size; }
uint8_t display_getFontYsize() { return cfont.y_size; }
int display_getFontHeight() { return cfont.y_size; }

void display_drawPixel(int x, int y) { putPxScreen(x, y, fgColor); }

void display_drawHLine(int x, int y, int l) {
	if (l <= 0 || y < 0 || y >= 240 || x >= 320) return;
	if (x < 0) { l += x; x = 0; }
	if (l <= 0) return;
	if (x + l > 320) l = 320 - x;
	if (useSmallBuf()) {
		int sx0 = x >> 1, sx1 = (x + l - 1) >> 1, sy = y >> 1;
		for (int sx = sx0; sx <= sx1; ++sx) putPxSmall(sx, sy, fgColor);
		return;
	}
	uint16_t* dst = (useBigBuf() ? bigBuffer : sim_fb) + y * 320 + x;
	for (int i = 0; i < l; ++i) dst[i] = fgColor;
}

void display_drawVLine(int x, int y, int l) {
	if (l <= 0 || x < 0 || x >= 320 || y >= 240) return;
	if (y < 0) { l += y; y = 0; }
	if (l <= 0) return;
	if (y + l > 240) l = 240 - y;
	if (useSmallBuf()) {
		int sx = x >> 1, sy0 = y >> 1, sy1 = (y + l - 1) >> 1;
		for (int sy = sy0; sy <= sy1; ++sy) putPxSmall(sx, sy, fgColor);
		return;
	}
	uint16_t* dst = (useBigBuf() ? bigBuffer : sim_fb) + y * 320 + x;
	for (int i = 0; i < l; ++i) { *dst = fgColor; dst += 320; }
}

void display_drawLine(int x1, int y1, int x2, int y2) {
	if (y1 == y2) {
		if (x1 > x2) std::swap(x1, x2);
		display_drawHLine(x1, y1, x2 - x1 + 1);
		return;
	}
	if (x1 == x2) {
		if (y1 > y2) std::swap(y1, y2);
		display_drawVLine(x1, y1, y2 - y1 + 1);
		return;
	}
	int dx = std::abs(x2 - x1), sx = x1 < x2 ? 1 : -1;
	int dy = std::abs(y2 - y1), sy = y1 < y2 ? 1 : -1;
	int col = x1, row = y1;
	if (dx < dy) {
		int t = -(dy >> 1);
		while (true) {
			putPxScreen(col, row, fgColor);
			if (row == y2) return;
			row += sy; t += dx;
			if (t >= 0) { col += sx; t -= dy; }
		}
	} else {
		int t = -(dx >> 1);
		while (true) {
			putPxScreen(col, row, fgColor);
			if (col == x2) return;
			col += sx; t += dy;
			if (t >= 0) { row += sy; t -= dx; }
		}
	}
}

void display_fillScr(word color) {
	if (useSmallBuf()) {
		if (smallBuffer) for (int i = 0; i < 19200; ++i) smallBuffer[i] = color;
		return;
	}
	uint16_t* dst = useBigBuf() ? bigBuffer : sim_fb;
	for (int i = 0; i < 320 * 240; ++i) dst[i] = color;
}

void display_fillScr(byte r, byte g, byte b) {
	display_fillScr(static_cast<word>(((r & 0xF8u) << 8) | ((g & 0xFCu) << 3) | (b >> 3)));
}

void display_drawRect(int x1, int y1, int x2, int y2) {
	if (x1 > x2) std::swap(x1, x2);
	if (y1 > y2) std::swap(y1, y2);
	display_drawHLine(x1, y1, x2 - x1 + 1);
	display_drawHLine(x1, y2, x2 - x1 + 1);
	display_drawVLine(x1, y1, y2 - y1 + 1);
	display_drawVLine(x2, y1, y2 - y1 + 1);
}

void display_fillRect(int x1, int y1, int x2, int y2) {
	if (x1 > x2) std::swap(x1, x2);
	if (y1 > y2) std::swap(y1, y2);
	for (int y = y1; y <= y2; ++y) display_drawHLine(x1, y, x2 - x1 + 1);
}

void display_drawRoundRect(int x1, int y1, int x2, int y2) {
	if (x1 > x2) std::swap(x1, x2);
	if (y1 > y2) std::swap(y1, y2);
	if ((x2 - x1) > 4 && (y2 - y1) > 4) {
		display_drawPixel(x1 + 1, y1 + 1);
		display_drawPixel(x2 - 1, y1 + 1);
		display_drawPixel(x1 + 1, y2 - 1);
		display_drawPixel(x2 - 1, y2 - 1);
		display_drawHLine(x1 + 2, y1, x2 - x1 - 3);
		display_drawHLine(x1 + 2, y2, x2 - x1 - 3);
		display_drawVLine(x1, y1 + 2, y2 - y1 - 3);
		display_drawVLine(x2, y1 + 2, y2 - y1 - 3);
	}
}

void display_fillRoundRect(int x1, int y1, int x2, int y2) {
	if (x1 > x2) std::swap(x1, x2);
	if (y1 > y2) std::swap(y1, y2);
	if ((x2 - x1) > 4 && (y2 - y1) > 4) {
		for (int i = 0; i < ((y2 - y1) / 2) + 1; ++i) {
			if (i == 0) {
				display_drawHLine(x1 + 2, y1 + i, x2 - x1 - 3);
				display_drawHLine(x1 + 2, y2 - i, x2 - x1 - 3);
			} else if (i == 1) {
				display_drawHLine(x1 + 1, y1 + i, x2 - x1 - 1);
				display_drawHLine(x1 + 1, y2 - i, x2 - x1 - 1);
			} else {
				display_drawHLine(x1, y1 + i, x2 - x1 + 1);
				display_drawHLine(x1, y2 - i, x2 - x1 + 1);
			}
		}
	}
}

void display_drawCircle(int x, int y, int radius) {
	int f = 1 - radius, ddF_x = 1, ddF_y = -2 * radius, x1 = 0, y1 = radius;
	putPxScreen(x, y + radius, fgColor);
	putPxScreen(x, y - radius, fgColor);
	putPxScreen(x + radius, y, fgColor);
	putPxScreen(x - radius, y, fgColor);
	while (x1 < y1) {
		if (f >= 0) { y1--; ddF_y += 2; f += ddF_y; }
		x1++; ddF_x += 2; f += ddF_x;
		putPxScreen(x + x1, y + y1, fgColor); putPxScreen(x - x1, y + y1, fgColor);
		putPxScreen(x + x1, y - y1, fgColor); putPxScreen(x - x1, y - y1, fgColor);
		putPxScreen(x + y1, y + x1, fgColor); putPxScreen(x - y1, y + x1, fgColor);
		putPxScreen(x + y1, y - x1, fgColor); putPxScreen(x - y1, y - x1, fgColor);
	}
}

void display_fillCircle(int x, int y, int radius) {
	for (int y1 = -radius; y1 <= 0; ++y1) {
		for (int x1 = -radius; x1 <= 0; ++x1) {
			if (x1 * x1 + y1 * y1 <= radius * radius) {
				display_drawHLine(x + x1, y + y1, 2 * (-x1) + 1);
				display_drawHLine(x + x1, y - y1, 2 * (-x1) + 1);
				break;
			}
		}
	}
}

void display_blendRect(int x, int y, int w, int h, word color, uint8_t alpha_num_of_8) {
	if (!display_writeToImage || w <= 0 || h <= 0) return;
	if (x < 0) { w += x; x = 0; }
	if (y < 0) { h += y; y = 0; }
	if (x + w > 320) w = 320 - x;
	if (y + h > 240) h = 240 - y;
	if (w <= 0 || h <= 0) return;

	if (useBigBuf()) {
		if (s_hudLogOn) s_hudLog.push_back({false, x, y, x + w - 1, y + h - 1, ""});
		for (int yy = y; yy < y + h; ++yy) {
			uint16_t* row = &bigBuffer[yy * 320 + x];
			for (int xx = 0; xx < w; ++xx) row[xx] = v2_core::blend_rgb565(row[xx], color, alpha_num_of_8);
		}
	} else if (useSmallBuf() && smallBuffer) {
		int sx0 = x >> 1, sx1 = (x + w - 1) >> 1;
		int sy0 = y >> 1, sy1 = (y + h - 1) >> 1;
		if (sx1 >= 160) sx1 = 159;
		if (sy1 >= 120) sy1 = 119;
		if (s_hudLogOn) s_hudLog.push_back({false, sx0 * 2, sy0 * 2, sx1 * 2 + 1, sy1 * 2 + 1, ""});
		for (int sy = sy0; sy <= sy1; ++sy) {
			uint16_t* row = &smallBuffer[sy * 160];
			for (int sx = sx0; sx <= sx1; ++sx) row[sx] = v2_core::blend_rgb565(row[sx], color, alpha_num_of_8);
		}
	}
}

static bool getPropChar(byte c, propFont& pf) {
	byte* p = cfont.font + 4;
	while (true) {
		pf.charCode = *p++;
		if (pf.charCode == 0xFF) return false;
		pf.adjYOffset = *p++;
		pf.width = *p++;
		pf.height = *p++;
		pf.xOffset = *p++;
		pf.xDelta = *p++;
		pf.dataPtr = p;
		if (pf.charCode == c) return true;
		p += ((pf.width * pf.height) + 7) / 8;
	}
}

void display_printChar(byte c, int x, int y) {
	if (!cfont.font || c < cfont.offset) return;
	if (cfont.x_size == 0) {
		propFont pf{};
		if (!getPropChar(c, pf)) return;
		int bx = useSmallBuf() ? (x >> 1) : x;
		int by = useSmallBuf() ? (y >> 1) : y;
		int bitIdx = 0;
		for (int row = 0; row < pf.height; ++row) {
			for (int col = 0; col < pf.width; ++col) {
				uint8_t byteVal = pf.dataPtr[bitIdx >> 3];
				bool set = (byteVal & (1u << (7 - (bitIdx & 7)))) != 0;
				bitIdx++;
				int px = bx + pf.xOffset + col;
				int py = by + pf.adjYOffset + row;
				if (set) {
					if (useSmallBuf()) inkScreenPx(px * 2, py * 2, px * 2 + 1, py * 2 + 1);
					else inkScreenPx(px, py, px, py);
					if (useSmallBuf()) putPxSmall(px, py, fgColor);
					else putPxScreen(px, py, fgColor);
				} else if (!transparent) {
					if (useSmallBuf()) putPxSmall(px, py, bgColor);
					else putPxScreen(px, py, bgColor);
				}
			}
		}
		return;
	}

	int bytesPerRow = cfont.x_size / 8;
	int temp = ((c - cfont.offset) * (bytesPerRow * cfont.y_size)) + 4;
	for (int row = 0; row < cfont.y_size; ++row) {
		for (int b = 0; b < bytesPerRow; ++b) {
			uint8_t ch = cfont.font[temp++];
			for (int bit = 0; bit < 8; ++bit) {
				int px = x + b * 8 + bit;
				int py = y + row;
				if ((ch & (1u << (7 - bit))) != 0) inkScreenPx(px, py, px, py);
				if ((ch & (1u << (7 - bit))) != 0) putPxScreen(px, py, fgColor);
				else if (!transparent) putPxScreen(px, py, bgColor);
			}
		}
	}
}

int display_getStringWidth(char* str) {
	if (!str || !cfont.font) return 0;
	if (cfont.x_size != 0) return static_cast<int>(strlen(str)) * cfont.x_size;
	// Like display.cpp: a proportional glyph advances xDelta + 1
	int w = 0;
	for (size_t i = 0; str[i]; ++i) {
		propFont pf{};
		if (getPropChar(static_cast<byte>(str[i]), pf)) w += pf.xDelta + 1;
	}
	return w;
}

void display_print(char* st, int x, int y, int) {
	if (!st || !cfont.font) return;
	int stl = static_cast<int>(strlen(st));
	int strW = display_getStringWidth(st);
	if (useSmallBuf() && cfont.x_size == 0) strW *= 2;
	if (x == RIGHT) x = 320 - strW;
	if (x == CENTER) x = (320 - strW) / 2;

	s_inkActive = s_hudLogOn;
	s_ink = {true, 0, 0, -1, -1, st};
	int curX = x;
	for (int i = 0; i < stl; ++i) {
		display_printChar(static_cast<byte>(st[i]), curX, y);
		if (cfont.x_size == 0) {
			// display.cpp halves x once, then advances xDelta + 1 buffer pixels per glyph
			propFont pf{};
			int delta = (getPropChar(static_cast<byte>(st[i]), pf) ? pf.xDelta : 4) + 1;
			curX += useSmallBuf() ? (delta * 2) : delta;
		} else {
			curX += cfont.x_size;
		}
	}
	if (s_inkActive && s_ink.x1 >= s_ink.x0) s_hudLog.push_back(s_ink);
	s_inkActive = false;
}

void display_print(String st, int x, int y, int deg) {
	display_print(const_cast<char*>(st.c_str()), x, y, deg);
}

void display_printC(String st, int x, int y, uint32_t color) {
	display_setColor(static_cast<word>(color & 0xFFFFu));
	display_print(st, x, y, 0);
}

void display_printNumI(long num, int x, int y, int length, char filler) {
	char buf[24];
	if (length > 0 && filler == '0') snprintf(buf, sizeof(buf), "%0*ld", length, num);
	else if (length > 0) snprintf(buf, sizeof(buf), "%*ld", length, num);
	else snprintf(buf, sizeof(buf), "%ld", num);
	display_print(buf, x, y, 0);
}

void display_printNumF(double num, byte dec, int x, int y, char, int, char) {
	char buf[24];
	snprintf(buf, sizeof(buf), "%.*f", static_cast<int>(dec), num);
	display_print(buf, x, y, 0);
}

void display_drawBitmap(int x, int y, int sx, int sy, unsigned short* data, int scale) {
	if (!data || scale < 1) return;
	for (int row = 0; row < sy; ++row) {
		for (int col = 0; col < sx; ++col) {
			word c = data[row * sx + col];
			for (int dy = 0; dy < scale; ++dy)
				for (int dx = 0; dx < scale; ++dx)
					putPxScreen(x + col * scale + dx, y + row * scale + dy, c);
		}
	}
}

void display_writeRect2BPP(int16_t, int16_t, int16_t, int16_t, const uint8_t*, const uint16_t*) {}
void display_writeRect4BPP(int16_t, int16_t, int16_t, int16_t, const uint8_t*, const uint16_t*) {}

void display_writeScreen(unsigned short* pcolors, boolean small) {
	if (!pcolors) return;
	if (small) {
		for (int y = 0; y < 120; ++y) {
			for (int x = 0; x < 160; ++x) {
				word c = pcolors[y * 160 + x];
				sim_fb[(y * 2) * 320 + (x * 2)] = c;
				sim_fb[(y * 2) * 320 + (x * 2) + 1] = c;
				sim_fb[(y * 2 + 1) * 320 + (x * 2)] = c;
				sim_fb[(y * 2 + 1) * 320 + (x * 2) + 1] = c;
			}
		}
	} else {
		memcpy(sim_fb, pcolors, 320 * 240 * sizeof(uint16_t));
	}
}

namespace sim {

void hud_log_start() {
	s_hudLog.clear();
	s_hudLogOn = true;
}

std::vector<HudItem> hud_log_stop() {
	s_hudLogOn = false;
	return s_hudLog;
}

static void put_be32(std::vector<uint8_t>& v, uint32_t x) {
	v.push_back(static_cast<uint8_t>((x >> 24) & 0xFF));
	v.push_back(static_cast<uint8_t>((x >> 16) & 0xFF));
	v.push_back(static_cast<uint8_t>((x >> 8) & 0xFF));
	v.push_back(static_cast<uint8_t>(x & 0xFF));
}

static void add_chunk(std::vector<uint8_t>& out, const char tag[4], const uint8_t* data, size_t len) {
	put_be32(out, static_cast<uint32_t>(len));
	size_t tagPos = out.size();
	out.insert(out.end(), tag, tag + 4);
	if (len > 0) out.insert(out.end(), data, data + len);
	uLong crc = crc32(0L, Z_NULL, 0);
	crc = crc32(crc, out.data() + tagPos, static_cast<uInt>(4 + len));
	put_be32(out, static_cast<uint32_t>(crc));
}

bool save_png_2x(const std::string& path) {
	const int W = 640, H = 480;
	std::vector<uint8_t> raw(static_cast<size_t>(H) * (1 + W * 3));
	for (int y = 0; y < H; ++y) {
		uint8_t* dst = &raw[static_cast<size_t>(y) * (1 + W * 3)];
		dst[0] = 0; // filter None
		const uint16_t* srcRow = &sim_fb[(y / 2) * 320];
		for (int x = 0; x < W; ++x) {
			uint16_t px = srcRow[x / 2];
			uint8_t r = static_cast<uint8_t>(((px >> 11) & 0x1Fu) * 255u / 31u);
			uint8_t g = static_cast<uint8_t>(((px >> 5) & 0x3Fu) * 255u / 63u);
			uint8_t b = static_cast<uint8_t>((px & 0x1Fu) * 255u / 31u);
			dst[1 + x * 3 + 0] = r;
			dst[1 + x * 3 + 1] = g;
			dst[1 + x * 3 + 2] = b;
		}
	}

	uLongf zCap = compressBound(static_cast<uLong>(raw.size()));
	std::vector<uint8_t> zBuf(zCap);
	if (compress2(zBuf.data(), &zCap, raw.data(), static_cast<uLong>(raw.size()), 6) != Z_OK)
		return false;
	zBuf.resize(zCap);

	std::vector<uint8_t> png = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A};
	uint8_t ihdr[13] = {
		0, 0, 0x02, 0x80, // 640
		0, 0, 0x01, 0xE0, // 480
		8, 2, 0, 0, 0
	};
	add_chunk(png, "IHDR", ihdr, 13);
	add_chunk(png, "IDAT", zBuf.data(), zBuf.size());
	add_chunk(png, "IEND", nullptr, 0);

	FILE* f = fopen(path.c_str(), "wb");
	if (!f) return false;
	bool ok = (fwrite(png.data(), 1, png.size(), f) == png.size());
	fclose(f);
	return ok;
}

} // namespace sim
