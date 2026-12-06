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
	../src/gui/loadmenu.cpp \
	../src/thermal/create.cpp \
	../src/hardware/mlx90614.cpp

TEST_TARGET := thermocam_v2_sim
PROTO_TARGET := thermocam_v2_proto_v1

all: $(TEST_TARGET) $(PROTO_TARGET)

$(TEST_TARGET): sim_tests.cpp $(COMMON_SRCS)
	$(CXX) $(CXXFLAGS) sim_tests.cpp $(COMMON_SRCS) -lz -o $@

# USB protocol v1 tests link the real connection.cpp instead of the checkSerial() stub
$(PROTO_TARGET): proto_v1_tests.cpp $(COMMON_SRCS) ../src/hardware/connection.cpp
	$(CXX) $(CXXFLAGS) -DSIM_REAL_CONNECTION proto_v1_tests.cpp $(COMMON_SRCS) ../src/hardware/connection.cpp -lz -o $@

# Host compile commands (directory<TAB>file<TAB>command) for ../tools/compile_commands.py
print-host-commands:
	@$(foreach f,sim_tests.cpp $(COMMON_SRCS),printf '%s\t%s\t%s\n' "$(CURDIR)" "$(f)" "$(CXX) $(CXXFLAGS) -c $(f)";)
	@$(foreach f,proto_v1_tests.cpp ../src/hardware/connection.cpp,printf '%s\t%s\t%s\n' "$(CURDIR)" "$(f)" "$(CXX) $(CXXFLAGS) -DSIM_REAL_CONNECTION -c $(f)";)

test: $(TEST_TARGET) $(PROTO_TARGET)
	./$(TEST_TARGET)
	./$(PROTO_TARGET)

screenshots: $(TEST_TARGET)
	./$(TEST_TARGET) --screenshots out

clean:
	rm -f $(TEST_TARGET) $(PROTO_TARGET)
	rm -rf out

.PHONY: all test screenshots clean print-host-commands
