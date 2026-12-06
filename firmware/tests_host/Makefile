CXX ?= g++
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -Werror -I../src/core -I../include

CORE_SRCS := ../src/core/tc_proto_v2.cpp ../src/core/tc_thermal_core.cpp
TEST_SRCS := test_proto_v2.cpp test_thermal_core.cpp

.PHONY: all test clean print-host-commands

all: run_tests

# Host compile commands (directory<TAB>file<TAB>command) for ../tools/compile_commands.py
print-host-commands:
	@$(foreach f,$(TEST_SRCS) $(CORE_SRCS),printf '%s\t%s\t%s\n' "$(CURDIR)" "$(f)" "$(CXX) $(CXXFLAGS) -c $(f)";)

run_tests: $(CORE_SRCS) $(TEST_SRCS)
	$(CXX) $(CXXFLAGS) -o $@ $(CORE_SRCS) $(TEST_SRCS)

test: run_tests
	./run_tests

clean:
	rm -f run_tests
