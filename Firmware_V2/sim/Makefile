CXX := clang++
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -Wno-write-strings -Wno-unused-parameter \
	-Wno-deprecated-declarations -Wno-ignored-qualifiers -Wno-vla-cxx-extension \
	-Ishims \
	-I../src/general \
	-I../src/gui \
	-I../src/hardware \
	-I../src/hardware/camera \
	-I../src/hardware/display \
	-I../src/hardware/touchscreen \
	-I../src/libraries/tjpgd \
	-I../src/thermal

COMMON_SRCS := \
	sim_display.cpp \
	sim_stubs.cpp \
	../src/hardware/display/fonts.cpp \
	../src/general/colorschemes.cpp \
	../src/general/v2_core.cpp \
	../src/gui/gui.cpp \
	../src/gui/buttons.cpp \
	../src/gui/livemode.cpp \
	../src/gui/mainmenu.cpp \
	../src/gui/templimitsmenu.cpp \
	../src/gui/settingsmenu.cpp \
	../src/gui/adjustcombined.cpp \
	../src/gui/videomenu.cpp \
	../src/gui/loadmenu.cpp

TEST_TARGET := thermocam_v2_sim

all: $(TEST_TARGET)

$(TEST_TARGET): sim_tests.cpp $(COMMON_SRCS)
	$(CXX) $(CXXFLAGS) sim_tests.cpp $(COMMON_SRCS) -lz -o $@

test: $(TEST_TARGET)
	./$(TEST_TARGET)

screenshots: $(TEST_TARGET)
	./$(TEST_TARGET) --screenshots out

clean:
	rm -f $(TEST_TARGET)
	rm -rf out

.PHONY: all test screenshots clean
