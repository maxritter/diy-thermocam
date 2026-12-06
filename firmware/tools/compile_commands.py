#!/usr/bin/env python3
"""Write compile_commands.json for clangd from the real builds.

usage: compile_commands.py ROOT ARDUINO_DB HOST_TSV

ARDUINO_DB is the database arduino-cli writes with --only-compilation-database. Its entries
compile copies of the sketch in the build folder with arm-none-eabi-g++; they are pointed back
at the sources under ROOT and made readable for clang (Arm target, the toolchain's system
headers, GCC's 32-bit integer types, no GCC-only flags). Core and library entries are dropped.

HOST_TSV holds the host builds (simulator, unit tests) as "directory<TAB>file<TAB>command"
lines printed by the Makefiles, so clangd parses those files with the flags they build with.
A source built both ways (e.g. tc_thermal_core.cpp) lists the firmware command first.
"""
import json
import os
import shlex
import subprocess
import sys

# GCC options clang rejects or warns about
GCC_ONLY = {
    "-mno-unaligned-access", "-fno-rtti", "-felide-constructors", "-MMD",
    "-fno-threadsafe-statics", "-fsingle-precision-constant", "-fpermissive",
}
# arm-none-eabi-gcc makes int32_t a long; clang's Arm target makes it an int, which clashes with
# newlib (e.g. random() in the Teensy core)
GCC_INT32 = [
    "-U__INT32_TYPE__", "-D__INT32_TYPE__=long int",
    "-U__UINT32_TYPE__", "-D__UINT32_TYPE__=long unsigned int",
]


def gcc_system_includes(compiler, arch_flags, cache={}):
    key = (compiler, tuple(arch_flags))
    if key not in cache:
        res = subprocess.run([compiler, "-xc++", "-E", "-v", "-", *arch_flags],
                             input="", capture_output=True, text=True)
        dirs, inside = [], False
        for line in res.stderr.splitlines():
            if line.startswith("#include <...> search starts here:"):
                inside = True
            elif line.startswith("End of search list."):
                inside = False
            elif inside:
                dirs.append(os.path.normpath(line.strip()))
        cache[key] = dirs
    return cache[key]


def firmware_entries(root, db_path):
    build = os.path.dirname(os.path.abspath(db_path))
    sketch = os.path.join(build, "sketch") + os.sep
    out = []
    for e in json.load(open(db_path)):
        src = os.path.normpath(os.path.join(e["directory"], e["file"]))
        if not src.startswith(sketch):
            continue
        rel = src[len(sketch):]
        if rel.endswith(".ino.cpp"):
            continue
        target = os.path.join(root, rel)
        if not os.path.exists(target):
            continue
        args = e.get("arguments") or shlex.split(e["command"])
        compiler, flags = args[0], []
        skip = False
        for a in args[1:]:
            if skip:
                skip = False
                continue
            if a == "-o":
                skip = True
                continue
            if a in GCC_ONLY or a.startswith("-MF"):
                continue
            if a.startswith(sketch):
                a = os.path.join(root, a[len(sketch):])
            if os.path.normpath(a) == src:
                a = target
            flags.append(a)
        arch = [f for f in flags if f.startswith(("-mcpu=", "-mthumb", "-mfloat-abi=", "-mfpu="))]
        system = [x for d in gcc_system_includes(compiler, arch) for x in ("-isystem", d)]
        out.append({
            "directory": root,
            "file": target,
            "arguments": [compiler, "--target=arm-none-eabi", *GCC_INT32, *flags, *system,
                          "-Wno-unknown-warning-option"],
        })
    return out


def host_entries(tsv_path):
    out = []
    for line in open(tsv_path):
        line = line.rstrip("\n")
        if not line:
            continue
        directory, file, command = line.split("\t", 2)
        out.append({
            "directory": directory,
            "file": os.path.normpath(os.path.join(directory, file)),
            "arguments": shlex.split(command),
        })
    return out


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    root = os.path.abspath(sys.argv[1])
    entries = firmware_entries(root, sys.argv[2]) + host_entries(sys.argv[3])
    with open(os.path.join(root, "compile_commands.json"), "w") as f:
        json.dump(entries, f, indent=1)
        f.write("\n")
    print(f"compile_commands.json: {len(entries)} entries")


if __name__ == "__main__":
    main()
