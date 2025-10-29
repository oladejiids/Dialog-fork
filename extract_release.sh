#!/bin/bash

# Script to extract release.tar.gz
# Run this from the project root directory where release.tar.gz is located

if [ ! -f "release.tar.gz" ]; then
    echo "Error: release.tar.gz not found in current directory."
    exit 1
fi

echo "Extracting release.tar.gz..."
tar -xzf release.tar.gz

if [ $? -eq 0 ]; then
    echo "Extraction successful."
else
    echo "Extraction failed."
    exit 1
fi