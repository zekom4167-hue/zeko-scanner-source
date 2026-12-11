#!/bin/bash
# Build the Android app: copy the web app into www/, then let Capacitor sync it.
set -e
cd /downloads/zeko-scanner
rm -rf www
mkdir -p www
cp -r index.html styles.css app.js manifest.webmanifest sw.js icons fonts www/
echo "www ready: $(du -sh www | cut -f1)"
