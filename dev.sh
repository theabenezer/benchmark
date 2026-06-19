#!/bin/sh
export PATH="/Users/abenezergebrehiwot/Desktop/Blazing 7s/.toolchain/current/bin:$PATH"
cd "/Users/abenezergebrehiwot/Desktop/Blazing 7s/benchmark-lab"
exec npm run dev -- --port 3000 --strictPort
