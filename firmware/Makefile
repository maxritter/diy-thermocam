# Developer helpers. The firmware itself builds with `arduino-cli compile` (sketch.yaml);
# host tests run with `make -C tests_host test` and `make -C sim test`.
ROOT := $(CURDIR)

.PHONY: compile_commands

# compile_commands.json for clangd: the firmware build (arduino-cli) plus the host builds
compile_commands:
	@mkdir -p $(ROOT)/build/clangd
	arduino-cli compile --only-compilation-database --build-path $(ROOT)/build/clangd .
	{ $(MAKE) -s --no-print-directory -C sim print-host-commands; \
	  $(MAKE) -s --no-print-directory -C tests_host print-host-commands; } > $(ROOT)/build/clangd/host_commands.tsv
	python3 tools/compile_commands.py $(ROOT) $(ROOT)/build/clangd/compile_commands.json $(ROOT)/build/clangd/host_commands.tsv
