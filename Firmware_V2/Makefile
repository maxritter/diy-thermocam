# Reproducible build for DIY-Thermocam V1 (Teensy 3.1/3.2) and V2 (Teensy 3.6) Firmware 2.55
# Uses Teensyduino 1.62.0 core & its bundled ADC, Bounce, EEPROM, i2c_t3, Metro, SPI, and Time libraries.
ROOT := $(CURDIR)
BUILD_V1 := $(ROOT)/build/v1
BUILD_V2 := $(ROOT)/build/v2
DIST := $(ROOT)/dist

INC_FLAGS := \
	-I$(ROOT)/src/general \
	-I$(ROOT)/src/gui \
	-I$(ROOT)/src/hardware \
	-I$(ROOT)/src/hardware/camera \
	-I$(ROOT)/src/hardware/display \
	-I$(ROOT)/src/hardware/touchscreen \
	-I$(ROOT)/src/thermal \
	-I$(ROOT)/src/libraries/SdFat \
	-I$(ROOT)/src/libraries/tjpgd

BASE_COMMON := -g -Wall -ffunction-sections -fdata-sections -nostdlib -mno-unaligned-access
NM := $(shell ls -1 $$HOME/Library/Arduino15/packages/teensy/tools/teensy-compile/*/arm/bin/arm-none-eabi-nm 2>/dev/null | head -n 1)

.PHONY: all v1 v2 test sim release clean print-host-commands compile_commands

all: test sim v1 v2

release: all
	cp $(ROOT)/Changelog.txt $(DIST)/Changelog.txt
	cd $(DIST) && rm -f DIYThermocam_2.55.zip && zip -q DIYThermocam_2.55.zip Firmware_V1.hex Firmware_V2.hex Changelog.txt
	cd $(DIST) && shasum -a 256 Firmware_V1.hex Firmware_V2.hex DIYThermocam_2.55.zip Changelog.txt > SHA256SUMS.txt
	@ls -lh $(DIST)/Firmware_V1.hex $(DIST)/Firmware_V2.hex $(DIST)/Changelog.txt $(DIST)/DIYThermocam_2.55.zip $(DIST)/SHA256SUMS.txt

v1:
	@mkdir -p $(BUILD_V1) $(DIST)
	arduino-cli compile \
		--profile v1 \
		--build-property "build.flags.common=$(BASE_COMMON) $(INC_FLAGS)" \
		--output-dir $(BUILD_V1) \
		.
	@echo "=== Verifying unmangled C startup_late_hook symbol in V1 ELF ==="
	$(NM) $(BUILD_V1)/Firmware_V2.ino.elf | grep -E " T startup_late_hook$$"
	python3 tools/merge_hex.py $(BUILD_V1)/Firmware_V2.ino.hex tools/MassStorage.hex $(DIST)/Firmware_V1.hex

v2:
	@mkdir -p $(BUILD_V2) $(DIST)
	arduino-cli compile \
		--profile v2 \
		--build-property "build.flags.common=$(BASE_COMMON) $(INC_FLAGS)" \
		--output-dir $(BUILD_V2) \
		.
	cp $(BUILD_V2)/Firmware_V2.ino.hex $(DIST)/Firmware_V2.hex
	@echo "Built V2 HEX -> $(DIST)/Firmware_V2.hex"

HOST_TEST_FLAGS := -std=c++17 -O2 -Wall -Wextra -Werror -I$(ROOT)/src/general
HOST_TEST_SRCS := tests_host/test_v2_core.cpp tests_host/test_tc_proto_v2.cpp \
	src/general/v2_core.cpp src/general/tc_proto_v2.cpp

test:
	$(CXX) $(HOST_TEST_FLAGS) \
		$(ROOT)/tests_host/test_v2_core.cpp \
		$(ROOT)/src/general/v2_core.cpp \
		-o $(ROOT)/tests_host/test_v2_core -lm
	$(ROOT)/tests_host/test_v2_core
	$(CXX) $(HOST_TEST_FLAGS) \
		$(ROOT)/tests_host/test_tc_proto_v2.cpp \
		$(ROOT)/src/general/tc_proto_v2.cpp \
		$(ROOT)/src/general/v2_core.cpp \
		-o $(ROOT)/tests_host/test_tc_proto_v2 -lm
	$(ROOT)/tests_host/test_tc_proto_v2

# Host compile commands (directory<TAB>file<TAB>command) for tools/compile_commands.py
print-host-commands:
	@$(foreach f,$(HOST_TEST_SRCS),printf '%s\t%s\t%s\n' "$(ROOT)" "$(f)" "$(CXX) $(HOST_TEST_FLAGS) -c $(f)";)
	@$(MAKE) -s --no-print-directory -C $(ROOT)/sim print-host-commands

# compile_commands.json for clangd: the V2 firmware build (arduino-cli) plus the host builds
compile_commands:
	@mkdir -p $(ROOT)/build/clangd
	arduino-cli compile \
		--profile v2 \
		--only-compilation-database \
		--build-property "build.flags.common=$(BASE_COMMON) $(INC_FLAGS)" \
		--build-path $(ROOT)/build/clangd \
		.
	$(MAKE) -s --no-print-directory print-host-commands > $(ROOT)/build/clangd/host_commands.tsv
	python3 tools/compile_commands.py $(ROOT) $(ROOT)/build/clangd/compile_commands.json $(ROOT)/build/clangd/host_commands.tsv

sim:
	$(MAKE) -C $(ROOT)/sim test

clean:
	rm -rf $(BUILD_V1) $(BUILD_V2) $(DIST) $(ROOT)/tests_host/test_v2_core $(ROOT)/tests_host/test_tc_proto_v2
	$(MAKE) -C $(ROOT)/sim clean || true
